import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Person } from "@taflux/knowledge-store";

import { connectAs, copyKgiRepo, KGI_ALL } from "./helpers.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { SystemGit } from "../src/git-adapter.js";
import { resolveContradictionOp } from "../src/operations/contradictions.js";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";

/**
 * An exception across bundles with request and approval (ADR 0047;
 * docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-d3c7f81, #tfx-344e733,
 * #tfx-adbd914, #tfx-0c417e1), on the server (E1).
 *
 * Set up once, in the demo «Ingenieurbüro»:
 *  - T, a rule in `brandschutz` (everyone reads it; sicherheit and
 *    geschaeftsleitung confirm);
 *  - S and S2, sections in Projekt B (only projekt-b reads it), and P, a
 *    second section in S's note that must never be shown outside;
 *  - N, a section in `normen` (everyone reads it): until ADR 0051 for the
 *    calls without a person, which read only what everyone reads;
 *  - the demo's own exception Projekt D → brandschutz (approved by Thomas
 *    when the demo is made): the lists below are taken to S and S2.
 *  - Sandra Huber (projekt-a, projekt-b) asks for S as an exception to T;
 *  - Thomas Wyss (sicherheit, projekt-d) may confirm T and reads nothing
 *    of Projekt B: he decides.
 *
 * The tests run in this order: request, list, decide, lapse, reject,
 * withdraw; then four eyes and resolve_contradiction on S2, and with four
 * eyes on S3, S4 (Projekt B) and U (brandschutz, ADR 0050).
 */

const personOf = (id: keyof typeof KGI_PEOPLE): Person => ({
  id,
  name: KGI_PEOPLE[id]!.name,
  groups: [...KGI_PEOPLE[id]!.groups],
});
const sandra = personOf("sandra.huber");
const thomas = personOf("thomas.wyss");
const lukas = personOf("lukas.meier");
const petra = personOf("petra.schmid");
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
type Request = {
  exception: string;
  target: string;
  status: string;
  title: string;
  text: string;
  classification: string;
  bundle: string;
  requested_by: string;
  note?: string;
  s_hash: string;
  t_hash: string;
  target_title: string;
};

let dir: string;
let root: string;
let T = { file: "", id: "" };
let S = { file: "", id: "" };
let P = { file: "", id: "" };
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

function okOf(r: Result): Record<string, unknown> {
  expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
  return r.structuredContent!;
}
const reason = (r: Result): string | undefined => r.structuredContent?.error?.reason;

async function note(bundle: string, name: string, title: string, body?: string): Promise<{ file: string; id: string }> {
  const made = okOf(
    await call("human", KGI_ALL, "create_section", {
      file: `${name}.md`,
      target_bundle: bundle,
      note_title: title,
      title,
      body: body ?? `${title}: Text für den Test.`,
      type: "guideline",
      classification: "internal",
    }),
  );
  const filed = okOf(await call("human", KGI_ALL, "file_note", { from: made["file"], to: bundle }));
  return { file: filed["to"] as string, id: made["section_id"] as string };
}

/** The requests of S and S2 only, and how many of these wait. */
async function requests(person: Person): Promise<{ items: Request[]; waiting: number }> {
  const r = okOf(await call("human", person, "list_exception_requests", {}));
  const ours = new Set([`${PROJEKT_B}:${S.id}`, `${PROJEKT_B}:${S2.id}`]);
  const items = (r["items"] as Request[]).filter((i) => ours.has(i.exception));
  return {
    items,
    waiting: items.filter((i) => i.status === "requested" || i.status === "lapsed").length,
  };
}

const text = (file: string): Promise<string> => readFile(join(root, file), "utf8");

