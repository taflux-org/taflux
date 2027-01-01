import { execSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Person } from "@taflux/knowledge-store";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { supersedeNoteOp } from "../src/operations/supersede-note.js";
import { buildServer } from "../src/server.js";
import { copyPreparedRepo, KGI_ALL } from "./helpers.js";

/**
 * Superseding a note by a copy:
 * where a move is refused because readers of notes pointing at it could not
 * follow into the destination, the note is created anew there and the old
 * one kept, in one commit — with a successor pointer, or as a placeholder
 * without content when the destination has narrower reader groups.
 *
 * Against the demo tree «Ingenieurbüro» (built once per run,
 * kgi-tree.global-setup.ts):
 *  - `normen` and `brandschutz` are read by everyone; `projekte/projekt-a`
 *    and `projekte/projekt-c` by their project; `personal`
 *    (geschaeftsleitung) is narrower than all.
 *  - project B's escape route contradicts the escape-route rule in
 *    `brandschutz`.
 *
 * Added once in beforeAll and copied for each test: a second section «Messung» in the escape-route norm
 * with an agent's proposed edge to the first; edges from projects A and C
 * to the norm and a link from A; a second section and an owner in
 * project B's note.
 */

const EXAMPLE = inject("kgiTree");
/** The escape-route norm: referenced from A, C and `brandschutz`. */
const REISEN = "normen/fluchtwege-norm.md";
const LANGE = "sec-9581";
/** Project B's escape route: contradicts the rule in `brandschutz`. */
// Renamed in beforeAll: `brandschutz` has a `fluchtwege.md` already, and
// superseding never overwrites a note.
const INTERN = "projekte/projekt-b/fluchtweg-2ug.md";
const INTERN_BAHN = "sec-18d2";
/** Project A's state: an edge and a link to the norm. */
const KUNDE = "projekte/projekt-a/stand.md";
/** Project C's state: an edge to the norm; C does not include brandschutz. */
const PROJ_C = "projekte/projekt-c/stand.md";
const RULE = "brandschutz/fluchtwege.md";
const NORMEN = "bnd_1c0002";
const BRANDSCHUTZ = "bnd_1c0004";

let root: string;
let prepared: string;
let MESSUNG = "";
let INTERN_TAGE = "";
const read = (file: string) => readFileSync(join(root, file), "utf8");
const head = () => execSync("git rev-parse HEAD", { cwd: root, encoding: "utf8" }).trim();
const commits = () => Number(execSync("git rev-list --count HEAD", { cwd: root, encoding: "utf8" }));

type Call = (
  name: string,
  args: Record<string, unknown>,
) => Promise<{
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
}>;

async function endpoint(actor: "human" | "agent", person: Person): Promise<{ call: Call; close: () => Promise<void> }> {
  const server = buildServer({
    bundleRoot: root,
    author: { name: "t", email: "t@t" },
    actor,
    currentPerson: () => person,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(st), c.connect(ct)]);
  return {
    call: async (name, args) =>
      (await c.callTool({ name, arguments: args })) as {
        isError?: boolean;
        structuredContent?: Record<string, unknown>;
      },
    close: async () => {
      await c.close();
      await server.close();
    },
  };
}

/** A person who reads, changes and confirms everywhere in the demo. */
const human = () => endpoint("human", KGI_ALL);

const ok = (r: { isError?: boolean; structuredContent?: unknown }) =>
  expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();

