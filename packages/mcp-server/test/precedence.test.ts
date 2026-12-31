import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { type Person, resetRuntime } from "@taflux/knowledge-store";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it, vi } from "vitest";
import { auditPathFor } from "../src/audit.js";
import { buildServer } from "../src/server.js";
import { copyPreparedRepo, KGI_ALL, seenNow } from "./helpers.js";

/**
 * Precedence between two rules (docs/entwurf/vorrang.md), on
 * the demo tree «Ingenieurbüro» (built once per run,
 * kgi-tree.global-setup.ts):
 *
 *  - no confirmation while a contradiction to a current section is open;
 *  - resolve_contradiction turns it into an exception, a supersession, or
 *    drops it — and is the only way to an exception (ADR 0018);
 *  - a refinement says both hold (ADR 0018);
 *  - search hits say who wins, and name nothing the space does not admit;
 *    edges into a bundle the asker may not read are counted, not named
 *    (ADR 0017).
 *
 * The demo's open case: project B's escape route (40 m with sprinklers)
 * contradicts the rule in `brandschutz` (35 m). Set up once in beforeAll; every
 * test gets a copy of its own:
 * project B's note is confidential, the rule is a recommendation, and
 * project A decided an exception to the rule («Entscheid Projektleitung A»)
 * by naming the contradiction and resolving it, the only way to an
 * exception.
 */

const INTERN = "projekte/projekt-b/fluchtwege.md";
const INTERN_ID = "sec-18d2";
const REISEN = "brandschutz/fluchtwege.md";
const LANGE = "sec-99d2";
const ALPHA = "projekte/projekt-a/stand.md";
const ANREISE = "sec-62ed";
/** Two sections, readable by everyone: for an agent's proposal. */
const ENTRAUCHUNG = "brandschutz/entrauchung.md";
const BRANDSCHUTZ = "bnd_1c0004";
/** Fall protection (everyone) and project E's roof rule that refines it. */
const ABSTURZ = "arbeitssicherheit/absturz.md";
const ABSTURZ_ID = "sec-a46b";
const DACH = "projekte/projekt-e/dach.md";
const DACH_ID = "sec-1cd5";
const QUERY_DACH = "Absturzsicherung Seitenschutz Auffangsicherung Dach";
/** In every group but project E: may not read project E. */
const NOT_E: Person = {
  ...KGI_ALL,
  id: "test.ohne-e",
  groups: KGI_ALL.groups.filter((g) => g !== "projekt-e"),
};
/** Matches both the rule and project A's state. */
const QUERY = "Länge Fluchtwege Tiefgarage Entrauchung maschinell Parkfeld";
/** In every group but project B: may not read project B. */
const NOT_B: Person = {
  ...KGI_ALL,
  id: "test.ohne-b",
  groups: KGI_ALL.groups.filter((g) => g !== "projekt-b"),
};

type TermRow = { kind: string; term: string; role?: string };
type RelationRow = { rel: string; role?: string; resolve?: unknown; section_id?: string };
type HitRow = { section_id: string; precedence?: unknown; precedence_hidden?: unknown };
type Result = {
  isError?: boolean;
  structuredContent?: Record<string, unknown> & {
    error?: { reason?: string; code?: string; params?: Record<string, unknown> };
  };
  content?: { text?: string }[];
};

let root: string;
let prepared: string;

beforeAll(async () => {
  prepared = await mkdtemp(join(tmpdir(), "taflux-precedence-prepared-"));
  root = prepared;
  await cp(inject("kgiTree"), root, { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["add", "-A"], { cwd: root });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init"], { cwd: root });
  for (const [name, args] of [
    ["set_section_state", { file: REISEN, section_id: LANGE, patch: { tier: "recommended" } }],
    [
      "set_section_state",
      {
        file: INTERN,
        section_id: INTERN_ID,
        patch: { classification: "confidential" },
      },
    ],
    // An exception arises only from resolving a contradiction (ADR 0018).
    [
      "set_relation",
      {
        file: ALPHA,
        section_id: ANREISE,
        rel: "widerspricht",
        target: `${REISEN}#${LANGE}`,
      },
    ],
    [
      "resolve_contradiction",
      {
        file: ALPHA,
        section_id: ANREISE,
        other: `${REISEN}#${LANGE}`,
        outcome: "exception",
        winner: "this",
        note: "Entscheid Projektleitung A: Garage mit Sprinkler",
      },
    ],
  ] as const) {
    const r = await call("human", name, args as Record<string, unknown>);
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
  }
}, 180_000);
afterAll(async () => {
  await rm(prepared, { recursive: true, force: true });
});
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "taflux-precedence-run-"));
  await copyPreparedRepo(prepared, root);
});
afterEach(async () => {
  resetRuntime();
  await rm(root, { recursive: true, force: true });
});

