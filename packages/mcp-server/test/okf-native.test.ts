import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { deriveSection, foldNote, noteStateOf, parseDocument, resetRuntime, setClock } from "@taflux/knowledge-store";
import { afterEach, beforeEach, describe, expect, inject, it, vi } from "vitest";
import { consumerView } from "../../knowledge-store/test/okf-consumer.js";
import { main as exportMain } from "../src/bin/export-okf.js";
import { generateDemo } from "../src/demo/generate.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { SystemGit } from "../src/git-adapter.js";
import { processVerifyOp, reviewCycleOp } from "../src/operations/runs.js";
import {
  AUTH_OVERVIEW,
  AUTH_TIMEOUT,
  actorAsPerson,
  type Bundle,
  CONFIRMER,
  confirmedBy,
  connectAs,
  makeBundle,
  noteText,
  REPO_MD,
  seenNow,
} from "./helpers.js";

/**
 * The MCP and CLI halves of the required cases (entwurf §8) whose library
 * halves live in knowledge-store (derive, gate, header, okf-export,
 * example-repo). The numbers are the spec's.
 */

const AUTH = "internal/guidelines/auth-service.md";
const SECRET_FILE = "internal/hr/fristen.md";
const SECRET_BODY = "Zwölf Monate für eine bestimmte Person.";
const AT = "2026-05-01T09:00:00Z";

const POLICY = `---
type: schema
trust_spaces:
  - name: local
    max_classification: secret
  - name: cloud
    max_classification: internal
    cloud_access: read_write
---

## Trust spaces
`;

type Result = {
  isError?: boolean;
  structuredContent?: Record<string, unknown> & {
    derived: { trust: string };
    defaults?: unknown;
  };
};

let bundle: Bundle;
beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/repo.md", REPO_MD);
  await bundle.write("schema/trust-spaces.md", POLICY);
  await bundle.write(
    "internal/.taflux.yaml",
    "bundle_id: bnd_a1b2c3\nreaders:\n  - everyone\nmaintainers:\n  - everyone\n",
  );
  // The seed's auth note, both sections confirmed with their levels — the
  // starting point a rewrite or a cycle has something to take away from.
  await bundle.write(
    AUTH,
    noteText({
      title: "Auth Service",
      body:
        `## Overview {#sec-a01f22}\n\n${AUTH_OVERVIEW}\n\n` +
        `## Timeout configuration {#sec-b1e8d4}\n\n${AUTH_TIMEOUT}`,
      defaults: { review_interval: "3M" },
      sections: [
        {
          id: "sec-a01f22",
          classification_confirmed_at: AT,
          verified: [confirmedBy(AUTH_OVERVIEW, AT)],
        },
        {
          id: "sec-b1e8d4",
          // As in the stock seed: an agent may rewrite it (as a proposal).
          curation: "human_on_doubt",
          classification_confirmed_at: AT,
          verified: [confirmedBy(AUTH_TIMEOUT, AT)],
        },
      ],
    }),
  );
  await bundle.write(
    SECRET_FILE,
    noteText({
      title: "Fristen",
      body: `## Sonderfall {#sec-5ec001}\n\n${SECRET_BODY}`,
      sections: [
        {
          id: "sec-5ec001",
          classification: "secret",
          classification_confirmed_at: AT,
          verified: [confirmedBy(SECRET_BODY, AT)],
        },
      ],
    }),
  );
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "seed"]);
});
afterEach(async () => {
  resetRuntime();
  await bundle.cleanup();
});

async function call(actor: "agent" | "human", name: string, args: Record<string, unknown>): Promise<Result> {
  // A person confirms and asks for review (ADR 0014): signed in.
  const { client, close } = await connectAs(bundle.root, actor, actor === "human" ? { person: CONFIRMER } : {});
  try {
    return (await client.callTool({ name, arguments: args })) as Result;
  } finally {
    await close();
  }
}

async function auth() {
  const doc = parseDocument(await bundle.read(AUTH));
  return { doc, note: noteStateOf(doc), fold: foldNote(doc, noteStateOf(doc)) };
}

async function cloudFinds(query: string, sectionId: string): Promise<boolean> {
  const { buildServer } = await import("../src/server.js");
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const asker = await actorAsPerson(bundle.root, "agent");
  const server = buildServer({
    currentPerson: () => asker,
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@t" },
    actor: "agent",
    trustSpace: "cloud",
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(st), c.connect(ct)]);
  try {
    const r = (await c.callTool({
      name: "search_knowledge",
      arguments: { query, limit: 50 },
    })) as Result;
    const hits = (r.structuredContent?.hits ?? []) as {
      section_id: string;
    }[];
    return hits.some((h) => h.section_id === sectionId);
  } finally {
    await c.close();
    await server.close();
  }
}

