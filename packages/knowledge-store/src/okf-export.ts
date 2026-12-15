import { Document } from "yaml";

import type {
  Edge,
  NoteState,
  ParsedDocument,
  SectionState,
  Vocabulary,
} from "./types.js";
import type { BundleInfo } from "./bundles.js";
import { isFilteringSpace, type TrustSpace } from "./trust-spaces.js";
import {
  serializeDocument,
  removeSection,
  unaddressedSections,
} from "./markdown.js";
import {
  headerOf,
  noteStateOf,
  withHeader,
  type NoteHeader,
} from "./header.js";
import {
  composeHeader,
  deriveSection,
  reviewIntervalOf,
  sectionAdmittedTo,
} from "./derive.js";
import { withSections } from "./note-state.js";

/**
 * Export of a bundle as OKF v0.2 (ADR 0068, point 12): FILTERING, not
 * translating.
 *
 * Every file in the repository already is an OKF concept with honest native
 * fields, so there is nothing to translate. The export only removes what may
 * not leave the house and recomputes the fold over what is left:
 *
 *  1. sections with `validity: retired` — from the text AND the header;
 *  2. sections the target space does not admit (level, trust, quarantine) —
 *     the same predicate as the index build (`sectionAdmittedTo`);
 *  3. the fold (§3.3) is recomputed over the rest — so `status`, `verified`
 *     and `stale_after` describe exactly the exported text;
 *  4. `taflux.omitted: { count, reasons }` where something was removed;
 *  5. `plain`: drop the `taflux:` block and `sources[].taflux`; the native
 *     fields stay right because they were computed before.
 *
 * Without a filter (an open space, nothing retired, nothing quarantined) the
 * output is byte-identical to the repository: the evidence that the
 * repository is native, kept as a CI test.
 *
 * The former export translated a sidecar into OKF fields and needed the
 * operator to attribute confirmations; a missing operator aborted the export
 * (`requireOperator`). Attribution now happens at confirmation time — the
 * entry already names its actor — so the export no longer needs the operator
 * (§6, last paragraph).
 */

/** A file as it leaves the bundle. */
export interface ExportedFile {
  /** Path relative to the exported bundle root. */
  file: string;
  markdown: string;
}

export interface ExportInput {
  bundle: BundleInfo;
  /** Every knowledge note of this bundle, with its parsed document. */
  notes: { file: string; doc: ParsedDocument }[];
  /** The target space; undefined or open = no level/trust filter. */
  space?: TrustSpace;
  vocab?: Vocabulary;
  /** Drop the producer block (`--plain`). */
  plain?: boolean;
  /**
   * Whether an exception with an approval block holds now (ADR 0047), for
   * `file#sectionId` and its edge; worked out by the caller, who has the
   * whole repository (the rule lies in another bundle). Without it no such
   * exception leaves the house (fail-closed).
   */
  exceptionHolds?: (file: string, sectionId: string, edge: Edge) => boolean;
  /**
   * Whether the confirmation block of an edge still holds for both texts
   * now (ADR 0048), worked out by the caller (the far end may lie in
   * another bundle). Without it every such edge leaves as a proposal
   * (fail-closed: the receiver is not told a person vouched for it).
   */
  confirmationHolds?: (file: string, sectionId: string, edge: Edge) => boolean;
}

export interface ExportResult {
  files: ExportedFile[];
  /** Files left out entirely, with the reason. */
  omitted: { file: string; reason: string }[];
  warnings: string[];
}

/** Why one section is filtered out, if it is. */
export function omissionReasonFor(
  state: SectionState,
  body: string,
  note: NoteState,
  fileType: string | undefined,
  space: TrustSpace | undefined,
  vocab: Vocabulary | undefined,
): string | undefined {
  if (state.validity === "retired") return "retired";
  if (state.quarantine !== undefined) return "quarantine";
  const d = deriveSection(
    state,
    body,
    reviewIntervalOf(state, note, vocab, fileType),
  );
  if (!sectionAdmittedTo(space, state, d)) return "space";
  return undefined;
}