/**
 * A call on an endpoint signed in as `person` (default: a person who reads,
 * changes and confirms everywhere; the demo needs sign-in).
 */
async function call(
  actor: "agent" | "human",
  name: string,
  args: Record<string, unknown>,
  trustSpace?: string,
  person: Person = KGI_ALL,
): Promise<Result> {
  const server = buildServer({
    bundleRoot: root,
    author: { name: actor, email: `${actor}@taflux.test` },
    actor,
    ...(trustSpace ? { trustSpace } : {}),
    currentPerson: () => person,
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

const reason = (r: Result): string | undefined => r.structuredContent?.error?.reason;

async function trustOf(file: string, id: string): Promise<string> {
  const r = await call("human", "read_note", { file });
  return (r.structuredContent!.sections as { id: string; derived: { trust: string } }[]).find((s) => s.id === id)!
    .derived.trust;
}

describe("no confirmation while a contradiction is open", () => {
  it("refuses either side, from the edge's owner and from its target", async () => {
    const before = [await readFile(join(root, INTERN), "utf8"), await readFile(join(root, REISEN), "utf8")];
    const trustBefore = await trustOf(REISEN, LANGE);
    for (const [file, id] of [
      [INTERN, INTERN_ID],
      [REISEN, LANGE],
    ] as const) {
      const r = await call("human", "confirm_section", {
        file,
        section_id: id,
        seen_hash: await seenNow(root, file, id),
        seen_classification: "internal",
      });
      expect(r.isError, `${file}#${id}`).toBe(true);
      expect(reason(r)).toBe("contradiction_open");
    }
    // The refusals wrote nothing.
    expect([await readFile(join(root, INTERN), "utf8"), await readFile(join(root, REISEN), "utf8")]).toEqual(before);
    // An edge reopens nothing (ADR 0048, point 1), so the rule keeps what
    // it had; the open
    // contradiction only blocks a new confirmation of either side. That
    // an edge leaves a confirmed rule confirmed: edge-review.test.ts.
    expect(await trustOf(REISEN, LANGE)).toBe(trustBefore);
  });

  it("also through «Save + Mark reviewed»", async () => {
    const r = await call("human", "write_section", {
      file: REISEN,
      section_id: LANGE,
      body: "Fluchtwege sind auch mit Sprinkleranlage höchstens 35 m lang.",
      confirm: true,
    });
    expect(r.isError).toBe(true);
    expect(reason(r)).toBe("contradiction_open");
  });
});

describe("an agent's suspicion counts too (decision 2)", () => {
  it("a proposed contradiction blocks the confirmation until a person rejects it", async () => {
    const proposed = await call("agent", "set_relation", {
      file: ENTRAUCHUNG,
      section_id: "sec-bf08",
      rel: "widerspricht",
      target: "sec-78f3",
      note: "Maschinell geplant, aber Prüfung nur mit Rauch: passt das?",
    });
    expect(proposed.isError, JSON.stringify(proposed)).toBeFalsy();
    const blocked = await call("human", "confirm_section", {
      file: ENTRAUCHUNG,
      section_id: "sec-78f3",
      seen_hash: await seenNow(root, ENTRAUCHUNG, "sec-78f3"),
      seen_classification: "internal",
    });
    expect(reason(blocked)).toBe("contradiction_open");
    // The person rejects the proposal; nothing stands in the way any more.
    await call("human", "delete_relation", {
      file: ENTRAUCHUNG,
      section_id: "sec-bf08",
      rel: "widerspricht",
      target: "sec-78f3",
    });
    const ok = await call("human", "confirm_section", {
      file: ENTRAUCHUNG,
      section_id: "sec-78f3",
      seen_hash: await seenNow(root, ENTRAUCHUNG, "sec-78f3"),
      seen_classification: "internal",
    });
    expect(ok.isError, JSON.stringify(ok)).toBeFalsy();
  });
});

describe("list_vocabulary passes the roles on", () => {
  it("so a client can tell contradictions and exceptions apart", async () => {
    // Without the roles the editor cannot mark the demo's contradiction.
    const r = await call("human", "list_vocabulary", {});
    const roles = Object.fromEntries(
      (r.structuredContent!.terms as TermRow[])
        .filter((t) => t.kind === "relation" && t.role)
        .map((t) => [t.term, t.role]),
    );
    expect(roles).toEqual({
      widerspricht: "contradiction",
      ausnahme_von: "exception",
      ersetzt: "supersedes",
      // ADR 0018.
      verfeinert: "refinement",
      // ADR 0036: «both hold, each for itself».
      anders_geregelt_in: "parallel",
      // ADR 0086: the one type between two bundles with scope local.
      betrifft: "related",
    });
  });
});

describe("list_relations says what resolving could look like", () => {
  // No winner is suggested, every outcome is allowed (ADR 0017).
  it("suggests no winner, names what the structure can tell, and offers every outcome", async () => {
    const r = await call("human", "list_relations", {
      file: INTERN,
      section_id: INTERN_ID,
    });
    const contra = (r.structuredContent!.relations as RelationRow[]).find((x) => x.rel === "widerspricht")!;
    expect(contra.role).toBe("contradiction");
    expect(contra.resolve).toEqual({
      // Project B's rule is binding (type default policy), so the hint
      // says a binding rule is involved; the structure names no winner.
      suggestion: { winner: null, hint: "binding" },
      exception_this_wins: true,
      exception_other_wins: true,
      supersede_this_wins: true,
      supersede_other_wins: true,
    });
    const anreise = await call("human", "list_relations", {
      file: ALPHA,
      section_id: ANREISE,
    });
    expect((anreise.structuredContent!.relations as RelationRow[]).find((x) => x.rel === "ausnahme_von")!.role).toBe(
      "exception",
    );
  });
});

describe("resolve_contradiction", () => {
  it("as an exception: the edge becomes ausnahme_von with the decision, and both can be confirmed", async () => {
    const r = await call("human", "resolve_contradiction", {
      file: INTERN,
      section_id: INTERN_ID,
      other: `${REISEN}#${LANGE}`,
      outcome: "exception",
      winner: "this",
      note: "Entscheid GL vom 12.11.2026",
    });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    const text = await readFile(join(root, INTERN), "utf8");
    // Across bundles (Projekt B → brandschutz) the exception carries its
    // request and approval by the person who resolved, bound to both texts
    // (ADR 0047, point 8; docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-79df9b7).
    expect(text).toContain(
      `edges: [{ type: ausnahme_von, to: taflux://${BRANDSCHUTZ}/${LANGE}, state: confirmed, note: Entscheid GL vom 12.11.2026, approval: { requested: { by: human:test.alle, `,
    );
    expect(text).toMatch(
      /approved: \{ by: human:test\.alle, at: [^,]+, s: "sha256:[0-9a-f]{64}", t: "sha256:[0-9a-f]{64}" \} \} \}\]/,
    );
    expect(text).not.toContain("widerspricht");
    for (const [file, id, level] of [
      [INTERN, INTERN_ID, "confidential"],
      [REISEN, LANGE, "internal"],
    ] as const) {
      const c = await call("human", "confirm_section", {
        file,
        section_id: id,
        seen_hash: await seenNow(root, file, id),
        seen_classification: level,
      });
      expect(c.isError, JSON.stringify(c)).toBeFalsy();
    }
    expect(await trustOf(REISEN, LANGE)).toBe("confirmed");
  });

  // The exception edge itself says which rule is the exception (ADR 0017).
  it("an exception may point either way: the edge says which rule is the exception", async () => {
    const r = await call("human", "resolve_contradiction", {
      file: INTERN,
      section_id: INTERN_ID,
      other: `${REISEN}#${LANGE}`,
      outcome: "exception",
      winner: "other",
    });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(await readFile(join(root, REISEN), "utf8")).toMatch(
      /type: ausnahme_von, to: taflux:\/\/bnd_1c00b1\/sec-18d2/,
    );
  });

  it("supersede, the general rule wins: project B's rule is archive, nothing open remains", async () => {
    const r = await call("human", "resolve_contradiction", {
      file: REISEN,
      section_id: LANGE,
      other: `${INTERN}#${INTERN_ID}`,
      outcome: "supersede",
      winner: "this",
    });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    const intern = await readFile(join(root, INTERN), "utf8");
    expect(intern).toMatch(
      new RegExp(
        `id: ${INTERN_ID}, [^\\n]*validity: superseded, superseded_by: taflux://${BRANDSCHUTZ}/${LANGE}, retention: history`,
      ),
    );
    // brandschutz may point into project B (ADR 0017): the supersession
    // edge is written there.
    expect(await readFile(join(root, REISEN), "utf8")).toMatch(/type: ersetzt, to: taflux:\/\/bnd_1c00b1\/sec-18d2/);
    const c = await call("human", "confirm_section", {
      file: REISEN,
      section_id: LANGE,
      seen_hash: await seenNow(root, REISEN, LANGE),
      seen_classification: "internal",
    });
    expect(c.isError, JSON.stringify(c)).toBeFalsy();
  });

  it("drop: the edge was wrong", async () => {
    const r = await call("human", "resolve_contradiction", {
      file: REISEN,
      section_id: LANGE,
      other: `${INTERN}#${INTERN_ID}`,
      outcome: "drop",
    });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(await readFile(join(root, INTERN), "utf8")).not.toContain("widerspricht");
  });

  it("names a pair that has no open contradiction, and is not offered to an agent", async () => {
    const none = await call("human", "resolve_contradiction", {
      file: ALPHA,
      section_id: ANREISE,
      other: `${REISEN}#${LANGE}`,
      outcome: "drop",
    });
    expect(reason(none)).toBe("contradiction_missing");
    const agent = await call("agent", "resolve_contradiction", {
      file: INTERN,
      section_id: INTERN_ID,
      other: `${REISEN}#${LANGE}`,
      outcome: "drop",
    });
    expect(agent.isError).toBe(true);
  });
});

