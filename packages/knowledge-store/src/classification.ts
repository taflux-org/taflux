import type { Classification } from "./types.js";

/**
 * The classification scale: how much protection a section needs. The order
 * is declared here once; every rank of a level is its place in this list.
 * Two copies of the order could drift apart, and then one check would count
 * a change as lowering that another lets pass.
 */

/** The scale, most open first. */
export const CLASSIFICATION_ORDER: readonly Classification[] = [
  "public",
  "internal",
  "confidential",
  "secret",
] as const;

/** The top of the scale. A space admitting this one filters nothing. */
export const TOP_CLASSIFICATION: Classification = "secret";

/**
 * Rank on the scale, or `undefined` for an unknown level, which callers must
 * treat fail-closed (never as 0).
 */
export function classificationRank(value: unknown): number | undefined {
  const i = CLASSIFICATION_ORDER.indexOf(value as Classification);
  return i < 0 ? undefined : i;
}

export function isClassification(value: unknown): value is Classification {
  return classificationRank(value) !== undefined;
}

/**
 * Whether `to` is a more open level than `from`. False when either level is
 * unknown: an unknown level counts neither as lower nor as higher. The commit
 * gate refuses an unknown level on every write (gate.ts).
 */
export function isLowerClassification(to: unknown, from: unknown): boolean {
  const a = classificationRank(to);
  const b = classificationRank(from);
  return a !== undefined && b !== undefined && a < b;
}
