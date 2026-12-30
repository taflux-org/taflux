import type { EmbedderPort, IndexPort } from "@taflux/knowledge-store";
import {
  type Actor,
  AUDIT_PERSON_DEFAULT,
  AUDIT_PERSON_MODES,
  AUDIT_PERSON_RETENTION_MONTHS_DEFAULT,
  type AuditPersonMode,
  applyStateChange,
  assertFileInBundle,
  assertStateTransition,
  bundleAddress,
  canonicalizeTerm,
  confirmSection,
  curationCapForType,
  edgeClass,
  type FileSystemPort,
  formatTo,
  GIT_AUTHOR_DEFAULT,
  GIT_AUTHOR_MODES,
  type GitAuthor,
  type GitAuthorMode,
  type GitPort,
  getSection,
  getSectionState,
  leaveQuarantine,
  listSections,
  type NoteState,
  normalizeIds,
  noteStateOf,
  nowIso,
  type ParsedDocument,
  parseDocument,
  parseRepoConfig,
  proposeTerm,
  REPO_CONFIG_PATH,
  randomSalt,
  refOfEdge,
  reopenSection,
  SectionChangedError,
  SectionNotFoundError,
  type SectionState,
  seenHash,
  serializeRepoConfig,
  TafluxError,
  unaddressedSections,
  upsertSectionState,
  WriteRuleError,
} from "@taflux/knowledge-store";
import { verifierActor } from "../attribution.js";
import { loadBundleMap } from "../bundle-registry.js";
import { filesToRead } from "../directory.js";
import { resolveRef } from "../ref-resolver.js";
import { isConfirmedIn, NoteStore } from "../relations-sync.js";
import { actingRights } from "./acting-rights.js";
import { assertNoOpenContradiction, mayReadForRefusal, openContradictions } from "./contradictions.js";
import { assertFourEyes } from "./four-eyes.js";
import { derivedOf, isKnowledgeFile, parseForWrite, type SectionDerived } from "./notes.js";
import { assertSuccessorHolds } from "./successor-guard.js";
import { VocabularyDecisionRequired } from "./type-decision.js";
import { withUniqueIds } from "./unique-ids.js";
import { finalizeWrite, loadVocabulary, normalizeLinks, type RewrittenLink } from "./write-path.js";

/**
 * State changes of a section: `set_section_state`, `confirm_section`, the
 * quarantine exits (`free_section`, `adopt_unaddressed_sections`), and the
 * accountability settings.
 */

export interface SetStateArgs {
  file: string;
  section_id: string;
  patch: Partial<SectionState>;
  /** Why an agent asks; stored on the proposal its raise becomes. */
  reason?: string;
  /**
   * The values of the patched keys as the caller read them, null for
   * unset (ADR 0019). If one of them changed since, nothing is written.
   */
  base?: Record<string, string | null>;
}

export interface SetStateResult {
  file: string;
  section_id: string;
  commit: string;
  state: SectionState;
  /** Trust and the other §3.2 values, derived after the write. */
  derived: SectionDerived;
  /** free_section: links taflux wrote in the unambiguous form (`normalizeLinks`). */
  rewritten_links?: RewrittenLink[];
}

/**
 * The person a confirmation is recorded under (`verified[].by`), or a
 * refusal. Only a signed-in person confirms (ADR 0014): a name from a
 * setting, which anyone at the editor could set, would vouch for nobody.
 * Whether the person is a confirmer of the bundle is checked before the
 * tool runs (roles.ts).
 */
export async function confirmingPerson(): Promise<string> {
  const signedIn = verifierActor();
  if (signedIn) return signedIn;
  throw new WriteRuleError(
    `confirming records that a person takes responsibility for this ` +
      `section, so it needs a signed-in person. This taflux runs without ` +
      `sign-in (on a person's own machine, or an editor backend without ` +
      `TAFLUX_AUTH); here sections can be written, not confirmed.`,
    { reason: "confirm_needs_sign_in" },
  );
}

