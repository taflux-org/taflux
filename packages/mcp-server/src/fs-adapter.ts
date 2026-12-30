import { AsyncLocalStorage } from "node:async_hooks";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import type { Dirent } from "node:fs";
import { chmod, mkdir, readdir, readFile, rename, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

import type { FileSystemPort } from "@taflux/knowledge-store";
import { TafluxError } from "@taflux/knowledge-store";

const execFileP = promisify(execFile);

/** Raised when a resolved path escapes the bundle root. */
export class PathConfinementError extends TafluxError {
  constructor(relPath: string) {
    super("path_confinement", `path "${relPath}" resolves outside the bundle root and is rejected`);
    this.name = "PathConfinementError";
  }
}

/**
 * FileSystemPort confined to one bundle root (§6.3). Every path is resolved
 * and checked before any I/O, so traversal (`../…`) is rejected.
 */
export class BundleFileSystem implements FileSystemPort {
  private readonly root: string;

  constructor(bundleRoot: string) {
    this.root = resolve(bundleRoot);
  }

  /** Resolve a bundle-relative path, rejecting any escape from the root. */
  private confine(relPath: string): string {
    // Reject absolute inputs and normalize.
    const abs = resolve(this.root, relPath);
    const rel = relative(this.root, abs);
    if (rel === "" || rel === ".") return abs; // the root itself
    if (rel.startsWith("..") || rel.startsWith(`..${sep}`)) {
      throw new PathConfinementError(relPath);
    }
    return abs;
  }

  async readFile(relPath: string): Promise<string | null> {
    const abs = this.confine(relPath);
    try {
      return await readFile(abs, "utf8");
    } catch (err) {
      if (isEnoent(err)) return null;
      throw err;
    }
  }

  /**
   * Replaces the file atomically: the text goes into a temporary file next
   * to it, which is then renamed over the target.
   *
   * A plain `fs.writeFile` first empties the file and then fills it. A
   * reader in between — readers take no lock — would see an empty note;
   * when that reader is a write taking its rollback snapshot, a failed
   * commit later writes the empty text back, and a note stands on disk with
   * 0 bytes while git holds it intact. `rename` within one directory is
   * atomic, so every reader sees the old text or the new one, never a part.
   *
   * The temporary name starts with a dot and ends in `.tmp`, so a reader
   * listing the tree in that moment does not take it for a note (only
   * `*.md` is knowledge). It lives in the same directory because a rename
   * across file systems is a copy and no longer atomic.
   */
  async writeFile(relPath: string, content: string): Promise<void> {
    const abs = this.confine(relPath);
    await guardUncommitted(this, relPath, abs);
    const dir = dirname(abs);
    await mkdir(dir, { recursive: true });
    const tmp = join(dir, `.${basename(abs)}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`);
    // Keep the permissions of the file being replaced; a fresh temporary
    // file would otherwise reset e.g. a group-writable note to the umask.
    const mode = await stat(abs).then(
      (st) => st.mode & 0o7777,
      () => undefined,
    );
    try {
      await writeFile(tmp, content, "utf8");
      // chmod, not writeFile's `mode`: that one is cut by the umask.
      if (mode !== undefined) await chmod(tmp, mode);
      await rename(tmp, abs);
    } catch (err) {
      await rm(tmp, { force: true }).catch(() => undefined);
      throw err;
    }
  }

  /**
   * Removes a file; a missing file is not an error. A folder it leaves empty
   * goes too (one level), as in git, which keeps no empty folders: filing
   * the last note out of a bundle's `inbox/` left an empty folder behind.
   */
  async deleteFile(relPath: string): Promise<void> {
    const abs = this.confine(relPath);
    await guardUncommitted(this, relPath, abs);
    await rm(abs, { force: true });
    const parent = dirname(abs);
    if (parent !== this.root) {
      // rmdir refuses a folder that still holds anything.
      await rmdir(parent).catch(() => undefined);
    }
  }

  /**
   * Lists files under a directory recursively, as bundle-relative POSIX paths.
   * A trailing `**` is accepted and ignored; no other glob syntax is supported.
   */
  async listFiles(globOrDir: string): Promise<string[]> {
    const dirPart = globOrDir.replace(/\/?\*\*.*$/, "").replace(/\/+$/, "");
    const startAbs = this.confine(dirPart === "" ? "." : dirPart);
    const out: string[] = [];
    await this.walk(startAbs, out);
    return out.map((abs) => relative(this.root, abs).split(sep).join("/")).sort();
  }

  /**
   * Every file of this name in the folder, at any depth (the bundle
   * manifests: a bundle may sit at any depth, so a depth limit would
   * leave a bundle unseen and its files counted to the bundle above).
   *
   * Through the system's `find`: it reads the same
   * folders as `walk` below, but outside JavaScript. Measured with 20 000
   * files in 500 folders: 10 ms instead of 31 ms; called on every read
   * (bundle-registry.ts). Considered and not taken: `find -maxdepth`
   * (3 ms, but blind below that depth, see above), and remembering the
   * folders' modification times between calls, in memory or in the
   * database (3 ms, but a cache at the reader check, and the server's
   * database connection reads only).
   *
   * Same rules as `walk`: `.git` and `node_modules` skipped, symbolic
   * links neither followed nor listed. When `find` is missing or reports
   * an error (an unreadable folder, say), `walk` runs instead, which
   * throws as before: fail closed, no partial list.
   */
  /**
   * `git grep` for fixed strings over the files in git, on disk (ADR 0099).
   * In C, on every core, no file parsed: the cost grows with the size of
   * all files together, milliseconds for thousands of notes. git keeps no
   * index of the content; its index only names the files to read. A file
   * not in git yet is not part of the base and is not searched. Exit 1 is
   * "no match"; anything else throws, so the caller refuses instead of
   * guessing.
   */
  async findFixed(needles: readonly string[]): Promise<Map<string, string[]>> {
    const found = new Map<string, string[]>();
    if (needles.length === 0) return found;
    const args = ["-C", this.root, "grep", "--no-color", "-I", "-F", "-o", "-z"];
    for (const n of needles) args.push("-e", n);
    let stdout: string;
    try {
      ({ stdout } = await execFileP("git", args, { maxBuffer: 64 * 1024 * 1024 }));
    } catch (err) {
      if ((err as { code?: unknown }).code === 1) return found;
      throw err;
    }
    // `-z -o`: each line is `path NUL match`.
    for (const line of stdout.split("\n")) {
      const nul = line.indexOf("\u0000");
      if (nul < 0) continue;
      const path = line.slice(0, nul);
      const match = line.slice(nul + 1);
      const files = found.get(match) ?? [];
      if (!files.includes(path)) files.push(path);
      found.set(match, files);
    }
    for (const files of found.values()) files.sort();
    return found;
  }

  async listNamed(name: string): Promise<string[]> {
    const root = this.confine(".");
    let found: string[] | undefined;
    // A plain name only: `find -name` reads `*?[\\` as a pattern.
    if (!/[*?[\\/]/.test(name)) {
      try {
        const { stdout } = await execFileP(
          "find",
          [
            "-H",
            root,
            "(",
            "-name",
            ".git",
            "-o",
            "-name",
            "node_modules",
            ")",
            "-prune",
            "-o",
            "-type",
            "f",
            "-name",
            name,
            "-print0",
          ],
          { maxBuffer: 64 * 1024 * 1024 },
        );
        found = stdout.split("\0").filter((x) => x !== "");
      } catch {
        found = undefined;
      }
    }
    if (!found) {
      found = [];
      await this.walk(root, found, name);
    }
    return found.map((abs) => relative(this.root, abs).split(sep).join("/")).sort();
  }

  /**
   * The folders directly in `dir`, as `readdir` spells them: on macOS a
   * path in other upper and lower case reaches the same folder, so only
   * the names read here tell `Projekte` from `projekte` (ADR 0063). Same
   * rules as `walk`: `.git` and `node_modules` left out, symbolic links
   * not listed.
   */
  async listDirs(dir: string): Promise<string[]> {
    const abs = this.confine(dir === "" ? "." : dir);
    let entries: Dirent[];
    try {
      entries = await readdir(abs, { withFileTypes: true });
    } catch (err) {
      if (isEnoent(err)) return [];
      throw err;
    }
    return entries
      .filter((e) => e.isDirectory() && e.name !== ".git" && e.name !== "node_modules")
      .map((e) => e.name)
      .sort();
  }

  private async walk(absDir: string, out: string[], only?: string): Promise<void> {
    let entries: Dirent[];
    try {
      entries = await readdir(absDir, { withFileTypes: true });
    } catch (err) {
      if (isEnoent(err)) return;
      throw err;
    }
    for (const e of entries) {
      const abs = join(absDir, e.name);
      if (e.isDirectory()) {
        if (e.name === ".git" || e.name === "node_modules") continue;
        await this.walk(abs, out, only);
      } else if (e.isFile() && (only === undefined || e.name === only)) {
        out.push(abs);
      }
    }
  }

  get rootPath(): string {
    return this.root;
  }

  async exists(relPath: string): Promise<boolean> {
    const abs = this.confine(relPath);
    try {
      await stat(abs);
      return true;
    } catch {
      return false;
    }
  }
}

function isEnoent(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && (err as { code?: string }).code === "ENOENT";
}

/**
 * Writes of one tool call that may change the knowledge base: before taflux
 * first writes or deletes a file in the call,
 * the file on disk must be what the last commit holds. A file changed outside
 * taflux and not committed would otherwise be committed with the write,
 * under the asker's name, without anyone having seen the change. Refused
 * instead (`uncommitted_change`); the person commits or discards the
 * change by hand first. A file written earlier in the same call is not
 * checked again (taflux's own change). Outside such a call (the index
 * service, the demo, tests) nothing is checked.
 *
 * A refusal (or a failing check) after other files of the call were
 * already written puts those back as they were before the call: one write
 * is all or nothing, as `commitOrRollback` makes it for the commit.
 */
interface WriteScope {
  isCommitted: (rel: string) => Promise<boolean>;
  /** Each file this call wrote, with its text before the first write. */
  before: Map<string, string | null>;
}
const writeScope = new AsyncLocalStorage<WriteScope>();

export function withWriteScope<T>(
  isCommitted: ((rel: string) => Promise<boolean>) | undefined,
  f: () => Promise<T>,
): Promise<T> {
  if (!isCommitted) return f();
  return writeScope.run({ isCommitted, before: new Map() }, f);
}

async function guardUncommitted(fs: BundleFileSystem, rel: string, abs: string): Promise<void> {
  const scope = writeScope.getStore();
  if (!scope || scope.before.has(rel)) return;
  const previous = await readFile(abs, "utf8").catch((err: unknown) => {
    if (isEnoent(err)) return null;
    throw err;
  });
  let committed: boolean;
  try {
    committed = previous === null || (await scope.isCommitted(rel));
  } catch (err) {
    await undoScope(fs, scope);
    throw err;
  }
  if (committed) {
    scope.before.set(rel, previous);
    return;
  }
  await undoScope(fs, scope);
  throw new TafluxError(
    "uncommitted_change",
    `${rel} differs from the last commit: it was changed outside taflux and ` +
      `not committed. Nothing was written. Commit or discard that change ` +
      `first, then try again.`,
    { reason: "uncommitted_change", params: { file: rel } },
  );
}

/** Puts back every file the call wrote, as it was before the call. */
async function undoScope(fs: BundleFileSystem, scope: WriteScope): Promise<void> {
  for (const [p, previous] of [...scope.before].reverse()) {
    if (previous === null) await fs.deleteFile(p);
    else await fs.writeFile(p, previous);
  }
  scope.before.clear();
}