describe("Pflichtfall 3 — write_section on a confirmed section (MCP half)", () => {
  it("other text, file draft, file verified gone, out of the cloud index", async () => {
    expect((await auth()).fold.status).toBe("stable");
    expect(await cloudFinds("client timeout seconds", "sec-b1e8d4")).toBe(true);

    const r = await call("agent", "write_section", {
      file: AUTH,
      section_id: "sec-b1e8d4",
      body: "The client timeout is 45 seconds.",
    });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent!.derived.trust).toBe("confirmed_other_text");

    const { fold, note } = await auth();
    expect(fold.status).toBe("draft");
    expect(fold.verified).toBeUndefined();
    // The agent's write records the commit holding the replaced text.
    expect(note.sections[1]!.previous).toMatch(/^[0-9a-f]{40}$/);
    expect(await cloudFinds("client timeout seconds", "sec-b1e8d4")).toBe(false);
  });
});

describe("Pflichtfall 10 — an agent cannot write what only a person decides", () => {
  const refused: [string, Record<string, unknown>][] = [
    ["verified", { verified: [{ by: "human:x", at: AT, hash: "sha256:00" }] }],
    ["classification_confirmed_at", { classification_confirmed_at: AT }],
    ["a lower classification", { classification: "public" }],
    ["curation towards autonomy", { curation: "autonomous" }],
  ];
  for (const [what, patch] of refused) {
    it(`refuses ${what}, and writes nothing`, async () => {
      const before = await bundle.read(AUTH);
      const head = await bundle.git(["rev-parse", "HEAD"]);
      const r = await call("agent", "set_section_state", {
        file: AUTH,
        section_id: "sec-a01f22",
        patch,
      });
      expect(r.isError).toBe(true);
      expect(await bundle.read(AUTH)).toBe(before);
      expect(await bundle.git(["rev-parse", "HEAD"])).toBe(head);
    });
  }
});

describe("Pflichtfall 7 — the rolling cycle (MCP half)", () => {
  it("reopens only as many overdue sections as the cap allows, unconfirmed despite a valid hash", async () => {
    // Both sections are due three months after 2026-05-01.
    setClock(new Date("2026-09-01T00:00:00Z"));
    const fs = new BundleFileSystem(bundle.root);
    const git = new SystemGit(bundle.root);
    const r = await reviewCycleOp(fs, git, { name: "t", email: "t@t" }, undefined, {
      cap: 1,
    });
    // The secret note has no interval of its own and its type's default
    // applies (3M), so it is due as well: three due, one reopened.
    expect(r.due.length).toBe(3);
    expect(r.reopened).toHaveLength(1);
    expect(r.commits).toHaveLength(1);

    const { doc, note } = await auth();
    const reopened = note.sections.filter((s) => s.reopened);
    const all = [
      ...reopened,
      ...noteStateOf(parseDocument(await bundle.read(SECRET_FILE))).sections.filter((s) => s.reopened),
    ];
    expect(all).toHaveLength(1);
    for (const s of reopened) {
      const body = doc.sections.find((x) => x.id === s.id)!.body;
      // The hash still matches; the reopening alone makes it unconfirmed.
      expect(s.verified!.at(-1)!.hash).toBe(confirmedBy(body).hash);
      expect(deriveSection(s, body).trust).toBe("unconfirmed");
    }
  });
});

describe("Pflichtfall 8 — renewal by process:taflux-renewal (MCP half)", () => {
  it("keeps the tier human-reviewed and moves stale_after forward", async () => {
    const before = (await auth()).fold;
    expect(before.verified!.every((v) => v.by.startsWith("human:"))).toBe(true);
    setClock(new Date("2026-08-15T00:00:00Z"));
    const fs = new BundleFileSystem(bundle.root);
    const git = new SystemGit(bundle.root);
    for (const id of ["sec-a01f22", "sec-b1e8d4"]) {
      await processVerifyOp(fs, git, { name: "t", email: "t@t" }, undefined, {
        file: AUTH,
        section_id: id,
        by: "process:taflux-renewal",
      });
    }
    const { doc, note, fold } = await auth();
    for (const s of note.sections) {
      const body = doc.sections.find((x) => x.id === s.id)!.body;
      expect(deriveSection(s, body).okf).toBe("human-reviewed");
    }
    expect(fold.stale_after! > before.stale_after!).toBe(true);
    // A human confirmed every section, so the file stays human-reviewed.
    expect(fold.verified!.some((v) => v.by.startsWith("human:"))).toBe(true);
  });
});

