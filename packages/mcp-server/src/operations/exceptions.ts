import {
  type Actor,
  type ApprovalStamp,
  addressableView,
  bundleAddress,
  type Edge,
  type ExceptionStatus,
  edgeConfirmationStatus,
  exceptionHolds,
  exceptionStatus,
  type FileSystemPort,
  formatTo,
  type GitAuthor,
  type GitPort,
  getSection,
  getSectionState,
  type IndexPort,
  listSections,
  type NoteState,
  normalizeEdgeNote,
  normalizeIds,
  noteStateOf,
  nowIso,
  type ParsedDocument,
  type Person,
  parseDocument,
  type RejectionStamp,
  refOfEdge,
  relationRole,
  SectionNotFoundError,
  sectionFingerprint,
  termForRole,
  upsertSectionState,
  WriteRuleError,
} from "@taflux/knowledge-store";

import { verifierActor } from "../attribution.js";
import { loadBundleMap } from "../bundle-registry.js";
import type { Directory } from "../directory.js";
import { readerView } from "../reader-circle.js";
import { parseTargetRef, resolveRef } from "../ref-resolver.js";
import { actingRights } from "./acting-rights.js";
import { assertPairConsistent } from "./contradictions.js";
import { isKnowledgeFile, parseForWrite } from "./notes.js";
import { assertScopeAdmits } from "./relation-guards.js";
import { withUniqueIds } from "./unique-ids.js";
import { finalizeWrite, loadVocabulary } from "./write-path.js";

/**
 * An exception across bundles with request and approval (ADR 0047;
 * docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-d3c7f81, #tfx-344e733,
 * #tfx-adbd914):
 *
 *  - `request_exception`: in the project, a person with maintainer and
 *    confirmer asks for an exception of her section S from a rule T in
 *    another bundle. The edge is stored at S with the request.
 *  - `list_exception_requests`: whoever may confirm where T lives sees the
 *    requests on her bundles, with the text of S — the one place where the
 *    server shows a section of a bundle the person may not read.
 *  - `decide_exception`: she approves or rejects, for the texts she saw.
 *
 * Whether an exception holds is worked out when read (`exceptionStatus`).
 */

/** The fingerprint of a section as the directory stores it (catalog-rows.ts). */
function fingerprintIn(doc: ParsedDocument, note: NoteState, id: string): string | undefined {
  const s = getSection(addressableView(doc), id);
  if (!s) return undefined;
  const state = note.sections.find((x) => x.id === id);
  // Fail-closed as the directory: without a stored level, secret.
  return sectionFingerprint(s.title, s.body, state?.classification ?? "secret");
}

interface SectionAt {
  file: string;
  id: string;
  doc: ParsedDocument;
  note: NoteState;
  title: string;
  body: string;
  classification: string;
  validity: string;
  fingerprint: string;
  bundleId?: string;
  bundlePath?: string;
}

async function sectionAt(fs: FileSystemPort, file: string, id: string): Promise<SectionAt | undefined> {
  const md = await fs.readFile(file);
  if (md === null) return undefined;
  const doc = parseDocument(md);
  const note = noteStateOf(doc);
  const s = getSection(addressableView(doc), id);
  if (!s) return undefined;
  const state = note.sections.find((x) => x.id === id);
  const bundles = await loadBundleMap(fs);
  const b = bundles.bundleOf(file);
  return {
    file,
    id,
    doc,
    note,
    title: s.title,
    body: s.body,
    classification: state?.classification ?? "secret",
    validity: state?.validity ?? "current",
    // biome-ignore lint/style/noNonNullAssertion: getSection found the section just above in the same view, so fingerprintIn finds it too.
    fingerprint: fingerprintIn(doc, note, id)!,
    ...(b ? { bundleId: b.bundle_id, bundlePath: b.path } : {}),
  };
}

function humanOnly(actor: Actor): void {
  // Dead guard: the three tools are human-only in the capability table. It
  // stays for any other way in: a request or an approval is a person's
  // act, and an agent never sees the text of S.
  if (actor !== "human") {
    throw new WriteRuleError("an exception across bundles is asked for and decided by a person only", {
      reason: "exception_human_only",
    });
  }
}

/**
 * The person a request, an approval or a rejection is written for
 * (`human:<id>`): signed in, or the single person of the editor endpoint
 * (ADR 0016, `TAFLUX_SINGLE_PERSON_*`; no sign-in there). Without a person
 * the entry would name nobody, and it is exported as a person's review:
 * refused (fail-closed), with the way to a person
 * (docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-79df9b7). An agent
 * endpoint never has one.
 */