/** The accountability settings with defaults filled in (attribution.ts). */
export interface Accountability {
  git_author: GitAuthorMode;
  audit_person: AuditPersonMode;
  audit_person_retention_months: number;
}

export async function getAccountabilityOp(fs: FileSystemPort): Promise<Accountability> {
  const c = parseRepoConfig(await fs.readFile(REPO_CONFIG_PATH));
  return {
    git_author: c.git_author ?? GIT_AUTHOR_DEFAULT,
    audit_person: c.audit_person ?? AUDIT_PERSON_DEFAULT,
    audit_person_retention_months: c.audit_person_retention_months ?? AUDIT_PERSON_RETENTION_MONTHS_DEFAULT,
  };
}

/**
 * Writes the accountability settings into `schema/repo.md`. Human-only: they
 * decide what is recorded about persons.
 * The change is a commit, so git says who changed them and when. It applies
 * to what is written from now on; old commits keep what they say.
 */
export async function setAccountabilityOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  actor: Actor,
  args: Partial<Accountability>,
): Promise<Accountability & { commit: string | null }> {
  if (actor !== "human") {
    throw new WriteRuleError(
      "the accountability settings decide what is recorded about persons; " + "only a person may change them",
      { reason: "accountability_human_only" },
    );
  }
  const bad: string[] = [];
  if (args.git_author !== undefined && !GIT_AUTHOR_MODES.includes(args.git_author)) {
    bad.push(`git_author must be one of ${GIT_AUTHOR_MODES.join(", ")}`);
  }
  if (args.audit_person !== undefined && !AUDIT_PERSON_MODES.includes(args.audit_person)) {
    bad.push(`audit_person must be one of ${AUDIT_PERSON_MODES.join(", ")}`);
  }
  const months = args.audit_person_retention_months;
  if (months !== undefined && !(Number.isInteger(months) && months >= 1 && months <= 120)) {
    bad.push("audit_person_retention_months must be a whole number 1–120");
  }
  if (bad.length) {
    throw new WriteRuleError(bad.join("; "), {
      reason: "accountability_invalid",
    });
  }
  const previous = await fs.readFile(REPO_CONFIG_PATH);
  const config = parseRepoConfig(previous);
  const next = {
    ...config,
    ...(args.git_author !== undefined ? { git_author: args.git_author } : {}),
    ...(args.audit_person !== undefined ? { audit_person: args.audit_person } : {}),
    ...(months !== undefined ? { audit_person_retention_months: months } : {}),
  };
  const text = serializeRepoConfig(next, previous);
  let commit: string | null = null;
  if (text !== previous) {
    await fs.writeFile(REPO_CONFIG_PATH, text);
    commit = await git.commit([REPO_CONFIG_PATH], "taflux: set_accountability", author);
  }
  return { ...(await getAccountabilityOp(fs)), commit };
}

/** Loads a note for a state write: the document, its state, the bundles. */
async function loadForStateWrite(fs: FileSystemPort, file: string, sectionId: string) {
  const md = await fs.readFile(file);
  if (md === null) throw new SectionNotFoundError(file, sectionId, []);
  const { doc } = await withUniqueIds(fs, (ids) => normalizeIds(parseForWrite(md, file), file, ids));
  if (!getSection(doc, sectionId)) {
    throw new SectionNotFoundError(
      file,
      sectionId,
      listSections(doc).map((s) => s.id),
    );
  }
  return { doc, note: noteStateOf(doc) };
}

/**
 * Refuses to confirm a title or text other than the one the person had on the
 * screen: someone changed it after she opened the note, and she would vouch
 * for something she has not read. Its own step before the confirmation, so
 * that a test reaches it alone (docs/arbeitsweise.md#tfx-277dd97). Fail
 * closed: a checksum that matches nothing is refused, whatever the reason.
 */
