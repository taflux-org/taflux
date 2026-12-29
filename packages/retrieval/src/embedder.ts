import { createHash } from "node:crypto";

import type { EmbedderPort, EmbedKind } from "@taflux/knowledge-store";

import { normalize } from "./vectors.js";

/**
 * Embedder using the local Ollama API (§5.6) at `OLLAMA_HOST` (default
 * http://127.0.0.1:11434) with `nomic-embed-text`. Its only network access is
 * localhost.
 */
export class OllamaEmbedder implements EmbedderPort {
  readonly dimension: number;
  readonly identity: string;
  private readonly host: string;
  private readonly model: string;

  constructor(opts: { host?: string; model?: string; dimension?: number } = {}) {
    this.host = opts.host ?? process.env.OLLAMA_HOST ?? "http://127.0.0.1:11434";
    this.model = opts.model ?? "nomic-embed-text";
    this.dimension = opts.dimension ?? 768;
    this.identity = `ollama:${this.model}`;
  }

  async embed(texts: string[]): Promise<number[][]> {
    const out: number[][] = [];
    // /api/embeddings takes one prompt per call.
    for (const text of texts) {
      const res = await fetch(`${this.host}/api/embeddings`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: this.model, prompt: text }),
        // The check of the address (ADR 0120) holds only for this address.
        redirect: "error",
      });
      if (!res.ok) {
        throw new Error(`Ollama embeddings failed (${res.status}): ${await res.text()}`);
      }
      const json = (await res.json()) as { embedding?: number[] };
      if (!json.embedding || !Array.isArray(json.embedding)) {
        throw new Error("Ollama returned no embedding vector");
      }
      out.push(json.embedding);
    }
    return out;
  }
}

/**
 * A deterministic, dependency-free embedder for tests and offline rebuilds:
 * hashed bag of words, L2-normalised. Not semantic, but stable.
 */
export class HashingEmbedder implements EmbedderPort {
  readonly dimension: number;
  readonly identity: string;
  /**
   * Off by default: a hashed bag of words has no meaningful prefix. Tests
   * of the two-pass search switch it on deliberately — the order of the
   * coarse pass is then poor, which is exactly what re-scoring must repair.
   */
  readonly truncatable: boolean;
  constructor(dimension = 256, opts: { truncatable?: boolean } = {}) {
    this.dimension = dimension;
    this.truncatable = opts.truncatable ?? false;
    this.identity = `hashing:${dimension}`;
  }

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => this.embedOne(t));
  }

  private embedOne(text: string): number[] {
    const vec = new Array<number>(this.dimension).fill(0);
    const tokens = text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 1);
    for (const token of tokens) {
      const hash = createHash("sha256").update(token).digest();
      const idx = hash.readUInt32BE(0) % this.dimension;
      const sign = (hash.readUInt8(4) & 1) === 0 ? 1 : -1;
      // biome-ignore lint/style/noNonNullAssertion: idx is a remainder of this.dimension, the length of vec.
      vec[idx]! += sign;
    }
    let norm = 0;
    for (const v of vec) norm += v * v;
    norm = Math.sqrt(norm) || 1;
    return vec.map((v) => v / norm);
  }
}

/**
 * The default task line for search requests to Qwen3-Embedding. English on
 * purpose: the model card recommends English instructions even for
 * multilingual text, and the sections themselves are embedded without one.
 */
export const DEFAULT_QUERY_INSTRUCTION = "Given a search request, retrieve the knowledge-base sections that answer it";

export interface LlamaServerEmbedderOptions {
  /**
   * The full endpoint URL of an OpenAI-compatible embeddings API, e.g.
   * llama-server behind the model bridge:
   * http://models:8080/embedding/v1/embeddings
   */
  url: string;
  /** Name sent as `model` and part of the index identity. */
  model: string;
  /** Length of the vectors the server returns (2560 for Qwen3-Embedding-4B). */
  dimension: number;
  /** Whether the model is trained for shortened vectors (MRL). */
  truncatable?: boolean;
  /** Task line put in front of search requests; empty means none. */
  queryInstruction?: string;
  /** Texts per request. */
  batchSize?: number;
  /**
   * Sent as `Authorization: Bearer …` when set. llama-server checks it with
   * `--api-key`/`--api-key-file`; without it, any process that reaches the
   * port can use the model — including any container on the Mac, since
   * `host.docker.internal` reaches services bound to 127.0.0.1, and a
   * web page via DNS rebinding.
   */
  apiKey?: string;
  /**
   * Asked before every request; if it throws, nothing is sent. For a model at
   * a provider: the consent of the knowledge base (ADR 0120).
   */
  beforeRequest?: () => Promise<void>;
}

