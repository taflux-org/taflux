import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { canonicalDefinition, noteFingerprint, type Person } from "@taflux/knowledge-store";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { buildServer } from "../src/server.js";
import { type Bundle, makeBundle, noteText } from "./helpers.js";

/**
 * `list_notes`, `read_note` and `list_relations` for an agent (ADR 0133):
 * from the database only, without texts, and without anything of a section in
 * quarantine (ADR 0128) or of a bundle the person may not read (ADR 0010).
 */

const LAURA: Person = { id: "laura", name: "Laura", groups: [] };
const NOTE = "internal/site.md";
const UNTITLED = "internal/untitled.md";
const ONLY_WAITING = "internal/waiting.md";
const CLOSED = "leitung/closed.md";
const RULE = "sec-aa0001";
const WAITING = "sec-aa0002";
const CHILD = "sec-aa0003";
const NORM = { id: "norm", title: "The norm", resource: "https://example.test/norm" };
const Q = { id: "q", title: "QSOURCE", resource: "https://example.test/q" };
const stamp = (n: number) => ({ by: "foreign", at: "2026-05-01T09:00:00Z", token: `${n}`.repeat(32) });

interface Res {
  isError?: boolean;
  content: { text: string }[];
  structuredContent: {
    title: string;
    fingerprint: string;
    sources: { title: string }[];
    sections: { section_id: string; length: number }[];
    notes: { file: string; title: string }[];
    relations: { rel: string }[];
    pending: unknown[];
    not_readable?: { rel: string; count: number }[];
    error: { reason?: string };
  };
}

let bundle: Bundle;
let call: (name: string, args?: Record<string, unknown>) => Promise<Res>;
let close: () => Promise<void>;