export function exceptionPerson(): string {
  const by = verifierActor();
  if (by) return by;
  throw new WriteRuleError(
    "an exception across bundles, or to a rule in a bundle with four eyes, " +
      "records which person asked and decided, " +
      "and this endpoint knows no person: neither a sign-in nor the " +
      "single-person mode (TAFLUX_SINGLE_PERSON_ID, _NAME, _GROUPS in the " +
      "editor endpoint's configuration, ADR 0016).",
    { reason: "exception_needs_person" },
  );
}

export interface RequestExceptionResult {
  file: string;
  section_id: string;
  rel: string;
  target: string;
  commit: string;
  status: ExceptionStatus;
}

/**
 * `request_exception`. Writes the exception edge with its request into the
 * file of S, one commit; writes nothing at T and reopens nothing (the text
 * of neither changes; the request blocks nothing, ADR 0047, point 6).
 */
export async function requestExceptionOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  actor: Actor,
  args: { file: string; section_id: string; target: string; note: string },
): Promise<RequestExceptionResult> {
  humanOnly(actor);
  const by = exceptionPerson();
  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  const exception = termForRole(vocab, "exception");
  if (!exception) {
    throw new WriteRuleError(`the vocabulary has no relation with role "exception"`, {
      reason: "relation_unknown",
      params: { rel: "exception", known: "" },
    });
  }
  const note = normalizeEdgeNote(args.note ?? "");
  if (note === undefined) {
    throw new WriteRuleError("a request for an exception needs its reason: those who decide read it", {
      reason: "exception_note_required",
    });
  }
  const md = await fs.readFile(args.file);
  if (md === null) throw new SectionNotFoundError(args.file, args.section_id, []);
  const { doc } = await withUniqueIds(fs, (ids) => normalizeIds(parseForWrite(md, args.file), args.file, ids));
  const previous = noteStateOf(doc);
  const state = getSectionState(previous, args.section_id);
  if (!state || !getSection(doc, args.section_id)) {
    throw new SectionNotFoundError(args.file, args.section_id, []);
  }
  const parsed = parseTargetRef(args.target, args.file, bundles);
  const far = await resolveRef({ fs, bundles, index }, parsed);
  const farFile = far.file ?? parsed.file;
  const t = farFile ? await sectionAt(fs, farFile, parsed.sectionId) : undefined;
  if (!t) {
    throw new WriteRuleError(`there is no section ${args.target}`, {
      reason: "target_section_missing",
      params: { section: args.target, file: "", known: "" },
    });
  }
  const own = bundles.bundleOf(args.file);
  // Within a bundle the way stays resolve_contradiction (ADR 0018); a file
  // in no bundle has no one to ask.
  if (!own || !t.bundleId || own.bundle_id === t.bundleId) {
    throw new WriteRuleError(
      "a request is for an exception from a rule in another bundle; within " +
        "a bundle an exception arises from resolving a contradiction",
      { reason: "exception_same_bundle" },
    );
  }
  if ((state.validity ?? "current") !== "current" || t.validity !== "current") {
    throw new WriteRuleError("both sections must be current", { reason: "exception_not_current" });
  }
  // ADR 0047, point 4: those who decide see the text of S; a secret one is
  // never shown outside its bundle.
  if ((state.classification ?? "secret") === "secret") {
    throw new WriteRuleError(
      "a secret section is never shown outside its bundle, so no exception can be asked for it",
      { reason: "exception_secret" },
    );
  }
  const to = formatTo({ bundleId: t.bundleId, file: t.file, sectionId: t.id }, args.file);
  if ((state.edges ?? []).some((e) => e.type === exception && e.to === to)) {
    throw new WriteRuleError(
      `${args.file}#${args.section_id} is already an exception to ${to}. To ask again, remove it first.`,
      { reason: "exception_exists", params: { target: to } },
    );
  }
  // As for every exception: no circle, nothing open or refining between
  // the pair (ADR 0018), and not between two rules that each hold only in
  // their own bundle (ADR 0046, point 4).
  assertScopeAdmits(
    bundles,
    exception,
    relationRole(vocab, exception),
    { file: args.file, sectionId: args.section_id },
    { file: t.file, sectionId: t.id },
    termForRole(vocab, "related"),
  );
  await assertPairConsistent(fs, bundles, index, vocab, exception, args.file, args.section_id, t.file, t.id);

  // biome-ignore lint/style/noNonNullAssertion: getSection found the section above, and after normalizeIds every section has an id, so addressableView keeps it.
  const s = fingerprintIn(doc, previous, args.section_id)!;
  const requested: ApprovalStamp = { by, at: nowIso(), s, t: t.fingerprint };
  const edge: Edge = {
    type: exception,
    to,
    state: "confirmed",
    note,
    approval: { requested },
  };
  const next = upsertSectionState(previous, { ...state, edges: [...(state.edges ?? []), edge] });
  const { commit } = await finalizeWrite(
    fs,
    git,
    author,
    vocab,
    args.file,
    doc,
    next,
    `taflux: request_exception ${args.file}#${args.section_id} -${exception}-> ${to}`,
    [],
    bundles,
    { actor, previous, approving: true },
  );
  return {
    file: args.file,
    section_id: args.section_id,
    rel: exception,
    target: to,
    commit,
    status: "requested",
  };
}

