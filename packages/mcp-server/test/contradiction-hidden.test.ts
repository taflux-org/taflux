import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Person } from "@taflux/knowledge-store";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";
import { connectAs, copyKgiRepo, seenNow } from "./helpers.js";

/**
 * A contradiction whose other end lies in a bundle the asker may not read
 * (ADR 0036). In the demo, «Länge der Fluchtwege»
 * (brandschutz, everyone reads it) is contradicted by «Fluchtweglänge im
 * 2. UG» in Projekt B, which only the group projekt-b reads; the edge is
 * stored in Projekt B's note.
 *
 * Thomas Wyss (sicherheit, projekt-d) must not be refused with
 * `contradiction_open` and the other section's title, file and id: that
 * would name a section of a bundle he may not read, and send him to
 * resolve something he cannot see.
 *
 * Both halves for him in one test: the confirmation is still refused
 * (confirming would vouch for a text another one contradicts), the file
 * and the history are unchanged, **and** nothing of Projekt B's section
 * is in the answer. Someone who reads both and may confirm here is told
 * as before. The demo has no such person: Sandra Huber reads both but may
 * not confirm in brandschutz (refused first with role_missing_confirmer),
 * so the test names one, in sicherheit and projekt-b.
 */
const FILE = "brandschutz/fluchtwege.md";
const SECTION = "sec-99d2";
const SECRETS = ["Fluchtweglänge", "projekte/projekt-b", "sec-18d2", "Sprinkler im 2. UG"];

const personOf = (id: keyof typeof KGI_PEOPLE): Person => ({
  id,
  name: KGI_PEOPLE[id]!.name,
  groups: [...KGI_PEOPLE[id]!.groups],
});

let dir: string;
let root: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "taflux-contra-hidden-"));
  root = join(dir, "repo");
  await copyKgiRepo(root);
}, 120_000);

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

type Result = {
  isError?: boolean;
  content?: unknown;
  structuredContent?: { error?: { reason?: string; params?: Record<string, unknown> } };
};

async function as(person: Person, name: string, args: Record<string, unknown>): Promise<Result> {
  const c = await connectAs(root, "human", { person });
  try {
    return (await c.client.callTool({ name, arguments: args })) as Result;
  } finally {
    await c.close();
  }
}

const head = (): string => execFileSync("git", ["-C", root, "rev-parse", "HEAD"]).toString().trim();

describe("a contradiction from a bundle the asker may not read", () => {
  it("still refuses the confirmation, and names nothing of the other bundle", async () => {
    const thomas = personOf("thomas.wyss");
    const before = await readFile(join(root, FILE), "utf8");
    const commit = head();
    for (const [tool, args] of [
      [
        "confirm_section",
        {
          file: FILE,
          section_id: SECTION,
          seen_hash: await seenNow(root, FILE, SECTION),
          seen_classification: "internal",
        },
      ],
      // «Save + Mark reviewed», the same rule (write-section.ts).
      ["write_section", { file: FILE, section_id: SECTION, body: "Fluchtwege höchstens 35 m.", confirm: true }],
    ] as const) {
      const r = await as(thomas, tool, args);
      expect(r.isError, tool).toBe(true);
      expect(r.structuredContent?.error?.reason, tool).toBe("contradiction_open_hidden");
      expect(r.structuredContent?.error?.params ?? {}, tool).toEqual({});
      const said = JSON.stringify(r);
      for (const s of SECRETS) expect(said, `${tool}: ${s}`).not.toContain(s);
    }
    expect(await readFile(join(root, FILE), "utf8")).toBe(before);
    expect(head()).toBe(commit);
  });

  it("names the contradiction, as before, to someone who reads both and may confirm here", async () => {
    const both: Person = { id: "test.sicherheit-b", name: "Test Sicherheit B", groups: ["sicherheit", "projekt-b"] };
    const r = await as(both, "confirm_section", {
      file: FILE,
      section_id: SECTION,
      seen_hash: await seenNow(root, FILE, SECTION),
      seen_classification: "internal",
    });
    expect(r.isError).toBe(true);
    expect(r.structuredContent?.error?.reason).toBe("contradiction_open");
    expect(r.structuredContent?.error?.params?.other).toBe("Fluchtweglänge im 2. UG");
  });
});
