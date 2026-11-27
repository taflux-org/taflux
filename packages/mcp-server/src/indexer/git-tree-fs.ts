import type { FileSystemPort } from "@taflux/knowledge-store";

import type { SystemGit } from "../git-adapter.js";

/**
 * The files of ONE commit, read through git, as a read-only FileSystemPort.
 *
 * The index service reads "the committed state" (entwurf §5), not the
 * working tree: a write in progress — text on disk, commit not yet made —
 * must not reach the index, and a write that is rolled back must not have
 * reached it either. Every function that already takes a FileSystemPort
 * (bundle map, section locator, entries per note) works unchanged on this.
 *
 * Writing is refused: the indexer never writes knowledge, only the index.
 */
export class GitTreeFileSystem implements FileSystemPort {
  private paths: Promise<string[]> | undefined;
  private readonly cache = new Map<string, Promise<string | null>>();

  constructor(
    private readonly git: SystemGit,
    /** The commit this view shows. */
    readonly sha: string,
  ) {}

  async readFile(relPath: string): Promise<string | null> {
    const key = normalise(relPath);
    let p = this.cache.get(key);
    if (!p) {
      p = this.git.show(this.sha, key);
      this.cache.set(key, p);
    }
    return p;
  }

  /**
   * Reads these files at once (`git cat-file --batch`) into the cache, for
   * a pass that reads them all anyway. The texts are the same `readFile`
   * gives one by one.
   */
  async prefetch(paths: readonly string[]): Promise<void> {
    const want = [...new Set(paths.map(normalise))].filter((p) => !this.cache.has(p));
    if (want.length === 0) return;
    const got = this.git.showMany(this.sha, want);
    for (const p of want) {
      const one = got.then((m) => m.get(p) ?? null);
      // Marked as handled: if the batch fails (the folder is gone, git
      // refuses), a file nobody reads afterwards must not end the process
      // with an unhandled rejection. A reader still gets the error.
      one.catch(() => undefined);
      this.cache.set(p, one);
    }
    await got;
  }

  async writeFile(): Promise<void> {
    throw new Error("the committed tree is read-only");
  }

  /**
   * Files under a directory, recursively, as repository-relative POSIX
   * paths, sorted — the same contract as BundleFileSystem.listFiles.
   */
  async listFiles(globOrDir: string): Promise<string[]> {
    if (!this.paths) this.paths = this.git.listTree(this.sha);
    const all = await this.paths;
    const dir = normalise(globOrDir.replace(/\/?\*\*.*$/, ""));
    const prefix = dir === "" || dir === "." ? "" : `${dir}/`;
    return all.filter((p) => p.startsWith(prefix)).sort();
  }
}

function normalise(p: string): string {
  return p.replace(/^\.\/+/, "").replace(/\/+$/, "");
}