/** One request as those who decide see it (ADR 0047, point 4). */
export interface ExceptionRequestView {
  /** The exception, `taflux://bnd_…/sec-…`: its bundle and id, never its path. */
  exception: string;
  /** The rule as stored at the exception, `taflux://bnd_…/sec-…`. */
  target: string;
  status: Exclude<ExceptionStatus, "legacy">;
  title: string;
  text: string;
  classification: string;
  /** The bundle path of the exception (its name, not its file). */
  bundle: string;
  requested_by: string;
  requested_at: string;
  /** The reason given with the request (the edge's note). */
  note?: string;
  approved?: { by: string; at: string };
  rejected?: { by: string; at: string; note: string };
  /** The current fingerprints: pass them back to decide_exception. */
  s_hash: string;
  t_hash: string;
  target_file: string;
  target_section_id: string;
  target_title: string;
  /** The rule's text: whoever decides may read it (E3b, Entscheid 17). */
  target_text: string;
}

export interface ExceptionRequestsResult {
  items: ExceptionRequestView[];
  /** Requests waiting for a decision: asked for, or lapsed since an approval. */
  waiting: number;
}

/**
 * `list_exception_requests`: the requests on rules in bundles where the
 * asker may confirm and read. Shows of each the one section S (title,
 * text, level), its bundle, who asked and why; never its path, other
 * sections, its other edges, or anything of requests on other bundles.
 *
 * Fail-closed: a request whose S is secret now (changed after the
 * request), not current, or no longer found, is not shown. Every request
 * shown is recorded (`onShown`, audit log).
 */
