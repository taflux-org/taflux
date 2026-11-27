/**
 * §6 OKF interoperability harness (G-okf-interop-ci).
 *
 * Reads an OKF bundle in the taflux-okf/1 profile, and checks it from both
 * sides:
 *   1. taflux  — every knowledge file passes the commit gate (round trip,
 *                derivations, vocabulary);
 *   2. OKF     — an independent consumer, written from the pinned spec text
 *                (docs/okf/okf-v0.2.md) with a plain YAML parser, finds every
 *                file conformant (§11);
 *   3. index   — the sections are indexed (hashing embedder) and a sample
 *                query returns a cited hit. Since 2026-11-20 in a fresh
 *                PostgreSQL test database (TAFLUX_TEST_PG_URL, TEST.md);
 *                until then in SQLite in memory.
 *
 * Fixture-bound, and reported as such. There is no pinned OKF commit: OKF has
 * no reference implementation to pin. (This comment used to promise one "in
 * CI"; no workflow ever pinned it.) The spec text is pinned in the repository
 * instead, and the consumer checker is the stand-in for a foreign reader.
 *
 * Exit non-zero on any failure so CI fails loudly.
 */

import { readFile, readdir } from "node:fs/promises";
import { join, relative, sep } from "node:path";

import {
  parseDocument,
  noteStateOf,
  parseVocabulary,
  runCommitGate,
  assertOkfMinimum,
  isKnowledgePath,
  isViewPath,
  isSchemaPath,
  type Vocabulary,
} from "@taflux/knowledge-store";
import {
  PostgresVecIndex,
  HashingEmbedder,
  entriesForNote,
} from "@taflux/retrieval";
import {
  freshTestDatabase,
  prepareTestTemplate,
} from "@taflux/retrieval/testing";
// The consumer checker is test code of the library, on purpose not exported
// from it: it must not share code with the reader it checks.
import { okfProblems } from "../../knowledge-store/test/okf-consumer.js";
import { BundleMap, readableBundlesFor } from "@taflux/knowledge-store";

// These tests index no bundle manifests: every entry belongs to no bundle,
// and in a tree without bundles everything is readable (readableBundlesFor).
const UNBUNDLED = readableBundlesFor(new BundleMap([]), "agent");

async function walk(
  root: string,
  dir = root,
  out: string[] = [],
): Promise<string[]> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.name === ".git" || e.name === "node_modules") continue;
    const abs = join(dir, e.name);
    if (e.isDirectory()) await walk(root, abs, out);
    else out.push(relative(root, abs).split(sep).join("/"));
  }
  return out;
}

async function main(bundleRoot: string): Promise<void> {
  const files = (await walk(bundleRoot)).sort();
  const vocabPath = files.find((f) => f === "schema/vocabulary.md");
  const vocab: Vocabulary = vocabPath
    ? parseVocabulary(await readFile(join(bundleRoot, vocabPath), "utf8"))
    : parseVocabulary("---\ntype: schema\n---\n");

  const allEntries = [];
  let linted = 0;
  const problems: string[] = [];

  for (const rel of files) {
    if (!rel.endsWith(".md")) continue;
    const md = await readFile(join(bundleRoot, rel), "utf8");
    // The bundle root is the walk root: "" is the only bundle-root index.
    problems.push(...okfProblems(rel, md, (d) => d === "" || d === "."));
    if (!isKnowledgePath(rel) || isViewPath(rel) || isSchemaPath(rel)) {
      if (!/(^|\/)index\.md$/.test(rel))
        assertOkfMinimum(rel, parseDocument(md));
      linted++;
      continue;
    }
    const doc = parseDocument(md);
    runCommitGate(rel, doc, vocab, { treeFiles: files });
    linted++;
    allEntries.push(...entriesForNote(rel, doc, noteStateOf(doc)));
  }
  if (problems.length > 0) {
    throw new Error(`not OKF-conformant:\n  ${problems.join("\n  ")}`);
  }

  await prepareTestTemplate();
  const db = await freshTestDatabase("okf");
  const index = new PostgresVecIndex({
    embedder: new HashingEmbedder(256),
    url: db.url,
  });
  let result;
  try {
    await index.rebuild(allEntries);
    result = await index.query("hybrid retrieval RRF", {
      bundles: UNBUNDLED,
      mode: "permissive",
    });
  } finally {
    await index.close();
    await db.drop();
  }
  if (result.hits.length === 0) {
    throw new Error("OKF interop: query returned no hits");
  }
  const cited = result.hits[0]!;
  console.log(
    `OKF interop (fixture-bound): linted ${linted} files, OKF-conformant, ` +
      `indexed ${allEntries.length} sections, ` +
      `top hit ${cited.file}#${cited.section_id} "${cited.title}".`,
  );
}

const root = process.argv[2] ?? "fixtures/okf-example";
main(root).catch((err) => {
  console.error(
    "OKF interop FAILED:",
    err instanceof Error ? err.message : err,
  );
  process.exit(1);
});
