import type { IndexPort } from "@taflux/knowledge-store";
import {
  type Actor,
  type ApprovalStamp,
  addEdge,
  bindsConfirmation,
  canonicalizeTerm,
  classificationRank,
  contradictionBlocks,
  contradictionInForce,
  type Edge,
  type EdgeState,
  edgeClassOfRole,
  edgeConfirmationStatus,
  edgesOfSection,
  exceptionHolds,
  type FileSystemPort,
  formatRef,
  formatTo,
  type GitAuthor,
  type GitPort,
  getSection,
  getSectionState,
  isDerivedRelation,
  listSections,
  type NoteState,
  normalizeEdgeNote,
  normalizeIds,
  noteStateOf,
  nowIso,
  type ParsedDocument,
  type PrecedenceHint,
  pendingEdges,
  proposeClassificationRaise,
  type Ref,
  ReferenceError_,
  type RejectedEdge,
  type RelationRole,
  refOfEdge,
  rejectedFor,
  relationRole,
  removeEdge,
  ruleScopeOf,
  SectionNotFoundError,
  type SectionState,
  setEdgeNote,
  settleEdge,
  suggestPrecedence,
  TafluxError,
  termForRole,
  termsOf,
  upsertSectionState,
  type Validity,
  WriteRuleError,
} from "@taflux/knowledge-store";
import { verifierActor } from "../attribution.js";
import { loadBundleMap } from "../bundle-registry.js";
import { withoutQuarantine } from "../quarantine-guard.js";
import { parseTargetRef, type ResolutionStage, resolveRef } from "../ref-resolver.js";
import { NoteStore, reopenForEdge } from "../relations-sync.js";
import { mark } from "../timing.js";
import { assertPairConsistent } from "./contradictions.js";
import { edgeExceptionStatus } from "./exceptions.js";
import { farEnd, fingerprintIn } from "./fingerprints.js";
import { type NoteView, parseForWrite, readNote } from "./notes.js";
import {
  assertAgentGivesReason,
  assertNotRejected,
  assertProposalRoom,
  assertProposerMayConfirm,
  assertScopeAdmits,
} from "./relation-guards.js";
import { withUniqueIds } from "./unique-ids.js";
import { finalizeWrite, loadVocabulary } from "./write-path.js";

/**
 * Relation operations: `set_relation`, `delete_relation`, `list_relations`.
 *
 * A typed edge is stored once, at its owning section (`edges`). Changing an
 * edge reopens no section (ADR 0048, point 1;
 * docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-421d5af): the edge has a
 * state of its own, `set_relation` and `delete_relation` write, and only
 * `settle_relation` judges.
 *
 * An edge may carry a note (why the two belong together). Changing only the
 * note reopens nothing unless the caller asks (`set_relation_note`,
 * `reopen`): whoever writes a note has usually just read both sections.
 */

export interface RelationWriteResult {
  file: string;
  section_id: string;
  rel: string;
  target: string;
  /** Empty when nothing changed (the same note again). */
  commit: string;
  edges: Edge[];
  /** Whether both ends were reopened for review. */
  reopened: boolean;
  /** set_relation only: the edge was there already, nothing was written. */
  exists?: boolean;
}

async function loadForRelationWrite(
  fs: FileSystemPort,
  file: string,
  sectionId: string,
): Promise<{ doc: ParsedDocument; note: NoteState }> {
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
 * `set_relation`: creates a curated edge, optionally with a note. Derived
 * edges (structure, mentions) are refused: they are computed from the text.
 * Every edge set here is `proposed`, a person's too (ADR 0048, point 2).
 *
 * Setting an edge that already exists with a different note is refused and
 * points to `set_relation_note`: changing a note has its own question
 * (review both ends again?), which a repeated `set_relation` would skip.
 */
export async function setRelationOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  actor: Actor,
  args: SetRelationArgs,
): Promise<RelationWriteResult> {
  const vocab = await loadVocabulary(fs);
  mark("vocabulary");
  const bundles = await loadBundleMap(fs);
  mark("bundle-map");
  const plan = await planSetRelation(fs, index, vocab, bundles, actor, args);
  if ("exists" in plan) return plan.exists;
  return writeEdgeChange(fs, git, author, index, vocab, bundles, actor, {
    file: plan.file,
    doc: plan.doc,
    previous: plan.previous,
    next: plan.next,
    sectionId: plan.sectionId,
    far: plan.far,
    rel: plan.rel,
    to: plan.to,
    reopen: false,
    message: `taflux: set_relation ${plan.file}#${plan.sectionId} -${plan.rel}-> ${formatRef(plan.far)}`,
  });
}

export interface SetRelationArgs {
  file: string;
  section_id: string;
  rel: string;
  target: string;
  note?: string;
}

/** What `set_relation` would write, after every check, not written yet. */
export interface SetRelationPlan {
  file: string;
  sectionId: string;
  doc: ParsedDocument;
  previous: NoteState;
  /** The note with the edge added, as a proposal. */
  next: NoteState;
  far: Ref;
  rel: string;
  to: string;
}

/**
 * Every check of `set_relation` and the note it would write, without
 * writing: `set_relation` writes it as one commit, `accept_edge_suggestions`
 * (ADR 0087) collects several and writes them, confirmed, in one. One
 * place for the checks, so the two can never admit different edges.
 *
 * `load` gives the owner's note: from disk, or, for several edges in one
 * file, as the edges before left it.
 */
