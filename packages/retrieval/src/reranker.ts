import type { RerankerPort } from "@taflux/knowledge-store";

export interface HttpRerankerOptions {
  /**
   * The full endpoint URL of a rerank API in the Cohere/Jina format, which
   * llama-server (`--reranking`) speaks as well, e.g.
   * http://models:8080/reranking/v1/rerank (local, via the model bridge) or
   * https://api.cohere.com/v2/rerank (external).
   */
  url: string;
  /** Name sent as `model`. */
  model: string;
  /**
   * Where the texts go. Declared by the operator, not guessed from the URL:
   * a host name says nothing reliable about where a service runs. The
   * declaration is what the space's consent is checked against
   * (`reranker: external` in schema/trust-spaces.md).
   */
  location: "local" | "external";
  /** Sent as `Authorization: Bearer …` when set (external providers). */
  apiKey?: string;
  /** Request timeout in milliseconds. */
  timeoutMs?: number;
}

/**
 * A reranker behind an HTTP API in the Cohere format:
 * request `{ model, query, documents: string[], top_n }`,
 * response `{ results: [{ index, relevance_score }] }`.
 */
export class HttpReranker implements RerankerPort {
  readonly location: "local" | "external";
  private readonly url: string;
  private readonly model: string;
  private readonly apiKey: string | undefined;
  private readonly timeoutMs: number;

  constructor(opts: HttpRerankerOptions) {
    this.url = opts.url;
    this.model = opts.model;
    this.location = opts.location;
    this.apiKey = opts.apiKey;
    this.timeoutMs = opts.timeoutMs ?? 30_000;
  }

