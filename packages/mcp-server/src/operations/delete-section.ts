import type { IndexPort } from "@taflux/knowledge-store";
import {
  type Actor,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
  getSection,
  deleteSection as libDeleteSection,
  listSections,
  normalizeIds,
  noteStateOf,
  SectionNotFoundError,
  WriteRuleError,
} from "@taflux/knowledge-store";
import { parseDocument as parseYamlDoc } from "yaml";
import { loadBundleMap } from "../bundle-registry.js";
import { assertAsRead } from "./as-read.js";
import { parseForWrite } from "./notes.js";
import { withUniqueIds } from "./unique-ids.js";
import { finalizeWrite, loadVocabulary } from "./write-path.js";

/**
 * `delete_section`: removes a section — text, header line and its entries in
 * the reserved `<name>.facts.yaml` — in one commit. Refused while other
 * sections reference it; the content stays in git history.
 */

/** The reserved triple file of a note (entwurf §2.5, milestone 9). */
export function factsPathFor(mdPath: string): string {
  return mdPath.replace(/\.md$/, ".facts.yaml");
}

/**
 * The facts file without the entries of `sectionId`, or null if there is no
 * file or nothing to remove.
 *
 * No schema is defined before milestone 9; the only convention reserved now
 * is that the file is a mapping keyed by section id. A file that is not such
 * a mapping is refused rather than rewritten: deleting the section must not
 * guess what to keep of a format nobody has fixed yet.
 */
export function factsWithout(text: string | null, sectionId: string, file: string): string | null {
  if (text === null) return null;
  const doc = parseYamlDoc(text);
  const value = doc.toJS() as unknown;
  if (value === null || value === undefined) return null;
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new WriteRuleError(
      `${file}: the reserved facts file is not a mapping keyed by section id; ` +
        `delete_section will not guess which entries belong to ${sectionId}`,
      { reason: "facts_not_mapping", params: { file, section: sectionId } },
    );
  }
  if (!doc.has(sectionId)) return null;
  doc.delete(sectionId);
  return String(doc);
}

export interface DeleteResult {
  file: string;
  section_id: string;
  commit: string;
  removed_from_index: true;
}

export async function deleteSectionOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  _index: IndexPort | undefined,
  args: { file: string; section_id: string; checksum?: string },
  actor: Actor = "agent",
): Promise<DeleteResult> {
  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);

  const md = await fs.readFile(args.file);
  if (md === null) {
    throw new SectionNotFoundError(args.file, args.section_id, []);
  }
  const { doc } = await withUniqueIds(fs, (ids) => normalizeIds(parseForWrite(md, args.file), args.file, ids));
  const stored = getSection(doc, args.section_id);
  if (!stored) {
    throw new SectionNotFoundError(
      args.file,
      args.section_id,
      listSections(doc).map((s) => s.id),
    );
  }
  // Whoever deletes has read what goes away, and not an older text of it.
  assertAsRead(args.file, stored, { checksum: args.checksum });
  const note = noteStateOf(doc);

  // Throws ReferenceError_ with the referrers if anything points here.
  const { doc: nextDoc, note: nextNote } = libDeleteSection(doc, note, args.section_id);

  const factsPath = factsPathFor(args.file);
  const facts = factsWithout(await fs.readFile(factsPath), args.section_id, factsPath);

  const { commit } = await finalizeWrite(
    fs,
    git,
    author,
    vocab,
    args.file,
    nextDoc,
    nextNote,
    `taflux: delete_section ${args.file}#${args.section_id}`,
    facts !== null ? [{ path: factsPath, text: facts }] : [],
    bundles,
    { actor, previous: note },
  );

  return {
    file: args.file,
    section_id: args.section_id,
    commit,
    removed_from_index: true,
  };
}
