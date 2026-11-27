import { describe, it, expect, beforeEach } from "vitest";

import {
  HashingEmbedder,
  entriesForNote,
  edgesForNote,
} from "../src/index.js";
import { createHash } from "node:crypto";
import {
  parseDocument,
  noteStateOf,
  type TrustSpace,
} from "@taflux/knowledge-store";
import { BundleMap, readableBundlesFor } from "@taflux/knowledge-store";
import type { PostgresVecIndex } from "../src/postgres-index.js";
import { pgIndex, rowsOf } from "./pg-index.js";

// These tests index no bundle manifests: every entry belongs to no bundle,
// and in a tree without bundles everything is readable (readableBundlesFor).
const UNBUNDLED = readableBundlesFor(new BundleMap([]), "agent");

/**
 * M4b point 1: protection by absence. The tests read the SQLite tables
 * directly, because `query()` would also pass for an index that holds the
 * text and merely filters it.
 */

const LOCAL: TrustSpace = { name: "local", max_classification: "secret" };
const CLOUD: TrustSpace = { name: "cloud", max_classification: "internal" };

const BODY_A =
  "Die ordentliche Kündigungsfrist beträgt drei Monate zum Quartalsende.";
const BODY_B = "Für diese Person gilt abweichend eine Frist von zwölf Monaten.";
const hashOf = (b: string) =>
  "sha256:" + createHash("sha256").update(b).digest("hex");

// A file plus sidecar before taflux-okf/1 (with `trust: confirmed` stored);
// the header now: a and b confirmed by a human, c neither confirmed nor with
// a dated level.
const header = (levelA: string): string => `---
title: Kündigungsfristen
type: guideline
taflux:
  profile: taflux-okf/1
  classification: secret
  sections:
    - { id: sec-aaaaaa, validity: current, tier: recommended, classification: ${levelA}, classification_confirmed_at: 2026-05-01T09:00:00Z, curation: human_only, verified: [{ by: human:eva, at: 2026-05-01T09:00:00Z, hash: "${hashOf(BODY_A)}" }], edges: [{ type: see_also, to: sec-bbbbbb, state: confirmed }] }
    - { id: sec-bbbbbb, validity: current, tier: recommended, classification: secret, classification_confirmed_at: 2026-05-01T09:00:00Z, curation: human_only, verified: [{ by: human:eva, at: 2026-05-01T09:00:00Z, hash: "${hashOf(BODY_B)}" }] }
    - { id: sec-cccccc, validity: current, tier: recommended, classification: internal, curation: human_only }
---
`;

const BODY = `
## Standardfrist {#sec-aaaaaa}

${BODY_A}

## Sondervereinbarung Muster {#sec-bbbbbb}

${BODY_B}

## Vorschlag Neufassung {#sec-cccccc}

Ein noch nicht eingestufter Entwurf für eine neue Regel.
`;

const MD = header("internal") + BODY;

const FILE = "notes/fristen.md";

function entriesFor(space?: TrustSpace, md = MD) {
  const doc = parseDocument(md);
  const note = noteStateOf(doc);
  const entries = entriesForNote(FILE, doc, note, undefined, space);
  const admitted = new Set(entries.map((e) => e.section_id));
  const edges = edgesForNote(
    FILE,
    doc,
    note,
    () => FILE,
    space ? admitted : undefined,
  ).filter((e) => !space || admitted.has(e.dst_id));
  return { entries, edges };
}

let index: PostgresVecIndex;

/**
 * The docs table straight out of the database, past the index's code.
 * Until 2026-11-20 the same out of the SQLite file.
 */
function rowsOnDisk(
  of: PostgresVecIndex,
): Promise<{ section_id: string; classification: string }[]> {
  return rowsOf(
    of,
    "SELECT section_id, classification FROM docs ORDER BY section_id",
  );
}

describe("the omission happens at build time", () => {
  it("leaves the secret section out of the entries entirely", () => {
    const all = entriesFor().entries.map((e) => e.section_id);
    expect(all).toEqual(["sec-aaaaaa", "sec-bbbbbb", "sec-cccccc"]);

    const cloud = entriesFor(CLOUD).entries.map((e) => e.section_id);
    // sec-bbbbbb: above the ceiling. sec-cccccc: level is low enough but the
    // classification is not confirmed — the second omission rule.
    expect(cloud).toEqual(["sec-aaaaaa"]);
  });

  it("leaves out text no human saw, even with a confirmed level (entwurf §3.2)", () => {
    // New with taflux-okf/1. Before, a filtering space checked only the level
    // confirmation, so this section reached the cloud index.
    const rewritten = MD.replace(BODY_A, "Die Frist beträgt neu vier Monate.");
    const cloud = entriesFor(CLOUD, rewritten).entries.map((e) => e.section_id);
    expect(cloud).toEqual([]);
    const local = entriesFor(LOCAL, rewritten).entries;
    expect(local.find((e) => e.section_id === "sec-aaaaaa")).toMatchObject({
      trust: "confirmed_other_text",
      trust_admits_cloud: false,
    });
  });

  it("the most closed space keeps the unconfirmed section", () => {
    const local = entriesFor(LOCAL).entries.map((e) => e.section_id);
    expect(local).toEqual(["sec-aaaaaa", "sec-bbbbbb", "sec-cccccc"]);
  });
});