/** Filters one note; returns null when nothing is left to export. */
export function exportNote(
  file: string,
  doc: ParsedDocument,
  opts: {
    space?: TrustSpace;
    vocab?: Vocabulary;
    plain?: boolean;
    /**
     * For cross-file edges (`bnd_…:sec-…`): whether the far end is in this
     * export. An edge to a section the receiver does not get would hand it an
     * id it must not learn, so it is dropped. Without it, all are kept.
     */
    exportsTarget?: (to: string) => boolean;
    /** See `ExportInput.exceptionHolds`. */
    exceptionHolds?: (file: string, sectionId: string, edge: Edge) => boolean;
    /** See `ExportInput.confirmationHolds`. */
    confirmationHolds?: (file: string, sectionId: string, edge: Edge) => boolean;
  },
): { markdown: string; removed: number; reasons: string[] } | null {
  const note = noteStateOf(doc);
  const header = headerOf(doc);
  const bodies = new Map(doc.sections.map((s) => [s.id, s.body] as const));

  const reasons = new Set<string>();
  const removedIds: string[] = [];
  for (const s of note.sections) {
    const why = omissionReasonFor(
      s,
      bodies.get(s.id) ?? "",
      note,
      header.type,
      opts.space,
      opts.vocab,
    );
    if (why) {
      removedIds.push(s.id);
      reasons.add(why);
    }
  }

  // A superseded section whose successor does not leave the house would name
  // the successor's id; it stays home as well (repeat until stable, since a
  // chain can depend on itself).
  for (let changed = true; changed;) {
    changed = false;
    for (const s of note.sections) {
      if (removedIds.includes(s.id) || !s.superseded_by) continue;
      const to = s.superseded_by;
      const gone = to.includes(":")
        ? opts.exportsTarget !== undefined && !opts.exportsTarget(to)
        : removedIds.includes(to);
      if (gone) {
        removedIds.push(s.id);
        reasons.add("successor");
        changed = true;
      }
    }
  }

  const danglingEdges = note.sections.some((s) =>
    (s.edges ?? []).some(
      (e) =>
        e.to.includes(":") && opts.exportsTarget && !opts.exportsTarget(e.to),
    ),
  );
  // `last_change` names who changed a section last (ADR 0020). It serves
  // the four-eyes check inside taflux and nothing outside; it would hand a
  // person's name (or pseudonym) to every receiver. So it never leaves the
  // house. So a note that carries one is not passed
  // through byte for byte, even in an open export.
  const namesAuthors = note.sections.some((s) => s.last_change !== undefined);
  // ADR 0047 (docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-79df9b7): an
  // exception across bundles leaves only when it holds, and without its
  // approval block — the block names persons, like `last_change`, and a
  // receiver could not check it (the rule is not in this export). One that
  // does not hold stays home: there the rule holds, and an `ausnahme_von`
  // would say otherwise. So such a file is not passed through either.
  const approves = note.sections.some((s) => (s.edges ?? []).some((e) => e.approval !== undefined));
  // ADR 0048 (docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-421d5af): the
  // confirmation of an edge and a rejected edge name persons, like
  // `last_change`; they stay home. An edge whose confirmation has lapsed
  // leaves as a proposal. So such a file is not passed through either.
  const judges = note.sections.some(
    (s) =>
      s.rejected_edges !== undefined ||
      (s.edges ?? []).some((e) => e.confirmation !== undefined),
  );
  if (
    removedIds.length === 0 &&
    !opts.plain &&
    !danglingEdges &&
    !namesAuthors &&
    !approves &&
    !judges
  ) {
    return { markdown: serializeDocument(doc), removed: 0, reasons: [] };
  }

  let next = doc;
  for (const id of removedIds) next = removeSection(next, id);
  const removedSet = new Set(removedIds);
  const keptSections = note.sections
    .filter((s) => !removedSet.has(s.id))
    // An edge into a removed section would name an id the receiver must not
    // learn (an L3 pointer); it goes with the section.
    .map((s) => withoutEdgesInto(s, removedSet, opts.exportsTarget))
    .map((s) => withExceptionsThatHold(file, s, opts.exceptionHolds))
    .map((s) => withoutJudgements(file, s, opts.confirmationHolds))
    .map(withoutLastChange);
  if (keptSections.length === 0 && note.sections.length > 0) return null;

  // Sources referenced only by removed sections go too: their descriptor may
  // say more than the omission count.
  const usedSources = new Set(keptSections.flatMap((s) => s.sources ?? []));
  const keptNote = withSections(
    {
      ...note,
      ...(note.sources
        ? { sources: note.sources.filter((src) => usedSources.has(src.id)) }
        : {}),
    },
    keptSections,
  );
  if (keptNote.sources && keptNote.sources.length === 0)
    delete keptNote.sources;

  const composed: NoteHeader = composeHeader(
    next,
    keptNote,
    opts.vocab,
    header.generated,
  );
  if (removedIds.length > 0 && composed.taflux) {
    composed.taflux.omitted = {
      count: removedIds.length,
      reasons: [...reasons].sort(),
    };
  }
  if (opts.plain) {
    delete composed.taflux;
    if (composed.sources) {
      composed.sources = composed.sources.map((src) => {
        const copy = { ...src };
        delete copy.taflux;
        return copy;
      });
    }
  }
  return {
    markdown: serializeDocument(withHeader(next, composed)),
    removed: removedIds.length,
    reasons: [...reasons].sort(),
  };
}

/**
 * Keeps an exception with an approval block only if it holds, and then
 * without the block. Without `holds`: none is kept (fail-closed).
 */
