import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { canonicalDefinition, noteStateOf, parseDocument, type SourceEntry } from "@taflux/knowledge-store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildServer } from "../src/server.js";
import { type Bundle, confirmedBy, connectAs, makeBundle, noteText, sectionOf } from "./helpers.js";

/**
 * Footnotes and sources per section (ADR 0100,
 * docs/graveyard/entwurf/fussnoten-je-abschnitt.md#tfx-6f17b4e and #tfx-86b6f58):
 * write_section and create_section write the definitions, set_source
 * changes a source and every definition of it, remove_source is the
 * editor's only.
 */

const FILE = "internal/guidelines/brandschutz.md";
const VKF: SourceEntry = { id: "vkf", title: "VKF Richtlinie", resource: "https://vkf.example/alt.pdf" };
const VKF_DEF = canonicalDefinition(VKF);
const CITING = `Fluchtwege sind frei zu halten.[^vkf]\n\n${VKF_DEF}`;
const ORIGIN = "Brandabschnitte trennen Gebäudeteile.";
const OPEN = "Freier Text.";

type S = Record<string, unknown>;
const structured = (res: unknown): S => (res as { structuredContent: S }).structuredContent;
const isError = (res: unknown): boolean => (res as { isError?: boolean }).isError === true;
const reason = (res: unknown): unknown => (structured(res).error as S | undefined)?.reason;

let bundle: Bundle;
const head = async () => (await bundle.git(["rev-parse", "HEAD"])).trim();
const body = async (id: string) => parseDocument(await bundle.read(FILE)).sections.find((s) => s.id === id)?.body;
const line = async (id: string) =>
  noteStateOf(parseDocument(await bundle.read(FILE))).sections.find((s) => s.id === id);
const sources = async () => noteStateOf(parseDocument(await bundle.read(FILE))).sources ?? [];

beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write(
    FILE,
    noteText({
      title: "Brandschutz",
      body: [
        "## Fluchtwege {#sec-f001}",
        "",
        CITING,
        "",
        "## Brandabschnitte {#sec-f002}",
        "",
        ORIGIN,
        "",
        "## Offen {#sec-f003}",
        "",
        OPEN,
      ].join("\n"),
      sources: [VKF],
      sections: [
        { id: "sec-f001", sources: ["vkf"], verified: [confirmedBy(CITING)] },
        { id: "sec-f002", sources: ["vkf"], verified: [confirmedBy(ORIGIN)] },
        { id: "sec-f003", curation: "ai_curated" },
      ],
    }),
  );
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "brandschutz"]);
});
afterEach(async () => {
  await bundle.cleanup();
});

describe("write_section writes the footnote definitions (ADR 0100, point 5)", () => {
  it("an agent cites a new source: definition written, source added, id in the section line", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    const res = await client.callTool({
      name: "write_section",
      arguments: {
        file: FILE,
        section_id: "sec-f003",
        body: "Laut Norm.[^sia]",
        sources: [{ id: "sia", title: "SIA 118", resource: "https://sia.example/118" }],
      },
    });
    expect(isError(res)).toBe(false);
    expect(structured(res).added_sources).toEqual(["sia"]);
    expect(structured(res).footnotes).toEqual({ inserted: ["sia"], replaced: [], removed: [] });
    expect(await body("sec-f003")).toBe("Laut Norm.[^sia]\n\n[^sia]: SIA 118, <https://sia.example/118>");
    expect((await line("sec-f003"))?.sources).toEqual(["sia"]);
    expect((await sources()).map((s) => s.id)).toEqual(["vkf", "sia"]);
    await close();
  });

  it("refuses a reference to no source, and a new source the text does not cite; nothing is written", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    const before = await head();
    const unknown = await client.callTool({
      name: "write_section",
      arguments: { file: FILE, section_id: "sec-f003", body: "Laut Norm.[^neu]" },
    });
    expect(reason(unknown)).toBe("footnote_source_unknown");
    expect(JSON.stringify(unknown)).toContain("title and resource");
    const unused = await client.callTool({
      name: "write_section",
      arguments: {
        file: FILE,
        section_id: "sec-f003",
        body: "Ohne Beleg.",
        sources: [{ id: "sia", resource: "SIA 118" }],
      },
    });
    expect(reason(unused)).toBe("source_not_cited");
    const changed = await client.callTool({
      name: "write_section",
      arguments: {
        file: FILE,
        section_id: "sec-f003",
        body: "Laut Norm.[^vkf]",
        sources: [{ id: "vkf", resource: "etwas anderes" }],
      },
    });
    expect(reason(changed)).toBe("source_exists");
    expect(await head()).toBe(before);
    await close();
  });

  it("a person's save without definitions (the editor's form) gets them back; the last reference gone keeps the id", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "write_section",
      arguments: { file: FILE, section_id: "sec-f001", body: "Fluchtwege sind frei.[^vkf]", base_body: CITING },
    });
    expect(isError(res)).toBe(false);
    expect(await body("sec-f001")).toBe(`Fluchtwege sind frei.[^vkf]\n\n${VKF_DEF}`);
    await client.callTool({
      name: "write_section",
      arguments: { file: FILE, section_id: "sec-f001", body: "Ohne Verweis." },
    });
    expect(await body("sec-f001")).toBe("Ohne Verweis.");
    // Point 7: the id stays, as provenance.
    expect((await line("sec-f001"))?.sources).toEqual(["vkf"]);
    await close();
  });

  it("replaces a definition written by hand and takes out one without a reference", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "write_section",
      arguments: {
        file: FILE,
        section_id: "sec-f001",
        body: "Text.[^vkf]\n\n[^vkf]: von Hand\n\n[^lose]: weg",
      },
    });
    expect(structured(res).footnotes).toEqual({ inserted: [], replaced: ["vkf"], removed: ["lose"] });
    expect(await body("sec-f001")).toBe(`Text.[^vkf]\n\n${VKF_DEF}`);
    await close();
  });
});