describe("Pflichtfall 13 — deleting a section takes its facts with it", () => {
  it("removes text, header line and the section's facts entries in one commit", async () => {
    await bundle.write(
      "internal/guidelines/auth-service.facts.yaml",
      "sec-a01f22:\n  - [auth, issues, tokens]\nsec-b1e8d4:\n  - [client, timeout, 30s]\n",
    );
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "facts"]);

    const r = await call("human", "delete_section", {
      file: AUTH,
      section_id: "sec-b1e8d4",
    });
    expect(r.isError).toBeFalsy();
    const md = await bundle.read(AUTH);
    expect(md).not.toContain("sec-b1e8d4");
    expect(md).not.toContain(AUTH_TIMEOUT);
    const facts = await bundle.read("internal/guidelines/auth-service.facts.yaml");
    expect(facts).not.toContain("sec-b1e8d4");
    expect(facts).toContain("sec-a01f22");
    const changed = await bundle.git(["show", "--name-only", "--format=", "HEAD"]);
    // Plus the derived files every write regenerates (bundle index,
    // referrer register) — none of them was in the hand-made seed.
    expect(changed.trim().split("\n")).toEqual(
      expect.arrayContaining(["internal/guidelines/auth-service.facts.yaml", AUTH]),
    );
    expect(
      changed
        .trim()
        .split("\n")
        .filter((f) => f.endsWith(".md") && !f.endsWith("index.md")),
    ).toEqual([AUTH]);
  });
});

async function walk(root: string, dir = root, out: string[] = []): Promise<string[]> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.name === ".git") continue;
    // macOS writes `.DS_Store` into folders opened in the Finder, again and
    // again; on a local disk there is no supported way to stop it. Not
    // content: git ignores it (.gitignore), so the tree compared here skips
    // it too (before, the test failed on a Mac with it there).
    if (e.name === ".DS_Store") continue;
    const abs = join(dir, e.name);
    if (e.isDirectory()) await walk(root, abs, out);
    else out.push(relative(root, abs).split(sep).join("/"));
  }
  return out.sort();
}

