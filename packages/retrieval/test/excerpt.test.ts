import type { EmbedderPort, IndexEntry, RerankerPort } from "@taflux/knowledge-store";
import { BundleMap, readableBundlesFor } from "@taflux/knowledge-store";
import { describe, expect, it } from "vitest";
import { excerptOf, spansOfBeginnings, spansOfBytes } from "../src/excerpt.js";
import type { PostgresVecIndexOptions } from "../src/postgres-index.js";
import { pgIndex } from "./pg-index.js";

/**
 * How much text a search sends (ADR 0131): an excerpt at every hit, the place
 * where a word was found if there is one, and one whole text at most.
 */

const UNBUNDLED = readableBundlesFor(new BundleMap([]), "agent");
const TEXTS = { excerpt: 120, whole: 400 };
const FILLER = "Dieser Satz füllt den Text auf und sagt nichts zur Sache. ".repeat(12);

function entry(section_id: string, title: string, body: string): IndexEntry {
  return {
    file: "a.md",
    section_id,
    title,
    body,
    classification: "internal",
    classification_confirmed: true,
    validity: "current",
    trust: "confirmed",
    trust_admits_cloud: true,
    depth: 1,
  };
}

/** The vector arm's order by hand: the closer the marker's angle to the request, the earlier. */
class Placed implements EmbedderPort {
  readonly dimension = 2;
  readonly identity = "placed";
  constructor(private readonly degrees: Record<string, number>) {}
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => {
      const marker = Object.keys(this.degrees).find((k) => t.includes(k));
      const rad = ((marker ? (this.degrees[marker] as number) : 0) * Math.PI) / 180;
      return [Math.cos(rad), Math.sin(rad)];
    });
  }
}

const index = async (
  entries: IndexEntry[],
  degrees: Record<string, number>,
  opts: Partial<PostgresVecIndexOptions> = {},
) => {
  const ix = await pgIndex({
    embedder: new Placed(degrees),
    fts: { stemmer: "German", stopwords: ["German"] },
    ...opts,
  });
  await ix.rebuild(entries);
  return ix;
};

const reranker = (rerank: RerankerPort["rerank"]) => ({
  rerank: {
    reranker: { location: "local" as const, rerank },
    ftsTop: 3,
    vecTop: 5,
    when: "always" as const,
    maxChars: 4000,
  },
});

