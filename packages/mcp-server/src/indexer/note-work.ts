import {
  addressableView,
  noteStateOf,
  parseDocument,
  type IndexEntry,
  type ParsedDocument,
  type TrustSpace,
} from "@taflux/knowledge-store";
import {
  entriesForNote,
  unresolvedEdgesForNote,
  type CatalogNote,
  type CatalogTerm,
  type UnresolvedEdge,
} from "@taflux/retrieval";

import { catalogNoteFor, termsOfNote } from "./catalog-rows.js";

/**
 * The work of the index service for one note that depends on nothing but
 * the note, its bundle and the spaces (ADR 0056): one function for the main
 * process and the worker threads, so both give the same.
 */

/** One note's bundle, as the rows need it. */
export interface NoteBundle {
  path: string;
  bundle_id: string;
  /** Its reader circle: the partition of its rows (ADR 0071). */
  readers: readonly string[];
  scope: "local" | "shared";
}

/**
 * One note's entries and its edges before their far ends are located, as
 * `space` admits them (`undefined`: every section, as the first filter is
 * switched off for a test). The edges are those of the admitted sections.
 */
export function entriesAndRefs(
  rel: string,
  parsed: ParsedDocument,
  bundle: NoteBundle | undefined,
  space: TrustSpace | undefined,
): { entries: IndexEntry[]; refs: UnresolvedEdge[] } {
  // As readView(md) and noteStateOf(parseDocument(md)) give them.
  const doc = addressableView(parsed);
  const note = noteStateOf(parsed);
  const entries = entriesForNote(
    rel,
    doc,
    note,
    bundle ? { path: bundle.path, bundle_id: bundle.bundle_id, readers: bundle.readers } : undefined,
    space,
  );
  const refs = unresolvedEdgesForNote(
    rel,
    doc,
    note,
    new Set(entries.map((e) => e.section_id)),
    bundle?.path,
  );
  return { entries, refs };
}

/**
 * The terms of a note for the term counts of a filtering space, as
 * `termsOfNote(readView(md), noteStateOf(readView(md)))` gives them.
 */
export function termsOfParsed(parsed: ParsedDocument): CatalogTerm[] {
  const doc = addressableView(parsed);
  return termsOfNote(doc, noteStateOf(doc));
}

export interface NoteJob {
  rel: string;
  md: string;
  /** The git blob hash; needed for the directory's row. */
  blob?: string;
  bundle?: NoteBundle;
}

export interface NoteWorkContext {
  /** The spaces to work out entries and edges for. */
  spaces: TrustSpace[];
  /** `breakFirstFilterForTest`: as if the first filter admitted all. */
  breakFirstFilter: boolean;
}

export interface NoteResult {
  rel: string;
  /** The section ids in the note (with an id), in order. */
  ids: string[];
  /** Per space name. */
  spaces: Record<string, { entries: IndexEntry[]; refs: UnresolvedEdge[] }>;
  terms: CatalogTerm[];
  /** The directory's row; absent without a blob. */
  catalog?: CatalogNote;
  /** What `catalogNoteFor` reported (a doubled section id), in order. */
  log: string[];
  /**
   * The note could not be worked out (unreadable header). The caller then
   * works it out itself, and fails exactly as without workers.
   */
  error?: string;
}

/** Everything the index service works out from one note (ADR 0056). */
export function computeNote(job: NoteJob, ctx: NoteWorkContext): NoteResult {
  const log: string[] = [];
  try {
    const parsed = parseDocument(job.md);
    const spaces: NoteResult["spaces"] = {};
    for (const space of ctx.spaces) {
      spaces[space.name] = entriesAndRefs(
        job.rel,
        parsed,
        job.bundle,
        ctx.breakFirstFilter ? undefined : space,
      );
    }
    const out: NoteResult = {
      rel: job.rel,
      ids: parsed.sections.flatMap((s) => (s.id ? [s.id] : [])),
      spaces,
      terms: termsOfParsed(parsed),
      log,
    };
    if (job.blob) {
      out.catalog = catalogNoteFor(job.rel, job.md, job.blob, job.bundle ?? null, (l) => log.push(l), parsed);
    }
    return out;
  } catch (err) {
    return { rel: job.rel, ids: [], spaces: {}, terms: [], log, error: String((err as Error)?.message ?? err) };
  }
}
