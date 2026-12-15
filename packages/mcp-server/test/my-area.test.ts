import { describe, it, expect, beforeEach, afterEach, inject } from "vitest";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { resetRuntime, type Person } from "@taflux/knowledge-store";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { buildServer } from "../src/server.js";
import { reviewable } from "../src/operations/find-sections.js";
import { BundleMap, RoleRegistry } from "@taflux/knowledge-store";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";

/**
 * «My area» (ADR 0078), on the demo «Ingenieurbüro»: a bundle read,
 * changed and confirmed only by one person, `person:<id>`, made only when
 * she asks, once. The agent acting for her reads it; nobody else does, not
 * even the admin (who sees that it exists, as with every bundle).
 */

const person = (id: keyof typeof KGI_PEOPLE): Person => ({
  id,
  name: KGI_PEOPLE[id]!.name,
  groups: [...KGI_PEOPLE[id]!.groups],
});
/** geschaeftsleitung. */
const MARTIN = person("martin.graf");
/** sicherheit, projekt-d. */
const THOMAS = person("thomas.wyss");
/** administration: the admin. */
const PETRA = person("petra.schmid");


type Result = {
  isError?: boolean;
  structuredContent?: Record<string, unknown> & {
    error?: { reason?: string; code?: string; params?: Record<string, unknown> };
  };
  content?: { text?: string }[];
};

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "taflux-my-area-"));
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

