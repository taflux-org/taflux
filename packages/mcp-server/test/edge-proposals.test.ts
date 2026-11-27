import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Person } from "@taflux/knowledge-store";

import { connectAs, copyKgiRepo, KGI_ALL } from "./helpers.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { loadBundleMap } from "../src/bundle-registry.js";
import { CatalogDirectory } from "../src/directory.js";
import { SystemGit } from "../src/git-adapter.js";
import { testIndexHarness } from "../src/indexer/test-harness.js";
import { listEdgeProposalsOp } from "../src/operations/edge-proposals.js";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";

/**
 * The open edges a person may decide, and deciding them
 * (docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-88b88e0, C5 and
 * `settle_relation`, decided 2026-11-26).
 *
 * Until then a proposed edge on a confirmed section stood in no list, and
 * the button «Verknüpfung bestätigen» called set_relation, which needs the
 * role maintainer and reopened both ends: a person who may confirm but not
 * change was refused, and one who could sent two unchanged sections back
 * for review.
 *
 * Set up once, in the demo «Ingenieurbüro»:
 *  - T and U, two rules in `brandschutz` (everyone reads it; sicherheit
 *    maintains and confirms, geschaeftsleitung only confirms);
 *  - S, a section in Projekt B (only projekt-b reads it);
 *  - an agent's proposals T → U (P1) and T → S (P3), «verfeinert», and
 *    S → T (P2), «betrifft»; and a removal wish on the confirmed edge
 *    U → T (R, «betrifft»).
 *
 * Since 2026-11-27 (ADR 0048, point 3) a proposal without a role (P2) is
 * not listed: it only widens the search and is decided under
 * «Zusammenhang». Until then P2 stood in the list too; the edges with a
 * role took over its statements. A removal wish is listed for every
 * class.
 *  - T confirmed by Martin Graf: P1 and P3 stay proposals (U unconfirmed,
 *    S unreadable for him).
 *
 * Martin Graf (geschaeftsleitung) may confirm in brandschutz but not
 * change there, and reads nothing of Projekt B. «Both» (sicherheit and
 * projekt-b) may confirm in both bundles. Sandra Huber (projekt-a,
 * projekt-b) may confirm in Projekt B only.
 *
 * The tests run in this order; the last ones change the edges.
 */

const personOf = (id: keyof typeof KGI_PEOPLE): Person => ({
  id,
  name: KGI_PEOPLE[id]!.name,
  groups: [...KGI_PEOPLE[id]!.groups],
});
const martin = personOf("martin.graf");
const sandra = personOf("sandra.huber");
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
type Item = {
  file: string;
  section_id: string;
  title: string;
  rel: string;
  target: string;
  state: string;
  target_file: string;
  target_section_id: string;
  target_title: string;
};

let dir: string;
let root: string;
let T = { file: "", id: "" };
let U = { file: "", id: "" };
let S = { file: "", id: "" };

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

async function note(bundle: string, name: string, title: string): Promise<{ file: string; id: string }> {
  const made = okOf(
    await call("human", KGI_ALL, "create_section", {
      file: `${name}.md`,
      target_bundle: bundle,
      note_title: title,
      title,
      body: `${title}: Text für den Test.`,
      type: "guideline",
      classification: "internal",
    }),
  );
  const filed = okOf(await call("human", KGI_ALL, "file_note", { from: made["file"], to: bundle }));
  return { file: filed["to"] as string, id: made["section_id"] as string };
}

async function list(person: Person, args: Record<string, unknown> = {}): Promise<{ items: Item[]; total: number }> {
  const r = okOf(await call("human", person, "list_edge_proposals", args));
  return { items: r["items"] as Item[], total: r["total"] as number };
}

/**
 * `owner-section → target-section` of each item between T, U and S, for
 * comparing. The demo has open proposals of its own; they are left out
 * here and counted in `base`.
 */
const pairs = (items: Item[]): string[] => {
  const ours = new Set([T.id, U.id, S.id]);
  return items
    .filter((i) => ours.has(i.section_id) && ours.has(i.target_section_id))
    .map((i) => `${i.section_id}→${i.target_section_id}:${i.state}`)
    .sort();
};
/** How many open edges of the demo each person may decide, before the set-up. */
const base = { martin: 0, both: 0, sandra: 0 };

async function edgeState(file: string, to: string): Promise<string | undefined> {
  const text = await readFile(join(root, file), "utf8");
  return new RegExp(`to: ${to}, state: (\\w+)`).exec(text)?.[1];
}

