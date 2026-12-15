import { describe, it, expect, beforeEach, afterEach, inject } from "vitest";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { resetRuntime, type Person } from "@taflux/knowledge-store";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { buildServer } from "../src/server.js";
import { toolsWithoutRoleRule } from "../src/roles.js";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";

/**
 * Roles per bundle (ADR 0014), on the demo
 * «Ingenieurbüro»:
 *
 *  - reader: only reads; maintainer: changes; confirmer: confirms (without
 *    a list of its own: the maintainers); admin: the repository.
 *  - All roles are groups of the identity provider.
 *  - Confirming only with a signed-in person; an agent never confirms.
 *  - An admin does not read or write by that alone.
 *
 * The demo's roles (docs/entwurf/demo-ingenieurbuero.md#tfx-4f68078): grundlagen —
 * maintainers geschaeftsleitung; normen — geschaeftsleitung, confirmers
 * geschaeftsleitung + sicherheit; brandschutz — sicherheit, confirmers
 * sicherheit + geschaeftsleitung; projects — their own group; inbox and
 * vorlagen — administration; admins — administration.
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
/** projekt-b, projekt-c. */
const LUKAS = person("lukas.meier");

const LEITBILD = "grundlagen/leitbild.md";
const BRANDABSCHNITTE = "brandschutz/brandabschnitte.md";
const PLANEN = "sec-86ae85";