type Hit = {
  section_id: string;
  precedence?: { kind: string; other: string; wins: string }[];
  precedence_hidden?: { kind: string; count: number }[];
};
/** The search hit of `id` for `query`, as `person` finds it (E2: the search index). */
async function hitOf(person: Person, query: string, id: string): Promise<Hit> {
  const r = okOf(await call("human", person, "search_knowledge", { query, limit: 20 }));
  const hit = (r["hits"] as Hit[]).find((h) => h.section_id === id);
  expect(hit, `${id} for «${query}»`).toBeDefined();
  return hit!;
}
/** The kinds of line under `id` in the editor's list (E2: the directory). */
async function linesOf(person: Person, id: string): Promise<string[]> {
  const r = okOf(await call("human", person, "find_sections", { words: [id], view: "all" }));
  const p = (r["precedence"] as Record<string, { lines: { kind: string }[] }>)[id];
  return (p?.lines ?? []).map((l) => l.kind);
}
const Q_S = "UG genügen";
const Q_T = "Fluchtwege breit";
type Relation = {
  rel: string;
  section_id: string;
  incoming?: boolean;
  exception?: { status: string; rejected_note?: string };
};
/** E3a: the exception edge of S as `list_relations` gives it at S. */
async function atS(person: Person, s = S): Promise<Relation | undefined> {
  const r = okOf(await call("human", person, "list_relations", { file: s.file, section_id: s.id }));
  return (r["relations"] as Relation[]).find((x) => x.rel === "ausnahme_von" && x.section_id === T.id);
}
/** E3a: the incoming exception from S as `list_relations` gives it at T. */
async function atT(person: Person, s = S): Promise<Relation | undefined> {
  const r = okOf(await call("human", person, "list_relations", { file: T.file, section_id: T.id }));
  return (r["relations"] as Relation[]).find((x) => x.incoming && x.section_id === s.id);
}
type Lapsed = {
  file: string;
  section_id: string;
  status: string;
  rejected_note?: string;
  target: string;
  target_title?: string;
};
/** E3a: the lapsed list of `person`, taken to S and S2. */
async function lapsedOf(person: Person): Promise<{ items: Lapsed[]; raw: string }> {
  const r = await call("human", person, "list_lapsed_exceptions", {});
  const ours = new Set([S.id, S2.id]);
  return {
    items: (okOf(r)["items"] as Lapsed[]).filter((i) => ours.has(i.section_id)),
    raw: JSON.stringify(r),
  };
}
const exceptionLine = async (file: string, to: string): Promise<string | undefined> =>
  (await text(file)).split("\n").find((l) => l.includes(`type: ausnahme_von, to: ${to}`));

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "taflux-exceptions-"));
  root = join(dir, "repo");
  await copyKgiRepo(root);
  T = await note("brandschutz", "regel-t", "Regel T", "Fluchtwege sind 1,2 m breit.");
  S = await note("projekte/projekt-b", "ausnahme-s", "Ausnahme S", "Im 2. UG genügen 0,9 m.");
  // A second section in S's note: never shown outside Projekt B.
  const p = okOf(
    await call("human", KGI_ALL, "create_section", {
      file: S.file,
      title: "Vertraulicher Nachbar P",
      body: "Kosten des Umbaus: geheim gehalten.",
      type: "guideline",
      classification: "internal",
    }),
  );
  P = { file: S.file, id: p["section_id"] as string };
  S2 = await note("projekte/projekt-b", "ausnahme-s2", "Ausnahme S2", "Im Technikraum genügen 0,8 m.");
  // N stays in the tree as before; since ADR 0051 no test calls without a
  // person, which is what it was there for.
  await note("normen", "norm-n", "Norm N", "Türen öffnen in Fluchtrichtung.");
}, 240_000);

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("request_exception: the project asks, and writes only its own file (ADR 0047, point 1)", () => {
  it("refuses an agent, a request without reason, within one bundle, and a person without the roles", async () => {
    const args = { file: S.file, section_id: S.id, target: `${BRANDSCHUTZ}:${T.id}`, note: "Sonderbewilligung" };
    expect((await call("agent", sandra, "request_exception", args)).isError).toBe(true);
    expect(reason(await call("human", sandra, "request_exception", { ...args, note: "  " }))).toBe(
      "exception_note_required",
    );
    expect(
      reason(await call("human", sandra, "request_exception", { ...args, target: `${PROJEKT_B}:${S2.id}` })),
    ).toBe("exception_same_bundle");
    // Thomas reads nothing of Projekt B: refused before the tool runs.
    expect((await call("human", thomas, "request_exception", args)).isError).toBe(true);
    // Until ADR 0051 a part here asked without a person (exception_needs_person);
    // since then no endpoint runs without one (decided 2026-11-27).
  });

  it("stores the exception with the request at S, and leaves T's file as it was", async () => {
    const tBefore = await text(T.file);
    const r = okOf(
      await call("human", sandra, "request_exception", {
        file: S.file,
        section_id: S.id,
        target: `${BRANDSCHUTZ}:${T.id}`,
        note: "Sonderbewilligung Feuerpolizei 2026-10",
      }),
    );
    expect(r["status"]).toBe("requested");
    const line = await exceptionLine(S.file, `${BRANDSCHUTZ}:${T.id}`);
    expect(line).toMatch(
      /state: confirmed, note: Sonderbewilligung Feuerpolizei 2026-10, approval: \{ requested: \{ by: human:sandra\.huber, at: [^,]+, s: "sha256:[0-9a-f]{64}", t: "sha256:[0-9a-f]{64}" \} \}/,
    );
    expect(await text(T.file)).toBe(tBefore);
    // Asked once: a second request is refused.
    expect(
      reason(
        await call("human", sandra, "request_exception", {
          file: S.file,
          section_id: S.id,
          target: `${BRANDSCHUTZ}:${T.id}`,
          note: "nochmals",
        }),
      ),
    ).toBe("exception_exists");
  });

  it("E3a: list_relations names it requested at S; at the rule it is not listed; nor in the lapsed list", async () => {
    expect((await atS(sandra))?.exception).toEqual({ status: "requested" });
    expect(await atT(sandra)).toBeUndefined();
    expect((await lapsedOf(sandra)).items).toEqual([]);
  });
});

