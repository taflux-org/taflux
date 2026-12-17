/**
 * Vector helpers shared by both index implementations: the shortened
 * ("coarse") vector for the first search pass and the exact re-scoring of
 * its candidates with the full vector.
 *
 * Why two passes (docs/entwurf/datenbank-und-skalierung.md):
 * Qwen3-Embedding-4B writes 2560 numbers per section. Searching all of them
 * costs memory and time on every request — in SQLite, which compares the
 * request with every stored vector, linearly. The model is trained so that
 * the first numbers already form a usable embedding (MRL), so the search
 * index holds only the first 256; the full vector re-scores the few hundred
 * candidates that pass. Skipping the second pass would hand a coarser order
 * to the fusion (RRF), and with it to "touched" (`classify`, the omission
 * count), which reads ranks.
 */

/** Scales a vector to length 1; the zero vector stays zero. */
export function normalize(vec: ArrayLike<number>): number[] {
  let norm = 0;
  // biome-ignore lint/style/noNonNullAssertion: i < vec.length; a hot loop, so no copy of the vector to iterate.
  for (let i = 0; i < vec.length; i++) norm += vec[i]! * vec[i]!;
  norm = Math.sqrt(norm);
  const out = new Array<number>(vec.length);
  // biome-ignore lint/style/noNonNullAssertion: i < vec.length; a hot loop, so no copy of the vector to iterate.
  for (let i = 0; i < vec.length; i++) out[i] = norm === 0 ? 0 : vec[i]! / norm;
  return out;
}

/**
 * The first `dimension` numbers, normalized again. Re-normalizing matters
 * where an index compares raw numbers; for cosine it changes nothing, and
 * doing it always keeps the stored vectors comparable under either measure.
 */
export function coarseOf(vec: ArrayLike<number>, dimension: number): number[] {
  const head = Array.prototype.slice.call(vec, 0, dimension) as number[];
  return normalize(head);
}

/** Cosine similarity; 0 when either side is the zero vector. */
export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    // biome-ignore lint/style/noNonNullAssertion: i < n, the shorter length of a and b; a hot loop, so no copy to iterate.
    dot += a[i]! * b[i]!;
    // biome-ignore lint/style/noNonNullAssertion: i < n, the shorter length of a and b; a hot loop, so no copy to iterate.
    na += a[i]! * a[i]!;
    // biome-ignore lint/style/noNonNullAssertion: i < n, the shorter length of a and b; a hot loop, so no copy to iterate.
    nb += b[i]! * b[i]!;
  }
  if (na === 0 || nb === 0) return 0;
  return dot / Math.sqrt(na * nb);
}

/**
 * How an index splits a vector. `coarse` equals `full` when the embedder
 * cannot be shortened or no shorter size was asked for; then there is one
 * pass and nothing to re-score.
 */
export interface VectorLayout {
  full: number;
  coarse: number;
  /** Candidates of the coarse pass per wanted result, before re-scoring. */
  oversample: number;
}

/** Default: a shortened search vector four times oversampled. */
export const DEFAULT_OVERSAMPLE = 4;

/**
 * The layout for an embedder and a requested coarse size. A request the
 * embedder cannot honour (no MRL, or not shorter than the full vector) falls
 * back to the full vector — loudly for the impossible case: asking a
 * non-MRL model for 256 numbers is a configuration error, not a preference.
 */
export function vectorLayout(
  embedder: { dimension: number; truncatable?: boolean | undefined },
  coarse: number | undefined,
  oversample = DEFAULT_OVERSAMPLE,
): VectorLayout {
  const full = embedder.dimension;
  if (coarse === undefined || coarse >= full) {
    return { full, coarse: full, oversample };
  }
  if (!embedder.truncatable) {
    throw new Error(
      `A coarse vector of ${coarse} needs an embedder trained for it (MRL); ` +
        "this one is not. Remove TAFLUX_VECTOR_COARSE_DIMENSION or switch the embedder.",
    );
  }
  if (!Number.isInteger(coarse) || coarse < 32) {
    throw new Error(`Coarse vector size must be an integer ≥ 32, got ${coarse}`);
  }
  if (!Number.isInteger(oversample) || oversample < 1) {
    throw new Error(`Oversampling must be an integer ≥ 1, got ${oversample}`);
  }
  return { full, coarse, oversample };
}

/** Whether the layout has a second, exact pass. */
export function isTwoPass(layout: VectorLayout): boolean {
  return layout.coarse < layout.full;
}

/**
 * Re-orders coarse candidates by the cosine of their full vectors, best
 * first, and keeps `limit`. Ties keep the coarse order (stable sort), so a
 * one-pass layout returns its input unchanged.
 */
export function rescore<T>(
  candidates: readonly T[],
  query: ArrayLike<number>,
  fullOf: (c: T) => ArrayLike<number> | undefined,
  limit: number,
): T[] {
  const scored = candidates.map((c, i) => {
    const v = fullOf(c);
    return { c, i, s: v ? cosine(query, v) : -Infinity };
  });
  scored.sort((x, y) => y.s - x.s || x.i - y.i);
  return scored.slice(0, limit).map((x) => x.c);
}
