import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { generateDemo } from "../src/demo/generate.js";
import {
  KGI_SCENARIO,
  KGI_PEOPLE,
} from "../src/demo/fixture-ingenieurbuero.js";
import { GROSS_PEOPLE } from "../src/demo/fixture-gross.js";
import { buildServer } from "../src/server.js";
import { loadPeople } from "../src/auth/dev-login.js";

/**
 * The demo «Ingenieurbüro» (docs/entwurf/demo-ingenieurbuero.md#tfx-0c5b3d8): the
 * scenarios as tests, each person signed in with her groups. Built once,
 * through the regular write paths, then searched per person.
 */
const run = promisify(execFile);
let root: string;
let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "taflux-kgi-"));
  root = join(dir, "repo");
  await generateDemo(root, KGI_SCENARIO);
}, 180_000);
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

interface Found {
  files: string[];
  /** Until 2026-11-18 the search named unreadable inclusions here. */
  unreadable: unknown;
  hits: {
    file: string;
    section_id: string;
    precedence?: { kind: string; other: string; wins: string }[];
    precedence_hidden?: { kind: string; count: number }[];
  }[];
}

/** Signs in as `id` (groups from the scenario) and calls a tool. */
async function callAs(
  id: string,
  name: string,
  args: Record<string, unknown>,
): Promise<{ structuredContent: Record<string, unknown> }> {
  const p = KGI_PEOPLE![id]!;
  const server = buildServer({
    bundleRoot: root,
    author: { name: "t", email: "t@taflux.test" },
    actor: "human",
    currentPerson: () => ({ id, name: p.name, groups: p.groups }),
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "kgi-test", version: "0" });
  await Promise.all([server.connect(b), client.connect(a)]);
  try {
    return (await client.callTool({
      name,
      arguments: args,
    })) as unknown as { structuredContent: Record<string, unknown> };
  } finally {
    await client.close();
    await server.close();
  }
}

/** Signs in as `id` and searches. */
async function searchAs(id: string, query: string): Promise<Found> {
  const res = await callAs(id, "search_knowledge", { query, limit: 50 });
  const hits = res.structuredContent["hits"] as Found["hits"];
  return {
    files: hits.map((h) => h.file),
    unreadable: res.structuredContent["unreadable_includes"],
    hits,
  };
}

const inBundle = (files: string[], bundle: string): boolean =>
  files.some((f) => f.startsWith(`${bundle}/`));

