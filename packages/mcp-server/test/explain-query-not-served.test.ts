import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, it, expect } from "vitest";

/**
 * Tripwire (docs/entwurf/suche-nach-bedeutung-im-editor.md#tfx-763abe9,
 * point 1): the measuring aid `PostgresVecIndex.explainQuery` reports the
 * values of every section a search ranked, also of sections it did not
 * deliver, and lets the caller force the reranker. It exists for the test
 * searches only. If a tool, an endpoint or the index service called it, a
 * caller could see more than the search answers and choose what the
 * operator set (`TAFLUX_RERANK_WHEN`). Nothing under `src/` may name it;
 * the test searches under `test/quality/` do.
 */

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sourceFiles(join(dir, e.name))
      : e.name.endsWith(".ts")
        ? [join(dir, e.name)]
        : [],
  );
}

describe("the measuring aid stays out of the server", () => {
  it("no source file of the server calls explainQuery, the test searches do", () => {
    const pkg = join(import.meta.dirname, "..");
    const naming = (files: string[]): string[] =>
      files
        .filter((f) => readFileSync(f, "utf8").includes("explainQuery"))
        .map((f) => relative(pkg, f));
    // The protecting side: the server's code does not name it.
    expect(naming(sourceFiles(join(pkg, "src")))).toEqual([]);
    // The useful side: the search for the name works, it finds the caller.
    expect(naming(sourceFiles(join(pkg, "test", "quality")))).toEqual([
      "test/quality/search.quality.ts",
    ]);
  });
});
