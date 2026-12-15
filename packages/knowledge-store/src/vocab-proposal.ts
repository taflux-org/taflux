import type { Vocabulary, VocabularyKind } from "./types.js";
import type { EmbedderPort } from "./index-port.js";
import {
  canonicalizeTerm,
  describeTerm,
  embeddableText,
  termsOf,
} from "./vocabulary.js";

/**
 * Vocabulary near-miss detection (§M3). A new term is never added silently,
 * so one idea does not end up under two words: similar curated terms are shown
 * to a human, who can add the term anyway, use an existing one, or add it as a
 * synonym.
 *
 *  - Only neighbours above a threshold are shown, so adding a genuinely new
 *    term stays one click.
 *  - Similarity uses the embedder when reachable and always a character-trigram
 *    score, so curation also works offline.
 */

/** Below this similarity a neighbour is not worth showing to a human. */
export const NEAR_MISS_THRESHOLD = 0.62;

export interface TermNeighbour {
  term: string;
  score: number;
  description?: string;
  /** How the score was produced. */
  method: "embedding" | "string";
}

export interface TermProposal {
  kind: VocabularyKind;
  /** The term as written by the caller. */
  written: string;
  /** The curated term the written one resolves to, directly or via a synonym. */
  resolved_to?: string;
  /** Neighbours above the threshold, best first. Empty is a normal outcome. */
  near_misses: TermNeighbour[];
  /** The question a human should be asked, phrased for a dialogue. */
  question: string;
  /** Every curated term of this kind, so a caller can offer the full list. */
  known_terms: string[];
}

export interface ProposeTermOptions {
  embedder?: EmbedderPort | undefined;
  threshold?: number;
  /** Free-text description of the new term; embedded with it when present. */
  description?: string;
  limit?: number;
}

/**
 * Assesses a term against the curated vocabulary without writing anything. The
 * result supports a human decision; an agent must stop and ask instead of
 * inventing a term.
 */
export async function proposeTerm(
  vocab: Vocabulary,
  kind: VocabularyKind,
  written: string,
  opts: ProposeTermOptions = {},
): Promise<TermProposal> {
  const known = termsOf(vocab, kind);
  const resolved = canonicalizeTerm(vocab, kind, written);
  if (resolved) {
    return {
      kind,
      written,
      resolved_to: resolved,
      near_misses: [],
      question: `"${written}" already resolves to the curated ${kind} "${resolved}".`,
      known_terms: known,
    };
  }

  const threshold = opts.threshold ?? NEAR_MISS_THRESHOLD;
  const limit = opts.limit ?? 5;
  const candidateText = [written, opts.description ?? ""]
    .filter(Boolean)
    .join(" — ");

  const scored = await scoreCandidates(
    vocab,
    kind,
    known,
    candidateText,
    opts.embedder,
  );
  const near = scored
    .filter((n) => n.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  return {
    kind,
    written,
    near_misses: near,
    question: proposalQuestion(kind, written, near),
    known_terms: known,
  };
}

function proposalQuestion(
  kind: VocabularyKind,
  written: string,
  near: TermNeighbour[],
): string {
  if (near.length === 0) {
    return (
      `"${written}" is not in the ${kind} vocabulary and nothing curated looks like it. ` +
      `Add it as a new ${kind}?`
    );
  }
  const neighbours = near.map((n) => `"${n.term}"`).join(", ");
  return (
    `"${written}" is not in the ${kind} vocabulary, but it looks close to ` +
    `${neighbours}. Add "${written}" as a new ${kind}, ` +
    `use an existing one instead, or add "${written}" as a synonym of one of them?`
  );
}

async function scoreCandidates(
  vocab: Vocabulary,
  kind: VocabularyKind,
  known: string[],
  candidateText: string,
  embedder: EmbedderPort | undefined,
): Promise<TermNeighbour[]> {
  if (known.length === 0) return [];

  // Always run the string metric: it catches different endings ("guideline"
  // vs "guidelines"), which a bag-of-words embedder misses.
  const stringScores = new Map<string, number>(
    known.map((term) => [
      term,
      Math.max(
        trigramSimilarity(candidateText, term),
        trigramSimilarity(candidateText, embeddableText(vocab, kind, term)),
      ),
    ]),
  );

  // The embedder finds synonyms that share no letters. The stronger of the
  // two scores wins.
  const embeddingScores = new Map<string, number>();
  if (embedder) {
    try {
      const texts = [
        candidateText,
        ...known.map((t) => embeddableText(vocab, kind, t)),
      ];
      const vectors = await embedder.embed(texts);
      const head = vectors[0];
      if (head && vectors.length === texts.length) {
        known.forEach((term, i) => {
          // biome-ignore lint/style/noNonNullAssertion: vectors has one entry per text (checked above): the candidate, then one per known term.
          embeddingScores.set(term, cosineSimilarity(head, vectors[i + 1]!));
        });
      }
    } catch {
      // Without the embedder the string metric alone applies.
    }
  }

  return known.map((term) => {
    const byString = stringScores.get(term) ?? 0;
    const byEmbedding = embeddingScores.get(term) ?? 0;
    const useEmbedding = byEmbedding > byString;
    const neighbour: TermNeighbour = {
      term,
      score: useEmbedding ? byEmbedding : byString,
      method: useEmbedding ? "embedding" : "string",
    };
    const description = describeTerm(vocab, kind, term);
    if (description) neighbour.description = description;
    return neighbour;
  });
}

/** Cosine similarity mapped into [0,1] so both metrics share one scale. */
export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    // biome-ignore lint/style/noNonNullAssertion: i < n, the shorter length of a and b; a hot loop, so no copy to iterate.
    const x = a[i]!;
    // biome-ignore lint/style/noNonNullAssertion: i < n, the shorter length of a and b; a hot loop, so no copy to iterate.
    const y = b[i]!;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) return 0;
  const cos = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  return Math.max(0, Math.min(1, (cos + 1) / 2));
}

/** Dice coefficient over character trigrams; deterministic and offline-safe. */
export function trigramSimilarity(a: string, b: string): number {
  const ta = trigrams(a);
  const tb = trigrams(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return (2 * shared) / (ta.size + tb.size);
}

function trigrams(s: string): Set<string> {
  const words = s
    .toLowerCase()
    .replace(/[^a-z0-9äöüß]+/g, " ")
    .trim();
  const norm = ` ${words} `;
  const out = new Set<string>();
  for (let i = 0; i + 3 <= norm.length; i++) out.add(norm.slice(i, i + 3));
  return out;
}
