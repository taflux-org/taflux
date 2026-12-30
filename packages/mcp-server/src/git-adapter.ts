import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import type { Stats } from "node:fs";
import {
  access,
  constants,
  copyFile,
  lstat,
  mkdtemp,
  open,
  readFile,
  rename,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import type { GitAuthor, GitPort, LastChange } from "@taflux/knowledge-store";
import { nowIso, TafluxError } from "@taflux/knowledge-store";
import { nightlyGitMaintenance } from "./git-maintenance.js";
import { operationalNoticesFor } from "./operational-notices.js";
import { oncePerCall } from "./per-call.js";

const run = promisify(execFile);

/**
 * How often a git step is tried while another program holds one of git's
 * own lock files, and the pause before each retry. About 1.5 s in all.
 */
const GIT_LOCK_RETRY_DELAYS_MS = [50, 100, 200, 400, 800];

/**
 * True when git refused because another git process holds a lock file
 * (`index.lock`, `HEAD.lock`, a ref's `.lock`). Read from git's own message,
 * which names the file and says "File exists"; any other failure is not
 * retried.
 */
export function isGitLockBusy(err: unknown): boolean {
  const stderr =
    typeof err === "object" && err !== null && "stderr" in err ? String((err as { stderr?: unknown }).stderr) : "";
  return /Unable to create '[^']*\.lock': File exists/.test(stderr);
}

/** Raised when git reports nothing to commit — surfaced as a typed no-op. */
export class NothingToCommitError extends TafluxError {
  constructor() {
    super("nothing_to_commit", "git reported nothing to commit (no-op)");
    this.name = "NothingToCommitError";
  }
}

/**
 * GitPort backed by the system `git` binary (§6.3). A commit stages only the
 * given paths (never `add -A`), commits and returns the new HEAD sha.
 *
 * Arguments go through execFile as an array, so paths cannot inject shell
 * commands. The author is passed with `-c`, leaving the global git config
 * untouched. It never pushes, rebases, amends or reads history.
 */
/** One line of `git diff --name-status`: what happened to which path. */
export interface ChangedPath {
  /** A added, M modified, D deleted, R renamed (old path in `from`). */
  status: "A" | "M" | "D" | "R";
  path: string;
  /** For a rename, the path before. */
  from?: string;
}

export interface SystemGitOptions {
  /**
   * Called after every commit this adapter made, with the new HEAD. Used to
   * tell the index service (indexer) that there is something to read
   * (the writer announces its commit, the indexer
   * collects for 2 s and reads). Must not throw. It is awaited, but returns
   * at once (ADR 0039): an index service in this process
   * starts its pass and the next read waits for it; the HTTP client sends
   * the request. A failure only means the
   * indexer finds the commit on its own check, every 10 s.
   *
   * `parent` is the commit before it (absent for the first commit).
   */
  onCommit?: (sha: string, parent?: string) => void | Promise<void>;
  /**
   * Always commit with `git commit` (through git's index), never without
   * it (ADR 0062). For the tests that compare both ways.
   */
  commitWithIndex?: boolean;
}

export class SystemGit implements GitPort {
  constructor(
    readonly root: string,
    private readonly options: SystemGitOptions = {},
  ) {}

  private git(args: string[], extraEnv: Record<string, string> = {}) {
    return run("git", ["-C", this.root, ...args], {
      // ls-tree of a large tree is tens of MB (the default is 1 MB).
      maxBuffer: 512 * 1024 * 1024,
      // Avoid inheriting an interactive editor / pager.
      env: {
        ...process.env,
        GIT_PAGER: "cat",
        GIT_TERMINAL_PROMPT: "0",
        ...extraEnv,
      },
    });
  }

  /**
   * Commits exactly `paths` as they are on disk (a path missing on disk is
   * deleted) and returns the new HEAD sha.
   *
   * Without git's index where it applies (ADR 0062): `git commit -- <paths>`
   * builds a temporary index from the whole last commit and writes git's
   * index anew, so it grew with every file of the repository (143 ms at
   * 100 000 files, about 1.3 s estimated at 1 000 000). The commit is built
   * from the changed folders only (`commitWithoutIndex`); git's index gets
   * the changed entries only. Anything unusual (hooks, signing, a first
   * commit, a path that is no plain file, ...) commits as before
   * (`commitWithIndex`), with the errors git gives there.
   */
  async commit(paths: string[], message: string, author: GitAuthor): Promise<string> {
    if (paths.length === 0) {
      throw new NothingToCommitError();
    }
    if (!this.options.commitWithIndex) {
      const done = await this.commitWithoutIndex(paths, message, author);
      if (done) return this.announce(done.sha, done.parent);
    }
    return this.commitWithIndex(paths, message, author);
  }

  /**
   * One line in the operations log per repository and kind of reason (the
   * first example in it), so an operator sees why writes are slower.
   */
  private logWithIndex(reason: string, kind = reason): void {
    const key = `${this.root}\u0000${kind}`;
    if (loggedWithIndex.has(key)) return;
    loggedWithIndex.add(key);
    process.stderr.write(
      `[taflux] git: ${this.root} commits through git's index (${reason}), the slower way (ADR 0062)\n`,
    );
  }

  /**
   * How this repository commits: undefined without the index (ADR 0062),
   * otherwise why with it. Hooks are looked up at every commit, the
   * settings once per repository and process.
   */
  async commitWithIndexBecause(): Promise<string | undefined> {
    if (this.options.commitWithIndex) return "asked for";
    if (treesRefused.has(this.root)) return "git refused a tree taflux built";
    const setup = await this.commitSetup();
    if (setup.withIndex) return setup.withIndex;
    for (const hook of COMMIT_HOOKS) {
      const file = join(setup.hooksDir, hook);
      try {
        await access(file, constants.X_OK);
        return `hook ${hook}`;
      } catch {
        // not there or not executable: git would not run it either
      }
    }
    return undefined;
  }

  private commitSetup(): Promise<CommitSetup> {
    let p = commitSetups.get(this.root);
    if (!p) {
      p = this.readCommitSetup();
      commitSetups.set(this.root, p);
      p.catch(() => commitSetups.delete(this.root));
    }
    return p;
  }

