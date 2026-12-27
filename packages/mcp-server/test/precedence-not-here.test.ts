import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Person } from "@taflux/knowledge-store";
import { HashingEmbedder } from "@taflux/retrieval";
import { freshTestDatabase, type TestDatabase } from "@taflux/retrieval/testing";
import pg from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SystemGit } from "../src/git-adapter.js";
import { Indexer } from "../src/indexer/indexer.js";
import { renderNotHere, rulesWithoutTheirException } from "../src/operations/precedence.js";
import { buildServer } from "../src/server.js";
import { type Bundle, confirmedBy, makeBundle, noteText, VOCAB_MD } from "./helpers.js";

/**
 * A rule the cloud endpoint holds, whose exception it does not (ADR 0114):
 * the agent learns that there is one, as far as the disclosure level
 * allows, and neither the answer nor the cloud's database says which.
 */

const AT = "2026-05-01T09:00:00Z";
const RULE = "sec-a10001";
const OTHER = "sec-d20002";
const RULE_TEXT = "Projektdokumente werden zehn Jahre aufbewahrt.";
const OTHER_TEXT = "Akten der Kanzlei Zumstein werden nach Mandatsende vernichtet.";
const OTHER_TITLE = "Kanzlei Zumstein";
/** May not read the bundle of the exception. */
const LAURA: Person = { id: "laura", name: "Laura", groups: [] };

const VOCAB = VOCAB_MD.replace(
  "  relations:\n",
  "  relations:\n" +
    "    - term: exception_to\n      reverse: has exception\n      role: exception\n      description: Applies instead.\n" +
    "    - term: contradicts\n      reverse: contradicted by\n      role: contradiction\n      description: Both cannot hold.\n",
);

interface Edge {
  type: "exception_to" | "contradicts";
  state?: "confirmed" | "proposed" | "removed";
}

let bundle: Bundle;
beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/vocabulary.md", VOCAB);
  await bundle.write("internal/.taflux.yaml", "bundle_id: bnd_a1b2c3\nreaders:\n  - everyone\n");
  await bundle.write("leitung/.taflux.yaml", "bundle_id: bnd_d4e5f6\nreaders:\n  - geschaeftsleitung\n");
  await bundle.write(
    "internal/aufbewahrung.md",
    noteText({
      title: "Aufbewahrung",
      body: `## Aufbewahrungsfrist {#${RULE}}\n\n${RULE_TEXT}`,
      sections: [
        {
          id: RULE,
          classification: "internal",
          classification_confirmed_at: AT,
          verified: [confirmedBy(RULE_TEXT, AT)],
        },
      ],
    }),
  );
});
afterEach(async () => {
  await bundle.cleanup();
});

/** Writes the other side and the policy, and commits. */
async function commit(
  over: { edge?: Edge | null; level?: "secret" | "internal"; confirmed?: boolean; disclosure?: string } = {},
): Promise<void> {
  const edge = over.edge === undefined ? { type: "exception_to" as const } : over.edge;
  await bundle.write(
    "leitung/kanzlei.md",
    noteText({
      title: "Mandate",
      body: `## ${OTHER_TITLE} {#${OTHER}}\n\n${OTHER_TEXT}`,
      sections: [
        {
          id: OTHER,
          classification: over.level ?? "secret",
          classification_confirmed_at: AT,
          ...(over.confirmed === false ? {} : { verified: [confirmedBy(OTHER_TEXT, AT)] }),
          ...(edge
            ? { edges: [{ type: edge.type, to: `taflux://bnd_a1b2c3/${RULE}`, state: edge.state ?? "confirmed" }] }
            : {}),
        },
      ],
    }),
  );
  await bundle.write(
    "schema/trust-spaces.md",
    "---\ntype: schema\ntrust_spaces:\n  - name: local\n    max_classification: secret\n  - name: cloud\n" +
      "    max_classification: internal\n    cloud_access: read_write\n" +
      `${over.disclosure ? `    disclosure: ${over.disclosure}\n` : ""}---\n\n## Trust spaces\n`,
  );
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "--allow-empty", "-m", "change"]);
}

