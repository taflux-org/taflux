import {
  WriteRuleError,
  contradictionInForce,
  ruleScopeOf,
  type Actor,
  type BundleMap,
  type FileSystemPort,
  type RelationRole,
} from "@taflux/knowledge-store";

import { actingRights } from "./acting-rights.js";

/**
 * Which edges may arise at all (docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-4062a47,
 * Teil D, decided 2026-11-26). Two guards, each its own step BEFORE the
 * write, so that a test reaches each one alone (arbeitsweise, Umgang mit
 * Tests). `set_relation` calls both; the hint after `create_section`
 * (`staleness_proposal`) asks `scopeAdmits` too, so it never suggests an
 * edge the next call refuses.
 *
 * Both refuse with a reason and a sentence saying what to do instead. They
 * never drop an edge silently: an agent that believes an edge was written
 * would try again.
 */

/**
 * The roles that say something about where a rule holds. A contradiction
 * has its own refusal since ADR 0036 (`contradiction_between_local`).
 */
const SCOPED_ROLES: ReadonlySet<RelationRole> = new Set<RelationRole>([
  "exception",
  "refinement",
  "supersedes",
]);

/**
 * One end of an edge, for the guards by scope: its file decides, through
 * its bundle (ADR 0049, point 2). Until 2026-11-27 also the section's own
 * `scope`, which came first.
 */
export interface ScopeEnd {
  file: string;
}

/**
 * D1: between two sections in different bundles that both hold only in
 * their own bundle (`scope: local`), no edge whose role speaks about
 * validity: an exception to, a refinement of, or a replacement for a rule
 * that does not hold here means nothing. The same test as for a
 * contradiction (`contradictionInForce`, ADR 0036). An edge without a role
 * says nothing about validity and is always admitted.
 */
export function scopeAdmits(
  bundles: BundleMap,
  role: RelationRole | undefined,
  owner: ScopeEnd,
  target: ScopeEnd,
): boolean {
  if (role === undefined || !SCOPED_ROLES.has(role)) return true;
  return contradictionInForce(
    {
      bundleId: bundles.bundleOf(owner.file)?.bundle_id,
      scope: ruleScopeOf(bundles, owner.file),
    },
    {
      bundleId: bundles.bundleOf(target.file)?.bundle_id,
      scope: ruleScopeOf(bundles, target.file),
    },
  );
}

export function assertScopeAdmits(
  bundles: BundleMap,
  rel: string,
  role: RelationRole | undefined,
  owner: ScopeEnd & { sectionId: string },
  target: ScopeEnd & { sectionId: string },
): void {
  if (scopeAdmits(bundles, role, owner, target)) return;
  const other = `${target.file}#${target.sectionId}`;
  throw new WriteRuleError(
    `${owner.file}#${owner.sectionId} and ${other} each hold only in their own ` +
      `bundle (scope local), so "${rel}" between them means nothing: neither ` +
      `rule holds where the other does. Leave them unconnected, or use a ` +
      `relation without a role. If one is meant to hold beyond its bundle, a ` +
      `person sets its scope to shared first.`,
    { reason: "relation_between_local", params: { rel, other } },
  );
}

/**
 * The same test when a contradiction is resolved as an exception or a
 * supersession (2026-11-27, Block 4, point 1). A contradiction between two
 * such sections arose before ADR 0036 (set_relation refuses new ones);
 * turning it into an exception or a replacement would write an edge that
 * means nothing, as above. Its own step before the write, so a test
 * reaches it alone (docs/arbeitsweise.md#tfx-277dd97). Its own reason
 * (`resolve_between_local`): the text names the two outcomes that fit,
 * both hold, each for itself (`parallel`), or the contradiction was wrong
 * (`drop`); D1's text («leave them unconnected») does not fit here.
 * `list_relations` offers neither outcome for such a pair.
 */