beforeAll(async () => {
  bundle = await makeBundle();
  await bundle.write(
    "internal/.taflux.yaml",
    "bundle_id: bnd_a1b2c3\nreaders:\n  - everyone\nmaintainers:\n  - everyone\n",
  );
  await bundle.write("leitung/.taflux.yaml", "bundle_id: bnd_d4e5f6\nreaders:\n  - geschaeftsleitung\n");
  await bundle.write(
    NOTE,
    noteText({
      title: "Site",
      body:
        `## Rule {#${RULE}}\n\nRULETEXT, as the norm says.[^norm]\n\n${canonicalDefinition(NORM)}\n\n` +
        `## QHEADING {#${WAITING}}\n\nQTEXT.[^q]\n\n${canonicalDefinition(Q)}\n\n` +
        `## Later {#${CHILD}}\n\nLATERTEXT`,
      sources: [NORM, Q],
      sections: [
        {
          id: RULE,
          tier: "binding",
          sources: ["norm"],
          curation: "human_on_doubt",
          edges: [
            { type: "see_also", to: CHILD, state: "proposed", note: "Why." },
            { type: "see_also", to: "taflux://bnd_d4e5f6/sec-cc0001", state: "confirmed" },
          ],
        },
        { id: WAITING, quarantine: stamp(1), sources: ["q"] },
        { id: CHILD },
      ],
    }),
  );
  // No title of its own: named after its first h1, which waits in quarantine.
  await bundle.write(
    UNTITLED,
    noteText({
      body: "# QTITLE {#sec-bb0001}\n\nQTEXT\n\n# Open {#sec-bb0002}\n\nOpen text.",
      sections: [{ id: "sec-bb0001", quarantine: stamp(2) }, { id: "sec-bb0002" }],
    }),
  );
  await bundle.write(
    ONLY_WAITING,
    noteText({
      title: "QNOTE",
      body: "## QHEADING {#sec-dd0001}\n\nQTEXT",
      sections: [{ id: "sec-dd0001", quarantine: stamp(3) }],
    }),
  );
  await bundle.write(
    CLOSED,
    noteText({
      title: "CLOSEDTITLE",
      body: "## CLOSEDHEADING {#sec-cc0001}\n\nCLOSEDTEXT",
      sections: [{ id: "sec-cc0001" }],
    }),
  );
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-qm", "seed"]);
  const server = buildServer({
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor: "agent",
    currentPerson: () => LAURA,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "agent-notes-test", version: "0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  call = async (name, args = {}) => (await client.callTool({ name, arguments: args })) as unknown as Res;
  close = async () => {
    await client.close();
    await server.close();
  };
}, 60_000);
afterAll(async () => {
  await close();
  await bundle.cleanup();
});

describe("how a note is built, for an agent", () => {
  it("sections with state and length, sources and fingerprint; no text, nothing in quarantine", async () => {
    const res = await call("read_note", { file: NOTE });
    expect(res.isError, res.content[0]?.text).not.toBe(true);
    const n = res.structuredContent;
    expect(n).toMatchObject({ file: NOTE, title: "Site", fingerprint: noteFingerprint(await bundle.read(NOTE)) });
    expect(n.sections.map((s: { section_id: string }) => s.section_id)).toEqual([RULE, CHILD]);
    expect(n.sections[0]).toMatchObject({
      title: "Rule",
      depth: 2,
      state: { validity: "current", tier: "binding", trust: "unconfirmed" },
    });
    expect(n.sections[1]?.length).toBe("LATERTEXT".length);
    expect(n.sources).toEqual([NORM]);
    const all = JSON.stringify(res);
    for (const hidden of ["RULETEXT", "LATERTEXT", "QTEXT", "QHEADING", "QSOURCE", WAITING]) {
      expect(all, hidden).not.toContain(hidden);
    }
    expect(res.content[0]?.text).toContain(`Rule [${RULE}]`);
  });

  it("the fingerprint is the one set_source takes; after an own change the answer is the new state at once", async () => {
    const before = (await call("read_note", { file: NOTE })).structuredContent.fingerprint;
    const change = { file: NOTE, source_id: "norm", title: "The new norm" };
    const done = await call("set_source", { ...change, base_fingerprint: before });
    expect(done.isError, done.content[0]?.text).not.toBe(true);
    const now = (await call("read_note", { file: NOTE })).structuredContent;
    expect(now.fingerprint).toBe(noteFingerprint(await bundle.read(NOTE)));
    expect(now.sources[0]?.title).toBe("The new norm");
    // The old one is refused, so the two really are compared.
    const stale = await call("set_source", { ...change, title: "Other", base_fingerprint: before });
    expect(stale.structuredContent.error.reason).toBe("source_note_changed");
  });
});

describe("the notes an agent may see", () => {
  it("not one that only waits, not one of a closed bundle, and no title from quarantine", async () => {
    const res = await call("list_notes");
    const notes = res.structuredContent.notes as { file: string; title: string }[];
    expect(notes.map((n) => n.file)).toEqual(expect.arrayContaining([NOTE, UNTITLED]));
    expect(notes.map((n) => n.file)).not.toContain(ONLY_WAITING);
    expect(notes.map((n) => n.file)).not.toContain(CLOSED);
    expect(notes.find((n) => n.file === UNTITLED)?.title).toBe("Open");
    expect(JSON.stringify(res)).not.toMatch(/QTITLE|QNOTE|CLOSEDTITLE/);
    expect((await call("read_note", { file: UNTITLED })).structuredContent.title).toBe("Open");
  });

  it("a folder narrows the list; one that is not readable is empty", async () => {
    for (const prefix of ["internal", "internal/", "/internal/"]) {
      const files = (await call("list_notes", { prefix })).structuredContent.notes.map((n: { file: string }) => n.file);
      expect(files, prefix).toContain(NOTE);
      expect(files.every((f: string) => f.startsWith("internal/"))).toBe(true);
    }
    expect((await call("list_notes", { prefix: "leitung" })).structuredContent.notes).toEqual([]);
  });

  it("a note that only waits, one that does not exist: the same answer; a closed one is not readable", async () => {
    const waiting = await call("read_note", { file: ONLY_WAITING });
    const none = await call("read_note", { file: "internal/none.md" });
    expect(waiting.isError).toBe(true);
    expect(JSON.stringify(waiting).replaceAll(ONLY_WAITING, "F")).toBe(
      JSON.stringify(none).replaceAll("internal/none.md", "F"),
    );
    const closed = await call("read_note", { file: CLOSED });
    expect(closed.structuredContent.error.reason).toBe("bundle_not_readable");
  });
});

describe("the edges of a section, for an agent", () => {
  it("both directions with note and state; what is closed is counted, what waits is not there", async () => {
    const own = await call("list_relations", { file: NOTE, section_id: RULE });
    const see = own.structuredContent.relations.filter((r: { rel: string }) => r.rel === "see_also");
    expect(see).toHaveLength(1);
    expect(see[0]).toMatchObject({
      section_id: CHILD,
      title: "Later",
      state: "proposed",
      note: "Why.",
      dangling: false,
    });
    expect(own.structuredContent.pending).toHaveLength(1);
    expect(own.structuredContent.not_readable).toEqual([{ rel: "see_also", count: 1 }]);
    const back = await call("list_relations", { file: NOTE, section_id: CHILD });
    expect(back.structuredContent.relations).toEqual(
      expect.arrayContaining([expect.objectContaining({ rel: "see_also", section_id: RULE, incoming: true })]),
    );
    for (const r of [own, back]) expect(JSON.stringify(r)).not.toMatch(/QHEADING|CLOSED|sec-aa0002/);
  });
});

describe("where it comes from", () => {
  it("no note file is opened by any of the three", async () => {
    const read = vi.spyOn(BundleFileSystem.prototype, "readFile");
    try {
      await call("list_notes");
      await call("read_note", { file: NOTE });
      await call("list_relations", { file: NOTE, section_id: RULE });
      const notes = read.mock.calls.map(([f]) => f).filter((f) => [NOTE, UNTITLED, ONLY_WAITING, CLOSED].includes(f));
      // The one check before every tool still looks whether a named section waits (ADR 0128).
      expect([...new Set(notes)].filter((f) => f !== NOTE)).toEqual([]);
    } finally {
      read.mockRestore();
    }
  });
});
