import {
  parseDocument,
  normalizeIds,
  assertAllAddressed,
  serializeDocument,
  noteStateOf,
  headerOf,
  withHeader,
  composeHeader,
  nowIso,
  upsertSectionState,
  canonicalizeTerm,
  termsOf,
  proposeTerm,
  addTermToVocabularyMarkdown,
  removeTermFromVocabularyMarkdown,
  setTermDescriptionInVocabularyMarkdown,
  setTermFieldInVocabularyMarkdown,
  relationRole,
  vocabularyEntry,
  isDerivedRelation,
  TafluxError,
  isKnownTerm,
  runCommitGate,
  WriteRuleError,
  type FileSystemPort,
  type GitPort,
  type GitAuthor,
  type NoteState,
  type ParsedDocument,
  type Tier,
  type Actor,
  type TermProposal,
  type VocabularyKind,
  type Curation,
  type RelationRole,
} from "@taflux/knowledge-store";
import { generatedHumanActor } from "../attribution.js";
import { loadBundleMap } from "../bundle-registry.js";
import type { IndexPort, EmbedderPort } from "@taflux/knowledge-store";
import { isKnowledgeFile } from "./notes.js";
import {
  EMPTY_VOCABULARY,
  SCHEMA_VOCAB_PATH,
  loadVocabulary,
} from "./write-path.js";
import { filesToRead, type Directory } from "../directory.js";

/**
 * Vocabulary operations: proposing, adding, listing, merging, renaming,
 * describing and removing curated terms. All changes are human-only.
 */

/**
 * ADR 0086: a relation term with a role is protected. The code finds the
 * meaning of «contradiction», «exception» or «related» only through it;
 * removed or merged away, nobody could resolve a contradiction as an
 * exception any more, and nobody would learn it. Its own step before the
 * write, so a test reaches it alone. Renaming stays allowed and takes the
 * role along (renameVocabularyTermOp): the name is the company's.
 */
export function assertTermNotProtected(
  vocab: Awaited<ReturnType<typeof loadVocabulary>>,
  kind: VocabularyKind,
  term: string,
  how: "remove" | "merge",
): void {
  if (kind !== "relation") return;
  // A synonym of a protected term is not the term: removing it is fine.
  if (canonicalizeTerm(vocab, kind, term) !== term) return;
  const role = relationRole(vocab, term);
  if (role === undefined) return;
  if (how === "remove") {
    throw new WriteRuleError(
      `"${term}" has the role "${role}": the code reads that meaning from it, ` +
        `so it cannot be removed. Rename it if the company calls it differently.`,
      { reason: "vocab_role_protected", params: { term, role } },
    );
  }
  throw new WriteRuleError(
    `"${term}" has the role "${role}" and cannot be merged into another term: ` +
      `the role would be lost. Merge the other term into "${term}" instead, or ` +
      `rename "${term}".`,
    { reason: "vocab_role_protected_merge", params: { term, role } },
  );
}

/** Key of a term in the usage counts. */
function usageKey(kind: string, term: string): string {
  return `${kind}\u0000${term}`;
}

/** `propose_vocabulary_term`: assesses a term; writes nothing. */
export async function proposeVocabularyTermOp(
  fs: FileSystemPort,
  embedder: EmbedderPort | undefined,
  args: {
    kind: VocabularyKind;
    term: string;
    description?: string;
    reverse?: string;
  },
): Promise<TermProposal & { reverse?: string }> {
  const vocab = await loadVocabulary(fs);
  const proposal = await proposeTerm(vocab, args.kind, args.term, {
    embedder,
    ...(args.description ? { description: args.description } : {}),
  });
  // A new relation is proposed with its name read from the target (ADR
  // 0044), so the human who adds it decides on both names at once. A term
  // that resolves to a curated one has its reverse already.
  const reverse = args.reverse?.trim();
  if (args.kind === "relation" && !proposal.resolved_to && !reverse) {
    throw new WriteRuleError(
      `a new relation is proposed with \`reverse\`: its name read from the ` +
        `target (ADR 0044); the term itself when it reads the same both ways`,
      { reason: "vocab_reverse_required", params: { term: String(args.term) } },
    );
  }
  return {
    ...proposal,
    ...(args.kind === "relation" && reverse ? { reverse } : {}),
  };
}

