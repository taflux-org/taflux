import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  getSection,
  listSections,
  noteStateOf,
  type Person,
  parseDocument,
  sectionChecksum,
  serializeHeader,
} from "@taflux/knowledge-store";
import { afterEach, beforeEach, describe, expect, inject, it } from "vitest";
import { bodyHash, unchangedSince, validProposal } from "../src/inbox/proposals.js";
import { buildServer } from "../src/server.js";
import { type Bundle, connectAs, KGI_ALL, makeBundle } from "./helpers.js";

/**
 * An agent changes a section only with the checksum of the text it has read
 * (ADR 0132). Each refusal is checked with both halves: the reason, and that
 * nothing was written. What the editor sends instead: section-changed.test.ts.
 */

const LAURA: Person = { id: "laura", name: "Laura", groups: [] };
const FILE = "internal/guidelines/auth-service.md";
const TIMEOUT = "sec-b1e8d4";

interface Res {
  isError?: boolean;
  content: { text: string }[];
  structuredContent?: Record<string, unknown> & {
    error?: { reason?: string };
    checksum?: string;
    promoted?: { section_id: string; checksum: string }[];
  };
}
type Call = (name: string, args: Record<string, unknown>) => Promise<Res>;

async function agentOn(root: string, person: Person): Promise<{ call: Call; close: () => Promise<void> }> {
  const server = buildServer({
    bundleRoot: root,
    author: { name: "agent", email: "agent@taflux.test" },
    actor: "agent",
    currentPerson: () => person,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  // Not `connectAs`: its agent fills a missing checksum in.
  const client = new Client({ name: "checksum-test", version: "0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  return {
    call: async (name, args) => (await client.callTool({ name, arguments: args })) as unknown as Res,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

describe("a change by an agent", () => {
  let bundle: Bundle;
  let agent: { call: Call; close: () => Promise<void> };
  const at = { file: FILE, section_id: TIMEOUT };
  const stored = async (id = TIMEOUT) => {
    const s = getSection(parseDocument(await bundle.read(FILE)), id);
    if (!s) throw new Error(`no ${id}`);
    return { title: s.title, body: s.body, checksum: sectionChecksum(s.title, s.body) };
  };
  const head = async () => (await bundle.git(["rev-parse", "HEAD"])).trim();
  /** Every tool that needs the checksum, with a change that is otherwise allowed. */
  const changes: [string, Record<string, unknown>][] = [
    ["write_section", { ...at, body: "The client timeout is 45 seconds." }],
    ["promote_heading", { ...at, body: "The client timeout is 45 seconds.\n\n### Retry\n\nTwice." }],
    ["set_heading", { ...at, title: "Timeouts", confirm: true }],
    ["set_heading", { ...at, title: "Timeouts" }],
    ["delete_section", at],
  ];

  beforeEach(async () => {
    bundle = await makeBundle();
    // Agents may change what is not maintained by people only.
    const md = await bundle.read(FILE);
    await bundle.write(FILE, md.replaceAll("curation: human_only", "curation: ai_curated"));
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "--allow-empty", "-m", "open for agents"]);
    agent = await agentOn(bundle.root, LAURA);
  });
  afterEach(async () => {
    await agent.close();
    await bundle.cleanup();
  });

  it("without a checksum, or with one of another text or title, writes nothing at any tool", async () => {
    const before = await head();
    const now = await stored();
    for (const [name, args] of changes) {
      const none = await agent.call(name, args);
      expect(none.isError, name).toBe(true);
      expect(none.content[0]?.text, name).toContain("checksum is missing");
      // The old text instead, as the editor sends it, is not enough.
      expect((await agent.call(name, { ...args, base_body: now.body })).isError, name).toBe(true);
      for (const old of [
        sectionChecksum(now.title, "The client timeout is 10 seconds."),
        sectionChecksum("Another title", now.body),
      ]) {
        const stale = await agent.call(name, { ...args, checksum: old });
        expect(stale.structuredContent?.error?.reason, name).toBe("section_changed");
        expect(stale.content[0]?.text, name).toContain("read_sections");
      }
    }
    expect(await head()).toBe(before);
    expect((await stored()).body).toBe(now.body);
  });

  it("with the checksum it read goes through; the answer brings the next one", async () => {
    const read = await agent.call("read_sections", { sections: [at] });
    const [section] = read.structuredContent?.sections as { checksum: string }[];
    expect(section?.checksum).toBe((await stored()).checksum);

    // Three changes in a row without reading in between: the index is not asked.
    const wrote = await agent.call("write_section", {
      ...at,
      body: "The client timeout is 45 seconds.",
      checksum: section?.checksum,
    });
    expect(wrote.isError, wrote.content[0]?.text).not.toBe(true);
    expect(wrote.structuredContent?.checksum).toBe((await stored()).checksum);
    expect(wrote.content[0]?.text).toContain(`New checksum: ${wrote.structuredContent?.checksum}`);

    const renamed = await agent.call("set_heading", {
      ...at,
      title: "Timeouts",
      confirm: true,
      checksum: wrote.structuredContent?.checksum,
    });
    expect(renamed.isError, renamed.content[0]?.text).not.toBe(true);
    expect(renamed.structuredContent?.checksum).toBe((await stored()).checksum);

    const split = await agent.call("promote_heading", {
      ...at,
      body: "The client timeout is 50 seconds.\n\n### Retry\n\nTwice.",
      // As a small model may copy it.
      checksum: ` ${renamed.structuredContent?.checksum?.toUpperCase()}\n`,
    });
    expect(split.isError, split.content[0]?.text).not.toBe(true);
    const child = split.structuredContent?.promoted?.[0];
    expect(split.structuredContent?.checksum).toBe((await stored()).checksum);
    expect(child?.checksum).toBe((await stored(child?.section_id)).checksum);

    const gone = await agent.call("delete_section", {
      file: FILE,
      section_id: child?.section_id,
      checksum: child?.checksum,
    });
    expect(gone.isError, gone.content[0]?.text).not.toBe(true);
  });

  it("a section it has just created can be changed at once", async () => {
    const made = await agent.call("create_section", { file: FILE, title: "New", body: "First.", type: "guideline" });
    expect(made.isError, made.content[0]?.text).not.toBe(true);
    const id = made.structuredContent?.section_id as string;
    expect(made.structuredContent?.checksum).toBe((await stored(id)).checksum);
  });

  it("somebody saved in between: refused, and the other text stays", async () => {
    const { checksum } = await stored();
    const human = await connectAs(bundle.root, "human");
    try {
      await human.client.callTool({ name: "write_section", arguments: { ...at, body: "Sixty seconds." } });
    } finally {
      await human.close();
    }
    const late = await agent.call("write_section", { ...at, body: "Ninety seconds.", checksum });
    expect(late.structuredContent?.error?.reason).toBe("section_changed");
    expect((await stored()).body).toContain("Sixty seconds.");
  });
});

describe("the checksum of the index and of the file", () => {
  // An agent reads from the index, and its change is compared with the file. Were
  // one of them to keep a text a little differently, no change to such a section
  // would ever go through.
  it("is the same for every section of the example knowledge base", async () => {
    const root = await mkdtemp(join(tmpdir(), "taflux-checksum-"));
    let close: (() => Promise<void>) | undefined;
    try {
      await cp(inject("kgiTree"), root, { recursive: true });
      const git = (...a: string[]) => execFileSync("git", a, { cwd: root, encoding: "utf8" });
      git("init", "-q");
      git("add", "-A");
      git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init");
      const agent = await agentOn(root, KGI_ALL);
      close = agent.close;
      const wanted: { file: string; section_id: string; checksum: string }[] = [];
      for (const file of git("ls-files", "-z", "*.md").split("\0").filter(Boolean)) {
        for (const s of listSections(parseDocument(await readFile(join(root, file), "utf8")))) {
          if (s.id) wanted.push({ file, section_id: s.id, checksum: sectionChecksum(s.title, s.body) });
        }
      }
      const got = new Map<string, string | undefined>();
      for (let i = 0; i < wanted.length; i += 20) {
        const sections = wanted.slice(i, i + 20).map(({ file, section_id }) => ({ file, section_id }));
        const res = await agent.call("read_sections", { sections, max_chars: 40_000 });
        expect(res.isError, res.content[0]?.text).not.toBe(true);
        for (const s of res.structuredContent?.sections as { section_id: string; checksum?: string }[]) {
          got.set(s.section_id, s.checksum);
        }
      }
      // All but the few that wait in quarantine.
      expect(got.size).toBeGreaterThan(wanted.length - 5);
      expect(got.size).toBeGreaterThan(20);
      const differs = wanted.filter((w) => got.has(w.section_id) && got.get(w.section_id) !== w.checksum);
      expect(differs).toEqual([]);
    } finally {
      await close?.();
      await rm(root, { recursive: true, force: true });
    }
  }, 120_000);
});

describe("what a waiting proposal was made for", () => {
  const section = { title: "Rule", body: "Ten years." };

  it("fits by the checksum, title included, or by the hash of the text as before", () => {
    const checksum = sectionChecksum(section.title, section.body);
    expect(unchangedSince(checksum, section)).toBe(true);
    expect(unchangedSince(checksum, { ...section, title: "Exception" })).toBe(false);
    expect(unchangedSince(checksum, { ...section, body: "Five years." })).toBe(false);
    expect(unchangedSince(bodyHash(section.body), section)).toBe(true);
    expect(unchangedSince(bodyHash("Five years."), section)).toBe(false);
  });

  it("survives the header, also where a checksum looks like a number", () => {
    for (const base of [
      "123456789012",
      "1234567e8901",
      "000000000012",
      "0b1010101010",
      "abcdefabcdef",
      "a".repeat(64),
    ]) {
      const header = serializeHeader({
        taflux: { proposal_for: "a/b.md#sec-a1b2c3", proposal_base: base, sections: [] },
      } as never);
      const note = noteStateOf(
        parseDocument(`---\n${header.replace(/^---\n|---\n?$/g, "")}---\n\n## x {#sec-000001}\n`),
      );
      expect(note.proposal_base, header).toBe(base);
      expect(validProposal(note)).toBe(true);
    }
    expect(validProposal({ proposal_for: "a/b.md#sec-a1b2c3", proposal_base: "abc", sections: [] })).toBe(false);
  });
});
