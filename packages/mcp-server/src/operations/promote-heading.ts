import type { IndexPort } from "@taflux/knowledge-store";
import {
  type Actor,
  assertCreateInvariants,
  type FileSystemPort,
  findHeadingsInBody,
  type GitAuthor,
  type GitPort,
  getSection,
  getSectionState,
  listSections,
  normalizeIds,
  noteStateOf,
  parseDocument,
  promoteHeadings,
  SectionNotFoundError,
  type SectionState,
  sectionChecksum,
  upsertSectionState,
  WriteRuleError,
} from "@taflux/knowledge-store";
import { loadBundleMap } from "../bundle-registry.js";
import { actingRights } from "./acting-rights.js";
import { type AsRead, assertAsRead } from "./as-read.js";
import { parseForWrite } from "./notes.js";
import { citeAcrossHeadings, withCitedLine } from "./sources.js";
import { withUniqueIds } from "./unique-ids.js";
import { finalizeWrite, loadVocabulary, normalizeLinks, type RewrittenLink } from "./write-path.js";

export interface PromoteHeadingResult {
  file: string;
  section_id: string;
  commit: string;
  /** Each `checksum` is for the next change to that section (ADR 0132). */
  promoted: { section_id: string; title: string; level: number; checksum: string }[];
  body: string;
  checksum: string;
  /** Links taflux wrote in the unambiguous form (`normalizeLinks`). */
  rewritten_links: RewrittenLink[];
}

/**
 * `promote_heading`: turns the headings in a submitted body into sections of
 * their own, in one commit, so no text is duplicated (see `promoteHeadings`).
 * The parent keeps its id. New sections take over its type, classification
 * and tier (written out, ADR 0068, point 11) but start unconfirmed and human_only.
 */
export async function promoteHeadingsOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  actor: Actor,
  args: {
    file: string;
    section_id: string;
    body: string;
  } & AsRead,
): Promise<PromoteHeadingResult> {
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
  // «Changed in the meantime» (ADR 0019), as in write_section: promoting
  // truncates the parent body, so a save from an outdated text would drop
  // what someone else wrote there.
  assertAsRead(args.file, stored, args);

  const headings = findHeadingsInBody(args.body);
  if (headings.length === 0) {
    throw new WriteRuleError(
      `promote_heading: the submitted body contains no heading. Use ` + `write_section for an ordinary body edit.`,
      { reason: "promote_no_heading" },
    );
  }

  const note = noteStateOf(doc);
  const parentState = getSectionState(note, args.section_id);
  // Footnotes per part, before the body is split (ADR 0100).
  const cited = citeAcrossHeadings(args.section_id, args.body, note.sources ?? []);
  const { doc: promotedDoc, promoted } = await withUniqueIds(fs, (ids) =>
    promoteHeadings(doc, args.section_id, cited.body, ids),
  );
  // The links of the parent and of every promoted text, unambiguous
  // (docs/graveyard/entwurf/okf-links.md#tfx-3503b19).
  const linked = await normalizeLinks(
    fs,
    index,
    bundles,
    args.file,
    promotedDoc,
    [args.section_id, ...promoted.map((p) => p.id)],
    (await actingRights(fs, actor)).mayRead,
  );
  const nextDoc = linked.doc;

  let nextNote = withCitedLine(note, args.section_id, cited.parts[0] ?? []);
  for (const [i, p] of promoted.entries()) {
    const refs = cited.parts[i + 1] ?? [];
    const state: SectionState = {
      id: p.id,
      ...(parentState?.type ? { type: parentState.type } : {}),
      validity: "current",
      tier: parentState?.tier ?? "informational",
      // Fail-closed: without a parent line, the most closed level.
      classification: parentState?.classification ?? "secret",
      curation: "human_only",
      ...(refs.length > 0 ? { sources: refs } : {}),
    };
    assertCreateInvariants(state);
    nextNote = upsertSectionState(nextNote, state);
  }

  const promotedIds = promoted.map((p) => p.id).join(", ");
  const { commit, markdown } = await finalizeWrite(
    fs,
    git,
    author,
    vocab,
    args.file,
    nextDoc,
    nextNote,
    `taflux: promote_heading ${args.file}#${args.section_id} -> ${promotedIds}`,
    [],
    bundles,
    { actor, previous: note },
  );

  const written = parseDocument(markdown);
  const checksumOf = (id: string): string => {
    const s = getSection(written, id);
    return sectionChecksum(s?.title ?? "", s?.body ?? "");
  };
  return {
    file: args.file,
    section_id: args.section_id,
    commit,
    promoted: promoted.map((p) => ({
      section_id: p.id,
      title: p.title,
      level: p.depth,
      checksum: checksumOf(p.id),
    })),
    body: getSection(written, args.section_id)?.body ?? "",
    checksum: checksumOf(args.section_id),
    rewritten_links: linked.rewritten,
  };
}
