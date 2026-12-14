import { isHumanActor } from "./derive.js";
import { WriteRuleError } from "./ports.js";
import type {
  ApprovalStamp,
  Edge,
  NoteState,
  RejectedEdge,
  RelationRole,
  Vocabulary,
} from "./types.js";
import { relationRole } from "./vocabulary.js";

/**
 * An edge is a proposal until a person decides it, and a person's
 * confirmation holds for exactly the two texts she saw (ADR 0048;
 * docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-421d5af).
 */

/**
 * - 0: no role, or the role `related` (e.g. «betrifft», ADR 0086): a
 *   proposal only widens the search; it may stay a proposal, and a
 *   confirmation of a section settles it on the way. `related` says
 *   nothing about which text holds, like a type without a role.
 * - 1: `refinement`, `supersedes`: they say how two rules hold together.
 * - 2: `contradiction`, `parallel`, `exception`: a disagreement and how it
 *   was decided.
 *
 * Classes 1 and 2 are confirmed only on purpose, never on the way.
 */
export type EdgeClass = 0 | 1 | 2;

export function edgeClassOfRole(role: RelationRole | undefined): EdgeClass {
  if (role === undefined || role === "related") return 0;
  if (role === "refinement" || role === "supersedes") return 1;
  return 2;
}

export function edgeClass(vocab: Vocabulary, type: string): EdgeClass {
  return edgeClassOfRole(relationRole(vocab, type));
}

/**
 * The roles whose confirmation carries a `confirmation` block. An
 * exception carries `approval` instead (ADR 0047), which already binds it
 * to both texts.
 */
const BOUND_ROLES: ReadonlySet<RelationRole> = new Set<RelationRole>([
  "refinement",
  "supersedes",
  "contradiction",
  "parallel",
]);

export function bindsConfirmation(vocab: Vocabulary, type: string): boolean {
  const role = relationRole(vocab, type);
  return role !== undefined && BOUND_ROLES.has(role);
}

/**
 * - `open`: a proposal, or an agent's wish to remove a confirmed edge;
 * - `confirmed`: confirmed by a person for exactly these two texts;
 * - `lapsed`: confirmed, but one of the two texts has changed since; the
 *   edge works as before and waits for a person again;
 * - `legacy`: confirmed without a block (no role, an exception, written
 *   before ADR 0048, or without a known person): it holds.
 */
export type EdgeConfirmationStatus = "open" | "confirmed" | "lapsed" | "legacy";

/**
 * The status of an edge from its state, its block and the current
 * fingerprints of both texts (`sectionFingerprint`; owner `s`, target
 * `t`). Worked out when read, never stored. Fail-closed: a missing
 * fingerprint matches nothing, so the confirmation counts as lapsed.
 */
export function edgeConfirmationStatus(
  edge: Pick<Edge, "state" | "confirmation">,
  current: { s: string | undefined; t: string | undefined },
): EdgeConfirmationStatus {
  if (edge.state === "proposed" || edge.state === "removed") return "open";
  const c = edge.confirmation;
  if (!c) return "legacy";
  return current.s !== undefined &&
    current.t !== undefined &&
    c.s === current.s &&
    c.t === current.t
    ? "confirmed"
    : "lapsed";
}

/**
 * Whether a person rejected this edge for exactly these two texts: then
 * an agent may not propose it again (ADR 0048, point 5).
 */
export function rejectedFor(
  rejected: readonly RejectedEdge[] | undefined,
  type: string,
  to: string,
  current: { s: string | undefined; t: string | undefined },
): RejectedEdge | undefined {
  if (current.s === undefined || current.t === undefined) return undefined;
  return (rejected ?? []).find(
    (r) => r.type === type && r.to === to && r.s === current.s && r.t === current.t,
  );
}

const STAMP_BY = /^human:\S+$/;
const STAMP_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const FINGERPRINT = /^sha256:[0-9a-f]{64}$/;

function formError(file: string, section: string, what: string): WriteRuleError {
  return new WriteRuleError(`relations: ${file}#${section}: ${what}`, {
    reason: "edge_judgement_form",
    params: { section, what },
  });
}

function stampWellFormed(st: unknown, keys: readonly string[]): boolean {
  if (!st || typeof st !== "object" || Array.isArray(st)) return false;
  const o = st as Record<string, unknown>;
  if (Object.keys(o).some((k) => !keys.includes(k))) return false;
  return (
    STAMP_BY.test(String(o["by"])) &&
    STAMP_AT.test(String(o["at"])) &&
    FINGERPRINT.test(String(o["s"])) &&
    FINGERPRINT.test(String(o["t"]))
  );
}

/**
 * Commit gate, stage 3 (ADR 0048): a `confirmation` stands only on an edge
 * whose role binds one and that is not a proposal; each stamp names a
 * person (`human:`), an ISO time and both fingerprints, nothing else. A
 * rejected edge names its type and target and is stamped the same way.
 */
