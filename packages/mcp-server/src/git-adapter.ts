import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

import { oncePerCall } from "./per-call.js";

import type { GitPort, GitAuthor, LastChange } from "@taflux/knowledge-store";
import { TafluxError, nowIso } from "@taflux/knowledge-store";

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
    typeof err === "object" && err !== null && "stderr" in err
      ? String((err as { stderr?: unknown }).stderr)
      : "";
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
   * (decided 2026-11-16: the writer announces its commit, the indexer
   * collects for 2 s and reads). Must not throw. It is awaited, but returns
   * at once (since 2026-11-23, ADR 0039): an index service in this process
   * starts its pass and the next read waits for it; the HTTP client sends
   * the request. From 2026-11-20 to 2026-11-23 a service in this process
   * read the commit before the write answered. A failure only means the
   * indexer finds the commit on its own check, every 10 s.
   *
   * `parent` is the commit before it (absent for the first commit). From
   * 2026-11-19 to 2026-11-20 a SQLite index used it to tell its own
   * process's commits from those of others (`ownCommit`, removed).
   */
  onCommit?: (sha: string, parent?: string) => void | Promise<void>;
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

  async commit(
    paths: string[],
    message: string,
    author: GitAuthor,
  ): Promise<string> {
    if (paths.length === 0) {
      throw new NothingToCommitError();
    }

    // 1. Stage exactly the given paths.
    await this.gitWhenFree(["add", "--", ...paths]);

    // Detect a genuine no-op before attempting the commit, so we can surface a
    // typed result rather than letting git's non-zero exit read as a crash.
    const { stdout: status } = await this.git([
      "status",
      "--porcelain",
      "--",
      ...paths,
    ]);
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
        // the signed-in person (found 2026-11-17 with the demo).
        GIT_AUTHOR_NAME: author.name,
        GIT_AUTHOR_EMAIL: author.email,
        GIT_COMMITTER_NAME: (author.committer ?? author).name,
        GIT_COMMITTER_EMAIL: (author.committer ?? author).email,
      },
    );

    // 3. Resolve the new HEAD sha, and its parent in the same call (one git
    // process, as before 2026-11-19 with `rev-parse HEAD` alone).
    const { stdout } = await this.git(["log", "-1", "--format=%H %P", "HEAD"]);
    const [sha = "", parent] = stdout.trim().split(/\s+/);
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
  async diffNameStatus(
    from: string | null,
    to: string,
  ): Promise<ChangedPath[]> {
    assertSha(to);
    if (from !== null) assertSha(from);
    const args =
      from === null
        ? ["ls-tree", "-r", "-z", "--name-only", to]
        : ["diff", "--name-status", "-z", "-M", from, to];
    const { stdout } = await this.git(args);
    const parts = stdout.split("\0").filter((x) => x !== "");
    if (from === null) return parts.map((path) => ({ status: "A", path }));
    const out: ChangedPath[] = [];
    for (let i = 0; i < parts.length;) {
      const code = parts[i++]!;
      const kind = code[0];
      if (kind === "R" || kind === "C") {
        const before = parts[i++]!;
        const after = parts[i++]!;
        if (kind === "R") out.push({ status: "R", path: after, from: before });
        else out.push({ status: "A", path: after });
      } else {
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
   * is a change past taflux (ADR 0019, four-eyes check). Read-only, but git
   * may refresh its index; that takes git's own lock, as every git call.
   */
  async isCommitted(path: string): Promise<boolean> {
    const { stdout } = await this.git([
      "status",
      "--porcelain",
      "--untracked-files=all",
      "--",
      path,
    ]);
    return stdout.trim() === "";
  }

  /** Every file path in the tree of a commit. Read-only. */
  async listTree(sha: string): Promise<string[]> {
    return (await this.treeAt(sha)).paths;
  }

  /**
   * Path → blob id of every file in the tree of a commit (`git ls-tree`;
   * 0.08 s at 250 000 files, docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-15f5023).
   * For the directory's comparison with git (§8, Regel 3). Read-only.
   */
  async blobsAt(sha: string): Promise<Map<string, string>> {
    return (await this.treeAt(sha)).blobs;
  }

  /**
   * Both of the above from ONE `git ls-tree -r`: every path (`paths`, as
   * `--name-only` lists them, submodules included) and the blob id of each
   * file (`blobs`). For a caller that needs both of the same commit
   * (`GitTreeFileSystem`): until 2026-11-29 a small pass of the index
   * service listed the whole tree two to three times — once for the
   * paths, once for the blobs, once more inside every `showMany` of 50
   * paths or more — 0.03 s each at 100 000 notes. Read-only.
   */
  async treeAt(sha: string): Promise<{ paths: string[]; blobs: Map<string, string> }> {
    assertSha(sha);
    const { stdout } = await this.git(["ls-tree", "-r", "-z", sha]);
    return parseLsTree(stdout);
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
  private async gitWhenFree(
    args: string[],
    extraEnv: Record<string, string> = {},
  ) {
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
   * 2026-11-29 with 100 000 files on macOS): `feature.manyFiles` (index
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
    try {
      const { stdout } = await this.git(["rev-parse", "HEAD"]);
      return stdout.trim() || null;
    } catch {
      return null;
    }
  }

  /**
   * The texts of many files at one commit with one `git cat-file --batch`
   * (Schritt 10, 2026-11-21: one `git show` per file cost the first pass
   * over 1000 notes 2 s, the batch 0.17 s). Null for a path the commit
   * lacks, as `show` gives it. Reads history only.
   *
   * From `SHOW_MANY_BY_BLOB` paths on, each file is named to git by its blob
   * id, looked up first with one `git ls-tree` (`blobsAt`), not as
   * `<commit>:<path>`. Measured 2026-11-29: named by path, 10 000 files in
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
    // it alone. Each path is tested itself (until 2026-11-29 every path was
    // looked up in the list of all others with `includes`, which also grew
    // with the square of the number of paths).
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
   * grows with the folder, not with the repository: until 2026-11-29 the
   * whole tree was listed and filtered here, 0.05 s of every write at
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
    const { stdout } = await this.git(
      ["ls-tree", "-r", "-z", "--full-tree", head, ...(whole ? [] : ["--", p])],
      { GIT_LITERAL_PATHSPECS: "1" },
    );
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
 * The output of `git ls-tree -r -z`: every path, and the blob id of each
 * file (a submodule is a path without a blob). Each entry is
 * `<mode> <type> <id>\t<path>`; the path is everything after the first
 * tab (the fields before it have none) and may hold any character.
 *
 * Read with `indexOf`, not with a regular expression per entry: measured
 * 2026-11-30 at 100 000 files with a throwaway script, 31 ms with one,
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

function assertSha(sha: string): void {
  if (!/^[0-9a-f]{7,64}$/.test(sha)) {
    throw new Error(`not a commit sha: "${sha}"`);
  }
}
