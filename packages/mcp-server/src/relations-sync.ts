import {
  parseDocument,
  noteStateOf,
  deriveSection,
  reopenSection,
  nowIso,
  type BundleMap,
  type FileSystemPort,
  type NoteState,
  type ParsedDocument,
  type Actor,
  type Vocabulary,
} from "@taflux/knowledge-store";

import { composeExtraNote, type ExtraWrite } from "./operations/write-path.js";

/**
 * Cross-file effects of a write.
 *
 * An edge is stored once, at its owner, so an edge write no longer has to
 * write a mirror at the far end. What remains cross-file is the review
 * consequence: changing an edge reopens BOTH ends (`reason: edge`), since a
 * confirmation covers text, axes and edges together. The far note is
 * rewritten in the same commit, and passes the gate like every touched file.
 */

interface Entry {
  doc: ParsedDocument;
  note: NoteState;
  previous: NoteState;
  exists: boolean;
  dirty: boolean;
}

export class NoteStore {
  private readonly cache = new Map<string, Entry>();

  constructor(private readonly fs: FileSystemPort) {}

  /** Seeds the store with a note the caller already has. */
  seed(file: string, doc: ParsedDocument, note: NoteState): void {
    this.cache.set(file, {
      doc,
      note,
      previous: note,
      exists: true,
      dirty: false,
    });
  }

  async get(file: string): Promise<Entry> {
    const cached = this.cache.get(file);
    if (cached) return cached;
    const md = await this.fs.readFile(file);
    const doc = parseDocument(md ?? "");
    const note = noteStateOf(doc);
    const entry: Entry = {
      doc,
      note,
      previous: note,
      exists: md !== null,
      dirty: false,
    };
    this.cache.set(file, entry);
    return entry;
  }

  set(file: string, note: NoteState): void {
    const entry = this.cache.get(file);
    if (!entry) throw new Error(`note ${file} was not loaded`);
    entry.note = note;
    entry.dirty = true;
  }

  current(file: string): NoteState | undefined {
    return this.cache.get(file)?.note;
  }

  /** Gated writes for every changed far note, excluding `self`. */
  async extras(
    self: string,
    vocab: Vocabulary,
    bundles: BundleMap | undefined,
    actor: Actor,
    /**
     * ADR 0047: the write may carry approval entries; ADR 0048: the
     * confirmation of an edge (write-path.ts).
     */
    opts: { approving?: boolean; settling?: boolean } = {},
  ): Promise<ExtraWrite[]> {
    const out: ExtraWrite[] = [];
    for (const [file, entry] of this.cache) {
      if (file === self || !entry.dirty) continue;
      out.push(
        await composeExtraNote(
          this.fs,
          vocab,
          file,
          entry.doc,
          entry.note,
          entry.previous,
          bundles,
          {
            actor,
            ...(opts.approving ? { approving: true } : {}),
            ...(opts.settling ? { settling: true } : {}),
          },
        ),
      );
    }
    return out;
  }
}

/**
 * Reopens a section because its edges changed (`reason: edge`). A no-op for a
 * section that is not confirmed or machine-confirmed. Returns whether it did.
 */
export async function reopenForEdge(
  store: NoteStore,
  file: string,
  sectionId: string,
): Promise<boolean> {
  const entry = await store.get(file);
  if (!entry.exists) return false;
  const body = entry.doc.sections.find((s) => s.id === sectionId)?.body;
  if (body === undefined) return false;
  const { note, reopened } = reopenSection(entry.note, sectionId, {
    at: nowIso(),
    reason: "edge",
    body,
  });
  if (reopened) store.set(file, note);
  return reopened;
}

/** Whether a section in the store is confirmed now (derived). */
export async function isConfirmedIn(
  store: NoteStore,
  file: string,
  sectionId: string,
): Promise<boolean> {
  const entry = await store.get(file);
  if (!entry.exists) return false;
  const state = entry.note.sections.find((s) => s.id === sectionId);
  const body = entry.doc.sections.find((s) => s.id === sectionId)?.body;
  if (!state || body === undefined) return false;
  return deriveSection(state, body).trust === "confirmed";
}