describe("set_relation keeps a pair open or decided, across files", () => {
  it("refuses a contradiction where an exception was decided", async () => {
    const r = await call("human", "set_relation", {
      file: ALPHA,
      section_id: ANREISE,
      rel: "widerspricht",
      target: `${REISEN}#${LANGE}`,
    });
    expect(reason(r)).toBe("pair_conflict");
  });

  // An exception arises only from resolving (ADR 0018), and two
  // sections cannot be both open and decided, so the circle needs three.
  it("refuses a circle of exceptions between two files", async () => {
    const SPESEN = "brandschutz/brandabschnitte.md";
    const decide = async (file: string, id: string, other: string): Promise<Result> => {
      const c = await call("human", "set_relation", {
        file,
        section_id: id,
        rel: "widerspricht",
        target: other,
      });
      expect(c.isError, JSON.stringify(c)).toBeFalsy();
      return call("human", "resolve_contradiction", {
        file,
        section_id: id,
        other,
        outcome: "exception",
        winner: "this",
      });
    };
    const a = await decide(SPESEN, "sec-86ae", `${ENTRAUCHUNG}#sec-bf08`);
    expect(a.isError, JSON.stringify(a)).toBeFalsy();
    const b = await decide(ENTRAUCHUNG, "sec-bf08", `${ENTRAUCHUNG}#sec-78f3`);
    expect(b.isError, JSON.stringify(b)).toBeFalsy();
    const c = await decide(ENTRAUCHUNG, "sec-78f3", `${SPESEN}#sec-86ae`);
    expect(reason(c)).toBe("exception_cycle");
  });
});