export function assertResolveScopeAdmits(
  bundles: BundleMap,
  rel: string,
  role: "exception" | "supersedes",
  self: ScopeEnd & { sectionId: string },
  other: ScopeEnd & { sectionId: string },
): void {
  if (scopeAdmits(bundles, role, self, other)) return;
  const far = `${other.file}#${other.sectionId}`;
  throw new WriteRuleError(
    `${self.file}#${self.sectionId} and ${far} each hold only in their own ` +
      `bundle (scope local), so resolving their contradiction as "${rel}" ` +
      `means nothing: neither rule holds where the other does. Resolve it as ` +
      `parallel (both hold, each where it is meant to) or drop it (the ` +
      `contradiction was wrong). If one is meant to hold beyond its bundle, ` +
      `a person sets its scope to shared first.`,
    { reason: "resolve_between_local", params: { rel, other: far } },
  );
}

/**
 * D2: an agent proposes an edge only where the person it acts for could
 * confirm it, that is where she holds `confirmer` at the edge's owner.
 * That she reads the target is checked at the tool boundary already
 * (ADR 0010). So every proposal has, when it arises, at least one person
 * who can settle it. Only the owner's side is checked: the edge is stored
 * there, and its reverse is a name, not a second edge (ADR 0044).
 *
 * Without sign-in there are no roles (ADR 0014, point 7), and a person's
 * own edges are handled by C3 (relations.ts): neither is refused here.
 */
export async function proposerMayConfirm(
  fs: FileSystemPort,
  actor: Actor,
  file: string,
): Promise<boolean> {
  if (actor === "human") return true;
  const rights = await actingRights(fs, actor);
  return !rights.person || rights.mayConfirm(file);
}

export async function assertProposerMayConfirm(
  fs: FileSystemPort,
  actor: Actor,
  file: string,
): Promise<void> {
  if (await proposerMayConfirm(fs, actor, file)) return;
  throw new WriteRuleError(
    `the person you act for may not confirm in the bundle of "${file}", so ` +
      `nobody you know of could settle this proposal there. Name the ` +
      `connection in the text instead, or ask a person who may confirm there.`,
    { reason: "relation_unconfirmable", params: { file } },
  );
}

/**
 * ADR 0048, point 7 (docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-421d5af):
 * against ticking off. A person who decides a proposal reads a claim, not
 * two texts without a question: an agent says why for an edge that
 * speaks about how two rules hold together.
 */
const NOTE_ROLES: ReadonlySet<RelationRole> = new Set<RelationRole>([
  "contradiction",
  "refinement",
  "supersedes",
]);

export function assertAgentGivesReason(
  actor: Actor,
  rel: string,
  role: RelationRole | undefined,
  note: string | undefined,
): void {
  if (actor === "human" || role === undefined || !NOTE_ROLES.has(role)) return;
  if (note !== undefined && note.trim() !== "") return;
  throw new WriteRuleError(
    `"${rel}" says how two rules hold together; give the reason in one line ` +
      `(note), the person who decides reads it.`,
    { reason: "relation_note_required", params: { rel } },
  );
}

/**
 * ADR 0048, point 7: at most this many proposals wait at one section. A
 * further proposal of an agent is refused, so a list a person works through
 * stays short enough to read.
 */
export const OPEN_PROPOSALS_MAX = 5;

export function assertProposalRoom(
  actor: Actor,
  edges: readonly { state?: string }[] | undefined,
): void {
  if (actor === "human") return;
  const open = (edges ?? []).filter((e) => e.state === "proposed").length;
  if (open < OPEN_PROPOSALS_MAX) return;
  throw new WriteRuleError(
    `${open} proposals already wait at this section; at most ` +
      `${OPEN_PROPOSALS_MAX}. Wait until a person has decided them.`,
    { reason: "relation_proposals_capped", params: { max: String(OPEN_PROPOSALS_MAX) } },
  );
}

/**
 * ADR 0048, point 5: a proposal a person rejected for exactly these two
 * texts is not proposed again by an agent. A person may set it anyway.
 */
export function assertNotRejected(
  actor: Actor,
  rejected: boolean,
  rel: string,
  to: string,
): void {
  if (actor === "human" || !rejected) return;
  throw new WriteRuleError(
    `a person rejected "${rel}" → ${to} for these two texts; it is not ` +
      `proposed again until one of them changes.`,
    { reason: "relation_rejected", params: { rel, target: to } },
  );
}