export interface AddVocabularyTermResult {
  kind: VocabularyKind;
  term: string;
  /** Set when the term was filed as a synonym rather than a new entry. */
  synonym_of?: string;
  commit: string;
}

/**
 * `add_vocabulary_term`: adds a term, or a synonym of an existing term.
 * Human-only: agents propose, humans decide.
 */
export async function addVocabularyTermOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  actor: Actor,
  args: {
    kind: VocabularyKind;
    term: string;
    synonym_of?: string;
    description?: string;
    default_tier?: Tier;
    default_review_interval?: string;
    curation_cap?: Curation;
    /** Relations: required for a new primary term (ADR 0044). */
    reverse?: string;
  },
): Promise<AddVocabularyTermResult> {
  if (actor !== "human") {
    throw new WriteRuleError(
      `only a human may change the curated vocabulary; an agent may call ` +
        `propose_vocabulary_term and present the result`,
      { reason: "vocab_human_only" },
    );
  }
  const vocab = await loadVocabulary(fs);
  const existing = canonicalizeTerm(vocab, args.kind, args.term);
  if (existing && !args.synonym_of) {
    throw new WriteRuleError(
      `"${args.term}" already resolves to the curated ${args.kind} "${existing}"`,
      {
        reason: "term_resolves",
        params: {
          term: String(args.term),
          kind: String(args.kind),
          existing: String(existing),
        },
      },
    );
  }

  const current = (await fs.readFile(SCHEMA_VOCAB_PATH)) ?? EMPTY_VOCABULARY;
  const text = addTermToVocabularyMarkdown(current, {
    kind: args.kind,
    term: args.term,
    ...(args.synonym_of ? { synonymOf: args.synonym_of } : {}),
    ...(args.description ? { description: args.description } : {}),
    ...(args.default_tier ? { default_tier: args.default_tier } : {}),
    ...(args.default_review_interval
      ? { default_review_interval: args.default_review_interval }
      : {}),
    ...(args.curation_cap ? { curation_cap: args.curation_cap } : {}),
    ...(args.reverse ? { reverse: args.reverse } : {}),
  });

  await fs.writeFile(SCHEMA_VOCAB_PATH, text);
  const commit = await git.commit(
    [SCHEMA_VOCAB_PATH],
    args.synonym_of
      ? `taflux: vocabulary ${args.kind} "${args.term}" as synonym of "${args.synonym_of}"`
      : `taflux: vocabulary ${args.kind} "${args.term}"`,
    author,
  );
  return {
    kind: args.kind,
    term: args.term,
    ...(args.synonym_of ? { synonym_of: args.synonym_of } : {}),
    commit,
  };
}

export interface VocabularyTermView {
  kind: VocabularyKind;
  term: string;
  description?: string;
  synonyms: string[];
  default_tier?: Tier;
  default_review_interval?: string;
  curation_cap?: Curation;
  /**
   * Relations only: what the code reads into the term (docs/entwurf/vorrang.md).
   * The editor needs it to know which edges are contradictions and
   * exceptions; without it, it fell back to the synonym `contradicts`.
   */
  role?: RelationRole;
  /** Relations: the name read from the target (ADR 0044). */
  reverse?: string;
  /** Number of places using the term. */
  usage: number;
}

export interface ListVocabularyResult {
  terms: VocabularyTermView[];
}

/**
 * `list_vocabulary`: every curated term with its usage count, which decides
 * whether a term can be removed and what a merge would rewrite.
 */
export async function listVocabularyOp(
  fs: FileSystemPort,
  /** Since Schritt 7: counts from the directory, exact (see below). */
  directory?: Directory,
): Promise<ListVocabularyResult> {
  const vocab = await loadVocabulary(fs);
  const usage = await countVocabularyUsage(fs, directory);
  const terms: VocabularyTermView[] = [];
  for (const kind of ["type", "tag", "relation"] as VocabularyKind[]) {
    for (const term of termsOf(vocab, kind)) {
      const entry = vocabularyEntry(vocab, kind, term);
      terms.push({
        kind,
        term,
        ...(entry?.description ? { description: entry.description } : {}),
        synonyms: entry?.synonyms ?? [],
        ...(entry?.default_tier ? { default_tier: entry.default_tier } : {}),
        ...(entry?.default_review_interval
          ? { default_review_interval: entry.default_review_interval }
          : {}),
        ...(entry?.curation_cap ? { curation_cap: entry.curation_cap } : {}),
        ...(entry?.role ? { role: entry.role } : {}),
        ...(entry?.reverse ? { reverse: entry.reverse } : {}),
        usage: usage.get(usageKey(kind, term)) ?? 0,
      });
    }
  }
  return { terms };
}

