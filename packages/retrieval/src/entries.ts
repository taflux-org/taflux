import type {
  Classification,
  EdgeEntry,
  IndexEntry,
  NoteState,
  ParsedDocument,
  Ref,
  TrustSpace,
  Vocabulary,
} from "@taflux/knowledge-store";
import {
  admissionInputFor,
  deriveSection,
  deriveStructuralEdges,
  edgesOfSection,
  headerOf,
  indexedApproval,
  sectionFingerprint,
  listSections,
  reviewIntervalOf,
  sectionAdmittedTo,
  trustAdmitsCloud,
} from "@taflux/knowledge-store";

/**
 * The index entries of one note. Trust is derived here (§3.2), once, for every
 * consumer of the row. A section without a state line counts as `secret`,
 * unconfirmed (fail-closed, §4.4). The section's own type wins over the file
 * type.
 */
export function entriesForNote(
  file: string,
  doc: ParsedDocument,
  note: NoteState,
  /**
   * The bundle the file belongs to, its stable id and its `readers`
   */
  bundle?: { path: string; bundle_id: string; readers: readonly string[] },
  /**
   * The trust space this index serves. Sections it does not admit are left
   * out at build time, so no query can return them. Without it, every section
   * is included (except quarantined ones, which are in no index).
   */
  space?: TrustSpace,
  vocab?: Vocabulary,
): IndexEntry[] {
  const fileType = headerOf(doc).type;
  // The note's own title only, not the path shown in its place (ADR 0073).
  const ownTitle = headerOf(doc).title;
  const noteTitle = typeof ownTitle === "string" && ownTitle.trim() !== "" ? ownTitle.trim() : undefined;
  const out: IndexEntry[] = [];
  for (const section of listSections(doc)) {
    const state = note.sections.find((s) => s.id === section.id) ?? {
      id: section.id,
      validity: "current" as const,
      tier: "informational" as const,
      classification: "secret" as const,
      curation: "human_only" as const,
    };
    const d = deriveSection(
      state,
      section.body,
      reviewIntervalOf(state, note, vocab, fileType),
    );
    // Quarantined sections (E5-a) get no row in any index, including the full
    // local index; `sectionAdmittedTo` refuses them without a space too.
    if (!sectionAdmittedTo(space, state, d)) continue;
    // Pending level proposals apply here, once, for every consumer of the row.
    const admission = admissionInputFor(state);
    const classification = (admission.classification ??
      "secret") as Classification;
    const entry: IndexEntry = {
      file,
      section_id: section.id,
      title: section.title,
      body: section.body,
      classification,
      classification_confirmed: admission.classification_confirmed === true,
      validity: state.validity,
      trust: d.trust,
      trust_admits_cloud: trustAdmitsCloud(state, d),
      depth: section.depth,
      // The stored level, not the admitted one (ADR 0047): the same
      // fingerprint as the directory's and the approval's (catalog-rows.ts,
      // operations/exceptions.ts).
      fingerprint: sectionFingerprint(section.title, section.body, state.classification ?? "secret"),
    };
    const type = state.type ?? fileType;
    if (type) entry.type = type;
    if (noteTitle) entry.note_title = noteTitle;
    entry.tier = state.tier;
    if (bundle) {
      entry.bundle = bundle.path;
      entry.bundle_id = bundle.bundle_id;
      entry.readers = [...bundle.readers];
    }
    out.push(entry);
  }
  return out;
}

/**
 * One edge of a note before its far end is located: everything of the edge
 * row except the file of the far end, and the far end's address as written
 * (`ref`). Depends only on the note's text, its path, its bundle and the
 * space (which sections it admits) — not on any other note. That is what
 * lets the index service keep it under the note's git blob hash
 * (`cache.note_edges`, ADR 0053) and locate the far ends again when another
 * note is added, moved or removed, without reading this note.
 */
export interface UnresolvedEdge {
  src_file: string;
  src_id: string;
  rel: string;
  ref: Ref;
  origin: string;
  state?: string;
  note?: string;
  approval?: string;
}

/**
 * The edge rows of one note: structural edges and mentions computed from the
 * text, and the typed edges it owns. Each edge is emitted once, from its
 * owner; `backlinks` answers the other direction by querying `dst`.
 *
 * `locate` resolves a `bnd_…:sec-…` reference to the file that holds it;
 * edges it cannot resolve are left out (they are dangling, and the listing
 * reports them as such).
 *
 * In two steps (ADR 0053), `unresolvedEdgesForNote` and `resolveEdges`,
 * so the index service can keep the first per note.
 */
export function edgesForNote(
  file: string,
  doc: ParsedDocument,
  note: NoteState,
  locate: (ref: Ref) => string | undefined,
  /**
   * The section ids this index admits. Edges from other sections are left out,
   * so the table never reveals the id of a hidden section (an L3 pointer). The
   * caller prunes the destination ends.
   */
  admitted?: ReadonlySet<string>,
  /** The root of the file's bundle, for `/path.md#sec-…` links. */
  bundleRoot?: string,
): EdgeEntry[] {
  return resolveEdges(
    unresolvedEdgesForNote(file, doc, note, admitted, bundleRoot),
    locate,
  );
}

/** The first step of `edgesForNote`: every edge, its far end not located. */
export function unresolvedEdgesForNote(
  file: string,
  doc: ParsedDocument,
  note: NoteState,
  admitted?: ReadonlySet<string>,
  bundleRoot?: string,
): UnresolvedEdge[] {
  const out: UnresolvedEdge[] = [];
  const structural = deriveStructuralEdges(doc, file);
  for (const section of listSections(doc)) {
    if (!section.id) continue;
    if (admitted && !admitted.has(section.id)) continue;
    const state = note.sections.find((s) => s.id === section.id);
    // Quarantined sections emit no edges in any index, so their ids cannot
    // leak through `backlinks`.
    if (state?.quarantine !== undefined) continue;
    for (const e of edgesOfSection(
      doc,
      state,
      file,
      section.id,
      structural,
      bundleRoot,
    )) {
      const edge: UnresolvedEdge = {
        src_file: file,
        src_id: section.id,
        rel: e.rel,
        ref: {
          ...(e.ref.bundleId !== undefined ? { bundleId: e.ref.bundleId } : {}),
          file: e.ref.file,
          sectionId: e.ref.sectionId,
        },
        origin: e.origin,
      };
      if (e.state) edge.state = e.state;
      if (e.note !== undefined) edge.note = e.note;
      const approval = indexedApproval(e.approval);
      if (approval !== null) edge.approval = approval;
      out.push(edge);
    }
  }
  return out;
}

/**
 * The second step of `edgesForNote`: each far end located (`locate`), an
 * edge whose far end is nowhere left out (dangling).
 */
export function resolveEdges(
  edges: readonly UnresolvedEdge[],
  locate: (ref: Ref) => string | undefined,
): EdgeEntry[] {
  const out: EdgeEntry[] = [];
  for (const e of edges) {
    const dst = e.ref.file || locate(e.ref);
    if (!dst) continue;
    const edge: EdgeEntry = {
      src_file: e.src_file,
      src_id: e.src_id,
      rel: e.rel,
      dst_file: dst,
      dst_id: e.ref.sectionId,
      origin: e.origin,
    };
    if (e.state) edge.state = e.state;
    if (e.note !== undefined) edge.note = e.note;
    if (e.approval !== undefined) edge.approval = e.approval;
    out.push(edge);
  }
  return out;
}
