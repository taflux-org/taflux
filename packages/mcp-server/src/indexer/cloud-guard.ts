import {
  CLASSIFICATION_ORDER,
  type IndexEntry,
  type TrustSpace,
} from "@taflux/knowledge-store";

/**
 * Absicherung 1 (decided 2026-11-19, built 2026-11-20; docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-191c58d): a second check, written apart from the
 * first, right before a row goes into the database of a filtering trust
 * space.
 *
 * WHY: the first filter (`entriesForNote` with the space, which uses
 * `spaceAdmits`) decides what a filtering space may hold. A mistake there
 * would put a secret section into the database the cloud reads (leak L1).
 * With this check a mistake would have to sit in both places at once.
 *
 * Deliberately NOT calling `spaceAdmits`, `isFilteringSpace` or
 * `classificationRank`: written again from the rule, so that a fault in
 * those functions cannot pass through here as well. The only thing shared
 * is the order of the levels (data, not logic).
 *
 * The rule, as the user decided it (2026-11-19): the level is confirmed by
 * a human; the level is at most the space's ceiling; and — in place of
 * «bundle in the trust space», which taflux has no notion of (a trust space
 * names a ceiling, not bundles; finding 2026-11-20) — a human confirmed the
 * text the row carries (`trust_admits_cloud`), the second rule every
 * filtering space applies.
 *
 * Returns why a row must not go in, or `null` when it may. Fail-closed: an
 * unknown or missing level, a space with an unreadable ceiling, refuse.
 */
export function cloudRowRefusal(
  space: TrustSpace,
  row: Pick<
    IndexEntry,
    "classification" | "classification_confirmed" | "trust_admits_cloud"
  >,
): string | null {
  const order: readonly string[] = CLASSIFICATION_ORDER;
  const ceiling = order.indexOf(space.max_classification);
  if (ceiling < 0) return "the space's ceiling is unreadable";
  // The most closed space holds everything; nothing to check here.
  if (ceiling === order.length - 1) return null;
  const level = order.indexOf(String(row.classification));
  if (level < 0) return `unknown level "${String(row.classification)}"`;
  if (level > ceiling) {
    return `level ${String(row.classification)} above the ceiling ${space.max_classification}`;
  }
  if (row.classification_confirmed !== true) {
    return "level not confirmed by a human";
  }
  if (row.trust_admits_cloud !== true) {
    return "text not confirmed by a human";
  }
  return null;
}

/** Whether `space` filters at all, by the same independent reading. */
export function guardFilters(space: TrustSpace): boolean {
  const order: readonly string[] = CLASSIFICATION_ORDER;
  const ceiling = order.indexOf(space.max_classification);
  // An unreadable ceiling counts as filtering: the check then refuses all.
  return ceiling < 0 || ceiling < order.length - 1;
}
