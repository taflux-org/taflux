import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Person } from "@taflux/knowledge-store";

import { connectAs, copyKgiRepo, KGI_ALL } from "./helpers.js";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";

/**
 * Who confirms an edge (docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-cb5d03b,
 * Teil C, decided 2026-11-26): a person who reads both ends and may confirm
 * where the edge is stored.
 *
 * Until then an edge became «confirmed» as soon as both of its sections
 * were, by whoever confirmed the second one. Confirming a rule in
 * `brandschutz` wrote into Projekt B's files, which the person could not
 * read, and read the state of sections there.
 *
 * Set up per test, in the demo «Ingenieurbüro»:
 *  - T, a rule in `brandschutz` (everyone reads it; sicherheit confirms);
 *  - S and S2, two sections in Projekt B (only projekt-b reads it);
 *  - an agent's proposal S → T (stored in Projekt B) and T → S2 (stored in
 *    brandschutz); S and S2 are confirmed.
 *
 * Thomas Wyss (sicherheit, projekt-d) may confirm T but reads neither S nor
 * S2. «Both» (sicherheit and projekt-b) reads all three and may confirm in
 * both bundles.
 */

const personOf = (id: keyof typeof KGI_PEOPLE): Person => ({
  id,
  name: KGI_PEOPLE[id]!.name,
  groups: [...KGI_PEOPLE[id]!.groups],
});
const thomas = personOf("thomas.wyss");
const sandra = personOf("sandra.huber");
const martin = personOf("martin.graf");
const both: Person = {
  id: "test.sicherheit-b",
  name: "Test Sicherheit B",
  groups: ["sicherheit", "projekt-b"],
};

const BRANDSCHUTZ = "bnd_1c0004";
const PROJEKT_B = "bnd_1c00b1";

type Result = {
  isError?: boolean;
  structuredContent?: Record<string, unknown> & {
    error?: { reason?: string; params?: Record<string, unknown> };
  };
};

let dir: string;
let root: string;
let T = { file: "", id: "" };
let S = { file: "", id: "" };
let S2 = { file: "", id: "" };

async function call(
  actor: "human" | "agent",
  person: Person,
  name: string,
  args: Record<string, unknown>,
): Promise<Result> {
  const c = await connectAs(root, actor, { person });
  try {
    return (await c.client.callTool({ name, arguments: args })) as Result;
  } finally {
    await c.close();
  }
}

async function note(bundle: string, name: string, title: string): Promise<{ file: string; id: string }> {
  const made = await call("human", KGI_ALL, "create_section", {
    file: `${name}.md`,
    target_bundle: bundle,
    note_title: title,
    title,
    body: `${title}: Text für den Test.`,
    type: "guideline",
    classification: "internal",
  });
  expect(made.isError, JSON.stringify(made.structuredContent)).toBeFalsy();
  const filed = await call("human", KGI_ALL, "file_note", {
    from: made.structuredContent!["file"],
    to: bundle,
  });
  expect(filed.isError, JSON.stringify(filed.structuredContent)).toBeFalsy();
  return { file: filed.structuredContent!["to"] as string, id: made.structuredContent!["section_id"] as string };
}

async function confirm(person: Person, x: { file: string; id: string }): Promise<Result> {
  return call("human", person, "confirm_section", {
    file: x.file,
    section_id: x.id,
    seen_classification: "internal",
  });
}

/** The stored state of the edge in `file` pointing at `to`. */
async function edgeState(file: string, to: string): Promise<string | undefined> {
  const text = await readFile(join(root, file), "utf8");
  return new RegExp(`to: ${to}, state: (\\w+)`).exec(text)?.[1];
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "taflux-edge-confirm-"));
  root = join(dir, "repo");
  await copyKgiRepo(root);
  T = await note("brandschutz", "regel-t", "Regel T");
  S = await note("projekte/projekt-b", "abschnitt-s", "Abschnitt S");
  S2 = await note("projekte/projekt-b", "abschnitt-s2", "Abschnitt S2");
  const p1 = await call("agent", sandra, "set_relation", {
    file: S.file,
    section_id: S.id,
    rel: "betrifft",
    target: `${BRANDSCHUTZ}:${T.id}`,
  });
  expect(p1.isError, JSON.stringify(p1.structuredContent)).toBeFalsy();
  const p2 = await call("agent", both, "set_relation", {
    file: T.file,
    section_id: T.id,
    rel: "betrifft",
    target: `${PROJEKT_B}:${S2.id}`,
  });
  expect(p2.isError, JSON.stringify(p2.structuredContent)).toBeFalsy();
  expect(await edgeState(S.file, `${BRANDSCHUTZ}:${T.id}`)).toBe("proposed");
  expect(await edgeState(T.file, `${PROJEKT_B}:${S2.id}`)).toBe("proposed");
  for (const x of [S, S2]) {
    const r = await confirm(sandra, x);
    expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
  }
}, 180_000);

