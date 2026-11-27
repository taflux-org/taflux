import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { makeBundle, noteText, confirmedBy, type Bundle, actorAsPerson } from "./helpers.js";
import { buildServer } from "../src/server.js";
import {
  buildEmbedder,
  configuredVectorTuning,
  rerankSettingsFor,
} from "../src/operations.js";

/**
 * The reranker reads the full text of every candidate at search time
 * (decided 2026-11-15, Übergabe «Betrieb und Suche» §6):
 *
 *  - local is the default everywhere; an external reranker (Cohere, Aleph
 *    Alpha, …) runs only where the endpoint's own space says
 *    `reranker: external` in schema/trust-spaces.md;
 *  - an unreadable consent is local, never external;
 *  - an external reranker in a filtering space sees only what that space
 *    admits — the same texts the model behind the endpoint gets anyway.
 *
 * Part of `pnpm test:leak`: an image whose external reranker could read the
 * closed space without consent must not be built.
 */

const NOTE = "internal/guidelines/kuendigung.md";
const STANDARD =
  "Die ordentliche Kündigungsfrist beträgt drei Monate zum Quartalsende.";
const SPECIAL =
  "Für diese Person gilt abweichend eine Kündigungsfrist von zwölf Monaten.";
const TRIAL =
  "Während der Probezeit beträgt die Kündigungsfrist sieben Tage, in Monaten gerechnet keinen.";
const AT = "2026-05-01T09:00:00Z";

const NOTE_MD = noteText({
  type: "guideline",
  title: "Kündigungsfristen",
  body:
    `## Standardfrist {#sec-d10001}\n\n${STANDARD}\n\n` +
    `## Sondervereinbarung {#sec-d10002}\n\n${SPECIAL}\n\n` +
    `## Probezeit {#sec-d10003}\n\n${TRIAL}`,
  sections: [
    {
      id: "sec-d10001",
      tier: "binding",
      classification_confirmed_at: AT,
      verified: [confirmedBy(STANDARD, AT)],
    },
    {
      id: "sec-d10002",
      tier: "binding",
      classification: "secret",
      classification_confirmed_at: AT,
      verified: [confirmedBy(SPECIAL, AT)],
    },
    // A second admitted section: a reranker is only asked when there are
    // at least two candidates to order.
    {
      id: "sec-d10003",
      tier: "binding",
      classification_confirmed_at: AT,
      verified: [confirmedBy(TRIAL, AT)],
    },
  ],
});

function policy(cloudExtra = ""): string {
  return `---
type: schema
trust_spaces:
  - name: local
    max_classification: secret
  - name: cloud
    max_classification: internal
    cloud_access: read_write${cloudExtra}
---

## Trust spaces
`;
}

const RERANK_URL = "https://rerank.example/v2/rerank";

let bundle: Bundle;
let rerankBodies: { documents: string[] }[];

async function setup(policyText: string): Promise<void> {
  await bundle.write(NOTE, NOTE_MD);
  await bundle.write("schema/trust-spaces.md", policyText);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "policy + note"]);
}

