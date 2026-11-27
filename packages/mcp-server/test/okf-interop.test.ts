import { describe, it, expect } from "vitest";
import { readFile, readdir } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import {
  parseDocument,
  noteStateOf,
  parseVocabulary,
  runCommitGate,
  canonicalHeaderMismatch,
  isKnowledgePath,
  type Ref,
} from "@taflux/knowledge-store";
import {
  PostgresVecIndex,
  HashingEmbedder,
  entriesForNote,
  edgesForNote,
} from "@taflux/retrieval";
import { freshTestDatabase } from "@taflux/retrieval/testing";
import {
  okfProblems,
  consumerView,
} from "../../knowledge-store/test/okf-consumer.js";
import { BundleMap, readableBundlesFor } from "@taflux/knowledge-store";

// These tests index no bundle manifests: every entry belongs to no bundle,
// and in a tree without bundles everything is readable (readableBundlesFor).
const UNBUNDLED = readableBundlesFor(new BundleMap([]), "agent");

/**
 * G-okf-interop-ci, fixture-bound: the example bundle passes the taflux gate,
 * an independent OKF consumer (written from docs/okf/okf-v0.2.md) finds it
 * conformant, and it indexes and answers a query.
 *
 * Before taflux-okf/1 the fixture had sidecars and the test rebuilt the
 * frontmatter aggregate from them ("import"); the header is the state now,
 * and a stored `mentions` edge with a mirror on the far end was the graph.
 * Mentions are computed from the text (entwurf §2.5), so the same claim — the
 * cross-file mention is readable from the target's end — is checked against
 * the computed edge.
 */

const HERE = fileURLToPath(new URL(".", import.meta.url));
const BUNDLE = join(HERE, "..", "..", "..", "fixtures", "okf-example");

async function walk(
  root: string,
  dir = root,
  out: string[] = [],
): Promise<string[]> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.name === ".git" || e.name === "node_modules") continue;
    // macOS writes `.DS_Store` into folders opened in the Finder, again and
    // again; on a local disk there is no supported way to stop it. Not
    // content: git ignores it (.gitignore), so the tree compared here skips
    // it too (2026-11-11; before, the test failed on a Mac with it there).
    if (e.name === ".DS_Store") continue;
    const abs = join(dir, e.name);
    if (e.isDirectory()) await walk(root, abs, out);
    else out.push(relative(root, abs).split(sep).join("/"));
  }
  return out.sort();
}

describe("G-okf-interop-ci (fixture-bound)", () => {
  it("is conformant for an independent OKF consumer, and has no sidecar", async () => {
    const files = await walk(BUNDLE);
    expect(files.some((f) => f.endsWith(".meta.yaml"))).toBe(false);
    for (const rel of files.filter((f) => f.endsWith(".md"))) {
      const md = await readFile(join(BUNDLE, rel), "utf8");
      expect(okfProblems(rel, md, (d) => d === "")).toEqual([]);
    }
    // Nothing confirmed in the fixture: a foreign reader sees it as such.
    const glossary = await readFile(
      join(BUNDLE, "knowledge/glossary.md"),
      "utf8",
    );
    expect(consumerView(glossary)).toEqual({
      type: "concept",
      tier: "unverified",
      status: "draft",
    });
  });

  it("passes the gate, indexes, and keeps the cross-file mention", async () => {
    const files = await walk(BUNDLE);
    const vocab = parseVocabulary(
      await readFile(join(BUNDLE, "schema/vocabulary.md"), "utf8"),
    );
    const notes = [];
    for (const rel of files) {
      if (!rel.endsWith(".md") || !isKnowledgePath(rel)) continue;
      if (rel.startsWith("schema/")) continue;
      const md = await readFile(join(BUNDLE, rel), "utf8");
      expect(canonicalHeaderMismatch(md), rel).toBeNull();
      const doc = parseDocument(md);
      expect(() =>
        runCommitGate(rel, doc, vocab, { treeFiles: files }),
      ).not.toThrow();
      notes.push({ rel, doc, note: noteStateOf(doc) });
    }
    const idToFile = new Map<string, string>();
    for (const n of notes) {
      for (const s of n.note.sections) idToFile.set(s.id, n.rel);
    }
    const locate = (ref: Ref) => idToFile.get(ref.sectionId);

    // Until 2026-11-20 SQLite in memory; the index the deployment runs since.
    const db = await freshTestDatabase("okf");
    const index = new PostgresVecIndex({
      embedder: new HashingEmbedder(256),
      url: db.url,
    });
    await index.rebuild(
      notes.flatMap((n) => entriesForNote(n.rel, n.doc, n.note)),
    );
    await index.upsertEdges(
      notes.map((n) => n.rel),
      notes.flatMap((n) => edgesForNote(n.rel, n.doc, n.note, locate)),
    );
    const res = await index.query("hybrid retrieval RRF", {
      bundles: UNBUNDLED,
      mode: "permissive",
    });
    const inward = await index.backlinks("knowledge/glossary.md", "sec-a10001");
    await index.close();
    await db.drop();

    expect(res.hits.length).toBeGreaterThan(0);
    expect(res.hits[0]!.section_id).toBeTruthy();
    expect(inward.map((e) => e.rel)).toContain("mentions");
    expect(inward[0]!.file).toBe("knowledge/retrieval.md");
    // The link in the text is the only place the mention is written: the
    // header stores no edge for it, at either end.
    for (const n of notes) {
      expect(n.note.sections.every((s) => !s.edges)).toBe(true);
    }
  });
});