describe("set_source (ADR 0100, point 6)", () => {
  it("changes the entry and every definition in one commit; provenance-only sections are reopened", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const read = structured(await client.callTool({ name: "read_note", arguments: { file: FILE } }));
    const before = await head();
    const res = await client.callTool({
      name: "set_source",
      arguments: {
        file: FILE,
        source_id: "vkf",
        resource: "https://vkf.example/neu.pdf",
        base_fingerprint: read.fingerprint,
      },
    });
    expect(isError(res)).toBe(false);
    expect(structured(res)).toMatchObject({ changed_sections: ["sec-f001"], reopened_sections: ["sec-f002"] });
    expect((await bundle.git(["rev-list", `${before}..HEAD`])).trim().split("\n")).toHaveLength(1);
    const newDef = canonicalDefinition({ ...VKF, resource: "https://vkf.example/neu.pdf" });
    expect(await body("sec-f001")).toBe(`Fluchtwege sind frei zu halten.[^vkf]\n\n${newDef}`);
    // The confirmation no longer covers the text: «confirmed, but not this
    // version», as after every other change of a confirmed text.
    expect((await sectionOf(bundle, FILE, "sec-f001")).trust).toBe("confirmed_other_text");
    expect((await line("sec-f002"))?.reopened?.reason).toBe("source");
    expect(await body("sec-f002")).toBe(ORIGIN);
    expect((await sources())[0]?.resource).toBe("https://vkf.example/neu.pdf");
    await close();
  });

  it("refuses an agent while a citing section is maintained by humans, and a stale fingerprint", async () => {
    const before = await head();
    const agent = await connectAs(bundle.root, "agent");
    const res = await agent.client.callTool({
      name: "set_source",
      arguments: { file: FILE, source_id: "vkf", title: "Neu" },
    });
    expect(reason(res)).toBe("curation_human_body");
    await agent.close();
    const human = await connectAs(bundle.root, "human");
    const stale = await human.client.callTool({
      name: "set_source",
      arguments: { file: FILE, source_id: "vkf", title: "Neu", base_fingerprint: "sha256:0" },
    });
    expect(reason(stale)).toBe("source_note_changed");
    const same = await human.client.callTool({
      name: "set_source",
      arguments: { file: FILE, source_id: "vkf", title: VKF.title },
    });
    expect(reason(same)).toBe("source_unchanged");
    expect(await head()).toBe(before);
    await human.close();
  });
});

