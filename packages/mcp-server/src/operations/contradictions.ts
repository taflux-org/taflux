import {
  refOfEdge,
  contradictionBlocks,
  ruleScopeOf,
  termForRole,
  termsOf,
  parseRef,
  formatTo,
  addEdge,
  removeEdge,
  normalizeIds,
  noteStateOf,
  normalizeEdgeNote,
  upsertSectionState,
  SectionNotFoundError,
  WriteRuleError,
  type Actor,
  type BundleMap,
  type Edge,
  nowIso,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
  type IndexPort,
  type Ref,
  type SectionState,
  type Vocabulary,
} from "@taflux/knowledge-store";

import { filesToRead } from "../directory.js";
import { NoteStore } from "../relations-sync.js";
import { fingerprintIn } from "./fingerprints.js";
import { resolveRef } from "../ref-resolver.js";
import { loadBundleMap } from "../bundle-registry.js";
import { currentAttribution, verifierActor } from "../attribution.js";
import { readerView } from "../reader-circle.js";
import { isKnowledgeFile, parseForWrite } from "./notes.js";
import { finalizeWrite, loadVocabulary } from "./write-path.js";
import { approvalByResolving, exceptionPerson } from "./exceptions.js";
import { contradictionKindOf, type ContradictionKind } from "./precedence.js";
import { assertResolveScopeAdmits } from "./relation-guards.js";

/**
 * Open contradictions (docs/entwurf/vorrang.md, decided 2026-11-09): a live
 * contradiction edge — proposed or confirmed, not removed — between two
 * CURRENT sections. While one stands, neither end may be confirmed: a person
 * would vouch for two texts that cannot both be right, and an agent reading
 * both, unmarked, picks one or blends them.
 *
 * Archive does not count: a contradiction to a superseded or retired
 * section is history, and the search never serves that section as current.
 */

export interface OpenContradiction {
  /** The other end. */
  file: string;
  section_id: string;
  /** Only when the asker may read the other end. */
  title?: string;
  /** Which end stores the edge. */
  owner: "self" | "other";
  /** Only when the asker may read the other end. */
  note?: string;
  /**
   * Whether the asker may read the other end (2026-11-23). When not, the
   * contradiction still counts, but nothing of the other end may reach the
   * asker: no title, no note, no file, no section id
   * (`assertNoOpenContradiction`).
   */
  readable: boolean;
}

/**
 * Who may read what, for a refusal that would name the other end of a
 * contradiction: the signed-in person of this call (attribution.ts), or
 * without sign-in the actor, as `askerOf` takes them (tools/context.ts).
 * Confirming needs a signed-in person, so on the paths that refuse a
 * confirmation the person is known.
 */
export async function mayReadForRefusal(
  fs: FileSystemPort,
  actor: Actor,
): Promise<(file: string) => boolean> {
  const view = await readerView(fs, currentAttribution()?.person ?? actor);
  return (file) => view.mayReadFile(file);
}

/**
 * `contradictionKind` for `precedenceFor`: what a contradiction is at `a`,
 * from both ends' bundles (ADR 0036, ADR 0049). Until 2026-11-27 it read
 * each section's own scope from its file (`inForceReader`); since ADR
 * 0049, point 2, only the bundle counts, and no file is read.
 */
export function contradictionKindReader(
  bundles: BundleMap,
): (
  a: { file: string; section_id: string },
  b: { file: string; section_id: string },
) => Promise<ContradictionKind> {
  const end = (x: { file: string }) => ({
    bundleId: bundles.bundleOf(x.file)?.bundle_id,
    scope: ruleScopeOf(bundles, x.file),
  });
  return async (a, b) => contradictionKindOf(end(a), end(b));
}

/**
 * The open contradictions of one section, both directions. The far end of an
 * edge stores nothing, so edges that point here are found by reading the
 * knowledge files (as settling incoming proposals does).
 */
