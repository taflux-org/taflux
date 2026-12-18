import { CATALOG_LAYOUT, type CatalogFindRow, PostgresCatalog } from "@taflux/retrieval";
import type { SystemGit } from "./git-adapter.js";
import { isKnowledgeFile } from "./operations/notes.js";

/**
 * The directory as the server's workflows use it (Teil C, Schritt 7;
 * docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-f3ec6f1, #tfx-be51de3).
 *
 * The directory tells *which* files matter; the server then reads those
 * files, because the file is the truth (§8, Regel 4). To be exact even when
 * the index service has not read the newest commit yet, the files changed
 * since the directory's marker are added (`git diff <marker> HEAD`).
 *
 * `narrow` returns `undefined` whenever that is not possible (no directory,
 * no marker yet, a marker git no longer knows): the caller then reads every
 * file, as before. Never a wrong answer, at worst a slow one.
 */
export interface Directory {
  /**
   * The files to read instead of all: the directory's candidates, without
   * those since removed, plus every knowledge file changed since its marker.
   */
  narrow(candidates: (store: PostgresCatalog) => Promise<string[]>): Promise<string[] | undefined>;
  /**
   * Which of `candidates` are section ids: the directory's answer for
   * unchanged files, `idsOf` for each file changed since its marker. Exact;
   * `undefined` without it (ADR 0099).
   */
  takenIds?(
    candidates: readonly string[],
    idsOf: (path: string) => Promise<string[]>,
  ): Promise<Set<string> | undefined>;
  /**
   * Usage of each term (key `kind\u0000term`): the directory's counts for
   * every unchanged file, `countFile` for each file changed since its
   * marker. Exact; `undefined` when the directory cannot be used.
   */
  termCounts?(countFile: (path: string) => Promise<Map<string, number>>): Promise<Map<string, number> | undefined>;
  /**
   * The directory itself, for the editor's lists (Schritt 10,
   * `find_sections`). Unlike the methods above there is no reading every
   * file when it cannot be used (Entscheid 32): `undefined` means the list
   * is refused. Usable means: a marker git knows, written with the code's
   * layout.
   */
  lists?(): Promise<DirectoryLists | undefined>;
  /**
   * The review list's source (Schritt 10): the stored review facts of the
   * readable bundles, the paths there that may be inbox notes, and the files changed or removed
   * since the directory's marker (to be read from disk). `undefined`: not
   * usable, read the files.
   */
  reviewSource?(
    readable: readonly string[],
    since?: string,
    /** For the rows' `contradicted` (find_sections' review view). */
    roles?: { contradiction: readonly string[]; exception: readonly string[] },
  ): Promise<
    | {
        /** With the columns find_sections shows, texts left out. */
        rows: (CatalogFindRow & { review: Record<string, unknown> })[];
        paths: string[];
        changed: string[];
        removed: string[];
      }
    | undefined
  >;
  /**
   * One page of the review list (Aufgabe C,
   * `PostgresCatalog.reviewQueuePage`): the first `limit` waiting sections
   * of `readable` in the list's order, without the files changed or
   * removed since the directory's marker (`changed`, `removed`: the caller
   * reads those), the held-back imports of `importsIn` counted the same
   * way, and the paths that may be inbox notes. `undefined`: not usable.
   */
  reviewQueue?(q: {
    readable: readonly string[];
    importsIn: readonly string[];
    since?: string;
    surfaced: readonly string[];
    limit: number;
  }): Promise<
    | {
        rows: { path: string; section_id: string; review: Record<string, unknown> }[];
        withheld: number;
        paths: string[];
        changed: string[];
        removed: string[];
      }
    | undefined
  >;
}

/** What `find_sections` reads (Schritt 10). */
export interface DirectoryLists {
  store: PostgresCatalog;
  /** The commit the directory has read up to. */
  marker: string;
  /** The repository's newest commit. */
  head: string | null;
  /**
   * Waits until the directory has read `commit` (or a later one), at most
   * `ms` milliseconds (§6 Frage 6: five seconds). True when it has.
   */
  waitFor(commit: string, ms: number): Promise<boolean>;
}

export class CatalogDirectory implements Directory {
  /**
   * The knowledge files changed and the paths removed since the
   * directory's marker; `undefined` without a usable marker.
   */
  private async since(known?: {
    marker: string | null;
    head: string | null;
  }): Promise<{ changed: string[]; removed: string[] } | undefined> {
    const [marker, head] = known
      ? [known.marker, known.head]
      : await Promise.all([this.store.indexedCommit(), this.git.head()]);
    if (!marker || !head) return undefined;
    if (marker === head) return { changed: [], removed: [] };
    if (!(await this.git.hasCommit(marker))) return undefined;
    const diff = await this.git.diffNameStatus(marker, head);
    return {
      changed: diff.filter((c) => c.status !== "D" && isKnowledgeFile(c.path)).map((c) => c.path),
      removed: diff.flatMap((c) => (c.status === "D" ? [c.path] : c.status === "R" && c.from ? [c.from] : [])),
    };
  }

  private readonly store: PostgresCatalog;

  constructor(
    url: string,
    private readonly git: SystemGit,
  ) {
    this.store = new PostgresCatalog(url, { readOnly: true });
  }

