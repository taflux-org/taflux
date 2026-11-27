import { isHumanActor } from "./derive.js";
import { WriteRuleError } from "./ports.js";
import type {
  ApprovalStamp,
  Edge,
  EdgeApproval,
  NoteState,
  RejectionStamp,
  Vocabulary,
} from "./types.js";
import { termForRole } from "./vocabulary.js";

/**
 * An exception across bundles: request in the project, approval by whoever
 * may confirm where the rule lives, both bound to the fingerprints of the
 * two texts (ADR 0047; docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-0c417e1).
 */

/**
 * - `requested`: asked for, not (yet) approved; the rule holds.
 * - `approved`: approved for exactly these two texts; the exception holds.
 * - `lapsed`: approved, but one of the two texts has changed since; the
 *   rule holds until someone approves again.
 * - `rejected`: the last decision was a rejection; the rule holds.
 * - `legacy`: an exception without an approval block — within a bundle
 *   (ADR 0018), or across bundles from before ADR 0047 (point 8): it holds.
 */
export type ExceptionStatus = "requested" | "approved" | "lapsed" | "rejected" | "legacy";

/** Whether an exception with this status holds (wins over its rule). */
export function exceptionHolds(status: ExceptionStatus): boolean {
  return status === "approved" || status === "legacy";
}

/**
 * The status of an exception from its approval block and the current
 * fingerprints of both texts. Worked out when read, never stored (as the
 * trust of a section). Whether both sections are current is the caller's:
 * an archived section takes no part in precedence anyway.
 *
 * Fail-closed: an approval and a rejection at the same instant count as a
 * rejection; an approval block without a request or an approval is a
 * request (the rule holds).
 */
export function exceptionStatus(
  approval:
    | {
        requested?: unknown;
        approved?: { at: string; s: string; t: string };
        rejected?: { at: string };
      }
    | undefined,
  current: { s: string; t: string },
): ExceptionStatus {
  if (!approval) return "legacy";
  const { approved, rejected } = approval;
  if (approved && (!rejected || approved.at > rejected.at)) {
    return approved.s === current.s && approved.t === current.t ? "approved" : "lapsed";
  }
  if (rejected) return "rejected";
  return "requested";
}

/**
 * The block as the search index and the directory store it (ADR 0047;
 * docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-79df9b7, Entscheid 1):
 * only what `exceptionStatus` needs, times and fingerprints, never who
 * asked or decided. Canonical JSON in a fixed key order, so two passes over
 * the same file give the same text (the consistency check compares it).
 * `null` without a block.
 */
export function indexedApproval(approval: EdgeApproval | undefined): string | null {
  if (!approval) return null;
  const stamp = (st: ApprovalStamp | undefined) =>
    st ? { at: st.at, s: st.s, t: st.t } : undefined;
  const out: Record<string, unknown> = {};
  const requested = stamp(approval.requested);
  const approved = stamp(approval.approved);
  if (requested) out["requested"] = requested;
  if (approved) out["approved"] = approved;
  if (approval.rejected) out["rejected"] = { at: approval.rejected.at };
  return JSON.stringify(out);
}

/**
 * The status from the stored form and the two fingerprints the index holds
 * for the edge's ends (S, the owner; T, the target). Without a block:
 * `legacy` (it holds). A form that does not parse counts as a request:
 * the rule holds (fail-closed).
 */
export function exceptionStatusIndexed(
  stored: string | null | undefined,
  current: { s: string | null | undefined; t: string | null | undefined },
): ExceptionStatus {
  if (stored === null || stored === undefined || stored === "") return "legacy";
  let a: { approved?: { at: string; s: string; t: string }; rejected?: { at: string } };
  try {
    a = JSON.parse(stored) as typeof a;
  } catch {
    return "requested";
  }
  if (!a || typeof a !== "object") return "requested";
  return exceptionStatus(a, { s: current.s ?? "", t: current.t ?? "" });
}

const STAMP_BY = /^human:\S+$/;
const STAMP_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const FINGERPRINT = /^sha256:[0-9a-f]{64}$/;

function formError(file: string, section: string, what: string): WriteRuleError {
  return new WriteRuleError(
    `relations: ${file}#${section}: the approval of an exception ${what}`,
    { reason: "approval_form", params: { section, what } },
  );
}

/**
 * Commit gate, stage 3 (ADR 0047): an approval block stands only on an
 * edge whose relation has the role `exception`, its entries are those of
 * `EdgeApproval`, each by a person (`human:`), with an ISO time, and the
 * request and approval with both fingerprints; a rejection with its
 * reason. The keys themselves are checked by the canonical header
 * (stage 5).
 */