export async function openContradictions(
  fs: FileSystemPort,
  store: NoteStore,
  bundles: BundleMap,
  index: IndexPort | undefined,
  vocab: Vocabulary,
  file: string,
  sectionId: string,
  /**
   * Whether the asker may read a file (`mayReadForRefusal`). Since
   * 2026-11-23: until then every contradiction carried the other end's
   * title, and the refusal named it, also from a bundle the asker may not
   * read (found with the demo: Thomas Wyss was told the title of a section
   * of Projekt B).
   */
  mayRead: (file: string) => boolean,
): Promise<OpenContradiction[]> {
  const contra = termForRole(vocab, "contradiction");
  if (!contra) return [];
  const self = await store.get(file);
  const state = self.note.sections.find((s) => s.id === sectionId);
  if (!state || state.validity !== "current") return [];

  const out: OpenContradiction[] = [];
  const titleOf = async (f: string, id: string): Promise<string | undefined> =>
    (await store.get(f)).doc.sections.find((s) => s.id === id)?.title;
  const isCurrent = async (f: string, id: string): Promise<boolean> =>
    (await store.get(f)).note.sections.find((s) => s.id === id)?.validity ===
    "current";
  // A contradiction between two rules that each hold only in their own
  // bundle is none (ADR 0036): it blocks nothing. One from a rule of
  // another bundle that holds only there blocks a rule that holds beyond
  // its bundle no more (ADR 0049, `contradictionBlocks`); it blocks the
  // other side. Until 2026-11-27 it blocked both.
  const here = {
    bundleId: bundles.bundleOf(file)?.bundle_id,
    scope: ruleScopeOf(bundles, file),
  };
  const blocks = (f: string): boolean =>
    contradictionBlocks(here, {
      bundleId: bundles.bundleOf(f)?.bundle_id,
      scope: ruleScopeOf(bundles, f),
    });

  for (const e of state.edges ?? []) {
    if (e.type !== contra || e.state === "removed") continue;
    const ref = refOfEdge(e, file);
    if (!ref) continue;
    const far =
      ref.file || (await resolveRef({ fs, bundles, index }, ref)).file;
    if (!far || !(await isCurrent(far, ref.sectionId))) continue;
    if (!blocks(far)) continue;
    const readable = mayRead(far);
    // The note of an own edge is the asker's own text, but it says what the
    // other end holds; for an unreadable other end it goes with the title.
    const title = readable ? await titleOf(far, ref.sectionId) : undefined;
    out.push({
      file: far,
      section_id: ref.sectionId,
      ...(title ? { title } : {}),
      owner: "self",
      ...(readable && e.note !== undefined ? { note: e.note } : {}),
      readable,
    });
  }

  const bundleId = bundles.bundleOf(file)?.bundle_id;
  // Since Schritt 7: only the notes that point at this section.
  for (const rel of (
    await filesToRead(fs, (st) => st.pathsLinkingTo([sectionId]))
  ).sort()) {
    if (!isKnowledgeFile(rel)) continue;
    const entry = await store.get(rel);
    if (!entry.exists) continue;
    for (const s of entry.note.sections) {
      if (rel === file && s.id === sectionId) continue;
      if (s.validity !== "current") continue;
      for (const e of s.edges ?? []) {
        if (e.type !== contra || e.state === "removed") continue;
        const points =
          rel === file
            ? e.to === sectionId || e.to === `${bundleId}:${sectionId}`
            : bundleId !== undefined && e.to === `${bundleId}:${sectionId}`;
        if (!points) continue;
        if (!blocks(rel)) continue;
        const readable = mayRead(rel);
        const title = readable
          ? entry.doc.sections.find((x) => x.id === s.id)?.title
          : undefined;
        out.push({
          file: rel,
          section_id: s.id,
          ...(title ? { title } : {}),
          owner: "other",
          // The note of an incoming edge is text of the other bundle.
          ...(readable && e.note !== undefined ? { note: e.note } : {}),
          readable,
        });
      }
    }
  }
  return out;
}

