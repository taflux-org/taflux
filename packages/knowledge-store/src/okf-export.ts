import { Document } from "yaml";
import type { BundleInfo } from "./bundles.js";
import { composeHeader } from "./derive.js";
import { headerOf, type NoteHeader, noteStateOf, withHeader } from "./header.js";
import { removeSection, replaceSectionBody, serializeDocument, unaddressedSections } from "./markdown.js";
import { withSections } from "./note-state.js";
import { linkTargetPath, parseLinkTarget, type Ref } from "./relations.js";
import { isFilteringSpace, type TrustSpace } from "./trust-spaces.js";
import type { Edge, ParsedDocument, SectionState, Vocabulary } from "./types.js";

/**
 * Export of a bundle as OKF v0.3 (ADR 0068, point 12; ADR 0098, point 7): a
 * copy for in-house use, FILTERING, not translating.
 *
 * Whoever runs the export reads the repository from the file system and can
 * copy every file anyway, `secret` sections included. The export cannot
 * protect anything; it is more convenient than a copy from git, and it
 * warns. So it runs for the unrestricted trust space only (the one that
 * admits every classification up to `secret`), and `secret` goes with it.
 *
 * Every file in the repository already is an OKF concept with honest native
 * fields, so there is nothing to translate. The export only removes what is
 * not knowledge in force and recomputes the fold over what is left:
 *
 *  1. sections with `validity: retired`, and quarantined ones — from the
 *     text AND the header;
 *  2. the fold (§3.3) is recomputed over the rest — so `status`, `verified`
 *     and `stale_after` describe exactly the exported text;
 *  3. `x-taflux-state.omitted: { count, reasons }` where something was
 *     removed;
 *  4. links to sections that do not go with the copy stay (`links: keep`),
 *     or lose their target and keep their text (`links: remove`; ADR 0098
 *     relaxes ADR 0068, point 12 for this option); the file names the number
 *     in `x-taflux-state.links_removed`;
 *  5. `plain`: drop the `x-taflux-state:` block and
 *     `sources[].x-taflux-source`; the native fields stay right because
 *     they were computed before.
 *
 * With nothing retired or quarantined and `links: keep`, the output is
 * byte-identical to the repository: the evidence that the repository is
 * native, kept as a CI test.
 */

/** A file as it leaves the bundle. */
export interface ExportedFile {
  /** Path relative to the exported bundle root. */
  file: string;
  markdown: string;
}

/** What `--links` does with a link to a section that is not exported. */
export type ExportLinks = "keep" | "remove";

/**
 * Why a link points at a section that is not in the copy. `retired`,
 * `quarantine` and `successor` are the omission reasons of a section of this
 * bundle; `invalid_link` names a target that exists nowhere.
 */
export type LinkOutsideReason = "retired" | "quarantine" | "successor" | "inbox" | "other_bundle" | "invalid_link";

/**
 * Where a file that is not among the exported notes lies, told by the caller
 * who knows the whole repository: in an inbox, in another bundle, or
 * nowhere (undefined: no such knowledge file).
 */
export type PlaceOfFile = (file: string) => "inbox" | "other_bundle" | undefined;

/** The export refuses to run (a restricted trust space). */
export class ExportRefusedError extends Error {
  override readonly name = "ExportRefusedError";
}

export interface ExportInput {
  bundle: BundleInfo;
  /** Every knowledge note of this bundle, with its parsed document. */
  notes: { file: string; doc: ParsedDocument }[];
  /**
   * The trust space the export is run for. Only the unrestricted one is
   * accepted; undefined counts as it (the local full view).
   */
  space?: TrustSpace;
  vocab?: Vocabulary;
  /** Drop the producer block (`--plain`). */
  plain?: boolean;
  /** `--links`; default `keep`. */
  links?: ExportLinks;
  /** See `PlaceOfFile`; without it such a file counts as `invalid_link`. */
  placeOf?: PlaceOfFile;
  /**
   * Whether an exception with an approval block holds now (ADR 0047), for
   * `file#sectionId` and its edge; worked out by the caller, who has the
   * whole repository (the rule lies in another bundle). Without it no such
   * exception goes with the copy (fail-closed).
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
  /**
   * Links in the exported text that point at a section not in the copy, by
   * reason; empty when there are none. Counted with `remove` as well.
   */
  linksOutside: Partial<Record<LinkOutsideReason, number>>;
  /** Links removed by `links: remove`. */
  linksRemoved: number;
  /** Exported sections classified `secret`. */
  secretSections: number;
}

