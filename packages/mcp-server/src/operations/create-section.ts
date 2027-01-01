import type { EmbedderPort, IndexPort, QueryResult } from "@taflux/knowledge-store";
import {
  type Actor,
  assertCreateInvariants,
  type Classification,
  type Curation,
  canonicalizeTerm,
  classificationRank,
  createFile,
  defaultTierForType,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
  getSection,
  getSectionState,
  headerOf,
  insertSection,
  isPersonEntry,
  listSections,
  type NoteState,
  normalizeIds,
  noteStateOf,
  noteTitleFor,
  nowIso,
  type Person,
  parseDocument,
  parseRepoConfig,
  QUARANTINE_QUOTA_PER_CLIENT_DEFAULT,
  REPO_CONFIG_PATH,
  type ReadableBundles,
  randomSalt,
  readableBundlesFor,
  SectionNotFoundError,
  type SectionState,
  sectionChecksum,
  type Tier,
  termsOf,
  upsertSectionState,
  type Validity,
  WriteRuleError,
  withCanonicalDefinitions,
  withRenamedReferences,
} from "@taflux/knowledge-store";
import { loadBundleMap } from "../bundle-registry.js";
import type { Directory } from "../directory.js";
import { mark } from "../timing.js";
import { actingRights } from "./acting-rights.js";
import { resolvePlacement } from "./inbox.js";
import { freeNameBeside } from "./names.js";
import { derivedOf, isKnowledgeFile, parseForWrite, readView, type SectionDerived } from "./notes.js";
import { proposerMayConfirm, scopeAdmits } from "./relation-guards.js";
import { addNewSources, citeInBody, footnotesReport, type SourceInput } from "./sources.js";
import { applyTypeDecision } from "./type-decision.js";
import { withUniqueIds } from "./unique-ids.js";
import {
  type ExtraWrite,
  finalizeWrite,
  generatedActorFor,
  loadVocabulary,
  normalizeLinks,
  type RewrittenLink,
} from "./write-path.js";

/**
 * `create_section`: adds a section to a note, creating the note if needed.
 * A new note waits in the inbox of its target bundle; writes from a
 * write-only endpoint are quarantined.
 */

/**
 * Placeholder type when a caller omits `type`. The commit gate accepts it (see
 * `PLACEHOLDER_TYPE`); such sections get a `review_flag` and the lowest tier.
 */
export const UNKNOWN_TYPE = "unknown_type";

const STALENESS_MIN_SCORE = 0.03;

/** A suspected outdated section (§8); a suggestion, never applied. */
export interface StalenessProposal {
  candidate_section_id: string;
  reason: string;
  similar_to: string;
}

/**
 * §8: proposes that the most similar existing section may now be superseded by
 * the new one. A suggestion to a human; the conflict engine (M9) will replace
 * it.
 */
export async function proposeStaleness(
  index: IndexPort | undefined,
  file: string,
  newId: string,
  text: string,
  /**
   * What the writer may read. The proposal names a section id and title, so
   * it must not come from a bundle the writer cannot read.
   */
  bundles: ReadableBundles,
  /**
   * Whether the edge «supersedes» from the new section to this candidate
   * could be set (relation-guards.ts, D1 and D2;
   * docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-4062a47, D3): naming
   * the most similar section in any readable bundle would invite an edge
   * the next call refuses.
   */
  admits: (file: string, sectionId: string) => Promise<boolean> = async () => true,
): Promise<StalenessProposal | undefined> {
  if (!index) return undefined;
  let result: QueryResult;
  try {
    result = await index.query(text, { bundles, mode: "permissive", limit: 5 });
  } catch {
    return undefined;
  }
  let candidate: (typeof result.hits)[number] | undefined;
  for (const h of result.hits) {
    if (h.section_id === newId) continue;
    // The most similar admitted one; a refused one is skipped, not reported.
    if (await admits(h.file, h.section_id)) {
      candidate = h;
      break;
    }
  }
  if (!candidate) return undefined;
  if (candidate.score < STALENESS_MIN_SCORE) return undefined;
  return {
    candidate_section_id: candidate.section_id,
    reason:
      `the new section "${newId}" is thematically close to "${candidate.section_id}" ` +
      `(${candidate.title}); a human may wish to mark that one superseded_by ${newId}`,
    similar_to: `${file}#${newId}`,
  };
}

