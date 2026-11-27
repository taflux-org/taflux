import type { NoteState, ParsedDocument, SectionState } from "./types.js";
import { ReferenceError_ } from "./ports.js";
import { removeSection, splitSectionBody } from "./markdown.js";
import { getSectionState, withSections } from "./note-state.js";
import { findIncomingReferences } from "./guards.js";

/**
 * Deletes a section from the document and its state line (§2.5). Refused
 * while another section's `superseded_by` points at it; the error lists those
 * referrers. The content stays in git history.
 *
 * Pure: the caller writes one commit, drops the section's entries in the
 * reserved `<name>.facts.yaml` (§2.5 of the draft) and purges the index entry.
 */
export function deleteSection(
  doc: ParsedDocument,
  note: NoteState,
  id: string,
): { doc: ParsedDocument; note: NoteState } {
  const referrers = findIncomingReferences(note.sections, id);
  if (referrers.length > 0) {
    const referrerList = referrers.join(", ");
    throw new ReferenceError_(
      `cannot delete "${id}": it is referenced by superseded_by from ${referrerList}. Re-point or delete those sections first.`,
      {
        reason: "delete_referenced",
        params: { section: id, referrers: referrerList },
      },
    );
  }

  const nextDoc = removeSection(doc, id);
  // Edges into the deleted section from its own file go with it; edges from
  // other files dangle and are shown as such.
  const nextSections = note.sections
    .filter((s) => s.id !== id)
    .map((s) => {
      if (!s.edges?.some((e) => e.to === id)) return s;
      const edges = s.edges.filter((e) => e.to !== id);
      const copy: SectionState = { ...s };
      if (edges.length > 0) copy.edges = edges;
      else delete copy.edges;
      return copy;
    });
  return { doc: nextDoc, note: withSections(note, nextSections) };
}

/**
 * Splits a section in two without breaking references (§5.2, §7.5).
 *
 * The original id stays with the first part, so existing `superseded_by`
 * references stay valid. The second part gets a new id and copies validity,
 * type, classification, tier and curation (E11: written out), but starts
 * unconfirmed: nobody has confirmed this text as a section of its own.
 *
 * Pure: the caller writes one commit and upserts both parts into the index.
 */
export function splitSection(
  doc: ParsedDocument,
  note: NoteState,
  id: string,
  args: { at: string; newTitle: string },
): { doc: ParsedDocument; note: NoteState; newId: string } {
  const { doc: nextDoc, newId } = splitSectionBody(doc, id, args);

  const original = getSectionState(note, id);
  // Review, supersession, retention and provenance fields are not copied.
  const newEntry: SectionState = {
    id: newId,
    ...(original?.type ? { type: original.type } : {}),
    validity: original?.validity === "retired" ? "retired" : "current",
    tier: original?.tier ?? "informational",
    // Without a stored state the section counts as closed (`stateOrClosed`:
    // secret), so the new part does too; «internal» until 2026-11-22.
    classification: original?.classification ?? "secret",
    curation: original?.curation ?? "human_only",
  };

  const nextSections = [...note.sections.map((s) => ({ ...s })), newEntry];
  return { doc: nextDoc, note: withSections(note, nextSections), newId };
}