  private async readCommitSetup(): Promise<CommitSetup> {
    const { stdout } = await this.git([
      "rev-parse",
      "--show-object-format",
      "--git-path",
      "hooks",
      "--git-path",
      "index",
    ]);
    const [format = "", hooks = "", index = ""] = stdout.split("\n");
    const abs = (p: string) => (isAbsolute(p) ? p : join(this.root, p));
    const config = new Map<string, string>();
    try {
      const { stdout: list } = await this.git(["config", "-z", "--list"]);
      for (const entry of list.split("\0")) {
        const nl = entry.indexOf("\n");
        if (nl > 0) config.set(entry.slice(0, nl).toLowerCase(), entry.slice(nl + 1));
        else if (entry) config.set(entry.toLowerCase(), "true");
      }
    } catch {
      // no config readable: the defaults below
    }
    const bool = (key: string, dflt: boolean) => {
      const v = config.get(key)?.trim().toLowerCase();
      if (v === undefined) return dflt;
      if (["true", "yes", "on", "1", ""].includes(v)) return true;
      if (["false", "no", "off", "0"].includes(v)) return false;
      return dflt;
    };
    // Settings with which `git commit` stores something `commit-tree` would
    // not: a signature, another cleanup of the message, another encoding.
    const cleanup = config.get("commit.cleanup")?.trim().toLowerCase();
    const encoding = config.get("i18n.commitencoding")?.trim().toLowerCase();
    const fmt = format.trim();
    const checksTrees = await this.gitChecksTrees(fmt === "sha256" ? 32 : 20);
    const withIndex = !checksTrees
      ? "git does not check the trees taflux builds"
      : bool("commit.gpgsign", false)
        ? "commit.gpgSign"
        : cleanup !== undefined && cleanup !== "default" && cleanup !== "whitespace"
          ? `commit.cleanup=${cleanup}`
          : encoding !== undefined && encoding !== "utf-8" && encoding !== "utf8"
            ? `i18n.commitEncoding=${encoding}`
            : fmt !== "sha1" && fmt !== "sha256"
              ? `object format ${fmt}`
              : undefined;
    return {
      hooksDir: abs(hooks.trim()),
      indexFile: abs(index.trim()),
      objectFormat: fmt === "sha256" ? "sha256" : "sha1",
      fileMode: bool("core.filemode", true),
      ignoreCase: bool("core.ignorecase", false),
      maintenance: bool("maintenance.auto", true),
      ...(withIndex ? { withIndex } : {}),
    };
  }

  /**
   * The commit without git's index (ADR 0062), or undefined where it does
   * not apply and the caller commits with the index instead.
   *
   * 1. taflux takes `index.lock` itself, as git does (the file must not
   *    exist yet). While taflux holds it, no other git process changes the
   *    index or commits through it: a commit by hand in that time fails
   *    with git's «index.lock: File exists», as it does today while `git
   *    commit` runs. A lock of another process is never removed.
   * 2. The content of each path goes into git (`hash-object -w`, with the
   *    same filters `git add` applies); the folders on the way to a changed
   *    path are read from the last commit and written anew (taflux builds
   *    the tree objects, `hash-object -t tree` checks and writes them), the
   *    others are kept as they are.
   * 3. `commit-tree`, then the changed entries into a copy of git's index
   *    (in the lock file), then `update-ref` with the old HEAD as condition,
   *    then the copy replaces the index (which also gives up the lock).
   *    Afterwards git's index holds what HEAD holds for these paths, so a
   *    commit by hand later does not take back what taflux wrote.
   */
  private async commitWithoutIndex(
    paths: string[],
    message: string,
    author: GitAuthor,
  ): Promise<{ sha: string; parent: string } | undefined> {
    const unique = [...new Set(paths)];
    if (!unique.every(isPlainPath)) return undefined;
    const fullMessage = cleanMessage(author.trailers?.length ? `${message}\n\n${author.trailers.join("\n")}` : message);
    if (fullMessage === "") return undefined;
    const because = await this.commitWithIndexBecause();
    if (because) {
      this.logWithIndex(because);
      noteOperationalWithIndex(this.root, because);
      return undefined;
    }
    const setup = await this.commitSetup();
    // Without git's index there is nothing to keep in step: commit as before.
    try {
      await access(setup.indexFile);
    } catch {
      return undefined;
    }
    const lockFile = `${setup.indexFile}.lock`;
    await this.takeLock(lockFile);
    let released = false;
    const release = async () => {
      if (released) return;
      released = true;
      await unlink(lockFile).catch(() => undefined);
    };
    try {
      const built = await this.buildCommitTree(unique, setup);
      if (built === undefined) {
        await release();
        return undefined;
      }
      if (built === "unchanged") {
        await release();
        throw new NothingToCommitError();
      }
      const at = nowIso();
      const { stdout: made } = await this.gitInput(["commit-tree", built.tree, "-p", built.head], fullMessage, {
        GIT_AUTHOR_DATE: at,
        GIT_COMMITTER_DATE: at,
        GIT_AUTHOR_NAME: author.name,
        GIT_AUTHOR_EMAIL: author.email,
        GIT_COMMITTER_NAME: (author.committer ?? author).name,
        GIT_COMMITTER_EMAIL: (author.committer ?? author).email,
      });
      const sha = made.trim();
      assertSha(sha);
      // The changed entries into a copy of the index, in the lock file.
      await copyFile(setup.indexFile, lockFile);
      const zero = "0".repeat(built.head.length);
      const info = built.changes
        .map((c) => (c.blob === null ? `0 ${zero}\t${c.path}\0` : `${c.mode} ${c.blob}\t${c.path}\0`))
        .join("");
      await this.gitInput(["update-index", "-z", "--index-info"], info, { GIT_INDEX_FILE: lockFile });
      const subject = fullMessage.split("\n")[0] ?? "";
      // With the old HEAD as condition: if anything moved the branch in
      // the meantime, git refuses, and the write is rolled back.
      await this.gitWhenFree(["update-ref", "-m", `commit: ${subject}`, "HEAD", sha, built.head]);
      try {
        await rename(lockFile, setup.indexFile);
        released = true;
      } catch (err) {
        // The commit stands, but git's index still holds the old entries.
        process.stderr.write(
          `[taflux] commit ${sha.slice(0, 12)}: git's index not updated (${(err as Error).message}); ` +
            `run \`git reset\` in ${this.root} before committing by hand\n`,
        );
        await release();
      }
      this.maintain(setup);
      return { sha, parent: built.head };
    } catch (err) {
      await release();
      if (err instanceof TreeRefused) {
        // Never a failed write for this (ADR 0062): this write and every
        // later one in this repository commit through git's index, as
        // before; the reason goes to the operations log once. What was
        // written so far has nothing pointing to it.
        treesRefused.add(this.root);
        this.logWithIndex(err.message);
        operationalNoticesFor(this.root).note("ops_tree_refused");
        return undefined;
      }
      throw err;
    }
  }

