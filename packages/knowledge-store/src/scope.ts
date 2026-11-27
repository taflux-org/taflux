import type { BundleMap } from "./bundles.js";
import type { RuleScope } from "./types.js";

/**
 * Where a section's rule holds (ADR 0036): its bundle's `scope`, else
 * `shared` (also for a file in no bundle).
 *
 * Since 2026-11-27 (ADR 0049, point 2) only the bundle decides. Until then
 * a section's own `scope` came first; no use case was known, no data used
 * it, and it could be set but never removed again. A file that still has
 * one loads; the value has no effect.
 */
export function ruleScopeOf(bundles: BundleMap, file: string): RuleScope {
  return bundles.bundleOf(file)?.scope ?? "shared";
}

/**
 * Whether a contradiction between two sections counts as one (ADR 0036).
 * Not when both rules hold only in their own bundle and the bundles
 * differ: two projects may each have their binding style guide, and that
 * the two disagree is no conflict. taflux reads such an edge as «both
 * hold, each where it is meant to» (the role `parallel`): it blocks no
 * confirmation and gives no precedence.
 *
 * Every other pair counts, in doubt too: an unknown bundle on either side
 * is not «a different bundle» (`undefined !== undefined` is false, and an
 * unknown side has no scope `local` of its own). Fail-closed: a contradiction that is not one costs a resolution; a
 * real one taken for none lets two texts be confirmed that cannot both be
 * right.
 */
export function contradictionInForce(
  a: { bundleId: string | undefined; scope: RuleScope },
  b: { bundleId: string | undefined; scope: RuleScope },
): boolean {
  const separate =
    a.bundleId !== undefined && b.bundleId !== undefined && a.bundleId !== b.bundleId;
  return !(separate && a.scope === "local" && b.scope === "local");
}

/**
 * Whether a contradiction blocks the confirmation of `self` (ADR 0049,
 * point 1, 2026-11-27). It does wherever it counts (`contradictionInForce`),
 * with one exception: a rule that holds beyond its bundle (`shared`) is not
 * blocked by a rule of another bundle that holds only there (`local`). The
 * project's rule holds only in the project, so the disagreement exists only
 * there; the project's side stays blocked. Until 2026-11-27 such a
 * contradiction blocked both sides (docs/entwurf/vorrang.md, Entscheid 1),
 * and whoever kept a project could hold up a company rule until someone
 * who reads both resolved it.
 *
 * Fail-closed as `contradictionInForce`: an unknown bundle on either side
 * is not «another bundle», and such a pair blocks both.
 */
export function contradictionBlocks(
  self: { bundleId: string | undefined; scope: RuleScope },
  other: { bundleId: string | undefined; scope: RuleScope },
): boolean {
  if (!contradictionInForce(self, other)) return false;
  const separate =
    self.bundleId !== undefined && other.bundleId !== undefined && self.bundleId !== other.bundleId;
  return !(separate && self.scope === "shared" && other.scope === "local");
}