/**
 * How often each term is used across the tree, keyed by `usageKey`.
 *
 * Since Schritt 7: with the directory, its counts for every
 * file unchanged since its marker, and the files changed since then
 * counted here. Exact, so «remove only when unused» still holds; without
 * the directory, every file is read as before.
 */
async function countVocabularyUsage(
  fs: FileSystemPort,
  directory?: Directory,
): Promise<Map<string, number>> {
  const fromDirectory = await directory?.termCounts?.((path) =>
    countFileUsage(fs, path),
  );
  if (fromDirectory) return fromDirectory;
  const counts = new Map<string, number>();
  for (const rel of await fs.listFiles(".")) {
    if (!isKnowledgeFile(rel)) continue;
    for (const [k, n] of await countFileUsage(fs, rel)) {
      counts.set(k, (counts.get(k) ?? 0) + n);
    }
  }
  return counts;
}

/** The usage counts of one file. */
async function countFileUsage(
  fs: FileSystemPort,
  rel: string,
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  const bump = (kind: string, term: string): void => {
    const key = usageKey(kind, term);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  };
  {
    const md = await fs.readFile(rel);
    if (md === null) return counts;
    const doc = parseDocument(md);
    const fileType = doc.frontmatter.type;
    if (typeof fileType === "string" && fileType.trim()) bump("type", fileType);
    const tags = doc.frontmatter.tags;
    if (Array.isArray(tags)) {
      for (const t of tags) if (typeof t === "string") bump("tag", t);
    }
    for (const state of noteStateOf(doc).sections) {
      if (state.type) bump("type", state.type);
      for (const e of state.edges ?? []) {
        if (!isDerivedRelation(e.type)) bump("relation", e.type);
      }
    }
  }
  return counts;
}

export interface UsageSite {
  file: string;
  section_id?: string;
  where: "section_type" | "file_type" | "file_tag" | "relation";
}

export interface MergeTermsResult {
  kind: VocabularyKind;
  from: string;
  into: string;
  /** The places that would be (preview) or were rewritten. */
  sites: UsageSite[];
  commit?: string;
  preview: boolean;
}

/**
 * `merge_vocabulary_terms`: `from` becomes a synonym of `into`, and every use
 * is rewritten. Without `confirm` it only returns the affected places, since
 * it may rewrite many notes.
 */
export async function mergeVocabularyTermsOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  actor: Actor,
  args: {
    kind: VocabularyKind;
    from: string;
    into: string;
    confirm?: boolean;
  },
): Promise<MergeTermsResult> {
  // Refused before the preview too: a preview of a merge that is never
  // allowed would only mislead.
  assertTermNotProtected(await loadVocabulary(fs), args.kind, args.from, "merge");
  return mergeTerms(fs, git, author, index, actor, args);
}

/**
 * The merge itself. Also the middle step of a rename, which carries the
 * role to the new name itself and therefore may merge a protected term.
 */