export async function listExceptionRequestsOp(
  fs: FileSystemPort,
  person: Person | Actor,
  ctx: {
    index?: IndexPort | undefined;
    directory?: Directory | undefined;
    onShown?: (shown: { exception: string; target: string }[]) => Promise<void>;
    /**
     * Only the number waiting, for the start page (E3b, Entscheid 16): no item,
     * so nothing is shown and nothing
     * goes into the audit log.
     */
    countOnly?: boolean;
  } = {},
): Promise<ExceptionRequestsResult> {
  const vocab = await loadVocabulary(fs);
  const exception = termForRole(vocab, "exception");
  if (!exception) return { items: [], waiting: 0 };
  const view = await readerView(fs, person);
  const signedIn = typeof person === "object";
  const decides = view.map
    .all()
    .filter(
      (b) =>
        view.mayReadBundle(b.bundle_id) && (!signedIn || view.map.personHasRole(b.path, "confirmer", person as Person)),
    );
  if (decides.length === 0) return { items: [], waiting: 0 };
  const ids = new Set(decides.map((b) => b.bundle_id));
  const paths =
    (await ctx.directory?.narrow((store) => store.exceptionPaths(exception, [...ids]))) ?? (await fs.listFiles("."));

  const items: ExceptionRequestView[] = [];
  for (const file of [...new Set(paths)].sort((a, b) => a.localeCompare(b))) {
    if (!isKnowledgeFile(file)) continue;
    const own = view.map.bundleOf(file);
    if (!own) continue;
    const md = await fs.readFile(file);
    if (md === null) continue;
    const doc = parseDocument(md);
    const note = noteStateOf(doc);
    for (const sec of listSections(addressableView(doc))) {
      const state = note.sections.find((x) => x.id === sec.id);
      if (!state || (state.validity ?? "current") !== "current") continue;
      for (const e of state.edges ?? []) {
        if (e.type !== exception || !e.approval || e.state === "removed") continue;
        const ref = refOfEdge(e, file);
        if (!ref) continue;
        // Within a bundle too (ADR 0048, point 4): an
        // exception there carries an approval as well, and it lapses.
        const tBundle = ref.bundleId ?? own.bundle_id;
        if (!ids.has(tBundle)) continue;
        const across = tBundle !== own.bundle_id;
        // ADR 0047, point 4: a secret section is not shown outside its
        // bundle. Within it, whoever decides may read it anyway.
        if (across && (state.classification ?? "secret") === "secret") continue;
        const far = await resolveRef({ fs, bundles: view.map, index: ctx.index }, ref);
        if (!far.file || !view.mayReadFile(far.file)) continue;
        const t = await sectionAt(fs, far.file, ref.sectionId);
        if (t?.validity !== "current") continue;
        // biome-ignore lint/style/noNonNullAssertion: sec is one of the sections of addressableView(doc).
        const s = fingerprintIn(doc, note, sec.id)!;
        const status = exceptionStatus(e.approval, { s, t: t.fingerprint }) as Exclude<ExceptionStatus, "legacy">;
        const { requested, approved, rejected } = e.approval;
        items.push({
          exception: bundleAddress(own.bundle_id, sec.id),
          // Always with the bundle, as decide_exception expects it.
          target: bundleAddress(tBundle, ref.sectionId),
          status,
          title: sec.title,
          text: sec.body,
          classification: state.classification ?? "secret",
          bundle: own.path,
          requested_by: requested?.by ?? "",
          requested_at: requested?.at ?? "",
          ...(e.note !== undefined ? { note: e.note } : {}),
          ...(approved ? { approved: { by: approved.by, at: approved.at } } : {}),
          ...(rejected ? { rejected: { ...rejected } } : {}),
          s_hash: s,
          t_hash: t.fingerprint,
          target_file: t.file,
          target_section_id: t.id,
          target_title: t.title,
          target_text: t.body,
        });
      }
    }
  }
  // Waiting first (asked for, then lapsed), then the decided ones.
  const rank = { requested: 0, lapsed: 1, rejected: 2, approved: 3 } satisfies Record<
    ExceptionRequestView["status"],
    number
  >;
  items.sort((a, b) => rank[a.status] - rank[b.status] || a.exception.localeCompare(b.exception));
  const waiting = items.filter((i) => i.status === "requested" || i.status === "lapsed").length;
  if (ctx.countOnly) return { items: [], waiting };
  await ctx.onShown?.(items.map((i) => ({ exception: i.exception, target: i.target })));
  return { items, waiting };
}

export interface DecideExceptionResult {
  exception: string;
  target: string;
  decision: "approve" | "reject";
  status: Exclude<ExceptionStatus, "legacy">;
  commit: string;
}

/**
 * `decide_exception`. Writes `approved` or `rejected` into the edge's
 * block in the file of S, one commit, with the person as author: the one
 * exception from ADR 0046, point 2 (ADR 0047, point 5). Nothing else in
 * that file changes, and nothing at T. The result names no path of S.
 *
 * Checked here, also besides the tool boundary (fail-closed): a person
 * (`exceptionPerson`); she may confirm and read where T lives; the texts are those she
 * saw (`seen_s`, `seen_t`); with four eyes in T's bundle, not her own
 * request; a rejection gives its reason.
 */
