import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Person } from "@taflux/knowledge-store";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { agentLimits } from "../src/agent-limits.js";
import { buildServer } from "../src/server.js";
import { type Bundle, confirmedBy, makeBundle, noteText } from "./helpers.js";

/**
 * `search_knowledge` sends excerpts and one whole text at most (ADR 0131), and
 * the server tells an agent how to go on from there. How an excerpt is made is
 * tested at the index (packages/retrieval/test/excerpt.test.ts).
 */

const AT = "2026-05-01T09:00:00Z";
const LAURA: Person = { id: "laura", name: "Laura", groups: [] };
const FILE = "internal/site.md";
const FILLER = "This sentence fills the text and says nothing about the matter. ".repeat(12).trim();
const SHORT = "Every ladder is checked once a year.";
const LONG = `${FILLER} The scaffold is released by the site manager. ${FILLER}`;

interface Hit {
  file: string;
  section_id: string;
  length: number;
  body?: string;
  checksum?: string;
  excerpt?: { from: string; text: string };
}

let bundle: Bundle;
const closing: (() => Promise<void>)[] = [];

async function connect(over: Partial<Parameters<typeof buildServer>[0]> = {}): Promise<Client> {
  const server = buildServer({
    currentPerson: () => LAURA,
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor: "agent",
    ...over,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "search-excerpts-test", version: "0.0.0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  closing.push(async () => {
    await client.close();
    await server.close();
  });
  return client;
}

async function call(c: Client, name: string, args: Record<string, unknown>) {
  const res = (await c.callTool({ name, arguments: args })) as unknown as {
    isError?: boolean;
    content: { text: string }[];
    structuredContent: Record<string, unknown>;
  };
  expect(res.isError, res.content[0]?.text).not.toBe(true);
  return { text: res.content.map((x) => x.text).join("\n"), structured: res.structuredContent };
}

beforeAll(async () => {
  bundle = await makeBundle();
  await bundle.write("internal/.taflux.yaml", "bundle_id: bnd_a1b2c3\nreaders:\n  - everyone\n");
  await bundle.write(
    FILE,
    noteText({
      title: "Site",
      body: `## Ladder {#sec-aa0001}\n\n${SHORT}\n\n## Scaffold {#sec-aa0002}\n\n${LONG}`,
      sections: [
        { id: "sec-aa0001", verified: [confirmedBy(SHORT, AT)] },
        { id: "sec-aa0002", verified: [confirmedBy(LONG, AT)] },
      ],
    }),
  );
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-qm", "seed"]);
}, 60_000);
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  for (const close of closing) await close();
  await bundle.cleanup();
});