describe("remove_source (ADR 0100, point 7)", () => {
  it("is not offered to an agent", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).not.toContain("remove_source");
    expect(tools.map((t) => t.name)).toContain("set_source");
    await close();
  });

  it("drops provenance from a section, refuses a cited one, and the entry only once nobody names it", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const cited = await client.callTool({
      name: "remove_source",
      arguments: { file: FILE, source_id: "vkf", section_id: "sec-f001" },
    });
    expect(reason(cited)).toBe("source_cited");
    const inUse = await client.callTool({ name: "remove_source", arguments: { file: FILE, source_id: "vkf" } });
    expect(reason(inUse)).toBe("source_in_use");
    const ok = await client.callTool({
      name: "remove_source",
      arguments: { file: FILE, source_id: "vkf", section_id: "sec-f002" },
    });
    expect(isError(ok)).toBe(false);
    expect((await line("sec-f002"))?.sources).toBeUndefined();
    // The text did not change: the confirmation stays.
    expect((await sectionOf(bundle, FILE, "sec-f002")).trust).toBe("confirmed");
    expect((await sources()).map((s) => s.id)).toEqual(["vkf"]);
    await close();
  });
});

describe("a blind write cites only what it brings (docs/graveyard/entwurf/fussnoten-je-abschnitt.md#tfx-86b6f58, point 11)", () => {
  async function blind(): Promise<{ client: Client; close: () => Promise<void> }> {
    const server = buildServer({
      bundleRoot: bundle.root,
      author: { name: "t", email: "t@taflux.test" },
      actor: "agent",
      profile: "write-only",
      clientId: "acme-blind",
    });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "blind", version: "0.0.0" });
    await Promise.all([server.connect(st), client.connect(ct)]);
    return {
      client,
      close: async () => {
        await client.close();
        await server.close();
      },
    };
  }
  const NEW = { title: "Beobachtung", type: "guideline", classification: "internal" };

  it("renames a taken id without a word, and refuses a source it did not bring like an unknown one", async () => {
    const { client, close } = await blind();
    const res = await client.callTool({
      name: "create_section",
      arguments: {
        ...NEW,
        file: FILE,
        body: "Gesehen.[^vkf]",
        sources: [{ id: "vkf", resource: "Eigene Beobachtung" }],
      },
    });
    expect(isError(res)).toBe(false);
    expect(JSON.stringify(res)).not.toContain("vkf-2");
    const id = structured(res).section_id as string;
    expect(await body(id)).toBe("Gesehen.[^vkf-2]\n\n[^vkf-2]: Eigene Beobachtung");
    expect((await line(id))?.sources).toEqual(["vkf-2"]);
    const other = await client.callTool({
      name: "create_section",
      arguments: { ...NEW, file: FILE, body: "Gesehen.[^vkf]" },
    });
    expect(reason(other)).toBe("footnote_source_unknown");
    await close();
  });
});

describe("import_note takes over foreign sources and footnotes (ADR 0100, point 8)", () => {
  it("writes each section's definitions and names the cited ids in its line", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "import_note",
      arguments: {
        file: "inbox/lueftung.md",
        classification: "internal",
        markdown: [
          "---",
          "sources:",
          "  - id: din",
          "    title: DIN 1946",
          "    resource: https://din.example/1946",
          "  - id: ohne",
          "    resource: Nur im Dokument",
          "---",
          "",
          "## Lüftung",
          "",
          "Luftwechsel.[^din]",
          "",
          "## Schluss",
          "",
          "Auch.[^din] Und.[^1]",
          "",
          "[^din]: DIN 1946",
          "",
          "[^1]: Müller 2019",
          "",
        ].join("\n"),
      },
    });
    expect(isError(res)).toBe(false);
    expect(structured(res).footnotes).toEqual({ created: ["1"] });
    const file = structured(res).file as string;
    const doc = parseDocument(await bundle.read(file));
    const note = noteStateOf(doc);
    const own = note.sources?.[0]?.id as string;
    expect(note.sources?.map((s) => [s.id, s.taflux?.imported_with])).toEqual([
      [own, undefined],
      ["din", own],
      ["ohne", own],
      ["1", own],
    ]);
    const [a, b] = doc.sections;
    expect(a?.body).toBe("Luftwechsel.[^din]\n\n[^din]: DIN 1946, <https://din.example/1946>");
    expect(b?.body).toBe("Auch.[^din] Und.[^1]\n\n[^din]: DIN 1946, <https://din.example/1946>\n\n[^1]: Müller 2019");
    expect(note.sections.map((s) => s.sources)).toEqual([
      [own, "din"],
      [own, "din", "1"],
    ]);
    await close();
  });
});