export async function planSetRelation(
  fs: FileSystemPort,
  index: IndexPort | undefined,
  vocab: Awaited<ReturnType<typeof loadVocabulary>>,
  bundles: Awaited<ReturnType<typeof loadBundleMap>>,
  actor: Actor,
  args: SetRelationArgs,
  load: (file: string, sectionId: string) => Promise<{ doc: ParsedDocument; note: NoteState }> = (file, sectionId) =>
    loadForRelationWrite(fs, file, sectionId),
): Promise<SetRelationPlan | { exists: RelationWriteResult }> {
  // Checked first: a refused note should not cost a target lookup.
  const note = args.note === undefined ? undefined : normalizeEdgeNote(args.note);

  if (isDerivedRelation(args.rel)) {
    throw new WriteRuleError(
      `"${args.rel}" is a derived relation: structural edges follow the heading ` +
        `levels and mention edges follow the body text. Edit the text or promote ` +
        `a heading instead of setting this edge by hand.`,
      { reason: "relation_derived", params: { rel: String(args.rel) } },
    );
  }
  const canonicalRel = canonicalizeTerm(vocab, "relation", args.rel);
  if (canonicalRel === undefined) {
    throw new WriteRuleError(
      `relation "${args.rel}" is not in the curated relation vocabulary. ` +
        `Curated relations: ${termsOf(vocab, "relation").join(", ") || "(none yet)"}. ` +
        `Add it with add_vocabulary_term first.`,
      {
        reason: "relation_unknown",
        params: {
          rel: String(args.rel),
          known: termsOf(vocab, "relation").join(", ") || "—",
        },
      },
    );
  }
  // An exception arises only from resolving a contradiction (ADR 0018). Set
  // directly, it invited stating «this rule is more precise» as «this rule
  // wins over that one»: the exception carries precedence, and it vetoes
  // automatic upkeep. Naming the disagreement first (a contradiction) and
  // deciding it (resolve_contradiction) keeps an exception a decision.
  // Existing edges stay; the gate cannot tell how an edge came about.
  if (relationRole(vocab, canonicalRel) === "exception") {
    const contradiction = termForRole(vocab, "contradiction") ?? "—";
    const refinement = termForRole(vocab, "refinement") ?? "—";
    throw new WriteRuleError(
      `"${canonicalRel}" is not set directly: an exception arises only from ` +
        `resolving a contradiction. If this rule states the other more ` +
        `precisely and both hold, use "${refinement}". If they disagree, set ` +
        `"${contradiction}" and resolve it (resolve_contradiction, outcome ` +
        `exception).`,
      {
        reason: "exception_by_resolving",
        params: { rel: canonicalRel, contradiction, refinement },
      },
    );
  }

  // «Both hold, each for itself» (ADR 0036) arises only from resolving a
  // contradiction, as an exception does (ADR 0018): that a person saw both
  // texts and decided so is then always on record. Set directly, it would
  // say «no conflict» without anyone having looked at the conflict.
  if (relationRole(vocab, canonicalRel) === "parallel") {
    const contradiction = termForRole(vocab, "contradiction") ?? "—";
    throw new WriteRuleError(
      `"${canonicalRel}" is not set directly: it arises only from resolving ` +
        `a contradiction (resolve_contradiction, outcome parallel). Set ` +
        `"${contradiction}" first.`,
      {
        reason: "parallel_by_resolving",
        params: { rel: canonicalRel, contradiction },
      },
    );
  }

  const parsed = parseTargetRef(args.target, args.file, bundles);
  mark("parse-target");
  // Resolve where the far end lives; the stored form is the bundle id.
  const resolved = await resolveRef({ fs, bundles, index }, parsed);
  mark("resolve-target");
  const targetFile = resolved.file ?? parsed.file;
  const targetBundle = parsed.bundleId
    ? bundles.byId(parsed.bundleId)
    : targetFile
      ? bundles.bundleOf(targetFile)
      : undefined;
  const ref: Ref = {
    ...(targetBundle ? { bundleId: targetBundle.bundle_id } : {}),
    file: targetFile,
    sectionId: parsed.sectionId,
  };
  if (ref.file === args.file && ref.sectionId === args.section_id) {
    throw new WriteRuleError(`a section may not link to itself`, {
      reason: "relation_self",
    });
  }

  // An edge may point into any bundle (ADR 0017). Whoever sets it must read
  // both ends, checked against the reader groups before this runs (ADR 0010).
  // For an agent, a target in quarantine does not exist (ADR 0128).
  const target = actor !== "human" && resolved.quarantined ? { ref, stage: "dangling" as const } : resolved;
  await assertTargetExists(fs, target, ref);
  mark("target-exists");
  if (targetFile) {
    await assertPairConsistent(
      fs,
      bundles,
      index,
      vocab,
      canonicalRel,
      args.file,
      args.section_id,
      targetFile,
      parsed.sectionId,
    );
  }

  mark("pair-consistent");
  const { doc, note: current } = await load(args.file, args.section_id);
  mark("load-note");
  const state = getSectionState(current, args.section_id);
  if (!state) {
    throw new WriteRuleError(`section "${args.section_id}" has no state line`, {
      reason: "section_without_state",
      params: { section: String(args.section_id) },
    });
  }
  // A contradiction between two rules that each hold only in their own
  // bundle is none (ADR 0036): recorded, it would read as a conflict that
  // nobody has to resolve. Both ends are readable here (ADR 0010), so the
  // refusal may name the other.
  if (relationRole(vocab, canonicalRel) === "contradiction" && targetFile) {
    if (
      !contradictionInForce(
        {
          bundleId: bundles.bundleOf(args.file)?.bundle_id,
          scope: ruleScopeOf(bundles, args.file),
        },
        {
          bundleId: bundles.bundleOf(targetFile)?.bundle_id,
          scope: ruleScopeOf(bundles, targetFile),
        },
      )
    ) {
      throw new WriteRuleError(
        `${args.file}#${args.section_id} and ${targetFile}#${parsed.sectionId} ` +
          `each hold only in their own bundle (scope local), so they do not ` +
          `contradict each other: both apply, each where it is meant to. If one ` +
          `is meant to hold beyond its bundle, set its scope to shared first.`,
        {
          reason: "contradiction_between_local",
          params: { other: `${targetFile}#${parsed.sectionId}` },
        },
      );
    }
  }
  // Teil D (relation-guards.ts): which edges may arise at all; between two
  // bundles with scope local only `related` (ADR 0086).
  if (targetFile) {
    assertScopeAdmits(
      bundles,
      canonicalRel,
      relationRole(vocab, canonicalRel),
      { file: args.file, sectionId: args.section_id },
      { file: targetFile, sectionId: parsed.sectionId },
      termForRole(vocab, "related"),
    );
  }
  await assertProposerMayConfirm(fs, actor, args.file);
  mark("scope-and-roles");
  const to = formatTo(ref, args.file);
  // Any edge of this type to this target, also a removal wish: setting it
  // again writes nothing (ADR 0048, point 2). Confirming a proposal and
  // keeping an edge against a removal wish are decisions, made with
  // settle_relation.
  const existing = (state.edges ?? []).find((e) => e.type === canonicalRel && e.to === to);
  if (existing) {
    if (args.note !== undefined && existing.note !== note) {
      throw new WriteRuleError(
        `the edge ${canonicalRel} → ${to} exists already; change its note with set_relation_note`,
        { reason: "relation_exists", params: { rel: canonicalRel, target: to } },
      );
    }
    return {
      exists: {
        file: args.file,
        section_id: args.section_id,
        rel: canonicalRel,
        target: to,
        commit: "",
        edges: state.edges ?? [],
        reopened: false,
        exists: true,
      },
    };
  }
  const role = relationRole(vocab, canonicalRel);
  // ADR 0048, point 7: an agent says why, and leaves room for a person.
  assertAgentGivesReason(actor, canonicalRel, role, note);
  assertProposalRoom(actor, state.edges);
  // ADR 0048, point 5: a person rejected this edge for these two texts.
  const far = targetFile ? await farEnd(fs, { bundles, index }, ref) : undefined;
  mark("far-end");
  const own = fingerprintIn(doc, current, args.section_id);
  const rejected = rejectedFor(state.rejected_edges, canonicalRel, to, {
    s: own,
    t: far?.fingerprint,
  });
  assertNotRejected(actor, rejected !== undefined, canonicalRel, to);

  // Writing is not judging (ADR 0048, point 2): every edge set here is a
  // proposal, a person's too, and a person who may confirm at its owner
  // decides it with settle_relation (in the editor in the same click), so
  // only one path writes a confirmation in her name.
  const edges = addEdge(state.edges, canonicalRel, to, "proposed", note);
  let next: SectionState = { ...state, edges };
  // A person setting the edge anyway clears her own earlier rejection.
  if (rejected) {
    const rest = (state.rejected_edges ?? []).filter((r) => r !== rejected);
    if (rest.length > 0) next.rejected_edges = rest;
    else delete next.rejected_edges;
  }
  // ADR 0048, point 6: the newer or more precise text is less confidential
  // than the one it supersedes or refines. It may carry what the other
  // keeps: its level is asked, and the pending raise applies at once
  // (fail-closed). Only the owner's own file is written.
  if ((role === "supersedes" || role === "refinement") && far) {
    // biome-ignore lint/style/noNonNullAssertion: "secret" is a known level, so it has a rank.
    const ownLevel = classificationRank(state.classification) ?? classificationRank("secret")!;
    // biome-ignore lint/style/noNonNullAssertion: "secret" is a known level, so it has a rank.
    const farLevel = classificationRank(far.classification) ?? classificationRank("secret")!;
    if (ownLevel < farLevel) {
      next = proposeClassificationRaise(
        next,
        far.classification,
        `${canonicalRel} → ${to}: ${far.classification}`,
        nowIso(),
      );
    }
  }
  const withEdge = upsertSectionState(current, next);

  return {
    file: args.file,
    sectionId: args.section_id,
    doc,
    previous: current,
    next: withEdge,
    far: ref,
    rel: canonicalRel,
    to,
  };
}