/**
 * Refuses a restricted trust space (ADR 0098, point 7). A copy for such a
 * space would tell it through links, edges and the count of omissions what
 * it must not see, or carry out what it must not hold. Knowledge for a
 * restricted space comes from its index, not from a file. Fail-closed: an
 * unreadable ceiling counts as restricted (`isFilteringSpace`).
 *
 * A step of its own before the export, so a test reaches it, and so that
 * `exportBundleToOkf` refuses for every future caller, not only the CLI.
 */
export function assertExportSpace(space: TrustSpace | undefined): void {
  if (space && isFilteringSpace(space)) {
    throw new ExportRefusedError(
      `the export is a copy for in-house use and runs for the unrestricted ` +
        `trust space only (the one up to secret); "${space.name}" admits ` +
        `less. Knowledge for a restricted space comes from its index.`,
    );
  }
}

/** Why one section stays out of the copy, if it does. */
export function omissionReasonFor(state: SectionState): "retired" | "quarantine" | undefined {
  if (state.validity === "retired") return "retired";
  if (state.quarantine !== undefined) return "quarantine";
  return undefined;
}

/**
 * The sections of one note that stay out, with their reason: retired and
 * quarantined ones, and a superseded section whose successor in the same
 * file stays out (it would name an id the copy does not hold; repeated until
 * stable, since a chain can depend on itself).
 */
function sectionsLeftOut(doc: ParsedDocument): Map<string, LinkOutsideReason> {
  const note = noteStateOf(doc);
  const out = new Map<string, LinkOutsideReason>();
  for (const s of note.sections) {
    const why = omissionReasonFor(s);
    if (why) out.set(s.id, why);
  }
  for (let changed = true; changed; ) {
    changed = false;
    for (const s of note.sections) {
      if (out.has(s.id) || !s.superseded_by) continue;
      if (out.has(s.superseded_by)) {
        out.set(s.id, "successor");
        changed = true;
      }
    }
  }
  return out;
}

/** A link whose target ends in a section id; 1: text, 2: target. */
const LINK_RE = /\[([^\]]*)\]\(\s*([^)\s]*sec-[0-9a-f]{4,})\s*\)/g;

/** The parts of a link check that know the whole bundle. */
interface LinkContext {
  file: string;
  bundle: BundleInfo;
  /** Section ids of every exported note, by file. */
  idsOf: ReadonlyMap<string, ReadonlySet<string>>;
  /** Left-out sections of every note of the bundle, by file. */
  leftOut: ReadonlyMap<string, ReadonlyMap<string, LinkOutsideReason>>;
  /** Which exported file holds a section id (for `taflux://` to this bundle). */
  fileOfId: ReadonlyMap<string, string>;
  placeOf?: PlaceOfFile;
}

/**
 * Why the link target `raw` in `ctx.file` names a section that is not in the
 * copy; undefined when it is, or when the link names no section here at all
 * (an external one). Read by OKF v0.3 (`parseLinkTarget`), as a receiver
 * reads it.
 */
function linkOutside(raw: string, ctx: LinkContext): LinkOutsideReason | undefined {
  const parsed: Ref | null = parseLinkTarget(raw, ctx.file, ctx.bundle.path);
  if (!parsed) {
    // A path that leaves the bundle, or a form that is no reference at all
    // (the former `bnd_…:sec-…`): a broken link, unless it is a URI of some
    // other scheme, which is no section link.
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^taflux:/i.test(raw)) return undefined;
    const beyond = linkTargetPath(raw, ctx.file, ctx.bundle.path);
    return (beyond && ctx.placeOf?.(beyond.file)) || "invalid_link";
  }
  let file = parsed.file;
  if (parsed.bundleId !== undefined) {
    if (parsed.bundleId !== ctx.bundle.bundle_id) return "other_bundle";
    file = ctx.fileOfId.get(parsed.sectionId) ?? "";
  }
  const ids = ctx.idsOf.get(file);
  if (!ids) return (file && ctx.placeOf?.(file)) || "invalid_link";
  const why = ctx.leftOut.get(file)?.get(parsed.sectionId);
  if (why) return why;
  return ids.has(parsed.sectionId) ? undefined : "invalid_link";
}

