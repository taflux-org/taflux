import type {
  Actor,
  Edge,
  NoteState,
  ParsedDocument,
  ReopenReason,
  SectionState,
  Vocabulary,
} from "./types.js";
import { WriteRuleError } from "./ports.js";
import { isoSeconds } from "./runtime.js";
import { getSectionState, upsertSectionState } from "./note-state.js";
import { assertStateTransition } from "./transitions.js";
import { anchorHash, deriveSection, reviewIntervalOf } from "./derive.js";
import { settleEdgesOnReview, type Ref } from "./relations.js";
import { headerOf } from "./header.js";
import { assertActor } from "./bundles.js";

/**
 * The writes to trust-bearing fields (docs/entwurf/okf-nativ.md#tfx-97255df). None of them goes
 * through `applyStateChange`, which refuses these fields from every actor:
 * each is a dedicated act with its own preconditions, so a new state patch
 * path can never reach them by accident.
 *
 *  - `confirmSection`: the app-only human confirmation (appends a `human:`
 *    entry for the current text);
 *  - `leaveQuarantine`: the "free" exit (no confirmation);
 *  - `appendProcessVerification`: internal runs (renewal, M6), `process:`;
 *  - `reopenSection` / `reopenDue`: the review runs set `reopened`.
 *
 * Actor columns stay two (`human`, `agent`;
 * docs/arbeitsweise.md#tfx-4f13e81): internal runs
 * are not a third actor of `assertStateTransition` — they never pass through
 * it, and the gate's authorship stage tells them apart by the `internalRun`
 * flag the server sets.
 */

function requireState(note: NoteState, id: string): SectionState {
  const s = getSectionState(note, id);
  if (!s) {
    throw new WriteRuleError(`section "${id}" has no state line`, {
      reason: "section_without_state",
      params: { section: id },
    });
  }
  return s;
}

export interface ConfirmOptions {
  /** The `human:<id>` actor the confirmation is attributed to. */
  by: string;
  at: string;
  /** The section body the person saw (B is computed from it). */
  body: string;
  /**
   * The classification the person saw. Only when it equals the stored level
   * is `classification_confirmed_at` set: the stamp attests to a level, and a
   * person who saw a different one did not attest to this one.
   */
  seenClassification?: string;
  /** Whether a far end of an edge is confirmed (to settle proposals). */
  isConfirmed?: (ref: Ref) => boolean;
  selfFile?: string;
  /**
   * Which of the section's edges the confirmation settles on the way
   * (ADR 0048, point 3: only edges without a role). Without it: all.
   */
  settlesEdge?: (e: Edge) => boolean;
}

/**
 * `confirm_section` (app-only): appends `{ by: human:…, at, hash: B }`;
 * stamps the level when the person saw it; drops answered proposals; settles
 * the section's edges; releases a quarantined section ("commit" exit).
 *
 * `reopened` is left as it is: it stays as history in the field until a new
 * one comes, and the new entry is newer than it, so it no longer counts.
 */