/** One edge `acceptEdgesOp` could not write, and why. */
export interface AcceptFailure {
  /** Its place in the request. */
  index: number;
  reason: string;
  params?: Record<string, string | number>;
  message: string;
}

/** «Accept all» wrote nothing: these edges would fail. */
export class AcceptRefused extends WriteRuleError {
  constructor(public readonly failed: AcceptFailure[]) {
    super(
      `${failed.length} of the edges would be refused, so none was written: ` +
        failed.map((f) => `#${f.index}: ${f.message}`).join("; "),
      { reason: "suggestion_accept_failed", params: { count: String(failed.length) } },
    );
  }
}

/**
 * `accept_edge_suggestions` (ADR 0087, point 10): several edges without
 * a role, set and confirmed by a person, in ONE commit.
 *
 * Each edge goes through `planSetRelation`, the very checks of
 * `set_relation` (vocabulary, target, scope, ADR 0086), and is then
 * confirmed as `settle_relation` confirms an edge without a role: no
 * stamp, since such a confirmation binds none (`bindsConfirmation`). The
 * write carries `settling`, so the gate checks the person behind the
 * confirmation as for settle_relation (§7 of arbeitsweise.md).
 *
 * All or nothing (ADR 0026): every edge is checked first; if one fails,
 * nothing is written and every failing one is named. Writing the rest
 * would make the click do something else than it says.
 *
 * Only types without a role, or with the role `related`: an edge that
 * says which text holds is decided one by one (ADR 0048, point 7).
 */