/**
 * A section in an area (ADR 0078) proposes only sections of the same area
 * as outdated: «superseded by» a draft nobody else can read would point
 * into nothing for every other reader. Shared, it is an ordinary section
 * and proposes like any other. Outside an area: no limit.
 */
function withinOwnArea(
  bundles: Awaited<ReturnType<typeof loadBundleMap>>,
  newFile: string,
  candidateFile: string,
): boolean {
  const own = bundles.bundleOf(newFile);
  // biome-ignore lint/style/noNonNullAssertion: the length is checked to be 1 just before.
  if (own?.readers.length !== 1 || !isPersonEntry(own.readers[0]!)) {
    return true;
  }
  return bundles.bundleOf(candidateFile)?.bundle_id === own.bundle_id;
}

export interface CreateSectionArgs {
  file: string;
  title: string;
  body: string;
  after_section_id?: string;
  /**
   * Where the new section goes relative to `after_section_id`: `sibling`
   * (default) takes the anchor's heading level, `child` one level deeper. Both
   * land behind the anchor's subtree. Only meaningful with an anchor.
   */
  placement?: Placement;
  /**
   * The title of the note, decided when the call creates the file:
   * required then, `""` for none; without effect on an
   * existing file. Not stored when equal to the new section's heading.
   */
  note_title?: string;
  /** Optional: falls back to UNKNOWN_TYPE with a review flag when omitted. */
  type?: string;
  /**
   * Optional (ADR 0068, point 11): without it the level is taken over from the anchor
   * section, else the file's highest level, else `internal`. An agent may
   * only go higher than that; a lower value is raised to it.
   */
  classification?: Classification;
  validity?: Validity;
  tier?: Tier;
  /**
   * The human's answer in the vocabulary protocol: a first call with an
   * unknown `type` writes nothing and returns similar terms; the second call
   * carries the decision.
   */
  type_decision?: TypeDecision;
  /**
   * The bundle (or a folder in one) the note is meant for. A new file waits
   * in that bundle's inbox (`<bundle>/inbox/`) with this as
   * `proposed_location`, for a human to file. Required for a new file,
   * except for a quarantined one, which without it goes to the general
   * inbox.
   */
  target_bundle?: string;
  /** New `sources` entries the text cites (ADR 0100, point 5). */
  sources?: SourceInput[];
}

/** Where a new section goes relative to its anchor. */
export type Placement = "sibling" | "child";

/**
 * The heading level of a new section. The server derives it from the anchor;
 * a caller states an intent (`sibling`/`child`) and never a number, because a
 * number is a value a client can get wrong.
 *
 * Before this, every insert used level 2 whatever the anchor was: behind an h1
 * that made the "next" section a child of the h1, behind an h3 it jumped a
 * level up. Without an anchor the section is appended at level 2, as before.
 */
export function depthForPlacement(
  sections: readonly { id?: string; depth: number }[],
  file: string,
  afterId: string | undefined,
  placement: Placement | undefined,
): number {
  if (afterId === undefined) {
    if (placement === "child") {
      throw new WriteRuleError(
        'create_section: placement "child" needs after_section_id ' + "(the section the new one goes under).",
        { reason: "placement_child_needs_after" },
      );
    }
    return 2;
  }
  const anchor = sections.find((s) => s.id === afterId);
  // Fail loudly: appending at the end instead would put the section somewhere
  // the caller did not ask for, and nobody would notice.
  if (!anchor) {
    throw new SectionNotFoundError(
      file,
      afterId,
      sections.flatMap((s) => (s.id ? [s.id] : [])),
    );
  }
  const depth = placement === "child" ? anchor.depth + 1 : anchor.depth;
  if (depth > 6) {
    throw new WriteRuleError(
      `create_section: a subsection of an h6 would be level ${depth}; there are only levels 1 to 6.`,
      { reason: "heading_level_range", params: { level: String(depth) } },
    );
  }
  return depth;
}

