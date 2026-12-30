import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GROSS_PEOPLE, grossScenario } from "../../src/demo/fixture-gross.js";
import { type DemoResult, generateDemo } from "../../src/demo/generate.js";
import { buildServer } from "../../src/server.js";
import { seenNow } from "../helpers.js";

/**
 * The large demo (docs/graveyard/entwurf/demo-ausbau.md), built through the regular
 * write paths, then its scenarios checked per person.
 *
 * Built with identifiers as an identity provider gives them
 * (docs/graveyard/entwurf/demo-ausbau.md#tfx-ae346ec): each person signs in as
 * `idp-<name>`, as Rauthy would with its own `sub`. That is the case the
 * demo is shown in; without identifiers the demo keeps the names of the
 * list, which the small demo's tests cover.
 */
const IDS = Object.fromEntries(Object.keys(GROSS_PEOPLE).map((p) => [p, `idp-${p.replace(".", "-")}`]));

let dir: string;
let root: string;
let built: DemoResult;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "taflux-gross-"));
  root = join(dir, "repo");
  const t0 = Date.now();
  built = await generateDemo(root, { ...grossScenario(), personIds: IDS });
  // The scenarios below commit through the server, outside the isolated
  // environment of the generator (generate.ts, isolatedGitEnv): after 1644
  // commits git would start `gc --auto` in the background there, and the
  // cleanup in afterAll failed with «ENOTEMPTY» in `.git/objects/info`.
  // Off for this test's copy only.
  execFileSync("git", ["-C", root, "config", "gc.auto", "0"]);
  execFileSync("git", ["-C", root, "config", "maintenance.auto", "false"]);
  console.log(`large demo: ${built.commits} commits in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

const head = (repo: string): string =>
  execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();

type Result = {
  isError?: boolean;
  structuredContent?: Record<string, unknown> & { error?: { reason?: string } };
};

/**
 * Signs in as a person of the demo and calls a tool. `asId` overrides the
 * identifier: the same name and groups, but another identity.
 */
async function callAs(
  person: string,
  name: string,
  args: Record<string, unknown>,
  asId: string = IDS[person]!,
): Promise<Result> {
  const p = GROSS_PEOPLE[person]!;
  const server = buildServer({
    bundleRoot: root,
    author: { name: "t", email: "t@taflux.test" },
    actor: "human",
    currentPerson: () => ({ id: asId, name: p.name, groups: p.groups }),
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "gross-test", version: "0" });
  await Promise.all([server.connect(b), client.connect(a)]);
  try {
    return (await client.callTool({ name, arguments: args })) as unknown as Result;
  } finally {
    await client.close();
    await server.close();
  }
}

const at = (key: string) => {
  const l = built.sections[key];
  if (!l) throw new Error(`no section "${key}" in the demo`);
  return { file: l.file, section_id: l.id };
};
/** The section as `at`, and as it is now, for whoever confirms it. */
const seen = async (key: string) => {
  const l = at(key);
  return { ...l, seen_hash: await seenNow(root, l.file, l.section_id) };
};
const reason = (r: Result) => r.structuredContent?.error?.reason;

async function filesFound(person: string, query: string): Promise<string[]> {
  const r = await callAs(person, "search_knowledge", { query, limit: 50 });
  expect(r.isError, JSON.stringify(r)).toBeFalsy();
  return ((r.structuredContent?.hits ?? []) as { file: string }[]).map((h) => h.file);
}

describe("the large demo", () => {
  it("two builds give the same history, commit for commit", async () => {
    const again = join(dir, "again");
    await generateDemo(again, { ...grossScenario(), personIds: IDS });
    expect(head(again)).toBe(head(root));
    // A second build of the whole demo: several minutes (ADR 0042, Consequences).
  }, 1_200_000);

  it("is written with the identity provider's identifiers, not the names of the list", async () => {
    const text = await readFile(join(root, at("bs.sprinkler").file), "utf8");
    expect(text).toContain("human:idp-thomas-wyss");
    expect(text).not.toContain("human:thomas.wyss");
  });

  it("carries the validity of each bundle in its manifest (ADR 0036)", async () => {
    const text = (p: string) => readFile(join(root, p, ".taflux.yaml"), "utf8");
    expect(await text("brandschutz")).toMatch(/^scope: shared$/m);
    expect(await text("geschaeftsleitung")).toMatch(/^scope: shared$/m);
    expect(await text("personal")).toMatch(/^scope: local$/m);
    // Became local on 2025-06-02 by a commit of its own (scenario 12).
    expect(await text("projekte/sonnenhalde")).toMatch(/^scope: local$/m);
  });
});

describe("scenarios 1–3 and 7: who finds what", () => {
  it("1 – Reto Brunner finds Brandschutz and his three projects, not Sonnenhalde or Rietli", async () => {
    const files = await filesFound("reto.brunner", "Entrauchung Tiefgarage");
    expect(files.some((f) => f.startsWith("brandschutz/"))).toBe(true);
    expect(files.some((f) => f.startsWith("projekte/bahnhofplatz-ost/"))).toBe(true);
    expect(files.some((f) => f.startsWith("projekte/sonnenhalde/"))).toBe(false);
    expect(files.some((f) => f.startsWith("projekte/rietli/"))).toBe(false);
  });

  it("2 – Martin Graf (management, no project) finds Brandschutz, no project", async () => {
    const files = await filesFound("martin.graf", "Entrauchung Tiefgarage");
    expect(files.some((f) => f.startsWith("brandschutz/"))).toBe(true);
    expect(files.filter((f) => f.startsWith("projekte/") && !f.startsWith("projekte/holzbau-brandschutz/"))).toEqual(
      [],
    );
  });

  it("3 – Claudia Baumann (West) reads the shared garage in Ost", async () => {
    const files = await filesFound("claudia.baumann", "Entrauchung gemeinsame Tiefgarage");
    expect(files.some((f) => f.startsWith("projekte/bahnhofplatz-ost/"))).toBe(true);
  });

  it("7 – Petra Schmid finds offers in Akquise, nothing from Personal", async () => {
    const files = await filesFound("petra.schmid", "Offerte Angebot Honorar");
    expect(files.some((f) => f.startsWith("akquise/"))).toBe(true);
    expect(files.some((f) => f.startsWith("personal/"))).toBe(false);
  });
});

describe("scenarios 10–15: rules that block, and what resolves them", () => {
  it("10 – the new rule of the special project contradicts Brandschutz: confirming it is refused", async () => {
    const r = await callAs("thomas.wyss", "confirm_section", await seen("hb.brandabschnitt"));
    expect(reason(r)).toBe("contradiction_open");
  });

  // Both halves: whoever may not read the management's bundle learns
  // nothing about it; the management, which reads both, is told plainly.
  it("11 – the decision of the management blocks the rule of Arbeitssicherheit, hidden from Thomas Wyss", async () => {
    const hidden = await callAs("thomas.wyss", "confirm_section", await seen("as.allein"));
    expect(reason(hidden)).toBe("contradiction_open_hidden");
    expect(JSON.stringify(hidden)).not.toContain("geschaeftsleitung");
    const plain = await callAs("andrea.keller", "confirm_section", await seen("as.allein"));
    expect(reason(plain)).toBe("contradiction_open");
  });

  // ADR 0049: the contradiction blocks only Rietli, whose rule
  // holds only in the project; the rule of Brandschutz holds in every other
  // project and can be confirmed. Both sides in one test
  // (docs/arbeitsweise.md#tfx-277dd97).
  it("11 – Rietli (local) against Brandschutz (shared) blocks only Rietli", async () => {
    const project = await callAs("lukas.meier", "confirm_section", await seen("ri.fluchtweg-laenge"));
    expect(reason(project)).toBe("contradiction_open");
    const rule = await callAs("andrea.keller", "confirm_section", await seen("bs.fluchtwege"));
    expect(rule.isError, JSON.stringify(rule)).toBeFalsy();
  });

  it("12 – a new contradiction between two local projects is refused", async () => {
    const r = await callAs("sandra.huber", "set_relation", {
      ...at("so.plaene"),
      rel: "widerspricht",
      target: `${at("ri.planstandard").file}#${at("ri.planstandard").section_id}`,
    });
    expect(reason(r)).toBe("contradiction_between_local");
  });

  it("12 – the older contradiction of the plan standards is resolved as «both hold»", async () => {
    const text = await readFile(join(root, at("so.planstandard").file), "utf8");
    expect(text).toMatch(/anders_geregelt_in, to: taflux:\/\/bnd_1c00b1\//);
  });

  it("13 – the 2015 summary is replaced by the 2024 one", async () => {
    const text = await readFile(join(root, at("no.brand-2015").file), "utf8");
    expect(text).toMatch(/validity: superseded/);
  });

  // Both halves: the author's own identity is refused, another person's is
  // not — and the author under another identity (as with Rauthy before the
  // identifiers, demo-ausbau.md#tfx-ae346ec) would not be refused either.
  it("15 – Thomas Wyss cannot confirm his own text in Brandschutz; Andrea Keller can", async () => {
    const own = await callAs("thomas.wyss", "confirm_section", await seen("bs.sprinkler.3"));
    expect(reason(own)).toBe("four_eyes_self");
    const other = await callAs("andrea.keller", "confirm_section", await seen("bs.sprinkler.3"));
    expect(other.isError, JSON.stringify(other)).toBeFalsy();
  });
});