export function confirmSection(
  note: NoteState,
  id: string,
  actor: Actor,
  opts: ConfirmOptions,
): NoteState {
  if (actor !== "human") {
    throw new WriteRuleError(
      "confirm_section is human-only: it records that a PERSON reviewed the " +
        "text, and a machine writing it would make the record mean nothing",
      { reason: "confirm_human_only" },
    );
  }
  if (!opts.by.startsWith("human:")) {
    throw new WriteRuleError(
      `a confirmation is attributed to a human: actor (got "${opts.by}")`,
      { reason: "confirm_actor_not_human", params: { actor: opts.by } },
    );
  }
  assertActor(opts.by);
  const prev = requireState(note, id);
  const next: SectionState = { ...prev };
  // Stamps have second precision, and §3.2 counts a confirmation only when it
  // is strictly later than `reopened.at`. A section reopened and confirmed in
  // the same second (a new edge, then the review) would stay reopened;
  // the confirmation is the later act, so it is stamped at least 1 s after.
  let at = opts.at;
  if (prev.reopened && at <= prev.reopened.at) {
    at = isoSeconds(new Date(new Date(prev.reopened.at).getTime() + 1000));
  }
  next.verified = [
    ...(prev.verified ?? []),
    // Link addresses left out (anchorHash): a move of a linked note must
    // not undo the review of this text (2026-11-09).
    { by: opts.by, at, hash: anchorHash(opts.body) },
  ];
  const levelSeen =
    opts.seenClassification !== undefined &&
    opts.seenClassification === prev.classification;
  if (levelSeen) {
    next.classification_confirmed_at = at;
  }
  // Answered proposals: those already applied, and — when the level was
  // confirmed as seen — the open level question (the person answered it).
  const rest = (prev.proposed_changes ?? []).filter((p) => {
    if (p.key === "classification" && levelSeen) return false;
    const current = (prev as unknown as Record<string, unknown>)[p.key];
    return current !== p.to;
  });
  if (rest.length > 0) next.proposed_changes = rest;
  else delete next.proposed_changes;
  // Confirming is the review of the edges too.
  if (prev.edges) {
    const settled = settleEdgesOnReview(
      prev.edges,
      opts.selfFile ?? "",
      opts.isConfirmed ?? (() => false),
      opts.settlesEdge,
    );
    if (settled) next.edges = settled;
    else delete next.edges;
  }
  // The person compared the old and the new text: nothing left to compare.
  delete next.previous;
  // Imported text stops being "unread bulk" once a person confirmed it.
  delete next.origin;
  // The "commit" exit of quarantine.
  delete next.quarantine;
  assertStateTransition(prev, next, actor);
  return upsertSectionState(note, next);
}

/**
 * The "free" exit of quarantine (Befreien ≠ Bestätigen): the section enters
 * the normal review cycle, unconfirmed. Human-only.
 */
export function leaveQuarantine(
  note: NoteState,
  id: string,
  actor: Actor,
): NoteState {
  const prev = requireState(note, id);
  if (prev.quarantine === undefined) {
    throw new WriteRuleError(`section "${id}" is not in quarantine`, {
      reason: "not_quarantined",
      params: { file: "", section: id },
    });
  }
  const next: SectionState = { ...prev };
  delete next.quarantine;
  assertStateTransition(prev, next, actor);
  return upsertSectionState(note, next);
}

/**
 * An internal run vouches for the current text without a person
 * (`process:<id>`): renewal (M6, `process:taflux-renewal`) or a machine
 * check. OKF reads it as *machine-confirmed*. Never a human entry.
 */
export function appendProcessVerification(
  note: NoteState,
  id: string,
  args: { by: string; at: string; body: string },
): NoteState {
  if (!args.by.startsWith("process:")) {
    throw new WriteRuleError(
      `an internal run writes process: entries only (got "${args.by}")`,
      { reason: "run_actor_process", params: { actor: args.by } },
    );
  }
  assertActor(args.by);
  const prev = requireState(note, id);
  return upsertSectionState(note, {
    ...prev,
    verified: [
      ...(prev.verified ?? []),
      { by: args.by, at: args.at, hash: anchorHash(args.body) },
    ],
  });
}

/**
 * Reopens a section for review. A commit of its own: the downgrade stays a
 * visible event (§3.2). Only a confirmed or machine-confirmed section can be
 * reopened; reopening an unconfirmed one would add noise without effect.
 */
export function reopenSection(
  note: NoteState,
  id: string,
  args: { at: string; reason: ReopenReason; body: string; by?: string },
): { note: NoteState; reopened: boolean } {
  const prev = requireState(note, id);
  const d = deriveSection(prev, args.body);
  if (d.okf === "unverified") return { note, reopened: false };
  // The mirror of the rule in confirmSection: a reopening counts only when it
  // is strictly later than the last confirmation. A confirmation may stand a
  // second ahead of the clock (it was stamped after an earlier reopening in
  // the same second); a reopening in that second would be ignored in
  // silence, so it is stamped at least 1 s after the confirmation.
  let at = args.at;
  const last = (prev.verified ?? []).reduce(
    (m, v) => (v.at > m ? v.at : m),
    "",
  );
  if (last && at <= last) {
    at = isoSeconds(new Date(new Date(last).getTime() + 1000));
  }
  return {
    note: upsertSectionState(note, {
      ...prev,
      reopened: {
        at,
        reason: args.reason,
        ...(args.by !== undefined ? { by: args.by } : {}),
      },
    }),
    reopened: true,
  };
}

