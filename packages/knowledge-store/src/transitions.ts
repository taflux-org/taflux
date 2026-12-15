import type {
  Actor,
  Curation,
  NoteState,
  ProposedChange,
  SectionState,
  ParsedDocument,
} from "./types.js";
import { WriteRuleError, ReferenceError_ } from "./ports.js";
import { assertSupersededRefExists } from "./guards.js";
import { getSectionState, upsertSectionState } from "./note-state.js";
import { nowIso } from "./runtime.js";

/**
 * State-transition rules (§4).
 *
 * `assertStateTransition` is the single check shared by the human (editor) and
 * the agent path; they differ only in what they may do. The actor is always
 * set server-side (§4.3), never by the client. This is a security boundary.
 */

const CLASSIFICATION_RANK: Record<string, number> = {
  public: 0,
  internal: 1,
  confidential: 2,
  secret: 3,
};

/** Curation ordered by autonomy; higher is more autonomous. */
const CURATION_RANK: Record<Curation, number> = {
  human_only: 0,
  human_on_doubt: 1,
  ai_curated: 2,
};

/**
 * Legality of a validity (axis 1) transition:
 *  - unchanged, current → superseded | retired, superseded → retired: ok
 *  - → current (reactivation) and retired → superseded: human only, since an
 *    agent could otherwise re-serve outdated content
 *  - anything else: rejected
 */
function classifyStatusTransition(
  from: SectionState["validity"],
  to: SectionState["validity"],
): "ok" | "human_only" | "reject" {
  if (from === to) return "ok";
  if (to === "current") return "human_only";
  if (from === "current") {
    return to === "superseded" || to === "retired" ? "ok" : "reject";
  }
  if (from === "superseded" && to === "retired") return "ok";
  if (from === "retired" && to === "superseded") return "human_only";
  return "reject";
}

/**
 * Throws `WriteRuleError` / `ReferenceError_` for an illegal transition.
 * `next` is the complete proposed state (previous state merged with the
 * patch). With `doc`, a `superseded_by` target is checked against the file.
 */
export function assertStateTransition(
  prev: SectionState | undefined,
  next: SectionState,
  actor: Actor,
  doc?: ParsedDocument,
): void {
  // Quarantine first: it is the most important boundary of a blind write.
  assertQuarantineTransition(prev, next, actor);
  assertStatusTransition(prev, next, actor, doc);
  assertClassificationTransition(prev, next, actor);
  assertCurationTransition(prev, next, actor);
}

/**
 * Quarantine (E5-a) rules:
 *
 *  1. No transition may move an existing section into quarantine; otherwise any
 *     write could hide indexed knowledge from every reader. Sections are born
 *     quarantined on the write-only path (no previous state).
 *  2. Only a human may take a section out, via one of three exits: freeing,
 *     committing (a confirmation) or expiry (deletion, outside this check). A
 *     quarantined section cannot be edited while it stays quarantined.
 */
function assertQuarantineTransition(
  prev: SectionState | undefined,
  next: SectionState,
  actor: Actor,
): void {
  const wasQuarantined = prev?.quarantine !== undefined;
  const isQuarantined = next.quarantine !== undefined;

  if (isQuarantined && !wasQuarantined && prev !== undefined) {
    throw new WriteRuleError(
      `a section cannot be moved INTO quarantine by a transition: quarantine is ` +
        `set only on the write-only endpoint, at creation. Quarantining an existing ` +
        `section would hide indexed knowledge from every reader.`,
      { reason: "quarantine_on_transition" },
    );
  }

  if (!wasQuarantined) return;
  if (actor !== "human") {
    throw new WriteRuleError(
      `only a human may take a section out of quarantine — freeing, committing ` +
        `or letting quarantined content into the system is not an agent action ` +
        `(the human must see the blind-written text in the editor first).`,
      { reason: "unquarantine_human_only" },
    );
  }
  if (isQuarantined) {
    throw new WriteRuleError(
      `a quarantined section must be freed or committed before it can be ` +
        `edited; it cannot be changed while it stays quarantined.`,
      { reason: "quarantined_locked" },
    );
  }
}

/**
 * Validity (axis 1), plus the fields tied to it: `superseded_by` for
 * superseded sections and no `retention` on current ones. An agent may only
 * propose retiring or superseding a current section.
 */