async function mergeTerms(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  _index: IndexPort | undefined,
  actor: Actor,
  args: {
    kind: VocabularyKind;
    from: string;
    into: string;
    confirm?: boolean;
  },
): Promise<MergeTermsResult> {
  if (actor !== "human") {
    throw new WriteRuleError(
      `merging vocabulary terms rewrites notes across the bundle and changes ` +
        `the curated vocabulary; both are human-only. An agent may propose it.`,
      { reason: "vocab_merge_human_only" },
    );
  }
  const vocab = await loadVocabulary(fs);
  if (!isKnownTerm(vocab, args.kind, args.into)) {
    throw new WriteRuleError(
      `"${args.into}" is not a curated ${args.kind}; merge into an existing term`,
      {
        reason: "merge_target_unknown",
        params: { term: String(args.into), kind: String(args.kind) },
      },
    );
  }
  if (args.from === args.into) {
    throw new WriteRuleError(`a term cannot be merged into itself`, {
      reason: "merge_self",
    });
  }

  const sites: UsageSite[] = [];
  const edits: {
    file: string;
    doc: ParsedDocument;
    note: NoteState;
    previous: NoteState;
  }[] = [];

  // Since Schritt 7: only the notes the directory lists for the term.
  const files =
    args.kind === "relation" && isDerivedRelation(args.from)
      ? await fs.listFiles(".")
      : await filesToRead(fs, (st) => st.pathsWithTerm(args.kind, args.from));
  for (const rel of files) {
    if (!isKnowledgeFile(rel)) continue;
    const md = await fs.readFile(rel);
    if (md === null) continue;
    const doc = parseDocument(md);
    const previous = noteStateOf(doc);
    const header = headerOf(doc);

    // Header changes go through withHeader (the canonical serialiser).
    let nextDoc = doc;
    if (args.kind === "type" && header.type === args.from) {
      sites.push({ file: rel, where: "file_type" });
      nextDoc = withHeader(nextDoc, { ...headerOf(nextDoc), type: args.into });
    }
    if (args.kind === "tag" && (header.tags ?? []).includes(args.from)) {
      sites.push({ file: rel, where: "file_tag" });
      nextDoc = withHeader(nextDoc, {
        ...headerOf(nextDoc),
        tags: [
          ...new Set(
            (header.tags ?? []).map((t) => (t === args.from ? args.into : t)),
          ),
        ],
      });
    }

    let note = previous;
    for (const state of previous.sections) {
      if (args.kind === "type" && state.type === args.from) {
        sites.push({ file: rel, section_id: state.id, where: "section_type" });
        note = upsertSectionState(note, { ...state, type: args.into });
      }
      if (
        args.kind === "relation" &&
        (state.edges ?? []).some((e) => e.type === args.from)
      ) {
        sites.push({ file: rel, section_id: state.id, where: "relation" });
        // biome-ignore lint/style/noNonNullAssertion: state is one of previous.sections, and upsertSectionState keeps every id in note.
        const current = note.sections.find((x) => x.id === state.id)!;
        note = upsertSectionState(note, {
          ...current,
          edges: (current.edges ?? []).map((e) =>
            e.type === args.from ? { ...e, type: args.into } : e,
          ),
        });
      }
    }
    if (nextDoc !== doc || note !== previous) {
      edits.push({ file: rel, doc: nextDoc, note, previous });
    }
  }

  if (!args.confirm) {
    return {
      kind: args.kind,
      from: args.from,
      into: args.into,
      sites,
      preview: true,
    };
  }

  // Check all files before anything is written, so a refusal cannot leave
  // the merge half done.
  for (const edit of edits) assertAllAddressed(edit.doc, edit.file);

  // Register the synonym first, so the rewritten notes pass the gate.
  const vocabWrite = await addVocabularyTermOp(fs, git, author, actor, {
    kind: args.kind,
    term: args.from,
    synonym_of: args.into,
  });
  const bundles = await loadBundleMap(fs);
  const freshVocab = await loadVocabulary(fs);

  const paths: string[] = [];
  for (const edit of edits) {
    const { doc } = normalizeIds(edit.doc, edit.file);
    const finalDoc = withHeader(
      doc,
      composeHeader(doc, edit.note, freshVocab, {
        by: generatedHumanActor() ?? "human:unnamed",
        at: nowIso(),
      }),
    );
    runCommitGate(edit.file, finalDoc, freshVocab, {
      bundles,
      previous: edit.previous,
      authorship: { actor },
    });
    const markdown = serializeDocument(finalDoc);
    await fs.writeFile(edit.file, markdown);
    paths.push(edit.file);
  }

  const commit = paths.length
    ? await git.commit(
        paths,
        `taflux: merge ${args.kind} "${args.from}" into "${args.into}" ` +
          `(${sites.length} site(s))`,
        author,
      )
    : vocabWrite.commit;

  return {
    kind: args.kind,
    from: args.from,
    into: args.into,
    sites,
    commit,
    preview: false,
  };
}

export interface RemoveTermResult {
  kind: VocabularyKind;
  term: string;
  commit?: string;
  /** Present when the term is still in use; nothing was removed. */
  sites?: UsageSite[];
}