describe("an exception arises only from resolving a contradiction (ADR 0018)", () => {
  it("set_relation refuses `ausnahme_von`, names the two ways, and writes nothing", async () => {
    const before = await readFile(join(root, ENTRAUCHUNG), "utf8");
    const r = await call("human", "set_relation", {
      file: ENTRAUCHUNG,
      section_id: "sec-78f3",
      rel: "ausnahme_von",
      target: "sec-bf08",
    });
    expect(reason(r)).toBe("exception_by_resolving");
    expect(r.structuredContent!.error!.params).toEqual({
      rel: "ausnahme_von",
      contradiction: "widerspricht",
      refinement: "verfeinert",
    });
    expect(await readFile(join(root, ENTRAUCHUNG), "utf8")).toBe(before);
    // The useful half: a refinement between the same two is set.
    const ok = await call("human", "set_relation", {
      file: ENTRAUCHUNG,
      section_id: "sec-78f3",
      rel: "verfeinert",
      target: "sec-bf08",
    });
    expect(ok.isError, JSON.stringify(ok)).toBeFalsy();
  });
});

describe("a refinement says both hold (ADR 0018)", () => {
  it("refuses a refinement where an exception was decided, in either direction", async () => {
    for (const [file, id, target] of [
      [ALPHA, ANREISE, `${REISEN}#${LANGE}`],
      [REISEN, LANGE, `${ALPHA}#${ANREISE}`],
    ] as const) {
      const r = await call("human", "set_relation", {
        file,
        section_id: id,
        rel: "verfeinert",
        target,
      });
      expect(reason(r), `${file}#${id}`).toBe("refinement_conflict");
    }
  });

  it("refuses a contradiction where a refinement stands", async () => {
    const SPESEN = "brandschutz/brandabschnitte.md";
    const r = await call("human", "set_relation", {
      file: SPESEN,
      section_id: "sec-86ae",
      rel: "verfeinert",
      target: `${ENTRAUCHUNG}#sec-bf08`,
    });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    const c = await call("human", "set_relation", {
      file: ENTRAUCHUNG,
      section_id: "sec-bf08",
      rel: "widerspricht",
      target: `${SPESEN}#sec-86ae`,
    });
    expect(reason(c)).toBe("refinement_conflict");
  });

  it("refuses a circle of refinements between two files", async () => {
    const SPESEN = "brandschutz/brandabschnitte.md";
    const r = await call("human", "set_relation", {
      file: SPESEN,
      section_id: "sec-86ae",
      rel: "verfeinert",
      target: `${ENTRAUCHUNG}#sec-bf08`,
    });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    const back = await call("human", "set_relation", {
      file: ENTRAUCHUNG,
      section_id: "sec-bf08",
      rel: "verfeinert",
      target: `${SPESEN}#sec-86ae`,
    });
    expect(reason(back)).toBe("refinement_cycle");
  });

  it("search names both sides: the rule is refined, the refinement refines; both apply", async () => {
    const r = await call("agent", "search_knowledge", {
      query: QUERY_DACH,
      limit: 20,
    });
    const hits = r.structuredContent!.hits as HitRow[];
    const rule = hits.find((h) => h.section_id === ABSTURZ_ID)!;
    expect(rule.precedence).toEqual([
      expect.objectContaining({
        kind: "refined_by",
        other: `${DACH}#${DACH_ID}`,
        wins: "both",
      }),
    ]);
    const roof = hits.find((h) => h.section_id === DACH_ID)!;
    expect(roof.precedence).toEqual([
      expect.objectContaining({
        kind: "refines",
        other: `${ABSTURZ}#${ABSTURZ_ID}`,
        wins: "both",
      }),
    ]);
    const text = r.content!.map((c) => c.text ?? "").join("\n");
    expect(text).toContain("BOTH apply");
  });
});