export async function acceptEdgesOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  actor: Actor,
  edges: readonly SetRelationArgs[],
): Promise<{ commit: string; written: number }> {
  // Dead guard: the tool is human-only in the capability table; this
  // confirms edges in a person's name.
  if (actor !== "human") {
    throw new WriteRuleError("deciding a proposed edge is done by a person only", {
      reason: "edge_settle_human_only",
    });
  }
  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  const notes = new Map<string, { doc: ParsedDocument; note: NoteState; previous: NoteState }>();
  const load = async (file: string, sectionId: string) => {
    const known = notes.get(file);
    if (known) return { doc: known.doc, note: known.note };
    const loaded = await loadForRelationWrite(fs, file, sectionId);
    notes.set(file, { ...loaded, previous: loaded.note });
    return loaded;
  };
  const failed: AcceptFailure[] = [];
  let changed = 0;
  for (const [i, args] of edges.entries()) {
    try {
      const rel = canonicalizeTerm(vocab, "relation", args.rel) ?? args.rel;
      if (edgeClassOfRole(relationRole(vocab, rel)) !== 0) {
        throw new WriteRuleError(`"${rel}" says which text holds; such an edge is decided one by one`, {
          reason: "suggestion_accept_role",
          params: { rel },
        });
      }
      const plan = await planSetRelation(fs, index, vocab, bundles, actor, args, load);
      // biome-ignore lint/style/noNonNullAssertion: planSetRelation reads args.file through load, which keeps it in notes.
      const at = notes.get(args.file)!;
      const note = "exists" in plan ? at.note : plan.next;
      const to = "exists" in plan ? plan.exists.target : plan.to;
      // biome-ignore lint/style/noNonNullAssertion: planSetRelation throws when args.section_id has no state line; plan.next and the loaded note both keep it.
      const state = getSectionState(note, args.section_id)!;
      const edge = (state.edges ?? []).find((e) => e.type === rel && e.to === to);
      // Confirmed already: nothing to write for it, and no failure.
      if (edge && edge.state !== "proposed" && edge.state !== "removed") continue;
      const settled = settleEdge(state.edges, rel, to, "confirm");
      notes.set(args.file, {
        doc: "exists" in plan ? at.doc : plan.doc,
        note: upsertSectionState(note, { ...state, edges: settled }),
        previous: at.previous,
      });
      changed += 1;
    } catch (err) {
      const detail = err instanceof TafluxError ? err.detail : undefined;
      failed.push({
        index: i,
        reason: detail?.reason ?? "error",
        ...(detail?.params ? { params: detail.params as Record<string, string | number> } : {}),
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }
  if (failed.length > 0) throw new AcceptRefused(failed);
  if (changed === 0) return { commit: "", written: 0 };

  const dirty = [...notes.entries()].filter(([, n]) => n.note !== n.previous);
  const [first, ...rest] = dirty;
  // biome-ignore lint/style/noNonNullAssertion: changed > 0, so at least one note differs from what was read.
  const [firstFile, firstNote] = first!;
  const store = new NoteStore(fs);
  for (const [file, n] of rest) {
    store.seed(file, n.doc, n.previous);
    store.set(file, n.note);
  }
  const extras = await store.extras(firstFile, vocab, bundles, actor, { settling: true });
  const { commit } = await finalizeWrite(
    fs,
    git,
    author,
    vocab,
    firstFile,
    firstNote.doc,
    firstNote.note,
    `taflux: accept_edge_suggestions (${changed} edge(s))`,
    extras,
    bundles,
    { actor, previous: firstNote.previous, settling: true },
  );
  return { commit, written: changed };
}

/** Writes an edge change and, unless told not to, reopens both ends, in one commit. */
async function writeEdgeChange(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  _index: IndexPort | undefined,
  vocab: Awaited<ReturnType<typeof loadVocabulary>>,
  bundles: Awaited<ReturnType<typeof loadBundleMap>>,
  actor: Actor,
  w: {
    file: string;
    doc: ParsedDocument;
    previous: NoteState;
    next: NoteState;
    sectionId: string;
    far: Ref;
    rel: string;
    to: string;
    /**
     * Only for a note change the person asked to review again
     * (set_relation_note, `reopen`). No other edge change
     * reopens a section (ADR 0048, point 1).
     */
    reopen: boolean;
    message: string;
    /** settle_relation: the write may carry a confirmation or a rejected edge (ADR 0048). */
    settling?: boolean;
  },
): Promise<RelationWriteResult> {
  const store = new NoteStore(fs);
  store.seed(w.file, w.doc, w.next);
  // Both ends: a confirmation covers the edges of a section too.
  if (w.reopen) {
    await reopenForEdge(store, w.file, w.sectionId);
    if (w.far.file) await reopenForEdge(store, w.far.file, w.far.sectionId);
  }
  // biome-ignore lint/style/noNonNullAssertion: store.seed just above put w.file in the store.
  const selfNote = store.current(w.file)!;
  const extras = await store.extras(w.file, vocab, bundles, actor, {
    ...(w.settling ? { settling: true } : {}),
  });
  mark("extras");

  const { commit } = await finalizeWrite(
    fs,
    git,
    author,
    vocab,
    w.file,
    w.doc,
    selfNote,
    w.message,
    extras,
    bundles,
    // Reopening is a server act on its own behalf; the edge write itself is
    // the actor's.
    { actor, previous: w.previous, ...(w.settling ? { settling: true } : {}) },
  );
  return {
    file: w.file,
    section_id: w.sectionId,
    rel: w.rel,
    target: w.to,
    commit,
    edges: getSectionState(selfNote, w.sectionId)?.edges ?? [],
    reopened: w.reopen,
  };
}

/** Refuses an edge whose far end does not exist. */
async function assertTargetExists(
  fs: FileSystemPort,
  resolved: Awaited<ReturnType<typeof resolveRef>>,
  ref: Ref,
): Promise<void> {
  if (resolved.stage !== "dangling") return;
  if (ref.file && (await fs.readFile(ref.file)) === null) {
    throw new ReferenceError_(`the target note "${ref.file}" does not exist; create it before linking to it`, {
      reason: "target_note_missing",
      params: { file: String(ref.file) },
    });
  }
  throw new ReferenceError_(
    `"${ref.sectionId}" is not a section in ${ref.file || formatRef(ref)}. ` +
      `Section ids are minted, never guessed — check the id with read_note.`,
    {
      reason: "target_section_missing",
      params: {
        section: String(ref.sectionId),
        file: String(ref.file || formatRef(ref)),
        known: "",
      },
    },
  );
}

/**
 * `delete_relation`: a proposal goes at once; a confirmed edge becomes a
 * removal wish (`removed`) until a person who may confirm at its owner
 * settles it (settle_relation): a removed edge shrinks the responsibility
 * hull, so removing it is a judgement. This holds for every caller
 * (ADR 0048, point 2). Nothing is reopened (point 1).
 */
export async function deleteRelationOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  actor: Actor,
  args: { file: string; section_id: string; rel: string; target: string },
): Promise<RelationWriteResult> {
  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  const { doc, note } = await loadForRelationWrite(fs, args.file, args.section_id);
  const state = getSectionState(note, args.section_id);
  if (!state) {
    throw new SectionNotFoundError(args.file, args.section_id, []);
  }
  if (isDerivedRelation(args.rel)) {
    throw new WriteRuleError(
      `"${args.rel}" is a derived relation and cannot be deleted directly: ` +
        `remove the link from the body text, or change the heading structure.`,
      { reason: "edge_derived", params: { rel: String(args.rel) } },
    );
  }
  const to = await storedTarget(fs, index, bundles, args.file, args.target);
  const existing = (state.edges ?? []).find((e) => e.type === args.rel && e.to === to);
  const edges = removeEdge(state.edges, args.rel, to, false);
  // A removal wish asked for again: nothing to write.
  if (JSON.stringify(edges) === JSON.stringify(state.edges ?? [])) {
    return {
      file: args.file,
      section_id: args.section_id,
      rel: args.rel,
      target: to,
      commit: "",
      edges,
      reopened: false,
    };
  }
  const next = upsertSectionState(note, {
    ...state,
    ...(edges.length > 0 ? { edges } : { edges: undefined }),
  });
  // biome-ignore lint/style/noNonNullAssertion: upsertSectionState just wrote this section into next.
  if (edges.length === 0) delete getSectionState(next, args.section_id)!.edges;
  const ref = existing ? refOfEdge(existing, args.file) : null;
  let far: Ref = { file: "", sectionId: "" };
  if (ref) {
    const resolved = await resolveRef({ fs, bundles, index }, ref);
    far = { ...ref, file: resolved.file ?? ref.file };
  }
  return writeEdgeChange(fs, git, author, index, vocab, bundles, actor, {
    file: args.file,
    doc,
    previous: note,
    next,
    sectionId: args.section_id,
    far,
    rel: args.rel,
    to,
    reopen: false,
    message: `taflux: delete_relation ${args.file}#${args.section_id} -${args.rel}-> ${to}`,
  });
}

/**
 * `settle_relation`: a person decides an open edge this section owns — a
 * proposal, a confirmation that has lapsed, or a wish to remove a
 * confirmed edge (docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-88b88e0;
 * the only judgement on an edge besides resolving a contradiction,
 * ADR 0048, point 2).
 *
 * The role is `confirmer` at the owner, checked at the tool boundary
 * (roles.ts); both ends readable, checked there too.
 *
 * No section is reopened, and only the owner's file is written: the text
 * of neither end changes, and the decision is itself the person's look at
 * the edge. A confirmed edge whose confirmation still holds is refused
 * (`settleEdge`, fail-closed).
 *
 * ADR 0048, point 4: confirming an edge whose role binds a confirmation
 * (refinement, supersedes, contradiction, parallel) stamps it with the
 * person and the fingerprints of both texts; it lapses when either
 * changes. Point 5: rejecting a proposal or a lapsed confirmation keeps the
 * rejection at the owner, with both fingerprints, so an agent does not
 * propose it again for the same texts. Without a known person (neither
 * signed in nor single-person mode) there is nobody to name: the edge is
 * decided without a stamp, as before.
 */
export async function settleRelationOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  actor: Actor,
  args: {
    file: string;
    section_id: string;
    rel: string;
    target: string;
    decision: "confirm" | "reject";
  },
): Promise<RelationWriteResult> {
  // Dead guard: the tool is human-only in the capability table. It stays
  // for any other way in, since a decision here vouches for an edge.
  if (actor !== "human") {
    throw new WriteRuleError("deciding a proposed edge is done by a person only", { reason: "edge_settle_human_only" });
  }
  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  const { doc, note } = await loadForRelationWrite(fs, args.file, args.section_id);
  const state = getSectionState(note, args.section_id);
  if (!state) {
    throw new SectionNotFoundError(args.file, args.section_id, []);
  }
  const to = await storedTarget(fs, index, bundles, args.file, args.target);
  const edge = (state.edges ?? []).find((e) => e.type === args.rel && e.to === to);
  const ref = edge ? refOfEdge(edge, args.file) : null;
  const far = ref ? await farEnd(fs, { bundles, index }, ref) : undefined;
  const own = fingerprintIn(doc, note, args.section_id);
  const status = edge ? edgeConfirmationStatus(edge, { s: own, t: far?.fingerprint }) : undefined;
  const by = verifierActor();
  const stamp: ApprovalStamp | undefined =
    by && own && far ? { by, at: nowIso(), s: own, t: far.fingerprint } : undefined;
  const edges = settleEdge(state.edges, args.rel, to, args.decision, {
    lapsed: status === "lapsed",
    ...(stamp && bindsConfirmation(vocab, args.rel) ? { confirmation: stamp } : {}),
  });
  const next: SectionState = { ...state };
  if (edges.length > 0) next.edges = edges;
  else delete next.edges;
  // A proposal or a lapsed confirmation turned down is kept as such; a
  // removal wish granted is no rejection of the edge.
  if (args.decision === "reject" && stamp && edge && (edge.state === "proposed" || status === "lapsed")) {
    const kept: RejectedEdge = { type: args.rel, to, ...stamp };
    next.rejected_edges = [...(state.rejected_edges ?? []).filter((r) => !(r.type === args.rel && r.to === to)), kept];
  }
  return writeEdgeChange(fs, git, author, index, vocab, bundles, actor, {
    file: args.file,
    doc,
    previous: note,
    next: upsertSectionState(note, next),
    sectionId: args.section_id,
    far: { file: "", sectionId: "" },
    rel: args.rel,
    to,
    reopen: false,
    settling: true,
    message: `taflux: settle_relation ${args.decision} ${args.file}#${args.section_id} -${args.rel}-> ${to}`,
  });
}

/**
 * The stored form of a target as a caller may spell it (`sec-…`,
 * `taflux://bnd_…/sec-…`, `note.md#sec-…`), so an edge is found however it
 * is named. Refuses a target that is no reference (`reference_invalid`);
 * falls back to the input when it cannot be resolved.
 */
async function storedTarget(
  fs: FileSystemPort,
  index: IndexPort | undefined,
  bundles: Awaited<ReturnType<typeof loadBundleMap>>,
  file: string,
  target: string,
): Promise<string> {
  const parsed = parseTargetRef(target, file, bundles);
  const resolved = await resolveRef({ fs, bundles, index }, parsed);
  const far = resolved.file ?? parsed.file;
  const bundle = parsed.bundleId ? bundles.byId(parsed.bundleId) : far ? bundles.bundleOf(far) : undefined;
  try {
    return formatTo(
      {
        ...(bundle ? { bundleId: bundle.bundle_id } : {}),
        file: far,
        sectionId: parsed.sectionId,
      },
      file,
    );
  } catch {
    return target;
  }
}

/**
 * `set_relation_note`: sets, changes or removes (`null`, empty) the note of
 * an edge this section owns. The edge's state stays: a note neither confirms
 * a proposal nor withdraws a confirmation. A confirmed edge's note is changed
 * by a person only (it explains a link a person vouched for); an agent may
 * change the note of a proposal.
 *
 * `reopen` decides whether both ends must be reviewed again. The editor asks
 * the person when one end is confirmed; the usual answer is no, since whoever
 * writes the note has just read both sections. The note is not part of the
 * text hash, so without `reopen` a confirmation stays as it is.
 */
export async function setRelationNoteOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  actor: Actor,
  args: {
    file: string;
    section_id: string;
    rel: string;
    target: string;
    note: string | null;
    reopen: boolean;
  },
): Promise<RelationWriteResult> {
  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  const { doc, note: current } = await loadForRelationWrite(fs, args.file, args.section_id);
  const state = getSectionState(current, args.section_id);
  if (!state) {
    throw new SectionNotFoundError(args.file, args.section_id, []);
  }
  const rel = canonicalizeTerm(vocab, "relation", args.rel) ?? args.rel;
  const to = await storedTarget(fs, index, bundles, args.file, args.target);
  const { edges, changed } = setEdgeNote(state.edges, rel, to, args.note, actor);
  if (!changed) {
    return {
      file: args.file,
      section_id: args.section_id,
      rel,
      target: to,
      commit: "",
      edges,
      reopened: false,
    };
  }
  const next = upsertSectionState(current, { ...state, edges });
  // biome-ignore lint/style/noNonNullAssertion: setEdgeNote reported a change, so edges holds the edge rel → to.
  const edge = edges.find((e) => e.type === rel && e.to === to)!;
  const ref = refOfEdge(edge, args.file);
  let far: Ref = { file: "", sectionId: "" };
  if (ref) {
    const resolved = await resolveRef({ fs, bundles, index }, ref);
    far = { ...ref, file: resolved.file ?? ref.file };
  }
  return writeEdgeChange(fs, git, author, index, vocab, bundles, actor, {
    file: args.file,
    doc,
    previous: current,
    next,
    sectionId: args.section_id,
    far,
    rel,
    to,
    reopen: args.reopen,
    message:
      `taflux: set_relation_note ${args.file}#${args.section_id} ` +
      `-${rel}-> ${to}${args.reopen ? " (review again)" : ""}`,
  });
}

