import {
  addressableView,
  getSection,
  noteStateOf,
  parseDocument,
  sectionFingerprint,
  type FileSystemPort,
  type IndexPort,
  type NoteState,
  type ParsedDocument,
  type Ref,
  type BundleMap,
} from "@taflux/knowledge-store";

import { resolveRef } from "../ref-resolver.js";

/**
 * The fingerprint of a section as the directory stores it (catalog-rows.ts,
 * `sectionFingerprint`: title, text, stored classification). Fail-closed as
 * the directory: without a stored level, secret.
 */
export function fingerprintIn(doc: ParsedDocument, note: NoteState, id: string): string | undefined {
  const s = getSection(addressableView(doc), id);
  if (!s) return undefined;
  const state = note.sections.find((x) => x.id === id);
  return sectionFingerprint(s.title, s.body, state?.classification ?? "secret");
}

/**
 * The far end of an edge, found from its stored target: the file, its
 * fingerprint and its stored level (secret when none). Undefined when it
 * cannot be found; then no confirmation can match (ADR 0048, fail-closed).
 */
export async function farEnd(
  fs: FileSystemPort,
  ctx: { bundles: BundleMap; index?: IndexPort | undefined },
  ref: Ref,
): Promise<{ file: string; fingerprint: string; classification: string } | undefined> {
  const file = (await resolveRef({ fs, bundles: ctx.bundles, index: ctx.index }, ref)).file ?? (ref.file || undefined);
  if (!file) return undefined;
  const md = await fs.readFile(file);
  if (md === null) return undefined;
  const doc = parseDocument(md);
  const note = noteStateOf(doc);
  const fingerprint = fingerprintIn(doc, note, ref.sectionId);
  if (!fingerprint) return undefined;
  const classification = note.sections.find((x) => x.id === ref.sectionId)?.classification ?? "secret";
  return { file, fingerprint, classification };
}