describe("search hits say who wins", () => {
  it("locally: the exception, the rule it overrides, and the open contradiction", async () => {
    const r = await call("agent", "search_knowledge", {
      query: QUERY,
      limit: 20,
    });
    const hits = r.structuredContent!.hits as HitRow[];
    const lange = hits.find((h) => h.section_id === LANGE)!;
    expect(lange.precedence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "has_exception",
          other: `${ALPHA}#${ANREISE}`,
          wins: "other",
          note: expect.stringContaining("Entscheid Projektleitung"),
        }),
        expect.objectContaining({
          kind: "contradicts",
          other: `${INTERN}#${INTERN_ID}`,
          wins: "open",
        }),
      ]),
    );
    const anreise = hits.find((h) => h.section_id === ANREISE)!;
    expect(anreise.precedence).toEqual([expect.objectContaining({ kind: "exception_to", wins: "this" })]);
    // The model reads the same in the text.
    const text = r.content!.map((c) => c.text ?? "").join("\n");
    expect(text).toContain("OPEN, not decided");
  });

  it("in the cloud: nothing about a confidential exception, not even that it exists; no log names it either", async () => {
    // Decide project B's rule as an exception and confirm both, so the
    // brandschutz rule is served in the cloud and its (confidential)
    // exception is not.
    await call("human", "resolve_contradiction", {
      file: INTERN,
      section_id: INTERN_ID,
      other: `${REISEN}#${LANGE}`,
      outcome: "exception",
      winner: "this",
    });
    await call("human", "confirm_section", {
      file: INTERN,
      section_id: INTERN_ID,
      seen_hash: await seenNow(root, INTERN, INTERN_ID),
      seen_classification: "confidential",
    });
    await call("human", "confirm_section", {
      file: REISEN,
      section_id: LANGE,
      seen_hash: await seenNow(root, REISEN, LANGE),
      seen_classification: "internal",
    });
    const r = await call("agent", "search_knowledge", { query: QUERY, limit: 20 }, "cloud");
    const lange = (r.structuredContent!.hits as HitRow[]).find((h) => h.section_id === LANGE)!;
    expect(lange).toBeDefined();
    const seen = JSON.stringify(r);
    expect(seen).not.toContain(INTERN_ID);
    expect(seen).not.toContain("projekt-b/fluchtwege");
    // Not even counted (ADR 0017 counts only what the reader groups leave
    // out; what the trust space does not admit is in no index here).
    expect(lange.precedence_hidden).toBeUndefined();
    // Nothing about a search is recorded (ADR 0112).
    const log = await readFile(auditPathFor(root, new Date().toISOString()), "utf8").catch(() => "");
    expect(log).not.toContain(INTERN_ID);
    expect(log).not.toContain(QUERY);
  });
});