function withExceptionsThatHold(
  file: string,
  s: SectionState,
  holds?: (file: string, sectionId: string, edge: Edge) => boolean,
): SectionState {
  if (!s.edges?.some((e) => e.approval !== undefined)) return s;
  const edges = s.edges.flatMap((e): Edge[] => {
    if (e.approval === undefined) return [e];
    if (!holds?.(file, s.id, e)) return [];
    const { approval: _block, ...rest } = e;
    void _block;
    return [rest];
  });
  const copy: SectionState = { ...s };
  if (edges.length > 0) copy.edges = edges;
  else delete copy.edges;
  return copy;
}

/**
 * Drops the confirmation blocks and the rejected edges (ADR 0048, point 8);
 * an edge whose confirmation no longer holds, or cannot be checked here,
 * leaves as `proposed`.
 */
function withoutJudgements(
  file: string,
  s: SectionState,
  holds?: (file: string, sectionId: string, edge: Edge) => boolean,
): SectionState {
  const judged = (s.edges ?? []).some((e) => e.confirmation !== undefined);
  if (!judged && s.rejected_edges === undefined) return s;
  const copy: SectionState = { ...s };
  delete copy.rejected_edges;
  if (judged) {
    // biome-ignore lint/style/noNonNullAssertion: judged holds only if s.edges has an edge with a confirmation (above).
    copy.edges = s.edges!.map((e): Edge => {
      if (e.confirmation === undefined) return e;
      const { confirmation: _block, ...rest } = e;
      void _block;
      if (e.state !== "confirmed") return rest;
      return holds?.(file, s.id, e) ? rest : { ...rest, state: "proposed" };
    });
  }
  return copy;
}

function withoutLastChange(s: SectionState): SectionState {
  if (s.last_change === undefined) return s;
  const { last_change: _gone, ...rest } = s;
  void _gone;
  return rest;
}

function withoutEdgesInto(
  s: SectionState,
  removed: ReadonlySet<string>,
  exportsTarget?: (to: string) => boolean,
): SectionState {
  const drop = (to: string): boolean =>
    removed.has(to) ||
    (to.includes(":") && exportsTarget !== undefined && !exportsTarget(to));
  if (!s.edges?.some((e) => drop(e.to))) return s;
  const copy: SectionState = { ...s };
  const edges = s.edges.filter((e) => !drop(e.to));
  if (edges.length > 0) copy.edges = edges;
  else delete copy.edges;
  return copy;
}

/** Filters one bundle and returns the files to write; writes nothing. */
export function exportBundleToOkf(input: ExportInput): ExportResult {
  const files: ExportedFile[] = [];
  const omitted: { file: string; reason: string }[] = [];
  const warnings: string[] = [];

  const notes = [...input.notes].sort((a, b) => a.file.localeCompare(b.file));

  // Pass 1: which sections of this bundle leave the house. Only needed for a
  // filtering export; the open export keeps every edge (byte identity).
  let exportsTarget: ((to: string) => boolean) | undefined;
  if (input.space && isFilteringSpace(input.space)) {
    const exported = new Set<string>();
    for (const note of notes) {
      const state = noteStateOf(note.doc);
      const type = headerOf(note.doc).type;
      const bodies = new Map(
        note.doc.sections.map((s) => [s.id, s.body] as const),
      );
      for (const s of state.sections) {
        const why = omissionReasonFor(
          s,
          bodies.get(s.id) ?? "",
          state,
          type,
          input.space,
          input.vocab,
        );
        if (!why) exported.add(`${input.bundle.bundle_id}:${s.id}`);
      }
    }
    exportsTarget = (to) => exported.has(to);
  }

  for (const note of notes) {
    // Id-less sections are text written past taflux that no rule and no human
    // has seen; they cannot be filtered one by one (no address), so the whole
    // file is held back.
    const foreign = unaddressedSections(note.doc);
    if (foreign.length > 0) {
      omitted.push({
        file: note.file,
        reason:
          `${foreign.length} section(s) without a stored id — text written past ` +
          `taflux. Take it in with adopt_unaddressed_sections, then review it.`,
      });
      continue;
    }
    const out = exportNote(note.file, note.doc, {
      ...(input.space ? { space: input.space } : {}),
      ...(input.vocab ? { vocab: input.vocab } : {}),
      ...(input.plain ? { plain: true } : {}),
      ...(exportsTarget ? { exportsTarget } : {}),
      ...(input.exceptionHolds ? { exceptionHolds: input.exceptionHolds } : {}),
      ...(input.confirmationHolds ? { confirmationHolds: input.confirmationHolds } : {}),
    });
    if (out === null) {
      omitted.push({
        file: note.file,
        reason: "every section was filtered out",
      });
      continue;
    }
    files.push({
      file: relativeTo(input.bundle.path, note.file),
      markdown: out.markdown,
    });
  }
  return { files, omitted, warnings };
}

function relativeTo(bundlePath: string, file: string): string {
  const ns = bundlePath.replace(/\/+$/, "");
  return ns === "" ? file : file.slice(ns.length + 1);
}

/** The bundle-root index.md, carrying only `okf_version` (§8). */
export function serializeOkfVersion(version: string): string {
  return String(new Document({ okf_version: version })).trimEnd();
}
