import type { IndexPort } from "@taflux/knowledge-store";
import {
  type Actor,
  assertCreateInvariants,
  type Classification,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
  IMPORT_FALLBACK_TYPE,
  importedSectionState,
  isSchemaPath,
  isViewPath,
  listSections,
  type NoteState,
  normalizeIds,
  parseDocument,
  planImport,
  replaceSectionBody,
  termsOf,
  upsertSectionState,
  WriteRuleError,
} from "@taflux/knowledge-store";
import { loadBundleMap } from "../bundle-registry.js";
import { actingRights } from "./acting-rights.js";
import type { ReviewFlag } from "./create-section.js";
import { resolvePlacement } from "./inbox.js";
import { assertNewFileName, numberedName } from "./names.js";
import { citeInBody } from "./sources.js";
import { withUniqueIds } from "./unique-ids.js";
import { finalizeWrite, loadVocabulary, normalizeLinks, type RewrittenLink } from "./write-path.js";

export interface ImportResult {
  file: string;
  title: string;
  type: string;
  commit: string;
  sections: { section_id: string; title: string; level: number }[];
  /** Links taflux wrote in the unambiguous form (`normalizeLinks`). */
  rewritten_links?: RewrittenLink[];
  /** Present when the source's type was not curated and the placeholder ran. */
  review_flag?: ReviewFlag;
  /** Source tags that are not curated; not written, shown for a decision. */
  dropped_tags?: string[];
  /** Keys of the source's header not taken over (ADR 0096, point 8). */
  dropped_fields?: string[];
  /** Foreign `sources` entries without id or resource, not taken over. */
  dropped_sources?: string[];
  /**
   * Footnotes (ADR 0100, point 8): foreign definition texts replaced by the
   * one taflux writes from the entry, entries created for footnotes without
   * one, and footnotes kept as plain text because no entry could carry them.
   */
  footnotes?: { replaced?: { label: string; text: string }[]; created?: string[]; as_text?: string[] };
  /** True when loose text before the first heading was given a note. */
  wrapped_preamble?: boolean;
  /** Set when the requested path was taken and a free one was chosen. */
  renamed_from?: string;
}

/**
 * The first free path of `name.md`, `name-2.md` … `name-10.md`. More
 * collisions suggest the same file being imported repeatedly, which is refused.
 */
async function freePath(fs: FileSystemPort, wanted: string): Promise<string> {
  if ((await fs.readFile(wanted)) === null) return wanted;
  for (let n = 2; n <= 10; n++) {
    // Shortened where needed, so the variant still follows ADR 0063.
    const candidate = numberedName(wanted, n);
    if ((await fs.readFile(candidate)) === null) return candidate;
  }
  throw new WriteRuleError(
    `import: "${wanted}" and nine variants of it already exist. Pick a different ` +
      `destination — this looks like the same file arriving again.`,
    { reason: "import_no_free_name", params: { file: String(wanted) } },
  );
}

/**
 * `import_note`: imports a markdown file as notes, one per heading, all
 * unconfirmed and human_only (see `planImport`). Human-only, since it creates
 * governance state for unread text.
 *
 * Never overwrites: a taken path is replaced by the next free one, and the note
 * waits in the inbox of its target bundle, like a created one (without a
 * target: in the general inbox).
 */