describe("scenarios 5, 14 and 16: agent, review, inbox", () => {
  it("5 – an agent's note is marked as such and written in the name of its person", () => {
    const log = execFileSync("git", ["-C", root, "log", "--format=%an|%B", "--", at("sh.fluchtwege").file], {
      encoding: "utf8",
    });
    expect(log).toContain("Nina Frei|");
    expect(log).toContain("Taflux-Actor: agent");
  });

  it("14 – the review cycle opened overdue sections", () => {
    const log = execFileSync("git", ["-C", root, "log", "--format=%s"], {
      encoding: "utf8",
    });
    expect(log).toMatch(/review/i);
  });

  it("16 – one note waits in the inbox of Administration, one in the general inbox", async () => {
    const inAdmin = await readdir(join(root, "administration", "inbox"));
    expect(inAdmin.filter((f) => f.endsWith(".md"))).toHaveLength(1);
    const general = await readdir(join(root, "inbox"));
    expect(general.some((f) => f.endsWith(".md") && f !== "index.md")).toBe(true);
  });
});

// Who may resolve the open contradictions, and that confirming works after
// (docs/graveyard/entwurf/demo-ausbau.md#tfx-b86f4b1). Resolving needs maintainer and
// confirmer in BOTH bundles (roles.ts). Runs after the scenarios above,
// which need the contradictions still open. Each case both halves: whoever
// may not is refused and nothing changes; whoever may resolves, and the
// blocked section can then be confirmed.
describe("resolving: who may, and confirming afterwards", () => {
  const ref = (key: string): string => {
    const a = at(key);
    return `${a.file}#${a.section_id}`;
  };

  it("10 – Nina Frei may not (no role in Brandschutz); Thomas Wyss supersedes the old rule; the new one can be confirmed", async () => {
    const args = {
      ...at("hb.brandabschnitt"),
      other: ref("bs.brandabschnitt-groesse"),
      outcome: "supersede",
      winner: "this",
    };
    const nina = await callAs("nina.frei", "resolve_contradiction", args);
    expect(reason(nina)).toBe("role_missing_maintainer");
    const thomas = await callAs("thomas.wyss", "resolve_contradiction", args);
    expect(thomas.isError, JSON.stringify(thomas)).toBeFalsy();
    const confirm = await callAs("thomas.wyss", "confirm_section", await seen("hb.brandabschnitt"));
    expect(confirm.isError, JSON.stringify(confirm)).toBeFalsy();
  });

  it("11 – Thomas Wyss may not (cannot read the management); Andrea Keller resolves as an exception; the rule can be confirmed", async () => {
    // From «Nie allein auf eine Baustelle», where the editor shows the hint;
    // the edge itself is stored at the management's decision.
    const args = {
      ...at("as.allein"),
      other: ref("ge.kontrollen"),
      outcome: "exception",
      winner: "other",
      note: "Kontrollgänge der Bauleitung allein, mit Telefonmeldung.",
    };
    const thomas = await callAs("thomas.wyss", "resolve_contradiction", args);
    expect(reason(thomas)).toBe("bundle_not_readable");
    const andrea = await callAs("andrea.keller", "resolve_contradiction", args);
    expect(andrea.isError, JSON.stringify(andrea)).toBeFalsy();
    const confirm = await callAs("andrea.keller", "confirm_section", await seen("as.allein"));
    expect(confirm.isError, JSON.stringify(confirm)).toBeFalsy();
  });

  it("11 – Lukas Meier may not (no role in Brandschutz); Thomas Wyss resolves Rietli as an exception; Lukas Meier can confirm", async () => {
    const args = {
      ...at("ri.fluchtweg-laenge"),
      other: ref("bs.fluchtwege"),
      outcome: "exception",
      winner: "this",
      note: "Sprinkler im 2. UG; gilt nur dort.",
    };
    const lukas = await callAs("lukas.meier", "resolve_contradiction", args);
    expect(reason(lukas)).toBe("role_missing_maintainer");
    const thomas = await callAs("thomas.wyss", "resolve_contradiction", args);
    expect(thomas.isError, JSON.stringify(thomas)).toBeFalsy();
    const confirm = await callAs("lukas.meier", "confirm_section", await seen("ri.fluchtweg-laenge"));
    expect(confirm.isError, JSON.stringify(confirm)).toBeFalsy();
  });

  it("afterwards no contradiction is open, and the admin's list is empty", async () => {
    const r = await callAs("petra.schmid", "list_open_contradictions", {});
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(r.structuredContent?.total).toBe(0);
  });
});