beforeAll(async () => {
  prepared = mkdtempSync(join(tmpdir(), "taflux-supersede-prepared-"));
  root = prepared;
  cpSync(EXAMPLE, root, { recursive: true });
  execSync("git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init", { cwd: root });
  execSync(
    "git mv projekte/projekt-b/fluchtwege.md projekte/projekt-b/fluchtweg-2ug.md && git -c user.name=t -c user.email=t@t commit -qm rename",
    { cwd: root },
  );
  const h = await human();
  ok(await h.call("rebuild_derived", {}));
  // A second section in the norm, and an agent's proposed edge between the
  // two, with a note (the edge within the note).
  const messung = await h.call("create_section", {
    file: REISEN,
    after: LANGE,
    title: "Messung",
    body: "Gemessen wird entlang der Gehlinie.",
    type: "guideline",
  });
  ok(messung);
  MESSUNG = messung.structuredContent!.section_id as string;
  const agent = await endpoint("agent", KGI_ALL);
  ok(
    await agent.call("set_relation", {
      file: REISEN,
      section_id: MESSUNG,
      rel: "betrifft",
      target: LANGE,
      note: "Die Messregel gilt für jede Länge.",
    }),
  );
  await agent.close();
  // Project A: an edge and a link to the norm. Project C: an edge.
  ok(
    await h.call("set_relation", {
      file: KUNDE,
      section_id: "sec-62ed",
      rel: "betrifft",
      target: `taflux://${NORMEN}/${LANGE}`,
    }),
  );
  const stand = await h.call("read_note", { file: KUNDE });
  const text = (stand.structuredContent!.sections as { id: string; body: string }[]).find((s) => s.id === "sec-62ed");
  ok(
    await h.call("write_section", {
      file: KUNDE,
      section_id: "sec-62ed",
      body: `${text!.body.trim()} Siehe [Fluchtwegnorm](taflux://${NORMEN}/${LANGE}).`,
    }),
  );
  ok(
    await h.call("set_relation", {
      file: PROJ_C,
      section_id: "sec-9e2c",
      rel: "betrifft",
      target: `taflux://${NORMEN}/${LANGE}`,
    }),
  );
  // Project B: a second section, and an owner for the file.
  const tage = await h.call("create_section", {
    file: INTERN,
    after: INTERN_BAHN,
    title: "Ausgänge",
    body: "Das 2. UG hat zwei Ausgänge ins Freie.",
    type: "guideline",
  });
  ok(tage);
  INTERN_TAGE = tage.structuredContent!.section_id as string;
  ok(
    await h.call("set_file_defaults", {
      file: INTERN,
      defaults: { owner: "bauleitung" },
    }),
  );
  await h.close();
}, 180_000);
afterAll(() => {
  rmSync(prepared, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "taflux-supersede-"));
  await copyPreparedRepo(prepared, root);
});
afterEach(() => {
  rmSync(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
});

type Map_ = { from: string; to: string }[];
const newIdOf = (res: { structuredContent?: Record<string, unknown> }, old: string) =>
  (res.structuredContent!.sections as Map_).find((x) => x.from === old)!.to;

describe("supersede_note: the destination has narrower reader groups", () => {
  it("dry run: says «placeholder», what moves and what stays — and writes nothing", async () => {
    const h = await human();
    const was = head();
    const res = await h.call("supersede_note", {
      from: REISEN,
      to: "personal",
      dry_run: true,
    });
    ok(res);
    const r = res.structuredContent!;
    expect(r.mode).toBe("placeholder");
    expect(r.to).toBe("personal/fluchtwege-norm.md");
    // Every referring bundle is wider than `personal`: every reference stays
    // with the old note.
    expect(r.retargeted).toBe(0);
    const kept = (r.kept as string[]).join(" ");
    expect(kept).toContain(RULE);
    expect(kept).toContain(KUNDE);
    expect(kept).toContain(PROJ_C);
    expect(head()).toBe(was);
    expect(existsSync(join(root, "personal/fluchtwege-norm.md"))).toBe(false);
    await h.close();
  }, 30_000);

  it("copies the note with new ids, leaves a placeholder without content, in one commit", async () => {
    const h = await human();
    const before = commits();
    const res = await h.call("supersede_note", {
      from: REISEN,
      to: "personal",
      placeholder: {
        title: "In geschützten Bereich verlegt",
        text: "Dieser Inhalt liegt jetzt in einem Bundle mit kleinerem Leserkreis.",
      },
    });
    ok(res);
    expect(commits()).toBe(before + 1);
    const copy = read("personal/fluchtwege-norm.md");
    const lange = newIdOf(res, LANGE);
    expect(lange).not.toBe(LANGE);
    // The text and the titles, under the new ids.
    expect(copy).toContain(`## Fluchtweglänge {#${lange}}`);
    expect(copy).toContain("Gemessen wird entlang der Gehlinie.");
    // The edge within the note follows its target's copy.
    expect(copy).toContain(`to: ${lange}, state: proposed, note: Die Messregel gilt für jede Länge.`);
    // No confirmation is copied.
    expect(copy).not.toMatch(/verified: \[/);

    // The old note: ids kept, nothing of the content left in the tree —
    // neither title, text, nor an edge note.
    const old = read(REISEN);
    expect(old).toContain(`{#${LANGE}}`);
    expect(old).not.toContain("Gehlinie");
    expect(old).not.toContain("Fluchtweglänge");
    expect(old).not.toContain("Messregel");
    expect(old).toContain("In geschützten Bereich verlegt");
    expect(old).toMatch(new RegExp(`id: ${LANGE}, [^\\n]*validity: retired, retention: history`));
    // No pointer to where it went: that alone would tell the wider bundle.
    expect(old).not.toContain("superseded_by");
    expect(old).not.toContain("bnd_");
    // References stay with the placeholder, unchanged.
    expect(read(RULE)).toContain(`to: taflux://${NORMEN}/${LANGE}`);
    expect(read(KUNDE)).toContain(`to: taflux://${NORMEN}/${LANGE}`);
    await h.close();
  }, 30_000);

  // An outgoing edge whose far end not every reader of the destination
  // can read leads away from the copy and says nothing about where the note
  // went, so it comes along like any edge (ADR 0017).
  it("outgoing edges come along even where not every reader of the destination may read the far end", async () => {
    const h = await human();
    const res = await h.call("supersede_note", {
      from: "projekte/projekt-c/lueftung.md",
      to: "personal",
    });
    ok(res);
    expect(res.structuredContent!.mode).toBe("placeholder");
    expect(res.structuredContent!.edges_dropped).toEqual([]);
    expect(read(res.structuredContent!.to as string)).toContain("type: gilt_nur_mit, to: taflux://bnd_1c00d1/sec-513b");
    await h.close();
  }, 30_000);

  it("a move there is refused; after superseding, project A's link keeps the old address", async () => {
    const h = await human();
    const move = await h.call("file_note", { from: REISEN, to: "personal" });
    expect(move.isError).toBe(true);
    expect(JSON.stringify(move)).toContain(KUNDE);

    const res = await h.call("supersede_note", {
      from: REISEN,
      to: "personal",
      placeholder: {
        title: "In geschützten Bereich verlegt",
        text: "Dieser Inhalt wurde in ein Bundle mit kleinerem Leserkreis verlegt.",
      },
    });
    ok(res);
    expect(res.structuredContent!.mode).toBe("placeholder");
    // Project A's readers may not all read `personal`: its link keeps the
    // old address, which now holds the placeholder.
    expect(read(KUNDE)).toContain(`](taflux://${NORMEN}/${LANGE})`);
    await h.close();
  }, 30_000);
});

describe("supersede_note: nobody loses access", () => {
  it("the old sections become superseded and point at their successors; outgoing edges come along", async () => {
    const h = await human();
    // Project B (projekt-b) → brandschutz (everyone): wider.
    const res = await h.call("supersede_note", {
      from: INTERN,
      to: "brandschutz",
    });
    ok(res);
    expect(res.structuredContent!.mode).toBe("superseded");
    const bahn = newIdOf(res, INTERN_BAHN);
    const old = read(INTERN);
    // Text stays (the destination is read by everyone who read it here).
    expect(old).toContain("Sprinkler");
    expect(old).toMatch(
      new RegExp(
        `id: ${INTERN_BAHN}, [^\\n]*validity: superseded, superseded_by: taflux://${BRANDSCHUTZ}/${bahn}, retention: history`,
      ),
    );
    const copy = read(res.structuredContent!.to as string);
    // The contradiction into brandschutz comes along.
    expect(copy).toContain(`id: ${bahn}`);
    expect(copy).toMatch(new RegExp(`type: widerspricht, to: taflux://${BRANDSCHUTZ}/sec-99d2`));
    // «supersedes» back to the old note in projekt-b, though not every
    // reader of brandschutz may read projekt-b: it leads away from the copy
    // and says nothing about where the note went; whoever may not read
    // projekt-b sees that there is an edge, not where (ADR 0017).
    expect(res.structuredContent!.supersedes_edge).toBe(true);
    expect(copy).toMatch(new RegExp(`type: ersetzt, to: taflux://bnd_1c00b1/${INTERN_BAHN}`));
    expect(res.structuredContent!.edges_dropped).toEqual([]);
    // The file defaults go with the note.
    expect(copy).toContain("defaults: { owner: bauleitung }");
    await h.close();
  }, 30_000);

  // Both bundles are read by everyone (ADR 0017), so the move goes through,
  // and superseding gives a
  // pointer; every reference follows, project C's too.
  it("normen → brandschutz, both read by everyone: superseded with pointer; every reference follows", async () => {
    const h = await human();
    const res = await h.call("supersede_note", {
      from: REISEN,
      to: "brandschutz",
    });
    ok(res);
    expect(res.structuredContent!.mode).toBe("superseded");
    const lange = newIdOf(res, LANGE);
    const old = read(REISEN);
    expect(old).toContain("Gemessen wird entlang der Gehlinie.");
    expect(old).toMatch(
      new RegExp(
        `id: ${LANGE}, [^\\n]*validity: superseded, superseded_by: taflux://${BRANDSCHUTZ}/${lange}, retention: history`,
      ),
    );
    expect(read(KUNDE)).toContain(`to: taflux://${BRANDSCHUTZ}/${lange}`);
    expect(read(KUNDE)).toContain(`[Fluchtwegnorm](taflux://${BRANDSCHUTZ}/${lange})`);
    expect(read(RULE)).toContain(lange);
    expect(read(RULE)).not.toContain(`taflux://${NORMEN}/${LANGE}`);
    expect(read(PROJ_C)).toContain(`to: taflux://${BRANDSCHUTZ}/${lange}`);
    expect(res.structuredContent!.kept).toEqual([]);
    expect(res.structuredContent!.supersedes_edge).toBe(true);
    await h.close();
  }, 30_000);

  it("a move from normen to brandschutz goes through now (ADR 0017)", async () => {
    const h = await human();
    const move = await h.call("file_note", { from: REISEN, to: "brandschutz" });
    ok(move);
    expect(read(PROJ_C)).toContain(`to: taflux://${BRANDSCHUTZ}/${LANGE}`);
    await h.close();
  }, 30_000);
});

describe("supersede_note and confirm", () => {
  it("confirms each new section through confirm_section, with the level seen; a carried-over contradiction stays unconfirmed and is named", async () => {
    const h = await human();
    const res = await h.call("supersede_note", {
      from: INTERN,
      to: "brandschutz",
      confirm: true,
      seen: { [INTERN_TAGE]: "internal" },
    });
    ok(res);
    const tage = newIdOf(res, INTERN_TAGE);
    const bahn = newIdOf(res, INTERN_BAHN);
    expect(res.structuredContent!.confirmed).toEqual([tage]);
    const not = res.structuredContent!.not_confirmed as {
      section: string;
      reason: string;
    }[];
    expect(not.map((x) => x.section)).toEqual([bahn]);
    expect(not[0]!.reason).toBe("contradiction_open");
    const copy = read(res.structuredContent!.to as string);
    // Confirmed by the signed-in person (ADR 0014; was the operator).
    expect(copy).toMatch(
      new RegExp(`id: ${tage}, [^\\n]*classification_confirmed_at: \\S+[^\\n]*verified: \\[\\{ by: human:test.alle,`),
    );
    await h.close();
  }, 30_000);
});

describe("supersede_note refuses", () => {
  it("text in quarantine: copying it would release it without the decision", async () => {
    // A section laid down by hand, then taken in: it starts quarantined.
    appendFileSync(join(root, "it/ablage.md"), "\n## Von Hand\n\nNiemand hat das gelesen.\n");
    execSync("git -c user.name=t -c user.email=t@t commit -qam hand", {
      cwd: root,
    });
    const h = await human();
    ok(await h.call("adopt_unaddressed_sections", { file: "it/ablage.md" }));
    const was = head();
    const res = await h.call("supersede_note", {
      from: "it/ablage.md",
      to: "grundlagen",
    });
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res)).toContain("supersede_quarantined");
    expect(head()).toBe(was);
    await h.close();
  }, 30_000);

  it("an agent: choosing reader groups is a person's decision (and the tool is not offered)", async () => {
    await expect(
      supersedeNoteOp(
        new BundleFileSystem(root),
        { commit: async () => "x" } as never,
        { name: "t", email: "t@t" },
        undefined,
        "agent",
        { from: REISEN, to: "brandschutz" },
      ),
    ).rejects.toThrow(/human/);
    const asker = KGI_ALL;
    const server = buildServer({
      currentPerson: () => asker,
      bundleRoot: root,
      author: { name: "t", email: "t@t" },
      actor: "agent",
    });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const c = new Client({ name: "t", version: "0" });
    await Promise.all([server.connect(st), c.connect(ct)]);
    const tools = (await c.listTools()).tools.map((t) => t.name);
    expect(tools).not.toContain("supersede_note");
    await c.close();
    await server.close();
  });

  it("a placeholder line with Markdown structure", async () => {
    const h = await human();
    const res = await h.call("supersede_note", {
      from: REISEN,
      to: "brandschutz",
      placeholder: { title: "# Neu", text: "x" },
    });
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res)).toContain("supersede_placeholder_invalid");
    await h.close();
  }, 30_000);
});