export interface RelationView {
  rel: string;
  /** The stored form for typed edges; `file#sec` for computed ones. */
  target: string;
  file: string;
  section_id: string;
  /** `structure` | `text` | `stored` | `incoming`. */
  origin: string;
  /** Typed edges only. */
  state?: EdgeState;
  /**
   * Own typed edges whose role binds a confirmation (ADR 0048, point 4):
   * whether the person's confirmation still holds for both texts. Absent
   * for a proposal and for an edge confirmed without a block.
   */
  confirmation?: "confirmed" | "lapsed";
  /** True for an edge another section owns and points at this one. */
  incoming?: boolean;
  /** Typed edges: why the two sections belong together. */
  note?: string;
  /** What the code reads into the edge type (vocabulary `role`). */
  role?: RelationRole;
  /** Incoming typed edges: the name read from this end (ADR 0044). */
  reverse?: string;
  /**
   * Contradictions only, false when it is none (ADR 0036): both rules hold
   * only in their own bundle, and the bundles differ. It blocks nothing; it
   * can be resolved as `parallel` or dropped. Absent: it counts.
   */
  in_force?: false;
  /**
   * Contradictions only, false when it is in force but does not block this
   * section (ADR 0049): this rule holds beyond its bundle, the other only in
   * its own. Absent: it blocks (or is not in force).
   */
  blocks?: false;
  /**
   * Contradictions only: what resolving could look like. `suggestion` names
   * what the structure can tell (a binding rule, one bundle, or no order);
   * it never names a winner (ADR 0017). Every outcome is allowed, except
   * exception and supersession for a contradiction that is not in force
   * (`in_force: false`): there both flags are false on both sides.
   */
  resolve?: {
    suggestion: { winner: "this" | "other" | null; hint: PrecedenceHint };
    exception_this_wins: boolean;
    exception_other_wins: boolean;
    supersede_this_wins: boolean;
    supersede_other_wins: boolean;
  };
  title?: string;
  validity?: Validity;
  trust?: string;
  /** True when the far note or section cannot be resolved. */
  dangling: boolean;
  /** How the far end was found. */
  resolved_via?: ResolutionStage;
  /**
   * An exception across bundles with a request (ADR 0047), at the section
   * that asked: whether it holds now, and with `rejected` the reason given
   * there (E3a,
   * docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-79df9b7, Entscheid 10).
   * Absent for an exception without a block (it holds, as before).
   */
  exception?: {
    status: "requested" | "approved" | "lapsed" | "rejected";
    rejected_note?: string;
  };
}

