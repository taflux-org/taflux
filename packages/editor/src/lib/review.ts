import type { ReviewItem } from "./adapter.js";

/**
 * The categories of review work, and which one a queue row belongs to
 * (editor-ux-konzept-18, E-UX2).
 *
 * Categories differ in cost: a machine's question needs a decision but no
 * reading, a never-read section a full read, an outdated confirmation a
 * re-read, an old confirmation a glance.
 *
 * Rows are grouped by document, because reviewers need a document's sections
 * together to spot contradictions. The category is shown as each row's
 * subline, orders the documents, and is a filter (`reason:` / `prüfgrund:`).
 */
export type Category =
  "contradiction" | "asked" | "never" | "outdated" | "stale" | "withdrawn";

/**
 * Display order and urgency rank. An open contradiction comes first: until
 * it is resolved, neither side can be confirmed, and an agent finding both
 * is told only that the question is open (docs/entwurf/vorrang.md). Then a pending
 * question: until it is answered, the section is held out of every
 * filtering space.
 */
export const CATEGORIES: readonly Category[] = [
  "contradiction",
  "asked",
  "never",
  "outdated",
  "stale",
  "withdrawn",
];

export function categoryRank(c: Category): number {
  return CATEGORIES.indexOf(c);
}

/**
 * The category of a queue row. When several apply, a pending question wins,
 * then evidence about the text (outdated) beats evidence about the calendar
 * (stale).
 */
export function categoryOf(item: ReviewItem): Category {
  if ((item.proposed_changes ?? []).length > 0) return "asked";
  if (item.confirmation_outdated) return "outdated";
  if (!item.last_reviewed) return "never";
  if (item.trust === "unconfirmed") return "withdrawn";
  return "stale";
}

/** Today minus three months as `yyyy-mm-dd`; a starting point the reviewer can change. */
export function defaultCutoff(now: Date = new Date()): string {
  const d = new Date(now.getTime());
  d.setUTCMonth(d.getUTCMonth() - 3);
  return d.toISOString().slice(0, 10);
}
