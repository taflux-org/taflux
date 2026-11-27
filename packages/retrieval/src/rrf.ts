/**
 * Reciprocal Rank Fusion (§5.6). BM25 and cosine scores are not comparable, so
 * the rank lists are fused instead:
 *
 *   score(key) = 1/(k + rank_fts) + 1/(k + rank_vec),  k = 60
 *
 * A key in only one list gets only that term, so keys ranked high by both arms
 * rise to the top.
 */

export const RRF_K = 60;

export interface RankedList {
  /** Keys in rank order, best first. */
  keys: string[];
}

export function reciprocalRankFusion(
  lists: RankedList[],
  k: number = RRF_K,
): Map<string, number> {
  const scores = new Map<string, number>();
  for (const list of lists) {
    list.keys.forEach((key, rank) => {
      const contribution = 1 / (k + rank);
      scores.set(key, (scores.get(key) ?? 0) + contribution);
    });
  }
  return scores;
}

/** Sort keys by fused score, descending; ties broken by key for determinism. */
export function fuseAndRank(
  lists: RankedList[],
  k: number = RRF_K,
): { key: string; score: number }[] {
  const scores = reciprocalRankFusion(lists, k);
  return [...scores.entries()]
    .map(([key, score]) => ({ key, score }))
    .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
}
