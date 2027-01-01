import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PROFILES, toolsFor } from "../src/tool-registry.js";
import { type Bundle, CONFIRMER, connectAs, makeBundle, noteText } from "./helpers.js";

/**
 * For an agent, a section in quarantine does not exist (ADR 0128): no tool
 * hands out its text, title or id, and none changes or deletes it. People see
 * it in the editor.
 *
 * Every tool an agent is offered has a call here. A new tool without one makes
 * the first test fail, so nobody forgets to ask what it does with quarantine.
 */

const MIXED = "internal/guidelines/mixed.md";
const WAITING = "internal/guidelines/waiting.md";
const INBOX = "internal/guidelines/inbox/waiting.md";
const OPEN = "sec-aa0001";
const HIDDEN = "sec-aa0002";
const LATER = "sec-aa0004";
const UNKNOWN = "sec-ffffff";
/** Words that stand only in quarantine: text, heading, title of the note, title of a source. */
const SECRETS = ["QTEXT", "QHEADING", "QNOTETITLE", "QSOURCE", HIDDEN, "sec-aa0003", "sec-aa0005"];

const stamp = (n: number) => ({
  by: "foreign-client",
  at: "2026-12-01T00:00:00Z",
  token: `${n}123456789abcdef0123456789abcdef`,
});

let bundle: Bundle;
type Client = Awaited<ReturnType<typeof connectAs>>;
let agent: Client;
let human: Client;

interface Answer {
  isError?: boolean;
  content: { text: string }[];
  structuredContent: Record<string, unknown> & { error?: { code: string; reason?: string; message: string } };
}
const call = async (c: Client, name: string, args: Record<string, unknown>) =>
  (await c.client.callTool({ name, arguments: args })) as unknown as Answer;

/**
 * Per tool the calls that come near the quarantine. `id` stands for the hidden
 * section and, in the second run, for one that does not exist.
 */
const CALLS: Record<string, (id: string) => Record<string, unknown>[]> = {
  search_knowledge: () => [{ query: "QTEXT QHEADING QNOTETITLE" }],
  list_notes: () => [{}],
  read_note: () => [{ file: MIXED }, { file: WAITING }],
  read_sections: (id) => [
    { sections: [{ file: MIXED, section_id: id }] },
    { sections: [{ file: MIXED, section_id: OPEN }] },
  ],
  list_relations: (id) => [
    { file: MIXED, section_id: OPEN },
    { file: MIXED, section_id: LATER },
    { file: MIXED, section_id: id },
  ],
  list_review_queue: () => [{}],
  list_vocabulary: () => [{}],
  list_bundles: () => [{}],
  propose_vocabulary_term: () => [{ kind: "type", term: "guideline" }],
  write_section: (id) => [{ file: MIXED, section_id: id, body: "x" }],
  create_section: (id) => [
    { file: MIXED, title: "New", body: "New text.", after_section_id: id },
    { file: WAITING, title: "New", body: "New text." },
  ],
  set_section_state: (id) => [{ file: MIXED, section_id: id, patch: { classification: "secret" } }],
  delete_section: (id) => [{ file: MIXED, section_id: id }],
  promote_heading: (id) => [{ file: MIXED, section_id: id, body: "a\n\n## b\n\nc" }],
  set_source: () => [{ file: WAITING, source_id: "q", title: "x" }],
  set_heading: (id) => [
    { file: MIXED, section_id: id, title: "x" },
    { file: MIXED, section_id: OPEN, level: 3 },
    { file: MIXED, section_id: LATER, level: 1 },
  ],
  set_note_title: () => [{ file: WAITING, title: "x" }],
  set_relation: (id) => [
    { file: MIXED, section_id: OPEN, rel: "see_also", target: `${MIXED}#${id}` },
    { file: MIXED, section_id: id, rel: "see_also", target: `${MIXED}#${OPEN}` },
  ],
  delete_relation: (id) => [{ file: MIXED, section_id: id, rel: "see_also", target: `${MIXED}#${OPEN}` }],
  set_relation_note: (id) => [{ file: MIXED, section_id: id, rel: "see_also", target: `${MIXED}#${OPEN}`, note: "x" }],
};