/** `remove_vocabulary_term`: removes an unused term, or reports where it is used. */
export async function removeVocabularyTermOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  actor: Actor,
  args: { kind: VocabularyKind; term: string },
  /** Exact counts from the directory (Schritt 7); else every file. */
  directory?: Directory,
): Promise<RemoveTermResult> {
  if (actor !== "human") {
    throw new WriteRuleError(`the curated vocabulary is human-only`,
      { reason: "vocab_human_only" },
    );
  }
  assertTermNotProtected(await loadVocabulary(fs), args.kind, args.term, "remove");
  const usage = await countVocabularyUsage(fs, directory);
  const count = usage.get(usageKey(args.kind, args.term)) ?? 0;
  if (count > 0) {
    const sites = await findVocabularySites(fs, args.kind, args.term);
    return { kind: args.kind, term: args.term, sites };
  }
  const commit = await deleteVocabularyTerm(
    fs,
    git,
    author,
    args.kind,
    args.term,
  );
  return { kind: args.kind, term: args.term, commit };
}

/** Removes a term from `schema/vocabulary.md` and commits. */
async function deleteVocabularyTerm(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  kind: VocabularyKind,
  term: string,
  /** A rename: the role the removed term had, now on the new name. */
  carry?: { term: string; role: RelationRole },
): Promise<string> {
  const current = await fs.readFile(SCHEMA_VOCAB_PATH);
  if (current === null) {
    throw new TafluxError("not_found", `no ${SCHEMA_VOCAB_PATH} to edit`,
      { reason: "vocab_file_missing", params: { file: SCHEMA_VOCAB_PATH } },
    );
  }
  const removed = removeTermFromVocabularyMarkdown(current, kind, term);
  if (removed === current) {
    throw new WriteRuleError(`"${term}" is not a curated ${kind}`, {
      reason: "term_unknown",
      params: { term: String(term), kind: String(kind) },
    });
  }
  const next = carry
    ? setTermFieldInVocabularyMarkdown(removed, kind, carry.term, "role", carry.role)
    : removed;
  await fs.writeFile(SCHEMA_VOCAB_PATH, next);
  return git.commit(
    [SCHEMA_VOCAB_PATH],
    carry
      ? `taflux: rename ${kind} "${term}" to "${carry.term}" (role ${carry.role})`
      : `taflux: remove ${kind} "${term}" from the vocabulary (unused)`,
    author,
  );
}

async function findVocabularySites(
  fs: FileSystemPort,
  kind: VocabularyKind,
  term: string,
): Promise<UsageSite[]> {
  const sites: UsageSite[] = [];
  // Since Schritt 7: only the notes the directory lists for the term. The
  // directory leaves derived relations out (as the counts do): all files.
  const files =
    kind === "relation" && isDerivedRelation(term)
      ? await fs.listFiles(".")
      : await filesToRead(fs, (st) => st.pathsWithTerm(kind, term));
  for (const rel of files) {
    if (!isKnowledgeFile(rel)) continue;
    const md = await fs.readFile(rel);
    if (md === null) continue;
    const front = parseDocument(md).frontmatter;
    if (kind === "type" && front.type === term) {
      sites.push({ file: rel, where: "file_type" });
    }
    if (kind === "tag") {
      const tags = front.tags;
      if (Array.isArray(tags) && tags.includes(term)) {
        sites.push({ file: rel, where: "file_tag" });
      }
    }
    for (const state of noteStateOf(parseDocument(md)).sections) {
      if (kind === "type" && state.type === term) {
        sites.push({ file: rel, section_id: state.id, where: "section_type" });
      }
      if (
        kind === "relation" &&
        (state.edges ?? []).some((e) => e.type === term)
      ) {
        sites.push({ file: rel, section_id: state.id, where: "relation" });
      }
    }
  }
  return sites;
}

export interface RenameTermResult {
  kind: VocabularyKind;
  from: string;
  to: string;
  sites: UsageSite[];
  commit?: string;
  preview: boolean;
}

/**
 * `rename_vocabulary_term`: renames a term and rewrites every use. Unlike a
 * merge, the old spelling is not kept as a synonym (e.g. fixing `guidline`).
 * Without `confirm` it only returns the affected places.
 */