describe("what a search answers", () => {
  it("a long text as an excerpt around the found word, with its length and no checksum", async () => {
    vi.stubEnv("TAFLUX_SEARCH_DETAIL", "excerpt");
    const { text, structured } = await call(await connect(), "search_knowledge", { query: "scaffold released" });
    const hit = (structured.hits as Hit[]).find((h) => h.section_id === "sec-aa0002");
    expect(hit).toMatchObject({ length: LONG.length, excerpt: { from: "match" } });
    expect(hit?.excerpt?.text).toContain("scaffold is released by the site manager");
    expect(hit).not.toHaveProperty("body");
    expect(hit).not.toHaveProperty("checksum");
    expect(text).toContain("scaffold is released by the site manager");
    expect(text).not.toContain(LONG);
    expect(text).toContain(`${LONG.length} characters in all`);
    expect(text).toContain("Next step: ONE call of read_sections");
    expect(text).not.toContain("Do not search with similar words");
  });

  it("a short first hit whole, with the checksum read_sections gives", async () => {
    vi.stubEnv("TAFLUX_SEARCH_DETAIL", "excerpt");
    const c = await connect();
    const { text, structured } = await call(c, "search_knowledge", { query: "ladder checked every year" });
    const [first, ...rest] = structured.hits as Hit[];
    expect(first).toMatchObject({ section_id: "sec-aa0001", body: SHORT });
    expect(rest.every((h) => h.body === undefined && h.checksum === undefined)).toBe(true);
    const read = await call(c, "read_sections", { sections: [{ file: FILE, section_id: "sec-aa0001" }] });
    const [section] = read.structured.sections as { checksum: string }[];
    expect(first?.checksum).toBe(section?.checksum);
    expect(text).toContain(`checksum ${section?.checksum}`);
  });

  it("says which words stand nowhere, and what to do then", async () => {
    const c = await connect();
    const { text, structured } = await call(c, "search_knowledge", { query: "scaffold roaming", limit: 1 });
    expect(structured.words_nowhere).toEqual(["roaming"]);
    expect(text).toContain("In no section searched, in no form: «roaming»");
    expect(text).toContain("say that there is nothing about it here");
    const both = await call(c, "search_knowledge", { query: "scaffold ladder" });
    expect(both.structured).not.toHaveProperty("words_nowhere");
  });

  it("with detail `text` the first hits whole, with `edges`, the default, also what is connected", async () => {
    vi.stubEnv("TAFLUX_SEARCH_DETAIL", "text");
    const text = await call(await connect(), "search_knowledge", { query: "scaffold released", limit: 1 });
    expect(text.structured.hits).toMatchObject([{ section_id: "sec-aa0002", body: LONG }]);
    expect(text.structured).not.toHaveProperty("neighbours");
    expect((text.structured.hits as Hit[])[0]).not.toHaveProperty("excerpt");
    expect(JSON.stringify(text.structured)).not.toContain('"start":true');

    vi.unstubAllEnvs();
    const c = await connect();
    const edges = await call(c, "search_knowledge", { query: "scaffold released", limit: 1 });
    expect(edges.structured.neighbours).toMatchObject([
      { section_id: "sec-aa0001", body: SHORT, rel: "prev", of: { section_id: "sec-aa0002" } },
    ]);
    expect(edges.text).toContain("prev of «Scaffold»");
    expect(edges.text).toContain(SHORT);
    // The checksum read_sections gives: an agent may write with it.
    const read = await call(c, "read_sections", { sections: [{ file: FILE, section_id: "sec-aa0001" }] });
    const [section] = read.structured.sections as { checksum: string }[];
    expect((edges.structured.neighbours as Hit[])[0]?.checksum).toBe(section?.checksum);

    // No room for the long one: named or shown as an excerpt, never cut.
    vi.stubEnv("TAFLUX_SEARCH_CHARS", "500");
    const small = await call(await connect(), "search_knowledge", { query: "ladder checked", limit: 1 });
    expect(small.structured.hits).toMatchObject([{ section_id: "sec-aa0001", body: SHORT }]);
    expect(small.structured.left_out).toMatchObject([{ section_id: "sec-aa0002" }]);
    expect(small.text).toContain("no room here: Scaffold [internal/site.md#sec-aa0002]");
  });

  it("the settings of the endpoint decide how many and how much; the caller only how many", async () => {
    vi.stubEnv("TAFLUX_SEARCH_DETAIL", "excerpt");
    vi.stubEnv("TAFLUX_SEARCH_HITS", "1");
    vi.stubEnv("TAFLUX_SEARCH_EXCERPT", "60");
    vi.stubEnv("TAFLUX_SEARCH_WHOLE", "0");
    const c = await connect();
    const one = (await call(c, "search_knowledge", { query: "scaffold" })).structured.hits as Hit[];
    expect(one).toHaveLength(1);
    const more = (await call(c, "search_knowledge", { query: "ladder", limit: 5 })).structured.hits as Hit[];
    expect(more.length).toBeGreaterThan(1);
    for (const h of more) {
      expect(h.body).toBeUndefined();
      expect(h.excerpt?.text.length).toBeLessThanOrEqual(64);
    }
    for (const [key, bad] of [
      ["TAFLUX_SEARCH_HITS", "51"],
      ["TAFLUX_SEARCH_EXCERPT", "10"],
      ["TAFLUX_SEARCH_WHOLE", "-1"],
      ["TAFLUX_SEARCH_DETAIL", "all"],
      ["TAFLUX_SEARCH_CHARS", "10"],
    ] as const) {
      expect(() => agentLimits({ [key]: bad }), key).toThrow(new RegExp(key));
    }
  });
});

describe("the instructions at connecting", () => {
  it("an agent that can search and read is told how; nobody is told of tools they do not have", async () => {
    const told = (await connect()).getInstructions();
    expect(told).toMatch(/search_knowledge.*one call of read_sections/s);
    expect((await connect({ actor: "human" })).getInstructions()).toBeUndefined();
    const blind = await connect({ profile: "write-only", clientId: "blind" });
    expect((await blind.listTools()).tools.map((t) => t.name)).not.toContain("search_knowledge");
    expect(blind.getInstructions()).toBeUndefined();
  });
});
