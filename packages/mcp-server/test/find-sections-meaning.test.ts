import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { PostgresVecIndex } from "@taflux/retrieval";

import { makeBundle, connectAs, noteText, REPO_MD, type Bundle } from "./helpers.js";

/**
 * The editor's search field by meaning (docs/entwurf/suche-nach-bedeutung-
 * im-editor.md): `find_sections` with
 * `ranking: "meaning"`.
 *
 * The tests run with the `hashing` embedder, which is not semantic: they
 * pin the way (filters before ranking, reader circle, views, no delivery
 * line, fallback), not the quality of the ranking.
 *
 * Tripwires: the first case is the user's main condition: a
 * filter on a folder still finds that folder's sections when more than a
 * search's candidates (50 per arm) match better elsewhere.
 */

const ROLES = `---\ntype: schema\ngroups:\n  menschen: [human]\n  andere: [jemand]\n---\n\n# Roles\n`;

let bundle: Bundle;

function note(title: string, id: string, body: string, extra: Record<string, unknown> = {}): string {
  return noteText({
    title,
    body: `## ${title} {#${id}}\n\n${body}`,
    sections: [{ id, ...extra }],
  });
}

beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/repo.md", REPO_MD);
  await bundle.write("schema/roles.md", ROLES);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "roles"]);
  const { client, close } = await connectAs(bundle.root, "human");
  for (const [path, readers] of [
    ["viel", ["everyone"]],
    ["klein", ["everyone"]],
    ["geheim", ["andere"]],
  ] as const) {
    const res = await client.callTool({
      name: "create_bundle",
      arguments: { path, readers: [...readers], maintainers: [...readers] },
    });
    expect((res as { isError?: boolean }).isError, JSON.stringify(res)).not.toBe(true);
  }
  await close();
  // 60 sections that match «Zahnrad» far better than the two in klein/.
  for (let i = 0; i < 60; i++) {
    const id = `sec-7a${i.toString(16).padStart(4, "0")}`;
    await bundle.write(
      `viel/zahnrad-${i}.md`,
      note(`Zahnrad ${i}`, id, "Zahnrad Zahnrad Zahnrad. Das Zahnrad greift ins Zahnrad."),
    );
  }
  await bundle.write(
    "klein/getriebe.md",
    note(
      "Getriebe",
      "sec-7b0001",
      "Ein langer Text über Wellen, Lager, Schmierung, Gehäuse und Dichtungen; " +
        "nebenbei auch ein Zahnrad.",
    ),
  );
  await bundle.write(
    "klein/alt.md",
    note("Altes Zahnrad", "sec-7b0002", "Das alte Zahnrad galt bis 2020.", {
      validity: "archive",
    }),
  );
  await bundle.write("geheim/x.md", note("Geheimes Zahnrad", "sec-7c0001", "Zahnrad geheim."));
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "zahnraeder"]);
});

afterEach(async () => {
  await bundle.cleanup();
});

type Res = { isError?: boolean; structuredContent?: Record<string, unknown> };

async function find(args: Record<string, unknown>): Promise<Res> {
  const c = await connectAs(bundle.root, "human");
  try {
    const r = (await c.client.callTool({ name: "find_sections", arguments: args })) as Res;
    expect(r.isError, JSON.stringify(r).slice(0, 400)).not.toBe(true);
    return r;
  } finally {
    await c.close();
  }
}

const idsOf = (r: Res) =>
  ((r.structuredContent?.["rows"] ?? []) as { id: string }[]).map((x) => x.id);

