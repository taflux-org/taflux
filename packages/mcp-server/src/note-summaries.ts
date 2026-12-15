/**
 * What the generated files of a bundle need from one note, kept under the
 * hash of the note's content (docs/adr/0042-abgeleitete-dateien-aus-auszuegen.md).
 *
 * A bundle's `index.md` holds one line per note (title, description), its
 * referrer register the outgoing edges of its sections. Both depend on each
 * file's content alone. Parsing every note of the repository on every
 * write would cost about 50 s per write at 10 000 notes. Here each content
 * is parsed once; the summary is kept under
 * its git blob hash, the same hash `git ls-tree` gives without reading the
 * file. The same hash means the same content, so a summary never goes
 * stale and is never changed, only added.
 *
 * The summary leaves out the path: a note without a title is listed under
 * its path, which the caller adds (`titleOf`).
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import {
  listSections,
  noteStateOf,
  parseDocument,
  type FileSystemPort,
} from "@taflux/knowledge-store";

/**
 * Raise when what a summary holds or how it is read from a note changes:
 * the stored summaries of the old version are then not read any more.
 */
export const SUMMARY_VERSION = 1;

export interface NoteSummary {
  /** The frontmatter `title` or the first `#` heading; none: the path. */
  title?: string;
  /** The frontmatter `description`, for the index entry (OKF §8). */
  description?: string;
  /** The sections that have edges, with them (for the referrer register). */
  sections: { id: string; edges: { type: string; to: string }[] }[];
}

/** The git blob hash of a text: the hash `git ls-tree` and `hash-object` give. */
export function gitBlobHash(text: string): string {
  const body = Buffer.from(text, "utf8");
  return createHash("sha1")
    .update(`blob ${body.length}\0`)
    .update(body)
    .digest("hex");
}

/** How many notes were parsed for a summary in this process (tests). */
let parses = 0;
export function summaryParses(): number {
  return parses;
}

/** One parse of the note: what `index.md` and the register take from it. */
export function summarizeNote(text: string): NoteSummary {
  parses++;
  const doc = parseDocument(text);
  const fmTitle = doc.frontmatter.title;
  const title =
    typeof fmTitle === "string" && fmTitle.trim()
      ? fmTitle
      : listSections(doc).find((s) => s.depth === 1)?.title;
  const d = doc.frontmatter.description;
  const description = typeof d === "string" && d.trim() ? d.trim() : undefined;
  const sections = noteStateOf(doc)
    .sections.filter((s) => (s.edges ?? []).length > 0)
    .map((s) => ({
      id: s.id,
      // biome-ignore lint/style/noNonNullAssertion: the filter above keeps only sections with edges.
      edges: s.edges!.map((e) => ({ type: e.type, to: e.to })),
    }));
  return {
    ...(title !== undefined ? { title } : {}),
    ...(description !== undefined ? { description } : {}),
    sections,
  };
}

/** The title an index entry shows: the note's own, else its path. */
export function titleOf(file: string, summary: NoteSummary | null): string {
  return summary?.title ?? file;
}