async function search(
  trustSpace: string,
): Promise<{ isError: boolean; text: string; ids: string[] }> {
  const asker = await actorAsPerson(bundle.root, "agent");
  const server = buildServer({
    currentPerson: () => asker,
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor: "agent",
    trustSpace,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "rerank-test", version: "0.0.0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  try {
    const res = (await client.callTool({
      name: "search_knowledge",
      arguments: { query: "Kündigungsfrist Monaten", limit: 20 },
    })) as {
      isError?: boolean;
      structuredContent?: { hits?: { section_id: string }[] };
      content?: { text?: string }[];
    };
    return {
      isError: res.isError === true,
      text: (res.content ?? []).map((c) => c.text ?? "").join("\n"),
      ids: res.structuredContent?.hits?.map((h) => h.section_id) ?? [],
    };
  } finally {
    await client.close();
    await server.close();
  }
}

beforeEach(async () => {
  bundle = await makeBundle();
  rerankBodies = [];
  // Every outbound request is recorded; only the rerank URL answers. The
  // hashing embedder of the test run never fetches.
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: { body: string }) => {
      if (String(url) !== RERANK_URL) throw new Error(`unexpected fetch ${url}`);
      const body = JSON.parse(init.body) as { documents: string[] };
      rerankBodies.push(body);
      return new Response(
        JSON.stringify({
          results: body.documents.map((_d, index) => ({ index, relevance_score: 0.5 })),
        }),
        { status: 200 },
      );
    }),
  );
  vi.stubEnv("TAFLUX_RERANKER", "external");
  vi.stubEnv("TAFLUX_RERANK_URL", RERANK_URL);
  vi.stubEnv("TAFLUX_RERANK_API_KEY", "test-key");
  // Read on every search, so a request can be checked for what it carries
  // (by default only when the two arms disagree, ADR 0041).
  vi.stubEnv("TAFLUX_RERANK_WHEN", "always");
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await bundle.cleanup();
});

describe("external reranker: only with the space's explicit consent", () => {
  it("is refused in a space without consent, and not one text leaves", async () => {
    await setup(policy());
    const res = await search("cloud");
    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/reranker: external/);
    expect(rerankBodies).toEqual([]);
  });

  it("is refused for the closed space when only the cloud space consented", async () => {
    // Consent is per space and does not travel: the closed endpoint holds
    // everything, the secret section included.
    await setup(policy("\n    reranker: external"));
    const res = await search("local");
    expect(res.isError).toBe(true);
    expect(rerankBodies).toEqual([]);
  });

  it("an unreadable consent counts as local, so external stays refused", async () => {
    await setup(policy("\n    reranker: extern"));
    const res = await search("cloud");
    expect(res.isError).toBe(true);
    expect(rerankBodies).toEqual([]);
  });

  it("with consent it runs — and reads only what the space admits", async () => {
    // Two halves together: the reranker is actually used (the consent
    // works), and the secret text is in none of its requests (the filter
    // still sits before it).
    await setup(policy("\n    reranker: external"));
    const res = await search("cloud");
    expect(res.isError).toBe(false);
    expect(res.ids).toContain("sec-d10001");
    expect(rerankBodies.length).toBeGreaterThan(0);
    const sent = rerankBodies.flatMap((b) => b.documents).join("\n");
    expect(sent).toContain(STANDARD);
    expect(sent).not.toContain(SPECIAL);
    expect(sent).not.toContain("zwölf");
  });
});

