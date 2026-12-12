import { describe, it, expect, beforeEach, afterEach, inject } from "vitest";
import { cp, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { resetRuntime } from "@taflux/knowledge-store";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { buildServer } from "../src/server.js";
import { STALENESS_DIR, stalenessSettled } from "../src/staleness-log.js";
import { KGI_ALL } from "./helpers.js";

/**
 * The staleness search after a new section (ADR 0079): a person does not
 * wait for it — it runs after the answer and its proposal lands in
 * `.taflux/staleness/`; an agent waits and gets it in the answer, as
 * before. On the demo «Ingenieurbüro», with the text of «Länge der
 * Fluchtwege» (brandschutz, sec-99d274) written again.
 */

const NEAR =
  "Fluchtwege sind höchstens 35 m lang (BS-1). In Tiefgaragen messen wir " +
  "ab dem entferntesten Parkfeld.";
const ORIGINAL = "sec-99d274";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "taflux-staleness-"));
  await cp(inject("kgiTree"), root, { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["add", "-A"], { cwd: root });
  execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init"],
    { cwd: root },
  );
});
afterEach(async () => {
  resetRuntime();
  await rm(root, { recursive: true, force: true });
});

type Result = { isError?: boolean; structuredContent?: Record<string, unknown> };

async function create(
  actor: "human" | "agent",
  file: string,
  body: string,
  target = "brandschutz",
): Promise<Result> {
  const server = buildServer({
    bundleRoot: root,
    author: { name: "t", email: "t@t" },
    actor,
    currentPerson: () => KGI_ALL,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(st), c.connect(ct)]);
  try {
    return (await c.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file,
        title: "Länge der Fluchtwege",
        body,
        type: "guideline",
        classification: "internal",
        target_bundle: target,
      },
    })) as Result;
  } finally {
    await c.close();
    await server.close();
  }
}

async function call(name: string, args: Record<string, unknown>): Promise<Result> {
  const server = buildServer({
    bundleRoot: root,
    author: { name: "t", email: "t@t" },
    actor: "human",
    currentPerson: () => KGI_ALL,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(st), c.connect(ct)]);
  try {
    return (await c.callTool({ name, arguments: args })) as Result;
  } finally {
    await c.close();
    await server.close();
  }
}

async function logged(): Promise<Record<string, unknown>[]> {
  const dir = join(root, STALENESS_DIR);
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const lines: Record<string, unknown>[] = [];
  for (const n of names) {
    for (const l of (await readFile(join(dir, n), "utf8")).split("\n")) {
      if (l.trim()) lines.push(JSON.parse(l) as Record<string, unknown>);
    }
  }
  return lines;
}

describe("a person does not wait for the staleness search", () => {
  it("the answer carries no proposal; afterwards it stands in the log", async () => {
    const r = await create("human", "brandschutz/kopie.md", NEAR);
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(r.structuredContent?.["staleness_proposal"]).toBeUndefined();
    await stalenessSettled();
    const lines = await logged();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      candidate_section_id: ORIGINAL,
      by: KGI_ALL.id,
    });
    // Where the note landed (the bundle's inbox), not the name asked for.
    expect(String(lines[0]!["similar_to"])).toMatch(/^brandschutz\/inbox\/kopie\.md#sec-/);
  });

});

describe("an agent waits for it, as before", () => {
  it("gets the proposal in the answer and writes no log", async () => {
    const r = await create("agent", "brandschutz/kopie.md", NEAR);
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(r.structuredContent?.["staleness_proposal"]).toMatchObject({
      candidate_section_id: ORIGINAL,
    });
    await stalenessSettled();
    expect(await logged()).toEqual([]);
  });
});

describe("in the own area only the area's own sections are proposed", () => {
  it("a draft near a team rule proposes nothing; one near another draft proposes that one", async () => {
    const made = await call("create_my_area", {});
    expect(made.isError, JSON.stringify(made)).toBeFalsy();
    const area = String(made.structuredContent?.["path"]);

    // Word for word the team rule sec-99d274, but in the own area: «superseded
    // by» a draft nobody else reads would point into nothing for the team.
    const first = await create("human", `${area}/entwurf.md`, NEAR, area);
    expect(first.isError, JSON.stringify(first)).toBeFalsy();
    await stalenessSettled();
    expect(await logged()).toEqual([]);

    // The same text again in the area: the first draft is the candidate.
    const second = await create("human", `${area}/entwurf-2.md`, NEAR, area);
    expect(second.isError, JSON.stringify(second)).toBeFalsy();
    await stalenessSettled();
    const lines = await logged();
    expect(lines).toHaveLength(1);
    expect(String(lines[0]!["similar_to"])).toMatch(new RegExp(`^${area}/entwurf-2\\.md#`));
    expect(lines[0]!["candidate_section_id"]).not.toBe(ORIGINAL);
  });
});
