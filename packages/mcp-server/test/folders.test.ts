import { existsSync } from "node:fs";
import { join } from "node:path";

import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { parseEdgeSuggestionPolicy, type Person } from "@taflux/knowledge-store";

import { makeBundle, connectAs, noteText, type Bundle } from "./helpers.js";

/**
 * Managing folders and bundles (ADR 0088,
 * docs/entwurf/ordner-verwalten.md#tfx-ba1c180): `move_notes` moves notes
 * within one bundle, all or nothing, in one commit; `rename_bundle_folder`
 * gives a bundle a new path and keeps its id; `delete_bundle` deletes an
 * empty one. Two persons, so each rule is seen from both sides: Max may
 * change notes (maintainer) and is no admin; Anna is admin and no
 * maintainer.
 */

type Res = {
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  content: { text: string }[];
};

const MAX: Person = { id: "max", name: "Max", groups: ["team"] };
const ANNA: Person = { id: "anna", name: "Anna", groups: ["chefs"] };

const REPO = `---\ntype: schema\ncompany: Test AG\nadmins: [chefs]\n---\n\n## Repository\n`;
const ROLES = `---\ntype: schema\ngroups:\n  chefs: []\n  team: []\n---\n\n# Roles\n`;

const note = (title: string, id: string, body: string, extra: { proposed_location?: string } = {}) =>
  noteText({ title, body: `## ${title} {#${id}}\n\n${body}`, sections: [{ id }], ...extra });

let bundle: Bundle;
const ids: Record<string, string> = {};

async function call(who: Person, name: string, args: Record<string, unknown>): Promise<Res> {
  const { client, close } = await connectAs(bundle.root, "human", { person: who });
  try {
    return (await client.callTool({ name, arguments: args })) as Res;
  } finally {
    await close();
  }
}
const reasonOf = (res: Res): unknown =>
  (res.structuredContent?.["error"] as { reason?: string } | undefined)?.reason;
const exists = (rel: string): boolean => existsSync(join(bundle.root, rel));
const commits = async (): Promise<number> =>
  Number((await bundle.git(["rev-list", "--count", "HEAD"])).trim());

beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/repo.md", REPO);
  await bundle.write("schema/roles.md", ROLES);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "roles"]);
  for (const path of ["andere", "leer", "wissen"]) {
    const res = await call(ANNA, "create_bundle", {
      path,
      readers: ["everyone"],
      maintainers: ["team"],
    });
    expect(res.isError, JSON.stringify(res.structuredContent)).not.toBe(true);
    ids[path] = String(res.structuredContent!["bundle_id"]);
  }
  await bundle.write("wissen/a/eins.md", note("Eins", "sec-111111", "Siehe [zwei](/a/zwei.md#sec-222222)."));
  await bundle.write("wissen/a/zwei.md", note("Zwei", "sec-222222", "Text zwei."));
  await bundle.write("wissen/b/drei.md", note("Drei", "sec-333333", "Siehe [eins](/a/eins.md#sec-111111)."));
  await bundle.write("wissen/c/zwei.md", note("Andere Zwei", "sec-444444", "Gleicher Name."));
  await bundle.write("andere/x.md", note("X", "sec-555555", "In einem anderen Bundle."));
  await bundle.write(
    "andere/inbox/wartet.md",
    note("Wartet", "sec-666666", "Soll nach wissen/a.", { proposed_location: "wissen/a" }),
  );
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "notes"]);
});
afterEach(async () => {
  await bundle.cleanup();
});

describe("move_notes (ADR 0088)", () => {
  const both = [
    { from: "wissen/a/eins.md", to: "wissen/neu/eins.md" },
    { from: "wissen/a/zwei.md", to: "wissen/neu/zwei.md" },
  ];

  it("the preview writes nothing and says what the move does; the move then does it, in one commit", async () => {
    const before = await commits();
    const preview = await call(MAX, "move_notes", { moves: both, dry_run: true });
    expect(preview.isError, JSON.stringify(preview.structuredContent)).not.toBe(true);
    expect(preview.structuredContent).toMatchObject({
      dry_run: true,
      problems: [],
      rewritten: ["wissen/b/drei.md"],
      emptied: ["wissen/a"],
    });
    expect(await commits()).toBe(before);
    expect(exists("wissen/a/eins.md")).toBe(true);

    const done = await call(MAX, "move_notes", { moves: both });
    expect(done.isError, JSON.stringify(done.structuredContent)).not.toBe(true);
    expect(await commits()).toBe(before + 1);
    expect(exists("wissen/a/eins.md")).toBe(false);
    // Links within the bundle carry the new address: from another note,
    // and between two notes moved together.
    expect(await bundle.read("wissen/b/drei.md")).toContain("/neu/eins.md#sec-111111");
    expect(await bundle.read("wissen/neu/eins.md")).toContain("/neu/zwei.md#sec-222222");
    // Unchanged text is not «changed by» the person who moved it.
    expect(await bundle.read("wissen/neu/zwei.md")).not.toContain("last_change");
  });

  it("all or nothing: one target that exists refuses every move, and the preview names it", async () => {
    const before = await commits();
    const moves = [
      { from: "wissen/a/eins.md", to: "wissen/c/eins.md" },
      { from: "wissen/a/zwei.md", to: "wissen/c/zwei.md" },
    ];
    const preview = await call(MAX, "move_notes", { moves, dry_run: true });
    const problems = preview.structuredContent!["problems"] as { from: string; reason: string }[];
    expect(problems).toEqual([expect.objectContaining({ from: "wissen/a/zwei.md", reason: "file_target_exists" })]);
    const refused = await call(MAX, "move_notes", { moves });
    expect(reasonOf(refused)).toBe("move_notes_refused");
    expect(await commits()).toBe(before);
    expect(exists("wissen/a/eins.md")).toBe(true);
    expect(exists("wissen/c/eins.md")).toBe(false);
  });

  it("only within one bundle, never into or out of an inbox; within the bundle it moves", async () => {
    const other = await call(MAX, "move_notes", {
      moves: [{ from: "wissen/a/eins.md", to: "andere/eins.md" }],
      dry_run: true,
    });
    expect((other.structuredContent!["problems"] as { reason: string }[])[0]!.reason).toBe("move_notes_other_bundle");
    const inbox = await call(MAX, "move_notes", {
      moves: [{ from: "andere/inbox/wartet.md", to: "andere/wartet.md" }],
      dry_run: true,
    });
    expect((inbox.structuredContent!["problems"] as { reason: string }[])[0]!.reason).toBe("move_notes_inbox");
    const within = await call(MAX, "move_notes", {
      moves: [{ from: "andere/x.md", to: "andere/neu/x.md" }],
    });
    expect(within.isError, JSON.stringify(within.structuredContent)).not.toBe(true);
  });

  it("a note changed since it was read is not moved", async () => {
    const res = await call(MAX, "move_notes", {
      moves: [{ from: "wissen/a/zwei.md", to: "wissen/neu/zwei.md", base_fingerprint: "nicht-mehr" }],
    });
    expect(reasonOf(res)).toBe("move_notes_refused");
    expect(exists("wissen/a/zwei.md")).toBe(true);
  });

  it("the maintainer moves, the admin who is no maintainer does not", async () => {
    const anna = await call(ANNA, "move_notes", {
      moves: [{ from: "wissen/a/zwei.md", to: "wissen/neu/zwei.md" }],
      dry_run: true,
    });
    expect((anna.structuredContent!["problems"] as { reason: string }[])[0]!.reason).toBe("move_notes_not_maintainer");
    const max = await call(MAX, "move_notes", {
      moves: [{ from: "wissen/a/zwei.md", to: "wissen/neu/zwei.md" }],
      dry_run: true,
    });
    expect(max.structuredContent!["problems"]).toEqual([]);
  });
});