async function trustOf(person: Person, x: { file: string; id: string }): Promise<string> {
  const r = okOf(await call("human", person, "read_section", { file: x.file, section_id: x.id }));
  return (r["derived"] as { trust: string }).trust;
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "taflux-edge-proposals-"));
  root = join(dir, "repo");
  await copyKgiRepo(root);
  base.martin = (await list(martin)).total;
  base.both = (await list(both)).total;
  base.sandra = (await list(sandra)).total;
  T = await note("brandschutz", "regel-t", "Regel T");
  U = await note("brandschutz", "regel-u", "Regel U");
  S = await note("projekte/projekt-b", "abschnitt-s", "Abschnitt S");
  // R: confirmed by a person (set, then settled: ADR 0048, point 2), then
  // an agent asks to remove it.
  okOf(
    await call("human", KGI_ALL, "set_relation", {
      file: U.file,
      section_id: U.id,
      rel: "betrifft",
      target: `${BRANDSCHUTZ}:${T.id}`,
    }),
  );
  okOf(
    await call("human", KGI_ALL, "settle_relation", {
      file: U.file,
      section_id: U.id,
      rel: "betrifft",
      target: `${BRANDSCHUTZ}:${T.id}`,
      decision: "confirm",
    }),
  );
  okOf(
    await call("agent", both, "delete_relation", {
      file: U.file,
      section_id: U.id,
      rel: "betrifft",
      target: `${BRANDSCHUTZ}:${T.id}`,
    }),
  );
  expect(await edgeState(U.file, `${BRANDSCHUTZ}:${T.id}`)).toBe("removed");
  for (const [from, to, rel] of [
    [T, `${BRANDSCHUTZ}:${U.id}`, "verfeinert"],
    [T, `${PROJEKT_B}:${S.id}`, "verfeinert"],
    [S, `${BRANDSCHUTZ}:${T.id}`, "betrifft"],
  ] as const) {
    okOf(
      await call("agent", both, "set_relation", {
        file: from.file,
        section_id: from.id,
        rel,
        target: to,
        note: "Für den Test.",
      }),
    );
  }
  okOf(
    await call("human", martin, "confirm_section", {
      file: T.file,
      section_id: T.id,
      seen_classification: "internal",
    }),
  );
  expect(await edgeState(T.file, `${BRANDSCHUTZ}:${U.id}`)).toBe("proposed");
  expect(await edgeState(T.file, `${PROJEKT_B}:${S.id}`)).toBe("proposed");
  expect(await trustOf(martin, T)).toBe("confirmed");
}, 240_000);

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("list_edge_proposals shows the open edges a person may decide, and no other (C5)", () => {
  it("names to Martin the two edges in brandschutz he sees whole, and nothing of Projekt B", async () => {
    const r = await call("human", martin, "list_edge_proposals", {});
    const { items, total } = okOf(r) as { items: Item[]; total: number };
    expect(pairs(items)).toEqual(
      [`${T.id}→${U.id}:proposed`, `${U.id}→${T.id}:removed`].sort(),
    );
    expect(total).toBe(base.martin + 2);
    const p1 = items.find((i) => i.target_section_id === U.id)!;
    expect(p1).toMatchObject({
      file: T.file,
      title: "Regel T",
      rel: "verfeinert",
      target: `${BRANDSCHUTZ}:${U.id}`,
      target_file: U.file,
      target_title: "Regel U",
    });
    // T → S (far end unreadable) and S → T (owner unreadable): neither
    // named nor counted.
    const text = JSON.stringify(r);
    expect(text).not.toContain(S.id);
    expect(text).not.toContain("Abschnitt S");
    expect(text).not.toContain(S.file);
  });

  it("names the three with a role or a removal wish to whoever may confirm in both bundles; none without a role (ADR 0048)", async () => {
    const all = await list(both);
    expect(pairs(all.items)).toEqual(
      [
        `${T.id}→${U.id}:proposed`,
        `${T.id}→${S.id}:proposed`,
        `${U.id}→${T.id}:removed`,
      ].sort(),
    );
    expect(all.total).toBe(base.both + 3);
    // P2 (S → T, «betrifft») is Sandra's to decide, but has no role: not
    // listed. Sandra reads brandschutz but may not confirm there.
    expect((await list(sandra)).total).toBe(base.sandra);
    expect(pairs((await list(sandra)).items)).toEqual([]);
  });

  it("gives one page with the total of all", async () => {
    const all = (await list(both)).items;
    const page = await list(both, { limit: 2, offset: 1 });
    expect(page.total).toBe(base.both + 3);
    expect(page.items).toEqual(all.slice(1, 3));
  });

  it("gives the same from the directory as from reading every file, and reads fewer files", async () => {
    await testIndexHarness()!.settled(root);
    const url = testIndexHarness()!.databaseUrlFor(root, "local");
    const directory = new CatalogDirectory(url, new SystemGit(root));
    const inner = new BundleFileSystem(root);
    const map = await loadBundleMap(inner);
    const readable = [...map.all().map((b) => b.bundle_id), ""];
    const opened = new Set<string>();
    const counting = {
      readFile: (p: string) => {
        opened.add(p);
        return inner.readFile(p);
      },
      writeFile: (p: string, c: string) => inner.writeFile(p, c),
      listFiles: (g: string) => inner.listFiles(g),
    };
    try {
      // Without sign-in: no roles, reading suffices (ADR 0014, point 7).
      const old = await listEdgeProposalsOp(inner, "human", { readable });
      const now = await listEdgeProposalsOp(counting, "human", { readable }, { directory });
      expect(now).toEqual(old);
      expect(pairs(now.items)).toContain(`${T.id}→${U.id}:proposed`);
      const knowledge = (await inner.listFiles(".")).filter((f) => f.endsWith(".md"));
      expect(opened.size).toBeLessThan(knowledge.length / 2);
    } finally {
      await directory.close();
    }
  });

  it("is not a tool for agents", async () => {
    const r = await call("agent", both, "list_edge_proposals", {});
    expect(r.isError).toBe(true);
  });
});