export function assertConfirmedAsSeen(doc: ParsedDocument, sectionId: string, seen: string): void {
  const section = getSection(doc, sectionId);
  if (section && seenHash(section.title, section.body) === seen) return;
  throw new WriteRuleError(
    `section "${sectionId}" is not as it was when it was read; nothing was confirmed. Read it again and confirm ` +
      `what it says now.`,
    { reason: "confirm_not_as_seen" },
  );
}

/**
 * `confirm_section` (app-only): a person confirms the section as they saw it
 * (entwurf §4).
 *
 *  - appends `{ by: human:<operator>, at, hash: B }` to `verified`;
 *  - only the title and text she saw (`seen_hash`, `assertConfirmedAsSeen`);
 *  - stamps `classification_confirmed_at` only if `seen_classification`
 *    equals the stored level — the stamp attests to a level, and a person who
 *    saw another one did not attest to this one;
 *  - drops answered proposals, settles the section's edges, releases a
 *    quarantined section (the "commit" exit);
 *  - leaves `reopened` as it is (history; the new entry is newer).
 *
 * One act for level and content, because `verified` is outside every patch.
 */
export async function confirmSectionOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  actor: Actor,
  args: { file: string; section_id: string; seen_hash: string; seen_classification?: string },
): Promise<
  SetStateResult & {
    classification_confirmed_at?: string;
    left_quarantine: boolean;
  }
> {
  if (actor !== "human") {
    throw new WriteRuleError(
      "confirm_section is human-only: it records that a PERSON reviewed " +
        "the section, and a machine writing it would make the record mean nothing",
      { reason: "confirm_human_only" },
    );
  }
  const operator = await confirmingPerson();
  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  const { doc, note } = await loadForStateWrite(fs, args.file, args.section_id);
  // Before the other rules, as when saving: whether she saw this text does
  // not depend on whether it could be confirmed.
  assertConfirmedAsSeen(doc, args.section_id, args.seen_hash);
  const at = nowIso();
  const before = getSectionState(note, args.section_id);
  const wasQuarantined = before?.quarantine !== undefined;
  // Four-eyes (ADR 0019): not the person who changed it last, and not when
  // that cannot be told for sure.
  await assertFourEyes(git, bundles, args.file, doc, before, args.section_id, operator);

  // Far ends of edges, to settle proposals only toward confirmed sections.
  const store = new NoteStore(fs);
  store.seed(args.file, doc, note);
  assertNoOpenContradiction(
    args.file,
    args.section_id,
    await openContradictions(
      fs,
      store,
      bundles,
      index,
      vocab,
      args.file,
      args.section_id,
      await mayReadForRefusal(fs, actor),
    ),
  );
  // Who confirms here vouches only for edges whose far end she may read
  // (docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-cb5d03b, C1 and C2). Until
  // then an edge became «confirmed» when both
  // ends were, though no one had seen both; and the far end's state was
  // read in bundles the person may not read. Fail-closed: an unreadable far
  // end counts as unconfirmed, and its state is not looked at.
  const rights = await actingRights(fs, actor);
  const farConfirmed = new Map<string, boolean>();
  for (const e of before?.edges ?? []) {
    const stored = refOfEdge(e, args.file);
    if (!stored) continue;
    const ref = stored.bundleId ? (await resolveRef({ fs, bundles, index }, stored)).ref : stored;
    farConfirmed.set(
      e.to,
      ref.file && rights.mayRead(ref.file) ? await isConfirmedIn(store, ref.file, ref.sectionId) : false,
    );
  }

  const confirmed = confirmSection(note, args.section_id, actor, {
    by: operator,
    at,
    // biome-ignore lint/style/noNonNullAssertion: loadForStateWrite throws when the section is not in doc.
    body: getSection(doc, args.section_id)!.body,
    ...(args.seen_classification !== undefined ? { seenClassification: args.seen_classification } : {}),
    selfFile: args.file,
    isConfirmed: (ref) => farConfirmed.get(formatTo(ref, args.file)) ?? false,
    // ADR 0048, point 3: only edges without a role are settled on the
    // way; one with a role is decided on purpose (settle_relation).
    settlesEdge: (e) => edgeClass(vocab, e.type) === 0,
  });

  // The other half: proposals OTHER sections own that point here settle
  // now, if their owner is confirmed — the far end of an edge stores
  // nothing, so the owners are found by scanning (ADR 0068, point 7). Without this, a
  // proposal whose far end was confirmed last would stay a permanent false
  // alarm nobody can clear.
  const bundleId = bundles.bundleOf(args.file)?.bundle_id;
  store.seed(args.file, doc, confirmed);
  const settledHere = await settleIncomingProposals(
    fs,
    store,
    args.file,
    args.section_id,
    bundleId,
    rights.mayConfirm,
    (type) => edgeClass(vocab, type) === 0,
  );
  const extras = await store.extras(args.file, vocab, bundles, actor);

  const { commit, markdown } = await finalizeWrite(
    fs,
    git,
    author,
    vocab,
    args.file,
    doc,
    store.current(args.file) ?? confirmed,
    `taflux: confirm_section ${args.file}#${args.section_id}` +
      (settledHere > 0 ? ` (settles ${settledHere} incoming edge(s))` : ""),
    extras,
    bundles,
    { actor, previous: note, confirming: true },
  );

  // biome-ignore lint/style/noNonNullAssertion: confirmSection keeps the state of the section it confirms.
  const state = getSectionState(confirmed, args.section_id)!;
  const stamped =
    state.classification_confirmed_at !== before?.classification_confirmed_at
      ? state.classification_confirmed_at
      : undefined;
  const written = parseDocument(markdown);
  return {
    file: args.file,
    section_id: args.section_id,
    commit,
    state,
    derived: derivedOf(
      state,
      // biome-ignore lint/style/noNonNullAssertion: the commit gate wrote this section, so the written file has it.
      getSection(written, args.section_id)!.body,
      noteStateOf(written),
      written.frontmatter.type as string | undefined,
      vocab,
    ),
    ...(stamped ? { classification_confirmed_at: stamped } : {}),
    left_quarantine: wasQuarantined,
  };
}