  /**
   * Creates `lockFile`, which must not exist (git's own rule). While another
   * process holds it, waits as `gitWhenFree` does, then fails with git's
   * message, so `isGitLockBusy` reads it as busy.
   */
  private async takeLock(lockFile: string): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      try {
        const handle = await open(lockFile, "wx");
        await handle.close();
        return;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
        const pause = GIT_LOCK_RETRY_DELAYS_MS[attempt];
        if (pause === undefined) {
          const stderr = `fatal: Unable to create '${lockFile}': File exists.`;
          throw Object.assign(new Error(`git: ${stderr}`), { stderr });
        }
        await new Promise((r) => setTimeout(r, pause));
      }
    }
  }

  /**
   * The root tree of the new commit: HEAD's, with `paths` as they are on
   * disk. "unchanged" when no path differs from HEAD; undefined where the
   * commit without the index does not apply (no commit yet, a path that is
   * no plain file, a folder where a file was or the other way round, a
   * submodule, a path neither on disk nor in HEAD, an ignored new file).
   */
  private async buildCommitTree(
    paths: string[],
    setup: CommitSetup,
  ): Promise<
    | { head: string; tree: string; changes: { path: string; mode: string; blob: string | null }[] }
    | "unchanged"
    | undefined
  > {
    // From `.git` where it can (no process); `update-ref` checks it anyway.
    let head = await headFromDotGit(this.root);
    if (head === undefined) {
      try {
        head = (await this.git(["rev-parse", "--verify", "-q", "HEAD^{commit}"])).stdout.trim();
      } catch {
        return undefined;
      }
    }
    if (!/^[0-9a-f]{40,64}$/.test(head)) return undefined;
    // The folders on the way to every path, root first.
    const parentOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/")));
    const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);
    const dirs = new Set<string>([""]);
    for (const p of paths) for (let d = parentOf(p); d !== ""; d = parentOf(d)) dirs.add(d);
    const depth = (d: string) => (d === "" ? 0 : d.split("/").length);
    const byDepth = [...dirs].sort((a, b) => depth(a) - depth(b));
    // Each folder's entries at HEAD (null: not in HEAD), read by tree id.
    const listed = new Map<string, Map<string, TreeEntry> | null>();
    try {
      listed.set("", await this.readTree(head));
    } catch (err) {
      if (err instanceof NotPlainTree) return undefined;
      throw err;
    }
    for (let level = 1; level <= depth(byDepth[byDepth.length - 1] ?? ""); level++) {
      const here = byDepth.filter((d) => depth(d) === level);
      const read = await Promise.all(
        here.map(async (d): Promise<Map<string, TreeEntry> | null | "conflict"> => {
          const entry = listed.get(parentOf(d))?.get(nameOf(d));
          if (!entry) return null;
          if (entry.type !== "tree") return "conflict";
          try {
            return await this.readTree(entry.oid);
          } catch (err) {
            if (err instanceof NotPlainTree) return "conflict";
            throw err;
          }
        }),
      );
      for (const [i, d] of here.entries()) {
        // biome-ignore lint/style/noNonNullAssertion: Promise.all gives one result per element of here, in order.
        const r = read[i]!;
        if (r === "conflict") return undefined;
        listed.set(d, r);
      }
    }
    // Each path on disk and at HEAD.
    const onDisk: string[] = [];
    const modes = new Map<string, string>();
    const fresh: string[] = [];
    const changes: { path: string; mode: string; blob: string | null }[] = [];
    for (const p of paths) {
      const old = listed.get(parentOf(p))?.get(nameOf(p));
      if (old && old.type !== "blob") return undefined; // a folder or submodule
      // A name in another Unicode form (NFD, as macOS hands out) or, where
      // git ignores case, one that differs from a name in its folder only in
      // case: git add knows how to treat these; a tree written here would
      // hold two entries for one file.
      if (p !== p.normalize("NFC")) {
        this.logWithIndex(`a path not in Unicode form NFC, first: ${p}`, "nfc");
        operationalNoticesFor(this.root).note("ops_path_not_nfc", {}, p);
        return undefined;
      }
      if (!old && setup.ignoreCase) {
        const lower = nameOf(p).toLowerCase();
        for (const name of listed.get(parentOf(p))?.keys() ?? []) {
          if (name.toLowerCase() !== lower) continue;
          this.logWithIndex(`a new name that differs from «${name}» only in case, first: ${p}`, "case");
          operationalNoticesFor(this.root).note("ops_name_case_only", {}, p);
          return undefined;
        }
      }
      if (dirs.has(p)) return undefined; // a file where a folder is needed
      let stat: Stats;
      try {
        stat = await lstat(join(this.root, p));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
        // Not on disk and not in HEAD: `git add` fails on it; let it.
        if (!old) return undefined;
        changes.push({ path: p, mode: "0", blob: null });
        continue;
      }
      if (!stat.isFile()) return undefined;
      onDisk.push(p);
      if (!old) fresh.push(p);
      const executable = setup.fileMode ? (stat.mode & 0o111) !== 0 : old?.mode === "100755";
      modes.set(p, executable ? "100755" : "100644");
    }
    // A new file that .gitignore names: `git add` refuses it; let it.
    if (fresh.length > 0 && (await this.anyIgnored(fresh))) return undefined;
    if (onDisk.length > 0) {
      const { stdout } = await this.gitInput(["hash-object", "-w", "--stdin-paths"], `${onDisk.join("\n")}\n`);
      const ids = stdout.split("\n").filter((x) => x !== "");
      if (ids.length !== onDisk.length) throw new Error("git hash-object: unexpected output");
      // biome-ignore lint/style/noNonNullAssertion: every path in onDisk got its mode when it was pushed, and ids has one id per path (checked just above).
      for (const [i, p] of onDisk.entries()) changes.push({ path: p, mode: modes.get(p)!, blob: ids[i]! });
    }
    // Only what differs from HEAD.
    const effective = changes.filter((c) => {
      const old = listed.get(parentOf(c.path))?.get(nameOf(c.path));
      return c.blob === null ? old !== undefined : !(old && old.oid === c.blob && old.mode === c.mode);
    });
    if (effective.length === 0) return "unchanged";
    // The folders above a change anew, deepest first; the others stay as
    // they are; a folder left empty disappears. taflux builds each tree
    // object itself (`treeObject`) and hands all of them to one `git
    // hash-object -t tree`, which checks the format before it writes.
    // `git mktree` would cost one process per folder and about 15 µs per
    // entry (1 000 entries 22 ms, 10 000 152 ms; built here and written
    // with hash-object 8 and 14 ms, the same ids).
    const need = new Set<string>([""]);
    for (const c of effective) for (let d = parentOf(c.path); d !== ""; d = parentOf(d)) need.add(d);
    const result = new Map<string, string | null>();
    const built: { id: string; body: Buffer }[] = [];
    for (const d of [...byDepth].reverse().filter((x) => need.has(x))) {
      const entries = new Map(listed.get(d) ?? []);
      for (const c of effective) {
        if (parentOf(c.path) !== d) continue;
        if (c.blob === null) entries.delete(nameOf(c.path));
        else entries.set(nameOf(c.path), { mode: c.mode, type: "blob", oid: c.blob });
      }
      for (const [child, oid] of result) {
        if (child === "" || parentOf(child) !== d) continue;
        if (oid === null) entries.delete(nameOf(child));
        else entries.set(nameOf(child), { mode: "040000", type: "tree", oid });
      }
      if (entries.size === 0 && d !== "") {
        result.set(d, null);
        continue;
      }
      const body = treeObject(entries);
      const id = createHash(setup.objectFormat).update(`tree ${body.length}\0`).update(body).digest("hex");
      built.push({ id, body });
      result.set(d, id);
    }
    await this.writeTrees(built);
    // biome-ignore lint/style/noNonNullAssertion: need holds "", the root is in byDepth, and the root is never set to null.
    const tree = result.get("")!;
    assertSha(tree);
    return { head, tree, changes: effective };
  }

  /**
   * Whether this git checks a tree before it writes it (ADR 0062): asked once
   * per repository and process with a tree in the wrong order, which git
   * must refuse. The safety net under the trees taflux builds; where git
   * does not check (an old or another git on the server), taflux commits
   * through git's index.
   */
  private async gitChecksTrees(idBytes: number): Promise<boolean> {
    const id = Buffer.alloc(idBytes, 0x11);
    const entry = (name: string) => Buffer.concat([Buffer.from(`100644 ${name}`), Buffer.from([0]), id]);
    try {
      await this.gitInput(["hash-object", "-t", "tree", "--stdin"], Buffer.concat([entry("b"), entry("a")]));
      return false;
    } catch (err) {
      return /sort|order/i.test(String((err as { stderr?: unknown }).stderr ?? ""));
    }
  }

  /**
   * Writes tree objects with one `git hash-object -w -t tree`, which checks
   * each object's format (sorting, names, modes) as git fsck does before it
   * writes, and compares the ids git gives with the ones taflux computed.
   * A difference fails the commit; nothing points to what was written.
   */
  private async writeTrees(trees: { id: string; body: Buffer }[]): Promise<void> {
    if (trees.length === 0) return;
    const dir = await mkdtemp(join(tmpdir(), "taflux-tree-"));
    try {
      const files: string[] = [];
      for (const [i, t] of trees.entries()) {
        const file = join(dir, String(i));
        await writeFile(file, t.body);
        files.push(file);
      }
      let stdout: string;
      try {
        ({ stdout } = await this.gitInput(
          ["hash-object", "-w", "-t", "tree", "--no-filters", "--stdin-paths"],
          `${files.join("\n")}\n`,
        ));
      } catch (err) {
        throw new TreeRefused(
          `git refused a tree taflux built: ${String((err as { stderr?: unknown }).stderr ?? (err as Error).message).trim()}`,
        );
      }
      const ids = stdout.split("\n").filter((x) => x !== "");
      for (const [i, t] of trees.entries()) {
        if (ids[i] !== t.id)
          throw new TreeRefused(`git wrote tree ${ids[i] ?? "(none)"} where taflux computed ${t.id}`);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  /** The entries of one tree (not recursive), by name. */
  private async readTree(oid: string): Promise<Map<string, TreeEntry>> {
    const { stdout } = await this.git(["ls-tree", "-z", oid]);
    const out = new Map<string, TreeEntry>();
    for (const entry of stdout.split("\0")) {
      const tab = entry.indexOf("\t");
      if (tab < 0) continue;
      const [mode = "", type = "", id = ""] = entry.slice(0, tab).split(" ");
      const name = entry.slice(tab + 1);
      // A name that is no valid UTF-8 came back with U+FFFD in it: written
      // again from this text it would be another name. Commit with git.
      if (name.includes("\uFFFD")) throw new NotPlainTree();
      out.set(name, { mode, type, oid: id });
    }
    return out;
  }

  /** True if .gitignore names any of these paths (`git check-ignore`). */
  private async anyIgnored(paths: string[]): Promise<boolean> {
    try {
      await this.gitInput(["check-ignore", "-z", "--stdin", "--no-index"], paths.map((p) => `${p}\0`).join(""));
      return true; // exit 0: at least one is ignored
    } catch (err) {
      if ((err as { code?: unknown }).code === 1) return false; // none
      throw err;
    }
  }

  /**
   * git's own housekeeping, which `git commit` starts after each commit
   * (`git maintenance run --auto`; it packs loose objects only when there
   * are many, and works on in the background). Without it, commits without
   * the index would never pack their objects. Not awaited; a failure is
   * not the write's. Left out when it runs at night instead
   * (`TAFLUX_GIT_MAINTENANCE_AT`, git-maintenance.ts).
   */
  private maintain(setup: CommitSetup): void {
    if (!setup.maintenance || nightlyGitMaintenance() || maintaining.has(this.root)) {
      return;
    }
    maintaining.add(this.root);
    this.git(["maintenance", "run", "--auto", "--quiet"])
      .catch(() => undefined)
      .finally(() => maintaining.delete(this.root));
  }

  /** A git command with `input` on its standard input. */
  private gitInput(
    args: string[],
    input: string | Buffer,
    extraEnv: Record<string, string> = {},
  ): Promise<{ stdout: string }> {
    return new Promise((resolve, reject) => {
      const child = spawn("git", ["-C", this.root, ...args], {
        env: { ...process.env, GIT_PAGER: "cat", GIT_TERMINAL_PROMPT: "0", ...extraEnv },
        stdio: ["pipe", "pipe", "pipe"],
      });
      let out = "";
      let err = "";
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (c: string) => (out += c));
      child.stderr.on("data", (c: string) => (err += c));
      child.on("error", reject);
      child.on("close", (code) =>
        code === 0
          ? resolve({ stdout: out })
          : reject(Object.assign(new Error(`git ${args[0]}: ${code} ${err}`), { code, stderr: err })),
      );
      child.stdin.on("error", () => undefined);
      child.stdin.end(input);
    });
  }

  /**
   * The commit through git's index: `git add`, `git
   * status`, `git commit -- <paths>`. Used where the commit without the
   * index (ADR 0062) does not apply (see `commit`).
   */
  private async commitWithIndex(paths: string[], message: string, author: GitAuthor): Promise<string> {
    // 1. Stage exactly the given paths.
    await this.gitWhenFree(["add", "--", ...paths]);

    // Detect a genuine no-op before attempting the commit, so we can surface a
    // typed result rather than letting git's non-zero exit read as a crash.
    const { stdout: status } = await this.git(["status", "--porcelain", "--", ...paths]);
    if (status.trim() === "") {
      throw new NothingToCommitError();
    }

    // 2. Commit with the author passed via -c (not global config). The
    // dates come from the library clock, so a deterministic run
    // (`taflux demo`) produces identical commits; in production it is the
    // real clock.
    const at = nowIso();
    await this.gitWhenFree(
      [
        "-c",
        `user.name=${author.name}`,
        "-c",
        `user.email=${author.email}`,
        // `git commit` starts the housekeeping itself; at night instead
        // when TAFLUX_GIT_MAINTENANCE_AT is set (git-maintenance.ts).
        ...(nightlyGitMaintenance() ? ["-c", "maintenance.auto=false"] : []),
        "commit",
        "-m",
        message,
        // A second -m is a paragraph of its own: git reads the last
        // paragraph's "Key: value" lines as trailers.
        ...(author.trailers?.length ? ["-m", author.trailers.join("\n")] : []),
        "--",
        ...paths,
      ],
      {
        GIT_AUTHOR_DATE: at,
        GIT_COMMITTER_DATE: at,
        // Set here as well, not only via -c: git takes GIT_AUTHOR_* from the
        // environment over user.name, so an inherited GIT_AUTHOR_NAME (a
        // shell, a CI job, the demo's isolated git) would otherwise replace
        // the signed-in person.
        GIT_AUTHOR_NAME: author.name,
        GIT_AUTHOR_EMAIL: author.email,
        GIT_COMMITTER_NAME: (author.committer ?? author).name,
        GIT_COMMITTER_EMAIL: (author.committer ?? author).email,
      },
    );

    // 3. Resolve the new HEAD sha, and its parent in the same call (one git
    // process, as `rev-parse HEAD` alone would take).
    const { stdout } = await this.git(["log", "-1", "--format=%H %P", "HEAD"]);
    const [sha = "", parent] = stdout.trim().split(/\s+/);
    return this.announce(sha, parent);
  }

  /** Tells the index service about a commit; returns its sha. */
  private async announce(sha: string, parent: string | undefined): Promise<string> {
    if (this.options.onCommit) {
      try {
        // Returns at once (ADR 0039): the pass runs while the write
        // answers; the next read waits for it.
        await this.options.onCommit(sha, parent);
      } catch {
        // The commit stands; the indexer catches up on its own check.
      }
    }
    return sha;
  }

  /**
   * What changed between two commits, as `git diff --name-status` reports
   * it, renames detected. `from` null means "since the empty tree", i.e.
   * every file of `to` as added. Read-only.
   *
   * `--name-status`, not `--name-only`: a deleted file must take its
   * sections out of the index, and a rename must take them out under the
   * old path (docs/entwurf/datenbank-und-skalierung.md#tfx-cb7c4e2).
   */
  async diffNameStatus(from: string | null, to: string): Promise<ChangedPath[]> {
    assertSha(to);
    if (from !== null) assertSha(from);
    const args =
      from === null ? ["ls-tree", "-r", "-z", "--name-only", to] : ["diff", "--name-status", "-z", "-M", from, to];
    const { stdout } = await this.git(args);
    const parts = stdout.split("\0").filter((x) => x !== "");
    if (from === null) return parts.map((path) => ({ status: "A", path }));
    const out: ChangedPath[] = [];
    for (let i = 0; i < parts.length; ) {
      // biome-ignore lint/style/noNonNullAssertion: i < parts.length.
      const code = parts[i++]!;
      const kind = code[0];
      if (kind === "R" || kind === "C") {
        // biome-ignore lint/style/noNonNullAssertion: git diff --name-status -z writes a path after each status code, two after R and C.
        const before = parts[i++]!;
        // biome-ignore lint/style/noNonNullAssertion: git diff --name-status -z writes a path after each status code, two after R and C.
        const after = parts[i++]!;
        if (kind === "R") out.push({ status: "R", path: after, from: before });
        else out.push({ status: "A", path: after });
      } else {
        // biome-ignore lint/style/noNonNullAssertion: git diff --name-status -z writes a path after each status code, two after R and C.
        const path = parts[i++]!;
        // T (type change) and anything unexpected count as a modification:
        // the file is read again, which is always correct.
        const status = kind === "A" || kind === "D" ? kind : "M";
        out.push({ status, path });
      }
    }
    return out;
  }

  /**
   * `git status --porcelain` for one file: empty means the file on disk is
   * the committed one. Every write through taflux commits, so anything else
   * is a change outside taflux (ADR 0019, four-eyes check). Read-only, but git
   * may refresh its index; that takes git's own lock, as every git call.
   */
  async isCommitted(path: string): Promise<boolean> {
    // First the cheap way (ADR 0062): the file's content has the blob id
    // HEAD holds for it. Then it is the committed one, whatever the index
    // says. `git status` reads the whole index (18 ms at 100 000 files);
    // this reads one file and one entry of HEAD (9 ms). Any other case
    // (differs, missing, not a plain file, a filter such as core.autocrlf
    // that changes the bytes) is decided by `git status`, as before.
    if (await this.sameAsHead(path).catch(() => false)) return true;
    const { stdout } = await this.git(["status", "--porcelain", "--untracked-files=all", "--", path]);
    return stdout.trim() === "";
  }

  /** True if the file on disk has exactly the blob HEAD holds for `path`. */
  private async sameAsHead(path: string): Promise<boolean> {
    if (!isPlainPath(path)) return false;
    const abs = join(this.root, path);
    const stat = await lstat(abs);
    if (!stat.isFile()) return false;
    const setup = await this.commitSetup();
    const { stdout } = await this.git(["ls-tree", "-z", "--full-tree", "HEAD", "--", path], {
      GIT_LITERAL_PATHSPECS: "1",
    });
    const entry = parseLsTree(stdout).blobs.get(path);
    if (entry === undefined) return false;
    const body = await readFile(abs);
    const id = createHash(setup.objectFormat).update(`blob ${body.length}\0`).update(body).digest("hex");
    return id === entry;
  }

  /** Every file path in the tree of a commit. Read-only. */
  async listTree(sha: string): Promise<string[]> {
    return (await this.treeAt(sha)).paths;
  }

  /**
   * Path → blob id of every file in the tree of a commit (`git ls-tree`;
   * 0.08 s at 250 000 files, docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-15f5023).
   * For the directory's comparison with git (§8, Regel 3). Read-only.
   */
  async blobsAt(sha: string): Promise<Map<string, string>> {
    return (await this.treeAt(sha)).blobs;
  }

  /**
   * Both of the above from ONE `git ls-tree -r`: every path (`paths`, as
   * `--name-only` lists them, submodules included) and the blob id of each
   * file (`blobs`). For a caller that needs both of the same commit
   * (`GitTreeFileSystem`): listing the whole tree separately for the
   * paths, for the blobs and inside every `showMany` of 50 paths or more
   * would cost 0.03 s each at 100 000 notes. Read-only.
   */
  async treeAt(sha: string): Promise<{ paths: string[]; blobs: Map<string, string> }> {
    assertSha(sha);
    const { stdout } = await this.git(["ls-tree", "-r", "-z", sha]);
    return parseLsTree(stdout);
  }

  /**
   * Like `treeAt`, but only for these paths: files by their path, folders
   * with everything below them (ADR 0066). One `git ls-tree` per 500 paths;
   * `--literal-pathspecs`, so `*` or `[` in a name is no pattern. For a
   * small pass, which needs a few files and folders of a commit, not every
   * one of its files.
   */
  async treeAtPaths(sha: string, paths: readonly string[]): Promise<{ paths: string[]; blobs: Map<string, string> }> {
    assertSha(sha);
    const out = { paths: [] as string[], blobs: new Map<string, string>() };
    const plain = [...new Set(paths)].filter((p) => p !== "" && !/[\n\r]/.test(p));
    for (let i = 0; i < plain.length; i += TREE_PATHS_PER_CALL) {
      const part = plain.slice(i, i + TREE_PATHS_PER_CALL);
      const { stdout } = await this.git(["--literal-pathspecs", "ls-tree", "-r", "-z", sha, "--", ...part]);
      const got = parseLsTree(stdout);
      out.paths.push(...got.paths);
      for (const [k, v] of got.blobs) out.blobs.set(k, v);
    }
    return out;
  }

  /** True if `sha` names a commit this repository has. Read-only. */
  async hasCommit(sha: string): Promise<boolean> {
    if (!/^[0-9a-f]{7,64}$/.test(sha)) return false;
    try {
      await this.git(["cat-file", "-e", `${sha}^{commit}`]);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * True if commit `a` is `b` or lies in `b`'s history (`git merge-base
   * --is-ancestor`). Read-only. For «has the directory read my commit?»
   * (Schritt 10): the index service may already have read a later one.
   */
  async isAncestor(a: string, b: string): Promise<boolean> {
    if (!/^[0-9a-f]{7,64}$/.test(a) || !/^[0-9a-f]{7,64}$/.test(b)) return false;
    try {
      await this.git(["merge-base", "--is-ancestor", a, b]);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Runs a git step, retrying briefly while another git process holds one
   * of git's lock files.
   *
   * taflux's own writes no longer meet each other here (write-lock.ts), but
   * other programs use git in the same repository: an IDE refreshing its
   * status, a person committing in a terminal. They hold `index.lock` for
   * milliseconds. Before, a write that met such a moment failed and was
   * rolled back, and the person had to repeat it.
   *
   * Retrying is safe: a step refused for a lock changed nothing, and `add`
   * of the same paths is idempotent. After the last retry the error goes
   * up and the write is rolled back as before.
   *
   * Never removes the lock file. A lock left by a crashed git process looks
   * the same as a live one from here; removing it could corrupt the index
   * of a git process that is still running. git's own message tells the
   * person what to do.
   */
  private async gitWhenFree(args: string[], extraEnv: Record<string, string> = {}) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.git(args, extraEnv);
      } catch (err) {
        const pause = GIT_LOCK_RETRY_DELAYS_MS[attempt];
        if (pause === undefined || !isGitLockBusy(err)) throw err;
        await new Promise((r) => setTimeout(r, pause));
      }
    }
  }

  /**
   * The settings of git for a large working tree (ADR 0060, measured
   * with 100 000 files on macOS): `feature.manyFiles` (index
   * format 4, untracked cache) and, when asked for, `core.fsmonitor` (a
   * daemon of git that remembers which files changed; macOS and Windows
   * only). status + add + commit 330 ms without, 280 ms with manyFiles,
   * 120 ms with both. Set only where the repository has no value of its
   * own: an operator's choice stays. Never `core.splitIndex`: with
   * fsmonitor git 2.43 and 2.54 crash. A failure is logged, not fatal.
   */
  async tuneForManyFiles(opts: { fsmonitor: boolean }): Promise<void> {
    const wanted: [string, string][] = [["feature.manyFiles", "true"]];
    if (opts.fsmonitor) wanted.push(["core.fsmonitor", "true"]);
    for (const [key, value] of wanted) {
      try {
        await this.git(["config", "--local", "--get", key]);
      } catch {
        try {
          await this.git(["config", "--local", key, value]);
        } catch (err) {
          process.stderr.write(`[taflux] git config ${key} not set: ${(err as Error).message}\n`);
        }
      }
    }
  }

  /** The current HEAD sha, or null in a repository without commits. */
  async head(): Promise<string | null> {
    // Once per read-only call (per-call.ts); a writer asks every time.
    return oncePerCall(this, "head", () => this.readHead());
  }

  private async readHead(): Promise<string | null> {
    // From `.git` where it can (no process); git itself for the rest.
    const direct = await headFromDotGit(this.root);
    if (direct !== undefined) return direct;
    try {
      const { stdout } = await this.git(["rev-parse", "HEAD"]);
      return stdout.trim() || null;
    } catch {
      return null;
    }
  }

  /**
   * The texts of many files at one commit with one `git cat-file --batch`
   * (Schritt 10: one `git show` per file cost the first pass
   * over 1000 notes 2 s, the batch 0.17 s). Null for a path the commit
   * lacks, as `show` gives it. Reads history only.
   *
   * From `SHOW_MANY_BY_BLOB` paths on, each file is named to git by its blob
   * id, looked up first with one `git ls-tree` (`blobsAt`), not as
   * `<commit>:<path>`. Measured: named by path, 10 000 files in
   * one folder took 5.3 s and 100 000 took 512 s — the time grew with the
   * square of the folder's size, most likely because git looks each path up
   * in the folder's tree again. `git ls-tree` over 100 000 files takes
   * 0.07 s; below the threshold the lookups cost less than that.
   */
  async showMany(
    sha: string,
    paths: readonly string[],
    /**
     * The blob ids of `sha`, where the caller has them already
     * (`GitTreeFileSystem`); without it `showMany` asks git itself.
     */
    blobsOf?: () => Promise<ReadonlyMap<string, string>>,
  ): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>();
    if (!/^[0-9a-f]{7,64}$/.test(sha) || paths.length === 0) return out;
    // A path with a line break cannot be named on the batch's input: read
    // it alone. Each path is tested itself (looking every path up in the
    // list of all others with `includes` would grow with the square of the
    // number of paths).
    const plain = paths.filter((p) => !/[\n\r]/.test(p));
    for (const p of paths) if (/[\n\r]/.test(p)) out.set(p, await this.show(sha, p));
    if (plain.length === 0) return out;
    // What to ask git for, and for which path each answer is.
    const asked: string[] = [];
    const input: string[] = [];
    if (plain.length >= SHOW_MANY_BY_BLOB) {
      const blobs = blobsOf ? await blobsOf() : await this.blobsAt(sha);
      for (const p of plain) {
        const oid = blobs.get(p);
        // Not a file of the commit (or not a blob): null, as `show` gives it.
        if (oid === undefined) out.set(p, null);
        else {
          asked.push(p);
          input.push(oid);
        }
      }
    } else {
      for (const p of plain) {
        asked.push(p);
        input.push(`${sha}:${p}`);
      }
    }
    if (asked.length === 0) return out;
    const stdout = await new Promise<Buffer>((resolve, reject) => {
      const child = spawn("git", ["-C", this.root, "cat-file", "--batch"], {
        env: { ...process.env, GIT_PAGER: "cat", GIT_TERMINAL_PROMPT: "0" },
        stdio: ["pipe", "pipe", "pipe"],
      });
      const chunks: Buffer[] = [];
      let err = "";
      child.stdout.on("data", (c: Buffer) => chunks.push(c));
      child.stderr.on("data", (c: Buffer) => (err += c.toString()));
      child.on("error", reject);
      child.on("close", (code) =>
        code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`git cat-file: ${code} ${err}`)),
      );
      // git may end before it has read its input (the folder is gone, an
      // index service pass outlived its test): the write then fails with
      // EPIPE. The exit code above reports it; without this handler the
      // stream's error would end the process.
      child.stdin.on("error", () => undefined);
      child.stdin.end(input.map((x) => `${x}\n`).join(""));
    });
    // Per input line: "<oid> <type> <size>\n<content>\n", or
    // "<input> missing\n" (also "ambiguous").
    let at = 0;
    for (const p of asked) {
      const nl = stdout.indexOf(0x0a, at);
      if (nl < 0) throw new Error("git cat-file: answer cut short");
      const head = stdout.subarray(at, nl).toString("utf8");
      const m = /^[0-9a-f]+ (\w+) (\d+)$/.exec(head);
      if (!m) {
        out.set(p, null);
        at = nl + 1;
        continue;
      }
      const size = Number(m[2]);
      const body = stdout.subarray(nl + 1, nl + 1 + size);
      out.set(p, m[1] === "blob" ? body.toString("utf8") : null);
      at = nl + 1 + size + 1;
    }
    return out;
  }

  /**
   * Path and blob hash of every file under `prefix` at HEAD
   * (GitPort.blobsUnder). One process for the folder, reading no file.
   * git lists only the folder's tree (the path after `--`), so the time
   * grows with the folder, not with the repository: listing and filtering
   * the whole tree here would cost 0.05 s of every write at
   * 100 000 notes for a bundle of 1 000. The path is taken literally
   * (`GIT_LITERAL_PATHSPECS`): a folder named `a*` must not list `ab/`.
   * The filter below stays, so nothing outside the folder can come back
   * whatever git matches. Empty without commits.
   */
  async blobsUnder(prefix: string): Promise<{ path: string; blob: string }[]> {
    const head = await this.readHead();
    if (head === null) return [];
    assertSha(head);
    const p = prefix.replace(/\/+$/, "");
    const whole = p === "" || p === ".";
    const { stdout } = await this.git(["ls-tree", "-r", "-z", "--full-tree", head, ...(whole ? [] : ["--", p])], {
      GIT_LITERAL_PATHSPECS: "1",
    });
    const out: { path: string; blob: string }[] = [];
    for (const [path, blob] of parseLsTree(stdout).blobs) {
      if (whole || path.startsWith(`${p}/`)) out.push({ path, blob });
    }
    return out;
  }

  /** A file's text at a commit, or null. Reads history only. */
  async show(sha: string, path: string): Promise<string | null> {
    if (!/^[0-9a-f]{7,64}$/.test(sha)) return null;
    try {
      const { stdout } = await this.git(["show", `${sha}:${path}`]);
      return stdout;
    } catch {
      return null;
    }
  }

  /**
   * Who last changed a file and when (GitPort.lastChange). Follows a rename,
   * so a note filed out of an inbox still shows its last edit. Null without
   * history or outside the work tree.
   */
  async lastChange(path: string): Promise<LastChange | null> {
    try {
      const { stdout } = await this.git([
        "log",
        "-1",
        "--follow",
        "--format=%an%x00%aI%x00%(trailers:key=Taflux-Actor,valueonly,unfold)",
        "--",
        path,
      ]);
      const [by, at, actor] = stdout.replace(/\n+$/, "").split("\0");
      if (!by || !at) return null;
      const a = (actor ?? "").trim();
      return {
        by,
        at,
        ...(a === "human" || a === "agent" ? { actor: a } : {}),
      };
    } catch {
      return null;
    }
  }

  /** True if the root is inside a git work tree. */
  async isRepo(): Promise<boolean> {
    try {
      const { stdout } = await this.git(["rev-parse", "--is-inside-work-tree"]);
      return stdout.trim() === "true";
    } catch {
      return false;
    }
  }
}

/**
 * The commit HEAD names, read from `.git` without a git process (a write
 * asks several times; `git rev-parse` costs 15 ms each). For the bundle map
 * (ADR 0060), the commit without the index (ADR 0062) and `SystemGit.head`.
 * Undefined when `.git` is not a folder here, HEAD names no commit yet, or
 * the layout is not the plain one (then the caller asks git or the disk).
 */
export async function headFromDotGit(root: string): Promise<string | undefined> {
  const dotGit = join(root, ".git");
  try {
    const head = (await readFile(join(dotGit, "HEAD"), "utf8")).trim();
    if (/^[0-9a-f]{40,64}$/.test(head)) return head;
    const ref = /^ref: (refs\/[^\s]+)$/.exec(head)?.[1];
    if (!ref) return undefined;
    try {
      const sha = (await readFile(join(dotGit, ref), "utf8")).trim();
      // A file with anything else (empty after a crash, a ref that names
      // another one): packed-refs may hold an older commit. Let git say.
      return /^[0-9a-f]{40,64}$/.test(sha) ? sha : undefined;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") return undefined;
      // not a loose ref: look in packed-refs
    }
    const packed = await readFile(join(dotGit, "packed-refs"), "utf8").catch(() => "");
    for (const line of packed.split("\n")) {
      const [sha, name] = line.split(" ");
      if (name === ref && sha && /^[0-9a-f]{40,64}$/.test(sha)) return sha;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/** The hooks `git commit` runs; with any of them taflux commits through git (ADR 0062). */
const COMMIT_HOOKS = ["pre-commit", "prepare-commit-msg", "commit-msg", "post-commit"] as const;

interface CommitSetup {
  hooksDir: string;
  indexFile: string;
  objectFormat: "sha1" | "sha256";
  /** core.fileMode: the executable bit counts. */
  fileMode: boolean;
  /** core.ignoreCase: names that differ only in case are one file. */
  ignoreCase: boolean;
  /** maintenance.auto: git's housekeeping after a commit. */
  maintenance: boolean;
  /** Why this repository commits through git's index, if it does. */
  withIndex?: string;
}

/** Read once per repository and process (settings of git). */
const commitSetups = new Map<string, Promise<CommitSetup>>();
/**
 * The operational notice (ADR 0065) for a reason to commit through git's
 * index, from `commitWithIndexBecause`. Every such commit counts; the
 * operations log above keeps its one line per reason. «Asked for» (the
 * server's own setting) is no notice.
 */
function noteOperationalWithIndex(root: string, because: string): void {
  const n = operationalNoticesFor(root);
  if (because === "git refused a tree taflux built") n.note("ops_tree_refused");
  else if (because === "git does not check the trees taflux builds") n.note("ops_git_unchecked_trees");
  else if (because === "commit.gpgSign") n.note("ops_commit_gpgsign");
  else if (because.startsWith("commit.cleanup=")) n.note("ops_commit_cleanup", { value: because.slice(15) });
  else if (because.startsWith("i18n.commitEncoding=")) n.note("ops_commit_encoding", { value: because.slice(20) });
  else if (because.startsWith("object format ")) n.note("ops_object_format", { value: because.slice(14) });
  else if (because.startsWith("hook ")) n.note("ops_commit_hook", { hook: because.slice(5) });
}

/** What `logWithIndex` has written already. */
const loggedWithIndex = new Set<string>();
/** Repositories whose housekeeping is running now. */
const maintaining = new Set<string>();

export interface TreeEntry {
  mode: string;
  type: string;
  oid: string;
}

/** A tree whose entries taflux cannot write again unchanged (see readTree). */
class NotPlainTree extends Error {}
/** git refused a tree taflux built, or wrote another id (see writeTrees). */
class TreeRefused extends Error {}
/** Repositories where that happened: they commit through git's index. */
const treesRefused = new Set<string>();

/**
 * git's tree object for these entries (ADR 0062): for each entry its mode
 * without leading zeros, a space, the name, a zero byte and the id as
 * bytes. Sorted by the bytes of the name, a folder as if its name ended
 * with «/» (git's rule; `hash-object -t tree` refuses another order).
 */
export function treeObject(entries: ReadonlyMap<string, TreeEntry>): Buffer {
  const rows = [...entries].map(([name, e]) => {
    const bytes = Buffer.from(name, "utf8");
    return {
      mode: e.mode.replace(/^0+/, ""),
      bytes,
      key: e.type === "tree" ? Buffer.concat([bytes, Buffer.from("/")]) : bytes,
      id: Buffer.from(e.oid, "hex"),
    };
  });
  rows.sort((a, b) => Buffer.compare(a.key, b.key));
  return Buffer.concat(rows.flatMap((r) => [Buffer.from(`${r.mode} `), r.bytes, Buffer.from([0]), r.id]));
}

/**
 * A path the commit without the index can take as it is: relative, no
 * empty, `.` or `..` part, no part `.git`, no line break. Anything else
 * goes to `git add`, which normalises or refuses it as before.
 */
function isPlainPath(p: string): boolean {
  if (p === "" || /[\n\r\0]/.test(p)) return false;
  return p.split("/").every((part) => part !== "" && part !== "." && part !== ".." && part.toLowerCase() !== ".git");
}

/**
 * A commit message as `git commit -m` stores it (its default cleanup
 * «whitespace»): spaces at the end of each line removed, several empty
 * lines in a row as one, no empty lines at the start or end, one line break
 * at the end. Comment lines stay, as with `-m`.
 */
export function cleanMessage(text: string): string {
  const lines = text.split("\n").map((l) => l.replace(/[ \t\r\f\v]+$/, ""));
  const out: string[] = [];
  for (const line of lines) {
    if (line === "" && (out.length === 0 || out[out.length - 1] === "")) continue;
    out.push(line);
  }
  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return out.length === 0 ? "" : `${out.join("\n")}\n`;
}

/**
 * The output of `git ls-tree -r -z`: every path, and the blob id of each
 * file (a submodule is a path without a blob). Each entry is
 * `<mode> <type> <id>\t<path>`; the path is everything after the first
 * tab (the fields before it have none) and may hold any character.
 *
 * Read with `indexOf`, not with a regular expression per entry: measured
 * at 100 000 files with a throwaway script, 31 ms with one,
 * 12 ms without, the same result. git gives the ids
 * itself, so only the type and the length of an id are checked: a sha-1
 * id has 40 characters, a sha-256 id 64.
 */
function parseLsTree(stdout: string): { paths: string[]; blobs: Map<string, string> } {
  const paths: string[] = [];
  const blobs = new Map<string, string>();
  let start = 0;
  while (start < stdout.length) {
    let end = stdout.indexOf("\0", start);
    if (end < 0) end = stdout.length;
    const tab = stdout.indexOf("\t", start);
    if (tab > start && tab < end - 1) {
      const path = stdout.slice(tab + 1, end);
      paths.push(path);
      const typeAt = stdout.indexOf(" ", start) + 1;
      const idAt = stdout.indexOf(" ", typeAt) + 1;
      const id = stdout.slice(idAt, tab);
      if (typeAt > 0 && idAt > typeAt && stdout.startsWith("blob ", typeAt) && (id.length === 40 || id.length === 64)) {
        blobs.set(path, id);
      }
    }
    start = end + 1;
  }
  return { paths, blobs };
}

/** Commit shas reach git as arguments; only hex is accepted. */
/**
 * From this many paths on, `showMany` names files by blob id (see there).
 * Exported for the test that reads on both sides of it.
 */
export const SHOW_MANY_BY_BLOB = 50;

/** Paths per `git ls-tree` in `treeAtPaths`: well below the argument limit. */
const TREE_PATHS_PER_CALL = 500;

function assertSha(sha: string): void {
  if (!/^[0-9a-f]{7,64}$/.test(sha)) {
    throw new Error(`not a commit sha: "${sha}"`);
  }
}