/**
 * A human's answer about an unknown term. `create_new` and `synonym_of` change
 * the vocabulary and are human-only; `use_existing` is open to both actors.
 */
export type TypeDecision =
  | { kind: "use_existing"; term: string }
  | { kind: "synonym_of"; term: string; description?: string }
  | {
      kind: "create_new";
      description?: string;
      default_tier?: Tier;
      default_review_interval?: string;
      curation_cap?: Curation;
    };

/** Reported when a section was created with the placeholder type. */
export interface ReviewFlag {
  reason: string;
  /** What a human should do to resolve it. */
  action: string;
  /** Curated types the caller could pick from, to make resolution concrete. */
  known_types: string[];
}

export interface CreateSectionResult {
  file: string;
  section_id: string;
  commit: string;
  state: SectionState;
  /** Trust and the other §3.2 values, derived after the write. */
  derived: SectionDerived;
  body: string;
  /** For the next change to it (ADR 0132); not for a blind write, which cannot make one. */
  checksum?: string;
  /** Links taflux wrote in the unambiguous form (`normalizeLinks`). */
  rewritten_links: RewrittenLink[];
  /** Footnote definitions taflux wrote, replaced or took out (ADR 0100). */
  footnotes?: { inserted: string[]; replaced: string[]; removed: string[] };
  /** Ids of `sources` entries this write added. */
  added_sources?: string[];
  /** §8 suspected staleness: a proposal to a human, never applied. */
  staleness_proposal?: StalenessProposal;
  /** Set when the section was created with a fallback/placeholder type. */
  review_flag?: ReviewFlag;
  /**
   * A new file: the title it got, or why it got none («same_as_heading»:
   * the title equalled the heading and was not stored).
   */
  note_title?: { stored?: string; dropped?: "same_as_heading" };
  /** Set when the note did not land at the requested path. */
  placement?: {
    requested: string;
    landed_in: string;
    proposed_location?: string;
    /**
     * A `target_bundle` that differs from the existing note's bundle. The
     * section stays with its note; moving a note is a separate human act.
     */
    ignored_target?: string;
  };
  /**
   * The blind-write receipt (§3.3), only for quarantined writes: a token
   * bound to the section and an editor URL. Nothing else reaches the
   * write-only client.
   */
  quarantine?: {
    token: string;
    editor_url: string;
    client_id: string;
  };
}

/**
 * Every quarantined section, read from the working tree (quarantined sections
 * are in no index). Shared by the quota check and the expiry run (§3.5).
 */
export async function enumerateQuarantined(
  fs: FileSystemPort,
  /**
   * Since Schritt 7: the directory narrows the files to read
   * to those with a section in quarantine (from `by` only, when given),
   * plus every file changed since its marker. Without it, every file.
   */
  opts: { directory?: Directory; by?: string } = {},
): Promise<{ file: string; section_id: string; state: SectionState }[]> {
  const out: { file: string; section_id: string; state: SectionState }[] = [];
  const files = (await opts.directory?.narrow((store) => store.quarantinePaths(opts.by))) ?? (await fs.listFiles("."));
  for (const rel of files) {
    if (!isKnowledgeFile(rel)) continue;
    const md = await fs.readFile(rel);
    if (md === null) continue;
    const doc = readView(md);
    const note = noteStateOf(doc);
    for (const section of listSections(doc)) {
      const state = getSectionState(note, section.id);
      if (state?.quarantine !== undefined) {
        out.push({ file: rel, section_id: section.id, state });
      }
    }
  }
  return out;
}

