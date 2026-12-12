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
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";
import type { Person } from "@taflux/knowledge-store";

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

async function call(
  name: string,
  args: Record<string, unknown>,
  who: Person = KGI_ALL,
): Promise<Result> {
  const server = buildServer({
    bundleRoot: root,
    author: { name: "t", email: "t@t" },
    actor: "human",
    currentPerson: () => who,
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

    // Two drafts with a text found nowhere else: the second proposes the
    // first. (Compared by its own id: among the top hits of a text the
    // demo also holds, the first draft need not be.)
    const UNIQUE =
      "Das Velo steht im Keller neben dem Kinderwagen; den Schlüssel hat " +
      "der Hauswart Brunold, dienstags ab sieben.";
    const b = await create("human", `${area}/velo.md`, UNIQUE, area);
    expect(b.isError, JSON.stringify(b)).toBeFalsy();
    const bId = String(b.structuredContent?.["section_id"]);
    await stalenessSettled();
    const c = await create("human", `${area}/velo-2.md`, UNIQUE, area);
    expect(c.isError, JSON.stringify(c)).toBeFalsy();
    await stalenessSettled();
    const lines = (await logged()).filter((l) =>
      String(l["similar_to"]).startsWith(`${area}/velo-2.md#`),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]!["candidate_section_id"]).toBe(bId);
    // Never a section outside the area, whatever was proposed before.
    for (const l of await logged()) {
      expect(l["candidate_section_id"]).not.toBe(ORIGINAL);
    }
  });
});

const person = (id: keyof typeof KGI_PEOPLE): Person => ({
  id,
  name: KGI_PEOPLE[id]!.name,
  groups: [...KGI_PEOPLE[id]!.groups],
});
/** sicherheit: confirms in brandschutz. */
const THOMAS = person("thomas.wyss");
/** projekt-b, projekt-c: reads brandschutz, confirms nothing there. */
const LUKAS = person("lukas.meier");

describe("the list «maybe outdated» (ADR 0080)", () => {
  const items = (r: Result) =>
    (r.structuredContent?.["items"] ?? []) as {
      new: { file: string; section_id: string };
      older: { section_id: string };
      mine: boolean;
      may_decide: boolean;
    }[];

  beforeEach(async () => {
    const r = await create("human", "brandschutz/kopie.md", NEAR);
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    await stalenessSettled();
  });

  it("shows it to whoever created it and to whoever may confirm the older section", async () => {
    const own = await call("list_staleness_proposals", {});
    expect(own.isError, JSON.stringify(own)).toBeFalsy();
    expect(own.structuredContent).toMatchObject({ days: 30, rel: "ersetzt" });
    expect(items(own)).toHaveLength(1);
    expect(items(own)[0]).toMatchObject({ older: { section_id: ORIGINAL }, mine: true });
    expect(items(own)[0]!.new.file).toBe("brandschutz/inbox/kopie.md");

    const decider = await call("list_staleness_proposals", {}, THOMAS);
    expect(items(decider)).toHaveLength(1);
    expect(items(decider)[0]).toMatchObject({ mine: false, may_decide: true });
  });

  it("not to someone who only reads both", async () => {
    const r = await call("list_staleness_proposals", {}, LUKAS);
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(items(r)).toEqual([]);
    const settle = await call(
      "settle_staleness_proposal",
      { section_id: "sec-000000", candidate_section_id: ORIGINAL, outcome: "dismissed" },
      LUKAS,
    );
    expect(settle.structuredContent?.["error"]).toMatchObject({ reason: "staleness_not_open" });
  });

  it("a decision takes it off the list for everyone", async () => {
    const before = items(await call("list_staleness_proposals", {}, THOMAS));
    const settle = await call(
      "settle_staleness_proposal",
      {
        section_id: before[0]!.new.section_id,
        candidate_section_id: ORIGINAL,
        outcome: "dismissed",
      },
      THOMAS,
    );
    expect(settle.isError, JSON.stringify(settle)).toBeFalsy();
    expect(items(await call("list_staleness_proposals", {}, THOMAS))).toEqual([]);
    expect(items(await call("list_staleness_proposals", {}))).toEqual([]);
  });

  it("the period is an admin's setting in schema/repo.md", async () => {
    const refused = await call("set_staleness_list_days", { days: 10 }, THOMAS);
    expect(refused.structuredContent?.["error"]).toMatchObject({ reason: "role_missing_admin" });
    const set = await call("set_staleness_list_days", { days: 10 });
    expect(set.isError, JSON.stringify(set)).toBeFalsy();
    expect(await readFile(join(root, "schema/repo.md"), "utf8")).toContain(
      "staleness_list_days: 10",
    );
    const list = await call("list_staleness_proposals", {});
    expect(list.structuredContent?.["days"]).toBe(10);
  });
});