describe("E2: while asked for, the rule holds (§8.5; §15, Entscheide 4 and 8)", () => {
  it("the exception says so (wins: other); the rule names nothing and counts nothing", async () => {
    const s = await hitOf(sandra, Q_S, S.id);
    expect(s.precedence).toEqual([
      expect.objectContaining({
        kind: "exception_requested",
        other: `${T.file}#${T.id}`,
        wins: "other",
      }),
    ]);
    // Sandra reads both ends: still no line at the rule.
    expect((await hitOf(sandra, Q_T, T.id)).precedence).toBeUndefined();
    // Thomas reads only the rule: no line, and no count either.
    const t = await hitOf(thomas, Q_T, T.id);
    expect(t.precedence).toBeUndefined();
    expect(t.precedence_hidden).toBeUndefined();
    // The editor's lines from the directory say the same.
    expect(await linesOf(sandra, S.id)).toEqual(["exception_requested"]);
    expect(await linesOf(sandra, T.id)).toEqual([]);
  });
});

describe("list_exception_requests: the one section, to whoever may decide (ADR 0047, point 4)", () => {
  it("shows Thomas S (title, text, level, bundle, who and why) and nothing else of Projekt B", async () => {
    const r = await call("human", thomas, "list_exception_requests", {});
    const { items, waiting } = await requests(thomas);
    expect(items).toHaveLength(1);
    expect(waiting).toBe(1);
    expect(items[0]).toMatchObject({
      exception: `${PROJEKT_B}:${S.id}`,
      target: `${BRANDSCHUTZ}:${T.id}`,
      status: "requested",
      title: "Ausnahme S",
      text: "Im 2. UG genügen 0,9 m.",
      classification: "internal",
      bundle: "projekte/projekt-b",
      requested_by: "human:sandra.huber",
      note: "Sonderbewilligung Feuerpolizei 2026-10",
      target_title: "Regel T",
      target_text: "Fluchtwege sind 1,2 m breit.",
    });
    const raw = JSON.stringify(r);
    expect(raw).not.toContain(S.file);
    expect(raw).not.toContain("Vertraulicher Nachbar P");
    expect(raw).not.toContain("geheim gehalten");
    expect(raw).not.toContain(P.id);
    expect(raw).not.toContain("Ausnahme S2");
  });

  it("shows nothing to whoever may not confirm at the rule, and is not a tool for agents", async () => {
    expect((await requests(sandra)).items).toEqual([]);
    expect((await requests(lukas)).items).toEqual([]);
    expect((await call("agent", thomas, "list_exception_requests", {})).isError).toBe(true);
  });

  it("records each showing in the audit log, without the person", async () => {
    const dirAudit = join(root, ".taflux", "audit");
    const lines = (
      await Promise.all(
        (await readdir(dirAudit))
          .filter((f) => f.endsWith(".jsonl"))
          .map((f) => readFile(join(dirAudit, f), "utf8")),
      )
    )
      .join("\n")
      .split("\n")
      .filter((l) => l.includes('"exception_shown"'));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.some((l) => l.includes(`${PROJEKT_B}:${S.id}`))).toBe(true);
    for (const l of lines) expect(l).not.toContain("thomas");
  });

  it("E3b: with count_only gives the number waiting, no item, and records nothing", async () => {
    const shown = async (): Promise<number> => {
      const dirAudit = join(root, ".taflux", "audit");
      return (
        await Promise.all(
          (await readdir(dirAudit))
            .filter((f) => f.endsWith(".jsonl"))
            .map((f) => readFile(join(dirAudit, f), "utf8")),
        )
      )
        .join("\n")
        .split("\n")
        .filter((l) => l.includes('"exception_shown"')).length;
    };
    const before = await shown();
    const r = okOf(await call("human", thomas, "list_exception_requests", { count_only: true }));
    expect(r["items"]).toEqual([]);
    // The demo's own exception (Projekt D) is approved: only S waits.
    expect(r["waiting"]).toBe(1);
    expect(JSON.stringify(r)).not.toContain("Ausnahme S");
    expect(await shown()).toBe(before);
  });
});

