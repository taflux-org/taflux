import type { Person } from "@taflux/knowledge-store";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pseudonymOf } from "../src/attribution.js";
import { CatalogDirectory } from "../src/directory.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { SystemGit } from "../src/git-adapter.js";
import { testIndexHarness } from "../src/indexer/test-harness.js";
import { type FindDeps, findSectionsOp, overviewOp } from "../src/operations/find-sections.js";
import { type Bundle, connectAs, makeBundle, noteText } from "./helpers.js";

/**
 * «To review» holds what the asker can settle (ADR 0125): what she may
 * confirm, not her own text under the four-eyes principle, and an agent's
 * proposals where she may change. The rest is only counted, and only where
 * she may read. Number and list agree, from the database and from the files
 * when the directory is behind.
 */

const MAX: Person = { id: "max", name: "Max", groups: ["team"] };
const ANNA: Person = { id: "anna", name: "Anna", groups: ["chefs"] };
const GAST: Person = { id: "gast", name: "Gast", groups: [] };

const PROPOSAL = [{ key: "tier" as const, to: "binding", at: "2026-10-01T00:00:00Z" }];
const by = (who: string) => ({
  last_change: { by: who, at: "2026-10-01T00:00:00Z", hash: `sha256:${"0".repeat(64)}` },
});

let bundle: Bundle;
let directory: CatalogDirectory;

/** One note with a waiting section per entry. */
const note = (title: string, sections: Record<string, object>) =>
  noteText({
    title,
    body: Object.keys(sections)
      .map((id) => `## ${title} ${id} {#${id}}\n\nText.`)
      .join("\n\n"),
    sections: Object.entries(sections).map(([id, s]) => ({ id, ...s })),
  });

beforeAll(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/repo.md", "---\ntype: schema\ncompany: Test AG\nadmins: [chefs]\n---\n\n## Repository\n");
  await bundle.write("schema/roles.md", "---\ntype: schema\ngroups:\n  chefs: []\n  team: []\n---\n\n# Roles\n");
  const manifest = (id: string, rest: string) => `bundle_id: ${id}\n${rest}`;
  // Max changes, Anna confirms.
  await bundle.write(
    "getrennt/.taflux.yaml",
    manifest("bnd_aaaa01", "readers: [everyone]\nmaintainers: [team]\nconfirmers: [chefs]\n"),
  );
  await bundle.write(
    "getrennt/a.md",
    note("Getrennt", { "sec-a00001": {}, "sec-a00002": { proposed_changes: PROPOSAL } }),
  );
  // Max does both, but not for his own text.
  await bundle.write(
    "vier/.taflux.yaml",
    manifest("bnd_aaaa02", "readers: [everyone]\nmaintainers: [team]\nfour_eyes: true\n"),
  );
  await bundle.write(
    "vier/b.md",
    note("Vier", {
      "sec-b00001": by("human:max"),
      "sec-b00002": by(pseudonymOf("human:max")),
      "sec-b00003": by("human:anna"),
      "sec-b00004": {},
    }),
  );
  // Written by hand against the rule: Max has both roles and may not read.
  await bundle.write(
    "zu/.taflux.yaml",
    manifest("bnd_aaaa03", "readers: [chefs]\nmaintainers: [team]\nconfirmers: [team]\n"),
  );
  await bundle.write("zu/c.md", note("Zu", { "sec-c00001": {}, "sec-c00002": { proposed_changes: PROPOSAL } }));
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "review"]);
  // The index service starts with the first server.
  const { client, close } = await connectAs(bundle.root, "human", { person: MAX });
  await client.callTool({ name: "directory_overview", arguments: {} });
  await close();
  await testIndexHarness()!.settled(bundle.root);
  directory = new CatalogDirectory(
    testIndexHarness()!.databaseUrlFor(bundle.root, "default"),
    new SystemGit(bundle.root),
  );
}, 120_000);
afterAll(async () => {
  await directory.close();
  await bundle.cleanup();
});

const deps = (who: Person): FindDeps => ({ fs: new BundleFileSystem(bundle.root), directory, who });
const FOLDERS = { folder: ["getrennt", "vier", "zu"] };

async function list(who: Person, mine: boolean, filters: Record<string, string[]> = FOLDERS) {
  const r = await findSectionsOp(deps(who), { view: "review", filters, ...(mine ? { mine } : {}) });
  return { ids: r.rows.map((x) => x.id).sort(), total: r.total, others: r.others, behind: r.behind === true };
}

/** What holds whether the rows come from the database or from the files. */
async function rules(behind: boolean): Promise<void> {
  const max = await list(MAX, true);
  expect(max.behind).toBe(behind);
  expect(max.ids).toEqual(["sec-a00002", "sec-b00003", "sec-b00004"]);
  expect([max.total, max.others]).toEqual([3, 3]);

  const anna = await list(ANNA, true);
  expect(anna.ids).toEqual(["sec-a00001", "sec-a00002"]);
  // She reads «zu» but has no role there.
  expect([anna.total, anna.others]).toEqual([2, 6]);

  // Nobody's task: the list is empty and still says how many wait for others.
  const gast = await list(GAST, true);
  expect([gast.ids, gast.total, gast.others]).toEqual([[], 0, 6]);
}

describe("«To review» holds what the asker can settle (ADR 0125)", () => {
  it("by role, four eyes and proposals; the rest is counted", () => rules(false));

  it("a role in a bundle she may not read gives nothing, not even a number", async () => {
    for (const mine of [true, false]) {
      const max = await list(MAX, mine, { folder: ["zu"] });
      expect([max.ids, max.total, max.others ?? 0], String(mine)).toEqual([[], 0, 0]);
    }
  });

  it("without `mine` everything readable, as before, and no second number", async () => {
    const max = await list(MAX, false);
    expect([max.total, max.others]).toEqual([6, undefined]);
  });

  it("the filters hold for both numbers", async () => {
    const max = await list(MAX, true, { folder: ["vier"] });
    expect([max.total, max.others]).toEqual([2, 2]);
    const asked = await list(MAX, true, { ...FOLDERS, reason: ["asked"] });
    expect([asked.ids, asked.others]).toEqual([["sec-a00002"], 0]);
  });

  it("past the end the numbers stay", async () => {
    const r = await findSectionsOp(deps(MAX), { view: "review", filters: FOLDERS, mine: true, offset: 50 });
    expect([r.rows.length, r.total, r.others]).toEqual([0, 3, 3]);
  });

  it("the number beside the view is that of the unfiltered list", async () => {
    for (const who of [MAX, ANNA, GAST]) {
      const o = await overviewOp(deps(who), {});
      const l = await findSectionsOp(deps(who), { view: "review", mine: true });
      expect([o.review.waiting, o.review.others], who.id).toEqual([l.total, l.others]);
    }
  });

  it("the same while the directory is behind, for a changed file too", async () => {
    // By hand, past the index service: b.md is read from disk.
    await bundle.write("vier/b.md", `${(await bundle.read("vier/b.md")).trimEnd()}\n\nNachtrag.\n`);
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "by hand"]);
    await rules(true);
    for (const who of [MAX, ANNA, GAST]) {
      const o = await overviewOp(deps(who), {});
      const l = await findSectionsOp(deps(who), { view: "review", mine: true });
      expect([o.review.waiting, o.review.others], who.id).toEqual([l.total, l.others]);
    }
  });
});