describe("Pflichtfall 11 — taflux export through the CLI", () => {
  let out: string;
  beforeEach(async () => {
    out = await mkdtemp(join(tmpdir(), "taflux-export-"));
  });
  afterEach(async () => {
    await rm(out, { recursive: true, force: true });
  });

  it("an open space with nothing retired exports every note byte-identical", async () => {
    expect(await exportMain(["--root", bundle.root, "--bundle", "internal", "--space", "local", "--out", out])).toBe(0);
    for (const f of [AUTH, SECRET_FILE]) {
      const exported = await readFile(join(out, f.slice("internal/".length)), "utf8");
      expect(exported, f).toBe(await bundle.read(f));
    }
  });

  it("leaves a bundle's own inbox out: those notes are not filed yet", async () => {
    await bundle.write("internal/inbox/wartet.md", await bundle.read(AUTH));
    expect(await exportMain(["--root", bundle.root, "--bundle", "internal", "--space", "local", "--out", out])).toBe(0);
    const files = await walk(out);
    expect(files).toContain("guidelines/auth-service.md");
    expect(files.filter((f) => f.startsWith("inbox/"))).toEqual([]);
  });

  // A copy for a restricted space would tell it through links, edges and
  // the count of omissions what it must not see (ADR 0098, point 7;
  // docs/graveyard/entwurf/okf-links.md#tfx-0c5e7a3, E-L5). Both sides: the cloud space
  // is refused with a message and nothing is written; the copy for the
  // unrestricted space carries secret, and the report says how many.
  it("refuses a restricted space and writes nothing; the copy for local carries secret and warns", async () => {
    const err = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const lines: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((c) => {
      lines.push(String(c));
      return true;
    });
    try {
      expect(await exportMain(["--root", bundle.root, "--bundle", "internal", "--space", "cloud", "--out", out])).toBe(
        2,
      );
      expect(err.mock.calls.map((c) => String(c[0])).join("")).toMatch(/unrestricted trust space only/);
      expect(await walk(out)).toEqual([]);

      expect(await exportMain(["--root", bundle.root, "--bundle", "internal", "--space", "local", "--out", out])).toBe(
        0,
      );
      expect(await readFile(join(out, "hr/fristen.md"), "utf8")).toContain(SECRET_BODY);
      const report = lines.join("");
      expect(report).toMatch(/This copy contains 1 section\(s\) classified secret\. .*must not leave the house/);
      expect(report).toMatch(/No links to sections outside the export found\./);
    } finally {
      vi.restoreAllMocks();
    }
  });
  it("states the omission in a file that lost a section", async () => {
    // Retire one of the two sections of the file.
    const r = await call("human", "set_section_state", {
      file: AUTH,
      section_id: "sec-b1e8d4",
      patch: { validity: "retired", retention: "lesson" },
    });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(await exportMain(["--root", bundle.root, "--bundle", "internal", "--space", "local", "--out", out])).toBe(0);
    const md = await readFile(join(out, "guidelines/auth-service.md"), "utf8");
    expect(md).not.toContain(AUTH_TIMEOUT);
    expect(md).not.toContain("sec-b1e8d4");
    expect(md).toMatch(/omitted: \{ count: 1, reasons: \[retired\] \}/);
  });

  // --links (E-L5): keep leaves a link to a section not in the copy, remove
  // drops the link and keeps its text; the report counts it by reason, the
  // file names the number, and the audit line names the option.
  it("--links keep and remove a link to a retired section; the report and the audit name them", async () => {
    const w = await call("human", "write_section", {
      file: AUTH,
      section_id: "sec-a01f22",
      body: `${AUTH_OVERVIEW} Siehe [Zeitlimit](#sec-b1e8d4).`,
    });
    expect(w.isError, JSON.stringify(w)).toBeFalsy();
    const r = await call("human", "set_section_state", {
      file: AUTH,
      section_id: "sec-b1e8d4",
      patch: { validity: "retired", retention: "lesson" },
    });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    const lines: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((c) => {
      lines.push(String(c));
      return true;
    });
    try {
      const run = async (links: string) => {
        lines.length = 0;
        expect(
          await exportMain([
            "--root",
            bundle.root,
            "--bundle",
            "internal",
            "--space",
            "local",
            "--out",
            join(out, links),
            "--links",
            links,
          ]),
        ).toBe(0);
        return readFile(join(out, links, "guidelines/auth-service.md"), "utf8");
      };
      const kept = await run("keep");
      expect(kept).toContain("[Zeitlimit](#sec-b1e8d4)");
      expect(kept).not.toContain("links_removed");
      expect(lines.join("")).toMatch(/The export is not complete: 1 link\(s\) .*\(retired: 1\); they were kept/);

      const removed = await run("remove");
      expect(removed).toContain("Siehe Zeitlimit.");
      expect(removed).not.toContain("](#sec-b1e8d4)");
      expect(removed).toMatch(/links_removed: 1/);
      expect(lines.join("")).toMatch(/\(retired: 1\); they were removed, their text kept/);
    } finally {
      vi.restoreAllMocks();
    }
    const audit = await readdir(join(bundle.root, ".taflux/audit"));
    const entries = (
      await Promise.all(
        audit.filter((f) => f.endsWith(".jsonl")).map((f) => readFile(join(bundle.root, ".taflux/audit", f), "utf8")),
      )
    )
      .join("")
      .split("\n")
      .filter((l) => l.includes('"kind":"export"'))
      .map((l) => JSON.parse(l) as { links: string });
    expect(entries.map((e) => e.links)).toEqual(["keep", "remove"]);
  });

  // The export used to empty the destination first: `--out ~/Documents` would
  // have cost the whole folder. Both sides: a folder with a file in it is
  // refused and the file stays; a folder that does not exist yet is created.
  it("refuses a destination that is not empty and deletes nothing; a new one is created", async () => {
    const err = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const run = (dir: string) =>
      exportMain(["--root", bundle.root, "--bundle", "internal", "--space", "local", "--out", dir]);
    try {
      await writeFile(join(out, "brief.txt"), "wichtig");
      expect(await run(out)).toBe(2);
      expect(err.mock.calls.map((c) => String(c[0])).join("")).toMatch(/is not empty\. The export deletes nothing/);
      expect(await walk(out)).toEqual(["brief.txt"]);
      expect(await readFile(join(out, "brief.txt"), "utf8")).toBe("wichtig");

      expect(await run(join(out, "brief.txt"))).toBe(2);
      expect(err.mock.calls.map((c) => String(c[0])).join("")).toMatch(/is not a directory/);

      expect(await run(join(out, "neu/kopie"))).toBe(0);
      expect(await walk(join(out, "neu/kopie"))).toContain("guidelines/auth-service.md");
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("refuses a value of --links other than keep or remove, and writes nothing", async () => {
    const err = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      expect(
        await exportMain([
          "--root",
          bundle.root,
          "--bundle",
          "internal",
          "--space",
          "local",
          "--out",
          out,
          "--links",
          "drop",
        ]),
      ).toBe(2);
      expect(err.mock.calls.map((c) => String(c[0])).join("")).toMatch(/--links must be keep or remove/);
      expect(await walk(out)).toEqual([]);
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe("taflux export without inclusions (ADR 0017)", () => {
  let out: string;
  let tree: string;
  beforeEach(async () => {
    out = await mkdtemp(join(tmpdir(), "taflux-export-"));
    tree = await mkdtemp(join(tmpdir(), "taflux-export-kgi-"));
    await cp(inject("kgiTree"), tree, { recursive: true });
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(out, { recursive: true, force: true });
    await rm(tree, { recursive: true, force: true });
  });

  // `--with-includes` is refused, so a script that still passes it
  // notices that the
  // delivery would differ from what it asked for.
  it("refuses --with-includes, names why, and writes nothing", async () => {
    const err = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    expect(
      await exportMain([
        "--root",
        tree,
        "--bundle",
        "projekte/projekt-e",
        "--space",
        "local",
        "--out",
        out,
        "--with-includes",
      ]),
    ).toBe(2);
    expect(err.mock.calls.map((c) => String(c[0])).join("")).toMatch(/--with-includes is gone.*ADR 0017/s);
    expect(await walk(out)).toEqual([]);
  });

  // The warning names the bundles the exported notes' edges point into:
  // they break in the copy, which OKF §6.1 allows, and the omission stays
  // deliberate.
  it("names the bundles that edges of the exported notes point into", async () => {
    const lines: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((c) => {
      lines.push(String(c));
      return true;
    });
    expect(await exportMain(["--root", tree, "--bundle", "projekte/projekt-e", "--space", "local", "--out", out])).toBe(
      0,
    );
    expect(lines.join("")).toMatch(/edges into arbeitssicherheit will not resolve in this copy/);
  });
});

describe("taflux demo init is deterministic", () => {
  // The demo «Ingenieurbüro» is built in tests and must come out the same
  // every time.
  it("builds byte-identical trees (and commits) twice", async () => {
    // The first build is the one of this test run (kgi-tree.global-setup.ts),
    // made in another process; the second one is made here.
    const a = inject("kgiRepo");
    const b = await mkdtemp(join(tmpdir(), "taflux-demo-b-"));
    try {
      await generateDemo(join(b, "repo"));
      const ta = await walk(a);
      expect(ta.length).toBeGreaterThan(0);
      expect(await walk(join(b, "repo"))).toEqual(ta);
      for (const f of ta) {
        expect(await readFile(join(b, "repo", f), "utf8"), f).toBe(await readFile(join(a, f), "utf8"));
      }
      // Commit dates come from the fixed clock and git config is isolated,
      // so even the history is the same: the last commit names all before it.
      const headA = await new SystemGit(a).head!();
      expect(headA).toMatch(/^[0-9a-f]{40}$/);
      const headB = await new SystemGit(join(b, "repo")).head!();
      expect(headB).toBe(headA);
    } finally {
      await rm(b, { recursive: true, force: true });
    }
  }, 120_000);
});

describe("a person asks for a fresh review (request_review)", () => {
  it("reopens a confirmed section, names the person, and takes it out of the cloud index", async () => {
    expect(await cloudFinds("client timeout seconds", "sec-b1e8d4")).toBe(true);
    const r = await call("human", "request_review", {
      file: AUTH,
      section_id: "sec-b1e8d4",
    });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent!.derived.trust).toBe("unconfirmed");
    expect(await bundle.read(AUTH)).toMatch(/reopened: \{ at: \S+, reason: request, by: human:mmuster \}/);
    // The earlier confirmation stays as history.
    expect(await bundle.read(AUTH)).toContain("verified: [{ by: human:mmuster");
    expect(await cloudFinds("client timeout seconds", "sec-b1e8d4")).toBe(false);

    // Somebody confirms it again: it counts again.
    const again = await call("human", "confirm_section", {
      file: AUTH,
      section_id: "sec-b1e8d4",
      seen_hash: await seenNow(bundle.root, AUTH, "sec-b1e8d4"),
      seen_classification: "internal",
    });
    expect(again.structuredContent!.derived.trust).toBe("confirmed");
  });

  it("is refused to an agent, and writes nothing", async () => {
    const head = await bundle.git(["rev-parse", "HEAD"]);
    const r = await call("agent", "request_review", {
      file: AUTH,
      section_id: "sec-b1e8d4",
    });
    expect(r.isError).toBe(true);
    expect(await bundle.git(["rev-parse", "HEAD"])).toBe(head);
  });

  it("refuses a section nobody confirmed: it is already waiting", async () => {
    await call("human", "request_review", {
      file: AUTH,
      section_id: "sec-b1e8d4",
    });
    const r = await call("human", "request_review", {
      file: AUTH,
      section_id: "sec-b1e8d4",
    });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r)).toContain("not_confirmed");
  });
});

describe("file defaults (set_file_defaults)", () => {
  it("a shorter interval moves the due date, in the header, in one commit", async () => {
    // The seed says 3M in the file defaults; both sections were confirmed
    // 2026-05-01.
    const before = (await auth()).fold.stale_after;
    expect(before).toBe("2026-08-01T09:00:00Z");
    const r = await call("human", "set_file_defaults", {
      file: AUTH,
      defaults: { review_interval: "1m", owner: "team-platform" },
    });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent!.defaults).toEqual({
      owner: "team-platform",
      review_interval: "1M",
    });
    const md = await bundle.read(AUTH);
    expect(md).toContain("defaults: { owner: team-platform, review_interval: 1M }");
    expect((await auth()).fold.stale_after).toBe("2026-06-01T09:00:00Z");

    // read_note hands them to the editor.
    const note = await call("human", "read_note", { file: AUTH });
    expect(note.structuredContent!.defaults).toEqual({
      owner: "team-platform",
      review_interval: "1M",
    });
  });

  it("removes a value with null", async () => {
    await call("human", "set_file_defaults", {
      file: AUTH,
      defaults: { review_interval: null },
    });
    expect(await bundle.read(AUTH)).not.toContain("defaults:");
  });

  it("refuses a ceiling below a section's curation, and an agent; writes nothing", async () => {
    const head = await bundle.git(["rev-parse", "HEAD"]);
    const below = await call("human", "set_file_defaults", {
      file: AUTH,
      defaults: { curation_cap: "human_only" },
    });
    expect(below.isError).toBe(true);
    expect(JSON.stringify(below)).toContain("sec-b1e8d4");
    const agent = await call("agent", "set_file_defaults", {
      file: AUTH,
      defaults: { owner: "x" },
    });
    expect(agent.isError).toBe(true);
    expect(await bundle.git(["rev-parse", "HEAD"])).toBe(head);
  });
});

// ADR 0095, the tripwire through the real write paths: an OKF v0.3 reader
// counts only confirmations not older than `generated.at`. Both sides in one
// test: a change of text moves `generated`, a confirmation does not, and the
// reader then sees what taflux sees.
describe("an OKF v0.3 reader reads a confirmed note as human-reviewed (ADR 0095)", () => {
  const generatedLine = async (): Promise<string> =>
    (await bundle.read(AUTH)).split("\n").find((l) => l.startsWith("generated:")) ?? "";

  it("a new text moves generated, the confirmation keeps it, and the reader agrees with the fold", async () => {
    const seeded = await generatedLine();
    const w = await call("agent", "write_section", {
      file: AUTH,
      section_id: "sec-b1e8d4",
      body: "The client timeout is 45 seconds.",
    });
    expect(w.isError).toBeFalsy();
    const written = await generatedLine();
    expect(written).not.toBe(seeded);
    expect(consumerView(await bundle.read(AUTH)).tier).toBe("unverified");

    const c = await call("human", "confirm_section", {
      file: AUTH,
      section_id: "sec-b1e8d4",
      seen_hash: await seenNow(bundle.root, AUTH, "sec-b1e8d4"),
      seen_classification: "internal",
    });
    expect(c.isError).toBeFalsy();
    expect(await generatedLine()).toBe(written);
    expect((await auth()).fold.status).toBe("stable");
    expect(consumerView(await bundle.read(AUTH)).tier).toBe("human-reviewed");
  });
});