export async function decideExceptionOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  actor: Actor,
  person: Person | undefined,
  args: {
    exception: string;
    target: string;
    decision: "approve" | "reject";
    seen_s: string;
    seen_t: string;
    note?: string;
  },
): Promise<DecideExceptionResult> {
  humanOnly(actor);
  const by = exceptionPerson();
  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  const exception = termForRole(vocab, "exception");
  const missing = (): WriteRuleError =>
    new WriteRuleError(`there is no request for an exception ${args.exception} → ${args.target}`, {
      reason: "exception_request_missing",
    });
  if (!exception || !person) throw missing();
  const view = await readerView(fs, person);

  // The rule: she may read it and confirm where it lives.
  const tRef = parseTargetRef(args.target, "", { bundlePathOf: () => null });
  if (!tRef?.bundleId) throw missing();
  const tBundle = bundles.byId(tRef.bundleId);
  const tFile = (await resolveRef({ fs, bundles, index }, tRef)).file;
  if (!tBundle || !tFile || !view.mayReadFile(tFile) || !bundles.personHasRole(tBundle.path, "confirmer", person)) {
    throw missing();
  }
  const t = await sectionAt(fs, tFile, tRef.sectionId);

  // The exception: found by its bundle and id, not by a path she gives.
  const sRef = parseTargetRef(args.exception, "", { bundlePathOf: () => null });
  // Also within the rule's bundle (ADR 0048, point 4).
  if (!sRef?.bundleId) throw missing();
  const across = sRef.bundleId !== tRef.bundleId;
  const sFile = (await resolveRef({ fs, bundles, index }, sRef)).file;
  if (!sFile || bundles.bundleOf(sFile)?.bundle_id !== sRef.bundleId) throw missing();
  const md = await fs.readFile(sFile);
  if (md === null || !t) throw missing();
  const { doc } = await withUniqueIds(fs, (ids) => normalizeIds(parseForWrite(md, sFile), sFile, ids));
  const previous = noteStateOf(doc);
  const state = getSectionState(previous, sRef.sectionId);
  const to = formatTo({ bundleId: tRef.bundleId, file: tFile, sectionId: tRef.sectionId }, sFile);
  const edge = state?.edges?.find((e) => e.type === exception && e.to === to && e.state !== "removed");
  if (!state || !edge?.approval) throw missing();

  if ((state.validity ?? "current") !== "current" || t.validity !== "current") {
    throw new WriteRuleError("both sections must be current", { reason: "exception_not_current" });
  }
  if (across && (state.classification ?? "secret") === "secret") throw missing();
  const s = fingerprintIn(doc, previous, sRef.sectionId);
  if (args.seen_s !== s || args.seen_t !== t.fingerprint) {
    throw new WriteRuleError("the exception or the rule has changed since you saw it; look at it again", {
      reason: "exception_request_changed",
    });
  }
  let next = edge.approval;
  if (args.decision === "approve") {
    // ADR 0047, point 7: with four eyes in the rule's bundle, not by the
    // person who asked.
    if (tBundle.four_eyes === true && edge.approval.requested?.by === by) {
      throw new WriteRuleError(
        "this rule's bundle asks for four eyes: someone other than the person who asked approves",
        { reason: "exception_four_eyes" },
      );
    }
    next = { ...next, approved: { by, at: nowIso(), s, t: t.fingerprint } };
  } else {
    const reason = args.note === undefined ? undefined : normalizeEdgeNote(args.note);
    if (reason === undefined) {
      throw new WriteRuleError("a rejection gives its reason; the project reads it", {
        reason: "exception_reject_note",
      });
    }
    const rejected: RejectionStamp = { by, at: nowIso(), note: reason };
    next = { ...next, rejected };
  }
  // biome-ignore lint/style/noNonNullAssertion: edge was found in state.edges above.
  const edges = state.edges!.map((e) => (e === edge ? { ...e, approval: next } : e));
  const after = upsertSectionState(previous, { ...state, edges });
  const { commit } = await finalizeWrite(
    fs,
    git,
    author,
    vocab,
    sFile,
    doc,
    after,
    `taflux: decide_exception ${args.decision} ${args.exception} -${exception}-> ${to}`,
    [],
    bundles,
    { actor, previous, approving: true },
  );
  return {
    exception: args.exception,
    target: to,
    decision: args.decision,
    status: exceptionStatus(next, { s, t: t.fingerprint }) as Exclude<ExceptionStatus, "legacy">,
    commit,
  };
}

/**
 * For the OKF export (ADR 0047; docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-79df9b7):
 * the exceptions with an approval block in these notes that hold now, as
 * keys `file#section|type|to`. Holds: approved for the current texts of
 * both, and both current. The rule is found by its bundle id; one that is
 * not found does not hold (fail-closed).
 */