/**
 * Settles proposed edges owned by other sections that point at
 * `file#sectionId`, when their owner is confirmed. Returns how many settled.
 *
 * Only in files where the person may confirm (`mayConfirm`: reads the file
 * and holds `confirmer` in its bundle;
 * docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-cb5d03b, C2): otherwise
 * an edge would be «confirmed» though nobody had seen both ends.
 * An edge left proposed waits for someone who may confirm at its owner and
 * reads both ends (C4, C5).
 */
async function settleIncomingProposals(
  fs: FileSystemPort,
  store: NoteStore,
  file: string,
  sectionId: string,
  bundleId: string | undefined,
  mayConfirm: (file: string) => boolean,
  /** Which relations settle on the way (ADR 0048, point 3: no role). */
  settles: (type: string) => boolean,
): Promise<number> {
  let settled = 0;
  // Since Schritt 7: only the notes that point at this section.
  for (const rel of (await filesToRead(fs, (st) => st.pathsLinkingTo([sectionId]))).sort()) {
    if (!isKnowledgeFile(rel)) continue;
    if (!mayConfirm(rel)) continue;
    const entry = await store.get(rel);
    if (!entry.exists) continue;
    let note = entry.note;
    let changed = false;
    for (const s of note.sections) {
      const points = (to: string): boolean =>
        rel === file
          ? to === sectionId || (bundleId !== undefined && to === bundleAddress(bundleId, sectionId))
          : bundleId !== undefined && to === bundleAddress(bundleId, sectionId);
      const settling = (e: { state?: string; to: string; type: string }): boolean =>
        e.state === "proposed" && points(e.to) && settles(e.type);
      if (!(s.edges ?? []).some(settling)) {
        continue;
      }
      if (!(await isConfirmedIn(store, rel, s.id))) continue;
      note = upsertSectionState(note, {
        ...s,
        // biome-ignore lint/style/noNonNullAssertion: only a section with an edge to settle comes here.
        edges: s.edges!.map((e) => (settling(e) ? { ...e, state: "confirmed" as const } : e)),
      });
      changed = true;
      settled++;
    }
    if (changed) store.set(rel, note);
  }
  return settled;
}