describe("the demo «Ingenieurbüro»", () => {
  // The list carries the groups of both sizes, the small demo's first
  // (docs/entwurf/demo-ausbau.md#tfx-b9aaa0d, point 2).
  it("has the persons and groups of the Dev-Login list (docker/dev/personen.yaml)", async () => {
    const list = await loadPeople(
      fileURLToPath(
        new URL("../../../docker/dev/personen.yaml", import.meta.url),
      ),
    );
    expect(list.map((p) => [p.id, p.name, [...p.groups]])).toEqual(
      Object.entries(KGI_PEOPLE!).map(([id, p]) => [
        id,
        p.name,
        [
          ...p.groups,
          ...GROSS_PEOPLE[id]!.groups.filter((g) => !p.groups.includes(g)),
        ],
      ]),
    );
    expect(Object.keys(GROSS_PEOPLE)).toEqual(Object.keys(KGI_PEOPLE!));
  });

  it("1 – Reto Brunner finds «Entrauchung Tiefgarage» in Brandschutz and C, D, E, never in A or B", async () => {
    const { files } = await searchAs("reto.brunner", "Entrauchung Tiefgarage");
    for (const b of [
      "brandschutz",
      "projekte/projekt-c",
      "projekte/projekt-d",
      "projekte/projekt-e",
    ]) {
      expect(inBundle(files, b), b).toBe(true);
    }
    expect(inBundle(files, "projekte/projekt-a")).toBe(false);
    expect(inBundle(files, "projekte/projekt-b")).toBe(false);
    // The useful half of the check above: A and B do say it.
    const andrea = await searchAs("andrea.keller", "Entrauchung Tiefgarage");
    expect(inBundle(andrea.files, "projekte/projekt-a")).toBe(true);
  });

  it("2 – Martin Graf (management, no project) finds Brandschutz but no project", async () => {
    const { files } = await searchAs("martin.graf", "Entrauchung Tiefgarage");
    expect(inBundle(files, "brandschutz")).toBe(true);
    expect(files.filter((f) => f.startsWith("projekte/"))).toEqual([]);
  });

  // Until 2026-11-18: «C includes it and `projekt-c` reads it». Inclusions
  // are retired (ADR 0017); reading is all that counts, and always was.
  it("3 – Claudia Baumann (B, C) finds Projekt D: `projekt-c` reads it", async () => {
    const { files, unreadable } = await searchAs(
      "claudia.baumann",
      "Entrauchung gemeinsame Tiefgarage",
    );
    expect(inBundle(files, "projekte/projekt-d")).toBe(true);
    expect(unreadable).toBeUndefined();
  });

  it("7 – Petra Schmid finds offers in Akquise, nothing in Personal (which says «Offerte» too)", async () => {
    const { files } = await searchAs("petra.schmid", "Offerte");
    expect(inBundle(files, "akquise")).toBe(true);
    expect(inBundle(files, "personal")).toBe(false);
    const martin = await searchAs("martin.graf", "Offerte Weiterbildung");
    expect(inBundle(martin.files, "personal")).toBe(true);
  });

  it("5 – the agent's note for Nina Frei: Nina is the author, marked agent, not confirmed", async () => {
    const { stdout } = await run("git", [
      "-C",
      root,
      "log",
      // Written into the inbox first, then filed: follow the move.
      "--follow",
      "--format=%an|%(trailers:only,unfold)",
      "--",
      "projekte/projekt-e/fluchtwege.md",
    ]);
    expect(stdout).toContain(
      "Nina Frei|Taflux-Actor: agent\nTaflux-Client: Claude Desktop",
    );
    const text = await readFile(
      join(root, "projekte/projekt-e/fluchtwege.md"),
      "utf8",
    );
    expect(text).not.toMatch(/verified:/);
  });

  it("confirmations name the person who confirmed", async () => {
    const text = await readFile(
      join(root, "brandschutz/entrauchung.md"),
      "utf8",
    );
    expect(text).toMatch(/verified:.*by: human:thomas\.wyss/s);
  });

  it("8 – precedence: D's exception was resolved from a contradiction; E's roof rule refines, both hold", async () => {
    const reto = await searchAs("reto.brunner", "Entrauchung Tiefgarage Zuluft Abluft");
    const rule = reto.hits.find((h) => h.file === "brandschutz/entrauchung.md");
    expect(rule?.precedence).toEqual([
      expect.objectContaining({ kind: "has_exception", wins: "other" }),
    ]);
    const nina = await searchAs("nina.frei", "Absturzsicherung Seitenschutz");
    const fall = nina.hits.find((h) => h.file === "arbeitssicherheit/absturz.md");
    expect(fall?.precedence).toEqual([
      expect.objectContaining({
        kind: "refined_by",
        other: expect.stringContaining("projekte/projekt-e/dach.md#"),
        wins: "both",
      }),
    ]);
    // Martin Graf reads no project: he learns there is a more precise rule,
    // not where or what.
    const martin = await searchAs("martin.graf", "Absturzsicherung Seitenschutz");
    const forMartin = martin.hits.find(
      (h) => h.file === "arbeitssicherheit/absturz.md",
    );
    expect(forMartin?.precedence).toBeUndefined();
    expect(forMartin?.precedence_hidden).toEqual([
      { kind: "refined_by", count: 1 },
    ]);
    expect(JSON.stringify(martin)).not.toContain("projekt-e");
  });

  // Last: it changes the repository.
  // Until 2026-11-18 C included D, and after narrowing D the search named
  // the gap (`unreadable_includes`). Inclusions are retired (ADR 0017): the
  // gap shows at the edge from C's «Lüftung» to D's «Entrauchung», counted
  // by type for whoever may not read D.
  it("4 – narrowing Projekt D's readers: Claudia sees the edge counted, not named; Reto sees it", async () => {
    const manifest = join(root, "projekte/projekt-d/.taflux.yaml");
    const before = await readFile(manifest, "utf8");
    const after = before.replace("  - projekt-c\n", "");
    expect(after).not.toBe(before);
    await writeFile(manifest, after);
    await run("git", [
      "-C",
      root,
      // The repository of the demo has no identity of its own; the Docker
      // build has no global one (failed there on 2026-11-20).
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@taflux.test",
      "commit",
      "-qam",
      "narrow D",
    ]);

    const claudia = await searchAs(
      "claudia.baumann",
      "Entrauchung gemeinsame Tiefgarage",
    );
    expect(inBundle(claudia.files, "projekte/projekt-d")).toBe(false);
    expect(claudia.unreadable).toBeUndefined();
    const lueftung = { file: "projekte/projekt-c/lueftung.md", section_id: "sec-6c0354" };
    const forClaudia = await callAs("claudia.baumann", "list_relations", lueftung);
    expect(forClaudia.structuredContent["not_readable"]).toEqual([
      { rel: "gilt_nur_mit", count: 1 },
    ]);
    expect(JSON.stringify(forClaudia)).not.toContain("projekt-d/entrauchung");

    const reto = await searchAs(
      "reto.brunner",
      "Entrauchung gemeinsame Tiefgarage",
    );
    expect(inBundle(reto.files, "projekte/projekt-d")).toBe(true);
    const forReto = await callAs("reto.brunner", "list_relations", lueftung);
    expect(forReto.structuredContent["not_readable"]).toBeUndefined();
    expect(JSON.stringify(forReto)).toContain("projekte/projekt-d/entrauchung.md");
  });
});