/**
 * The sections of one note that an open contradiction with a section the
 * asker may not read keeps from being confirmed (ADR 0037, 2026-11-23):
 * the editor says so before «Confirm», and greys the button out. Same
 * check as the refusal (`openContradictions`), so the two cannot disagree;
 * nothing of the other end is returned, only this note's section ids.
 *
 * `candidates`: the sections to check; the caller narrows them with the
 * hidden counts of the directory where it has them (one query instead of
 * a file walk per section). A section that cannot be checked is left out:
 * the refusal on «Confirm» still holds, this only informs.
 */
export async function sectionsBlockedByHidden(
  fs: FileSystemPort,
  index: IndexPort | undefined,
  file: string,
  candidates: readonly string[],
  mayRead: (file: string) => boolean,
): Promise<string[]> {
  if (candidates.length === 0) return [];
  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  const store = new NoteStore(fs);
  const out: string[] = [];
  for (const id of candidates) {
    try {
      const open = await openContradictions(fs, store, bundles, index, vocab, file, id, mayRead);
      if (open.some((o) => !o.readable)) out.push(id);
    } catch {
      // Informs only; the refusal on «Confirm» is unchanged.
    }
  }
  return out;
}

/**
 * Refuses a confirmation while a contradiction is open (decision 1).
 *
 * Since 2026-11-23 (ADR 0036): a contradiction whose other end the asker
 * may not read still refuses, but the refusal names nothing of that end
 * (reason `contradiction_open_hidden`, no parameters, no file, section id
 * or title in the text). Confirming anyway would vouch for a text another
 * one contradicts; naming it would tell the asker what a bundle holds that
 * they may not read. A readable one is named first: the asker can resolve
 * that one, and is told about a hidden one at the next attempt.
 */
export function assertNoOpenContradiction(
  file: string,
  sectionId: string,
  open: readonly OpenContradiction[],
): void {
  if (open.length === 0) return;
  const first = open.find((o) => o.readable);
  if (!first) {
    throw new WriteRuleError(
      `${file}#${sectionId} contradicts a section in a bundle you may not ` +
        `read, and the contradiction is open. Someone who may read both ` +
        `sections can resolve it; then it can be confirmed. A confirmation ` +
        `now would vouch for a text another one contradicts.`,
      { reason: "contradiction_open_hidden" },
    );
  }
  const other = `${first.file}#${first.section_id}`;
  throw new WriteRuleError(
    `${file}#${sectionId} contradicts ${other}` +
      (first.title ? ` («${first.title}»)` : "") +
      ` and the contradiction is open. Resolve it first (resolve_contradiction: ` +
      `make one an exception to the other, supersede one, or drop the edge if ` +
      `it was wrong); a confirmation would vouch for two texts that cannot ` +
      `both be right.`,
    {
      reason: "contradiction_open",
      params: { other: first.title ?? other },
    },
  );
}

export type ResolveOutcome = "exception" | "supersede" | "drop" | "parallel";

export interface ResolveResult {
  outcome: ResolveOutcome;
  /** The section that stays in force (exception, supersede). */
  winner?: { file: string; section_id: string };
  commit: string;
  files: string[];
}

interface End {
  file: string;
  id: string;
  ref: Ref;
}