describe("a far side the asker may not read is left out (reader groups)", () => {
  it("an agent for a person who may not read project B sees no contradiction from there; one who may, does", async () => {
    // The hint must not name the far side's address, title and note to
    // everyone, whatever the far bundle's `readers` say.
    const query = { query: QUERY, limit: 20 };
    const agent = await call("agent", "search_knowledge", query, undefined, NOT_B);
    const lange = (agent.structuredContent!.hits as HitRow[]).find((h) => h.section_id === LANGE)!;
    expect(lange).toBeDefined();
    // The safe half: nothing of the far side, in data or in text.
    const seen = JSON.stringify(agent);
    expect(seen).not.toContain(INTERN_ID);
    expect(seen).not.toContain("projekt-b/fluchtwege");
    // The useful half: the exception from project A (readable) is still
    // named.
    expect(lange.precedence).toEqual([
      expect.objectContaining({
        kind: "has_exception",
        other: `${ALPHA}#${ANREISE}`,
      }),
    ]);
    // ADR 0017: that there is more is said, by kind and
    // number only.
    expect(lange.precedence_hidden).toEqual([{ kind: "contradicts", count: 1 }]);

    const human = await call("human", "search_knowledge", query);
    const forHuman = (human.structuredContent!.hits as HitRow[]).find((h) => h.section_id === LANGE)!;
    expect(forHuman.precedence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "contradicts",
          other: `${INTERN}#${INTERN_ID}`,
        }),
      ]),
    );
  });
});