/**
 * `free_section`: the "Befreien" exit from quarantine (§3.4). The section
 * enters the normal review cycle and stays unconfirmed; freeing is not
 * vouching («Befreien ≠ Bestätigen»). Human-only.
 */
export async function freeSectionOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  actor: Actor,
  args: { file: string; section_id: string },
): Promise<SetStateResult> {
  if (actor !== "human") {
    throw new WriteRuleError(
      "free_section is human-only: taking blind-written text out of " +
        "quarantine is a human judgement made after reading it in the editor, " +
        "never an agent action.",
      { reason: "free_human_only" },
    );
  }
  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  const { doc, note } = await loadForStateWrite(fs, args.file, args.section_id);
  // Name the caller error instead of silently doing nothing.
  if (getSectionState(note, args.section_id)?.quarantine === undefined) {
    throw new WriteRuleError(
      `free_section: ${args.file}#${args.section_id} is not in quarantine, so there is nothing to free.`,
      {
        reason: "not_quarantined",
        params: { file: String(args.file), section: String(args.section_id) },
      },
    );
  }
  const freed = leaveQuarantine(note, args.section_id, actor);
  // Taken over from quarantine, the text's links are made unambiguous now,
  // by the person who read it (docs/graveyard/entwurf/okf-links.md#tfx-3503b19); the
  // blind client that wrote it could not be told where a section lives.
  const linked = await normalizeLinks(
    fs,
    index,
    bundles,
    args.file,
    doc,
    [args.section_id],
    (await actingRights(fs, actor)).mayRead,
  );
  const { commit, markdown } = await finalizeWrite(
    fs,
    git,
    author,
    vocab,
    args.file,
    linked.doc,
    freed,
    `taflux: free_section ${args.file}#${args.section_id}`,
    [],
    bundles,
    { actor, previous: note },
  );
  return {
    ...stateResult(args.file, args.section_id, commit, markdown, vocab),
    ...(linked.rewritten.length > 0 ? { rewritten_links: linked.rewritten } : {}),
  };
}

/**
 * `request_review`: a person asks for a fresh review of a section — to have
 * someone else confirm it, or because they doubt it themselves. It writes
 * `reopened: { at, reason: request, by: human:<operator> }`, so the section
 * counts as unconfirmed until somebody confirms it again, and leaves the
 * cloud index until then. The earlier confirmations stay as history.
 *
 * Human-only and named: the request is attributed like a confirmation. It is
 * the one human path to `reopened`; every other reason comes from an internal
 * run (entwurf §4). Asking to review what nobody confirmed is a caller error.
 */