afterEach(async () => {
  // Retried: a git process of the test may still be writing (ENOTEMPTY,
  // 2026-11-27; see copyKgiRepo).
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

describe("confirming a section settles only edges the person sees whole (C1, C2)", () => {
  it("leaves Projekt B's file untouched and both edges proposed when the person reads only T", async () => {
    const before = await readFile(join(root, S.file), "utf8");
    const r = await confirm(thomas, T);
    expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
    // C2: nothing written into Projekt B.
    expect(await readFile(join(root, S.file), "utf8")).toBe(before);
    expect(await edgeState(S.file, `${BRANDSCHUTZ}:${T.id}`)).toBe("proposed");
    // C1: T's own edge into Projekt B stays a proposal.
    expect(await edgeState(T.file, `${PROJEKT_B}:${S2.id}`)).toBe("proposed");
    expect(JSON.stringify(r)).not.toContain(S.id);
  });

  it("settles both edges when the person reads both ends and may confirm at each owner", async () => {
    const r = await confirm(both, T);
    expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
    expect(await edgeState(S.file, `${BRANDSCHUTZ}:${T.id}`)).toBe("confirmed");
    expect(await edgeState(T.file, `${PROJEKT_B}:${S2.id}`)).toBe("confirmed");
  });
});

// Was (2026-11-26, C3 and C4): "a person's edge is confirmed at once only
// where she may confirm", and a confirmer set a proposal again to confirm
// it. Since 2026-11-27 (ADR 0048, point 2) writing is not judging: every
// edge set_relation writes is a proposal, and only settle_relation (or
// resolving a contradiction) confirms it. The protecting side stays: a
// maintainer without the confirmer role still gets no confirmed edge.
describe("a person's edge is a proposal, and only settle_relation confirms it (ADR 0048)", () => {
  it("is a proposal from a maintainer, setting it again changes nothing, and a confirmer confirms it with settle_relation", async () => {
    // `grundlagen`: maintained by geschaeftsleitung and administration,
    // confirmed by geschaeftsleitung only (changed for this test).
    const roles = await call("human", KGI_ALL, "set_bundle_roles", {
      bundle: "grundlagen",
      maintainers: ["geschaeftsleitung", "administration"],
      confirmers: ["geschaeftsleitung"],
    });
    expect(roles.isError, JSON.stringify(roles.structuredContent)).toBeFalsy();
    const G = await note("grundlagen", "grundsatz-g", "Grundsatz G");
    const petra = personOf("petra.schmid");
    const edge = {
      file: G.file,
      section_id: G.id,
      rel: "betrifft",
      target: `${BRANDSCHUTZ}:${T.id}`,
    };
    const set = await call("human", petra, "set_relation", edge);
    expect(set.isError, JSON.stringify(set.structuredContent)).toBeFalsy();
    expect(await edgeState(G.file, `${BRANDSCHUTZ}:${T.id}`)).toBe("proposed");
    // Martin may maintain and confirm here: setting it again writes nothing.
    const again = await call("human", martin, "set_relation", edge);
    expect(again.isError, JSON.stringify(again.structuredContent)).toBeFalsy();
    expect(again.structuredContent!["exists"]).toBe(true);
    expect(await edgeState(G.file, `${BRANDSCHUTZ}:${T.id}`)).toBe("proposed");
    // Petra may not decide it; Martin may.
    const refused = await call("human", petra, "settle_relation", { ...edge, decision: "confirm" });
    expect(refused.isError).toBe(true);
    const settled = await call("human", martin, "settle_relation", { ...edge, decision: "confirm" });
    expect(settled.isError, JSON.stringify(settled.structuredContent)).toBeFalsy();
    expect(await edgeState(G.file, `${BRANDSCHUTZ}:${T.id}`)).toBe("confirmed");
  });
});