/** Filters one note; returns null when nothing is left to export. */
export function exportNote(
  file: string,
  doc: ParsedDocument,
  opts: {
    vocab?: Vocabulary;
    plain?: boolean;
    /** See `ExportInput.links`. */
    links?: ExportLinks;
    /**
     * Why a link target is outside the copy (see `linkOutside`); without it
     * no link is checked, counted or removed.
     */
    linkOutside?: (raw: string) => LinkOutsideReason | undefined;
    /** Counts each link outside the copy, by reason. */
    onLinkOutside?: (why: LinkOutsideReason) => void;
    /** See `ExportInput.exceptionHolds`. */
    exceptionHolds?: (file: string, sectionId: string, edge: Edge) => boolean;
    /** See `ExportInput.confirmationHolds`. */
    confirmationHolds?: (file: string, sectionId: string, edge: Edge) => boolean;
  },
): { markdown: string; removed: number; reasons: string[]; linksRemoved: number } | null {
  const note = noteStateOf(doc);
  const header = headerOf(doc);

  const leftOut = sectionsLeftOut(doc);
  const removedIds = [...leftOut.keys()];
  const reasons = new Set<string>(leftOut.values());

  // The links of the text that goes with the copy, counted by reason; with
  // `remove`, the bodies without them.
  let linksRemoved = 0;
  const unlinked = new Map<string, string>();
  for (const s of doc.sections) {
    if (!s.id || leftOut.has(s.id)) continue;
    let removedHere = 0;
    const body = s.body.replace(LINK_RE, (whole, text: string, raw: string) => {
      const why = opts.linkOutside?.(raw);
      if (!why) return whole;
      opts.onLinkOutside?.(why);
      if (opts.links !== "remove") return whole;
      removedHere++;
      return text;
    });
    if (removedHere > 0) {
      linksRemoved += removedHere;
      unlinked.set(s.id, body);
    }
  }

  // `last_change` names who changed a section last (ADR 0020). It serves
  // the four-eyes check inside taflux and nothing outside; it would hand a
  // person's name (or pseudonym) to every receiver. So it never leaves the
  // house. So a note that carries one is not passed
  // through byte for byte, even in an open export.
  const namesAuthors = note.sections.some((s) => s.last_change !== undefined);
  // ADR 0047 (docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-79df9b7): an
  // exception across bundles leaves only when it holds, and without its
  // approval block — the block names persons, like `last_change`, and a
  // receiver could not check it (the rule is not in this export). One that
  // does not hold stays home: there the rule holds, and an `ausnahme_von`
  // would say otherwise. So such a file is not passed through either.
  const approves = note.sections.some((s) => (s.edges ?? []).some((e) => e.approval !== undefined));
  // ADR 0048 (docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-421d5af): the
  // confirmation of an edge and a rejected edge name persons, like
  // `last_change`; they stay home. An edge whose confirmation has lapsed
  // leaves as a proposal. So such a file is not passed through either.
  const judges = note.sections.some(
    (s) => s.rejected_edges !== undefined || (s.edges ?? []).some((e) => e.confirmation !== undefined),
  );
  if (removedIds.length === 0 && linksRemoved === 0 && !opts.plain && !namesAuthors && !approves && !judges) {
    return { markdown: serializeDocument(doc), removed: 0, reasons: [], linksRemoved: 0 };
  }

  let next = doc;
  for (const id of removedIds) next = removeSection(next, id);
  const removedSet = new Set(removedIds);
  const keptSections = note.sections
    .filter((s) => !removedSet.has(s.id))
    // An edge into a removed section would name an id the copy does not
    // hold; it goes with the section.
    .map((s) => withoutEdgesInto(s, removedSet))
    .map((s) => withExceptionsThatHold(file, s, opts.exceptionHolds))
    .map((s) => withoutJudgements(file, s, opts.confirmationHolds))
    .map(withoutLastChange);
  if (keptSections.length === 0 && note.sections.length > 0) return null;

  // Sources referenced only by removed sections go too: their descriptor may
  // say more than the omission count. A source no section names (one that
  // came with an imported document, ADR 0100, point 9) has no
  // classification of its own; it leaves only with the whole note.
  const usedSources = new Set(keptSections.flatMap((s) => s.sources ?? []));
  const namedAnywhere = new Set(note.sections.flatMap((s) => s.sources ?? []));
  const whole = removedIds.length === 0;
  const keptNote = withSections(
    {
      ...note,
      ...(note.sources
        ? {
            sources: note.sources.filter((src) => usedSources.has(src.id) || (whole && !namedAnywhere.has(src.id))),
          }
        : {}),
    },
    keptSections,
  );
  if (keptNote.sources && keptNote.sources.length === 0) delete keptNote.sources;

  // The fold over the text WITH its links: the address of a link is not
  // content (`anchorHash`), and a removed link keeps its text, so a
  // confirmation of the section still holds for what the copy says.
  const composed: NoteHeader = composeHeader(next, keptNote, opts.vocab, header.generated);
  if (removedIds.length > 0 && composed.taflux) {
    composed.taflux.omitted = {
      count: removedIds.length,
      reasons: [...reasons].sort(),
    };
  }
  if (linksRemoved > 0 && composed.taflux) composed.taflux.links_removed = linksRemoved;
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
  for (const [id, body] of unlinked) next = replaceSectionBody(next, id, body);
  return {
    markdown: serializeDocument(withHeader(next, composed)),
    removed: removedIds.length,
    reasons: [...reasons].sort(),
    linksRemoved,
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

function withoutEdgesInto(s: SectionState, removed: ReadonlySet<string>): SectionState {
  if (!s.edges?.some((e) => removed.has(e.to))) return s;
  const copy: SectionState = { ...s };
  const edges = s.edges.filter((e) => !removed.has(e.to));
  if (edges.length > 0) copy.edges = edges;
  else delete copy.edges;
  return copy;
}

/** Filters one bundle and returns the files to write; writes nothing. */
export function exportBundleToOkf(input: ExportInput): ExportResult {
  assertExportSpace(input.space);
  const files: ExportedFile[] = [];
  const omitted: { file: string; reason: string }[] = [];
  const warnings: string[] = [];
  const linksOutside: Partial<Record<LinkOutsideReason, number>> = {};
  let linksRemoved = 0;
  let secretSections = 0;

  const notes = [...input.notes].sort((a, b) => a.file.localeCompare(b.file));

  // Pass 1: what the copy holds, for the links of pass 2.
  const idsOf = new Map<string, Set<string>>();
  const leftOut = new Map<string, Map<string, LinkOutsideReason>>();
  const fileOfId = new Map<string, string>();
  for (const note of notes) {
    const ids = new Set(note.doc.sections.flatMap((s) => (s.id ? [s.id] : [])));
    idsOf.set(note.file, ids);
    leftOut.set(note.file, sectionsLeftOut(note.doc));
    for (const id of ids) if (!fileOfId.has(id)) fileOfId.set(id, note.file);
  }

  for (const note of notes) {
    // Id-less sections are text written outside taflux that no rule and no human
    // has seen; they cannot be filtered one by one (no address), so the whole
    // file is held back.
    const foreign = unaddressedSections(note.doc);
    if (foreign.length > 0) {
      omitted.push({
        file: note.file,
        reason:
          `${foreign.length} section(s) without a stored id — text written outside ` +
          `taflux. Take it in with adopt_unaddressed_sections, then review it.`,
      });
      continue;
    }
    const ctx: LinkContext = {
      file: note.file,
      bundle: input.bundle,
      idsOf,
      leftOut,
      fileOfId,
      ...(input.placeOf ? { placeOf: input.placeOf } : {}),
    };
    const counted: LinkOutsideReason[] = [];
    const out = exportNote(note.file, note.doc, {
      ...(input.vocab ? { vocab: input.vocab } : {}),
      ...(input.plain ? { plain: true } : {}),
      ...(input.links ? { links: input.links } : {}),
      linkOutside: (raw) => linkOutside(raw, ctx),
      onLinkOutside: (why) => counted.push(why),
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
    for (const why of counted) linksOutside[why] = (linksOutside[why] ?? 0) + 1;
    linksRemoved += out.linksRemoved;
    const gone = leftOut.get(note.file);
    secretSections += noteStateOf(note.doc).sections.filter(
      (s) => s.classification === "secret" && !gone?.has(s.id),
    ).length;
    files.push({
      file: relativeTo(input.bundle.path, note.file),
      markdown: out.markdown,
    });
  }
  return { files, omitted, warnings, linksOutside, linksRemoved, secretSections };
}

function relativeTo(bundlePath: string, file: string): string {
  const ns = bundlePath.replace(/\/+$/, "");
  return ns === "" ? file : file.slice(ns.length + 1);
}

/** The bundle-root index.md, carrying only `okf_version` (§8). */
export function serializeOkfVersion(version: string): string {
  return String(new Document({ okf_version: version })).trimEnd();
}