/**
 * Embedder for llama-server (`--embedding --pooling last`) or any service
 * that speaks the OpenAI embeddings format. Written for Qwen3-Embedding:
 *
 *  - Search requests get `Instruct: <task>\nQuery:<text>` in front (the
 *    model card's template, no space after `Query:`); sections get nothing.
 *  - Every vector is normalized here, whatever the server does. Both indexes
 *    compare by cosine, which does not need it, but a normalized vector gives
 *    the same order under cosine and straight-line distance.
 *  - A vector of the wrong length is an error, not a warning: the index
 *    tables are sized by `dimension`, and a model swapped behind the same
 *    URL would otherwise surface as a database error far from its cause.
 */
export class LlamaServerEmbedder implements EmbedderPort {
  readonly dimension: number;
  readonly truncatable: boolean;
  readonly identity: string;
  private readonly url: string;
  private readonly model: string;
  private readonly queryInstruction: string;
  private readonly batchSize: number;
  private readonly apiKey: string | undefined;
  private readonly beforeRequest: (() => Promise<void>) | undefined;

  constructor(opts: LlamaServerEmbedderOptions) {
    this.url = opts.url;
    this.model = opts.model;
    this.dimension = opts.dimension;
    this.truncatable = opts.truncatable ?? false;
    this.queryInstruction = opts.queryInstruction ?? DEFAULT_QUERY_INSTRUCTION;
    this.batchSize = opts.batchSize ?? 16;
    this.apiKey = opts.apiKey;
    this.beforeRequest = opts.beforeRequest;
    // The instruction is not part of the identity: it only shapes requests,
    // never the stored section vectors.
    this.identity = `openai-embeddings:${this.model}:doc-v1`;
  }

  /** The text that goes to the model, as the model card prescribes. */
  prepare(text: string, kind: EmbedKind = "document"): string {
    if (kind === "query" && this.queryInstruction !== "") {
      return `Instruct: ${this.queryInstruction}\nQuery:${text}`;
    }
    return text;
  }

  async embed(texts: string[], kind: EmbedKind = "document"): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += this.batchSize) {
      const batch = texts.slice(i, i + this.batchSize).map((t) => this.prepare(t, kind));
      const headers: Record<string, string> = {
        "content-type": "application/json",
      };
      if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;
      await this.beforeRequest?.();
      const res = await fetch(this.url, {
        method: "POST",
        headers,
        body: JSON.stringify({ model: this.model, input: batch }),
        // The check of the address (ADR 0120) holds only for this address.
        redirect: "error",
      });
      if (!res.ok) {
        throw new Error(`Embedding service failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
      }
      const json = (await res.json()) as {
        data?: { embedding?: unknown; index?: number }[];
      };
      const data = json.data;
      if (!Array.isArray(data) || data.length !== batch.length) {
        throw new Error(
          `Embedding service returned ${Array.isArray(data) ? data.length : "no"} vectors for ${batch.length} texts`,
        );
      }
      // The API may answer out of order; `index` says which input it was.
      const ordered = [...data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      for (const item of ordered) {
        const v = item.embedding;
        if (!Array.isArray(v) || v.some((x) => typeof x !== "number")) {
          throw new Error("Embedding service returned a malformed vector");
        }
        if (v.length !== this.dimension) {
          throw new Error(
            `Embedding service returned ${v.length} numbers, expected ${this.dimension} ` +
              "(TAFLUX_EMBED_DIMENSION, or a different model behind the URL)",
          );
        }
        out.push(normalize(v as number[]));
      }
    }
    return out;
  }
}