/** Whether two summaries give the same index line and register entries. */
export function sameSummary(a: NoteSummary | null, b: NoteSummary | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The summaries of this process, shared by every server built in it: a
 * summary depends on the content alone, so one repository's entry is right
 * for any other. Bounded, so a long-running server does not grow without
 * end; past the bound it starts over and reads the stored summaries again.
 */
const MEMORY = new Map<string, NoteSummary>();
const MEMORY_MAX = 200_000;

function remember(hash: string, s: NoteSummary): void {
  if (MEMORY.size >= MEMORY_MAX) MEMORY.clear();
  MEMORY.set(hash, s);
}

/**
 * Summaries stored in the repository's `.taflux/` folder, one file per
 * bundle, so a restarted server does not parse every note again. One file
 * per bundle, not one per note: `listFiles(".")`, which every write calls,
 * walks `.taflux/` too, and 10 000 small files there would slow it.
 *
 * Written only when `.taflux/` is ignored by git; otherwise the store stays
 * in memory. Two processes may write the same file: the last one wins and
 * the other's new entries are parsed again next time. Nothing is lost that
 * matters, since every entry can be computed from the note.
 */
export class SummaryStore {
  private readonly loaded = new Set<string>();
  private readonly dirty = new Set<string>();
  private readonly perBundle = new Map<string, Map<string, NoteSummary>>();

  constructor(private readonly dir: string | null) {}

  /** The store for a file system: on disk for a work tree, else in memory. */
  static async forFs(fs: FileSystemPort): Promise<SummaryStore> {
    const root = (fs as { rootPath?: unknown }).rootPath;
    if (typeof root !== "string") return new SummaryStore(null);
    let ignored = false;
    try {
      const gi = await readFile(join(root, ".gitignore"), "utf8");
      ignored = gi.split(/\r?\n/).some((l) => l.trim() === ".taflux/" || l.trim() === "/.taflux/");
    } catch {
      ignored = false;
    }
    return new SummaryStore(
      ignored ? join(root, ".taflux", "cache", `summaries-v${SUMMARY_VERSION}`) : null,
    );
  }

  private async bundleMap(bundleId: string): Promise<Map<string, NoteSummary>> {
    let m = this.perBundle.get(bundleId);
    if (!m) {
      m = new Map();
      this.perBundle.set(bundleId, m);
    }
    if (this.dir && !this.loaded.has(bundleId)) {
      this.loaded.add(bundleId);
      try {
        const raw = JSON.parse(
          await readFile(join(this.dir, `${bundleId}.json`), "utf8"),
        ) as Record<string, NoteSummary>;
        for (const [h, s] of Object.entries(raw)) {
          m.set(h, s);
          remember(h, s);
        }
      } catch {
        // No file yet, or unreadable: the summaries are parsed again.
      }
    }
    return m;
  }

  /**
   * The summary of a content with this hash; `text` is read only when the
   * hash is not known yet. `hash` undefined: computed from the text.
   */
  async get(
    bundleId: string,
    hash: string | undefined,
    text: () => Promise<string | null>,
  ): Promise<{ hash: string; summary: NoteSummary } | null> {
    const m = await this.bundleMap(bundleId);
    if (hash !== undefined) {
      const known = MEMORY.get(hash) ?? m.get(hash);
      if (known) {
        if (!m.has(hash)) {
          m.set(hash, known);
          this.dirty.add(bundleId);
        }
        return { hash, summary: known };
      }
    }
    const t = await text();
    if (t === null) return null;
    const h = gitBlobHash(t);
    const known = MEMORY.get(h) ?? m.get(h);
    const summary = known ?? summarizeNote(t);
    remember(h, summary);
    if (!m.has(h)) {
      m.set(h, summary);
      this.dirty.add(bundleId);
    }
    return { hash: h, summary };
  }

  /**
   * Writes the stored summaries of the bundles that got new entries,
   * keeping only those of the hashes still in use (`inUse`), so the file
   * does not grow with every old version of a note.
   */
  async save(bundleId: string, inUse: ReadonlySet<string>): Promise<void> {
    if (!this.dir || !this.dirty.has(bundleId)) return;
    this.dirty.delete(bundleId);
    const m = this.perBundle.get(bundleId) ?? new Map();
    const keep: Record<string, NoteSummary> = {};
    for (const h of [...inUse].sort()) {
      const s = m.get(h);
      if (s) keep[h] = s;
    }
    try {
      await mkdir(this.dir, { recursive: true });
      const file = join(this.dir, `${bundleId}.json`);
      const tmp = `${file}.${process.pid}.tmp`;
      await writeFile(tmp, JSON.stringify(keep), "utf8");
      await rename(tmp, file);
    } catch {
      // A store that cannot be written costs time at the next start, not
      // correctness: every entry can be computed from its note.
    }
  }
}