describe("decide_exception: approval for exactly the texts seen (ADR 0047, points 3 and 5)", () => {
  it("refuses texts other than the current ones, and someone who may not confirm at the rule", async () => {
    const [req] = (await requests(thomas)).items;
    const base = {
      exception: req!.exception,
      target: req!.target,
      decision: "approve",
      seen_s: req!.s_hash,
      seen_t: req!.t_hash,
    };
    expect(reason(await call("human", thomas, "decide_exception", { ...base, seen_s: req!.t_hash }))).toBe(
      "exception_request_changed",
    );
    // Sandra reads T but may not confirm in brandschutz.
    expect((await call("human", sandra, "decide_exception", base)).isError).toBe(true);
    expect((await call("agent", thomas, "decide_exception", base)).isError).toBe(true);
  });

  it("writes Thomas's approval into S's file, only that entry, and names no path of S", async () => {
    const [req] = (await requests(thomas)).items;
    const before = await text(S.file);
    const tBefore = await text(T.file);
    const r = await call("human", thomas, "decide_exception", {
      exception: req!.exception,
      target: req!.target,
      decision: "approve",
      seen_s: req!.s_hash,
      seen_t: req!.t_hash,
    });
    expect(okOf(r)["status"]).toBe("approved");
    expect(JSON.stringify(r)).not.toContain(S.file);
    const line = await exceptionLine(S.file, `${BRANDSCHUTZ}:${T.id}`);
    expect(line).toMatch(/approved: \{ by: human:thomas\.wyss, at: [^,]+, s: "sha256:/);
    // Only the edge's line differs (and the file's `generated`).
    const changed = (await text(S.file))
      .split("\n")
      .filter((l, i) => l !== before.split("\n")[i]);
    expect(changed.every((l) => l.includes("approved:") || l.startsWith("generated:"))).toBe(true);
    expect(await text(T.file)).toBe(tBefore);
    const after = (await requests(thomas)).items[0]!;
    expect(after.status).toBe("approved");
    expect((await requests(thomas)).waiting).toBe(0);
  });

  it("E2: approved, the exception wins at S; the rule names it, and whoever reads only the rule sees it counted (ADR 0017)", async () => {
    expect((await hitOf(sandra, Q_S, S.id)).precedence).toEqual([
      expect.objectContaining({ kind: "exception_to", other: `${T.file}#${T.id}`, wins: "this" }),
    ]);
    expect((await hitOf(sandra, Q_T, T.id)).precedence).toEqual([
      expect.objectContaining({ kind: "has_exception", other: `${S.file}#${S.id}`, wins: "other" }),
    ]);
    const t = await hitOf(thomas, Q_T, T.id);
    expect(t.precedence).toBeUndefined();
    expect(t.precedence_hidden).toEqual([{ kind: "has_exception", count: 1 }]);
    expect(await linesOf(sandra, S.id)).toEqual(["exception_to"]);
    expect(await linesOf(sandra, T.id)).toEqual(["has_exception"]);
  });

  it("E3a: approved, list_relations says so at S, and lists it at the rule", async () => {
    expect((await atS(sandra))?.exception).toEqual({ status: "approved" });
    expect(await atT(sandra)).toMatchObject({ rel: "ausnahme_von", incoming: true });
    expect((await lapsedOf(sandra)).items).toEqual([]);
  });

  it("lapses when the project changes S, and the request waits again", async () => {
    okOf(
      await call("human", sandra, "write_section", {
        file: S.file,
        section_id: S.id,
        body: "Im 2. UG genügen 0,8 m.",
      }),
    );
    const { items, waiting } = await requests(thomas);
    expect(items[0]!.status).toBe("lapsed");
    expect(items[0]!.text).toBe("Im 2. UG genügen 0,8 m.");
    expect(waiting).toBe(1);
    // E2: lapsed, the rule holds again: named at the exception only, no
    // count at the rule.
    expect((await hitOf(sandra, Q_S, S.id)).precedence).toEqual([
      expect.objectContaining({ kind: "exception_lapsed", wins: "other" }),
    ]);
    expect((await hitOf(sandra, Q_T, T.id)).precedence).toBeUndefined();
    expect((await hitOf(thomas, Q_T, T.id)).precedence_hidden).toBeUndefined();
    expect(await linesOf(sandra, S.id)).toEqual(["exception_lapsed"]);
  });

  it("E3a: lapsed at S, gone at the rule, and in the project's lapsed list only", async () => {
    expect((await atS(sandra))?.exception).toEqual({ status: "lapsed" });
    expect(await atT(sandra)).toBeUndefined();
    const { items } = await lapsedOf(sandra);
    expect(items).toEqual([
      expect.objectContaining({
        file: S.file,
        section_id: S.id,
        status: "lapsed",
        target: `${BRANDSCHUTZ}:${T.id}`,
        target_title: "Regel T",
      }),
    ]);
    expect(items[0]!.rejected_note).toBeUndefined();
    // Thomas may not confirm in Projekt B: nothing shown, nothing counted.
    const t = okOf(await call("human", thomas, "list_lapsed_exceptions", {}));
    expect(JSON.stringify(t)).not.toContain(S.id);
    expect((await call("agent", sandra, "list_lapsed_exceptions", {})).isError).toBe(true);
  });

  it("rejects only with a reason; the rejection is stored and the request no longer waits", async () => {
    const [req] = (await requests(thomas)).items;
    const base = {
      exception: req!.exception,
      target: req!.target,
      decision: "reject",
      seen_s: req!.s_hash,
      seen_t: req!.t_hash,
    };
    expect(reason(await call("human", thomas, "decide_exception", base))).toBe("exception_reject_note");
    expect(okOf(await call("human", thomas, "decide_exception", { ...base, note: "0,8 m reicht nicht" }))["status"]).toBe(
      "rejected",
    );
    expect(await exceptionLine(S.file, `${BRANDSCHUTZ}:${T.id}`)).toMatch(
      /rejected: \{ by: human:thomas\.wyss, at: [^,]+, note: "0,8 m reicht nicht" \}/,
    );
    expect((await requests(thomas)).waiting).toBe(0);
    // E2: rejected, the rule holds.
    expect((await hitOf(sandra, Q_S, S.id)).precedence).toEqual([
      expect.objectContaining({ kind: "exception_rejected", wins: "other" }),
    ]);
    expect(await linesOf(sandra, T.id)).toEqual([]);
  });

  it("E3a: rejected, with the reason at S and in the lapsed list; who rejected is not named", async () => {
    expect((await atS(sandra))?.exception).toEqual({
      status: "rejected",
      rejected_note: "0,8 m reicht nicht",
    });
    expect(await atT(sandra)).toBeUndefined();
    const { items, raw } = await lapsedOf(sandra);
    expect(items).toEqual([
      expect.objectContaining({ section_id: S.id, status: "rejected", rejected_note: "0,8 m reicht nicht" }),
    ]);
    expect(raw).not.toContain("thomas");
  });

  it("is withdrawn when the project removes the edge: nothing left to show", async () => {
    okOf(
      await call("human", sandra, "delete_relation", {
        file: S.file,
        section_id: S.id,
        rel: "ausnahme_von",
        target: `${BRANDSCHUTZ}:${T.id}`,
      }),
    );
    expect((await requests(thomas)).items).toEqual([]);
    expect((await lapsedOf(sandra)).items).toEqual([]);
  });
});

describe("four eyes and the way over resolve_contradiction (ADR 0047, points 7 and 8; ADR 0050)", () => {
  it("with four eyes in the rule's bundle, whoever asked does not approve; without, she may", async () => {
    okOf(
      await call("human", both, "request_exception", {
        file: S2.file,
        section_id: S2.id,
        target: `${BRANDSCHUTZ}:${T.id}`,
        note: "Technikraum, Prüfung 2026-11",
      }),
    );
    const [req] = (await requests(both)).items.filter((i) => i.exception === `${PROJEKT_B}:${S2.id}`);
    const args = {
      exception: req!.exception,
      target: req!.target,
      decision: "approve",
      seen_s: req!.s_hash,
      seen_t: req!.t_hash,
    };
    okOf(await call("human", petra, "set_bundle_roles", { bundle: "brandschutz", four_eyes: true }));
    try {
      expect(reason(await call("human", both, "decide_exception", args))).toBe("exception_four_eyes");
    } finally {
      okOf(await call("human", petra, "set_bundle_roles", { bundle: "brandschutz", four_eyes: false }));
    }
    expect(okOf(await call("human", both, "decide_exception", args))["status"]).toBe("approved");
    // Withdrawn again for the next test.
    okOf(
      await call("human", both, "delete_relation", {
        file: S2.file,
        section_id: S2.id,
        rel: "ausnahme_von",
        target: `${BRANDSCHUTZ}:${T.id}`,
      }),
    );
  });

  it("resolving a contradiction across bundles writes request and approval at once", async () => {
    okOf(
      await call("human", both, "set_relation", {
        file: S2.file,
        section_id: S2.id,
        rel: "widerspricht",
        target: `${BRANDSCHUTZ}:${T.id}`,
      }),
    );
    const resolve = {
      file: S2.file,
      section_id: S2.id,
      other: `${BRANDSCHUTZ}:${T.id}`,
      outcome: "exception",
      winner: "this",
      note: "Technikraum",
    };
    okOf(await call("human", both, "resolve_contradiction", resolve));
    expect(await exceptionLine(S2.file, `${BRANDSCHUTZ}:${T.id}`)).toMatch(
      /approval: \{ requested: \{ by: human:test\.sicherheit-b, [^}]+\}, approved: \{ by: human:test\.sicherheit-b, /,
    );
    const mine = (await requests(both)).items.find((i) => i.exception === `${PROJEKT_B}:${S2.id}`);
    expect(mine?.status).toBe("approved");
  });

  // ADR 0050: until 2026-11-27 resolving wrote request and approval by the
  // same person also with four eyes in the rule's bundle, and so got past
  // the check decide_exception makes (`exception_four_eyes`). Both sides:
  // with four eyes the rule holds until someone else approves; without,
  // request and approval come at once, as before.
  it("with four eyes in the rule's bundle, resolving writes only the request, and someone else approves (ADR 0050)", async () => {
    const S3 = await note("projekte/projekt-b", "ausnahme-s3", "Ausnahme S3", "Im Lager genügen 1,0 m.");
    const S4 = await note("projekte/projekt-b", "ausnahme-s4", "Ausnahme S4", "Im Archiv genügen 1,1 m.");
    const target = `${BRANDSCHUTZ}:${T.id}`;
    for (const s of [S3, S4]) {
      okOf(
        await call("human", both, "set_relation", {
          file: s.file,
          section_id: s.id,
          rel: "widerspricht",
          target,
        }),
      );
    }
    const resolve = (s: { file: string; id: string }) =>
      call("human", both, "resolve_contradiction", {
        file: s.file,
        section_id: s.id,
        other: target,
        outcome: "exception",
        winner: "this",
        note: "Lager und Archiv",
      });

    okOf(await call("human", petra, "set_bundle_roles", { bundle: "brandschutz", four_eyes: true }));
    try {
      okOf(await resolve(S3));
      const line = await exceptionLine(S3.file, target);
      expect(line).toMatch(/approval: \{ requested: \{ by: human:test\.sicherheit-b, /);
      expect(line).not.toContain("approved:");
      // Asked for, not approved: the rule holds.
      expect((await atS(both, S3))?.exception?.status).toBe("requested");

      const item = (okOf(await call("human", thomas, "list_exception_requests", {}))["items"] as Request[]).find(
        (i) => i.exception === `${PROJEKT_B}:${S3.id}`,
      );
      expect(item?.status).toBe("requested");
      const args = {
        exception: item!.exception,
        target: item!.target,
        decision: "approve",
        seen_s: item!.s_hash,
        seen_t: item!.t_hash,
      };
      expect(reason(await call("human", both, "decide_exception", args))).toBe("exception_four_eyes");
      expect((await atS(both, S3))?.exception?.status).toBe("requested");
      expect(okOf(await call("human", thomas, "decide_exception", args))["status"]).toBe("approved");
      expect((await atS(both, S3))?.exception?.status).toBe("approved");
    } finally {
      okOf(await call("human", petra, "set_bundle_roles", { bundle: "brandschutz", four_eyes: false }));
    }

    // Without four eyes: request and approval at once, by the same person.
    okOf(await resolve(S4));
    expect(await exceptionLine(S4.file, target)).toMatch(
      /approval: \{ requested: \{ by: human:test\.sicherheit-b, [^}]+\}, approved: \{ by: human:test\.sicherheit-b, /,
    );
    expect((await atS(both, S4))?.exception?.status).toBe("approved");
  });

  // ADR 0050: without a person an exception within a bundle is written
  // without an approval block and holds for good (ADR 0018). With four
  // eyes in the rule's bundle nobody could have approved it: refused.
  // Since ADR 0051 no endpoint calls without a person, so this test calls
  // the operation itself, as a run of the server without a request would
  // (no attribution: no person). The guard stays for such a caller.
  it("without a person, resolving as an exception to a rule in a bundle with four eyes is refused; without four eyes it is written as before (ADR 0050)", async () => {
    const U = await note("brandschutz", "regel-u", "Regel U", "Türen im Fluchtweg sind 0,9 m breit.");
    const target = `${BRANDSCHUTZ}:${T.id}`;
    okOf(
      await call("human", KGI_ALL, "set_relation", {
        file: U.file,
        section_id: U.id,
        rel: "widerspricht",
        target,
      }),
    );
    const resolve = async (): Promise<Result> => {
      try {
        const out = await resolveContradictionOp(
          new BundleFileSystem(root),
          new SystemGit(root),
          { name: "t", email: "t@taflux.test" },
          undefined,
          "human",
          {
            file: U.file,
            section_id: U.id,
            other: target,
            outcome: "exception",
            winner: "this",
            note: "Türen",
          },
        );
        return { structuredContent: out as unknown as Result["structuredContent"] };
      } catch (e) {
        // A refusal arrives as a TafluxError; its reason, as the tool
        // boundary would report it.
        const reason = (e as { detail?: { reason?: string } }).detail?.reason;
        if (!reason) throw e;
        return { isError: true, structuredContent: { error: { reason } } };
      }
    };
    const exceptionAtU = async () =>
      (await text(U.file)).split("\n").find((l) => l.includes("type: ausnahme_von"));
    const before = await text(U.file);

    okOf(await call("human", petra, "set_bundle_roles", { bundle: "brandschutz", four_eyes: true }));
    try {
      expect(reason(await resolve())).toBe("exception_needs_person");
      expect(await text(U.file)).toBe(before);
    } finally {
      okOf(await call("human", petra, "set_bundle_roles", { bundle: "brandschutz", four_eyes: false }));
    }

    okOf(await resolve());
    const line = await exceptionAtU();
    expect(line).toBeDefined();
    expect(line).not.toContain("approval:");
  });
});

describe("no input schema carries an approval: the server writes it alone", () => {
  it("holds for every tool a person or an agent is offered", async () => {
    for (const actor of ["human", "agent"] as const) {
      const c = await connectAs(root, actor, { person: both });
      try {
        const { tools } = await c.client.listTools();
        for (const t of tools) {
          // Enum values «approve»/«reject» of decide_exception are a
          // decision, not an entry; no field may carry an entry.
          expect(JSON.stringify(t.inputSchema), t.name).not.toMatch(
            /"(approval|requested|approved|rejected)"/,
          );
        }
      } finally {
        await c.close();
      }
    }
  });
});
