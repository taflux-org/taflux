import {
  type Adapter,
  errorText,
  type HiddenPrecedence,
  type NoteListing,
  type NoteView,
  type QuarantineItem,
  type QuarantineView,
  type ReviewItem,
  type ReviewQueueView,
  type SectionDerived,
  type SectionState,
} from "./adapter.js";
import {
  CONTRADICTION_MARKER,
  contradictionTypes,
  edgeName,
  exceptionTypes,
  loadRelationTerms,
  parallelTypes,
  refinementTypes,
  reverseNames,
  supersedeTypes,
} from "./edges.js";
import { type Category, categoryOf, categoryRank } from "./review.js";

/**
 * The app does not call `loadCorpus` (Schritt 10, Stufe 5): the lists, the counts and the open note come from the
 * server (`find_sections`, `directory_overview`, `note_context`). What
 * follows stays as the reference those tools are held to: the tests run it
 * against the same notes and compare (test/find-sections.integration.
 * test.ts, test/support/reference-lists.ts), and the open note's queue rows
 * still use `reviewRows`.
 *
 * `loadCorpus` reads the whole base (`list_notes`, then `read_note` per
 * file); the reference filters and searches over it in the browser.
 */

export interface CorpusNote {
  file: string;
  title: string;
  /** Directory of the file, without a leading `bundles/`. Navigation only. */
  folder: string;
  frontmatter: Record<string, unknown>;
  sections: NoteView["sections"];
  /**
   * Text written outside taflux (no stored id). Shown to humans only, as plain
   * text, with `adopt_unaddressed_sections` (→ quarantine) as the way in.
   */
  unaddressed?: NoteView["unaddressed"];
  /** The file lies outside every bundle: nothing may be written there. */
  outsideBundles?: boolean;
  /**
   * Per section: precedence edges with a section this person may not read,
   * kind and count only (`read_note`, `precedence_hidden`).
   * The corpus holds only readable notes, so an edge coming FROM an
   * unreadable one is known to the server's index only.
   */
  hiddenPrecedence?: Record<string, HiddenPrecedence[]>;
  /** The note's bundle (ADR 0036): with `derived.scope`, whether a contradiction counts. */
  bundleId?: string;
  /**
   * The file's defaults (`taflux.defaults`). Carried over from `read_note`,
   * so «Defaults…» shows what the server saved.
   */
  defaults?: NoteView["defaults"];
}

export interface Corpus {
  notes: CorpusNote[];
  /**
   * The relation names that mean a contradiction: `contradicts` and every
   * curated term that has it as a synonym (`widerspricht` in the demo).
   * Read from the vocabulary with the notes; without it, `contradicts` only.
   */
  contradictionTypes?: string[];
  /** The relation names that mean an exception (`role: exception`). */
  exceptionTypes?: string[];
  /** The relation names that mean a supersession (`role: supersedes`). */
  supersedeTypes?: string[];
  /** The relation names that mean a refinement (`role: refinement`). */
  refinementTypes?: string[];
  /** The relation names that mean «both hold» (`role: parallel`, ADR 0036). */
  parallelTypes?: string[];
  /** Each relation's name read from the target's end (ADR 0044). */
  reverseNames?: Record<string, string>;
}

/** One section as the lists see it. */
export interface Row {
  file: string;
  noteTitle: string;
  /**
   * The note has no title of its own: the lists say «untitled»
   * and name the file, rather than showing the file name as if it were one.
   */
  noteUntitled?: boolean;
  folder: string;
  id: string;
  title: string;
  depth: number;
  /** The title of the section it stands below in its note; absent at the top. */
  parent?: string;
  body: string;
  state: SectionState;
  /** Trust and the last confirmation are derived by the server (§3.2). */
  derived: Pick<SectionDerived, "trust" | "last_reviewed">;
  /**
   * A live contradiction edge touches this section, from either end. The
   * edge is stored once, at its owner, so this is worked out over the corpus.
   */
  contradicted?: boolean;
  /**
   * A decided exception touches this section: it overrides another rule, or
   * another rule overrides it where it applies. Information, not a warning.
   */
  exception?: boolean;
  /** Present in the review view: the queue row this section stands for. */
  review?: ReviewItem;
  category?: Category;
}

/**
 * The folder of a file for navigation.
 *
 * The common `bundles/` prefix is dropped. The bundle directory is kept, so
 * equally named folders in two bundles stay apart.
 */