/**
 * `resolve_contradiction` (human only, docs/entwurf/vorrang.md#tfx-c0e7128): replaces a
 * contradiction edge with its outcome, in one commit.
 *
 *  - `exception`: the winner gets an exception edge to the loser. This is
 *    the only way an exception edge comes about (ADR 0018): an exception
 *    states that two rules disagree and which one wins where it applies,
 *    so the disagreement is named first, as a contradiction. Until
 *    2026-11-18 the winner also had to be allowed to point at the loser
 *    (same bundle, or its bundle including the loser's), so an exception
 *    pointed from the specific to the general; the edge itself says which
 *    is the exception now, and inclusions are retired (ADR 0017).
 *  - `supersede`: the loser becomes `superseded` with the winner as
 *    successor; the winner gets a supersession edge.
 *  - `drop`: the edge was wrong and goes.
 *  - `parallel` (since 2026-11-23, ADR 0036): both hold, each where it is
 *    meant to (two projects, each with its binding style guide). The
 *    contradiction edge becomes an edge of the role `parallel`, at the
 *    same owner and in the same direction, with the note. No winner, no
 *    precedence; nothing blocks a confirmation. This is the only way such
 *    an edge comes about (set_relation refuses it, like an exception).
 *
 * Nothing is reopened (ADR 0048, point 1): whoever resolves has seen both
 * texts and decided; until 2026-11-27 both ends went back for review. The
 * edge that records the decision (parallel, supersedes) carries her
 * confirmation, bound to both texts; an exception carries a request and
 * an approval by her, within a bundle too (ADR 0048, point 4); with four
 * eyes in the rule's bundle only the request (ADR 0050). Without a known
 * person there is nobody to name: within a bundle the edges are written
 * without a stamp, as before; an exception across bundles, or to a rule
 * in a bundle with four eyes, is refused (ADR 0047, ADR 0050).
 */