describe("settle_relation: whoever may confirm decides an open edge, and nothing else (C4, C5)", () => {
  it("refuses a person who may not confirm at the owner, and an agent; the file stays as it was", async () => {
    const before = await readFile(join(root, T.file), "utf8");
    const args = {
      file: T.file,
      section_id: T.id,
      rel: "verfeinert",
      target: `${BRANDSCHUTZ}:${U.id}`,
      decision: "confirm",
    };
    const r = await call("human", sandra, "settle_relation", args);
    expect(r.isError).toBe(true);
    expect(r.structuredContent?.error?.reason).toBe("role_missing_confirmer");
    expect((await call("agent", both, "settle_relation", args)).isError).toBe(true);
    expect(await readFile(join(root, T.file), "utf8")).toBe(before);
  });

  it("refuses Martin the edge into Projekt B and names nothing of it", async () => {
    const before = await readFile(join(root, T.file), "utf8");
    const r = await call("human", martin, "settle_relation", {
      file: T.file,
      section_id: T.id,
      rel: "verfeinert",
      target: `${PROJEKT_B}:${S.id}`,
      decision: "confirm",
    });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r)).not.toContain("Abschnitt S");
    expect(await readFile(join(root, T.file), "utf8")).toBe(before);
  });

  it("lets Martin, who may confirm but not change, confirm P1: only T's file is written, T stays confirmed", async () => {
    const uBefore = await readFile(join(root, U.file), "utf8");
    okOf(
      await call("human", martin, "settle_relation", {
        file: T.file,
        section_id: T.id,
        rel: "verfeinert",
        target: `${BRANDSCHUTZ}:${U.id}`,
        decision: "confirm",
      }),
    );
    expect(await edgeState(T.file, `${BRANDSCHUTZ}:${U.id}`)).toBe("confirmed");
    // No section reopened: T confirmed as before, U's file not touched.
    expect(await trustOf(martin, T)).toBe("confirmed");
    expect(await readFile(join(root, U.file), "utf8")).toBe(uBefore);
    // The edge left the list; the removal wish waits on.
    expect(pairs((await list(martin)).items)).toEqual([`${U.id}→${T.id}:removed`]);
  });

  it("refuses a confirmed edge (edge_not_open): what holds is changed with the maintainer's tools", async () => {
    const r = await call("human", martin, "settle_relation", {
      file: T.file,
      section_id: T.id,
      rel: "verfeinert",
      target: `${BRANDSCHUTZ}:${U.id}`,
      decision: "reject",
    });
    expect(r.isError).toBe(true);
    expect(r.structuredContent?.error?.reason).toBe("edge_not_open");
    expect(await edgeState(T.file, `${BRANDSCHUTZ}:${U.id}`)).toBe("confirmed");
  });

  it("grants the removal wish when Martin rejects it, and drops a proposal Sandra rejects", async () => {
    const tBefore = await readFile(join(root, T.file), "utf8");
    okOf(
      await call("human", martin, "settle_relation", {
        file: U.file,
        section_id: U.id,
        rel: "betrifft",
        target: `${BRANDSCHUTZ}:${T.id}`,
        decision: "reject",
      }),
    );
    expect(await edgeState(U.file, `${BRANDSCHUTZ}:${T.id}`)).toBeUndefined();
    expect(await readFile(join(root, T.file), "utf8")).toBe(tBefore);
    okOf(
      await call("human", sandra, "settle_relation", {
        file: S.file,
        section_id: S.id,
        rel: "betrifft",
        target: `${BRANDSCHUTZ}:${T.id}`,
        decision: "reject",
      }),
    );
    expect(await edgeState(S.file, `${BRANDSCHUTZ}:${T.id}`)).toBeUndefined();
    expect((await list(martin)).total).toBe(base.martin);
    expect(pairs((await list(both)).items)).toEqual([`${T.id}→${S.id}:proposed`]);
  });
});