/** What `args` itself says, taken out: an answer may repeat what the caller sent. */
const withoutInput = (a: Answer, args: Record<string, unknown>): string => {
  let text = JSON.stringify({ c: a.content, s: a.structuredContent });
  for (const [id] of JSON.stringify(args).matchAll(/sec-[0-9a-f]+/g)) text = text.replaceAll(id, "");
  // A search repeats the words it found nowhere (ADR 0134): the caller's own, and only here.
  const nowhere = (a.structuredContent as { words_nowhere?: string[] }).words_nowhere;
  if (nowhere) {
    for (const w of nowhere) expect(String(args.query).split(/\s+/)).toContain(w);
    text = text
      .replace(`,"words_nowhere":${JSON.stringify(nowhere)}`, "")
      .replace(`in no form: ${nowhere.map((w) => `«${w}»`).join(", ")}.`, "");
  }
  return text;
};

beforeAll(async () => {
  bundle = await makeBundle();
  await bundle.write(
    MIXED,
    noteText({
      title: "Mixed",
      body:
        `## Open {#${OPEN}}\n\nOpen text.\n\n` +
        `### QHEADING {#${HIDDEN}}\n\nQTEXT.[^q]\n\n[^q]: QSOURCE. https://example.test/q\n\n` +
        `## Later {#${LATER}}\n\nLater text.`,
      sources: [{ id: "q", title: "QSOURCE", resource: "https://example.test/q" }],
      sections: [
        { id: OPEN, curation: "human_on_doubt" },
        { id: HIDDEN, quarantine: stamp(1), sources: ["q"] },
        { id: LATER, curation: "human_on_doubt" },
      ],
    }),
  );
  const waiting = (id: string, n: number) =>
    noteText({
      title: "QNOTETITLE",
      body: `## QHEADING {#${id}}\n\nQTEXT`,
      sections: [{ id, quarantine: stamp(n) }],
    });
  await bundle.write(WAITING, waiting("sec-aa0003", 2));
  await bundle.write(INBOX, waiting("sec-aa0005", 3));
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-qm", "quarantine"]);
  agent = await connectAs(bundle.root, "agent");
  human = await connectAs(bundle.root, "human", { person: CONFIRMER });
});

afterAll(async () => {
  await agent.close();
  await human.close();
  await bundle.cleanup();
});