export async function resolveContradictionOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  actor: Actor,
  args: {
    file: string;
    section_id: string;
    other: string;
    outcome: ResolveOutcome;
    winner?: "this" | "other";
    note?: string;
  },
): Promise<ResolveResult> {
  if (actor !== "human") {
    throw new WriteRuleError(
      "resolve_contradiction is human-only: deciding which of two rules is " +
        "in force is a person's call, never an agent's.",
      { reason: "resolve_human_only" },
    );
  }
  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  const contra = termForRole(vocab, "contradiction");
  const note =
    args.note === undefined ? undefined : normalizeEdgeNote(args.note);

  const md = await fs.readFile(args.file);
  if (md === null)
    throw new SectionNotFoundError(args.file, args.section_id, []);
  const { doc } = normalizeIds(parseForWrite(md, args.file), args.file);
  const store = new NoteStore(fs);
  store.seed(args.file, doc, noteStateOf(doc));

  const endOf = (file: string, id: string): End => {
    const bundleId = bundles.bundleOf(file)?.bundle_id;
    return {
      file,
      id,
      ref: { ...(bundleId ? { bundleId } : {}), file, sectionId: id },
    };
  };
  const self = endOf(args.file, args.section_id);
  const parsed = parseRef(
    args.other,
    args.file,
    bundles.bundlePathOf(args.file) ?? undefined,
  );
  const farFile = parsed
    ? ((parsed.file ||
        (await resolveRef({ fs, bundles, index }, parsed)).file) ??
      "")
    : "";
  const missing = (): WriteRuleError =>
    new WriteRuleError(
      `there is no open contradiction between ${args.file}#${args.section_id} ` +
        `and ${args.other}`,
      { reason: "contradiction_missing", params: { other: args.other } },
    );
  if (!contra || !parsed || !farFile) throw missing();
  const other = endOf(farFile, parsed.sectionId);

  // The edge is stored at one end; find which.
  const stateAt = async (e: End) =>
    (await store.get(e.file)).note.sections.find((s) => s.id === e.id);
  const liveTo = async (owner: End, target: End) => {
    const to = formatTo(target.ref, owner.file);
    return (await stateAt(owner))?.edges?.find(
      (x) => x.type === contra && x.to === to && x.state !== "removed",
    )
      ? to
      : undefined;
  };
  let owner: End | undefined;
  let ownerTo = await liveTo(self, other);
  if (ownerTo) owner = self;
  else {
    ownerTo = await liveTo(other, self);
    if (ownerTo) owner = other;
  }
  if (!owner || !ownerTo) throw missing();

  // Not between two rules that each hold only in their own bundle: an
  // exception or a replacement means nothing there (relation-guards.ts,
  // assertResolveScopeAdmits). Before anything is changed.
  if (args.outcome === "exception" || args.outcome === "supersede") {
    const role = args.outcome === "exception" ? "exception" : "supersedes";
    assertResolveScopeAdmits(
      bundles,
      termForRole(vocab, role) ?? role,
      role,
      { file: self.file, sectionId: self.id },
      { file: other.file, sectionId: other.id },
    );
  }

  // Drop the contradiction edge.
  const update = async (
    e: End,
    change: (s: SectionState) => SectionState,
  ): Promise<void> => {
    const entry = await store.get(e.file);
    const s = entry.note.sections.find((x) => x.id === e.id)!;
    store.set(e.file, upsertSectionState(entry.note, change(s)));
  };
  const parallel =
    args.outcome === "parallel" ? termForRole(vocab, "parallel") : undefined;
  if (args.outcome === "parallel" && !parallel) {
    throw new WriteRuleError(
      `the vocabulary has no relation with role "parallel"`,
      {
        reason: "relation_unknown",
        params: { rel: "parallel", known: termsOf(vocab, "relation").join(", ") },
      },
    );
  }
  // The person's stamp on the edge that records the decision, bound to
  // both texts as they are now (ADR 0048, point 4).
  const stampFor = async (from: End, to: End): Promise<Edge["confirmation"]> => {
    const by = verifierActor();
    if (!by) return undefined;
    const a = await store.get(from.file);
    const b = await store.get(to.file);
    const s = fingerprintIn(a.doc, a.note, from.id);
    const t = fingerprintIn(b.doc, b.note, to.id);
    return s && t ? { by, at: nowIso(), s, t } : undefined;
  };
  const ownerOther = owner === self ? other : self;
  const parallelStamp = parallel ? await stampFor(owner, ownerOther) : undefined;
  await update(owner, (s) => {
    let edges = removeEdge(s.edges, contra, ownerTo!, true);
    // The same owner and direction as the contradiction: whoever stored
    // the disagreement stores how it was decided.
    if (parallel) {
      edges = addEdge(edges, parallel, ownerTo!, "confirmed", note).map((e) =>
        parallelStamp && e.type === parallel && e.to === ownerTo ? { ...e, confirmation: parallelStamp } : e,
      );
    }
    const next: SectionState = { ...s, edges };
    if (edges.length === 0) delete next.edges;
    return next;
  });

  let winner: End | undefined;
  let approval: Edge["approval"];
  if (args.outcome === "exception" || args.outcome === "supersede") {
    if (args.winner !== "this" && args.winner !== "other") {
      throw new WriteRuleError(
        `outcome "${args.outcome}" needs winner: "this" or "other"`,
      { reason: "outcome_needs_winner", params: { outcome: args.outcome } },
    );
    }
    winner = args.winner === "this" ? self : other;
    const loser = winner === self ? other : self;
    const label = async (e: End) =>
      (await store.get(e.file)).doc.sections.find((s) => s.id === e.id)
        ?.title ?? `${e.file}#${e.id}`;

    if (args.outcome === "exception") {
      const exception = termForRole(vocab, "exception");
      if (!exception) {
        throw new WriteRuleError(
          `the vocabulary has no relation with role "exception"`,
          {
            reason: "relation_unknown",
            params: {
              rel: "exception",
              known: termsOf(vocab, "relation").join(", "),
            },
          },
        );
      }
      if (
        await exceptionReaches(
          fs,
          store,
          bundles,
          index,
          exception,
          loser,
          winner,
        )
      ) {
        throw new WriteRuleError(
          `${loser.file}#${loser.id} is already (through a chain) an exception ` +
            `to ${winner.file}#${winner.id}; one of them has to win`,
          { reason: "exception_cycle", params: { other: await label(loser) } },
        );
      }
      const to = formatTo(loser.ref, winner.file);
      // Across bundles the exception carries its request and approval,
      // both by this person, bound to both texts (ADR 0047, point 8): so
      // it lapses when either text changes, as one asked for. Without a
      // person (neither signed in nor single-person mode, ADR 0016) there
      // is nobody to name: refused (fail-closed), with the way to a
      // person (decided 2026-11-26,
      // docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-79df9b7). Within a
      // bundle nothing changes (ADR 0018).
      // Since 2026-11-27 within a bundle too (ADR 0048, point 4): until
      // then such an exception held for good, whatever later happened to
      // either text. Without a person, within a bundle it is written
      // without a block, as before (ADR 0018).
      // With four eyes in the rule's bundle (the loser's) only the request:
      // someone else approves it with decide_exception (ADR 0050). Without
      // a person there it is refused (fail-closed): an exception without a
      // block holds for good, and nobody could have approved it.
      const winnerBundle = bundles.bundleOf(winner.file)?.bundle_id;
      const loserBundle = bundles.bundleOf(loser.file)?.bundle_id;
      const fourEyes = bundles.bundleOf(loser.file)?.four_eyes === true;
      const w = await store.get(winner.file);
      const l = await store.get(loser.file);
      approval = approvalByResolving(
        { file: winner.file, id: winner.id, doc: w.doc, note: w.note },
        { file: loser.file, id: loser.id, doc: l.doc, note: l.note },
        { fourEyes },
      );
      const across =
        winnerBundle !== undefined && loserBundle !== undefined && winnerBundle !== loserBundle;
      if (!approval && (across || fourEyes)) {
        exceptionPerson();
      }
      await update(winner, (s) => ({
        ...s,
        edges: addEdge(s.edges, exception, to, "confirmed", note).map((e) =>
          approval && e.type === exception && e.to === to ? { ...e, approval } : e,
        ),
      }));
    } else {
      const successor = formatTo(winner.ref, loser.file);
      await update(loser, (s) => ({
        ...s,
        validity: "superseded",
        superseded_by: successor,
        retention: "history",
      }));
      const supersedes = termForRole(vocab, "supersedes");
      if (supersedes) {
        const to = formatTo(loser.ref, winner.file);
        const stamp = await stampFor(winner, loser);
        await update(winner, (s) => ({
          ...s,
          edges: addEdge(s.edges, supersedes, to, "confirmed", note).map((e) =>
            stamp && e.type === supersedes && e.to === to ? { ...e, confirmation: stamp } : e,
          ),
        }));
      }
    }
  }

  const primary = await store.get(owner.file);
  const extras = await store.extras(owner.file, vocab, bundles, actor, {
    ...(approval ? { approving: true } : {}),
    settling: true,
  });
  const { commit } = await finalizeWrite(
    fs,
    git,
    author,
    vocab,
    owner.file,
    primary.doc,
    store.current(owner.file)!,
    `taflux: resolve_contradiction ${self.file}#${self.id} ↔ ` +
      `${other.file}#${other.id}: ${args.outcome}`,
    extras,
    bundles,
    {
      actor,
      previous: primary.previous,
      settling: true,
      ...(approval ? { approving: true } : {}),
    },
  );
  return {
    outcome: args.outcome,
    ...(winner ? { winner: { file: winner.file, section_id: winner.id } } : {}),
    commit,
    files: [owner.file, ...extras.map((e) => e.path)],
  };
}