  async narrow(candidates: (store: PostgresCatalog) => Promise<string[]>): Promise<string[] | undefined> {
    try {
      const since = await this.since();
      if (!since) return undefined;
      const removed = new Set(since.removed);
      const listed = (await candidates(this.store)).filter((p) => !removed.has(p));
      return [...new Set([...listed, ...since.changed])].sort();
    } catch {
      return undefined;
    }
  }

  async takenIds(
    candidates: readonly string[],
    idsOf: (path: string) => Promise<string[]>,
  ): Promise<Set<string> | undefined> {
    try {
      const since = await this.since();
      if (!since) return undefined;
      const wanted = new Set(candidates);
      const ids = new Set(await this.store.takenSectionIds(candidates, [...since.changed, ...since.removed]));
      for (const p of since.changed) for (const id of await idsOf(p)) if (wanted.has(id)) ids.add(id);
      return ids;
    } catch {
      return undefined;
    }
  }

  async termCounts(
    countFile: (path: string) => Promise<Map<string, number>>,
  ): Promise<Map<string, number> | undefined> {
    try {
      const since = await this.since();
      if (!since) return undefined;
      const counts = await this.store.termCounts([...since.changed, ...since.removed]);
      for (const path of since.changed) {
        for (const [k, n] of await countFile(path)) {
          counts.set(k, (counts.get(k) ?? 0) + n);
        }
      }
      return counts;
    } catch {
      return undefined;
    }
  }

  async reviewSource(
    readable: readonly string[],
    since?: string,
    roles?: { contradiction: readonly string[]; exception: readonly string[] },
  ) {
    try {
      // The marker first, the rows after it: rows read before the marker
      // could miss a pass the marker already names (its files would be
      // neither read from disk nor up to date). Each step at once.
      const [layout, marker, head] = await Promise.all([
        this.store.layout(),
        this.store.indexedCommit(),
        this.git.head(),
      ]);
      if (layout !== CATALOG_LAYOUT) return undefined;
      const [delta, rows, paths] = await Promise.all([
        this.since({ marker, head }),
        this.store.reviewFacts(readable, since, roles),
        this.store.inboxCandidates(readable),
      ]);
      if (!delta) return undefined;
      return { rows, paths, changed: delta.changed, removed: delta.removed };
    } catch {
      return undefined;
    }
  }

  async reviewQueue(q: {
    readable: readonly string[];
    importsIn: readonly string[];
    since?: string;
    surfaced: readonly string[];
    limit: number;
  }) {
    try {
      // The marker first, then what changed since it, then the rows
      // without those files: the database cuts the list, so a file read
      // from disk must not also take a place among the rows (the page
      // would come out short).
      const [layout, marker, head] = await Promise.all([
        this.store.layout(),
        this.store.indexedCommit(),
        this.git.head(),
      ]);
      if (layout !== CATALOG_LAYOUT) return undefined;
      const delta = await this.since({ marker, head });
      if (!delta) return undefined;
      const [page, paths] = await Promise.all([
        this.store.reviewQueuePage({ ...q, exclude: [...delta.changed, ...delta.removed] }),
        this.store.inboxCandidates(q.readable),
      ]);
      return { ...page, paths, changed: delta.changed, removed: delta.removed };
    } catch {
      return undefined;
    }
  }

  async lists(): Promise<DirectoryLists | undefined> {
    try {
      // At once, not one after the other (each a round trip or a git
      // call; Schritt 10, every step under 100 ms).
      const [marker, layout, head, words] = await Promise.all([
        this.store.indexedCommit(),
        this.store.layout(),
        this.git.head(),
        this.store.hasStoredWords(),
      ]);
      if (!marker || (marker !== head && !(await this.git.hasCommit(marker)))) return undefined;
      // The word search's stored column comes with the index
      // service's next pass: until then refused, as an older layout is.
      if (!words) return undefined;
      // Rows of an older layout lack what the lists show (last_reviewed,
      // own_title); the index service reads everything again on its next
      // pass. Until then: refused, not shown half right.
      if (layout !== CATALOG_LAYOUT) return undefined;
      const read = async (commit: string): Promise<boolean> => {
        const now = await this.store.indexedCommit();
        return !!now && (now === commit || (await this.git.isAncestor(commit, now)));
      };
      return {
        store: this.store,
        marker,
        head,
        waitFor: async (commit, ms) => {
          const until = Date.now() + ms;
          for (;;) {
            if (await read(commit)) return true;
            if (Date.now() >= until) return false;
            await new Promise((r) => setTimeout(r, 100));
          }
        },
      };
    } catch {
      return undefined;
    }
  }

  async close(): Promise<void> {
    await this.store.close();
  }
}

/**
 * The directory of a file system, for workflows deep in a call chain
 * (Schritt 7, part 2): the server registers it with the file system it
 * hands to the tools, so an operation finds it without every caller
 * passing it on. Absent, the operation reads every file as before.
 */
const byFs = new WeakMap<object, Directory>();
export function registerDirectory(fs: object, dir: Directory): void {
  byFs.set(fs, dir);
}
export function directoryOf(fs: object): Directory | undefined {
  return byFs.get(fs);
}

/** The knowledge files to read: narrowed by the directory, or all. */
export async function filesToRead(
  fs: { listFiles(g: string): Promise<string[]> },
  candidates: (store: import("@taflux/retrieval").PostgresCatalog) => Promise<string[]>,
): Promise<string[]> {
  return (await directoryOf(fs)?.narrow(candidates)) ?? (await fs.listFiles("."));
}
