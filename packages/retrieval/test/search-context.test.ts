import type { EdgeEntry, IndexEntry, QueryOptions } from "@taflux/knowledge-store";
import { BundleMap, RoleRegistry, readableBundlesFor } from "@taflux/knowledge-store";
import { describe, expect, it } from "vitest";
import { HashingEmbedder } from "../src/index.js";
import type { PostgresVecIndexOptions } from "../src/postgres-index.js";
import { pgIndex } from "./pg-index.js";

/**
 * What a search says beside its hits (ADR 0134): the headings above a hit, the
 * first of each arm, and the words that stand nowhere.
 */

const map = new BundleMap(
  [
    { path: "open", bundle_id: "bnd_open", readers: ["everyone"] },
    { path: "closed", bundle_id: "bnd_closed", readers: ["curators"] },
  ],
  new RoleRegistry({ curators: ["human"] }),
);
const AGENT = readableBundlesFor(map, "agent");
const HUMAN = readableBundlesFor(map, "human");

function entry(
  file: string,
  section_id: string,
  title: string,
  body: string,
  over: Partial<IndexEntry> = {},
): IndexEntry {
  const bundle = file.split("/")[0] as string;
  return {
    file,
    section_id,
    title,
    body,
    classification: "internal",
    classification_confirmed: true,
    validity: "current",
    trust: "confirmed",
    trust_admits_cloud: true,
    depth: 1,
    bundle,
    bundle_id: `bnd_${bundle}`,
    readers: map.readersOf(bundle),
    ...over,
  };
}
const parent = (file: string, from: string, to: string): EdgeEntry => ({
  src_file: file,
  src_id: from,
  rel: "parent",
  dst_file: file,
  dst_id: to,
  origin: "structure",
});

const NOTE = "open/entrauchung.md";
const ENTRIES = [
  entry(NOTE, "sec-top", "Entrauchung", "Allgemeines zur Anlage."),
  entry(NOTE, "sec-zweck", "Zweck", "Die Anlage führt Rauch ab."),
  entry(NOTE, "sec-hand", "Handauslösung", "Die Kurbel hängt neben der Tür."),
  entry(NOTE, "sec-alt", "Alte Regel", "Früher galt anderes.", { validity: "superseded" }),
  entry(NOTE, "sec-unterhalt", "Unterhalt", "Der Hauswart schmiert die Lager.", { trust: "unconfirmed" }),
  entry("open/geländer.md", "sec-gel", "Absturzsicherung", "Das Geländer ist hoch genug."),
  entry("closed/geheim.md", "sec-geheim", "Roaming", "Roaming ist im Ausland gesperrt."),
];

async function index(opts: Partial<PostgresVecIndexOptions> = {}, entries = ENTRIES) {
  const ix = await pgIndex({
    embedder: new HashingEmbedder(64),
    fts: { stemmer: "German", stopwords: ["German"] },
    ...opts,
  });
  await ix.rebuild(entries);
  // The last one points at a heading the index does not hold, as one in quarantine.
  await ix.upsertEdges(
    [NOTE],
    [
      parent(NOTE, "sec-hand", "sec-zweck"),
      parent(NOTE, "sec-zweck", "sec-top"),
      parent(NOTE, "sec-unterhalt", "sec-gone"),
    ],
  );
  return ix;
}
const ask = (over: Partial<QueryOptions> = {}): QueryOptions => ({
  bundles: AGENT,
  limit: 1,
  context: true,
  ...over,
});

describe("beside the hits", () => {
  it("the headings above a hit, and none that is not in this index", async () => {
    const ix = await index();
    const r = await ix.query("Kurbel", ask());
    expect(r.hits[0]).toMatchObject({ section_id: "sec-hand", under: ["Entrauchung", "Zweck"] });
    const gone = await ix.query("Hauswart", ask());
    expect(gone.hits[0]?.section_id).toBe("sec-unterhalt");
    expect(gone.hits[0]).not.toHaveProperty("under");
    expect(JSON.stringify(gone)).not.toContain("sec-gone");
  });

  it("nothing of it unless asked for", async () => {
    const r = await (await index()).query("Kurbel Roaming", { bundles: AGENT, limit: 1 });
    expect(r).not.toHaveProperty("words_nowhere");
    expect(r.hits[0]).not.toHaveProperty("under");
    expect(r.hits[0]).not.toHaveProperty("start");
  });

  it("the first of each arm are among the hits and marked, however few hits are asked for", async () => {
    const ix = await index();
    const arms = await ix.meaningArms("Kurbel Rauch", { bundles: AGENT });
    const first = new Set([...arms.fts.slice(0, 2), ...arms.vec.slice(0, 2)].map((k) => k.section_id));
    expect(first.size).toBeGreaterThan(1);
    const r = await ix.query("Kurbel Rauch", ask({ starts: 2, limit: first.size }));
    expect(new Set(r.hits.map((h) => h.section_id))).toEqual(first);
    expect(r.hits.every((h) => h.start)).toBe(true);
    const more = await ix.query("Kurbel Rauch", ask({ starts: 1, limit: 4 }));
    expect(more.hits).toHaveLength(4);
    expect(more.hits.filter((h) => h.start).length).toBeLessThanOrEqual(2);
    expect((await ix.query("Kurbel Rauch", ask({ starts: 3, limit: 1 }))).hits).toHaveLength(1);
  });

  it("words that stand nowhere: not the stopwords, nor other forms, beginnings and titles", async () => {
    const ix = await index();
    const nowhere = async (q: string, over: Partial<QueryOptions> = {}) => (await ix.query(q, ask(over))).words_nowhere;
    expect(await nowhere("Wie wird die Kurbel für Glasfaser benutzt?")).toEqual(["Glasfaser", "benutzt"]);
    expect(await nowhere("die Türen und der Absturz")).toBeUndefined();
    // Only within the folders searched.
    expect(await nowhere("Geländer", { paths: ["open/entrauchung"] })).toEqual(["Geländer"]);
    // Without a stemmer the stopwords are not reported either.
    const plain = await index({ fts: { stopwords: ["German"] } });
    expect((await plain.query("die Kurbel für Glasfaser", ask())).words_nowhere).toEqual(["Glasfaser"]);
  });

  it("a word that only an unreadable bundle has stands nowhere, as one that does not exist", async () => {
    const ix = await index();
    expect((await ix.query("Roaming", ask())).words_nowhere).toEqual(["Roaming"]);
    expect((await ix.query("Roaming", ask({ bundles: HUMAN }))).words_nowhere).toBeUndefined();
  });
});