/**
 * Whether `from` reaches `target` by following edges of one type: exception
 * edges, or (ADR 0018) refinement edges.
 */
async function exceptionReaches(
  fs: FileSystemPort,
  store: NoteStore,
  bundles: BundleMap,
  index: IndexPort | undefined,
  exception: string,
  from: End,
  target: End,
): Promise<boolean> {
  const seen = new Set<string>();
  const queue: { file: string; id: string }[] = [
    { file: from.file, id: from.id },
  ];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const key = `${cur.file}#${cur.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (cur.file === target.file && cur.id === target.id) return true;
    const entry = await store.get(cur.file);
    const s = entry.note.sections.find((x) => x.id === cur.id);
    for (const e of s?.edges ?? []) {
      if (e.type !== exception || e.state === "removed") continue;
      const ref = refOfEdge(e, cur.file);
      if (!ref) continue;
      const file =
        ref.file || (await resolveRef({ fs, bundles, index }, ref)).file;
      if (file) queue.push({ file, id: ref.sectionId });
    }
  }
  return false;
}

/**
 * Keeps a pair either open or decided when an edge is set directly
 * (`set_relation`), across files too — the gate sees one file only:
 *
 *  - an exception may not close a circle of exceptions;
 *  - an exception and a contradiction may not stand between the same two
 *    sections, in either direction (resolve the contradiction instead);
 *  - a refinement (ADR 0018) says both hold: it may not stand beside a
 *    contradiction or an exception between the same two sections, in either
 *    direction, and may not close a circle of refinements.
 */
export async function assertPairConsistent(
  fs: FileSystemPort,
  bundles: BundleMap,
  index: IndexPort | undefined,
  vocab: Vocabulary,
  rel: string,
  selfFile: string,
  selfId: string,
  farFile: string,
  farId: string,
): Promise<void> {
  const contra = termForRole(vocab, "contradiction");
  const exception = termForRole(vocab, "exception");
  const refinement = termForRole(vocab, "refinement");
  if (rel !== contra && rel !== exception && rel !== refinement) return;
  const store = new NoteStore(fs);
  const endOf = (file: string, id: string): End => {
    const bundleId = bundles.bundleOf(file)?.bundle_id;
    return {
      file,
      id,
      ref: { ...(bundleId ? { bundleId } : {}), file, sectionId: id },
    };
  };
  const self = endOf(selfFile, selfId);
  const far = endOf(farFile, farId);
  const has = async (owner: End, target: End, type: string | undefined) => {
    if (!type) return false;
    const to = formatTo(target.ref, owner.file);
    return (
      (await store.get(owner.file)).note.sections
        .find((s) => s.id === owner.id)
        ?.edges?.some(
          (e) => e.type === type && e.to === to && e.state !== "removed",
        ) ?? false
    );
  };
  const titleOfFar = async (): Promise<string> =>
    (await store.get(far.file)).doc.sections.find((s) => s.id === far.id)
      ?.title ?? `${far.file}#${far.id}`;
  const either = async (type: string | undefined): Promise<boolean> =>
    (await has(self, far, type)) || (await has(far, self, type));
  // A refinement against a disagreement, whichever of the two is set now.
  const clashes =
    rel === refinement
      ? (await either(contra)) || (await either(exception))
      : await either(refinement);
  if (clashes) {
    throw new WriteRuleError(
      `${selfFile}#${selfId} and ${farFile}#${farId}: a refinement says both ` +
        `rules hold; it cannot stand beside a contradiction or an exception ` +
        `between the same two sections. Remove the one that is wrong first.`,
      { reason: "refinement_conflict", params: { other: await titleOfFar() } },
    );
  }
  if (rel === refinement) {
    if (await exceptionReaches(fs, store, bundles, index, refinement, far, self)) {
      throw new WriteRuleError(
        `${farFile}#${farId} already refines ${selfFile}#${selfId} (through ` +
          `a chain); one of them is the more precise`,
        { reason: "refinement_cycle", params: { other: await titleOfFar() } },
      );
    }
    return;
  }
  const other = rel === contra ? exception : contra;
  if ((await has(self, far, other)) || (await has(far, self, other))) {
    const title =
      (await store.get(far.file)).doc.sections.find((s) => s.id === far.id)
        ?.title ?? `${far.file}#${far.id}`;
    throw new WriteRuleError(
      `${selfFile}#${selfId} and ${farFile}#${farId} are already linked as ` +
        `${other}; a pair is either open (contradiction) or decided ` +
        `(exception). Use resolve_contradiction to turn one into the other.`,
      { reason: "pair_conflict", params: { other: title } },
    );
  }
  if (
    rel === exception &&
    (await exceptionReaches(fs, store, bundles, index, exception, far, self))
  ) {
    const title =
      (await store.get(far.file)).doc.sections.find((s) => s.id === far.id)
        ?.title ?? `${far.file}#${far.id}`;
    throw new WriteRuleError(
      `${farFile}#${farId} is already (through a chain) an exception to ` +
        `${selfFile}#${selfId}; one of them has to win`,
      { reason: "exception_cycle", params: { other: title } },
    );
  }
}