  async rerank(query: string, documents: string[]): Promise<number[]> {
    if (documents.length === 0) return [];
    const headers: Record<string, string> = {
      "content-type": "application/json",
    };
    if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;
    const res = await fetch(this.url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: this.model,
        query,
        documents,
        top_n: documents.length,
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
      // The check of the address (ADR 0120) holds only for this address.
      redirect: "error",
    });
    if (!res.ok) {
      throw new Error(`Rerank service failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
    }
    const json = (await res.json()) as {
      results?: { index?: unknown; relevance_score?: unknown }[];
    };
    if (!Array.isArray(json.results)) {
      throw new Error("Rerank service returned no results");
    }
    const scores = new Array<number>(documents.length).fill(Number.NaN);
    for (const r of json.results) {
      if (
        typeof r.index !== "number" ||
        typeof r.relevance_score !== "number" ||
        r.index < 0 ||
        r.index >= documents.length
      ) {
        throw new Error("Rerank service returned a malformed result");
      }
      scores[r.index] = r.relevance_score;
    }
    // A missing score would sort the document arbitrarily; refuse instead and
    // let the caller keep its order.
    if (scores.some((s) => Number.isNaN(s))) {
      throw new Error("Rerank service did not score every document");
    }
    return scores;
  }
}

/**
 * When the reranker reads the head again (`TAFLUX_RERANK_WHEN`). F are the
 * best `ftsTop` of the text arm, V the best `vecTop` of the vector arm, both
 * among the candidates left after every filter:
 * - `always`: whenever the head holds two candidates or more;
 * - `different-hits`: when some of F is not in V, or when only one arm
 *   found anything (no literal hit at all is the case where the vectors'
 *   order needs a second opinion most);
 * - `different-order`: as `different-hits`, or when all of F are in V but
 *   in another order than in F.
 */
export type RerankWhen = "always" | "different-hits" | "different-order";
export const RERANK_WHEN_VALUES: readonly RerankWhen[] = ["always", "different-hits", "different-order"];

export interface RerankSettings {
  reranker: RerankerPort;
  /** How many of the text arm's best go into the head. */
  ftsTop: number;
  /** How many of the vector arm's best go into the head. */
  vecTop: number;
  /** When the head is read again at all. */
  when: RerankWhen;
  /** Characters of title and text per candidate; longer bodies are cut. */
  maxChars: number;
  /** Told when the reranker failed and the order stayed as it was. */
  onError?: (err: unknown) => void;
}

/** Defaults (docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-2585362). */
export const DEFAULT_RERANK_FTS_TOP = 3;
export const DEFAULT_RERANK_VEC_TOP = 5;
export const DEFAULT_RERANK_WHEN: RerankWhen = "different-hits";
/** Default text length per candidate sent to the reranker. */
export const DEFAULT_RERANK_MAX_CHARS = 4000;

/**
 * What `rerankHead` did, for the measuring aid only (`explainQuery`): the
 * arms' best as they went into the decision, the head, and its scores. No
 * search answer carries it.
 */
export interface RerankObservation<T> {
  /** The text arm's best, cut to `ftsTop` (with `arms` only). */
  fts: readonly string[];
  /** The vector arm's best, cut to `vecTop` (with `arms` only). */
  vec: readonly string[];
  /** Whether `when` asked for the head to be read. */
  wanted: boolean;
  /** The head as sent, in the fused order; empty when nothing was sent. */
  head: readonly T[];
  /** The reranker's raw score per head entry (before the tier weight). */
  scores?: readonly number[];
  /** Set when the reranker failed and the fused order stayed. */
  error?: unknown;
}

/** The two rank lists the candidates were fused from, as keys. */
export interface RerankArms<T> {
  keyOf: (c: T) => string;
  /** Text arm (BM25), best first. */
  fts: readonly string[];
  /** Vector arm, best first. */
  vec: readonly string[];
}

/**
 * Whether the head is read again, by `when` (see `RerankWhen`). `fts` and
 * `vec` are the arms' best, already cut to `ftsTop` and `vecTop`. Only one
 * arm with hits counts as different hits («Urlaub» has no literal hit, and the vectors alone put «Fluchtwege» before
 * «Ferien»).
 */
export function rerankWanted(when: RerankWhen, fts: readonly string[], vec: readonly string[]): boolean {
  if (when === "always") return true;
  if (fts.length === 0 && vec.length === 0) return false;
  if (fts.length === 0 || vec.length === 0) return true;
  const at = fts.map((k) => vec.indexOf(k));
  if (at.some((i) => i < 0)) return true;
  if (when === "different-hits") return false;
  // biome-ignore lint/style/noNonNullAssertion: n > 0, so at[n - 1] is the element before.
  return at.some((i, n) => n > 0 && i < at[n - 1]!);
}

/**
 * The second stage of a search (ADR 0041). The head is the union of the
 * text arm's best `ftsTop` and the vector arm's best `vecTop`, in the order
 * fusion and tier weighting gave them. If `when` asks for it, the head is
 * read again together with the request and re-ordered by the reranker's
 * score times the tier weight, and the rest of the fused list follows in
 * its order. Otherwise the fused order stays as it is. Without `arms` the
 * head is the first `ftsTop + vecTop` of the list and is always read.
 *
 * What it does NOT change, on purpose: which sections
 * count as found. `classify` and the omission count read the fused ranks
 * directly, and the weak-match flag reads the fused score. A reranker only
 * sees what the search already returned, and a broken or remote reranker
 * must not be able to move the boundary of "touched".
 *
 * A failing reranker leaves the order as it was: a slower or missing second
 * opinion is no reason to fail a search that already has an answer.
 */
export async function rerankHead<T>(
  query: string,
  ranked: readonly T[],
  textOf: (c: T) => string,
  weightOf: (c: T) => number,
  settings: RerankSettings | undefined,
  arms?: RerankArms<T>,
  /**
   * Told what happened (the measuring aid, `explainQuery`). Changes
   * nothing: the order returned is the same with and without it.
   */
  observe?: (o: RerankObservation<T>) => void,
): Promise<T[]> {
  if (!settings || ranked.length < 2) return [...ranked];
  let head: T[];
  let tail: T[];
  let fts: string[] = [];
  let vec: string[] = [];
  if (arms) {
    // Only candidates left after every filter count, in both arms.
    const present = new Set(ranked.map(arms.keyOf));
    fts = arms.fts.filter((k) => present.has(k)).slice(0, settings.ftsTop);
    vec = arms.vec.filter((k) => present.has(k)).slice(0, settings.vecTop);
    if (!rerankWanted(settings.when, fts, vec)) {
      observe?.({ fts, vec, wanted: false, head: [] });
      return [...ranked];
    }
    const inHead = new Set([...fts, ...vec]);
    head = ranked.filter((c) => inHead.has(arms.keyOf(c)));
    tail = ranked.filter((c) => !inHead.has(arms.keyOf(c)));
  } else {
    const n = Math.min(settings.ftsTop + settings.vecTop, ranked.length);
    head = ranked.slice(0, n);
    tail = ranked.slice(n);
  }
  if (head.length < 2) {
    observe?.({ fts, vec, wanted: true, head: [] });
    return [...ranked];
  }
  let scores: number[];
  try {
    scores = await settings.reranker.rerank(
      query,
      head.map((c) => textOf(c).slice(0, settings.maxChars)),
    );
    if (scores.length !== head.length) {
      throw new Error("Rerank service returned the wrong number of scores");
    }
  } catch (err) {
    settings.onError?.(err);
    observe?.({ fts, vec, wanted: true, head, error: err });
    return [...ranked];
  }
  observe?.({ fts, vec, wanted: true, head, scores });
  const order = head
    // biome-ignore lint/style/noNonNullAssertion: scores holds one score per entry of head, in its order.
    .map((c, i) => ({ c, i, s: scores[i]! * weightOf(c) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.c);
  return [...order, ...tail];
}