describe("rename_bundle_folder (ADR 0088)", () => {
  it("keeps the bundle's id, moves its notes and rewrites the proposed place of a waiting note", async () => {
    const before = await commits();
    const res = await call(ANNA, "rename_bundle_folder", { from: "wissen", to: "bereich/wissen" });
    expect(res.isError, JSON.stringify(res.structuredContent)).not.toBe(true);
    expect(await commits()).toBe(before + 1);
    expect(await bundle.read("bereich/wissen/.taflux.yaml")).toContain(`bundle_id: ${ids["wissen"]}`);
    expect(exists("bereich/wissen/a/eins.md")).toBe(true);
    expect(exists("wissen/a/eins.md")).toBe(false);
    // Links within the bundle start at its root: unchanged.
    expect(await bundle.read("bereich/wissen/b/drei.md")).toContain("/a/eins.md#sec-111111");
    expect(await bundle.read("andere/inbox/wartet.md")).toContain("bereich/wissen/a");
  });

  it("the admin renames, the maintainer who is no admin does not", async () => {
    const max = await call(MAX, "rename_bundle_folder", { from: "wissen", to: "bereich/wissen" });
    expect(max.isError).toBe(true);
    expect(exists("wissen/a/eins.md")).toBe(true);
    const anna = await call(ANNA, "rename_bundle_folder", { from: "wissen", to: "bereich/wissen", dry_run: true });
    expect(anna.isError, JSON.stringify(anna.structuredContent)).not.toBe(true);
  });

  it("refuses a target in another bundle, a path that exists and the place of the general inbox", async () => {
    const inside = await call(ANNA, "rename_bundle_folder", { from: "wissen", to: "leer/wissen", dry_run: true });
    expect(reasonOf(inside)).toBe("bundle_rename_inside_bundle");
    const exists = await call(ANNA, "rename_bundle_folder", { from: "wissen", to: "leer", dry_run: true });
    expect(reasonOf(exists)).toBe("bundle_rename_target_exists");
    // Without a bundle `inbox` the general inbox lies in the first bundle.
    const general = await call(ANNA, "rename_bundle_folder", { from: "andere", to: "anders", dry_run: true });
    expect(reasonOf(general)).toBe("bundle_rename_protected");
  });
});

describe("delete_bundle (ADR 0088)", () => {
  it("deletes an empty bundle and takes it out of the policy in the same commit; one with notes stays", async () => {
    await bundle.write(
      "schema/edge-suggestions.md",
      `---\ntype: schema\nedge_suggestions:\n  excluded_bundles:\n    - bundle_id: ${ids["leer"]}\n      path: leer\n---\n\nx\n`,
    );
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "policy"]);
    const full = await call(ANNA, "delete_bundle", { bundle_id: ids["wissen"] });
    expect(reasonOf(full)).toBe("bundle_delete_not_empty");
    const before = await commits();
    const res = await call(ANNA, "delete_bundle", { bundle_id: ids["leer"] });
    expect(res.isError, JSON.stringify(res.structuredContent)).not.toBe(true);
    expect(await commits()).toBe(before + 1);
    expect(exists("leer/.taflux.yaml")).toBe(false);
    const policy = parseEdgeSuggestionPolicy(await bundle.read("schema/edge-suggestions.md"))!;
    expect(policy.excluded_bundles).toEqual([]);
  });

  it("the admin deletes, the maintainer who is no admin does not", async () => {
    const max = await call(MAX, "delete_bundle", { bundle_id: ids["leer"] });
    expect(max.isError).toBe(true);
    expect(exists("leer/.taflux.yaml")).toBe(true);
  });
});