describe("the excerpt of a text", () => {
  it("shows the stretch with the most different words, cut at whole words", () => {
    const body = `Geländer hier. ${FILLER}Das Geländer ist 110 cm hoch und wird jährlich geprüft. ${FILLER}`;
    const places = (w: string) => spansOfBeginnings(body, [w]);
    const e = excerptOf(body, 120, [...places("geländer"), ...places("geprüft")]);
    expect(e.from).toBe("match");
    expect(e.text).toContain("Geländer ist 110 cm hoch und wird jährlich geprüft");
    expect(e.text).toMatch(/^… \S.*\S …$/);
    expect(e.text.length).toBeLessThanOrEqual(124);
    for (const word of e.text.replace(/…/g, "").trim().split(" ")) expect(body.split(/\s+/)).toContain(word);
  });

  it("shows the beginning without a found word, and a short text whole", () => {
    expect(excerptOf(FILLER, 120, [])).toMatchObject({ from: "start", text: expect.stringMatching(/^Dieser .* …$/) });
    expect(excerptOf("Kurz.\n\n- a\n- b", 120, [])).toEqual({ from: "whole", text: "Kurz.\n\n- a\n- b" });
  });

  it("survives a word longer than itself and characters of two units", () => {
    const long = "x".repeat(500);
    expect(excerptOf(long, 120, [{ start: 0, end: 500 }]).text).toBe(`${"x".repeat(120)} …`);
    const emoji = excerptOf("😀".repeat(200), 101, []).text;
    expect(emoji).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it("counts places given in bytes in characters", () => {
    const body = "Für 😀 Häuser";
    const [span] = spansOfBytes(body, [[10, 17]]);
    expect(body.slice(span?.start, span?.end)).toBe("Häuser");
  });
});

describe("what a search sends of its hits", () => {
  it("the place of the word: another form of it, one that only begins like it, after umlauts", async () => {
    const ix = await index(
      [
        entry("sec-form", "Eins", `${FILLER}Alle Häuser über zwölf Meter melden wir an. ${FILLER}`),
        entry("sec-begin", "Zwei", `${FILLER}Die Absturzsicherung kontrolliert der Bauleiter. ${FILLER}`),
      ],
      {},
    );
    const ask = async (q: string, id: string) =>
      (await ix.query(q, { bundles: UNBUNDLED, texts: TEXTS })).hits.find((h) => h.section_id === id)?.excerpt;
    expect(await ask("Haus", "sec-form")).toMatchObject({
      from: "match",
      text: expect.stringContaining("Häuser über zwölf"),
    });
    expect(await ask("Absturz", "sec-begin")).toMatchObject({
      from: "match",
      text: expect.stringContaining("Absturzsicherung"),
    });
  });

  it("the beginning, and says so, when only the meaning or the title fits", async () => {
    const ix = await index(
      [entry("sec-title", "Ferien", `Anfang T. ${FILLER}`), entry("sec-meaning", "Drei", `Anfang M. ${FILLER}`)],
      {},
    );
    const { hits } = await ix.query("Ferien", { bundles: UNBUNDLED, texts: TEXTS });
    expect(hits).toHaveLength(2);
    for (const h of hits) {
      expect(h.excerpt?.from).toBe("start");
      expect(h.excerpt?.text).toMatch(/^Anfang [TM]\./);
      expect(h.length).toBeGreaterThan(400);
    }
  });

  it("one whole text at most: the first, if both searches put it first", async () => {
    const ix = await index(
      [entry("sec-a", "Leiter", "Die Leiter alpha."), entry("sec-b", "Beta", "Eine Leiter im Satz beta.")],
      { alpha: 5, beta: 60 },
    );
    const { hits } = await ix.query("Leiter", { bundles: UNBUNDLED, texts: TEXTS });
    expect(hits.map((h) => h.section_id)).toEqual(["sec-a", "sec-b"]);
    expect(hits.map((h) => h.body)).toEqual(["Die Leiter alpha.", undefined]);
    expect(hits[0]?.excerpt).toBeUndefined();
    expect(hits[1]?.excerpt?.from).toBe("whole");
    // Too long for it: an excerpt like the others.
    const short = await ix.query("Leiter", { bundles: UNBUNDLED, texts: { excerpt: 10, whole: 10 } });
    expect(short.hits.every((h) => h.body === undefined && h.excerpt)).toBe(true);
  });

  it("none if the two searches disagree, unless a reranker has decided", async () => {
    const entries = [entry("sec-word", "Leiter", "Die Leiter alpha."), entry("sec-near", "Beta", "Ein Tritt beta.")];
    const degrees = { alpha: 60, beta: 5 };
    const first = async (opts: Partial<PostgresVecIndexOptions>) => {
      const ix = await index(entries, degrees, opts);
      const { hits } = await ix.query("Leiter", { bundles: UNBUNDLED, texts: TEXTS });
      expect(hits.slice(1).every((h) => h.body === undefined)).toBe(true);
      return { id: hits[0]?.section_id, whole: hits[0]?.body !== undefined };
    };
    expect((await first({})).whole).toBe(false);
    const decided = await first(reranker(async (_q, texts) => texts.map((t) => (t.includes("Leiter") ? 1 : 0))));
    expect(decided).toEqual({ id: "sec-word", whole: true });
    const failed = await first(
      reranker(async () => {
        throw new Error("down");
      }),
    );
    expect(failed.whole).toBe(false);
  });

  it("none at a weak match, whatever the reranker says", async () => {
    const ix = await index(
      [entry("sec-a", "Eins", "Text alpha."), entry("sec-b", "Zwei", "Text beta.")],
      { alpha: 5, beta: 60 },
      reranker(async (_q, texts) => texts.map((_t, i) => 1 - i)),
    );
    const res = await ix.query("Unbekanntes", { bundles: UNBUNDLED, texts: TEXTS });
    expect(res.trust_signal).toBe("weak_match");
    expect(res.hits.every((h) => h.body === undefined && h.excerpt)).toBe(true);
  });
});