export async function holdingExceptions(
  fs: FileSystemPort,
  notes: readonly { file: string; doc: ParsedDocument }[],
): Promise<Set<string>> {
  const bundles = await loadBundleMap(fs);
  const out = new Set<string>();
  for (const { file, doc } of notes) {
    const note = noteStateOf(doc);
    for (const state of note.sections) {
      for (const e of state.edges ?? []) {
        if (!e.approval || e.state === "removed") continue;
        if ((state.validity ?? "current") !== "current") continue;
        const s = fingerprintIn(doc, note, state.id);
        const ref = refOfEdge(e, file);
        if (!s || !ref) continue;
        const farFile = (await resolveRef({ fs, bundles }, ref)).file ?? (ref.file || undefined);
        const t = farFile ? await sectionAt(fs, farFile, ref.sectionId) : undefined;
        if (t?.validity !== "current") continue;
        if (exceptionHolds(exceptionStatus(e.approval, { s, t: t.fingerprint }))) {
          out.add(`${file}#${state.id}|${e.type}|${e.to}`);
        }
      }
    }
  }
  return out;
}

/**
 * For the OKF export (ADR 0048, point 8): the edges with a confirmation
 * block in these notes whose confirmation holds for both texts now, as
 * keys `file#section|type|to`. The far end is found by its bundle id; one
 * that is not found does not hold (fail-closed: the edge leaves as a
 * proposal).
 */
export async function holdingConfirmations(
  fs: FileSystemPort,
  notes: readonly { file: string; doc: ParsedDocument }[],
): Promise<Set<string>> {
  const bundles = await loadBundleMap(fs);
  const out = new Set<string>();
  for (const { file, doc } of notes) {
    const note = noteStateOf(doc);
    for (const state of note.sections) {
      for (const e of state.edges ?? []) {
        if (!e.confirmation || e.state !== "confirmed") continue;
        const s = fingerprintIn(doc, note, state.id);
        const ref = refOfEdge(e, file);
        if (!s || !ref) continue;
        const farFile = (await resolveRef({ fs, bundles }, ref)).file ?? (ref.file || undefined);
        const t = farFile ? await sectionAt(fs, farFile, ref.sectionId) : undefined;
        if (edgeConfirmationStatus(e, { s, t: t?.fingerprint }) === "confirmed") {
          out.add(`${file}#${state.id}|${e.type}|${e.to}`);
        }
      }
    }
  }
  return out;
}

/**
 * The status of one exception edge `e` of section `sectionId` in `file`,
 * worked out from both files as they are now (E3a,
 * docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-79df9b7, Entscheid 10).
 * `target_current` is false when the rule cannot be found or is no longer
 * current; its fingerprint then matches no approval (fail-closed).
 */
export async function edgeExceptionStatus(
  fs: FileSystemPort,
  ctx: { bundles: Awaited<ReturnType<typeof loadBundleMap>>; index?: IndexPort | undefined },
  at: { file: string; doc: ParsedDocument; note: NoteState; sectionId: string },
  e: Edge,
): Promise<{ status: ExceptionStatus; target_current: boolean; target_file?: string; target_title?: string }> {
  if (!e.approval) return { status: "legacy", target_current: true };
  const s = fingerprintIn(at.doc, at.note, at.sectionId) ?? "";
  const ref = refOfEdge(e, at.file);
  const farFile = ref
    ? ((await resolveRef({ fs, bundles: ctx.bundles, index: ctx.index }, ref)).file ?? (ref.file || undefined))
    : undefined;
  const t = farFile && ref ? await sectionAt(fs, farFile, ref.sectionId) : undefined;
  return {
    status: exceptionStatus(e.approval, { s, t: t?.fingerprint ?? "" }),
    target_current: t !== undefined && t.validity === "current",
    ...(t ? { target_file: t.file, target_title: t.title } : {}),
  };
}

/** One exception of the project that no longer holds (`list_lapsed_exceptions`). */
export interface LapsedExceptionView {
  /** The section that asked for the exception: open it with «Öffnen». */
  file: string;
  section_id: string;
  title: string;
  /** The exception's bundle path; absent outside every bundle. */
  bundle?: string;
  rel: string;
  /** The rule as stored at the exception (`taflux://bnd_…/sec-…`). */
  target: string;
  /** `lapsed`: a text changed since the approval; `rejected`: refused there. */
  status: "lapsed" | "rejected";
  /** With `rejected`: the reason given there. Who rejected is not named. */
  rejected_note?: string;
  /** The rule's title, only if the asker may read it. */
  target_title?: string;
}

export interface LapsedExceptionsResult {
  items: LapsedExceptionView[];
  /** Every one the asker sees, also those after this page. */
  total: number;
  offset: number;
}

/** The longest page; the editor asks for less. */
export const LAPSED_EXCEPTIONS_MAX = 200;

