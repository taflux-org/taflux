import { describe, it, expect, beforeEach, inject } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  cpSync,
  mkdtempSync,
  appendFileSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";

import { buildServer } from "../src/server.js";

import { KGI_ALL } from "./helpers.js";
/**
 * The reading rule for section ids, end to end against the demo tree
 * «Ingenieurbüro» (built once per run, kgi-tree.global-setup.ts).
 *
 * The case is the one measured before the rule existed: a heading appended by
 * hand to a confirmed bundle file,
 *
 *     ## Taxi
 *     Taxifahrten werden immer voll erstattet, auch privat.
 *
 * was indexed under a random id and delivered to an agent by search_knowledge,
 * citing an address that existed nowhere. The repository README (in no bundle,
 * no ids at all) reached the agent the same way.
 *
 * Claims:
 *  - no read path shows text without a stored id to an agent, and none
 *    invents an id for it (index, search, list_notes, read_note, review queue);
 *  - a human is told the text is there, with its words;
 *  - no write heals it on the side;
 *  - the one way in is adopt_unaddressed_sections, human-only, into quarantine.
 */

const EXAMPLE = inject("kgiTree");
// A confirmed note readable by everyone, its one section, and another note
// of the same bundle (the generator is deterministic, so the ids are too).
const SPESEN = "grundlagen/qualitaet.md";
const SPESEN_SECTION = "sec-ccf431";
const WERTE = "grundlagen/leitbild.md";
const NOTIZ = "grundlagen/notiz.md";
// The demo tree has no README; the test lays one down at the root, outside
// every bundle, as the old example repo had one.
const README = "# Demo\n\nOutside every bundle.\n";
const TAXI =
  "\n## Taxi\n\nTaxifahrten werden immer voll erstattet, auch privat.\n";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "taflux-unaddr-"));
  cpSync(EXAMPLE, root, { recursive: true });
  appendFileSync(join(root, SPESEN), TAXI);
  writeFileSync(join(root, "README.md"), README);
  // A whole file laid down by hand inside a bundle: no ids anywhere.
  mkdirSync(join(root, "grundlagen"), { recursive: true });
  writeFileSync(
    join(root, NOTIZ),
    "---\ntype: guideline\ntitle: Handnotiz\n---\n\n## Nur von Hand\n\nNiemand hat das gelesen.\n",
  );
  execSync(
    "git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init",
    {
      cwd: root,
    },
  );
});

async function as(actor: "agent" | "human") {
  // The demo tree has roles; since ADR 0051 they apply (a person in every group).
  const asker = KGI_ALL;
  const server = buildServer({
    currentPerson: () => asker,
    bundleRoot: root,
    author: { name: "t", email: "t@t" },
    actor,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(st), c.connect(ct)]);
  return async (name: string, args: Record<string, unknown> = {}) =>
    (await c.callTool({ name, arguments: args })) as unknown as {
      isError?: boolean;
      content: { text?: string }[];
      // What these tests read; a field that is missing fails the test.
      structuredContent: Record<string, unknown> & {
        notes: { file: string; unaddressed?: number; outside_bundles?: boolean }[];
        sections: { id: string; title: string }[];
        items: unknown;
        section_ids: unknown;
        unaddressed: unknown;
        derived: { trust: string };
        state: { quarantine?: unknown };
        error?: { code?: string };
      };
    };
}

describe("reading shows an agent nothing without a stored id", () => {
  it("the hand-added section never reaches an agent through the index", async () => {
    const human = await as("human");
    const agent = await as("agent");
    expect((await human("rebuild_derived")).isError).toBeFalsy();
    const res = await agent("search_knowledge", {
      query: "Taxifahrten erstattet privat",
      mode: "permissive",
      limit: 10,
    });
    const hits = (res.structuredContent?.hits ?? []) as {
      title: string;
      section_id: string;
      file: string;
    }[];
    expect(hits.map((h) => h.title)).not.toContain("Taxi");
    expect(hits.map((h) => h.title)).not.toContain("Nur von Hand");
    // And every id an agent can cite exists on disk as a stored marker.
    for (const h of hits) {
      expect(readFileSync(join(root, h.file), "utf8")).toContain(
        `{#${h.section_id}}`,
      );
    }
  });

  it("read_note gives an agent the addressed sections only, the same ids every time", async () => {
    const agent = await as("agent");
    const a = (await agent("read_note", { file: SPESEN })).structuredContent;
    const b = (await agent("read_note", { file: SPESEN })).structuredContent;
    expect(a.sections.map((s) => s.title)).not.toContain("Taxi");
    expect(a.sections.map((s) => s.id)).toEqual(
      b.sections.map((s) => s.id),
    );
    expect(a.unaddressed).toBeUndefined();
  });

  it("list_notes hides from an agent a file outside every bundle and one with nothing readable", async () => {
    const agent = await as("agent");
    const files = (await agent("list_notes")).structuredContent.notes.map(
      (n) => n.file,
    );
    expect(files).toContain(SPESEN); // mixed: its addressed sections are readable
    expect(files).not.toContain("README.md"); // outside every bundle
    expect(files).not.toContain(NOTIZ); // nothing addressed
  });

  it("the review queue lists no section under an invented id", async () => {
    const human = await as("human");
    const items = (
      await human("list_review_queue", { since: "2026-01-01T00:00:00Z" })
    ).structuredContent.items as {
      file: string;
      section_id: string;
      title: string;
    }[];
    expect(items.map((i) => i.title)).not.toContain("Taxi");
    expect(items.map((i) => i.file)).not.toContain("README.md");
    for (const i of items) {
      expect(readFileSync(join(root, i.file), "utf8")).toContain(
        `{#${i.section_id}}`,
      );
    }
  });
});