describe("a section in quarantine does not exist for an agent", () => {
  it("every tool an agent is offered is asked here", async () => {
    const offered = (await agent.client.listTools()).tools.map((t) => t.name);
    expect(offered.sort()).toEqual(Object.keys(CALLS).sort());
    // The registry offers nothing else in the most closed space.
    expect(
      toolsFor({
        actor: "agent",
        profile: PROFILES.read_write,
        space: { name: "local", max_classification: "secret" },
      }).sort(),
    ).toEqual(offered);
  });

  it("every input that can name a section is known", async () => {
    // A new input that names a section has to go into SECTION_INPUTS
    // (quarantine-guard.ts) or be checked by its tool, as `target` and
    // `superseded_by` are; only then does its name belong here. `sections`
    // (read_sections) is read from the search index, which holds none.
    const known = ["section_id", "after_section_id", "target", "surfaced", "superseded_by", "sections"];
    const named = new Set<string>();
    const walk = (schema: unknown): void => {
      if (schema === null || typeof schema !== "object") return;
      for (const [k, v] of Object.entries((schema as { properties?: Record<string, unknown> }).properties ?? {})) {
        if (/section|target$|surfaced|superseded/.test(k)) named.add(k);
        walk(v);
        walk((v as { items?: unknown }).items);
      }
    };
    for (const t of (await agent.client.listTools()).tools) walk(t.inputSchema);
    expect([...named].sort()).toEqual([...known].sort());
  });

  for (const [name, calls] of Object.entries(CALLS)) {
    it(`${name}: names nothing of it and changes nothing`, async () => {
      const before = [await bundle.read(MIXED), await bundle.read(WAITING)];
      for (const [i, args] of calls(HIDDEN).entries()) {
        const a = await call(agent, name, args);
        const said = withoutInput(a, args);
        for (const s of SECRETS) expect(said, `${name} ${JSON.stringify(args)} says ${s}`).not.toContain(s);
        // The same answer as for an id that does not exist.
        const other = calls(UNKNOWN)[i] as Record<string, unknown>;
        if (JSON.stringify(other) !== JSON.stringify(args)) {
          const b = await call(agent, name, other);
          // read_sections names it among those not found; one missing
          // section is no error there.
          if (name !== "read_sections") expect(a.isError, JSON.stringify(a)).toBe(true);
          expect(said).toBe(withoutInput(b, other));
        }
      }
      expect([await bundle.read(MIXED), await bundle.read(WAITING)]).toEqual(before);
    });
  }

  it("a word that only a section in quarantine has stands nowhere, like one made up", async () => {
    const ask = async (query: string) =>
      (await call(agent, "search_knowledge", { query })).structuredContent as Record<string, unknown>;
    expect((await ask("QTEXT")).words_nowhere).toEqual(["QTEXT"]);
    expect((await ask("Gibtesnicht")).words_nowhere).toEqual(["Gibtesnicht"]);
  });

  it("a search that follows edges brings along nothing in quarantine, and does not say that there is more", async () => {
    vi.stubEnv("TAFLUX_SEARCH_DETAIL", "edges");
    const c = await connectAs(bundle.root, "agent");
    try {
      const a = await call(c, "search_knowledge", { query: "Later text", limit: 1 });
      expect(a.structuredContent.hits).toMatchObject([{ section_id: LATER }]);
      expect(a.structuredContent.neighbours).toMatchObject([{ section_id: OPEN, body: "Open text." }]);
      expect(a.structuredContent).not.toHaveProperty("left_out");
      const b = await call(c, "search_knowledge", { query: "Open text", limit: 10 });
      for (const s of [...SECRETS, HIDDEN]) expect(JSON.stringify([a, b])).not.toContain(s);
    } finally {
      await c.close();
      vi.unstubAllEnvs();
    }
  });

  it("a note with nothing else in it is not there; the others keep what is open", async () => {
    const listed = (await call(agent, "list_notes", {})).structuredContent.notes as { file: string }[];
    expect(listed.map((n) => n.file)).toContain(MIXED);
    expect(listed.map((n) => n.file)).not.toContain(WAITING);
    expect((await call(agent, "read_note", { file: WAITING })).structuredContent.error?.code).toBe("not_found");
    const note = (await call(agent, "read_note", { file: MIXED })).structuredContent;
    expect((note.sections as { section_id: string }[]).map((s) => s.section_id)).toEqual([OPEN, LATER]);
    const queue = (await call(agent, "list_review_queue", {})).structuredContent;
    expect((queue.inbox as { file: string }[]).map((n) => n.file)).not.toContain(INBOX);
  });

  it("a level that would move it along is refused, already in the preview", async () => {
    const a = await call(agent, "set_heading", { file: MIXED, section_id: OPEN, level: 6 });
    expect(a.structuredContent.error?.reason).toBe("quarantined_locked");
    // The title of the same section moves nothing and stays possible.
    const t = await call(agent, "set_heading", { file: MIXED, section_id: OPEN, title: "Open now" });
    expect(t.isError).not.toBe(true);
  });

  it("people still see it and can delete it", async () => {
    const note = (await call(human, "read_note", { file: MIXED })).structuredContent;
    expect((note.sections as { id: string }[]).map((s) => s.id)).toEqual([OPEN, HIDDEN, LATER]);
    expect(JSON.stringify(note.frontmatter)).toContain("QSOURCE");
    expect(JSON.stringify(await call(human, "list_notes", {}))).toContain("QNOTETITLE");
    expect(JSON.stringify(await call(human, "list_relations", { file: MIXED, section_id: OPEN }))).toContain(
      "QHEADING",
    );
    const gone = await call(human, "delete_section", { file: MIXED, section_id: HIDDEN });
    expect(gone.isError, JSON.stringify(gone)).not.toBe(true);
  });
});