/** One section the rolling cycle found overdue. */
export interface DueSection {
  file: string;
  id: string;
  stale_after: string;
}

/** Per bundle: what the rolling cycle found and did there. */
export interface DueBundle {
  /** The bundle's path; "" for files outside every bundle. */
  bundle: string;
  /**
   * Sections the cycle reopened earlier and nobody has confirmed since
   * (`reopened.reason: interval`, not confirmed for the current text).
   */
  open: number;
  /** Overdue and still confirmed: what the cycle could reopen. */
  due: number;
  /** Reopened by this run. */
  selected: number;
}

/**
 * The rolling review cycle (§3.2): which sections are overdue at `now`, and
 * which of them this run reopens.
 *
 * `cap` is the upper bound of the OPEN cycle backlog per bundle (decided
 * 2026-11-19, docs/entwurf/pruefzyklus-und-indextakt.md#tfx-def55e5): a run reopens,
 * oldest `stale_after` first, only as many as keep each bundle at or below
 * `cap` sections that the cycle reopened and nobody has confirmed since.
 * Until 2026-11-19 `cap` was the number per run, whatever was still open:
 * run daily without anyone reviewing, the cycle would have emptied the
 * cloud index bit by bit — the very failure the concept's feedback rule is
 * there to prevent. Per bundle, because each bundle has its own confirmers
 * (ADR 0014): a team that does not review pauses its own cycle, not every
 * other team's. Only what the cycle opened counts: new and imported
 * sections tie the cycle to writing, not to reviewing.
 *
 * Pure: returns the selection; the caller writes one commit per file.
 */
export function selectDue(
  notes: readonly { file: string; doc: ParsedDocument; note: NoteState }[],
  now: string,
  cap: number,
  vocab?: Vocabulary,
  /** The bundle a file lies in; without it, all files count as one. */
  bundleOf: (file: string) => string = () => "",
): { due: DueSection[]; selected: DueSection[]; bundles: DueBundle[] } {
  const due: DueSection[] = [];
  const open = new Map<string, number>();
  const nowMs = new Date(now).getTime();
  for (const n of notes) {
    const type = headerOf(n.doc).type;
    const bundle = bundleOf(n.file);
    const bodies = new Map(n.doc.sections.map((s) => [s.id, s.body] as const));
    for (const s of n.note.sections) {
      if (s.validity === "retired") continue;
      const d = deriveSection(
        s,
        bodies.get(s.id) ?? "",
        reviewIntervalOf(s, n.note, vocab, type),
      );
      if (s.reopened?.reason === "interval" && d.trust !== "confirmed") {
        open.set(bundle, (open.get(bundle) ?? 0) + 1);
        continue;
      }
      if (!d.stale_after || d.okf === "unverified") continue;
      if (new Date(d.stale_after).getTime() <= nowMs) {
        due.push({ file: n.file, id: s.id, stale_after: d.stale_after });
      }
    }
  }
  due.sort(
    (a, b) =>
      a.stale_after.localeCompare(b.stale_after) ||
      a.file.localeCompare(b.file) ||
      a.id.localeCompare(b.id),
  );
  const room = Math.max(0, cap);
  const taken = new Map<string, number>();
  const dueIn = new Map<string, number>();
  const selected: DueSection[] = [];
  for (const d of due) {
    const bundle = bundleOf(d.file);
    dueIn.set(bundle, (dueIn.get(bundle) ?? 0) + 1);
    const t = taken.get(bundle) ?? 0;
    if ((open.get(bundle) ?? 0) + t < room) {
      selected.push(d);
      taken.set(bundle, t + 1);
    }
  }
  const names = new Set([...open.keys(), ...dueIn.keys()]);
  const bundles = [...names].sort().map((bundle) => ({
    bundle,
    open: open.get(bundle) ?? 0,
    due: dueIn.get(bundle) ?? 0,
    selected: taken.get(bundle) ?? 0,
  }));
  return { due, selected, bundles };
}