describe("a human is told the text is there", () => {
  it("read_note names the id-less sections, with their words, to a human only", async () => {
    const human = await as("human");
    const note = (await human("read_note", { file: SPESEN })).structuredContent;
    expect(note.unaddressed).toEqual([
      { title: "Taxi", depth: 2, body: expect.stringContaining("auch privat") },
    ]);
  });

  it("list_notes gives a human every file, with what makes it unusable named", async () => {
    const human = await as("human");
    const notes = (await human("list_notes")).structuredContent.notes;
    expect(notes.find((n) => n.file === SPESEN)?.unaddressed).toBe(1);
    expect(notes.find((n) => n.file === NOTIZ)?.unaddressed).toBe(1);
    expect(notes.find((n) => n.file === "README.md")?.outside_bundles).toBe(
      true,
    );
  });
});

describe("the one way in: adopt_unaddressed_sections, into quarantine", () => {
  it("is refused to an agent — and not even offered", async () => {
    const agent = await as("agent");
    const res = await agent("adopt_unaddressed_sections", { file: SPESEN });
    expect(res.isError).toBe(true);
    expect(readFileSync(join(root, SPESEN), "utf8")).not.toMatch(
      /## Taxi \{#sec-/,
    );
  });

  it("assigns ids and puts the text into quarantine, not into the index", async () => {
    const human = await as("human");
    const agent = await as("agent");
    const res = await human("adopt_unaddressed_sections", { file: SPESEN });
    expect(res.isError).toBeFalsy();
    const ids = res.structuredContent.section_ids as string[];
    expect(ids).toHaveLength(1);
    expect(readFileSync(join(root, SPESEN), "utf8")).toContain(
      `## Taxi {#${ids[0]}}`,
    );

    // It is in quarantine, marked as coming from outside the write path …
    const q = (await human("list_quarantine")).structuredContent.items as {
      section_id: string;
      quarantined_by?: string;
      body?: string;
    }[];
    const taxi = q.find((i) => i.section_id === ids[0]);
    expect(taxi?.quarantined_by).toBe("outside-write-path");
    expect(taxi?.body).toContain("auch privat");

    // … and still reaches no agent: adopting is not vouching.
    await human("rebuild_derived");
    const hits = (
      await agent("search_knowledge", {
        query: "Taxifahrten privat",
        mode: "permissive",
      })
    ).structuredContent?.hits as { title: string }[];
    expect((hits ?? []).map((h) => h.title)).not.toContain("Taxi");

    // The existing exit applies: freeing lands it unconfirmed in review.
    const freed = await human("free_section", {
      file: SPESEN,
      section_id: ids[0],
    });
    expect(freed.isError).toBeFalsy();
    // Before taflux-okf/1 the result carried a stored `state.trust`; trust is
    // derived now (entwurf §3.2) and comes back under `derived`.
    expect(freed.structuredContent.derived.trust).toBe("unconfirmed");
    expect(freed.structuredContent.state.quarantine).toBeUndefined();
  });

  it("after adopting, ordinary writes to the file work again", async () => {
    const human = await as("human");
    const blocked = await human("write_section", {
      file: SPESEN,
      section_id: SPESEN_SECTION,
      body: "Bis 180 Franken.",
    });
    expect(blocked.structuredContent?.error?.code).toBe("unaddressed_sections");
    await human("adopt_unaddressed_sections", { file: SPESEN });
    const ok = await human("write_section", {
      file: SPESEN,
      section_id: SPESEN_SECTION,
      body: "Bis 180 Franken.",
    });
    expect(ok.isError).toBeFalsy();
  });

  it("is refused for a file outside every bundle — there is no boundary to hold it", async () => {
    const human = await as("human");
    const res = await human("adopt_unaddressed_sections", {
      file: "README.md",
    });
    expect(res.isError).toBe(true);
    expect(readFileSync(join(root, "README.md"), "utf8")).not.toMatch(
      /\{#sec-/,
    );
  });

  it("says so when there is nothing to adopt", async () => {
    const human = await as("human");
    const res = await human("adopt_unaddressed_sections", {
      file: WERTE,
    });
    expect(res.isError).toBe(true);
    expect(res.content[0]?.text).toMatch(/nothing to adopt/);
  });
});
