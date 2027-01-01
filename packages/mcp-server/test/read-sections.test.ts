import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { type Person, type SectionState, sectionChecksum } from "@taflux/knowledge-store";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { agentLimits, DEFAULT_AGENT_LIMITS } from "../src/agent-limits.js";
import { buildServer } from "../src/server.js";
import { type Bundle, confirmedBy, makeBundle, noteText, VOCAB_MD } from "./helpers.js";

/**
 * `read_sections` (ADR 0130): several sections with their edges in one call,
 * from the endpoint's own index. What the endpoint does not have, and what
 * does not exist, get the same answer.
 */

const AT = "2026-05-01T09:00:00Z";
const LAURA: Person = { id: "laura", name: "Laura", groups: [] };
const BOSS: Person = { id: "boss", name: "Boss", groups: ["geschaeftsleitung"] };

const RULE = { file: "internal/rules.md", section_id: "sec-aa0001" };
const LONG = { file: "internal/rules.md", section_id: "sec-aa0002" };
const DRAFT = { file: "internal/rules.md", section_id: "sec-aa0003" };
const WAITING = { file: "internal/rules.md", section_id: "sec-aa0004" };
const HUB = { file: "internal/hub.md", section_id: "sec-bb0000" };
const EXCEPTION = { file: "leitung/closed.md", section_id: "sec-cc0001" };
const UNKNOWN = { file: "internal/rules.md", section_id: "sec-ffffff" };
const NO_FILE = { file: "internal/none.md", section_id: "sec-aa0001" };
const RULE_TEXT = "Project documents are kept for ten years.";
const LONG_TEXT = `${"A long text, sentence by sentence. ".repeat(60).trim()} The end.`;
const spoke = (i: number) => ({ file: "internal/hub.md", section_id: `sec-bb00${String(i).padStart(2, "0")}` });
const SPOKES = 14;

const VOCAB = VOCAB_MD.replace(
  "  relations:\n",
  "  relations:\n" +
    "    - term: exception_to\n      reverse: has exception\n      role: exception\n      description: Applies instead.\n" +
    "    - term: contradicts\n      reverse: contradicted by\n      role: contradiction\n      description: Both cannot hold.\n",
);

interface Answer {
  isError?: boolean;
  content: { text: string }[];
  structuredContent: {
    sections: {
      file: string;
      section_id: string;
      title: string;
      body: string;
      length: number;
      checksum?: string;
      truncated?: true;
      state: Record<string, string>;
      precedence?: { kind: string; other: string; wins: string }[];
      precedence_hidden?: unknown;
      precedence_not_here?: unknown;
      edges?: { rel: string; direction: string; section_id: string; title: string; note?: string; proposed?: true }[];
      edges_left?: { rel: string; count: number }[];
      edges_not_readable?: { rel: string; count: number }[];
    }[];
    left_out: { section_id: string; length: number }[];
    not_found: { file: string; section_id: string }[];
    not_readable: { file: string }[];
  };
}

let bundle: Bundle;
const closing: (() => Promise<void>)[] = [];

async function connect(trustSpace: string, person = LAURA): Promise<Client> {
  const server = buildServer({
    currentPerson: () => person,
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor: "agent",
    trustSpace,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "read-sections-test", version: "0.0.0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  closing.push(async () => {
    await client.close();
    await server.close();
  });
  return client;
}
const read = async (c: Client, sections: unknown[], max_chars?: number): Promise<Answer> =>
  (await c.callTool({
    name: "read_sections",
    arguments: { sections, ...(max_chars ? { max_chars } : {}) },
  })) as unknown as Answer;
const textOf = (a: Answer) => a.content.map((c) => c.text).join("\n");

let local: Client;
let cloud: Client;