export function assertEdgeJudgementForm(file: string, note: NoteState, vocab: Vocabulary): void {
  for (const s of note.sections) {
    for (const e of s.edges ?? []) {
      if (e.confirmation === undefined) continue;
      if (!bindsConfirmation(vocab, e.type)) {
        throw formError(file, s.id, `"${e.type}" carries a confirmation, but its role binds none`);
      }
      if (e.state === "proposed") {
        throw formError(file, s.id, `the proposal "${e.type}" → ${e.to} carries a confirmation`);
      }
      if (!stampWellFormed(e.confirmation, ["by", "at", "s", "t"])) {
        throw formError(file, s.id, `the confirmation of "${e.type}" → ${e.to} is malformed`);
      }
    }
    if (s.rejected_edges === undefined) continue;
    if (!Array.isArray(s.rejected_edges)) {
      throw formError(file, s.id, "rejected_edges is not a list");
    }
    for (const r of s.rejected_edges) {
      const o = r as unknown as Record<string, unknown>;
      if (
        !o ||
        typeof o !== "object" ||
        typeof o["type"] !== "string" ||
        o["type"] === "" ||
        typeof o["to"] !== "string" ||
        o["to"] === "" ||
        !stampWellFormed(
          { by: o["by"], at: o["at"], s: o["s"], t: o["t"] },
          ["by", "at", "s", "t"],
        ) ||
        Object.keys(o).some((k) => !["type", "to", "by", "at", "s", "t"].includes(k))
      ) {
        throw formError(file, s.id, "a rejected edge is malformed");
      }
    }
  }
}

const stampOf = (st: Pick<ApprovalStamp, "by" | "at" | "s" | "t">): string =>
  JSON.stringify([st.by, st.at, st.s, st.t]);

/** Every confirmation and rejection stamp in these notes. */
function stampsIn(notes: readonly (NoteState | null | undefined)[]): {
  confirmations: Set<string>;
  rejections: Set<string>;
} {
  const confirmations = new Set<string>();
  const rejections = new Set<string>();
  for (const n of notes) {
    for (const s of n?.sections ?? []) {
      for (const e of s.edges ?? []) if (e.confirmation) confirmations.add(stampOf(e.confirmation));
      for (const r of s.rejected_edges ?? []) rejections.add(stampOf(r));
    }
  }
  return { confirmations, rejections };
}

const keyOf = (sectionId: string, e: Pick<Edge, "type" | "to">): string =>
  `${sectionId}\u0000${e.type}\u0000${e.to}`;

export interface EdgeJudgementWho {
  actor: string;
  /** settle_relation or resolve_contradiction: the only paths that judge an edge (ADR 0048). */
  settling?: boolean;
  /** With `settling`: the person of the call, `human:<id>`. */
  settler?: string;
  /**
   * Notes whose stamps this write copies (supersede_note: the old note;
   * a move: the note before). A stamp found there is carried, not new.
   */
  carried?: readonly NoteState[];
}

/**
 * Commit gate, stage 7 (ADR 0048): a new confirmation or rejection stamp is
 * written only by a judging path (`settling`), only for a person, and only
 * in that person's name. A stamp already in the note before, or in a note
 * this write copies, is carried and may stand anywhere (a move rewrites the
 * target, a supersession the section id; the fingerprints stay). Removing
 * the block of an edge that stays confirmed is refused too: the edge would
 * then count as confirmed for good (`legacy`). Removing a rejection is
 * allowed to every path: it only lets an agent propose again.
 */
export function assertEdgeJudgementAuthorship(
  file: string,
  previous: NoteState | null,
  next: NoteState,
  who: EdgeJudgementWho,
): void {
  const before = stampsIn([previous, ...(who.carried ?? [])]);
  const judging = who.settling === true && who.actor === "human";
  const check = (section: string, by: string, isNew: boolean, what: string): void => {
    if (!isNew) return;
    if (!judging) {
      throw new WriteRuleError(
        `authorship: ${file}#${section}: ${what} is written only by ` +
          `settle_relation or resolve_contradiction, by a person.`,
        { reason: "authorship_edge_judgement", params: { file, section } },
      );
    }
    if (!isHumanActor(by) || by !== who.settler) {
      throw new WriteRuleError(
        `authorship: ${file}#${section}: ${what} may name only the person of ` +
          `this write (${who.settler ?? "none"}).`,
        { reason: "authorship_edge_judgement", params: { file, section } },
      );
    }
  };
  const blocked = new Set<string>();
  for (const s of previous?.sections ?? []) {
    for (const e of s.edges ?? []) if (e.confirmation) blocked.add(keyOf(s.id, e));
  }
  for (const s of next.sections) {
    for (const e of s.edges ?? []) {
      if (e.confirmation) {
        check(s.id, e.confirmation.by, !before.confirmations.has(stampOf(e.confirmation)), "the confirmation of an edge");
      } else if (e.state === "confirmed" && blocked.has(keyOf(s.id, e)) && !judging) {
        throw new WriteRuleError(
          `authorship: ${file}#${s.id}: the confirmation of "${e.type}" → ${e.to} ` +
            `was removed while the edge stays confirmed.`,
          { reason: "authorship_edge_judgement", params: { file, section: s.id } },
        );
      }
    }
    for (const r of s.rejected_edges ?? []) {
      check(s.id, r.by, !before.rejections.has(stampOf(r)), "a rejected edge");
    }
  }
}