type BundleRow = { path: string; notes?: number; notes_in_subtree?: number };
type Result = {
  isError?: boolean;
  structuredContent?: Record<string, unknown> & {
    error?: { reason?: string; code?: string; params?: Record<string, unknown> };
  };
  content?: { text?: string }[];
};

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "taflux-roles-"));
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
const firstSection = async (f: string): Promise<string> =>
  /\{#(sec-[0-9a-f]+)\}/.exec(await file(f))![1]!;

describe("every tool has a role rule", () => {
  it("none is left out (a new tool must say which role it needs)", () => {
    expect(toolsWithoutRoleRule()).toEqual([]);
  });
});

describe("reader and maintainer", () => {
  it("a reader may not change; nothing is written", async () => {
    const before = await file(LEITBILD);
    const r = await call(THOMAS, "write_section", {
      file: LEITBILD,
      section_id: await firstSection(LEITBILD),
      body: "Geändert.",
    });
    expect(r.isError).toBe(true);
    expect(reason(r)).toBe("role_missing_maintainer");
    expect(params(r)).toEqual({ path: LEITBILD });
    expect(await file(LEITBILD)).toBe(before);
  });

  it("a maintainer may", async () => {
    const r = await call(MARTIN, "write_section", {
      file: LEITBILD,
      section_id: await firstSection(LEITBILD),
      body: "Wir planen sorgfältig.",
    });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(await file(LEITBILD)).toContain("Wir planen sorgfältig.");
  });

  it("a new note needs the role maintainer in its target", async () => {
    const r = await call(LUKAS, "create_section", {
      file: "brandschutz/sprinkler.md",
      note_title: "Sprinkler",
      title: "Sprinkler",
      body: "Text.",
      type: "guideline",
      target_bundle: "brandschutz",
    });
    expect(reason(r)).toBe("role_missing_maintainer");
    const ok = await call(LUKAS, "create_section", {
      file: "projekte/projekt-b/sprinkler.md",
      note_title: "Sprinkler",
      title: "Sprinkler",
      body: "Text.",
      type: "guideline",
      target_bundle: "projekte/projekt-b",
    });
    expect(ok.isError, JSON.stringify(ok)).toBeFalsy();
  });
});

describe("confirmer", () => {
  it("a confirmer who is no maintainer confirms, but does not write", async () => {
    // Martin confirms in brandschutz (confirmers: sicherheit and
    // geschaeftsleitung), but only sicherheit maintains it.
    const ok = await call(MARTIN, "confirm_section", {
      file: BRANDABSCHNITTE,
      section_id: PLANEN,
    });
    expect(ok.isError, JSON.stringify(ok)).toBeFalsy();
    expect(await file(BRANDABSCHNITTE)).toMatch(
      /id: sec-86ae85, [^\n]*verified: \[\{ by: human:martin\.graf/,
    );
    const write = await call(MARTIN, "write_section", {
      file: BRANDABSCHNITTE,
      section_id: PLANEN,
      body: "Anders.",
    });
    expect(reason(write)).toBe("role_missing_maintainer");
  });

  it("saving with «confirm» needs both roles", async () => {
    // Martin maintains grundlagen and confirms there (no list of its own).
    const ok = await call(MARTIN, "write_section", {
      file: LEITBILD,
      section_id: await firstSection(LEITBILD),
      body: "Neu.",
      confirm: true,
    });
    expect(ok.isError, JSON.stringify(ok)).toBeFalsy();
    // Thomas maintains brandschutz; a bundle where he maintains but does
    // not confirm does not exist in the demo: set one up.
    const set = await call(PETRA, "set_bundle_roles", {
      bundle: "brandschutz",
      confirmers: ["geschaeftsleitung"],
    });
    expect(set.isError, JSON.stringify(set)).toBeFalsy();
    const refused = await call(THOMAS, "write_section", {
      file: BRANDABSCHNITTE,
      section_id: PLANEN,
      body: "Neu.",
      confirm: true,
    });
    expect(reason(refused)).toBe("role_missing_confirmer");
    expect(await file(BRANDABSCHNITTE)).not.toContain("Neu.");
  });

  it("an agent never confirms, also for a person who may", async () => {
    const r = await call(
      THOMAS,
      "confirm_section",
      { file: BRANDABSCHNITTE, section_id: PLANEN },
      "agent",
    );
    expect(r.isError).toBe(true);
    expect(await file(BRANDABSCHNITTE)).not.toMatch(/sec-86ae85[^\n]*verified/);
  });

  it("request_review: maintainer OR confirmer", async () => {
    // Martin only confirms in brandschutz, Lukas only reads it.
    // «Prüfung der Entrauchung», confirmed in the demo.
    const args = {
      file: "brandschutz/entrauchung.md",
      section_id: "sec-78f3a9",
    };
    const lukas = await call(LUKAS, "request_review", args);
    expect(reason(lukas)).toBe("role_missing_maintainer");
    const martin = await call(MARTIN, "request_review", args);
    expect(martin.isError, JSON.stringify(martin)).toBeFalsy();
  });

  it("resolve_contradiction: maintainer AND confirmer, on both sides", async () => {
    // The demo's open contradiction: project B against brandschutz. Lukas
    // maintains and confirms project B, but not brandschutz.
    const args = {
      file: "projekte/projekt-b/fluchtwege.md",
      section_id: "sec-18d2af",
      other: "brandschutz/fluchtwege.md#sec-99d274",
      outcome: "drop",
    };
    const lukas = await call(LUKAS, "resolve_contradiction", args);
    expect(reason(lukas)).toBe("role_missing_maintainer");
    expect(params(lukas)).toEqual({
      path: "brandschutz/fluchtwege.md#sec-99d274",
    });
  });
});

describe("filing and importing", () => {
  it("file_note needs the role maintainer where it comes from and where it goes", async () => {
    const created = await call(THOMAS, "create_section", {
      file: "brandschutz/sprinkler.md",
      note_title: "Sprinkler",
      title: "Sprinkler",
      body: "Text.",
      type: "guideline",
      target_bundle: "brandschutz",
    });
    expect(created.isError, JSON.stringify(created)).toBeFalsy();
    const from = created.structuredContent!.file as string;

    const martin = await call(MARTIN, "file_note", {
      from,
      to: "grundlagen",
    });
    expect(reason(martin)).toBe("role_missing_maintainer");
    expect(params(martin)).toEqual({ path: from });
    const thomasElsewhere = await call(THOMAS, "file_note", {
      from,
      to: "grundlagen",
    });
    expect(reason(thomasElsewhere)).toBe("role_missing_maintainer");
    expect(params(thomasElsewhere)).toEqual({ path: "grundlagen" });
    const ok = await call(THOMAS, "file_note", { from, to: "brandschutz" });
    expect(ok.isError, JSON.stringify(ok)).toBeFalsy();
  });

  it("an import without a target needs the maintainers of the general inbox", async () => {
    const args = {
      file: "liste.md",
      markdown: "# Liste\n\nEin Eintrag.\n",
      classification: "internal",
    };
    const martin = await call(MARTIN, "import_note", args);
    expect(reason(martin)).toBe("role_missing_maintainer");
    expect(params(martin)).toEqual({ path: "inbox" });
    const petra = await call(PETRA, "import_note", args);
    expect(petra.isError, JSON.stringify(petra)).toBeFalsy();
  });
});

describe("admin", () => {
  it("only an admin sets roles, and an admin does not read by that alone", async () => {
    const thomas = await call(THOMAS, "set_bundle_roles", {
      bundle: "grundlagen",
      four_eyes: true,
    });
    expect(reason(thomas)).toBe("role_missing_admin");

    const petra = await call(PETRA, "set_bundle_roles", {
      bundle: "grundlagen",
      four_eyes: true,
    });
    expect(petra.isError, JSON.stringify(petra)).toBeFalsy();
    // Stored in the manifest; its effect: test/four-eyes.test.ts (ADR 0019).
    expect(await file("grundlagen/.taflux.yaml")).toMatch(/four_eyes: true/);

    // `personal` is read by the management only — not by the admin.
    const read = await call(PETRA, "read_note", {
      file: "personal/loehne.md",
    });
    expect(read.isError).toBe(true);
  });

  it("refuses a bundle without maintainers", async () => {
    const r = await call(PETRA, "set_bundle_roles", {
      bundle: "grundlagen",
      maintainers: [],
    });
    expect(reason(r)).toBe("roles_no_maintainer");
  });

  it("refuses a group that is not declared", async () => {
    const r = await call(PETRA, "set_bundle_roles", {
      bundle: "grundlagen",
      maintainers: ["geschäftsleitung"],
    });
    expect(reason(r)).toBe("group_undeclared");
  });

  it("refuses a role for a group that may not read the bundle", async () => {
    const r = await call(PETRA, "set_bundle_roles", {
      bundle: "personal",
      confirmers: ["sicherheit"],
    });
    expect(reason(r)).toBe("role_not_reader_confirmer");
    expect(params(r)).toEqual({ group: "sicherheit", path: "personal" });
  });

  it("confirmers: [] gives confirming back to the maintainers", async () => {
    const r = await call(PETRA, "set_bundle_roles", {
      bundle: "brandschutz",
      confirmers: [],
    });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(await file("brandschutz/.taflux.yaml")).not.toContain("confirmers");
    // Martin confirmed there only through the list.
    const martin = await call(MARTIN, "confirm_section", {
      file: BRANDABSCHNITTE,
      section_id: PLANEN,
    });
    expect(reason(martin)).toBe("role_missing_confirmer");
  });
});

describe("list_bundles says what the person may do", () => {
  it("per bundle may_change and may_confirm, and whether the person is admin", async () => {
    const thomas = await call(THOMAS, "list_bundles", {});
    const of = (r: Result, path: string) =>
      (r.structuredContent!.bundles as BundleRow[]).find((b) => b.path === path);
    expect(of(thomas, "brandschutz")).toMatchObject({
      may_change: true,
      may_confirm: true,
      maintainers: ["sicherheit"],
      confirmers: ["sicherheit", "geschaeftsleitung"],
      confirmers_declared: true,
    });
    expect(of(thomas, "normen")).toMatchObject({
      may_change: false,
      may_confirm: true,
    });
    expect(of(thomas, "grundlagen")).toMatchObject({
      may_change: false,
      may_confirm: false,
      confirmers_declared: false,
    });
    expect(thomas.structuredContent!.admin).toBe(false);

    const petra = await call(PETRA, "list_bundles", {});
    expect(petra.structuredContent!.admin).toBe(true);
  });
});

describe("list_bundles names nothing the person may not read", () => {
  // `personal` is read by the management only. A note waiting in its inbox
  // makes a folder inside it (`personal/inbox`).
  async function seedPersonalInbox(): Promise<void> {
    const r = await call(MARTIN, "create_section", {
      file: "personal/kuendigung.md",
      note_title: "Kündigung",
      title: "Kündigung",
      body: "Vertraulich.",
      type: "guideline",
      target_bundle: "personal",
    });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
  }
  const paths = (r: Result): string[] =>
    (r.structuredContent!.bundles as BundleRow[]).map((b) => b.path);

  it("someone who is no admin sees only bundles they may read — no name, no folder, no count", async () => {
    await seedPersonalInbox();
    const lukas = await call(LUKAS, "list_bundles", {});
    expect(paths(lukas)).not.toContain("personal");
    expect(paths(lukas)).not.toContain("projekte/projekt-a");
    expect(paths(lukas)).toContain("projekte/projekt-b");
    expect(paths(lukas)).toContain("brandschutz");
    const seen = JSON.stringify(lukas);
    expect(seen).not.toContain("personal");
    expect(seen).not.toContain("projekt-a");
    expect(seen).not.toContain("kuendigung");
  });

  it("an admin sees every bundle with readers and roles, but not what is inside one he may not read", async () => {
    await seedPersonalInbox();
    const petra = await call(PETRA, "list_bundles", {});
    const personal = (petra.structuredContent!.bundles as BundleRow[]).find(
      (b) => b.path === "personal",
    )!;
    expect(personal).toMatchObject({
      readable: false,
      readers: ["geschaeftsleitung"],
      maintainers: ["geschaeftsleitung"],
    });
    expect(personal.notes).toBeUndefined();
    expect(personal.notes_in_subtree).toBeUndefined();
    expect(petra.structuredContent!.plain_folders).not.toContain(
      "personal/inbox",
    );
    expect(JSON.stringify(petra)).not.toContain("kuendigung");
    // Her own bundles still with counts.
    const vorlagen = (petra.structuredContent!.bundles as BundleRow[]).find(
      (b) => b.path === "vorlagen",
    )!;
    expect(vorlagen.notes).toBeGreaterThan(0);
  });

  it("whoever may read it sees the folder", async () => {
    await seedPersonalInbox();
    const martin = await call(MARTIN, "list_bundles", {});
    expect(martin.structuredContent!.plain_folders).toContain(
      "personal/inbox",
    );
  });
});

describe("the log of deliveries is for admins", () => {
  it("holds everyone's search queries: refused to someone who is no admin", async () => {
    const thomas = await call(THOMAS, "list_deliveries", {});
    expect(reason(thomas)).toBe("role_missing_admin");
    const petra = await call(PETRA, "list_deliveries", {});
    expect(petra.isError, JSON.stringify(petra)).toBeFalsy();
  });
});

describe("resolving the references of every bundle is for admins", () => {
  // It only reads, but it reads the referrer register of every bundle and
  // names broken
  // references with file and section, also where she may not read.
  it("is refused to someone who is no admin, and runs for the admin", async () => {
    const thomas = await call(THOMAS, "resolve_referrers", {});
    expect(reason(thomas)).toBe("role_missing_admin");
    const petra = await call(PETRA, "resolve_referrers", {});
    expect(petra.isError, JSON.stringify(petra)).toBeFalsy();
  });
});

describe("the rolling review cycle by hand is for admins", () => {
  // It reopens sections in every bundle: one person's call takes knowledge
  // out of the cloud index across the whole repository.
  it("is refused to someone who is no admin; for the admin, dry_run writes nothing", async () => {
    const thomas = await call(THOMAS, "run_review_cycle", { dry_run: true });
    expect(reason(thomas)).toBe("role_missing_admin");

    const head = () =>
      execFileSync("git", ["-C", root, "rev-parse", "HEAD"]).toString().trim();
    const before = head();
    const petra = await call(PETRA, "run_review_cycle", {
      dry_run: true,
      cap: 3,
    });
    expect(petra.isError, JSON.stringify(petra)).toBeFalsy();
    expect(petra.structuredContent!.dry_run).toBe(true);
    expect(petra.structuredContent!.commits).toEqual([]);
    // Never more than the cap in one bundle, counting what is open there.
    for (const b of petra.structuredContent!.bundles as {
      open: number;
      selected: number;
    }[]) {
      expect(b.selected === 0 || b.open + b.selected <= 3).toBe(true);
    }
    expect(head()).toBe(before);
  });

  it("is not offered to an agent", async () => {
    const r = await call(PETRA, "run_review_cycle", { dry_run: true }, "agent");
    expect(r.isError).toBe(true);
  });
});

describe("the vocabulary is for admins", () => {
  it("describing a term (it changes its meaning for everyone) needs the role admin", async () => {
    const thomas = await call(THOMAS, "describe_vocabulary_term", {
      kind: "relation",
      term: "betrifft",
      description: "Anders.",
    });
    expect(reason(thomas)).toBe("role_missing_admin");
    const petra = await call(PETRA, "describe_vocabulary_term", {
      kind: "relation",
      term: "betrifft",
      description: "Hat mit dem anderen Abschnitt zu tun.",
    });
    expect(petra.isError, JSON.stringify(petra)).toBeFalsy();
  });
});
