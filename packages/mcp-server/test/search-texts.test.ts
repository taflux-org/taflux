import {
  BundleMap,
  type EdgeHit,
  type IndexPort,
  parseVocabulary,
  type QueryHit,
  readableBundlesFor,
  type StoredSection,
} from "@taflux/knowledge-store";
import { describe, expect, it } from "vitest";
import { searchTextsOp } from "../src/operations/search-texts.js";
import { VOCAB_MD } from "./helpers.js";

/**
 * Which whole texts a search brings along (ADR 0134), in which order, and what
 * happens when there is no room. That the index gives nothing unreadable is
 * tested at the index and in quarantine-agent and m4b-leak-attempts.
 */

const VOCAB = parseVocabulary(VOCAB_MD);
const EXCEPTION = "exception_to";
VOCAB.relations.set(EXCEPTION, { ...[...VOCAB.relations.values()][0]!, role: "exception", reverse: "has_exception" });
const state = { classification: "internal", validity: "current", trust: "confirmed" } as const;
const text = (section_id: string, body: string, over: Partial<StoredSection["state"]> = {}): StoredSection => ({
  file: "a.md",
  section_id,
  title: section_id.toUpperCase(),
  depth: 1,
  body,
  state: { ...state, ...over },
});
const hit = (section_id: string, start: boolean): QueryHit => ({
  file: "a.md",
  section_id,
  title: section_id.toUpperCase(),
  depth: 1,
  summary: "",
  score: 1,
  length: 10,
  state: { ...state },
  excerpt: { from: "match", text: "…" },
  ...(start ? { start: true as const } : {}),
});
const edge = (section_id: string, rel: string, over: Partial<EdgeHit> = {}): EdgeHit => ({
  file: "a.md",
  section_id,
  rel,
  origin: "structure",
  dangling: false,
  validity: "current",
  ...over,
});

function index(
  texts: StoredSection[],
  out: Record<string, EdgeHit[]>,
  back: Record<string, EdgeHit[]> = {},
): IndexPort {
  const unused = () => Promise.reject(new Error("unused"));
  return {
    upsert: unused,
    remove: unused,
    rebuild: unused,
    query: unused,
    outlinks: async (_f, id) => out[id] ?? [],
    backlinks: async (_f, id) => back[id] ?? [],
    readSections: async (asked) => texts.filter((t) => asked.some((a) => a.section_id === t.section_id)),
  };
}
const how = {
  edges: true,
  chars: 1000,
  strict: false,
  readable: readableBundlesFor(new BundleMap([]), "agent"),
  vocab: VOCAB,
};
const ids = (l: { section_id: string }[]) => l.map((x) => x.section_id);

describe("the whole texts of a search", () => {
  it("only the first ones of each arm, and with edges what decides before what stands beside", async () => {
    const ix = index(
      [..."abcdefg"].map((c) => text(c, `text ${c}`)),
      {
        a: [edge("c", "sibling"), edge("d", "parent"), edge("e", "see_also", { origin: "stored" }), edge("b", "next")],
        x: [edge("g", "next")],
      },
      { a: [edge("f", EXCEPTION, { origin: "stored" }), edge("d", "child")] },
    );
    const found = { hits: [hit("a", true), hit("b", false), hit("x", false)] };
    const r = await searchTextsOp(ix, found, how);
    // `f` is the exception, then the note, then the rest; `b` is a hit already.
    expect(ids(r.neighbours)).toEqual(["f", "d", "c", "e"]);
    expect(r.neighbours[0]).toMatchObject({ of: { section_id: "a" }, rel: "has_exception", body: "text f" });
    expect(r.hits.map((h) => [h.section_id, h.body, h.excerpt !== undefined])).toEqual([
      ["a", "text a", false],
      ["b", "text b", false],
      ["x", undefined, true],
    ]);
    const plain = await searchTextsOp(ix, found, { ...how, edges: false });
    expect(plain.neighbours).toEqual([]);
    expect(plain.hits.map((h) => h.body)).toEqual(["text a", undefined, undefined]);
  });

  it("a text without room is named and never cut, and a shorter one still comes", async () => {
    const ix = index([text("a", "x".repeat(50)), text("b", "y".repeat(80)), text("c", "z".repeat(30))], {
      a: [edge("b", "next"), edge("c", "sibling")],
    });
    const r = await searchTextsOp(ix, { hits: [hit("a", true)] }, { ...how, chars: 100 });
    expect(ids(r.neighbours)).toEqual(["c"]);
    expect(r.left_out).toEqual([{ file: "a.md", section_id: "b", title: "B" }]);
    // Not even the first: its excerpt stays.
    const none = await searchTextsOp(ix, { hits: [hit("a", true)] }, { ...how, chars: 40 });
    expect(none.hits[0]).toMatchObject({ excerpt: { text: "…" } });
    expect(none.hits[0]).not.toHaveProperty("body");
  });

  it("nothing superseded, removed, empty or not held here, and with strict nothing unconfirmed", async () => {
    const ix = index(
      [
        text("a", "a"),
        text("old", "o", { validity: "superseded" }),
        text("empty", " "),
        text("open", "u", { trust: "unconfirmed" }),
        text("removed", "r"),
      ],
      {
        a: [
          edge("old", "next"),
          edge("empty", "parent"),
          edge("open", "sibling"),
          edge("removed", "see_also", { origin: "stored", state: "removed" }),
          edge("elsewhere", "see_also", { origin: "stored" }),
        ],
      },
    );
    const r = await searchTextsOp(ix, { hits: [hit("a", true)] }, how);
    expect(ids(r.neighbours)).toEqual(["open"]);
    expect(r.left_out).toEqual([]);
    expect((await searchTextsOp(ix, { hits: [hit("a", true)] }, { ...how, strict: true })).neighbours).toEqual([]);
  });
});