function assertStatusTransition(
  prev: SectionState | undefined,
  next: SectionState,
  actor: Actor,
  doc: ParsedDocument | undefined,
): void {
  if (prev) {
    const verdict = classifyStatusTransition(prev.validity, next.validity);
    if (verdict === "reject") {
      throw new WriteRuleError(
        `illegal validity transition "${prev.validity}" → "${next.validity}"`,
        {
          reason: "status_transition_illegal",
          params: {
            fromValue: String(prev.validity),
            toValue: String(next.validity),
          },
        },
      );
    }
    if (verdict === "human_only" && actor !== "human") {
      throw new WriteRuleError(
        `reactivating "${prev.validity}" → "${next.validity}" is human-only: an agent may not re-serve non-current content as current`,
      { reason: "reactivate_human_only", params: { fromValue: String(prev.validity), toValue: String(next.validity) } },
    );
    }
    if (
      actor === "agent" &&
      prev.validity === "current" &&
      (next.validity === "superseded" || next.validity === "retired")
    ) {
      throw new WriteRuleError(
        `the agent may not reinterpret a "current" section as "${next.validity}" — it may only propose that transition`,
      { reason: "validity_propose_only", params: { toValue: String(next.validity) } },
    );
    }
  }

  if (next.validity === "superseded") {
    if (!next.superseded_by) {
      throw new WriteRuleError(
        `validity "superseded" requires "superseded_by" pointing at an existing section`,
        { reason: "superseded_needs_target" },
      );
    }
    if (doc) assertSupersededRefExists(doc, next);
  }

  if (next.validity !== "superseded" && next.superseded_by !== undefined) {
    throw new WriteRuleError(
      `superseded_by is only allowed on a superseded section (validity is "${next.validity}")`,
      { reason: "superseded_needs_target" },
    );
  }

  if (next.validity === "current" && next.retention !== undefined) {
    throw new WriteRuleError(
      `retention must be absent when validity is "current" (got "${next.retention}")`,
      {
        reason: "retention_while_current",
        params: { retentionValue: String(next.retention) },
      },
    );
  }
}

/**
 * Classification (axis 0):
 *
 *  - Lowering is human-only and cannot even be proposed: it is the only change
 *    that moves content into cloud reach.
 *  - An agent never writes a level directly. `applyStateChange` turns a raise
 *    into a proposal and keeps the stored level, so reaching this point with an
 *    agent-changed level means that conversion is missing.
 *  - An agent write never clears `classification_confirmed_at`, a person's
 *    judgement.
 *  - A new level must not keep the old confirmation stamp; it must be renewed
 *    or dropped.
 */
function assertClassificationTransition(
  prev: SectionState | undefined,
  next: SectionState,
  actor: Actor,
): void {
  const levelChanged =
    prev?.classification !== undefined &&
    next.classification !== undefined &&
    next.classification !== prev.classification;

  if (levelChanged) {
    const lowering =
      // biome-ignore lint/style/noNonNullAssertion: levelChanged holds only if prev and both levels are set (above), and each of the four levels has a rank.
      CLASSIFICATION_RANK[next.classification!]! <
      // biome-ignore lint/style/noNonNullAssertion: levelChanged holds only if prev and both levels are set (above), and each of the four levels has a rank.
      CLASSIFICATION_RANK[prev!.classification!]!;
    if (lowering && actor !== "human") {
      throw new WriteRuleError(
        // biome-ignore lint/style/noNonNullAssertion: inside levelChanged, which holds only if prev is set.
        `lowering classification "${prev!.classification}" → "${next.classification}" is human-only — and it is not proposable either: it is the only operation that moves content INTO cloud reach, and a wish in a queue holds nothing shut while it waits`,
      // biome-ignore lint/style/noNonNullAssertion: inside levelChanged, which holds only if prev is set.
      { reason: "classification_lower_human_only", params: { fromValue: String(prev!.classification), toValue: String(next.classification) } },
    );
    }
    if (actor !== "human") {
      throw new WriteRuleError(
        // biome-ignore lint/style/noNonNullAssertion: inside levelChanged, which holds only if prev is set.
        `the agent may not write classification "${prev!.classification}" → "${next.classification}" directly — a raise is recorded as a proposal and folded fail-closed until a human answers it`,
      // biome-ignore lint/style/noNonNullAssertion: inside levelChanged, which holds only if prev is set.
      { reason: "classification_raise_proposal", params: { fromValue: String(prev!.classification), toValue: String(next.classification) } },
    );
    }
  }

  if (
    actor !== "human" &&
    prev?.classification_confirmed_at !== undefined &&
    next.classification_confirmed_at === undefined
  ) {
    throw new WriteRuleError(
      `an agent write may not clear classification_confirmed_at: it records a PERSON's judgement about the level, and the machine has no way to reach that judgement`,
      { reason: "classification_confirmed_clear" },
    );
  }

  if (
    levelChanged &&
    next.classification_confirmed_at !== undefined &&
    // biome-ignore lint/style/noNonNullAssertion: inside levelChanged, which holds only if prev is set.
    next.classification_confirmed_at === prev!.classification_confirmed_at
  ) {
    throw new WriteRuleError(
      // biome-ignore lint/style/noNonNullAssertion: inside levelChanged, which holds only if prev is set.
      `changing classification "${prev!.classification}" → "${next.classification}" ` +
        `must renew or drop classification_confirmed_at: the stamp that is there ` +
        `attested to the old level`,
      {
        reason: "classification_needs_renewal",
        params: {
          // biome-ignore lint/style/noNonNullAssertion: inside levelChanged, which holds only if prev is set.
          fromValue: String(prev!.classification),
          toValue: String(next.classification),
        },
      },
    );
  }
}

