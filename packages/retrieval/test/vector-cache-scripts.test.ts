import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Tripwire: scripts/vectors-restore.sh creates the table
 * cache.embeddings exactly as the vector cache does (CachingEmbedder.init),
 * when it loads saved vectors into a database that has none yet
 * (docs/technical/guides/save-the-vectors.md).
 *
 * Why: the index service creates the table only if it is missing
 * (`CREATE TABLE IF NOT EXISTS`). A table the script made with other
 * columns or another key would stay, and the cache would fail on it, or
 * keep two vectors for one text.
 */

const ROOT = join(import.meta.dirname, "..", "..", "..");
// Up to the line that holds only the closing parenthesis.
const TABLE = /CREATE TABLE IF NOT EXISTS cache\.embeddings \(\s*\n([\s\S]*?)\n\s*\)/;
const norm = (s: string) => s.replace(/\s+/g, " ").trim();

function definitionIn(path: string): string {
  const m = TABLE.exec(readFileSync(join(ROOT, path), "utf8"));
  expect(m, `${path}: no CREATE TABLE cache.embeddings`).not.toBeNull();
  return norm(m![1]!);
}

describe("the scripts for saved vectors", () => {
  it("create cache.embeddings as the vector cache does", () => {
    const cache = definitionIn("packages/retrieval/src/embedding-cache.ts");
    expect(cache).toContain("PRIMARY KEY (input_hash, model, prep_version)");
    expect(definitionIn("scripts/vectors-restore.sh")).toBe(cache);
  });

  it("load with the index service stopped, add only, and keep the reading role out", () => {
    const script = readFileSync(join(ROOT, "scripts/vectors-restore.sh"), "utf8");
    // Refused while the index service runs: it would compute anyway.
    expect(script).toMatch(/label=com\.docker\.compose\.service=taflux-indexer/);
    // Adds, never replaces: a vector already there stays.
    expect(script).toContain("ON CONFLICT DO NOTHING");
    expect(script).not.toMatch(/\b(DELETE|TRUNCATE|DROP)\b/);
    // The reading role gets no right on the cache (ADR 0022).
    expect(script).toContain("REVOKE ALL ON cache.embeddings FROM taflux_closed");
    expect(script).toContain("REVOKE ALL ON SCHEMA cache FROM taflux_closed");
  });
});