export async function importNoteOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  actor: Actor,
  args: {
    file: string;
    markdown: string;
    classification: Classification;
    type?: string;
    title?: string;
    /** A stable id of the source document; never a path (see `planImport`). */
    document_id?: string;
    /** The source's own revision label, when it has one. */
    revision?: string;
    /**
     * The bundle this note is meant for: it waits in that bundle's inbox.
     * Without it, in the general inbox.
     */
    target_bundle?: string;
  },
): Promise<ImportResult> {
  if (actor !== "human") {
    throw new WriteRuleError(
      `only a human may import: an import seeds the governance state of text ` + `nobody here has reviewed yet`,
      { reason: "import_human_only" },
    );
  }
  if (!/\.md$/i.test(args.file)) {
    throw new WriteRuleError(`import: the destination must be a .md path`, {
      reason: "import_not_md",
    });
  }
  // An import always makes a new file (it never overwrites), so its name
  // follows the rule for new names (ADR 0063), also where the path exists.
  assertNewFileName(args.file);
  if (isViewPath(args.file) || isSchemaPath(args.file)) {
    throw new WriteRuleError(
      `import: "${args.file}" is a reserved path (_views/** is generated, schema/** is curated by hand)`,
      { reason: "import_reserved_path", params: { file: String(args.file) } },
    );
  }
  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  // Without a target an import goes to the general inbox
  // (ADR 0013, point 3).
  const placement = await resolvePlacement(fs, args.file, args.target_bundle, bundles, { allowGeneral: true });
  const file = await freePath(fs, placement.file);

  const plan = planImport({
    markdown: args.markdown,
    vocabulary: vocab,
    ...(args.document_id ? { documentId: args.document_id } : {}),
    ...(args.revision ? { revision: args.revision } : {}),
    ...(args.type ? { type: args.type } : {}),
    ...(args.title ? { fallbackTitle: args.title } : {}),
  });

  // Let the placeholder type pass the gate in this write.
  if (plan.usedFallbackType && !vocab.types.has(IMPORT_FALLBACK_TYPE)) {
    vocab.types.set(IMPORT_FALLBACK_TYPE, {
      type: IMPORT_FALLBACK_TYPE,
      default_tier: "informational",
    });
  }

  // Import deliberately assigns ids to foreign text (hence no parseForWrite);
  // it arrives as `origin: import`, unconfirmed.
  const { doc: ided } = await withUniqueIds(fs, (ids) => normalizeIds(parseDocument(plan.markdown), file, ids));
  // Each section gets the definitions of the footnotes it cites
  // (ADR 0100, point 8); the plan took them out of the text.
  const allSources = [plan.provenance, ...plan.sources];
  const citedBy = new Map<string, string[]>();
  let fresh = ided;
  for (const section of listSections(ided)) {
    const cited = citeInBody(section.id, section.body, allSources, [], new Map());
    if (cited.references.length === 0) continue;
    citedBy.set(section.id, cited.references);
    fresh = replaceSectionBody(fresh, section.id, cited.body);
  }
  // The links of the imported text, unambiguous where they name a section
  // the importing person may read (docs/graveyard/entwurf/okf-links.md#tfx-3503b19).
  const linked = await normalizeLinks(
    fs,
    index,
    bundles,
    file,
    fresh,
    listSections(fresh).map((s) => s.id),
    (await actingRights(fs, actor)).mayRead,
  );
  const doc = linked.doc;
  let note: NoteState = {
    sections: [],
    sources: allSources,
    ...(placement.proposed_location ? { proposed_location: placement.proposed_location } : {}),
  };
  for (const section of listSections(doc)) {
    const state = importedSectionState({
      id: section.id,
      type: plan.type,
      classification: args.classification,
      tier: plan.tier ?? "informational",
      sourceId: plan.provenance.id,
      cited: citedBy.get(section.id) ?? [],
    });
    assertCreateInvariants(state);
    note = upsertSectionState(note, state);
  }

  const { commit } = await finalizeWrite(
    fs,
    git,
    author,
    vocab,
    file,
    doc,
    note,
    `taflux: import ${file} (${listSections(doc).length} notes)`,
    [],
    bundles,
    { actor, previous: null },
  );

  const result: ImportResult = {
    file,
    title: plan.title,
    type: plan.type,
    commit,
    sections: listSections(doc).map((s) => ({
      section_id: s.id,
      title: s.title,
      level: s.depth,
    })),
  };
  if (linked.rewritten.length > 0) result.rewritten_links = linked.rewritten;
  if (plan.usedFallbackType) {
    result.review_flag = {
      reason: "unknown_type",
      action:
        `The source did not state a curated type, so every note was imported as ` +
        `"${IMPORT_FALLBACK_TYPE}" at the lowest tier. Re-type them before they ` +
        `carry any weight.`,
      known_types: termsOf(vocab, "type").filter((t) => t !== IMPORT_FALLBACK_TYPE),
    };
  }
  if (plan.droppedTags.length) result.dropped_tags = plan.droppedTags;
  if (plan.droppedFields.length) result.dropped_fields = plan.droppedFields;
  if (plan.droppedSources.length) result.dropped_sources = plan.droppedSources;
  const f = plan.footnotes;
  if (f.replaced.length + f.created.length + f.asText.length > 0) {
    result.footnotes = {
      ...(f.replaced.length ? { replaced: f.replaced } : {}),
      ...(f.created.length ? { created: f.created } : {}),
      ...(f.asText.length ? { as_text: f.asText } : {}),
    };
  }
  if (plan.wrappedPreamble) result.wrapped_preamble = true;
  // Against the placed path, not the requested one: an import into a
  // bundle always lands in its inbox, and that alone is no clash.
  if (file !== placement.file) result.renamed_from = placement.file;
  return result;
}
