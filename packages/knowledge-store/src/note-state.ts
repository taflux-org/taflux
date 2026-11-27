import type { NoteState, SectionState } from "./types.js";

/**
 * Pure helpers over the primary state of one note. They replace the former
 * sidecar helpers; the state now lives in the note's own header.
 */

/**
 * A copy of the state with new sections and all file-level keys. Every pure
 * edit uses it, so a new file-level key cannot be forgotten in one of them.
 */
export function withSections(
  note: NoteState,
  sections: SectionState[],
): NoteState {
  const out: NoteState = { sections };
  if (note.defaults !== undefined) out.defaults = note.defaults;
  if (note.proposed_location !== undefined) {
    out.proposed_location = note.proposed_location;
  }
  for (const key of ["proposal_for", "proposal_base", "proposal_reason"] as const) {
    if (note[key] !== undefined) out[key] = note[key];
  }
  if (note.sources !== undefined) out.sources = note.sources;
  return out;
}

export function getSectionState(
  note: NoteState,
  id: string,
): SectionState | undefined {
  return note.sections.find((s) => s.id === id);
}

/** Replaces or appends the entry for `state.id`. Pure. */
export function upsertSectionState(
  note: NoteState,
  state: SectionState,
): NoteState {
  const sections = note.sections.map((s) => ({ ...s }));
  const idx = sections.findIndex((s) => s.id === state.id);
  if (idx >= 0) sections[idx] = { ...state };
  else sections.push({ ...state });
  return withSections(note, sections);
}

/** The owner of a section: its own, else the file default. */
export function ownerOf(
  note: NoteState,
  state: SectionState,
): string | undefined {
  return state.owner ?? note.defaults?.owner;
}

/** An empty note state. */
export function emptyNoteState(): NoteState {
  return { sections: [] };
}