export async function requestReviewOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  _index: IndexPort | undefined,
  actor: Actor,
  args: { file: string; section_id: string },
): Promise<SetStateResult> {
  if (actor !== "human") {
    throw new WriteRuleError(
      "request_review is human-only: a person asks for a fresh review. " +
        "Agents report doubts as a proposal or a staleness hint instead.",
      { reason: "request_review_human_only" },
    );
  }
  const operator = await confirmingPerson();
  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  const { doc, note } = await loadForStateWrite(fs, args.file, args.section_id);
  const { note: next, reopened } = reopenSection(note, args.section_id, {
    at: nowIso(),
    reason: "request",
    by: operator,
    body: getSection(doc, args.section_id)?.body ?? "",
  });
  if (!reopened) {
    throw new WriteRuleError(
      `request_review: ${args.file}#${args.section_id} is not confirmed, so it is already waiting for a review.`,
      {
        reason: "not_confirmed",
        params: { file: String(args.file), section: String(args.section_id) },
      },
    );
  }
  const { commit, markdown } = await finalizeWrite(
    fs,
    git,
    author,
    vocab,
    args.file,
    doc,
    next,
    `taflux: request_review ${args.file}#${args.section_id}`,
    [],
    bundles,
    { actor, previous: note },
  );
  return stateResult(args.file, args.section_id, commit, markdown, vocab);
}

/** The result shape of a state write, read back from what was committed. */
function stateResult(
  file: string,
  sectionId: string,
  commit: string,
  markdown: string,
  vocab?: Parameters<typeof derivedOf>[4],
): SetStateResult {
  const written = parseDocument(markdown);
  const note = noteStateOf(written);
  // biome-ignore lint/style/noNonNullAssertion: the commit gate refuses a section without a state line, so the written file has one for it.
  const state = getSectionState(note, sectionId)!;
  return {
    file,
    section_id: sectionId,
    commit,
    state,
    derived: derivedOf(
      state,
      // biome-ignore lint/style/noNonNullAssertion: the state above was found for this section, and the commit gate keeps state lines and sections together.
      getSection(written, sectionId)!.body,
      note,
      written.frontmatter.type as string | undefined,
      vocab,
    ),
  };
}

/** The `quarantine.by` of sections taken in by `adopt_unaddressed_sections`. */
export const OUTSIDE_WRITE_PATH = "outside-write-path";

export interface AdoptResult {
  file: string;
  /** The newly assigned ids of the now quarantined sections. */
  section_ids: string[];
  commit: string;
}

/**
 * `adopt_unaddressed_sections`: the only way in for text written outside taflux
 * (sections without a stored id). In one commit, their ids are assigned and
 * they are quarantined like a blind write; the usual exits apply from there.
 *
 * The adopted lines are the most closed reading (secret, informational,
 * human_only): nobody has said anything about this text yet.
 *
 * Human-only. Refused for files outside every bundle, which must first be
 * moved into one by hand.
 */
export async function adoptUnaddressedSectionsOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  _index: IndexPort | undefined,
  actor: Actor,
  args: { file: string },
): Promise<AdoptResult> {
  if (actor !== "human") {
    throw new WriteRuleError(
      "adopt_unaddressed_sections is human-only: letting text that bypassed " +
        "every write rule into the system is a human decision, made after " +
        "reading it in the editor.",
      { reason: "adopt_human_only" },
    );
  }
  const md = await fs.readFile(args.file);
  if (md === null) {
    throw new TafluxError("not_found", `note not found: ${args.file}`, {
      reason: "note_not_found",
      params: { file: String(args.file) },
    });
  }
  const bundles = await loadBundleMap(fs);
  assertFileInBundle(args.file, bundles);

  const parsed = parseDocument(md);
  const foreign = unaddressedSections(parsed);
  if (foreign.length === 0) {
    throw new WriteRuleError(`${args.file} has no section without a stored id; there is nothing to adopt.`, {
      reason: "nothing_to_adopt",
      params: { file: String(args.file) },
    });
  }
  const previous = noteStateOf(parsed);
  const { doc, assigned } = await withUniqueIds(fs, (ids) => normalizeIds(parsed, args.file, ids));

  const vocab = await loadVocabulary(fs);
  let note: NoteState = previous;
  const at = nowIso();
  for (const id of assigned) {
    const state: SectionState = {
      id,
      validity: "current",
      tier: "informational",
      classification: "secret",
      curation: "human_only",
      quarantine: {
        by: OUTSIDE_WRITE_PATH,
        at,
        token: `qtok-${randomSalt(9).toString("hex")}`,
      },
    };
    // Allowed because the section is born quarantined (no previous state).
    assertStateTransition(undefined, state, actor, doc);
    note = upsertSectionState(note, state);
  }

  const { commit } = await finalizeWrite(
    fs,
    git,
    author,
    vocab,
    args.file,
    doc,
    note,
    `taflux: adopt ${assigned.length} section(s) written outside taflux in ` + `${args.file} into quarantine`,
    [],
    bundles,
    { actor, previous },
  );
  return { file: args.file, section_ids: assigned, commit };
}

