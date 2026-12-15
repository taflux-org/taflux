import type { Actor, ParsedDocument, SectionState } from "./types.js";
import { WriteRuleError, ReferenceError_ } from "./ports.js";
import { sectionExists } from "./markdown.js";

/** Ordered severity of classifications; higher index = more restrictive. */
const CLASSIFICATION_RANK: Record<string, number> = {
  public: 0,
  internal: 1,
  confidential: 2,
  secret: 3,
};

/**
 * Enforces the create rules (§2.4):
 *  - no `verified` and no `classification_confirmed_at`: a new section is
 *    never born confirmed (trust is derived from `verified`, so this is the
 *    whole of the former "trust must be unconfirmed")
 *  - curation must be "human_only" (unreviewed content is not machine-maintained)
 *  - validity "current" ⇒ no retention
 *  - validity "superseded" ⇒ superseded_by is required
 *
 * A missing retention on non-current content is allowed (§9.3 only requires
 * the two cases above).
 */
export function assertCreateInvariants(state: SectionState): void {
  if ((state.verified?.length ?? 0) > 0) {
    throw new WriteRuleError(
      `on create, a section carries no \`verified\` entry: nothing is born confirmed`,
      { reason: "create_verified" },
    );
  }
  if (state.classification_confirmed_at !== undefined) {
    throw new WriteRuleError(
      `on create, classification_confirmed_at must be absent: new knowledge is reviewed before it reaches a filtering space`,
      { reason: "create_classification_confirmed" },
    );
  }
  if (state.curation !== "human_only") {
    throw new WriteRuleError(
      `on create, curation must be "human_only" (got "${state.curation}"): a never-reviewed section is never machine-maintainable`,
      { reason: "create_curation", params: { curationValue: String(state.curation) } },
    );
  }
  if (state.validity === "current" && state.retention !== undefined) {
    throw new WriteRuleError(
      `retention must be absent when validity is "current" (got retention="${state.retention}")`,
      {
        reason: "retention_while_current",
        params: { retentionValue: String(state.retention) },
      },
    );
  }
  if (state.validity === "superseded" && !state.superseded_by) {
    throw new WriteRuleError(
      `validity "superseded" requires a "superseded_by" pointing to an existing section`,
      { reason: "superseded_needs_target" },
    );
  }
}

/**
 * Guards agent-driven state changes. Forbids:
 *  - lowering classification (a human act)
 *  - adding a `verified` entry (a confirmation is a human act)
 *  - validity current → superseded | retired (an agent may only propose it)
 */
export function assertNoForbiddenAgentTransition(
  prev: SectionState | undefined,
  next: SectionState,
): void {
  if ((next.verified?.length ?? 0) > (prev?.verified?.length ?? 0)) {
    throw new WriteRuleError(
      `the agent may never add a verified entry — human confirmation is not an agent action`,
      { reason: "verified_agent" },
    );
  }

  if (!prev) return;

  const lowersClassification =
    prev.classification !== undefined &&
    next.classification !== undefined &&
    // biome-ignore lint/style/noNonNullAssertion: both levels are checked to be set just before, and each of the four levels has a rank.
    CLASSIFICATION_RANK[next.classification]! <
      // biome-ignore lint/style/noNonNullAssertion: both levels are checked to be set just before, and each of the four levels has a rank.
      CLASSIFICATION_RANK[prev.classification]!;
  if (lowersClassification) {
    throw new WriteRuleError(
      `the agent may not lower classification from "${prev.classification}" to "${next.classification}": raising is allowed, lowering is a human, logged act`,
      { reason: "classification_lower_human_only", params: { fromValue: String(prev.classification), toValue: String(next.classification) } },
    );
  }
  if (
    prev.validity === "current" &&
    (next.validity === "superseded" || next.validity === "retired")
  ) {
    throw new WriteRuleError(
      `the agent may not reinterpret a "current" section to "${next.validity}" — it may only propose that transition`,
      { reason: "validity_propose_only", params: { toValue: String(next.validity) } },
    );
  }
}

/**
 * A superseded section's `superseded_by` must exist in the same document. The
 * cross-file form `bnd_…:sec-…` is accepted here and resolved by the caller
 * that has the tree (the library sees one file).
 */
export function assertSupersededRefExists(
  doc: ParsedDocument,
  state: SectionState,
): void {
  if (state.validity !== "superseded") return;
  if (!state.superseded_by) {
    throw new WriteRuleError(`validity "superseded" requires "superseded_by"`, {
      reason: "superseded_needs_target",
    });
  }
  if (/^bnd_[0-9a-f]+:sec-[0-9a-f]+$/.test(state.superseded_by)) return;
  if (!sectionExists(doc, state.superseded_by)) {
    throw new ReferenceError_(
      `superseded_by "${state.superseded_by}" does not point to an existing section in this file`,
      {
        reason: "superseded_target_missing",
        params: { target: String(state.superseded_by) },
      },
    );
  }
}

/** Ids of sections whose `superseded_by` points at `id`. */
export function findIncomingReferences(
  sections: SectionState[],
  id: string,
): string[] {
  return sections.filter((s) => s.superseded_by === id).map((s) => s.id);
}

/**
 * Whether the actor may rewrite the section body (axis 5, `curation`). An
 * agent may not touch `human_only` text; it can propose a new section and
 * suggest superseding this one instead.
 */
export function assertActorMayWriteBody(
  file: string,
  sectionId: string,
  state: SectionState | undefined,
  actor: Actor,
): void {
  if (actor === "human") return;
  const curation = state?.curation;
  if (curation === undefined || curation === "human_only") {
    const implicit =
      curation === undefined
        ? " (no curation set, which means human_only)"
        : "";
    throw new WriteRuleError(
      `curation: ${file}#${sectionId} is maintained by humans${implicit}` +
        `, so an agent may not rewrite its body. Write a new section and propose ` +
        `that this one be superseded, or ask a human to loosen curation.`,
      { reason: "curation_human_body", params: { section: sectionId, file } },
    );
  }
}

/**
 * The phrase that unlocks a reset. Shared by the server (which requires it)
 * and the editor (which enables its button only for it).
 */
export const RESET_CONFIRMATION = "DELETE ALL KNOWLEDGE";