export interface RelationsView {
  file: string;
  section_id: string;
  /** Edges grouped by relation name, structural first, in a stable order. */
  relations: RelationView[];
  /** The subset a human must look at before confirming this section. */
  pending: RelationView[];
}

/**
 * `list_relations`: every edge of a section — structural and mentions
 * computed from the text, typed edges it owns, and (with an index) typed
 * edges other sections own that point here — with the far ends resolved.
 */
export async function listRelationsOp(
  fs: FileSystemPort,
  args: { file: string; section_id: string },
  /** `human`: sections in quarantine are shown too (ADR 0128). */
  ctx: { index?: IndexPort | undefined; human?: boolean } = {},
): Promise<RelationsView> {
  const human = ctx.human === true;
  const bundles = await loadBundleMap(fs);
  const md = await fs.readFile(args.file);
  if (md === null) {
    throw new SectionNotFoundError(args.file, args.section_id, []);
  }
  const note = await readNote(fs, args.file, { human });
  // Read only: ids given here are never written, so no index is asked.
  const all = normalizeIds(parseForWrite(md, args.file), args.file).doc;
  // Neighbours in quarantine are no neighbours for an agent.
  const doc = human ? all : withoutQuarantine(all).doc;
  const state = getSectionState(noteStateOf(doc), args.section_id);
  const edges = edgesOfSection(
    doc,
    state,
    args.file,
    args.section_id,
    undefined,
    bundles.bundlePathOf(args.file) ?? undefined,
  );

  const noteState = noteStateOf(doc);
  // The status of an exception with a request, from both texts as they
  // are now (ADR 0047). Only the section's own edges: the far end's
  // fingerprint is read here, never shown.
  const exceptionAt = async (rel: string, sectionId: string): Promise<RelationView["exception"]> => {
    const stored = (state?.edges ?? []).find((x) => x.type === rel && refOfEdge(x, args.file)?.sectionId === sectionId);
    if (!stored?.approval) return undefined;
    const st = await edgeExceptionStatus(
      fs,
      { bundles, index: ctx.index },
      { file: args.file, doc, note: noteState, sectionId: args.section_id },
      stored,
    );
    if (st.status === "legacy") return undefined;
    return {
      status: st.status,
      ...(st.status === "rejected" && stored.approval.rejected ? { rejected_note: stored.approval.rejected.note } : {}),
    };
  };

  // Resolve each far end once; a note is read at most once per call.
  const noteCache = new Map<string, NoteView | null>([[args.file, note]]);
  const read = async (file: string): Promise<NoteView | null> => {
    if (!noteCache.has(file)) noteCache.set(file, await readNote(fs, file, { human }));
    return noteCache.get(file) ?? null;
  };

  const views: RelationView[] = [];
  for (const e of edges) {
    const outcome = await resolveRef({ fs, bundles, index: ctx.index }, e.ref);
    const farFile = outcome.file ?? e.ref.file;
    const far = farFile ? await read(farFile) : null;
    const section = far?.sections.find((s) => s.id === e.ref.sectionId);
    const view: RelationView = {
      rel: e.rel,
      target:
        e.origin === "stored"
          ? ((state?.edges ?? []).find(
              (x) => x.type === e.rel && refOfEdge(x, args.file)?.sectionId === e.ref.sectionId,
            )?.to ?? formatRef(e.ref))
          : `${farFile || e.ref.bundleId}#${e.ref.sectionId}`,
      file: farFile,
      section_id: e.ref.sectionId,
      origin: e.origin,
      ...(e.state ? { state: e.state } : {}),
      ...(e.note !== undefined ? { note: e.note } : {}),
      dangling: !section,
      resolved_via: outcome.stage,
      ...(section
        ? {
            title: section.title,
            validity: section.state.validity,
            trust: section.derived.trust,
          }
        : {}),
    };
    views.push(view);
    if (e.origin === "stored" && e.approval) {
      const exception = await exceptionAt(e.rel, e.ref.sectionId);
      if (exception) view.exception = exception;
    }
    if (e.origin === "stored" && e.confirmation) {
      // The far end's fingerprint is read here, never shown.
      const farFp = (await farEnd(fs, { bundles, index: ctx.index }, e.ref))?.fingerprint;
      const st = edgeConfirmationStatus(
        { state: e.state ?? "confirmed", confirmation: e.confirmation },
        { s: fingerprintIn(doc, noteState, args.section_id), t: farFp },
      );
      if (st === "confirmed" || st === "lapsed") view.confirmation = st;
    }
  }

  // Incoming typed edges and mentions, from the index (the far end stores
  // nothing). A mention is shown as `mentioned_by`: before taflux-okf/1 that
  // was a stored mirror at this end; the index answers it now.
  if (ctx.index?.backlinks) {
    for (const b of await ctx.index.backlinks(args.file, args.section_id)) {
      const mention = b.origin === "text" && b.rel === "mentions";
      if (b.origin !== "stored" && !mention) continue;
      // An exception at the rule only while it holds (ADR 0047, Entscheid 4):
      // requested, lapsed or rejected, the rule
      // holds unchanged and nothing of the exception is shown here.
      if (b.exception !== undefined && !exceptionHolds(b.exception)) continue;
      views.push({
        rel: mention ? "mentioned_by" : b.rel,
        target: `${b.file}#${b.section_id}`,
        file: b.file,
        section_id: b.section_id,
        origin: "incoming",
        incoming: true,
        ...(b.state ? { state: b.state as EdgeState } : {}),
        ...(b.note !== undefined ? { note: b.note } : {}),
        dangling: b.dangling,
        ...(b.title ? { title: b.title } : {}),
        ...(b.validity ? { validity: b.validity } : {}),
        ...(b.trust ? { trust: b.trust } : {}),
      });
    }
  }

  // Roles, and for contradictions what resolving could look like.
  const vocab = await loadVocabulary(fs);
  const selfBundle = bundles.bundlePathOf(args.file);
  const selfTier = note?.sections.find((s) => s.id === args.section_id)?.state.tier;
  for (const v of views) {
    // An edge another section owns is named as read from here (ADR 0044):
    // «gilt mit Ausnahme von» at the rule, not «ausnahme von».
    if (v.incoming) {
      const reverse = vocab.relations.get(v.rel)?.reverse;
      if (reverse) v.reverse = reverse;
    }
    const role = relationRole(vocab, v.rel);
    if (!role) continue;
    v.role = role;
    if (role !== "contradiction" || v.dangling) continue;
    const selfSection = note?.sections.find((s) => s.id === args.section_id);
    const farNote = await read(v.file);
    const farSection = farNote?.sections.find((s) => s.id === v.section_id);
    const selfEnd = { bundleId: note?.bundle_id, scope: selfSection?.derived.scope ?? "shared" };
    const farEnd = { bundleId: farNote?.bundle_id, scope: farSection?.derived.scope ?? "shared" };
    if (!contradictionInForce(selfEnd, farEnd)) {
      v.in_force = false;
    } else if (!contradictionBlocks(selfEnd, farEnd)) {
      // ADR 0049: a local rule of another bundle; it blocks only there.
      v.blocks = false;
    }
    const farBundle = bundles.bundlePathOf(v.file);
    const farTier = (await read(v.file))?.sections.find((s) => s.id === v.section_id)?.state.tier;
    const suggested = suggestPrecedence(
      { bundle: selfBundle ?? "", ...(selfTier ? { tier: selfTier } : {}) },
      { bundle: farBundle ?? "", ...(farTier ? { tier: farTier } : {}) },
    );
    // Not in force: an exception or a replacement would mean nothing
    // between the two (resolve_contradiction refuses it,
    // assertResolveScopeAdmits); only parallel and drop are offered.
    const scoped = v.in_force !== false;
    v.resolve = {
      suggestion: { winner: suggested.winner, hint: suggested.hint },
      exception_this_wins: scoped,
      exception_other_wins: scoped,
      supersede_this_wins: scoped,
      supersede_other_wins: scoped,
    };
  }

  // Structural relations first, in this order; then by name and title.
  const order = ["parent", "child", "prev", "next", "sibling"];
  const rank = (rel: string): number => {
    const i = order.indexOf(rel);
    return i < 0 ? order.length : i;
  };
  views.sort((a, b) => {
    if (rank(a.rel) !== rank(b.rel)) return rank(a.rel) - rank(b.rel);
    if (a.rel !== b.rel) return a.rel.localeCompare(b.rel);
    return (a.title ?? a.target).localeCompare(b.title ?? b.target);
  });

  return {
    file: args.file,
    section_id: args.section_id,
    relations: views,
    // A lapsed confirmation waits for a person as a proposal does (ADR 0048).
    pending: views.filter(
      (v) => !v.incoming && v.state !== undefined && (v.state !== "confirmed" || v.confirmation === "lapsed"),
    ),
  };
}

/** The pending edge changes for one section, as stored (no far-end lookup). */
export async function pendingRelationsOp(fs: FileSystemPort, file: string, sectionId: string): Promise<Edge[]> {
  const md = await fs.readFile(file);
  if (md === null) return [];
  const note = noteStateOf(parseForWrite(md, file));
  return pendingEdges(getSectionState(note, sectionId));
}
