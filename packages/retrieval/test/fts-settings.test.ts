import { BundleMap, type IndexEntry, readableBundlesFor } from "@taflux/knowledge-store";
import { describe, expect, it } from "vitest";

import { HashingEmbedder } from "../src/index.js";
import { normalizeFts } from "../src/postgres-index.js";
import { pgIndex, pgIndexOn } from "./pg-index.js";

/**
 * The word search's stopwords (Füllwörter) and stemmer
 * (docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4, §8.3c).
 * If every word counted, «Wer bezahlt meine Weiterbildung?» would rank
 * «Wer prüft» first because of «wer», and «vom» would match everywhere.
 */

const UNBUNDLED = readableBundlesFor(new BundleMap([]), "agent");
const FOUR = ["German", "English", "Italian", "French"];

function entry(over: Partial<IndexEntry> & { section_id: string }): IndexEntry {
  return {
    file: "a.md",
    title: over.section_id,
    body: "",
    classification: "internal",
    classification_confirmed: true,
    validity: "current",
    trust: "confirmed",
    trust_admits_cloud: true,
    depth: 1,
    ...over,
  };
}

const corpus = [
  entry({ section_id: "sec-a", title: "Sitzung vom 18. März", body: "Besprochen im April." }),
  entry({ section_id: "sec-b", title: "Ablauf", body: "Das kommt vom Lieferanten." }),
  entry({ section_id: "sec-c", title: "Wer prüft", body: "Die prüfende Person." }),
  entry({ section_id: "sec-d", title: "Anspruch", body: "Die Weiterbildung bezahlt das Büro." }),
  entry({ section_id: "sec-e", title: "Fluchtwege", body: "Die Länge der Fluchtwege." }),
];

async function wordHits(index: Awaited<ReturnType<typeof pgIndex>>, q: string): Promise<string[]> {
  const { explain } = await index.explainQuery(q, { bundles: UNBUNDLED, rerank: false });
  return explain.candidates
    .filter((c) => c.ftsRank !== undefined)
    .sort((a, b) => a.ftsRank! - b.ftsRank!)
    .map((c) => c.section_id);
}

describe("stopwords in the word search", () => {
  it("drops them on both sides with the setting, counts them without it", async () => {
    // Without (the default): «vom» is a word like any other.
    const plain = await pgIndex({ embedder: new HashingEmbedder(16) });
    await plain.rebuild(corpus);
    expect((await wordHits(plain, "vom")).sort()).toEqual(["sec-a", "sec-b"]);

    // With: «vom» is gone, from the texts and from the request; the other
    // words of the request still find their section.
    const withSw = await pgIndex({ embedder: new HashingEmbedder(16), fts: { stopwords: FOUR } });
    await withSw.rebuild(corpus);
    expect(await wordHits(withSw, "vom")).toEqual([]);
    expect(await wordHits(withSw, "Sitzung vom April")).toEqual(["sec-a"]);
  });

  it("extra stopwords leave the request only; without them «wer» still counts", async () => {
    // pg_search's German list keeps «wer».
    const sw = await pgIndex({ embedder: new HashingEmbedder(16), fts: { stopwords: FOUR } });
    await sw.rebuild(corpus);
    expect(await wordHits(sw, "Wer bezahlt meine Weiterbildung?")).toContain("sec-c");

    const extra = await pgIndex({
      embedder: new HashingEmbedder(16),
      fts: { stopwords: FOUR, extraStopwords: ["wer"] },
    });
    await extra.rebuild(corpus);
    const hits = await wordHits(extra, "Wer bezahlt meine Weiterbildung?");
    expect(hits).toEqual(["sec-d"]);
    // A request of stopwords only finds nothing, rather than everything.
    expect(await wordHits(extra, "wer")).toEqual([]);
  });

  it("a stemmer finds another form of the word, where a word beginning does not", async () => {
    // «Fluchtweg» finds «Fluchtwege» without a stemmer too, as the beginning
    // of the longer word (ADR 0076). «Fluchtwegen» is no beginning of
    // «Fluchtwege»: only the stemmer brings both to «fluchtweg».
    const plain = await pgIndex({ embedder: new HashingEmbedder(16) });
    await plain.rebuild(corpus);
    expect(await wordHits(plain, "Fluchtweg")).toEqual(["sec-e"]);
    expect(await wordHits(plain, "Fluchtwegen")).toEqual([]);
    const stem = await pgIndex({ embedder: new HashingEmbedder(16), fts: { stemmer: "German" } });
    await stem.rebuild(corpus);
    expect(await wordHits(stem, "Fluchtwegen")).toEqual(["sec-e"]);
  });
});

describe("stopwords and a stemmer together", () => {
  it("drop the stopwords of the request although the stemmer changes them first", async () => {
    // pg_search stems before it drops stopwords: «für» → «fur», «allen» →
    // «all», and they stayed («Kurs für die Hundeschule» found
    // «Wasser für den Sprinkler»). The request is cut with the stopwords
    // alone first (PostgresVecIndex.searchWords).
    const texts = [
      entry({ section_id: "sec-w", title: "Wasser für den Sprinkler", body: "Für alle Anlagen." }),
      entry({ section_id: "sec-k", title: "Fluchtwege", body: "Fluchtwege für alle Gebäude." }),
    ];
    const both = await pgIndex({
      embedder: new HashingEmbedder(16),
      fts: { stopwords: ["German"], stemmer: "German" },
    });
    await both.rebuild(texts);
    // The protecting side: «für» and «allen» alone find nothing.
    expect(await wordHits(both, "für allen")).toEqual([]);
    // The useful side: the content word still finds, stemmed (Fluchtweg →
    // Fluchtwege).
    expect(await wordHits(both, "Fluchtweg für die Halle")).toEqual(["sec-k"]);
  });
});

describe("the word search's settings are part of the stored layout", () => {
  it("other settings rebuild the database; no settings keep a database from before", async () => {
    const before = await pgIndex({ embedder: new HashingEmbedder(16) });
    await before.rebuild(corpus);
    // The same database opened again without settings: kept.
    const again = pgIndexOn(before, { embedder: new HashingEmbedder(16) });
    expect((await again.storedSections()).length).toBe(5);
    // Only an extra stopword (it acts on the request): kept too.
    const extra = pgIndexOn(before, {
      embedder: new HashingEmbedder(16),
      fts: { extraStopwords: ["wer"] },
    });
    expect((await extra.storedSections()).length).toBe(5);
    // With stopwords: rebuilt, empty until the indexer reads again.
    const other = pgIndexOn(before, { embedder: new HashingEmbedder(16), fts: { stopwords: FOUR } });
    expect((await other.storedSections()).length).toBe(0);
  });

  it("an unknown language stops the index (fail closed), not a silent search of every word", () => {
    expect(() => normalizeFts({ stopwords: ["Deutsch"] })).toThrow(/Unknown language "Deutsch"/);
    expect(() => normalizeFts({ stemmer: "Klingon" })).toThrow(/Unknown language/);
    expect(normalizeFts({ stopwords: ["german", " english "] })).toEqual({
      stopwords: ["German", "English"],
    });
    expect(normalizeFts({ stopwords: [""] })).toBeUndefined();
  });
});
