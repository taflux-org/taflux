import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import pg from "pg";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { readableBundlesFor, termForRole } from "@taflux/knowledge-store";
import { HashingEmbedder, PostgresCatalog, PostgresVecIndex } from "@taflux/retrieval";

import { buildServer } from "../src/server.js";
import { configuredVectorTuning } from "../src/operations.js";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";
import { testIndexHarness } from "../src/indexer/test-harness.js";
import { copyKgiRepo, KGI_ALL } from "./helpers.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { loadBundleMap } from "../src/bundle-registry.js";
import { loadVocabulary } from "../src/operations/write-path.js";
import {
  hiddenFromDirectory,
  precedenceFor,
  type PrecedenceHidden,
} from "../src/operations/precedence.js";

/**
 * `precedence_hidden` from the directory gives the counts the search index
 * gave (Schritt 10, decided 2026-11-21). Until then `read_note` and the
 * editor's lists counted them with two index queries per section
 * (`precedenceFor`); now one query in the directory for many sections
 * (`hiddenFromDirectory`). Both are run here on the demo «Ingenieurbüro»
 * for every note and every person of the scenario (each with other
 * bundles readable), and must agree. And it must mean something: the demo
 * has hidden edges for some of them.
 */

let dir: string;
let root: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "taflux-hidden-"));
  root = join(dir, "repo");
  await copyKgiRepo(root);
  // What the demo lacks (Gegenprobe 2026-11-21): edges from an open bundle
  // into a closed one, to a current section (counts) and to an archived
  // one (does not: the search never serves the archive as current).
  const vocab = await loadVocabulary(new BundleFileSystem(root));
  const exc = termForRole(vocab, "exception")!;
  const contra = termForRole(vocab, "contradiction")!;
  const st = (id: string, validity: string, edges = "") =>
    `    - { id: ${id}, validity: ${validity}, tier: binding, classification: internal, curation: human_only${edges} }`;
  await writeFile(join(root, "geschaeftsleitung", "verdeckt.md"), `---\ntitle: Verdeckt\ntaflux:\n  sections:\n${st("sec-6e0001", "current")}\n${st("sec-6e0002", "retired")}\n---\n\n## Gilt {#sec-6e0001}\n\nA.\n\n## Archiv {#sec-6e0002}\n\nB.\n`);
  // A bare id names a section of the same file (OKF), so the last edge
  // points nowhere and counts in neither.
  const gl = (await loadBundleMap(new BundleFileSystem(root))).byPath("geschaeftsleitung")!.bundle_id;
  await writeFile(join(root, "grundlagen", "offen.md"), `---\ntitle: Offen\ntaflux:\n  sections:\n${st("sec-6e0003", "current", `, edges: [{ type: ${exc}, to: "${gl}:sec-6e0001", state: confirmed }, { type: ${exc}, to: "${gl}:sec-6e0002", state: confirmed }, { type: ${contra}, to: "${gl}:sec-6e0002", state: confirmed }, { type: ${contra}, to: sec-6e0001, state: confirmed }]`)}\n---\n\n## Offen {#sec-6e0003}\n\nC.\n`);
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  execFileSync("git", ["-C", root, "add", "-A"], { env });
  execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@taflux.test", "commit", "-q", "-m", "hidden"], { env });
  // One call reads the repository into index and directory (harness).
  // The demo tree has roles; since ADR 0051 they apply (a person in every group).
  const asker = KGI_ALL;
  const server = buildServer({
    currentPerson: () => asker,
    bundleRoot: root,
    author: { name: "t", email: "t@taflux.test" },
    actor: "human",
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "hidden-test", version: "0" });
  await Promise.all([server.connect(b), client.connect(a)]);
  await client.callTool({ name: "directory_overview", arguments: {} });
  await client.close();
  await server.close();
}, 300_000);

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("hidden precedence edges, from the directory and from the index", () => {
  it("agree for every note and every person of the demo", async () => {
    await testIndexHarness()!.settled(root);
    const url = testIndexHarness()!.databaseUrlFor(root, "local");
    // The settings the harness built the index with (from the environment).
    const index = new PostgresVecIndex({
      url,
      embedder: new HashingEmbedder(),
      readOnly: true,
      ...configuredVectorTuning(),
    });
    const store = new PostgresCatalog(url, { readOnly: true });
    const fs = new BundleFileSystem(root);
    const bundleMap = await loadBundleMap(fs);
    const vocab = await loadVocabulary(fs);
    const terms = {
      contradiction: termForRole(vocab, "contradiction"),
      exception: termForRole(vocab, "exception"),
      refinement: termForRole(vocab, "refinement"),
    };
    const db = new pg.Client({ connectionString: url });
    await db.connect();
    const all = (await db.query<{ b: string }>("SELECT DISTINCT bundle_id AS b FROM catalog.sections")).rows.map((r) => r.b);
    await db.end();
    const sections = (
      await store.findSections({ readable: all, roles: { contradiction: [], exception: [] } })
    ).rows.map((r) => ({ file: r.path, section_id: r.section_id, state: { validity: r.validity as "current" } }));
    let nonEmpty = 0;
    try {
      for (const [id, p] of Object.entries(KGI_PEOPLE!)) {
        const who = { id, name: p.name, groups: p.groups };
        const readableIds = readableBundlesFor(bundleMap, who).ids;
        const readable = new Set(readableIds);
        const old = new Map<string, PrecedenceHidden[]>();
        await precedenceFor(index, sections, terms, (f) => readable.has(bundleMap.bundleOf(f)?.bundle_id ?? ""), old);
        const now = await hiddenFromDirectory(store, sections, terms, readableIds);
        expect(Object.fromEntries(now), id).toEqual(Object.fromEntries(old));
        nonEmpty += old.size;
      }
    } finally {
      await store.close();
      await index.close?.();
    }
    expect(nonEmpty).toBeGreaterThan(0);
    // The hand-written case: someone who reads grundlagen but not
    // geschaeftsleitung sees one hidden exception (to the current section),
    // not three (the archived far end does not count).
    const outsider = Object.entries(KGI_PEOPLE!).find(([, p]) => {
      const ids = new Set(readableBundlesFor(bundleMap, { id: "x", name: "x", groups: p.groups }).ids);
      return ids.has(bundleMap.byPath("grundlagen")!.bundle_id) && !ids.has(bundleMap.byPath("geschaeftsleitung")!.bundle_id);
    });
    expect(outsider).toBeDefined();
    const ids = readableBundlesFor(bundleMap, { id: "x", name: "x", groups: outsider![1].groups }).ids;
    await testIndexHarness()!.settled(root);
    const mine = await hiddenFromDirectory(
      new PostgresCatalog(testIndexHarness()!.databaseUrlFor(root, "local"), { readOnly: true }),
      [{ file: "grundlagen/offen.md", section_id: "sec-6e0003", state: { validity: "current" } }],
      terms,
      ids,
    );
    expect(mine.get("grundlagen/offen.md#sec-6e0003")).toEqual([{ kind: "exception_to", count: 1 }]);
  }, 300_000);
});
