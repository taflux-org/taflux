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
  /**
   * The commit's tree, listed once (`SystemGit.treeAt`) for the paths
   * (`listFiles`), the blob ids (`blobs`) and every `prefetch`. A commit
   * never changes, so the list cannot go stale. It lives as long as this
   * view, one pass of the index service; its memory grows with the number
   * of files and is freed with the view.
   */
  private tree: Promise<{ paths: string[]; blobs: Map<string, string> }> | undefined;
  /**
   * The paths sorted, once per view. `listFiles` is called several times
   * in every pass (count, notes, manifests, bundle map); sorting the whole
   * list again in each call would sort 100 000 paths at 100 000 notes.
   */
  private sorted: string[] | undefined;
  private readonly cache = new Map<string, Promise<string | null>>();
  /**
   * Blob ids asked for path by path or folder by folder (ADR 0066), before
   * or without the whole list: `null` for a path the commit does not have.
   * A small pass needs a few files and folders; listing every file of the
   * commit would cost +22 ms per pass at 100 000 notes, and grow with them.
   */
  private readonly known = new Map<string, string | null>();
  /** Folders listed on their own, with their files (sorted). */
  private readonly folders = new Map<string, Promise<string[]>>();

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
    const got = this.git.showMany(this.sha, want, () => this.blobsOf(want));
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

  /**
   * Drops the texts of these files from the cache (ADR 0067): a full pass
   * reads in portions and lets each go; a later `readFile` asks git again.
   */
  forget(paths: readonly string[]): void {
    for (const p of paths) this.cache.delete(normalise(p));
  }

  async writeFile(): Promise<void> {
    throw new Error("the committed tree is read-only");
  }

  /**
   * Files under a directory, recursively, as repository-relative POSIX
   * paths, sorted — the same contract as BundleFileSystem.listFiles.
   */
  async listFiles(globOrDir: string): Promise<string[]> {
    const dir = normalise(globOrDir.replace(/\/?\*\*.*$/, ""));
    const prefix = dir === "" || dir === "." ? "" : `${dir}/`;
    // A folder alone, without the whole list (ADR 0066), unless it is there.
    if (prefix !== "" && !this.tree) return [...(await this.folder(dir))];
    const { paths } = await this.listed();
    this.sorted ??= [...paths].sort();
    // A new array each time: a caller may change what it gets.
    return prefix === "" ? [...this.sorted] : this.sorted.filter((p) => p.startsWith(prefix));
  }

  /**
   * Path → blob id for these paths only (ADR 0066), from the whole list if
   * it is there, else asked of git (`treeAtPaths`); a path the commit lacks
   * is not in the answer. Above `WHOLE_LIST_FROM` unknown paths the whole
   * list is cheaper than asking path by path.
   */
  async blobsOf(paths: readonly string[]): Promise<Map<string, string>> {
    const want = [...new Set(paths.map(normalise))];
    const out = new Map<string, string>();
    if (this.tree) {
      const { blobs } = await this.tree;
      for (const p of want) {
        const b = blobs.get(p);
        if (b !== undefined) out.set(p, b);
      }
      return out;
    }
    const unknown = want.filter((p) => !this.known.has(p));
    if (unknown.length >= WHOLE_LIST_FROM) return this.blobsOf(await this.listedPaths(want));
    if (unknown.length > 0) {
      const got = await this.git.treeAtPaths(this.sha, unknown);
      for (const p of unknown) this.known.set(p, got.blobs.get(p) ?? null);
    }
    for (const p of want) {
      const b = this.known.get(p);
      if (b) out.set(p, b);
    }
    return out;
  }

  /** The whole list, then the same paths again (for `blobsOf`). */
  private async listedPaths(paths: string[]): Promise<string[]> {
    await this.listed();
    return paths;
  }

  /** The files of one folder, recursively, sorted; their blob ids are kept. */
  private folder(dir: string): Promise<string[]> {
    let p = this.folders.get(dir);
    if (!p) {
      p = this.git.treeAtPaths(this.sha, [dir]).then((got) => {
        const prefix = `${dir}/`;
        const files = got.paths.filter((x) => x.startsWith(prefix) && got.blobs.has(x)).sort();
        // biome-ignore lint/style/noNonNullAssertion: files keeps only the paths that got.blobs has.
        for (const f of files) this.known.set(f, got.blobs.get(f)!);
        return files;
      });
      p.catch(() => this.folders.delete(dir));
      this.folders.set(dir, p);
    }
    return p;
  }

  /** Path → blob id of every file of the commit (`git ls-tree`). */
  async blobs(): Promise<ReadonlyMap<string, string>> {
    return (await this.listed()).blobs;
  }

  private listed(): Promise<{ paths: string[]; blobs: Map<string, string> }> {
    if (!this.tree) {
      const p = this.git.treeAt(this.sha);
      // A failed listing is asked again next time, not kept.
      p.catch(() => {
        if (this.tree === p) this.tree = undefined;
      });
      this.tree = p;
    }
    return this.tree;
  }
}

/** From this many unknown paths on, `blobsOf` lists the whole commit once. */
export const WHOLE_LIST_FROM = 2_000;

function normalise(p: string): string {
  return p.replace(/^\.\/+/, "").replace(/\/+$/, "");
}