export function folderOf(file: string): string {
  const i = file.lastIndexOf("/");
  const dir = i < 0 ? "" : file.slice(0, i);
  return dir.replace(/^bundles\//, "").replace(/^bundles$/, "");
}

/** Whether the note's header carries a title of its own. */
export function hasOwnTitle(frontmatter: Record<string, unknown>): boolean {
  const t = frontmatter.title;
  return typeof t === "string" && t.trim() !== "";
}

function noteTitleOf(view: NoteView, listing?: NoteListing): string {
  const fm = view.frontmatter?.title;
  if (typeof fm === "string" && fm.trim()) return fm;
  if (listing?.title) return listing.title;
  const base = view.file.split("/").pop() ?? view.file;
  return base.replace(/\.md$/, "");
}

function toCorpusNote(view: NoteView, listing?: NoteListing): CorpusNote {
  return {
    file: view.file,
    title: noteTitleOf(view, listing),
    folder: folderOf(view.file),
    frontmatter: view.frontmatter ?? {},
    sections: view.sections,
    ...(view.unaddressed?.length ? { unaddressed: view.unaddressed } : {}),
    ...(listing?.outside_bundles ? { outsideBundles: true } : {}),
    ...(view.defaults ? { defaults: view.defaults } : {}),
    ...(view.bundle_id !== undefined ? { bundleId: view.bundle_id } : {}),
    ...(view.precedence_hidden && Object.keys(view.precedence_hidden).length
      ? { hiddenPrecedence: view.precedence_hidden }
      : {}),
  };
}

const READ_BATCH_SIZE = 8;

/** One note as the corpus holds it, from a note read on its own (Stufe 4). */
export function corpusNoteOf(view: NoteView & { title?: string }): CorpusNote {
  return toCorpusNote(view, view.title ? { file: view.file, title: view.title } : undefined);
}

/** Files holding text written outside taflux, for the quarantine view. */
export function unaddressedNotes(corpus: Corpus): CorpusNote[] {
  return corpus.notes.filter((n) => (n.unaddressed?.length ?? 0) > 0);
}

/**
 * Reads every note. A file that fails is reported and skipped. Not called
 * by the app since Stufe 5 (see the head of this file).
 */
export async function loadCorpus(adapter: Adapter, onError: (message: string) => void = () => {}): Promise<Corpus> {
  const listed = await adapter.callTool("list_notes", {});
  if (listed.isError) throw new Error("list_notes failed");
  const listings = (listed.structuredContent?.notes as NoteListing[] | undefined) ?? [];
  const notes: CorpusNote[] = [];
  // Limits parallel calls; each one reads from disk and may do git work.
  for (let i = 0; i < listings.length; i += READ_BATCH_SIZE) {
    const batch = listings.slice(i, i + READ_BATCH_SIZE);
    const read = await Promise.all(
      batch.map(async (l) => {
        try {
          const res = await adapter.callTool("read_note", {
            file: l.file,
            precedence_hidden: true,
          });
          if (res.isError || !res.structuredContent) {
            onError(`could not read ${l.file}`);
            return null;
          }
          return toCorpusNote(res.structuredContent as unknown as NoteView, l);
        } catch (e) {
          onError(errorText(e));
          return null;
        }
      }),
    );
    for (const n of read) if (n) notes.push(n);
  }
  const terms = await loadRelationTerms(adapter);
  return {
    notes,
    contradictionTypes: contradictionTypes(terms),
    exceptionTypes: exceptionTypes(terms),
    supersedeTypes: supersedeTypes(terms),
    refinementTypes: refinementTypes(terms),
    parallelTypes: parallelTypes(terms),
    reverseNames: reverseNames(terms),
  };
}

/**
 * The section id an edge target names: `sec-…`, or the section of
 * `taflux://bnd_…/sec-…` (ADR 0098). A copy of `parseBundleAddress` from
 * `@taflux/knowledge-store` (a value import would pull node modules into
 * the browser bundle); a test keeps both in agreement. Cutting at the last
 * `:` read `//bnd_…/sec-…` as the id.
 */
export function targetId(to: string): string {
  const [, sectionId] = /^taflux:\/\/[^/?#@:]+\/(sec-[0-9a-f]{4,})$/i.exec(to) ?? [];
  return sectionId ?? to;
}

/**
 * What a contradiction between two sections is at `self`, as the server
 * decides it (`contradictionKindOf`): `parallel` when both rules hold only
 * in their own bundle and the bundles differ (ADR 0036);
 * `contradicted_locally` when `self` holds beyond its bundle and the other
 * only in another one, so it blocks only the other (ADR 0049); else
 * `contradicts`. A side the corpus does not hold counts, as on the server a
 * side of unknown scope (fail-closed).
 */
export function contradictionKindIn(
  corpus: Corpus,
): (self: string, other: string) => "contradicts" | "contradicted_locally" | "parallel" {
  const where = new Map<string, { bundle?: string; scope: string }>();
  for (const n of corpus.notes) {
    for (const s of n.sections) {
      where.set(s.id, {
        ...(n.bundleId !== undefined ? { bundle: n.bundleId } : {}),
        scope: s.derived?.scope ?? "shared",
      });
    }
  }
  return (self, other) => {
    const x = where.get(self);
    const y = where.get(other);
    if (!x || !y || x.bundle === undefined || y.bundle === undefined) return "contradicts";
    if (x.bundle === y.bundle) return "contradicts";
    if (x.scope === "local" && y.scope === "local") return "parallel";
    if (x.scope === "shared" && y.scope === "local") return "contradicted_locally";
    return "contradicts";
  };
}

/** Ids touched by a live contradiction edge, at either end. */
function contradictedIds(corpus: Corpus): Set<string> {
  const kind = contradictionKindIn(corpus);
  return touchedBy(
    corpus,
    new Set(corpus.contradictionTypes ?? [CONTRADICTION_MARKER]),
    (self, other) => kind(self, other) === "contradicts",
  );
}

/** Ids touched by a live exception edge, at either end. */
function exceptionIds(corpus: Corpus): Set<string> {
  return touchedBy(corpus, new Set(corpus.exceptionTypes ?? []));
}

/**
 * Ids touched by a live edge of one of `types`, at either end. Only between
 * current sections: a contradiction to archive is history (docs/entwurf/vorrang.md).
 */
function touchedBy(
  corpus: Corpus,
  types: ReadonlySet<string>,
  /**
   * Whether the edge marks `self` (contradictions: ADR 0036, each end for
   * itself, ADR 0049).
   */
  marks: (self: string, other: string) => boolean = () => true,
): Set<string> {
  const out = new Set<string>();
  if (types.size === 0) return out;
  const known = new Set<string>();
  const current = new Set<string>();
  for (const n of corpus.notes) {
    for (const s of n.sections) {
      known.add(s.id);
      if (s.state.validity === "current") current.add(s.id);
    }
  }
  for (const n of corpus.notes) {
    for (const s of n.sections) {
      if (!current.has(s.id)) continue;
      for (const e of s.state.edges ?? []) {
        if (!types.has(e.type) || e.state === "removed") continue;
        const to = targetId(e.to);
        if (known.has(to) && !current.has(to)) continue;
        if (marks(s.id, to)) out.add(s.id);
        if (marks(to, s.id)) out.add(to);
      }
    }
  }
  return out;
}

/** The section at `i` stands below the nearest one before it with a higher heading. */
function parentOf(sections: readonly { title: string; depth: number }[], i: number): { parent?: string } {
  const at = sections[i];
  const parent = at && sections.slice(0, i).findLast((s) => s.depth < at.depth);
  return parent ? { parent: parent.title } : {};
}

export function rowsOf(corpus: Corpus): Row[] {
  const contradicted = contradictedIds(corpus);
  const exceptions = exceptionIds(corpus);
  return corpus.notes.flatMap((n) =>
    n.sections.map((s, i) => ({
      file: n.file,
      noteTitle: n.title,
      ...(hasOwnTitle(n.frontmatter) ? {} : { noteUntitled: true }),
      folder: n.folder,
      id: s.id,
      title: s.title,
      depth: s.depth,
      ...parentOf(n.sections, i),
      body: s.body,
      state: s.state,
      derived: s.derived,
      // An open contradiction is review work wherever the section is listed,
      // so `prüfgrund:widerspruch` finds every one of them (docs/entwurf/vorrang.md).
      ...(contradicted.has(s.id) ? { contradicted: true, category: "contradiction" as const } : {}),
      ...(exceptions.has(s.id) ? { exception: true } : {}),
    })),
  );
}

export async function loadReviewQueue(adapter: Adapter, cutoff: string): Promise<ReviewQueueView> {
  const res = await adapter.callTool("list_review_queue", {
    since: `${cutoff}T00:00:00Z`,
  });
  if (res.isError) throw new Error("list_review_queue failed");
  const v = res.structuredContent as unknown as Partial<ReviewQueueView> | undefined;
  return {
    items: v?.items ?? [],
    withheld_imports: v?.withheld_imports ?? 0,
    inbox: v?.inbox ?? [],
  };
}

export async function loadQuarantine(adapter: Adapter, token?: string): Promise<QuarantineItem[]> {
  const res = await adapter.callTool("list_quarantine", token ? { token } : {});
  if (res.isError) throw new Error("list_quarantine failed");
  const view = res.structuredContent as unknown as QuarantineView | undefined;
  return view?.items ?? [];
}

/**
 * The review view's rows (E-UX2): exactly one row per queue item.
 *
 * Rows are joined with the corpus for depth, body and full state. An item
 * whose file is not in the corpus (not loaded yet, or moved) still gets a row
 * from the queue's own fields, so nothing fetched is dropped.
 *
 * Order: documents by their most urgent category (`categoryRank`), then by
 * title; within a document, document order.
 */
export function reviewRows(
  items: readonly ReviewItem[],
  corpus: Corpus,
  /**
   * The sections a live contradiction touches, when the corpus is not the
   * whole base (Schritt 10, Stufe 4: the open note alone, with this set
   * from the server). Absent: worked out over the corpus.
   */
  touched?: ReadonlySet<string>,
): Row[] {
  const byFile = new Map(corpus.notes.map((n) => [n.file, n]));
  const contradicted = touched ?? contradictedIds(corpus);
  const exceptions = exceptionIds(corpus);
  const rows: Row[] = items.map((item) => {
    const note = byFile.get(item.file);
    const at = note?.sections.findIndex((s) => s.id === item.section_id) ?? -1;
    const sec = note?.sections[at];
    const fileName = item.file.split("/").pop()?.replace(/\.md$/, "");
    return {
      file: item.file,
      noteTitle: note?.title ?? fileName ?? item.file,
      folder: note?.folder ?? folderOf(item.file),
      id: item.section_id,
      title: sec?.title ?? item.title,
      depth: sec?.depth ?? 1,
      ...parentOf(note?.sections ?? [], at),
      body: sec?.body ?? "",
      state: sec?.state ?? stateFromQueueItem(item),
      derived: sec?.derived ?? {
        trust: item.trust,
        ...(item.last_reviewed ? { last_reviewed: item.last_reviewed } : {}),
      },
      ...(contradicted.has(item.section_id) ? { contradicted: true } : {}),
      ...(exceptions.has(item.section_id) ? { exception: true } : {}),
      review: item,
      category: contradicted.has(item.section_id) ? "contradiction" : categoryOf(item),
    };
  });
  const LOWEST_URGENCY = 99;
  const urgency = new Map<string, number>();
  for (const r of rows) {
    // biome-ignore lint/style/noNonNullAssertion: every row of this list got a category just above.
    const rank = categoryRank(r.category!);
    const current = urgency.get(r.file) ?? LOWEST_URGENCY;
    urgency.set(r.file, Math.min(current, rank));
  }
  const position = (r: Row): number => {
    const note = byFile.get(r.file);
    const i = note ? note.sections.findIndex((s) => s.id === r.id) : -1;
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  const urgencyOf = (r: Row): number => urgency.get(r.file) ?? LOWEST_URGENCY;
  return rows.sort(
    (a, b) =>
      urgencyOf(a) - urgencyOf(b) ||
      a.noteTitle.localeCompare(b.noteTitle) ||
      a.file.localeCompare(b.file) ||
      position(a) - position(b),
  );
}

/** Fallback state for a queue item whose section is not in the corpus. */
function stateFromQueueItem(item: ReviewItem): SectionState {
  return {
    id: item.section_id,
    validity: item.validity as SectionState["validity"],
    curation: "human_only",
    ...(item.tier ? { tier: item.tier } : {}),
    ...(item.type ? { type: item.type } : {}),
  };
}

export interface Group<T> {
  file: string;
  title: string;
  /** No title of its own (see `Row.noteUntitled`). */
  untitled?: boolean;
  folder: string;
  rows: T[];
}

/**
 * Groups rows by document, in order of first appearance. The group head names
 * the file even when only a subsection passed the filter.
 */
export function groupByNote<
  T extends {
    file: string;
    noteTitle: string;
    noteUntitled?: boolean;
    folder: string;
  },
>(rows: readonly T[]): Group<T>[] {
  const groups = new Map<string, Group<T>>();
  for (const r of rows) {
    let group = groups.get(r.file);
    if (!group) {
      group = {
        file: r.file,
        title: r.noteTitle,
        ...(r.noteUntitled ? { untitled: true } : {}),
        folder: r.folder,
        rows: [],
      };
      groups.set(r.file, group);
    }
    group.rows.push(r);
  }
  return [...groups.values()];
}

/**
 * Indentation levels (0–2) for the rows of one group.
 *
 * Counted from the ancestors in the list, not from the heading level: a note
 * that starts with an h3 stands flush left. Only for rows that are every
 * section of the note, in its order (`listsWholeNotes`): with an h2 left out,
 * its h3 would be counted below the h2 before it.
 */
export function indentLevels(rows: readonly { depth: number }[]): number[] {
  const stack: number[] = [];
  return rows.map((r) => {
    for (let top = stack.at(-1); top !== undefined && top >= r.depth; top = stack.at(-1)) stack.pop();
    const level = Math.min(stack.length, 2);
    stack.push(r.depth);
    return level;
  });
}

/**
 * What lists call a note: its title, or without one the file's name. Not the
 * first heading, which stands right below it in the list, and not the whole
 * path, which stands beside it.
 */
export const noteName = (n: { file: string; noteTitle: string; noteUntitled?: boolean }): string =>
  n.noteUntitled || n.noteTitle === n.file ? (n.file.split("/").pop() ?? n.file) : n.noteTitle;

/** One curated edge at a section, as the reading view names it. */
export interface EdgeBrief {
  /** `out`: this section holds the edge; `in`: another one points here. */
  dir: "out" | "in";
  type: string;
  /**
   * The edge's name read from this section (ADR 0044): the term when it
   * holds the edge, the vocabulary's `reverse` when another one points here.
   */
  name: string;
  /** The other end. Empty title: not in the corpus (another space). */
  file: string;
  id: string;
  title: string;
  /** Still a proposal (an agent's), not yet decided by a human. */
  proposed: boolean;
  /**
   * Why the two belong together, and what the vocabulary reads into the
   * type. Carried for the details of a section being read
   * («Details ▸»): who takes precedence is said there without asking the
   * server.
   */
  note?: string;
  role?: "contradiction" | "exception" | "supersedes";
}

/**
 * The curated edges of every section, both directions, for the one line
 * under a section's title in the reading view. Removed
 * edges are left out; an edge between two sections is listed at both.
 */
export function edgeBriefs(corpus: Corpus): Map<string, EdgeBrief[]> {
  const where = new Map<string, { file: string; title: string }>();
  for (const n of corpus.notes) {
    for (const s of n.sections) where.set(s.id, { file: n.file, title: s.title });
  }
  const out = new Map<string, EdgeBrief[]>();
  const add = (id: string, brief: EdgeBrief): void => {
    const list = out.get(id);
    if (list) list.push(brief);
    else out.set(id, [brief]);
  };
  const contra = new Set(corpus.contradictionTypes ?? [CONTRADICTION_MARKER]);
  const exception = new Set(corpus.exceptionTypes ?? []);
  const supersede = new Set(corpus.supersedeTypes ?? []);
  for (const n of corpus.notes) {
    for (const s of n.sections) {
      for (const e of s.state.edges ?? []) {
        if (e.state === "removed") continue;
        const to = targetId(e.to);
        const other = where.get(to);
        const proposed = e.state === "proposed";
        const extra = {
          ...(e.note ? { note: e.note } : {}),
          ...(contra.has(e.type)
            ? { role: "contradiction" as const }
            : exception.has(e.type)
              ? { role: "exception" as const }
              : supersede.has(e.type)
                ? { role: "supersedes" as const }
                : {}),
        };
        add(s.id, {
          dir: "out",
          type: e.type,
          name: edgeName(e.type, false, corpus.reverseNames),
          file: other?.file ?? "",
          id: to,
          title: other?.title ?? "",
          proposed,
          ...extra,
        });
        if (other) {
          add(to, {
            dir: "in",
            type: e.type,
            name: edgeName(e.type, true, corpus.reverseNames),
            file: n.file,
            id: s.id,
            title: s.title,
            proposed,
            ...extra,
          });
        }
      }
    }
  }
  return out;
}

/** A section whose text links to another one. */
export interface MentionBrief {
  file: string;
  id: string;
  title: string;
}

/**
 * Link targets in a text: `](…sec-xxxx)` in any address form (`sec-…`,
 * `/pfad.md#sec-…`, `taflux://bnd_…/sec-…`). Section ids are unique across the
 * base, so the id alone names the target; the form does not matter. Same
 * pattern as the server's `anchorHash` (knowledge-store derive.ts).
 */
const LINK_TARGET = /\]\(\s*[^)\s]*?(sec-[0-9a-f]{4,})\s*\)/g;

/**
 * Who links to each section: the inward mentions, from the texts of every
 * loaded note (for «Details ▸» while reading). Worked out in
 * the browser so opening the details costs no server call; the section in
 * work still asks the server (`list_relations`, «Inward mentions»), which
 * also sees what this corpus does not hold. A section linking to itself is
 * not a mention; two links from the same section count once.
 */
export function incomingMentions(corpus: Corpus): Map<string, MentionBrief[]> {
  const out = new Map<string, MentionBrief[]>();
  for (const n of corpus.notes) {
    for (const s of n.sections) {
      const seen = new Set<string>();
      for (const m of s.body.matchAll(LINK_TARGET)) {
        // biome-ignore lint/style/noNonNullAssertion: group 1 of LINK_TARGET is not optional, so a match has it.
        const to = m[1]!;
        if (to === s.id || seen.has(to)) continue;
        seen.add(to);
        const list = out.get(to);
        const brief = { file: n.file, id: s.id, title: s.title };
        if (list) list.push(brief);
        else out.set(to, [brief]);
      }
    }
  }
  return out;
}

/** The axes the note's base values are shown for, in this order. */
export const BASE_AXES = ["kind", "classification", "validity", "bindingness", "maintenance"] as const;
export type BaseAxis = (typeof BASE_AXES)[number];

/** The stored field behind each base axis. */
const BASE_FIELD: Record<BaseAxis, "type" | "classification" | "validity" | "tier" | "curation"> = {
  kind: "type",
  classification: "classification",
  validity: "validity",
  bindingness: "tier",
  maintenance: "curation",
};

/** A section's value on a base axis (stored, not derived). */
export function axisValue(state: SectionState, axis: BaseAxis): string | undefined {
  const v = state[BASE_FIELD[axis]];
  return typeof v === "string" && v !== "" ? v : undefined;
}

/**
 * The note's base values («Grundwerte»): per axis the
 * value most sections of the note have; a tie goes to the value that comes
 * first in the file. Shown once at the top, so a section only shows where
 * it differs.
 *
 * Display only, never stored. Stored file defaults (`taflux.defaults`) know
 * owner, review rhythm and a curation cap; type, classification and the
 * rest are required per section. Making them defaults would change the
 * schema, the commit gate and the export, for nothing the display does not
 * already give. An axis no section has a value for is left out.
 */
export function baseValuesOf(sections: readonly { state: SectionState }[]): Partial<Record<BaseAxis, string>> {
  const out: Partial<Record<BaseAxis, string>> = {};
  for (const axis of BASE_AXES) {
    const counts = new Map<string, number>();
    for (const s of sections) {
      const v = axisValue(s.state, axis);
      if (v !== undefined) counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    let best: string | undefined;
    let bestCount = 0;
    // Map keeps first-seen order, so `>` leaves a tie to the earlier value.
    for (const [v, c] of counts) {
      if (c > bestCount) {
        best = v;
        bestCount = c;
      }
    }
    if (best !== undefined) out[axis] = best;
  }
  return out;
}

/** The ids, in `corpus`, touched by a live contradiction edge. */
export function contradictedSectionIds(corpus: Corpus): Set<string> {
  return contradictedIds(corpus);
}

/**
 * The kinds of line under a hit in the result list, in the
 * order they are shown: what limits this rule
 * first.
 */
export const PRECEDENCE_KINDS = [
  "has_exception",
  "contradicts",
  // ADR 0049: at a rule that holds beyond its bundle, contradicted by one
  // that holds only in another bundle; it holds here, there it is open.
  "contradicted_locally",
  "exception_to",
  // ADR 0047: an exception across bundles that does not hold, from the
  // server only (find_sections, `exceptionKind`). This reference over the
  // loaded notes has no fingerprints and names every exception as before;
  // the demo it is compared on has only exceptions that hold.
  "exception_requested",
  "exception_lapsed",
  "exception_rejected",
  "refined_by",
  "refines",
  // ADR 0036: both hold, each where it is meant to.
  "parallel",
] as const;
export type PrecedenceKind = (typeof PRECEDENCE_KINDS)[number];

/** One line under a hit: one kind, every other side of that kind. */
export interface PrecedenceLine {
  kind: PrecedenceKind;
  others: { file: string; id: string; title: string; proposed: boolean }[];
}

/** What the result list says about precedence under one section. */
export interface PrecedenceBrief {
  lines: PrecedenceLine[];
}

/**
 * Per section: its exceptions, contradictions and refinements, the same
 * kinds the search names to a model (`precedence`, docs/entwurf/vorrang.md#tfx-b0d34e4), so
 * that whoever sees the general rule in the list learns there that it is
 * not the last word.
 *
 * Worked out over the corpus, like the markers: an edge is stored once, at
 * its owner. Only between current sections; an edge whose other side is
 * not in the corpus (unreadable, another trust space, or gone) gives no
 * line here, and none is counted (ADR 0037): the open note says so.
 */
export function precedenceBriefs(corpus: Corpus): Map<string, PrecedenceBrief> {
  const contra = new Set(corpus.contradictionTypes ?? [CONTRADICTION_MARKER]);
  const exception = new Set(corpus.exceptionTypes ?? []);
  const refinement = new Set(corpus.refinementTypes ?? []);
  const parallel = new Set(corpus.parallelTypes ?? []);
  const contraKind = contradictionKindIn(corpus);
  const where = new Map<string, { file: string; title: string }>();
  const current = new Set<string>();
  for (const n of corpus.notes) {
    for (const s of n.sections) {
      where.set(s.id, { file: n.file, title: s.title });
      if (s.state.validity === "current") current.add(s.id);
    }
  }
  const byId = new Map<string, Map<PrecedenceKind, PrecedenceLine>>();
  const add = (id: string, kind: PrecedenceKind, other: PrecedenceLine["others"][number]): void => {
    let kinds = byId.get(id);
    if (!kinds) {
      kinds = new Map();
      byId.set(id, kinds);
    }
    const line = kinds.get(kind);
    if (line) line.others.push(other);
    else kinds.set(kind, { kind, others: [other] });
  };
  for (const n of corpus.notes) {
    for (const s of n.sections) {
      if (!current.has(s.id)) continue;
      for (const e of s.state.edges ?? []) {
        if (e.state === "removed") continue;
        const to = targetId(e.to);
        const other = where.get(to);
        if (!other || !current.has(to)) continue;
        const proposed = e.state === "proposed";
        const there = {
          file: other.file,
          id: to,
          title: other.title,
          proposed,
        };
        const here = { file: n.file, id: s.id, title: s.title, proposed };
        if (exception.has(e.type)) {
          add(s.id, "exception_to", there);
          add(to, "has_exception", here);
        } else if (contra.has(e.type)) {
          // Each end for itself (ADR 0036, ADR 0049).
          add(s.id, contraKind(s.id, to), there);
          add(to, contraKind(to, s.id), here);
        } else if (parallel.has(e.type)) {
          add(s.id, "parallel", there);
          add(to, "parallel", here);
        } else if (refinement.has(e.type)) {
          add(s.id, "refines", there);
          add(to, "refined_by", here);
        }
      }
    }
  }
  const out = new Map<string, PrecedenceBrief>();
  for (const n of corpus.notes) {
    for (const s of n.sections) {
      if (!current.has(s.id)) continue;
      const kinds = byId.get(s.id);
      if (!kinds) continue;
      out.set(s.id, {
        lines: PRECEDENCE_KINDS.flatMap((k) => {
          const line = kinds.get(k);
          return line ? [line] : [];
        }),
      });
    }
  }
  return out;
}