/** A new quarantined section's state field and its receipt. */
interface QuarantineStamp {
  field: NonNullable<SectionState["quarantine"]>;
  receipt: NonNullable<CreateSectionResult["quarantine"]>;
}

/**
 * Stamps a blind write (§3.2) as quarantined. Refused when the client already
 * has as many open quarantined sections as its quota allows (§3.5), so a
 * write-only client cannot flood the review backlog.
 */
export async function quarantineStamp(
  fs: FileSystemPort,
  quarantine: { clientId: string; editorBaseUrl?: string },
): Promise<QuarantineStamp> {
  const repo = parseRepoConfig(await fs.readFile(REPO_CONFIG_PATH));
  const limit = repo.quarantine_quota_per_client ?? QUARANTINE_QUOTA_PER_CLIENT_DEFAULT;
  const openForClient = (await enumerateQuarantined(fs)).filter(
    (q) => q.state.quarantine?.by === quarantine.clientId,
  ).length;
  if (openForClient >= limit) {
    throw new WriteRuleError(
      `quarantine quota reached for client ${quarantine.clientId}: ` +
        `${openForClient} of ${limit} open quarantined sections. A human ` +
        `must free, confirm, or discard some in the editor before this ` +
        `client can write again (or raise quarantine_quota_per_client in ` +
        `${REPO_CONFIG_PATH}).`,
      {
        reason: "quarantine_quota",
        params: { client: quarantine.clientId, open: openForClient, limit },
      },
    );
  }
  // Bound to this one section (§3.3, §4.2).
  const token = `qtok-${randomSalt(9).toString("hex")}`;
  // A relative URL by default; TAFLUX_EDITOR_BASE_URL can prefix a host.
  const base = quarantine.editorBaseUrl?.replace(/\/+$/, "") ?? "";
  return {
    field: { by: quarantine.clientId, at: nowIso(), token },
    receipt: {
      token,
      editor_url: `${base}/editor/quarantine/${token}`,
      client_id: quarantine.clientId,
    },
  };
}

function fallbackTypeFlag(knownTypes: string[]): ReviewFlag {
  return {
    reason: `type was omitted; section created with placeholder "${UNKNOWN_TYPE}"`,
    action: knownTypes.length
      ? `Re-type this section to one of the curated types (${knownTypes.join(", ")}) via set_section_state or by re-creating it.`
      : `Define curated types in schema/vocabulary.md, then re-type this section.`,
    known_types: knownTypes,
  };
}