describe("search configuration from the environment", () => {
  it("a local reranker needs no consent; none is the default", () => {
    expect(rerankSettingsFor(undefined, {})).toBeUndefined();
    expect(rerankSettingsFor(undefined, { TAFLUX_RERANKER: "none" })).toBeUndefined();
    const local = rerankSettingsFor(undefined, {
      TAFLUX_RERANKER: "local",
      TAFLUX_RERANK_URL: "http://models:8080/reranking/v1/rerank",
    });
    expect(local?.reranker.location).toBe("local");
    expect(local?.ftsTop).toBe(3);
    expect(local?.vecTop).toBe(5);
    expect(local?.when).toBe("different-hits");
    const tuned = rerankSettingsFor(undefined, {
      TAFLUX_RERANKER: "local",
      TAFLUX_RERANK_URL: "http://x",
      TAFLUX_RERANK_FTS_TOP: "2",
      TAFLUX_RERANK_VEC_TOP: "7",
      TAFLUX_RERANK_WHEN: "different-order",
    });
    expect([tuned?.ftsTop, tuned?.vecTop, tuned?.when]).toEqual([2, 7, "different-order"]);
  });

  it("the old TAFLUX_RERANK_TOP_N is no longer read", () => {
    const s = rerankSettingsFor(undefined, {
      TAFLUX_RERANKER: "local",
      TAFLUX_RERANK_URL: "http://x",
      TAFLUX_RERANK_TOP_N: "zwanzig",
    });
    expect(s?.ftsTop).toBe(3);
    expect(Object.keys(s ?? {})).not.toContain("topN");
  });

  it("refuses half or unknown reranker settings instead of guessing", () => {
    expect(() => rerankSettingsFor(undefined, { TAFLUX_RERANKER: "local" })).toThrow(
      /TAFLUX_RERANK_URL/,
    );
    expect(() => rerankSettingsFor(undefined, { TAFLUX_RERANKER: "cohere" })).toThrow(
      /Unknown TAFLUX_RERANKER/,
    );
    for (const [key, value] of [
      ["TAFLUX_RERANK_FTS_TOP", "drei"],
      ["TAFLUX_RERANK_VEC_TOP", "0"],
      ["TAFLUX_RERANK_WHEN", "sometimes"],
    ] as const) {
      expect(
        () =>
          rerankSettingsFor(undefined, {
            TAFLUX_RERANKER: "local",
            TAFLUX_RERANK_URL: "http://x",
            [key]: value,
          }),
        key,
      ).toThrow(new RegExp(key));
    }
  });

  it("embedder: an unknown name is an error, no longer a quiet Ollama", () => {
    // Before 2026-11-15 any unknown value meant Ollama. With two real
    // embedders, a typo would pick the wrong model without a word.
    expect(() => buildEmbedder({ TAFLUX_EMBEDDER: "qwen" })).toThrow(/Unknown TAFLUX_EMBEDDER/);
    expect(buildEmbedder({}).identity).toBe("ollama:nomic-embed-text");
    expect(() => buildEmbedder({ TAFLUX_EMBEDDER: "llama" })).toThrow(/TAFLUX_EMBED_URL/);
    const qwen = buildEmbedder({
      TAFLUX_EMBEDDER: "llama",
      TAFLUX_EMBED_URL: "http://models:8080/embedding/v1/embeddings",
      TAFLUX_EMBED_DIMENSION: "2560",
      TAFLUX_EMBED_TRUNCATABLE: "true",
      TAFLUX_EMBED_API_KEY: "k",
    });
    expect(qwen.dimension).toBe(2560);
    expect(qwen.truncatable).toBe(true);
  });

  it("vector tuning: absent means full vectors; nonsense is refused", () => {
    expect(configuredVectorTuning({})).toEqual({});
    expect(
      configuredVectorTuning({
        TAFLUX_VECTOR_COARSE_DIMENSION: "256",
        TAFLUX_VECTOR_OVERSAMPLE: "4",
      }),
    ).toEqual({ coarseDimension: 256, oversample: 4 });
    expect(() => configuredVectorTuning({ TAFLUX_VECTOR_COARSE_DIMENSION: "-1" })).toThrow(
      /positive integer/,
    );
  });

  // The word search's settings (docs/entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4).
  it("reads the word search's stopwords and stemmer; unset or none: every word counts", () => {
    for (const v of [undefined, "", "none"]) {
      const env = v === undefined ? {} : { TAFLUX_FTS_STOPWORDS: v, TAFLUX_FTS_STEMMER: v };
      expect(configuredVectorTuning(env).fts, String(v)).toBeUndefined();
    }
    expect(
      configuredVectorTuning({
        TAFLUX_FTS_STOPWORDS: "german, english,Italian,french",
        TAFLUX_FTS_STEMMER: "german",
        TAFLUX_FTS_EXTRA_STOPWORDS: "Wer, was",
      }).fts,
    ).toEqual({
      stopwords: ["German", "English", "Italian", "French"],
      stemmer: "German",
      extraStopwords: ["wer", "was"],
    });
    // Fail closed: a typo stops the start instead of searching every word.
    expect(() => configuredVectorTuning({ TAFLUX_FTS_STOPWORDS: "Deutsch" })).toThrow(
      /TAFLUX_FTS_STOPWORDS.*Unknown language "Deutsch"/,
    );
  });
});