describe("find_sections ranked by meaning", () => {
  it("a filter on a folder finds that folder's section, though 60 elsewhere match better", async () => {
    // What the search by meaning itself got and found, not only the list:
    // the literal hits follow the ranked ones and would hide a miss. The
    // editor's list is the mixed one (both arms apart, `meaningArms`;
    // docs/entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4).
    const original = PostgresVecIndex.prototype.meaningArms;
    const seen: { only?: readonly { section_id: string }[]; hits: string[] }[] = [];
    PostgresVecIndex.prototype.meaningArms = async function (this: PostgresVecIndex, q, opts) {
      const res = await original.call(this, q, opts);
      const hits = [...new Set([...res.fts, ...res.vec].map((h) => h.section_id))];
      seen.push({ ...(opts.only ? { only: opts.only } : {}), hits });
      return res;
    };
    // And inside the search: both arms get the list, before ranking (with
    // the test embedder, which is not semantic, a miss of both arms cannot
    // be staged reliably, so the way is pinned as well). The vector arm
    // takes the narrowed way (ADR 0072: the index with the list as a
    // condition, exact when it finds too few), never the unnarrowed one.
    const arms = PostgresVecIndex.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    const bm25 = arms["bm25Keys"]!;
    const exact = arms["narrowedVectorKeys"]!;
    const approx = arms["vectorKeys"]!;
    const calls: string[] = [];
    arms["bm25Keys"] = function (this: unknown, ...a: unknown[]) {
      calls.push(a[4] ? "bm25 with only" : "bm25 without only");
      return bm25.apply(this, a);
    };
    arms["narrowedVectorKeys"] = function (this: unknown, ...a: unknown[]) {
      calls.push("vector narrowed to only");
      return exact.apply(this, a);
    };
    arms["vectorKeys"] = function (this: unknown, ...a: unknown[]) {
      calls.push("vector by index");
      return approx.apply(this, a);
    };
    let r: Res;
    try {
      r = await find({ words: ["Zahnrad"], ranking: "meaning", filters: { folder: ["klein"] } });
    } finally {
      PostgresVecIndex.prototype.meaningArms = original;
      Object.assign(arms, { bm25Keys: bm25, narrowedVectorKeys: exact, vectorKeys: approx });
    }
    expect(calls.sort()).toEqual(["bm25 with only", "vector narrowed to only"]);
    expect(r.structuredContent?.["ranked_by_meaning"]).toBe(true);
    // The filter reached the search before ranking: only klein's sections.
    expect(seen).toHaveLength(1);
    expect(seen[0]!.only?.map((o) => o.section_id).sort()).toEqual(["sec-7b0001", "sec-7b0002"]);
    // And the search by meaning itself found both sections of klein/ —
    // with the filter applied only afterwards, the 60 better ones of
    // viel/ would have taken every candidate's place.
    expect([...seen[0]!.hits].sort()).toEqual(["sec-7b0001", "sec-7b0002"]);
    expect(idsOf(r)).toContain("sec-7b0001");
    // Only klein/: nothing from viel/ gets past the filter.
    expect(idsOf(r).every((id) => id.startsWith("sec-7b"))).toBe(true);
  });

  it("without filters ranks over every readable bundle, one page", async () => {
    const r = await find({ words: ["Zahnrad"], ranking: "meaning" });
    expect(r.structuredContent?.["ranked_by_meaning"]).toBe(true);
    const ids = idsOf(r);
    expect(ids.length).toBeGreaterThan(50);
    expect(ids.length).toBeLessThanOrEqual(100);
  });

  it("never shows a section of a bundle the asker may not read", async () => {
    const all = idsOf(await find({ words: ["Zahnrad", "geheim"], ranking: "meaning" }));
    expect(all).not.toContain("sec-7c0001");
    const narrowed = idsOf(
      await find({ words: ["geheim"], ranking: "meaning", filters: { folder: ["geheim"] } }),
    );
    expect(narrowed).toEqual([]);
  });

  it("the view «all» finds an archived section, the view «current» does not", async () => {
    const all = idsOf(
      await find({ words: ["altes Zahnrad"], ranking: "meaning", filters: { folder: ["klein"] } }),
    );
    expect(all).toContain("sec-7b0002");
    const current = idsOf(
      await find({
        words: ["altes Zahnrad"],
        ranking: "meaning",
        view: "current",
        filters: { folder: ["klein"] },
      }),
    );
    expect(current).not.toContain("sec-7b0002");
  });

  it("writes no delivery line", async () => {
    const before = await deliveryLines();
    await find({ words: ["Zahnrad"], ranking: "meaning" });
    expect(await deliveryLines()).toBe(before);
  });

  it("thorough on a filtered list that shows nothing brings the nearest sections of the filter by meaning (ADR 0072)", async () => {
    // A word that stands nowhere: nothing by words, and by meaning nothing
    // above the bound. The list is empty; asked thoroughly, it shows the
    // sections of klein/ nearest by meaning, and only those.
    const quick = await find({ words: ["qxzvwk"], ranking: "meaning", filters: { folder: ["klein"] } });
    expect(quick.structuredContent?.["ranked_by_meaning"]).toBe(true);
    expect(idsOf(quick)).toEqual([]);
    const thorough = await find({
      words: ["qxzvwk"],
      ranking: "meaning",
      filters: { folder: ["klein"] },
      thorough: true,
    });
    expect(idsOf(thorough).length).toBeGreaterThan(0);
    expect(idsOf(thorough).every((id) => id.startsWith("sec-7b"))).toBe(true);
    expect(thorough.structuredContent?.["meaning_rows"]).toEqual(
      expect.arrayContaining([expect.stringMatching(/^klein\//)]),
    );
  });

  it("falls back to the literal list when the search by meaning cannot run, and says so", async () => {
    const original = PostgresVecIndex.prototype.meaningArms;
    PostgresVecIndex.prototype.meaningArms = () => Promise.reject(new Error("no embedding service"));
    try {
      const r = await find({ words: ["Zahnrad"], ranking: "meaning", filters: { folder: ["klein"] } });
      expect(r.structuredContent?.["meaning_unavailable"]).toBe(true);
      expect(r.structuredContent?.["ranked_by_meaning"]).toBeUndefined();
      expect(idsOf(r)).toContain("sec-7b0001");
    } finally {
      PostgresVecIndex.prototype.meaningArms = original;
    }
  });

  it("the mixed list says which rows came by meaning and how many make the first view", async () => {
    const r = await find({ words: ["Zahnrad"], ranking: "meaning" });
    const sc = r.structuredContent!;
    const rows = (sc["rows"] ?? []) as { file: string; id: string }[];
    const byMeaning = new Set(sc["meaning_rows"] as string[]);
    const compact = sc["compact"] as number;
    // Block 1 holds at least the 3 best word hits; the first view is at
    // most block 1 (≤ 6) and block 2 (≤ 3).
    expect(compact).toBeGreaterThanOrEqual(3);
    expect(compact).toBeLessThanOrEqual(9);
    // Every row named by meaning is a row of the page, nothing twice.
    const keys = rows.map((x) => `${x.file}#${x.id}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of byMeaning) expect(keys).toContain(k);
    // The first three rows came by words.
    for (const k of keys.slice(0, 3)) expect(byMeaning.has(k)).toBe(false);
  });

  it("without ranking the list stays literal, as before", async () => {
    const r = await find({ words: ["Zahnrad"], filters: { folder: ["klein"] } });
    expect(r.structuredContent?.["ranked_by_meaning"]).toBeUndefined();
    expect(r.structuredContent?.["meaning_unavailable"]).toBeUndefined();
    expect(idsOf(r).sort()).toEqual(["sec-7b0001", "sec-7b0002"]);
  });
});

// Default off (docs/adr/0045-reranker-4b-nur-fuer-agenten.md).
describe("the editor's switch for the reranker (TAFLUX_EDITOR_SEARCH_RERANK, ADR 0045)", () => {
  async function rerankSeen(env: string | undefined): Promise<Record<string, unknown>> {
    if (env !== undefined) vi.stubEnv("TAFLUX_EDITOR_SEARCH_RERANK", env);
    const original = PostgresVecIndex.prototype.query;
    const originalArms = PostgresVecIndex.prototype.meaningArms;
    const seen: Record<string, unknown> = {};
    PostgresVecIndex.prototype.query = async function (this: PostgresVecIndex, q, opts) {
      seen[q === "Zahnrad agent" ? "search_knowledge" : "find_sections"] = opts.rerank;
      return original.call(this, q, opts);
    };
    // The mixed list asks the arms apart, without fusion and reranker.
    PostgresVecIndex.prototype.meaningArms = async function (this: PostgresVecIndex, q, opts) {
      seen["find_sections arms"] = true;
      return originalArms.call(this, q, opts);
    };
    try {
      await find({ words: ["Zahnrad"], ranking: "meaning" });
      const c = await connectAs(bundle.root, "human");
      try {
        await c.client.callTool({ name: "search_knowledge", arguments: { query: "Zahnrad agent" } });
      } finally {
        await c.close();
      }
      return seen;
    } finally {
      PostgresVecIndex.prototype.query = original;
      PostgresVecIndex.prototype.meaningArms = originalArms;
      vi.unstubAllEnvs();
    }
  }

  it("on: the editor's search keeps the index's reranker", async () => {
    const seen = await rerankSeen("on");
    expect("find_sections" in seen).toBe(true);
    expect(seen["find_sections"]).toBeUndefined();
    // With the reranker the ranked list of before, not the mixed one.
    expect("find_sections arms" in seen).toBe(false);
  });

  it("off, or unset: the editor's search goes without it, an agent's search does not", async () => {
    // The editor asks the two arms apart for the mixed list, which has no
    // reranker at all (docs/entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4).
    for (const env of [undefined, "off"]) {
      const seen = await rerankSeen(env);
      expect("find_sections" in seen, String(env)).toBe(false);
      expect(seen["find_sections arms"], String(env)).toBe(true);
      expect("search_knowledge" in seen, String(env)).toBe(true);
      expect(seen["search_knowledge"], String(env)).toBeUndefined();
    }
  });

  it("an unknown value stops the server at start", async () => {
    vi.stubEnv("TAFLUX_EDITOR_SEARCH_RERANK", "aus");
    try {
      await expect(connectAs(bundle.root, "human")).rejects.toThrow(/TAFLUX_EDITOR_SEARCH_RERANK/);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

async function deliveryLines(): Promise<number> {
  const dir = join(bundle.root, ".taflux", "audit");
  let n = 0;
  for (const f of await readdir(dir).catch(() => [] as string[])) {
    const text = await readFile(join(dir, f), "utf8").catch(() => "");
    n += text.split("\n").filter((l) => l.includes('"kind":"delivery"')).length;
  }
  return n;
}