describe("the row does not exist (not: is filtered)", () => {
  it("a SELECT against the cloud database finds no secret row", async () => {
    index = await pgIndex({ embedder: new HashingEmbedder(256) });
    const { entries, edges } = entriesFor(CLOUD);
    await index.rebuild(entries);
    await index.upsertEdges([FILE], edges);

    const rows = await rowsOnDisk(index);
    expect(rows.map((r) => r.section_id)).toEqual(["sec-aaaaaa"]);
    // Not "no secret row is returned" — no row carries the text at all,
    // in any column. With SQLite there was a separate full-text table to
    // check as well; in PostgreSQL the BM25 index (pg_search) is built on
    // the docs rows themselves, so no row means no indexed word either.
    const all = await rowsOf<{ r: string }>(
      index,
      "SELECT to_jsonb(d)::text AS r FROM docs d",
    );
    expect(all.some((x) => x.r.includes("zwölf"))).toBe(false);
  });

  it("the same source builds a local database that has all three", async () => {
    index = await pgIndex({ embedder: new HashingEmbedder(256) });
    await index.rebuild(entriesFor(LOCAL).entries);
    expect((await rowsOnDisk(index)).map((r) => r.section_id)).toEqual([
      "sec-aaaaaa",
      "sec-bbbbbb",
      "sec-cccccc",
    ]);
  });

  it("no edge names a section the space does not hold", async () => {
    index = await pgIndex({ embedder: new HashingEmbedder(256) });
    const { entries, edges } = entriesFor(CLOUD);
    await index.rebuild(entries);
    await index.upsertEdges([FILE], edges);

    // An edge to the secret section would reveal its id via `outlinks`.
    const rows = await rowsOf<{ dst_id: string }>(
      index,
      "SELECT dst_id FROM edges",
    );
    expect(rows.map((r) => r.dst_id)).not.toContain("sec-bbbbbb");

    const out = await index.outlinks(FILE, "sec-aaaaaa");
    expect(out).toEqual([]);
  });
});

describe("classify runs against the closed index", () => {
  beforeEach(async () => {
    index = await pgIndex({ embedder: new HashingEmbedder(256) });
    await index.rebuild(entriesFor(LOCAL).entries);
  });

  it("reports the highest level a text touches", async () => {
    const r = await index.classify({
      text: "Sondervereinbarung Muster zwölf Monaten",
    });
    expect(r.classification).toBe("secret");
    expect(r.fail_closed).toBe(false);
  });

  it("reports the highest level a set of ids touches", async () => {
    expect(
      (await index.classify({ section_ids: ["sec-aaaaaa"] })).classification,
    ).toBe("internal");
    expect(
      (await index.classify({ section_ids: ["sec-aaaaaa", "sec-bbbbbb"] }))
        .classification,
    ).toBe("secret");
  });

  it("falls closed on an id this index has never seen", async () => {
    // An unknown id is not "public" — it is a section this index cannot see.
    const r = await index.classify({ section_ids: ["sec-zzzzzz"] });
    expect(r.classification).toBe("secret");
    expect(r.fail_closed).toBe(true);
  });

  it("falls closed on an empty request", async () => {
    for (const input of [{}, { text: "   " }, { section_ids: [] }]) {
      const r = await index.classify(input);
      expect(r.classification).toBe("secret");
      expect(r.fail_closed).toBe(true);
    }
  });

  it("falls closed when the embedder is down", async () => {
    // The semantic arm is what catches a request naming none of the indexed
    // words, so losing it removes a way of finding secret material.
    const broken = await pgIndex({
      embedder: {
        dimension: 256,
        embed: async () => {
          throw new Error("ollama unreachable");
        },
      },
    });
    try {
      const r = await broken.classify({ text: "Kündigungsfrist" });
      expect(r.classification).toBe("secret");
      expect(r.fail_closed).toBe(true);
    } finally {
      await broken.close();
    }
  });

  it("returns public — not secret — when nothing matches at all", async () => {
    // Touching nothing is an answer; falling closed would route everything
    // to the local model.
    const r = await index.classify({ text: "zzzz" });
    expect(r.classification).toBe("public");
    expect(r.fail_closed).toBe(false);
  });

  it("sees a superseded section that query() would hide", async () => {
    const superseded = entriesFor(LOCAL).entries.map((e) =>
      e.section_id === "sec-bbbbbb"
        ? { ...e, validity: "superseded" as const }
        : e,
    );
    await index.rebuild(superseded);
    // A withdrawn secret clause still makes the topic secret.
    const r = await index.classify({
      text: "Sondervereinbarung Muster zwölf Monaten",
    });
    expect(r.classification).toBe("secret");
    const q = await index.query("Sondervereinbarung Muster", { bundles: UNBUNDLED, limit: 10 });
    expect(q.hits.map((h) => h.section_id)).not.toContain("sec-bbbbbb");
  });
});

describe("a raised classification evicts the row", () => {
  it("removes what the space no longer admits on re-index", async () => {
    index = await pgIndex({ embedder: new HashingEmbedder(256) });
    await index.rebuild(entriesFor(CLOUD).entries);
    expect((await rowsOnDisk(index)).map((r) => r.section_id)).toEqual([
      "sec-aaaaaa",
    ]);

    // The agent raises the surviving section to `confidential` (allowed).
    const doc = parseDocument(header("confidential") + BODY);
    const note = noteStateOf(doc);
    const all = entriesForNote(FILE, doc, note);
    const admitted = entriesForNote(FILE, doc, note, undefined, CLOUD);
    const keep = new Set(admitted.map((e) => e.section_id));
    await index.upsert(admitted);
    await index.remove(
      all
        .filter((e) => !keep.has(e.section_id))
        .map((e) => ({ file: FILE, section_id: e.section_id })),
    );

    // Without the eviction the old `internal` text would simply stay behind,
    // and no query-time filter would catch it: the row genuinely is there.
    expect(await rowsOnDisk(index)).toEqual([]);
  });
});