/**
 * `set_section_state`: applies a governance-axis patch through
 * `applyStateChange` (validity, superseded_by, retention, tier,
 * classification, curation, owner, review_interval, type). It refuses
 * `verified`, `classification_confirmed_at` (from agents), `reopened`,
 * `frame` and `quarantine`: those are written by dedicated server paths.
 */
export async function setSectionStateOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  actor: Actor,
  args: SetStateArgs,
  embedder?: EmbedderPort,
): Promise<SetStateResult> {
  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  const { doc, note } = await loadForStateWrite(fs, args.file, args.section_id);
  // «Changed in the meantime» (ADR 0019): only the keys the caller names
  // in `base`; a change to another axis by someone else is no conflict.
  if (args.base) {
    const stored = getSectionState(note, args.section_id) as unknown as Record<string, unknown> | undefined;
    for (const [key, seen] of Object.entries(args.base)) {
      const now = stored?.[key];
      if ((typeof now === "string" ? now : null) !== seen) {
        throw new SectionChangedError(args.file, args.section_id);
      }
    }
  }

  const frontmatterType = doc.frontmatter.type;
  const fileType = typeof frontmatterType === "string" ? frontmatterType : undefined;
  // The section's own type decides the curation cap, not the file's.
  const effectiveTypeForCap =
    getSectionState(note, args.section_id)?.type ?? (args.patch.type as string | undefined) ?? fileType;
  const typeCap = effectiveTypeForCap ? curationCapForType(vocab, effectiveTypeForCap) : undefined;
  const fileCap = note.defaults?.curation_cap;
  // The tighter of the two ceilings applies.
  const rank = { human_only: 0, human_on_doubt: 1, ai_curated: 2 } as const;
  const curationCap = typeCap && fileCap ? (rank[typeCap] <= rank[fileCap] ? typeCap : fileCap) : (typeCap ?? fileCap);

  const patch = { ...args.patch };
  // Where a rule holds is set at its bundle only (ADR 0049, point 2); the
  // input schema (tools/sections.ts) takes no `scope`.
  // Synonyms are stored as their canonical term.
  if (typeof patch.type === "string") {
    const canonical = canonicalizeTerm(vocab, "type", patch.type);
    if (!canonical) {
      throw new VocabularyDecisionRequired(await proposeTerm(vocab, "type", patch.type, { embedder }));
    }
    patch.type = canonical;
  }

  const changed = applyStateChange(note, args.section_id, patch, actor, {
    doc,
    ...(curationCap ? { curationCap } : {}),
    ...(args.reason === undefined ? {} : { reason: args.reason }),
  });
  // After the rules of the library, so that an agent is still told first
  // that it may not supersede at all; before anything is written.
  if (patch.superseded_by !== undefined) {
    await assertSuccessorHolds(
      fs,
      bundles,
      index,
      actor,
      { file: args.file, sectionId: args.section_id },
      patch.superseded_by,
    );
  }

  const { commit, markdown } = await finalizeWrite(
    fs,
    git,
    author,
    vocab,
    args.file,
    doc,
    changed,
    `taflux: set_section_state ${args.file}#${args.section_id}`,
    [],
    bundles,
    { actor, previous: note },
  );

  return stateResult(args.file, args.section_id, commit, markdown, vocab);
}