beforeAll(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/vocabulary.md", VOCAB);
  await bundle.write("internal/.taflux.yaml", "bundle_id: bnd_a1b2c3\nreaders:\n  - everyone\n");
  await bundle.write("leitung/.taflux.yaml", "bundle_id: bnd_d4e5f6\nreaders:\n  - geschaeftsleitung\n");
  await bundle.write(
    "schema/trust-spaces.md",
    "---\ntype: schema\ntrust_spaces:\n  - name: local\n    max_classification: secret\n  - name: cloud\n" +
      "    max_classification: internal\n    cloud_access: read_write\n---\n\n## Trust spaces\n",
  );
  const open = (id: string, body: string, over: Partial<SectionState> = {}) => ({
    id,
    classification: "internal" as const,
    classification_confirmed_at: AT,
    verified: [confirmedBy(body, AT)],
    ...over,
  });
  await bundle.write(
    RULE.file,
    noteText({
      title: "Rules",
      body:
        `## Retention {#${RULE.section_id}}\n\n${RULE_TEXT}\n\n## Long {#${LONG.section_id}}\n\n${LONG_TEXT}\n\n` +
        `## Draft {#${DRAFT.section_id}}\n\nSECRETDRAFT text.\n\n## Waiting {#${WAITING.section_id}}\n\nQUARANTINETEXT`,
      sections: [
        open(RULE.section_id, RULE_TEXT),
        open(LONG.section_id, LONG_TEXT),
        // Not confirmed: here, but not at the cloud endpoint.
        { id: DRAFT.section_id },
        {
          id: WAITING.section_id,
          quarantine: { by: "foreign", at: AT, token: "0123456789abcdef0123456789abcdef" },
        },
      ],
    }),
  );
  const ids = Array.from({ length: SPOKES }, (_, i) => spoke(i + 1).section_id);
  const hubText = `See [retention](#${ids[0]}).`;
  await bundle.write(
    HUB.file,
    noteText({
      title: "Hub",
      body:
        `## Hub {#${HUB.section_id}}\n\n${hubText}\n\n` +
        ids.map((id, i) => `## Spoke ${i + 1} {#${id}}\n\nText ${i + 1}.`).join("\n\n"),
      sections: [
        open(HUB.section_id, hubText, {
          edges: [
            ...ids.map((id) => ({
              type: "see_also",
              to: id,
              state: "confirmed" as const,
              ...(id === ids[0] ? { note: "Why they belong together." } : {}),
            })),
            { type: "contradicts", to: `taflux://bnd_a1b2c3/${RULE.section_id}`, state: "confirmed" },
          ],
        }),
        ...ids.map((id, i) => open(id, `Text ${i + 1}.`)),
      ],
    }),
  );
  await bundle.write(
    EXCEPTION.file,
    noteText({
      title: "Closed",
      body: `## Law firm Z {#${EXCEPTION.section_id}}\n\nSECRETEXCEPTION`,
      sections: [
        open(EXCEPTION.section_id, "SECRETEXCEPTION", {
          classification: "secret",
          edges: [
            { type: "exception_to", to: `taflux://bnd_a1b2c3/${RULE.section_id}`, state: "confirmed" },
            { type: "see_also", to: `taflux://bnd_a1b2c3/${RULE.section_id}`, state: "confirmed", note: "SECRETNOTE" },
          ],
        }),
      ],
    }),
  );
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-qm", "seed"]);
  local = await connect("local");
  cloud = await connect("cloud");
}, 60_000);
afterAll(async () => {
  for (const close of closing) await close();
  await bundle.cleanup();
});

describe("reading several sections in one call", () => {
  it("gives text, state and checksum of each, in the order asked for, each once", async () => {
    const a = await read(local, [HUB, RULE, HUB, DRAFT]);
    expect(a.isError).not.toBe(true);
    expect(a.structuredContent.sections.map((s) => s.section_id)).toEqual([
      HUB.section_id,
      RULE.section_id,
      DRAFT.section_id,
    ]);
    const rule = a.structuredContent.sections[1];
    expect(rule).toMatchObject({
      title: "Retention",
      body: RULE_TEXT,
      length: RULE_TEXT.length,
      checksum: sectionChecksum("Retention", RULE_TEXT),
      state: { validity: "current", trust: "confirmed", classification: "internal" },
    });
    expect(rule?.checksum).toMatch(/^[0-9a-f]{12}$/);
    expect(textOf(a)).toContain(RULE_TEXT);
    expect(textOf(a)).toContain("not confirmed by a person");
  });

  it("the checksum covers the title: «at most» becoming «at least» there is a change", () => {
    expect(sectionChecksum("At most", "x")).not.toBe(sectionChecksum("At least", "x"));
  });

  it("one that is not there does not hold up the others", async () => {
    const a = await read(local, [UNKNOWN, RULE, NO_FILE, WAITING, EXCEPTION]);
    expect(a.isError).not.toBe(true);
    expect(a.structuredContent.sections.map((s) => s.section_id)).toEqual([RULE.section_id]);
    // Quarantine reads like an id that does not exist (ADR 0128).
    expect(a.structuredContent.not_found).toEqual([UNKNOWN, NO_FILE, WAITING]);
    // Reader groups say «not readable», as at every tool (ADR 0010, point 4).
    expect(a.structuredContent.not_readable).toEqual([EXCEPTION]);
    expect(JSON.stringify(a)).not.toMatch(/SECRET|QUARANTINETEXT|Law firm/);
  });
});