/** One call, signed in as `who` (undefined: without sign-in). */
async function call(
  who: Person,
  name: string,
  args: Record<string, unknown>,
  actor: "human" | "agent" = "human",
): Promise<Result> {
  const server = buildServer({
    bundleRoot: root,
    author: { name: "t", email: "t@taflux.test" },
    actor,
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

const reason = (r: Result): string | undefined =>
  r.structuredContent?.error?.reason;
const params = (r: Result): Record<string, unknown> | undefined =>
  r.structuredContent?.error?.params;
const file = (f: string) => readFile(join(root, f), "utf8");

const AREA = "bereiche/thomas-wyss";
/** A new note in the own area lands where she aimed it, not in an inbox. */
const NOTE_NAME = `${AREA}/idee.md`;

async function writeNote(
  who: Person,
  actor: "human" | "agent" = "human",
): Promise<Result> {
  return call(who, "create_section", {
    note_title: "Idee",
    file: NOTE_NAME,
    title: "Ein erster Gedanke",
    body: "Nur für mich.",
    type: "guideline",
    classification: "internal",
    target_bundle: AREA,
  }, actor);
}

async function toolsOf(actor: "human" | "agent"): Promise<string[]> {
  const server = buildServer({
    bundleRoot: root,
    author: { name: "t", email: "t@taflux.test" },
    actor,
    currentPerson: () => THOMAS,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(st), c.connect(ct)]);
  try {
    return (await c.listTools()).tools.map((t) => t.name);
  } finally {
    await c.close();
    await server.close();
  }
}

describe("create_my_area", () => {
  it("makes bereiche/<id> for the asker alone, rules local", async () => {
    const r = await call(THOMAS, "create_my_area", {});
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(r.structuredContent).toMatchObject({ path: AREA });
    const manifest = await file(`${AREA}/.taflux.yaml`);
    expect(manifest).toContain("person:thomas.wyss");
    expect(manifest).toContain("scope: local");
    expect(manifest).not.toContain("sicherheit");
  });

  it("a second time is refused", async () => {
    await call(THOMAS, "create_my_area", {});
    const again = await call(THOMAS, "create_my_area", {});
    expect(reason(again)).toBe("area_exists");
    expect(params(again)).toEqual({ path: AREA });
  });

  it("is offered to the person, not to an agent", async () => {
    expect(await toolsOf("human")).toContain("create_my_area");
    expect(await toolsOf("agent")).not.toContain("create_my_area");
  });

  it("create_bundle still refuses a person entry: only the own area has one", async () => {
    const r = await call(PETRA, "create_bundle", {
      path: "bereiche/fremd",
      readers: ["person:thomas.wyss"],
      maintainers: ["person:thomas.wyss"],
    });
    expect(reason(r)).toBe("group_undeclared");
  });
});

describe("who reads the area", () => {
  /** Where the note was written, as create_section says. */
  let NOTE = "";
  beforeEach(async () => {
    const made = await call(THOMAS, "create_my_area", {});
    expect(made.isError, JSON.stringify(made)).toBeFalsy();
    const w = await writeNote(THOMAS);
    expect(w.isError, JSON.stringify(w)).toBeFalsy();
    NOTE = String(w.structuredContent?.file);
    expect(NOTE).toBe(NOTE_NAME);
  });

  it("an agent's new note for her waits in the area's inbox", async () => {
    const w = await call(THOMAS, "create_section", {
      note_title: "Vom Agenten",
      file: `${AREA}/agent.md`,
      title: "Vorschlag",
      body: "Ein Vorschlag des Agenten.",
      type: "guideline",
      classification: "internal",
      target_bundle: AREA,
    }, "agent");
    expect(w.isError, JSON.stringify(w)).toBeFalsy();
    expect(w.structuredContent?.file).toBe(`${AREA}/inbox/agent.md`);
  });

  it("find_sections: @mine is her area, for anyone else nothing; never under review", async () => {
    const files = (r: Result) =>
      ((r.structuredContent?.rows ?? []) as { file: string }[]).map((x) => x.file);
    const mine = await call(THOMAS, "find_sections", {
      view: "all",
      filters: { folder: ["@mine"] },
      fresh: true,
    });
    expect(mine.isError, JSON.stringify(mine)).toBeFalsy();
    expect(files(mine)).toEqual([NOTE]);
    // Martin has no area: the word finds no folder.
    const his = await call(MARTIN, "find_sections", {
      view: "all",
      filters: { folder: ["@mine"] },
      fresh: true,
    });
    expect(his.isError, JSON.stringify(his)).toBeFalsy();
    expect(files(his)).toEqual([]);
    const review = await call(THOMAS, "find_sections", { view: "review", fresh: true, limit: 100 });
    expect(review.isError, JSON.stringify(review)).toBeFalsy();
    expect(files(review).filter((f) => f.startsWith(`${AREA}/`))).toEqual([]);
  });

  it("note_context puts nothing in her area before her for review", async () => {
    const r = await call(THOMAS, "note_context", { file: NOTE });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(r.structuredContent?.review).toEqual([]);
  });

  it("she reads and the agent acting for her reads", async () => {
    const own = await call(THOMAS, "read_note", { file: NOTE });
    expect(own.isError, JSON.stringify(own)).toBeFalsy();
    const agent = await call(THOMAS, "read_note", { file: NOTE }, "agent");
    expect(agent.isError, JSON.stringify(agent)).toBeFalsy();
  });

  it("someone sharing all her groups does not, nor the admin", async () => {
    const twin: Person = { ...THOMAS, id: "thomas.zwilling", name: "Zwilling" };
    for (const who of [twin, MARTIN, PETRA]) {
      // Refused for the reader circle, not because the note is missing.
      expect(reason(await call(who, "read_note", { file: NOTE }))).toBe(
        "bundle_not_readable",
      );
    }
  });

  it("a group named like her entry grants nothing", async () => {
    const forged: Person = { ...MARTIN, groups: ["person:thomas.wyss"] };
    expect(reason(await call(forged, "read_note", { file: NOTE }))).toBe(
      "bundle_not_readable",
    );
  });

  it("list_bundles marks it as hers; others do not see it, the admin does", async () => {
    const of = (r: Result) =>
      (r.structuredContent!.bundles as { path: string }[]).find((b) => b.path === AREA);
    expect(of(await call(THOMAS, "list_bundles", {}))).toMatchObject({
      my_area: true,
      may_change: true,
      may_confirm: true,
    });
    expect(of(await call(MARTIN, "list_bundles", {}))).toBeUndefined();
    expect(of(await call(PETRA, "list_bundles", {}))).toMatchObject({
      my_area: false,
      readable: false,
    });
  });
});

describe("list_unused_areas", () => {
  /** As the admin, with these last sign-ins from the sign-in database. */
  async function listAs(
    who: Person,
    seen?: Record<string, string>,
  ): Promise<Result> {
    const server = buildServer({
      bundleRoot: root,
      author: { name: "t", email: "t@taflux.test" },
      actor: "human",
      currentPerson: () => who,
      ...(seen
        ? {
            signInActivity: {
              lastSignIns: async () =>
                new Map(Object.entries(seen).map(([k, v]) => [k, new Date(v)])),
            },
          }
        : {}),
    });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const c = new Client({ name: "t", version: "0" });
    await Promise.all([server.connect(st), c.connect(ct)]);
    try {
      return (await c.callTool({
        name: "list_unused_areas",
        arguments: {},
      })) as Result;
    } finally {
      await c.close();
      await server.close();
    }
  }

  beforeEach(async () => {
    expect((await call(THOMAS, "create_my_area", {})).isError).toBeFalsy();
    expect((await call(MARTIN, "create_my_area", {})).isError).toBeFalsy();
  });

  it("lists only areas over the threshold, longest unused first", async () => {
    const day = 86_400_000;
    const r = await listAs(PETRA, {
      "thomas.wyss": new Date(Date.now() - 400 * day).toISOString(),
      "martin.graf": new Date(Date.now() - 3 * day).toISOString(),
    });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(r.structuredContent).toMatchObject({
      threshold_days: 365,
      known: true,
      total: 2,
      areas: [{ path: AREA, person_id: "thomas.wyss", days: 400 }],
    });
  });

  it("without sign-ins known, lists every area and claims no use", async () => {
    const r = await listAs(PETRA);
    expect(r.structuredContent).toMatchObject({ known: false, total: 2 });
    const areas = r.structuredContent!.areas as { days: unknown }[];
    expect(areas).toHaveLength(2);
    expect(areas.every((a) => a.days === null)).toBe(true);
  });

  it("is for admins only", async () => {
    expect(reason(await listAs(THOMAS, {}))).toBe("role_missing_admin");
  });
});

describe("the review leaves the areas out", () => {
  it("draws only from readable bundles that are not an area", () => {
    const map = new BundleMap(
      [
        { path: AREA, bundle_id: "bnd_area", readers: ["person:thomas.wyss"] },
        { path: "team", bundle_id: "bnd_team", readers: ["sicherheit"] },
        { path: "pair", bundle_id: "bnd_pair", readers: ["person:thomas.wyss", "sicherheit"] },
      ],
      new RoleRegistry({ sicherheit: ["thomas.wyss"] }),
    );
    expect(reviewable(map, ["bnd_area", "bnd_team", "bnd_pair", ""])).toEqual([
      "bnd_team",
      "bnd_pair",
      "",
    ]);
  });
});