async function search(
  trustSpace: string,
  person = LAURA,
): Promise<{ text: string; structured: Record<string, unknown> }> {
  const server = buildServer({
    currentPerson: () => person,
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor: "agent",
    trustSpace,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "not-here-test", version: "0.0.0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  try {
    const res = (await client.callTool({
      name: "search_knowledge",
      arguments: { query: "Projektdokumente Aufbewahrungsfrist zehn Jahre" },
    })) as { structuredContent: Record<string, unknown>; content: { text: string }[] };
    return { text: res.content.map((c) => c.text).join("\n"), structured: res.structuredContent };
  } finally {
    await client.close();
    await server.close();
  }
}

const atRule = (s: Record<string, unknown>) =>
  (s.hits as { section_id: string; precedence_not_here?: unknown }[]).find((h) => h.section_id === RULE);

describe("what the cloud agent learns at the rule", () => {
  it("L2: how many exceptions are missing, also for a person who may not read their bundle; not which", async () => {
    await commit();
    const { text, structured } = await search("cloud");
    expect(atRule(structured)?.precedence_not_here).toEqual({ has_exception: 1 });
    expect(text).toMatch(/1 exception to this rule that this endpoint does not have/);
    for (const secret of [OTHER, OTHER_TITLE, OTHER_TEXT, "leitung", "bnd_d4e5f6"]) {
      expect(text + JSON.stringify(structured)).not.toContain(secret);
    }
  });

  it("L1: that there may be something, without number and kind", async () => {
    await commit({ disclosure: "L1" });
    const { text, structured } = await search("cloud");
    expect(atRule(structured)?.precedence_not_here).toEqual({});
    expect(text).toMatch(/there may be a differing rule/);
    expect(text).not.toMatch(/exception/);
  });

  it("L0: the same answer with and without the exception", async () => {
    await commit({ disclosure: "L0" });
    const withIt = await search("cloud");
    expect(atRule(withIt.structured)).toBeDefined();
    expect(atRule(withIt.structured)?.precedence_not_here).toBeUndefined();
    await commit({ disclosure: "L0", edge: null });
    expect(await search("cloud")).toEqual(withIt);
  });

  it("the local endpoint, which holds both, does not say it", async () => {
    await commit();
    const { structured } = await search("local");
    expect(atRule(structured)).toBeDefined();
    expect(atRule(structured)?.precedence_not_here).toBeUndefined();
  });
});

describe("the list in the cloud's database", () => {
  let local: TestDatabase;
  let cloud: TestDatabase;
  let indexer: Indexer;
  let lines: string[];
  beforeEach(async () => {
    [local, cloud] = await Promise.all([freshTestDatabase("nhl"), freshTestDatabase("nhc")]);
    lines = [];
    indexer = new Indexer({
      git: new SystemGit(bundle.root),
      embedder: new HashingEmbedder(64),
      spaces: [
        { name: "local", url: local.url },
        { name: "cloud", url: cloud.url },
      ],
      log: (l) => lines.push(l),
    });
  });
  afterEach(async () => {
    await indexer.close();
    await Promise.all([local.drop(), cloud.drop()]);
  });

  async function query(sql: string): Promise<Record<string, unknown>[]> {
    const c = new pg.Client({ connectionString: cloud.url });
    await c.connect();
    try {
      return (await c.query(sql)).rows as Record<string, unknown>[];
    } finally {
      await c.end();
    }
  }
  const list = () => query("SELECT section_id, kind, count FROM precedence_not_here ORDER BY section_id, kind");
  const EXCEPTION = [{ section_id: RULE, kind: "has_exception", count: 1 }];

  it("follows the other side, though the rule's own note never changes", async () => {
    await commit();
    await indexer.sync();
    expect(await list()).toEqual(EXCEPTION);
    // The cloud may hold the exception: nothing is missing.
    await commit({ level: "internal" });
    await indexer.sync();
    expect(await list()).toEqual([]);
    // Not secret, only not confirmed: missing all the same.
    await commit({ level: "internal", confirmed: false });
    await indexer.sync();
    expect(await list()).toEqual(EXCEPTION);
    await commit({ edge: { type: "contradicts" } });
    await indexer.sync();
    expect(await list()).toEqual([{ section_id: RULE, kind: "contradicts", count: 1 }]);
    for (const edge of [{ type: "contradicts", state: "proposed" }, { type: "contradicts", state: "removed" }, null]) {
      await commit({ edge: edge as Edge | null });
      await indexer.sync();
      expect(await list(), JSON.stringify(edge)).toEqual([]);
    }
  });

  it("holds no more than the level allows, and nothing of the other side", async () => {
    await commit();
    await indexer.sync();
    // Every table of the space but the manifests (`meta_files`), which name
    // bundles on purpose.
    const tables = (await query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'"))
      .map((t) => String(t.tablename))
      .filter((t) => t !== "meta_files");
    expect(tables).toContain("precedence_not_here");
    for (const t of tables) {
      const dump = JSON.stringify(await query(`SELECT * FROM "${t}"`));
      for (const secret of [OTHER, OTHER_TITLE, "Mandatsende", "leitung", "bnd_d4e5f6"]) {
        expect(dump, t).not.toContain(secret);
      }
    }
    await commit({ disclosure: "L1" });
    await indexer.sync();
    expect(await list()).toEqual([{ section_id: RULE, kind: "any", count: null }]);
    await commit({ disclosure: "L0" });
    await indexer.sync();
    expect(await list()).toEqual([]);
  });

  it("a pass that stopped before the list is caught up, without a new commit", async () => {
    await commit();
    await indexer.sync();
    await query("DELETE FROM precedence_not_here");
    // At this commit already: not worked out again.
    await indexer.sync();
    expect(await list()).toEqual([]);
    await query("UPDATE taflux_meta SET not_here_commit = NULL");
    await indexer.sync();
    expect(await list()).toEqual(EXCEPTION);
    expect(lines.filter((l) => l.includes("hidden exceptions"))).toEqual([]);
  });

  it("reads the vocabulary from git again only when it changed", async () => {
    let reads = 0;
    const show = SystemGit.prototype.show;
    const counted = vi.spyOn(SystemGit.prototype, "show").mockImplementation(function (this: SystemGit, sha, path) {
      if (path === "schema/vocabulary.md") reads += 1;
      return show.call(this, sha, path);
    });
    try {
      await commit();
      await indexer.sync();
      reads = 0;
      // Another commit: the list is worked out again, without that read.
      await commit({ level: "internal" });
      await indexer.sync();
      expect(await list()).toEqual([]);
      expect(reads).toBe(0);
      // And a change of the vocabulary counts at once.
      await commit();
      await bundle.write("schema/vocabulary.md", VOCAB.replace("role: exception\n", "role: refinement\n"));
      await commit();
      await indexer.sync();
      expect(await list()).toEqual([]);
      expect(reads).toBeGreaterThan(0);
      await bundle.write("schema/vocabulary.md", VOCAB);
      await commit();
      await indexer.sync();
      expect(await list()).toEqual(EXCEPTION);
    } finally {
      counted.mockRestore();
    }
  });

  it("a rule that leaves the cloud takes its entry with it", async () => {
    await commit();
    await indexer.sync();
    await bundle.git(["rm", "-q", "internal/aufbewahrung.md"]);
    await commit();
    await indexer.sync();
    expect(await list()).toEqual([]);
  });
});

describe("which edges count (rulesWithoutTheirException)", () => {
  const terms = { exception: "exception_to", contradiction: "contradicts" };
  const edge = {
    rel: "exception_to",
    approval: null as string | null,
    src_path: "x.md",
    src_id: "x",
    src_scope: "shared" as "local" | "shared",
    src_bundle: "bx",
    src_fp: "fx",
    dst_path: "r.md",
    dst_id: "r",
    dst_scope: "shared" as "local" | "shared",
    dst_bundle: "br",
    dst_fp: "fr",
  };
  const at = (e: Partial<typeof edge>, held: Record<string, boolean | undefined>) =>
    [...rulesWithoutTheirException([{ ...edge, ...e }], terms, (_f, id) => held[id]).values()].map((x) => [
      x.section_id,
      x.not_here,
    ]);
  const onlyRule = { x: false, r: true };

  it("an exception counts at its rule, and only when just the rule is held", () => {
    expect(at({}, onlyRule)).toEqual([["r", { has_exception: 1 }]]);
    expect(at({}, { x: true, r: true })).toEqual([]);
    expect(at({}, { x: false, r: false })).toEqual([]);
    // The exception without its rule: it applies by itself.
    expect(at({}, { x: true, r: false })).toEqual([]);
    // In no index at all: quarantine is never mentioned.
    expect(at({}, { x: undefined, r: true })).toEqual([]);
  });

  it("an exception across bundles counts only while its approval holds (ADR 0047)", () => {
    const approval = (a: object) => JSON.stringify(a);
    const time = "2026-06-01T00:00:00Z";
    expect(at({ approval: approval({ approved: { at: time, s: "fx", t: "fr" } }) }, onlyRule)).toHaveLength(1);
    // A text changed since; only asked for; rejected later.
    expect(at({ approval: approval({ approved: { at: time, s: "old", t: "fr" } }) }, onlyRule)).toEqual([]);
    expect(at({ approval: approval({ requested: { at: time, s: "fx", t: "fr" } }) }, onlyRule)).toEqual([]);
  });

  it("a contradiction counts at either end, unless it is none there (ADR 0036, ADR 0049)", () => {
    const c = { rel: "contradicts" };
    expect(at(c, onlyRule)).toEqual([["r", { contradicts: 1 }]]);
    expect(at(c, { x: true, r: false })).toEqual([["x", { contradicts: 1 }]]);
    expect(at({ ...c, src_scope: "local", dst_scope: "local" }, onlyRule)).toEqual([]);
    // The other rule holds only in its own bundle: this one applies here.
    expect(at({ ...c, src_scope: "local" }, onlyRule)).toEqual([]);
    expect(at({ ...c, dst_scope: "local" }, onlyRule)).toEqual([["r", { contradicts: 1 }]]);
  });

  it("the text says how many of each kind", () => {
    expect(renderNotHere({ has_exception: 2, contradicts: 1 }).split("\n")).toHaveLength(2);
    expect(renderNotHere({ has_exception: 2 })).toMatch(/2 exceptions/);
  });
});