/** Curation (axis 5): only a human may move toward more autonomy. */
function assertCurationTransition(
  prev: SectionState | undefined,
  next: SectionState,
  actor: Actor,
): void {
  if (
    prev?.curation === undefined ||
    next.curation === undefined ||
    next.curation === prev.curation
  ) {
    return;
  }
  const towardAutonomy =
    CURATION_RANK[next.curation] > CURATION_RANK[prev.curation];
  if (towardAutonomy && actor !== "human") {
    throw new WriteRuleError(
      `the agent may not move curation toward autonomy ("${prev.curation}" → "${next.curation}") — only a human may, bounded by curation_cap`,
      { reason: "curation_toward_autonomy", params: { fromValue: String(prev.curation), toValue: String(next.curation) } },
    );
  }
}

export interface StateChangeOptions {
  /** Ceiling for curation autonomy (from file, bundle or type). */
  curationCap?: Curation;
  /** The parsed document, to validate `superseded_by` against real ids. */
  doc?: ParsedDocument;
  /** Why an agent asks; stored on the resulting proposal. Ignored for humans. */
  reason?: string;
  /** Injectable clock for tests. */
  now?: () => string;
}

/**
 * A raise of the level the server proposes on its own behalf (ADR 0048,
 * point 6: a lower-classified section supersedes or refines a higher one).
 * The stored level stays a person's, as with an agent's raise; the pending
 * raise already applies fail-closed. A raise that is not higher than the
 * stored level is no question: the state comes back unchanged.
 */
export function proposeClassificationRaise(
  state: SectionState,
  to: string,
  reason: string,
  at: string,
): SectionState {
  if ((CLASSIFICATION_RANK[to] ?? -1) <= (CLASSIFICATION_RANK[state.classification] ?? -1)) {
    return state;
  }
  const pending = (state.proposed_changes ?? []).find((p) => p.key === "classification");
  if (pending && (CLASSIFICATION_RANK[pending.to] ?? -1) >= (CLASSIFICATION_RANK[to] ?? -1)) {
    return state;
  }
  return {
    ...state,
    proposed_changes: withProposal(state.proposed_changes, {
      key: "classification",
      from: state.classification,
      to,
      reason,
      at,
    }),
  };
}

/**
 * Adds a proposal, replacing an earlier one for the same axis: one open
 * question per axis, since only the newest matters.
 */
function withProposal(
  existing: readonly ProposedChange[] | undefined,
  proposal: ProposedChange,
): ProposedChange[] {
  return [...(existing ?? []).filter((p) => p.key !== proposal.key), proposal];
}

/**
 * Patch keys `applyStateChange` refuses from every actor. They record a human
 * act or a server run and are written only by dedicated server paths
 * (ADR 0068, point 16): `verified` by `confirm_section` and internal runs,
 * `reopened` by the review runs, `frame`/`ai_review` by milestone 6,
 * `quarantine` only at a blind write's creation, `previous` only by an agent
 * body write, `last_change` by the write path on every change of content
 * (ADR 0019). `edges` go through set_relation/delete_relation, which also
 * reopen both ends.
 *
 * This list sits in front of the transition check, not inside it, so a new
 * path into `applyStateChange` meets it before anything else
 * (docs/arbeitsweise.md#tfx-277dd97: a rule belongs in front of the gate it
 * guards).
 */
export const SERVER_ONLY_KEYS = [
  "id",
  "verified",
  "reopened",
  "frame",
  "ai_review",
  "quarantine",
  "previous",
  "last_change",
  "edges",
  // ADR 0048: written by settle_relation only.
  "rejected_edges",
] as const;

/**
 * Validates and applies a governance-axis patch to one section. Pure: returns
 * a new note state. The patch is merged over the previous state, adjusted by
 * the rules below, and then checked with `assertStateTransition`. The section
 * must have a state line already (every section gets one at creation).
 */