export function assertApprovalForm(file: string, note: NoteState, vocab: Vocabulary): void {
  const exception = termForRole(vocab, "exception");
  for (const s of note.sections) {
    for (const e of s.edges ?? []) {
      if (e.approval === undefined) continue;
      if (e.type !== exception) {
        throw formError(file, s.id, `stands on "${e.type}", which is no exception`);
      }
      const a = e.approval as unknown;
      if (!a || typeof a !== "object" || Array.isArray(a)) {
        throw formError(file, s.id, "is not a map");
      }
      const { requested, approved, rejected } = e.approval;
      if (!requested && !approved && !rejected) {
        throw formError(file, s.id, "is empty");
      }
      for (const [k, st] of [
        ["requested", requested],
        ["approved", approved],
      ] as const) {
        if (st === undefined) continue;
        if (
          typeof st !== "object" ||
          !STAMP_BY.test(String(st.by)) ||
          !STAMP_AT.test(String(st.at)) ||
          !FINGERPRINT.test(String(st.s)) ||
          !FINGERPRINT.test(String(st.t)) ||
          "note" in st
        ) {
          throw formError(file, s.id, `has a malformed "${k}"`);
        }
      }
      if (rejected !== undefined) {
        if (
          typeof rejected !== "object" ||
          !STAMP_BY.test(String(rejected.by)) ||
          !STAMP_AT.test(String(rejected.at)) ||
          typeof rejected.note !== "string" ||
          rejected.note.trim() === "" ||
          "s" in rejected ||
          "t" in rejected
        ) {
          throw formError(file, s.id, `has a malformed "rejected"`);
        }
      }
    }
  }
}

const keyOf = (sectionId: string, e: Pick<Edge, "type" | "to">): string =>
  `${sectionId}\u0000${e.type}\u0000${e.to}`;

const stampKey = (st: ApprovalStamp | RejectionStamp | undefined): string =>
  st === undefined ? "" : JSON.stringify(st);

/**
 * The approval entries this write adds or changes, compared with the
 * header before it: `[section, entry]` each. An edge removed with its
 * block is no change here (the project withdraws its request by removing
 * the edge, ADR 0047); a block that loses an entry while its edge stays
 * is one ("removed").
 */
export function approvalChanges(
  previous: NoteState | null,
  next: NoteState,
): { section: string; entry: "requested" | "approved" | "rejected"; stamp?: ApprovalStamp | RejectionStamp }[] {
  const before = new Map<string, EdgeApproval | undefined>();
  for (const s of previous?.sections ?? []) {
    for (const e of s.edges ?? []) before.set(keyOf(s.id, e), e.approval);
  }
  const out: ReturnType<typeof approvalChanges> = [];
  for (const s of next.sections) {
    for (const e of s.edges ?? []) {
      const old = before.get(keyOf(s.id, e));
      for (const entry of ["requested", "approved", "rejected"] as const) {
        const now = e.approval?.[entry];
        if (stampKey(now) !== stampKey(old?.[entry])) {
          out.push({ section: s.id, entry, ...(now ? { stamp: now } : {}) });
        }
      }
    }
  }
  return out;
}

/**
 * Commit gate, stage 7 (ADR 0047): an approval entry is added or changed
 * only by the server's approval paths (`approving`), only for a person,
 * and only in that person's name (`approver`, `human:<id>` as in a
 * confirmation, also with `git_author: role`; signed in, or the single
 * person, ADR 0016). Without it any write that rewrites the
 * header — a note change, an agent's write — could carry an approval
 * nobody gave, and the exception would win over a rule its owners never
 * saw. Fail-closed: an entry removed while its edge stays is refused too.
 */
export function assertApprovalAuthorship(
  file: string,
  previous: NoteState | null,
  next: NoteState,
  who: {
    actor: string;
    approving?: boolean;
    approver?: string;
    /** Notes whose stamps this write copies (ADR 0048: a move, a supersession). */
    carried?: readonly NoteState[];
  },
): void {
  // A stamp found before, in this note or in one the write copies, is
  // carried, not written (2026-11-27, ADR 0048). Until then a move of a
  // rule rewrote the target of an exception in another file, and a
  // supersession copied the exception into a new file: both looked like a
  // new approval and were refused.
  const carried = approvalStampsIn([previous, ...(who.carried ?? [])]);
  for (const c of approvalChanges(previous, next)) {
    if (c.stamp && carried.has(JSON.stringify(c.stamp))) continue;
    if (!(who.approving && who.actor === "human")) {
      throw new WriteRuleError(
        `authorship: ${file}#${c.section}: the approval of an exception ` +
          `("${c.entry}") is written only by request_exception, ` +
          `decide_exception or resolve_contradiction, by a person.`,
        { reason: "authorship_approval", params: { file, section: c.section } },
      );
    }
    if (!c.stamp || !isHumanActor(c.stamp.by) || c.stamp.by !== who.approver) {
      throw new WriteRuleError(
        `authorship: ${file}#${c.section}: "${c.entry}" may name only the ` +
          `person of this write (${who.approver ?? "none"}).`,
        { reason: "authorship_approval", params: { file, section: c.section } },
      );
    }
  }
}

/** Every stamp of every approval block in these notes, as canonical JSON. */
export function approvalStampsIn(notes: readonly (NoteState | null | undefined)[]): Set<string> {
  const out = new Set<string>();
  for (const n of notes) {
    for (const s of n?.sections ?? []) {
      for (const e of s.edges ?? []) {
        for (const st of [e.approval?.requested, e.approval?.approved, e.approval?.rejected]) {
          if (st) out.add(JSON.stringify(st));
        }
      }
    }
  }
  return out;
}