export async function renameVocabularyTermOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  actor: Actor,
  args: { kind: VocabularyKind; from: string; to: string; confirm?: boolean },
): Promise<RenameTermResult> {
  if (actor !== "human") {
    throw new WriteRuleError(`the curated vocabulary is human-only`,
      { reason: "vocab_human_only" },
    );
  }
  const to = args.to.trim();
  if (!to)
    throw new WriteRuleError(`the new name may not be empty`, {
      reason: "name_empty",
    });
  if (to === args.from) {
    throw new WriteRuleError(`"${to}" is already the name`, {
      reason: "name_unchanged",
      params: { name: String(to) },
    });
  }
  const vocab = await loadVocabulary(fs);
  if (!isKnownTerm(vocab, args.kind, args.from)) {
    throw new WriteRuleError(`"${args.from}" is not a curated ${args.kind}`, {
      reason: "term_unknown",
      params: { term: String(args.from), kind: String(args.kind) },
    });
  }
  if (isKnownTerm(vocab, args.kind, to)) {
    throw new WriteRuleError(
      `"${to}" already resolves to a curated ${args.kind}. Renaming would ` +
        `collide with it; use merge_vocabulary_terms if the two mean the same.`,
      {
        reason: "rename_collides",
        params: { name: String(to), kind: String(args.kind) },
      },
    );
  }

  const sites = await findVocabularySites(fs, args.kind, args.from);
  if (!args.confirm) {
    return { kind: args.kind, from: args.from, to, sites, preview: true };
  }

  // Add the new name, rewrite the notes, then drop the old name; the commit
  // gate needs the new name to exist while notes are rewritten.
  const entry = vocabularyEntry(vocab, args.kind, args.from);
  await addVocabularyTermOp(fs, git, author, actor, {
    kind: args.kind,
    term: to,
    ...(entry?.description ? { description: entry.description } : {}),
    // A relation keeps its name from the other end (ADR 0044). One that
    // read the same both ways still does under its new name: the role
    // `related` requires it (ADR 0086), and «widerspricht» renamed would
    // otherwise read as the old name from the other end.
    ...(entry?.reverse
      ? { reverse: entry.reverse === args.from ? to : entry.reverse }
      : {}),
  });

  await mergeTerms(fs, git, author, index, actor, {
    kind: args.kind,
    from: args.from,
    into: to,
    confirm: true,
  });

  // The merge left the old spelling as a synonym; a rename removes it. A
  // role goes along to the new name in the same commit (ADR 0086): renamed
  // without it, «widerspricht» would no longer be a contradiction, and
  // nothing would say so. It is set only after the merge: while the old
  // name still has it, a second claim of the role stops every write
  // (vocab_role_claimed).
  const commit = await deleteVocabularyTerm(
    fs,
    git,
    author,
    args.kind,
    args.from,
    entry?.role ? { term: to, role: entry.role } : undefined,
  );
  return {
    kind: args.kind,
    from: args.from,
    to,
    sites,
    commit,
    preview: false,
  };
}

export interface DescribeTermResult {
  kind: VocabularyKind;
  term: string;
  description: string;
  commit: string;
}

/** `describe_vocabulary_term`: sets or corrects a term's one-line description. */
export async function describeVocabularyTermOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  actor: Actor,
  args: { kind: VocabularyKind; term: string; description: string },
): Promise<DescribeTermResult> {
  if (actor !== "human") {
    throw new WriteRuleError(`the curated vocabulary is human-only`,
      { reason: "vocab_human_only" },
    );
  }
  const vocab = await loadVocabulary(fs);
  const canonical = canonicalizeTerm(vocab, args.kind, args.term);
  if (!canonical) {
    throw new WriteRuleError(`"${args.term}" is not a curated ${args.kind}`, {
      reason: "term_unknown",
      params: { term: String(args.term), kind: String(args.kind) },
    });
  }
  const current = await fs.readFile(SCHEMA_VOCAB_PATH);
  if (current === null) {
    throw new TafluxError("not_found", `no ${SCHEMA_VOCAB_PATH} to edit`,
      { reason: "vocab_file_missing", params: { file: SCHEMA_VOCAB_PATH } },
    );
  }
  const next = setTermDescriptionInVocabularyMarkdown(
    current,
    args.kind,
    canonical,
    args.description.trim(),
  );
  await fs.writeFile(SCHEMA_VOCAB_PATH, next);
  const commit = await git.commit(
    [SCHEMA_VOCAB_PATH],
    `taflux: describe ${args.kind} "${canonical}"`,
    author,
  );
  return {
    kind: args.kind,
    term: canonical,
    description: args.description.trim(),
    commit,
  };
}