describe("an edge into a bundle the asker may not read is counted, not named (ADR 0017)", () => {
  it("search: whoever may not read project E learns there is a more precise rule, not what it says", async () => {
    const r = await call("agent", "search_knowledge", { query: QUERY_DACH, limit: 20 }, undefined, NOT_E);
    const rule = (r.structuredContent!.hits as HitRow[]).find((h) => h.section_id === ABSTURZ_ID)!;
    expect(rule).toBeDefined();
    expect(rule.precedence).toBeUndefined();
    expect(rule.precedence_hidden).toEqual([{ kind: "refined_by", count: 1 }]);
    const seen = JSON.stringify(r);
    expect(seen).not.toContain(DACH_ID);
    expect(seen).not.toContain("projekt-e");
    expect(seen).not.toContain("Shed-Dach");
  });

  it("a search that follows edges (ADR 0134): neither the text nor that something was left out", async () => {
    vi.stubEnv("TAFLUX_SEARCH_DETAIL", "edges");
    vi.stubEnv("TAFLUX_SEARCH_CHARS", "100000");
    try {
      const args = {
        query: "Absturzsicherung Seitenschutz Auffangsicherung",
        folders: ["arbeitssicherheit"],
        limit: 20,
      };
      const shown = await call("agent", "search_knowledge", args);
      const near = shown.structuredContent!.neighbours as { section_id: string; of: { section_id: string } }[];
      expect(near.find((n) => n.section_id === DACH_ID)).toMatchObject({ of: { section_id: ABSTURZ_ID } });
      const r = await call("agent", "search_knowledge", args, undefined, NOT_E);
      const seen = JSON.stringify(r);
      for (const s of [DACH_ID, "projekt-e", "Shed-Dach"]) expect(seen).not.toContain(s);
      expect(r.structuredContent).not.toHaveProperty("left_out");

      // At the cloud endpoint the confidential side of the open contradiction.
      const rule = { query: "Länge der Fluchtwege", folders: ["brandschutz"], limit: 20 };
      expect(JSON.stringify(await call("agent", "search_knowledge", rule))).toContain(INTERN_ID);
      const cloud = await call("agent", "search_knowledge", rule, "cloud");
      expect(cloud.isError).toBeFalsy();
      expect(JSON.stringify(cloud)).not.toContain(INTERN_ID);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("read_note: counted per section on request, for the editor's result list", async () => {
    // The editor builds its result list from read_note, not from the
    // search; it knows the edges between notes it may read, not the one
    // that comes FROM project E. Kind and count only, as in the search.
    const hidden = await call("human", "read_note", { file: ABSTURZ, precedence_hidden: true }, undefined, NOT_E);
    expect(hidden.isError, JSON.stringify(hidden)).toBeFalsy();
    expect(hidden.structuredContent!.precedence_hidden).toEqual({
      [ABSTURZ_ID]: [{ kind: "refined_by", count: 1 }],
    });
    const seen = JSON.stringify(hidden);
    expect(seen).not.toContain(DACH_ID);
    expect(seen).not.toContain("Shed-Dach");
    expect(seen).not.toContain("projekt-e");

    // Whoever may read project E has nothing hidden: no count.
    const shown = await call("human", "read_note", {
      file: ABSTURZ,
      precedence_hidden: true,
    });
    expect(shown.structuredContent!.precedence_hidden).toEqual({});

    // Not asked: not counted (the editor asks; other callers pay nothing).
    const plain = await call("human", "read_note", { file: ABSTURZ }, undefined, NOT_E);
    expect(plain.structuredContent!.precedence_hidden).toBeUndefined();
  });

  it("list_relations: the edge is left out, its type counted; one who may read sees it", async () => {
    const args = { file: ABSTURZ, section_id: ABSTURZ_ID };
    const hidden = await call("human", "list_relations", args, undefined, NOT_E);
    expect(hidden.isError, JSON.stringify(hidden)).toBeFalsy();
    expect(hidden.structuredContent!.not_readable).toEqual([{ rel: "verfeinert", count: 1 }]);
    const seen = JSON.stringify(hidden);
    expect(seen).not.toContain(DACH_ID);
    expect(seen).not.toContain("Shed-Dach");
    const shown = await call("human", "list_relations", args);
    expect(shown.structuredContent!.not_readable).toBeUndefined();
    expect(
      (shown.structuredContent!.relations as RelationRow[]).some(
        (x) => x.rel === "verfeinert" && x.section_id === DACH_ID,
      ),
    ).toBe(true);
  });
});
