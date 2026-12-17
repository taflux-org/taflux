import { describe, it, expect } from "vitest";

import {
  BundleMap,
  RoleRegistry,
  readableBundlesFor,
  type IndexEntry,
} from "@taflux/knowledge-store";

import { HashingEmbedder } from "../src/index.js";
import type { NoteRows, PostgresVecIndex } from "../src/postgres-index.js";
import { pgIndex } from "./pg-index.js";

/**
 * A search narrowed to some sections or folders (ADR 0072): the word
 * search keeps its best among the sections let through; the vector
 * index with pgvector's iterative scan first; when it finds too few, the
 * request compared with every section let through, up to `exactLimit` of
 * them or when the caller asks for `thorough`; above it, the result says
 * `vector_incomplete`.
 *
 * The stage: one bundle, one partition. 300 sections about zebras, and a
 * folder `big/far/` with five sections about something else. A request
 * about zebras, narrowed to that folder: the index's nearest sections are
 * all zebras, so with `maxScanTuples: 1` it stops before it reaches the
 * folder. Both sides in each test: what the person is told, and that the
 * sections of the folder come back when they are compared.
 */

const MAP = new BundleMap(
  [{ path: "big", bundle_id: "bnd_big", readers: ["everyone"] }],
  new RoleRegistry({}),
);
const READER = readableBundlesFor(MAP, "agent");

function note(file: string, id: string, body: string): NoteRows {
  const entry: IndexEntry = {
    file,
    section_id: id,
    title: body,
    body,
    classification: "internal",
    classification_confirmed: true,
    validity: "current",
    trust: "confirmed",
    trust_admits_cloud: true,
    depth: 1,
    bundle: "big",
    bundle_id: "bnd_big",
    readers: ["everyone"],
  };
  return { file, entries: [entry], edges: [] };
}

const FAR = [0, 1, 2, 3, 4].map((i) => ({
  file: `big/far/q${i}.md`,
  section_id: `sec-far-${i}`,
}));

async function staged(opts: { exactLimit: number }): Promise<PostgresVecIndex> {
  const index = await pgIndex({
    embedder: new HashingEmbedder(16),
    maxScanTuples: 1,
    exactLimit: opts.exactLimit,
  });
  const notes: NoteRows[] = [];
  for (let i = 0; i < 300; i++) {
    notes.push(note(`big/zebra/z${i}.md`, `sec-zebra-${i}`, `zebra crossing stripes ${i}`));
  }
  // One mention of «zebra» in a long text: by words far behind the 300
  // zebras of the same partition.
  notes.push(
    note(
      "big/near/n.md",
      "sec-near",
      "A long text about shafts, bearings, lubrication, housings and seals; in passing also a zebra.",
    ),
  );
  // Starts like the folder, but is not in it: `paths` are folders.
  notes.push(note("big/farm.md", "sec-farm", "quantum flux reactor farm"));
  for (const [i, f] of FAR.entries()) {
    notes.push(note(f.file, f.section_id, `quantum flux reactor ${i}`));
  }
  await index.applyChanges({ notes, removed: [], commit: "c1", replaceAll: true });
  return index;
}

const farOf = (hits: { file: string }[]) =>
  hits.map((h) => h.file).filter((f) => f.startsWith("big/far/")).sort();

describe("a search narrowed to a folder (ADR 0072)", () => {
  it("more sections let through than exactLimit: says vector_incomplete; with thorough every one is compared", async () => {
    const index = await staged({ exactLimit: 2 });
    for (const narrow of [{ only: FAR }, { paths: ["big/far/"] }]) {
      const quick = await index.query("zebra crossing", { bundles: READER, limit: 10, ...narrow });
      expect(quick.vector_incomplete, JSON.stringify(narrow)).toBe(true);
      // Nothing outside the narrowing, also not the zebras the index found.
      expect(quick.hits.every((h) => h.file.startsWith("big/far/"))).toBe(true);
      const thorough = await index.query("zebra crossing", {
        bundles: READER,
        limit: 10,
        thorough: true,
        ...narrow,
      });
      expect(thorough.vector_incomplete).toBeUndefined();
      expect(farOf(thorough.hits)).toEqual(FAR.map((f) => f.file).sort());
      // `big/farm.md` begins with `big/far` but is not in the folder.
      expect(thorough.hits.map((h) => h.file)).not.toContain("big/farm.md");
    }
  });

  it("at most exactLimit sections let through: every one is compared without asking, and nothing is said", async () => {
    const index = await staged({ exactLimit: 5 });
    const res = await index.query("zebra crossing", { bundles: READER, limit: 10, paths: ["big/far/"] });
    expect(res.vector_incomplete).toBeUndefined();
    expect(farOf(res.hits)).toEqual(FAR.map((f) => f.file).sort());
  });

  it("the arms of the editor's mixed list say the same", async () => {
    const index = await staged({ exactLimit: 2 });
    const quick = await index.meaningArms("zebra crossing", { bundles: READER, only: FAR });
    expect(quick.incomplete).toBe(true);
    expect(quick.vec.every((v) => v.file.startsWith("big/far/"))).toBe(true);
    const thorough = await index.meaningArms("zebra crossing", { bundles: READER, only: FAR, thorough: true });
    expect(thorough.incomplete).toBeUndefined();
    expect(thorough.vec.map((v) => v.file).sort()).toEqual(FAR.map((f) => f.file).sort());
  });

  it("the word search keeps its best sections among those let through, not among the whole partition", async () => {
    // pg_search keeps its best `limit` (50) inside its own scan. The
    // narrowing must reach that scan; applied afterwards, the 300 zebras
    // take the 50 places and the one section of big/near/ is gone.
    const index = await staged({ exactLimit: 5 });
    const near = [{ file: "big/near/n.md", section_id: "sec-near" }];
    const arms = await index.meaningArms("zebra", { bundles: READER, only: near });
    expect(arms.fts.map((k) => k.section_id)).toEqual(["sec-near"]);
    const byPath = await index.query("zebra", { bundles: READER, paths: ["big/near/"] });
    expect(byPath.hits.map((h) => h.section_id)).toEqual(["sec-near"]);
    // And without narrowing the zebras still come first.
    const all = await index.meaningArms("zebra", { bundles: READER });
    expect(all.fts[0]!.section_id).toMatch(/^sec-zebra-/);
  });

  it("a folder the person may not read finds nothing, as one that does not exist", async () => {
    const index = await staged({ exactLimit: 5 });
    const nobody = readableBundlesFor(
      new BundleMap([{ path: "big", bundle_id: "bnd_big", readers: ["planung"] }], new RoleRegistry({ planung: [] })),
      "agent",
    );
    const locked = await index.query("quantum flux", { bundles: nobody, paths: ["big/far/"], thorough: true });
    const missing = await index.query("quantum flux", { bundles: READER, paths: ["big/nowhere/"], thorough: true });
    expect(locked.hits).toEqual([]);
    expect(missing.hits).toEqual([]);
    expect(locked.vector_incomplete).toBeUndefined();
    // And the reader finds the folder's sections by words and by meaning.
    const open = await index.query("quantum flux", { bundles: READER, paths: ["big/far/"] });
    expect(farOf(open.hits)).toEqual(FAR.map((f) => f.file).sort());
  });
});