export async function createSectionOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  args: CreateSectionArgs,
  actor: Actor = "agent",
  embedder?: EmbedderPort,
  /**
   * Set by the handler for write-only endpoints (blind writes): the section is
   * quarantined with the endpoint's client id. Derived from the endpoint
   * profile, never from tool arguments (docs/arbeitsweise.md#tfx-4f13e81).
   */
  quarantine?: {
    clientId: string;
    editorBaseUrl?: string;
    /**
     * The inbox repository of a filtering trust space: every
     * note there is written once, a section is never added to one that
     * waits. The editor backend takes the file over as it is.
     */
    newFileOnly?: boolean;
  },
  /**
   * The signed-in person, for the reader groups of the staleness proposal.
   * Absent without sign-in: then the actor asks.
   */
  person?: Person,
): Promise<CreateSectionResult> {
  // Also enforced by the schema; this gives a precise message for
  // whitespace-only input.
  if (!args.title || args.title.trim() === "") {
    throw new WriteRuleError("create_section requires a non-empty `title` (the section heading text).", {
      reason: "title_required",
    });
  }
  if (!args.body || args.body.trim() === "") {
    throw new WriteRuleError(
      "create_section requires a non-empty `body`: the full markdown content " + "of the section, not just a title.",
      { reason: "body_required" },
    );
  }

  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  mark("load");

  // The folder decides the reader groups, so a new note waits in the inbox
  // of its target bundle. A section added to an existing note stays there.
  // Without a target only a quarantined (blind) note may land, in the
  // general inbox (ADR 0013, point 3).
  const placement = await resolvePlacement(fs, args.file, args.target_bundle, bundles, {
    allowGeneral: quarantine !== undefined,
    // Only the person writing herself, never an agent or a blind write:
    // their new notes wait in the inbox for her (ADR 0078).
    ...(actor === "human" && person && !quarantine ? { person } : {}),
  });
  const targetFile = placement.file;
  mark("placement");

  // The type: omitted → placeholder (flagged); curated or synonym → canonical
  // term; unknown → vocabulary protocol (see applyTypeDecision).
  const knownTypes = termsOf(vocab, "type");
  let effectiveVocab = vocab;
  let effectiveType: string;
  let usedFallbackType = false;
  const extras: ExtraWrite[] = [];
  if (args.type === undefined || args.type.trim() === "") {
    effectiveType = UNKNOWN_TYPE;
    usedFallbackType = true;
  } else {
    const canonical = canonicalizeTerm(vocab, "type", args.type);
    if (canonical) {
      effectiveType = canonical;
    } else {
      const decided = await applyTypeDecision(fs, vocab, args.type, args.type_decision, actor, embedder);
      effectiveType = decided.type;
      if (decided.extra) extras.push(decided.extra);
      if (decided.vocab) effectiveVocab = decided.vocab;
    }
  }

  mark("type");
  // A missing file is created as a complete, empty OKF concept (§7.5).
  let md = await fs.readFile(targetFile);
  const isNew = md === null;
  if (!isNew && quarantine?.newFileOnly) {
    throw new WriteRuleError(
      `${targetFile} is already waiting for a person to review it; put the section in a new note.`,
      { reason: "inbox_note_exists", params: { file: targetFile } },
    );
  }
  // A new note whose name is taken in the inbox: the section must not go
  // into the waiting note, someone else's text, without a word (ADR 0063).
  // Refused, with a free name; the editor takes it.
  if (!isNew && placement.routed) {
    const suggestion = (await freeNameBeside(fs, targetFile)).replace(/^.*\//, "");
    throw new WriteRuleError(
      `a note ${targetFile} is already waiting in the inbox, and this call ` +
        `creates a new note. For a new note give another name, for example ` +
        `"${suggestion}". To add a section to the waiting note, give its ` +
        `path as file: "${targetFile}".`,
      { reason: "inbox_name_taken", params: { file: targetFile, suggestion } },
    );
  }
  let newTitle: { title?: string; dropped?: "same_as_heading" } | undefined;
  if (md === null) {
    // The title of a new file is decided by the caller, never copied from
    // the heading: asked for here, so an agent cannot leave it
    // out by accident; an empty text is the decision «none».
    if (args.note_title === undefined) {
      throw new WriteRuleError(
        `create_section creates the new note ${targetFile}: give \`note_title\`, ` +
          "the title of the whole document (not its first heading), or an " +
          'empty text "" for none.',
        { reason: "note_title_required", params: { file: targetFile } },
      );
    }
    newTitle = noteTitleFor(args.note_title, args.title);
    md = createFile({
      type: effectiveType,
      ...(newTitle.title ? { title: newTitle.title } : {}),
      generated: {
        by: await generatedActorFor(fs, {
          actor,
          ...(quarantine ? { generatedBy: `taflux-agent/${quarantine.clientId}` } : {}),
        }),
        at: nowIso(),
      },
    }).markdown;
  }

  const parsedForWrite = parseForWrite(md, targetFile);
  const previous: NoteState | null = isNew ? null : noteStateOf(parsedForWrite);
  const { doc: normalized } = await withUniqueIds(fs, (ids) => normalizeIds(parsedForWrite, targetFile, ids));
  const depth = depthForPlacement(normalized.sections, targetFile, args.after_section_id, args.placement);
  // The footnotes before the text goes into the tree (ADR 0100). A blind
  // write cites only what it brings along and learns nothing about the
  // file's sources (docs/graveyard/entwurf/fussnoten-je-abschnitt.md#tfx-86b6f58, point 11).
  const withSources = addNewSources(targetFile, noteStateOf(normalized), args.sources, quarantine !== undefined);
  const cited = citeInBody(
    "(new)",
    args.body,
    withSources.note.sources ?? [],
    withSources.added,
    withSources.renames,
    quarantine ? new Set(withSources.added) : undefined,
  );
  const inserted = await withUniqueIds(fs, (ids) =>
    insertSection(normalized, { title: args.title, body: cited.body, afterId: args.after_section_id, depth }, ids),
  );
  const newId = inserted.id;

  // ADR 0068, point 11: the axes are written out on the new line, taken over from what is
  // there — never inherited at read time.
  const note = withSources.note;
  const anchor = args.after_section_id ? getSectionState(note, args.after_section_id) : undefined;
  const fileLevel = note.sections.length > 0 ? headerOf(normalized).taflux?.classification : undefined;
  const takenOver: Classification = anchor?.classification ?? fileLevel ?? "internal";
  const asked = args.classification;
  const classification: Classification =
    asked === undefined
      ? takenOver
      : actor === "human" || (classificationRank(asked) ?? -1) >= (classificationRank(takenOver) ?? 99)
        ? asked
        : // An agent may raise the level of a new section, never lower it
          // below what it would take over; fail-closed toward the higher one.
          takenOver;

  // New sections are always unconfirmed and human_only. A placeholder type
  // gets the lowest tier, whatever the caller passed.
  const validity: Validity = args.validity ?? "current";
  const tier: Tier = usedFallbackType
    ? "informational"
    : (args.tier ?? defaultTierForType(effectiveVocab, effectiveType) ?? anchor?.tier ?? "informational");
  const newState: SectionState = {
    id: newId,
    type: effectiveType,
    validity,
    tier,
    classification,
    curation: "human_only",
    ...(cited.references.length > 0 ? { sources: cited.references } : {}),
  };

  // Blind writes are born quarantined (no index entry anywhere until a human
  // decides); the caller cannot influence this.
  let quarantineReceipt: CreateSectionResult["quarantine"] | undefined;
  if (quarantine) {
    const stamp = await quarantineStamp(fs, quarantine);
    newState.quarantine = stamp.field;
    quarantineReceipt = stamp.receipt;
  }

  assertCreateInvariants(newState);

  const withProposal: NoteState = placement.proposed_location
    ? { ...note, proposed_location: placement.proposed_location }
    : note;
  const withNew = upsertSectionState(withProposal, newState);

  // The links of the new text, unambiguous (docs/graveyard/entwurf/okf-links.md#tfx-3503b19).
  // Not for a blind write: its client may learn nothing but its receipt,
  // and where a linked section lives is more than that.
  const linked = quarantine
    ? { doc: inserted.doc, rewritten: [] }
    : await normalizeLinks(
        fs,
        index,
        bundles,
        targetFile,
        inserted.doc,
        [newId],
        (await actingRights(fs, actor)).mayRead,
      );

  const { commit, markdown } = await finalizeWrite(
    fs,
    git,
    author,
    // Includes a term added by this call.
    effectiveVocab,
    targetFile,
    linked.doc,
    withNew,
    `taflux: create_section ${targetFile}#${newId}`,
    extras,
    bundles,
    {
      actor,
      previous,
      ...(quarantine ? { generatedBy: `taflux-agent/${quarantine.clientId}` } : {}),
    },
  );

  const body = getSection(linked.doc, newId)?.body ?? args.body;
  const writtenDoc = parseDocument(markdown);
  const writtenNote = noteStateOf(writtenDoc);
  const result: CreateSectionResult = {
    file: targetFile,
    section_id: newId,
    commit,
    state: newState,
    derived: derivedOf(newState, body, writtenNote, writtenDoc.frontmatter.type as string | undefined, effectiveVocab),
    body,
    rewritten_links: linked.rewritten,
  };
  // Not for a blind write: its receipt is all it learns (§3.3).
  if (!quarantine) {
    result.checksum = sectionChecksum(getSection(writtenDoc, newId)?.title ?? args.title, body);
    if (footnotesReport(cited.changes)) result.footnotes = cited.changes;
    if (withSources.added.length > 0) result.added_sources = withSources.added;
  }
  // A blind writer sees its section with the ids it gave: a renamed id
  // (`vkf` → `vkf-2`) would tell it that the note has a source `vkf`.
  if (quarantine && withSources.renames.size > 0) {
    const back = new Map([...withSources.renames].map(([from, to]) => [to, from] as const));
    const asGiven = (args.sources ?? []).map((g) => ({
      id: g.id,
      resource: g.resource.replace(/\s+/g, " ").trim(),
      ...(g.title?.trim() ? { title: g.title.replace(/\s+/g, " ").trim() } : {}),
    }));
    result.body = withCanonicalDefinitions(withRenamedReferences(result.body, back), asGiven).body;
    if (result.state.sources) {
      result.state = { ...result.state, sources: result.state.sources.map((id) => back.get(id) ?? id) };
    }
  }
  if (quarantineReceipt) result.quarantine = quarantineReceipt;
  if (placement.routed && !placement.in_place && targetFile !== args.file) {
    result.placement = {
      requested: args.file,
      landed_in: targetFile,
      ...(placement.proposed_location ? { proposed_location: placement.proposed_location } : {}),
    };
  }
  if (placement.ignored_target) {
    result.placement = {
      requested: args.file,
      landed_in: targetFile,
      ignored_target: placement.ignored_target,
    };
  }

  if (usedFallbackType) result.review_flag = fallbackTypeFlag(knownTypes);
  if (newTitle) {
    result.note_title = {
      ...(newTitle.title ? { stored: newTitle.title } : {}),
      ...(newTitle.dropped ? { dropped: newTitle.dropped } : {}),
    };
  }

  // §8: similar existing sections may be outdated now; only proposed.
  // The map is read again: the write may have created a bundle (the inbox).
  //
  // Never for a blind write (fail-closed): the proposal
  // names an existing section's id and title, and a write-only endpoint
  // reads nothing. Before, a portal that could only deliver learned what
  // was in the knowledge base, by sending text and reading the hint.
  const search = async (): Promise<StalenessProposal | undefined> => {
    const mapNow = await loadBundleMap(fs);
    const proposerMay = await proposerMayConfirm(fs, actor, targetFile);
    if (!proposerMay) return undefined;
    return proposeStaleness(
      index,
      // Where the section landed, not the name asked for: a new note may
      // land in an inbox or, in the own area, in a folder named elsewhere.
      targetFile,
      newId,
      `${args.title}\n\n${args.body}`,
      readableBundlesFor(mapNow, person ?? actor),
      async (file) =>
        scopeAdmits(mapNow, "supersedes", { file: targetFile }, { file }) && withinOwnArea(mapNow, targetFile, file),
    );
  };
  // The hint «POSSIBLE DUPLICATE» is for an agent, in the answer: it can
  // correct its section in the same conversation. For a person there is
  // no search any more (ADR 0085): the suggestion process proposes edges
  // after the text changed, with their type. A blind write gets none
  // (fail-closed: it would name an existing section).
  if (!quarantine && actor !== "human") {
    const proposal = await search();
    if (proposal) result.staleness_proposal = proposal;
  }
  mark("staleness");

  return result;
}