describe("the edges come along", () => {
  it("both directions, with remark, title and address; exceptions and contradictions apart", async () => {
    const { sections } = (await read(local, [HUB, spoke(1), RULE])).structuredContent;
    const [hub, one, rule] = sections;
    expect(hub?.edges?.[0]).toEqual({
      rel: "see_also",
      direction: "out",
      ...spoke(1),
      title: "Spoke 1",
      note: "Why they belong together.",
    });
    expect(one?.edges?.map((e) => [e.rel, e.direction, e.section_id])).toEqual([
      ["see also", "in", HUB.section_id],
      ["mentioned_by", "in", HUB.section_id],
    ]);
    expect(hub?.precedence?.map((p) => [p.kind, p.other])).toEqual([
      ["contradicts", `${RULE.file}#${RULE.section_id}`],
    ]);
    expect(rule?.precedence?.map((p) => p.kind)).toEqual(["contradicts"]);
    // Neighbours by heading are no stored edges.
    expect(JSON.stringify(sections)).not.toMatch(/"(sibling|parent|child|next|prev)"/);
  });

  it("the limit holds for the other edges only, and says what is missing", async () => {
    const [hub] = (await read(local, [HUB])).structuredContent.sections;
    expect(hub?.edges).toHaveLength(DEFAULT_AGENT_LIMITS.readEdges);
    expect(hub?.edges_left).toEqual([
      { rel: "see_also", count: SPOKES - DEFAULT_AGENT_LIMITS.readEdges },
      { rel: "mentions", count: 1 },
    ]);
    expect(hub?.precedence).toHaveLength(1);
  });

  it("an edge into a bundle the person may not read is a kind and a number, nothing else", async () => {
    const a = await read(local, [RULE]);
    const [rule] = a.structuredContent.sections;
    expect(rule?.precedence_hidden).toEqual([{ kind: "has_exception", count: 1 }]);
    expect(rule?.edges_not_readable).toEqual([{ rel: "see also", count: 1 }]);
    expect(JSON.stringify(a)).not.toMatch(/SECRET|Law firm|leitung|sec-cc0001/);
    // The other side: whoever may read it gets it.
    const boss = await read(await connect("local", BOSS), [RULE, EXCEPTION]);
    expect(boss.structuredContent.sections.map((s) => s.section_id)).toEqual([RULE.section_id, EXCEPTION.section_id]);
    expect(boss.structuredContent.sections[0]?.precedence?.map((p) => p.kind).sort()).toEqual([
      "contradicts",
      "has_exception",
    ]);
  });
});

describe("the answer has a maximum length", () => {
  it("what does not fit is named with its length, and a shorter one after it still comes", async () => {
    const a = await read(local, [RULE, LONG, spoke(1)], 1500);
    expect(a.structuredContent.sections.map((s) => s.section_id)).toEqual([RULE.section_id, spoke(1).section_id]);
    expect(a.structuredContent.left_out).toEqual([{ ...LONG, title: "Long", length: LONG_TEXT.length }]);
    expect(textOf(a)).toContain("NOT IN THIS ANSWER");
  });

  it("one longer than the whole answer: its beginning, marked, without a checksum", async () => {
    const a = await read(local, [LONG, RULE], 1000);
    const [long] = a.structuredContent.sections;
    expect(a.structuredContent.sections).toHaveLength(1);
    expect(long?.truncated).toBe(true);
    expect(long?.checksum).toBeUndefined();
    expect(long?.length).toBe(LONG_TEXT.length);
    expect(LONG_TEXT.startsWith(long?.body ?? "?")).toBe(true);
    expect(long?.body.length).toBeGreaterThan(500);
    expect(textOf(a)).toContain("ONLY THE BEGINNING");
    expect(a.structuredContent.left_out.map((s) => s.section_id)).toEqual([RULE.section_id]);
    // The other side: with room it comes whole.
    const [whole] = (await read(local, [LONG], 5000)).structuredContent.sections;
    expect(whole?.body).toBe(LONG_TEXT);
    expect(whole?.checksum).toBeDefined();
  });

  it("more sections or characters than allowed are refused", async () => {
    const many = Array.from({ length: DEFAULT_AGENT_LIMITS.readSections + 1 }, () => RULE);
    expect((await read(local, many)).isError).toBe(true);
    expect((await read(local, [RULE], DEFAULT_AGENT_LIMITS.readCharsMax + 1)).isError).toBe(true);
    expect((await read(local, [RULE], DEFAULT_AGENT_LIMITS.readCharsMax)).isError).not.toBe(true);
  });
});