export function applyStateChange(
  note: NoteState,
  id: string,
  patch: Partial<SectionState>,
  actor: Actor,
  opts: StateChangeOptions = {},
): NoteState {
  const prev = getSectionState(note, id);
  if (!prev) {
    throw new WriteRuleError(
      `section "${id}" has no state line; every section gets one when it is created`,
      { reason: "section_without_state", params: { section: id } },
    );
  }
  const now = opts.now ?? nowIso;

  for (const key of SERVER_ONLY_KEYS) {
    // `in`, not `!== undefined`: a key present with the value undefined would
    // still overwrite the stored value in the merge below (and clear a
    // quarantine without anyone choosing an exit).
    if (key in patch) {
      throw new WriteRuleError(
        `${key} is written only by the server's own paths, never by a state patch` +
          (key === "verified"
            ? ` — a confirmation is confirm_section, an app-only act`
            : key === "edges"
              ? ` — use set_relation / delete_relation`
              : ``),
        { reason: "server_only_field", params: { key } },
      );
    }
  }

  const next: SectionState = { ...prev, ...patch, id };

  // Reactivation drops the fields that only describe a retired or superseded
  // section; `retention` is not even allowed on a current one.
  if (patch.validity === "current" && prev.validity !== "current") {
    delete next.retention;
    delete next.superseded_by;
  }
  // Leaving `superseded` drops the pointer.
  if (
    patch.validity !== undefined &&
    patch.validity !== "superseded" &&
    patch.superseded_by === undefined
  ) {
    delete next.superseded_by;
  }

  // An agent raising the level only proposes it; the stored level stays a
  // person's. The pending raise already applies fail-closed (see
  // `admissionInputFor`), so nothing is exposed meanwhile. Lowering is refused
  // outright in `assertStateTransition`.
  const agentRaise =
    actor !== "human" &&
    patch.classification !== undefined &&
    patch.classification !== prev.classification &&
    (CLASSIFICATION_RANK[patch.classification] ?? -1) >
      (CLASSIFICATION_RANK[prev.classification] ?? -1);
  if (agentRaise) {
    next.classification = prev.classification;
    next.proposed_changes = withProposal(prev.proposed_changes, {
      key: "classification",
      from: prev.classification,
      // biome-ignore lint/style/noNonNullAssertion: agentRaise holds only if patch.classification is set.
      to: patch.classification!,
      ...(opts.reason === undefined ? {} : { reason: opts.reason }),
      at: now(),
    });
  }

  // A human setting or confirming the level answers any pending level
  // question; otherwise the section would stay folded out of the filtering
  // spaces.
  if (
    actor === "human" &&
    (patch.classification !== undefined ||
      patch.classification_confirmed_at !== undefined)
  ) {
    const rest = (next.proposed_changes ?? []).filter(
      (p) => p.key !== "classification",
    );
    if (rest.length) next.proposed_changes = rest;
    else delete next.proposed_changes;
  }

  // A human giving a section a level it did not carry before has decided that
  // level, so the confirmation stamp is renewed. Excluded: an agent raise (the
  // stored level did not change). Re-confirming an unchanged level is
  // `confirm_section`'s job.
  const levelDecided =
    !agentRaise &&
    patch.classification !== undefined &&
    next.classification !== prev.classification;
  if (levelDecided && patch.classification_confirmed_at === undefined) {
    if (actor === "human") {
      // Instants are to the second (§2.4). A level decided in the same second
      // as the previous stamp would get the same value, and the renewal rule
      // below would read it as "kept the old stamp". The new stamp is
      // therefore at least one second after the old one.
      const fresh = now();
      const old = prev.classification_confirmed_at;
      next.classification_confirmed_at =
        old !== undefined &&
        new Date(fresh).getTime() <= new Date(old).getTime()
          ? new Date(new Date(old).getTime() + 1000)
              .toISOString()
              .replace(/\.\d{3}Z$/, "Z")
          : fresh;
    } else {
      // Unreachable today; fail-closed if an agent path to it is ever added.
      delete next.classification_confirmed_at;
    }
  }

  // `classification_confirmed_at` records a person's act (§E1). Checked
  // against the patch, not the result, because the renewal above also
  // changes it.
  if (patch.classification_confirmed_at !== undefined && actor !== "human") {
    throw new WriteRuleError(
      `classification_confirmed_at is human-only: it records that a PERSON ` +
        `reviewed the level, and a machine writing it would make the record ` +
        `mean nothing`,
      { reason: "classification_confirmed_human_only" },
    );
  }

  if (
    opts.curationCap &&
    next.curation &&
    CURATION_RANK[next.curation] > CURATION_RANK[opts.curationCap]
  ) {
    throw new WriteRuleError(
      `curation "${next.curation}" exceeds the curation_cap ceiling "${opts.curationCap}"`,
      {
        reason: "curation_over_cap",
        params: {
          curationValue: String(next.curation),
          capValue: String(opts.curationCap),
        },
      },
    );
  }

  assertStateTransition(prev, next, actor, opts.doc);

  // Without a document, at least the pointer itself is required.
  if (next.validity === "superseded" && !next.superseded_by) {
    throw new ReferenceError_(
      `validity "superseded" requires "superseded_by"`,
      {
        reason: "superseded_needs_target",
      },
    );
  }

  return upsertSectionState(note, next);
}