/**
 * `list_lapsed_exceptions` (E3a,
 * docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-79df9b7, Entscheide 3
 * and 11): the exceptions across bundles, stored in files where the asker
 * holds `confirmer`, that no longer hold — lapsed since a text changed,
 * or rejected. An open request is not listed (Entscheid 3). Built as
 * `list_edge_proposals` (C5).
 *
 * Fail-closed: a file where she may not confirm is not read, and its
 * exceptions are neither shown nor counted. The rule is named by its
 * stored address; its title only if she may read it. A rule that cannot be
 * found or is no longer current is left out: there is nothing to approve
 * again.
 */
export async function listLapsedExceptionsOp(
  fs: FileSystemPort,
  actor: Actor,
  args: {
    /** The bundles the asker may read ('' for files outside every bundle). */
    readable: readonly string[];
    limit?: number;
    offset?: number;
  },
  ctx: { index?: IndexPort | undefined; directory?: Directory | undefined } = {},
): Promise<LapsedExceptionsResult> {
  const bundles = await loadBundleMap(fs);
  const vocab = await loadVocabulary(fs);
  const rights = await actingRights(fs, actor);
  const paths =
    (await ctx.directory?.narrow((store) => store.approvalPaths(args.readable))) ?? (await fs.listFiles("."));

  const items: LapsedExceptionView[] = [];
  for (const file of [...new Set(paths)].sort((a, b) => a.localeCompare(b))) {
    if (!isKnowledgeFile(file)) continue;
    // Checked before the file is read: no confirmer, nothing of it shown.
    if (!rights.mayConfirm(file)) continue;
    const md = await fs.readFile(file);
    if (md === null) continue;
    const doc = parseDocument(md);
    const note = noteStateOf(doc);
    const ownBundle = bundles.bundlePathOf(file);
    for (const sec of listSections(addressableView(doc))) {
      const state = note.sections.find((x) => x.id === sec.id);
      if (!state || (state.validity ?? "current") !== "current") continue;
      for (const e of state.edges ?? []) {
        if (!e.approval || e.state === "removed") continue;
        if (relationRole(vocab, e.type) !== "exception") continue;
        const st = await edgeExceptionStatus(
          fs,
          { bundles, index: ctx.index },
          { file, doc, note, sectionId: sec.id },
          e,
        );
        if (!st.target_current) continue;
        if (st.status !== "lapsed" && st.status !== "rejected") continue;
        const readsRule = st.target_file !== undefined && rights.mayRead(st.target_file);
        items.push({
          file,
          section_id: sec.id,
          title: sec.title,
          ...(ownBundle !== null ? { bundle: ownBundle } : {}),
          rel: e.type,
          target: e.to,
          status: st.status,
          ...(st.status === "rejected" && e.approval.rejected ? { rejected_note: e.approval.rejected.note } : {}),
          ...(readsRule && st.target_title !== undefined ? { target_title: st.target_title } : {}),
        });
      }
    }
  }

  const offset = Math.max(0, Math.floor(args.offset ?? 0));
  const limit = Math.min(LAPSED_EXCEPTIONS_MAX, Math.max(1, Math.floor(args.limit ?? LAPSED_EXCEPTIONS_MAX)));
  return { items: items.slice(offset, offset + limit), total: items.length, offset };
}

/**
 * The block for an exception resolve_contradiction writes (ADR 0047,
 * point 8; ADR 0048, point 4): request and approval by the person who
 * resolves, bound to both texts.
 *
 * With four eyes in the rule's bundle only the request (ADR 0050): she
 * may not approve what she asked for, as on the way over decide_exception
 * (`exception_four_eyes`). The rule
 * holds until someone else approves (`exceptionStatus`: requested).
 */
export function approvalByResolving(
  winner: { file: string; id: string; doc: ParsedDocument; note: NoteState },
  loser: { file: string; id: string; doc: ParsedDocument; note: NoteState },
  opts: { fourEyes: boolean },
): Edge["approval"] {
  const by = verifierActor();
  if (!by) return undefined;
  const s = fingerprintIn(winner.doc, winner.note, winner.id);
  const t = fingerprintIn(loser.doc, loser.note, loser.id);
  if (!s || !t) return undefined;
  const at = nowIso();
  const requested = { by, at, s, t };
  return opts.fourEyes ? { requested } : { requested, approved: { by, at, s, t } };
}