describe("at the cloud endpoint", () => {
  it("offers it, and reads what it holds", async () => {
    expect((await cloud.listTools()).tools.map((t) => t.name)).toContain("read_sections");
    const a = await read(cloud, [RULE]);
    expect(a.structuredContent.sections[0]?.body).toBe(RULE_TEXT);
  });

  it("not admitted, in quarantine and not existing look the same", async () => {
    const answers = [];
    for (const s of [DRAFT, WAITING, UNKNOWN]) {
      const a = await read(cloud, [s]);
      expect(a.structuredContent).toEqual({ sections: [], left_out: [], not_found: [s], not_readable: [] });
      answers.push(JSON.stringify(a).replaceAll(s.section_id, "ID"));
    }
    expect(new Set(answers).size).toBe(1);
  });

  it("a secret section stays unread also for a person who may read its bundle", async () => {
    const a = await read(await connect("cloud", BOSS), [EXCEPTION, RULE]);
    expect(a.structuredContent.not_found).toEqual([EXCEPTION]);
    expect(JSON.stringify(a)).not.toMatch(/SECRET|Law firm/);
  });

  it("says at the rule that an exception is missing here, not which (ADR 0114)", async () => {
    const a = await read(cloud, [RULE]);
    const [rule] = a.structuredContent.sections;
    expect(rule?.precedence_not_here).toEqual({ has_exception: 1 });
    expect(rule?.precedence_hidden).toBeUndefined();
    expect(rule?.edges_not_readable).toBeUndefined();
    expect(JSON.stringify(a)).not.toMatch(/SECRET|Law firm|leitung|sec-cc0001/);
    expect((await read(local, [RULE])).structuredContent.sections[0]?.precedence_not_here).toBeUndefined();
  });
});

describe("the limits are settings of the endpoint", () => {
  const KEYS = ["TAFLUX_READ_SECTIONS", "TAFLUX_READ_EDGES"];
  afterEach(() => {
    for (const k of KEYS) delete process.env[k];
  });

  it("holds for the endpoint started with them", async () => {
    process.env.TAFLUX_READ_SECTIONS = "2";
    process.env.TAFLUX_READ_EDGES = "0";
    const small = await connect("local");
    expect((await read(small, [RULE, HUB, LONG])).isError).toBe(true);
    const [hub] = (await read(small, [HUB])).structuredContent.sections;
    expect(hub?.edges).toBeUndefined();
    expect(hub?.edges_left).toEqual([
      { rel: "see_also", count: SPOKES },
      { rel: "mentions", count: 1 },
    ]);
    expect(hub?.precedence).toHaveLength(1);
  });

  it("empty means the default; a value that makes no sense is refused; a lower maximum lowers the default", () => {
    expect(agentLimits({ TAFLUX_READ_SECTIONS: "" })).toEqual(DEFAULT_AGENT_LIMITS);
    for (const bad of ["0", "-1", "1.5", "many", "101"]) {
      expect(() => agentLimits({ TAFLUX_READ_SECTIONS: bad }), bad).toThrow(/TAFLUX_READ_SECTIONS/);
    }
    expect(agentLimits({ TAFLUX_READ_CHARS_MAX: "8000" })).toMatchObject({ readChars: 8000, readCharsMax: 8000 });
    expect(() => agentLimits({ TAFLUX_READ_CHARS: "9000", TAFLUX_READ_CHARS_MAX: "8000" })).toThrow(
      /TAFLUX_READ_CHARS /,
    );
  });
});
