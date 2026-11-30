import { describe, it, expect, beforeEach, afterEach } from "vitest";

import {
  makeBundle,
  connectAs,
  REPO_MD,
  type Bundle,
  CONFIRMER,
} from "./helpers.js";

const AUTH = "internal/guidelines/auth-service.md";

function structured(res: unknown): Record<string, unknown> {
  return (res as { structuredContent: Record<string, unknown> })
    .structuredContent;
}
function isError(res: unknown): boolean {
  return (res as { isError?: boolean }).isError === true;
}
function textOf(res: unknown): string {
  const content = (res as { content?: { text?: string }[] }).content ?? [];
  return content.map((c) => c.text ?? "").join("\n");
}

let bundle: Bundle;
beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/repo.md", REPO_MD);
  await bundle.write("schema/repo.md", REPO_MD);
});
afterEach(async () => {
  await bundle.cleanup();
});

/**
 * Turns the seeded tree into a bundle with `create_bundle`. The repository is a
 * container of bundles, so the root gets no manifest.
 */
async function migrate(): Promise<Record<string, unknown>> {
  const { client, close } = await connectAs(bundle.root, "human");
  const res = await client.callTool({
    name: "create_bundle",
    arguments: {
      path: BUNDLE_ROOT,
      readers: ["everyone"],
      maintainers: ["everyone"],
    },
  });
  await close();
  return structured(res);
}

/** The folder the seed's notes live in, and therefore the bundle. */
const BUNDLE_ROOT = "internal";

describe("M4 — bundlePaths: a folder becomes one by carrying a manifest", () => {
  it("a folder holding notes becomes a bundle, with a generated index", async () => {
    const result = await migrate();
    expect(String(result["bundle_id"])).toMatch(/^bnd_[0-9a-f]{6}$/);

    const manifest = await bundle.read(`${BUNDLE_ROOT}/.taflux.yaml`);
    expect(manifest).toContain(result["bundle_id"] as string);
    expect(manifest).toContain("everyone");

    // The generated index declares the OKF version — which is what makes
    // the bundle a bundle in its own right.
    const index = await bundle.read(`${BUNDLE_ROOT}/index.md`);
    expect(index).toContain('okf_version: "0.2"');
    expect(index).toContain("never edited by hand");

    // And nothing else. OKF §8 scopes its exception to that one key, so a
    // `type` or a producer key here would quietly break §11.3 for every
    // foreign consumer. What taflux wants to record lives in .taflux.yaml.
    const front = index.split("---")[1]!;
    expect(front.trim().split("\n")).toHaveLength(1);
    expect(front).not.toContain("bundle_id");
    expect(front).not.toContain("type:");
  });

  it("refuses to re-home an existing bundle's notes; the nesting guard already covers it (E4/5-a)", async () => {
    // A folder whose notes already carry a bundle_id must not become a bundle,
    // or edges using the old id are orphaned. The nesting guard covers this;
    // the test pins that coverage.
    const { client, close } = await connectAs(bundle.root, "human");
    await client.callTool({
      name: "create_bundle",
      arguments: {
        path: "internal",
        readers: ["everyone"],
        maintainers: ["everyone"],
      },
    });
    // internal/guidelines/* now belong to the `internal` bundle. Trying to
    // wrap them in their own bundle is refused before any manifest is written.
    const res = await client.callTool({
      name: "create_bundle",
      arguments: {
        path: "internal/guidelines",
        readers: ["everyone"],
        maintainers: ["everyone"],
      },
    });
    expect(isError(res)).toBe(true);
    const msg = JSON.stringify(structured(res));
    expect(msg).toMatch(/do not nest/);
    // Whatever the wording, the dead tool must never be named.
    expect(msg).not.toContain("migrate_bundle");
    await close();
  });

  it("refuses to make the same folder a bundle twice", async () => {
    // Creating a bundle is a governance act on a named folder, so repeating it
    // is an error.
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "create_bundle",
      arguments: {
        path: BUNDLE_ROOT,
        readers: ["everyone"],
        maintainers: ["everyone"],
      },
    });
    expect(isError(res)).toBe(true);
    await close();
  });

  it("reports bundles and ordinary folders separately", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({ name: "list_bundles", arguments: {} });
    const s = structured(res);
    const paths = (s["bundles"] as { path: string }[]).map((b) => b.path);
    expect(paths).toEqual([BUNDLE_ROOT]);
    // `internal/guidelines` holds notes but has no manifest: navigation
    // inside the bundle, never a permission boundary.
    expect(s["plain_folders"]).toContain("internal/guidelines");
    await close();
  });

  it("refuses to create a bundle inside another one", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human");
    // The repo root is already a bundle, so nothing below it may be one.
    // Otherwise the inner root index.md would sit inside the outer bundle
    // as a plain subdirectory index, which OKF §8 forbids frontmatter on.
    const res = await client.callTool({
      name: "create_bundle",
      arguments: {
        path: "internal/guidelines",
        readers: ["everyone"],
        maintainers: ["everyone"],
      },
    });
    expect(isError(res)).toBe(true);
    const message = JSON.stringify(structured(res));
    expect(message).toMatch(/bundles do not nest/);
    // Until 2026-11-18 the way out was «use `includes`»; inclusions are
    // retired (ADR 0017). The message must not send anyone there.
    expect(message).not.toMatch(/includes/);
    await close();
  });

  it("bundles sit beside each other under a container directory", async () => {
    // No migration: the repo root stays a container, and each bundle lives
    // under it. This is the layout OKF's own reference bundle uses.
    const { client, close } = await connectAs(bundle.root, "human");
    for (const path of ["bundles/retail", "bundles/wholesale"]) {
      const res = await client.callTool({
        name: "create_bundle",
        arguments: { path, readers: ["everyone"], maintainers: ["everyone"] },
      });
      expect(isError(res)).toBe(false);
    }
    const s = structured(
      await client.callTool({ name: "list_bundles", arguments: {} }),
    );
    const paths = (s["bundles"] as { path: string }[]).map((b) => b.path);
    expect(paths).toEqual(["bundles/retail", "bundles/wholesale"]);
    // Each is a bundle root in its own right and declares its own version.
    for (const p of paths) {
      expect(await bundle.read(`${p}/index.md`)).toContain(
        'okf_version: "0.2"',
      );
    }
    await close();
  });

  it("creating a bundle is human-only: opening one decides who may read", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "agent");
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).not.toContain("create_bundle");
    await close();
  });

  it("fails closed on a group nobody declared", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human");
    // A typo must lock people out, never let them in — so an undeclared
    // group contains nobody, and a bundle readable by nobody cannot be
    // narrower than its parent in any useful sense; it is simply refused.
    const res = await client.callTool({
      name: "create_bundle",
      arguments: {
        path: "bundles/inbox",
        readers: ["curatrs"],
        maintainers: ["curatrs"],
      },
    });
    expect(isError(res)).toBe(true);
    expect(JSON.stringify(structured(res))).toMatch(/do not nest|not declared/);
    await close();
  });

  it("warns when a narrower bundle shares a repository with a wider one", async () => {
    // Groups are curated next to the vocabulary. Today their members are the
    // two server-set actors; when an identity provider arrives, this table
    // changes and the rules above it do not.
    await bundle.write(
      "schema/roles.md",
      `---\ntype: schema\ngroups:\n  curators: [human]\n---\n\n# Roles\n`,
    );
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "roles"]);

    const { client, close } = await connectAs(bundle.root, "human");
    await client.callTool({
      name: "create_bundle",
      arguments: {
        path: "bundles/glossary",
        readers: ["everyone"],
        maintainers: ["everyone"],
      },
    });
    const narrow = await client.callTool({
      name: "create_bundle",
      arguments: {
        path: "bundles/inbox",
        readers: ["curators"],
        maintainers: ["curators"],
      },
    });
    expect(isError(narrow)).toBe(false);
    expect(structured(narrow)["readers"]).toEqual(["curators"]);

    // Allowed — there are legitimate intermediate states, most obviously the
    // days before a planned repository cut. But said out loud: `readers` is
    // honoured by taflux, not by git, and anyone who may clone this
    // repository reads both bundles, history included.
    const warnings = structured(narrow)["warnings"] as string[];
    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings.join("\n")).toMatch(/tool-deep only/);
    expect(warnings.join("\n")).toMatch(/own repository/);
    await close();
  });

  it("says nothing when every bundle in the repository reads alike", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    await client.callTool({
      name: "create_bundle",
      arguments: {
        path: "bundles/a",
        readers: ["everyone"],
        maintainers: ["everyone"],
      },
    });
    const second = await client.callTool({
      name: "create_bundle",
      arguments: {
        path: "bundles/b",
        readers: ["everyone"],
        maintainers: ["everyone"],
      },
    });
    expect(structured(second)["warnings"]).toEqual([]);
    await close();
  });
});

describe("M4 — the inbox: the target is stated at creation, the human confirms", () => {
  it("a new note lands in the inbox carrying its proposed destination", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "agent");
    const res = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: "internal/guidelines/retention.md",
        title: "Retention",
        body: "Project documents are kept for ten years.",
        type: "guideline",
        classification: "internal",
        target_bundle: "internal/guidelines",
      },
    });
    expect(isError(res)).toBe(false);
    const s = structured(res);
    expect(s["file"]).toBe(`${BUNDLE_ROOT}/inbox/retention.md`);
    const placement = s["placement"] as { proposed_location: string };
    expect(placement.proposed_location).toBe("internal/guidelines");

    // The proposal is in the header's taflux block (it was in the sidecar
    // before taflux-okf/1) — the note already knows where it is going.
    expect(await bundle.read(`${BUNDLE_ROOT}/inbox/retention.md`)).toContain(
      "proposed_location: internal/guidelines",
    );
    await close();
  });

  it("the inbox is indexed and findable — no drafting shelf nobody looks into", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "agent");
    await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: "notes.md",
        target_bundle: BUNDLE_ROOT,
        title: "Expense limits",
        body: "Meals abroad are capped at sixty francs.",
        type: "guideline",
        classification: "internal",
      },
    });
    const found = structured(
      await client.callTool({
        name: "search_knowledge",
        arguments: { query: "expense limits meals" },
      }),
    );
    const hits = found["hits"] as { file: string }[];
    expect(hits.some((h) => h.file.startsWith(`${BUNDLE_ROOT}/inbox/`))).toBe(
      true,
    );
    await close();
  });

  it("adding a section to an existing note is not an act of placement", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "agent");
    const res = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: AUTH,
        title: "Retries",
        body: "Three attempts, exponential backoff.",
        type: "guideline",
        classification: "internal",
        // The note already sits in the root bundle here, so this
        // asks for a different one.
        target_bundle: "internal/guidelines",
      },
    });
    // The section stays with its note: moving a filed note is a separate,
    // human act.
    expect(structured(res)["file"]).toBe(AUTH);
    // But the discarded request is reported, not dropped in silence — the
    // caller asked for one reader circle and got another.
    const placement = structured(res)["placement"] as {
      ignored_target?: string;
    };
    expect(placement.ignored_target).toBe("internal/guidelines");
    expect(textOf(res)).toMatch(/was NOT applied/);
    await close();
  });

  it("says nothing when the target agrees with where the note already is", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: AUTH,
        title: "Retries",
        body: "Three attempts, exponential backoff.",
        type: "guideline",
        classification: "internal",
        // The note sits in the repo-root bundle, and that is what is
        // asked for, so there is nothing to report.
        target_bundle: "",
      },
    });
    expect(structured(res)["placement"]).toBeUndefined();
    await close();
  });

  it("filing is one human act: a real move in one commit", async () => {
    await migrate();
    const agent = await connectAs(bundle.root, "agent");
    await agent.client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: "retention.md",
        title: "Retention",
        body: "Project documents are kept for ten years.",
        type: "guideline",
        classification: "internal",
        target_bundle: "internal/guidelines",
      },
    });
    await agent.close();

    const human = await connectAs(bundle.root, "human");
    const queue = structured(
      await human.client.callTool({ name: "list_review_queue", arguments: {} }),
    );
    const inbox = queue["inbox"] as {
      file: string;
      proposed_location: string;
    }[];
    expect(inbox[0]!.file).toBe(`${BUNDLE_ROOT}/inbox/retention.md`);
    expect(inbox[0]!.proposed_location).toBe("internal/guidelines");

    const res = await human.client.callTool({
      name: "file_note",
      arguments: {
        from: `${BUNDLE_ROOT}/inbox/retention.md`,
        to: "internal/guidelines",
      },
    });
    expect(isError(res)).toBe(false);
    expect(structured(res)["to"]).toBe("internal/guidelines/retention.md");

    // One commit, and git records it as a rename — the honest shape: the note
    // did not die and get reborn, it moved. Before taflux-okf/1 the sidecar
    // moved with it; there is one file now, and no sidecar anywhere.
    const files = await bundle.git([
      "show",
      "--name-status",
      "--format=",
      "HEAD",
    ]);
    expect(files).toMatch(
      /R\d*\s+internal\/inbox\/retention\.md\s+internal\/guidelines\/retention\.md/,
    );
    expect(files).not.toMatch(/\.meta\.yaml/);

    // The proposal is spent; leaving it would point at the folder the note
    // now sits in.
    expect(await bundle.read("internal/guidelines/retention.md")).not.toContain(
      "proposed_location",
    );
    await human.close();
  });

  it("files into the bundle root, whose path is the bundle's own folder", async () => {
    // The root is a legitimate destination and the only bundle whose path
    // is "". Joining it with a slash unconditionally yields an absolute
    // path, which the confinement check rejects — so this case has to be
    // tested separately from every other destination.
    await migrate();
    const agent = await connectAs(bundle.root, "agent");
    await agent.client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: "retention.md",
        target_bundle: BUNDLE_ROOT,
        title: "Retention",
        body: "Kept ten years.",
        type: "guideline",
        classification: "internal",
      },
    });
    await agent.close();

    const human = await connectAs(bundle.root, "human");
    const res = await human.client.callTool({
      name: "file_note",
      // The empty string used to mean "the repo root", which was also the
      // bundle root. The repository is a container now, so filing to ""
      // would put the note outside every bundle — the destination is the
      // bundle's own folder.
      arguments: { from: `${BUNDLE_ROOT}/inbox/retention.md`, to: BUNDLE_ROOT },
    });
    expect(isError(res)).toBe(false);
    expect(structured(res)["to"]).toBe(`${BUNDLE_ROOT}/retention.md`);
    expect(await bundle.read(`${BUNDLE_ROOT}/retention.md`)).toContain(
      "Retention",
    );
    await human.close();
  });

  it("moves an already-filed note into an ordinary folder", async () => {
    // The filing rule is "no incoming references", not "comes from the inbox".
    // A plain folder inside a bundle is a valid destination.
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "file_note",
      arguments: { from: AUTH, to: "internal/archiv" },
    });
    expect(isError(res)).toBe(false);
    expect(structured(res)["to"]).toBe("internal/archiv/auth-service.md");
    expect(await bundle.read("internal/archiv/auth-service.md")).toContain(
      "Auth Service",
    );
    // Still the same bundle: an ordinary folder is not a boundary.
    const tree = structured(
      await client.callTool({ name: "list_bundles", arguments: {} }),
    );
    expect((tree["bundles"] as { path: string }[]).map((b) => b.path)).toEqual([
      BUNDLE_ROOT,
    ]);
    expect(tree["plain_folders"]).toContain("internal/archiv");
    await close();
  });

  it("filing is human-only, and an agent cannot even see the tool", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "agent");
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).not.toContain("file_note");
    await close();
  });

  // Until 2026-11-09: «refuses a real move once anything points at the
  // note, and names the path» (supersession). References are now taken
  // along; here both ends are in one bundle, so the edge keeps its address.
  it("moves a note something points at; inside one bundle the edge stays as it is", async () => {
    await migrate();
    const human = await connectAs(bundle.root, "human");
    await human.client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: "retention.md",
        title: "Retention",
        body: "Kept ten years.",
        type: "guideline",
        classification: "internal",
        target_bundle: "internal/guidelines",
      },
    });
    // Point an existing note at it.
    const note = structured(
      await human.client.callTool({
        name: "read_note",
        arguments: { file: `${BUNDLE_ROOT}/inbox/retention.md` },
      }),
    );
    const target = (note["sections"] as { id: string }[])[0]!.id;
    await human.client.callTool({
      name: "set_relation",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        rel: "see_also",
        target: `${BUNDLE_ROOT}/inbox/retention.md#${target}`,
      },
    });

    const res = await human.client.callTool({
      name: "file_note",
      arguments: {
        from: `${BUNDLE_ROOT}/inbox/retention.md`,
        to: "internal/guidelines",
      },
    });
    expect(isError(res)).toBe(false);
    expect(structured(res)["retargeted"]).toBe(0);
    // The edge resolves at the new place.
    const rel = structured(
      await human.client.callTool({
        name: "list_relations",
        arguments: { file: AUTH, section_id: "sec-a01f22" },
      }),
    );
    const edge = (
      rel["relations"] as { rel: string; file: string; dangling: boolean }[]
    ).find((r) => r.rel === "see_also")!;
    expect(edge.dangling).toBe(false);
    expect(edge.file).toBe("internal/guidelines/retention.md");
    await human.close();
  });
});

describe("M4 — addressing survives a move", () => {
  /** A second note in the same bundle, to point at across files. */
  async function otherNote(): Promise<{ file: string; id: string }> {
    const { client, close } = await connectAs(bundle.root, "human");
    const res = structured(
      await client.callTool({
        name: "create_section",
        arguments: {
          note_title: "",
          file: "retention.md",
          target_bundle: BUNDLE_ROOT,
          title: "Retention",
          body: "Kept ten years.",
          type: "guideline",
          classification: "internal",
        },
      }),
    );
    await close();
    return { file: String(res["file"]), id: String(res["section_id"]) };
  }

  it("stores the bundle id as the address across files, and no path at all", async () => {
    await migrate();
    const other = await otherNote();
    const { client, close } = await connectAs(bundle.root, "human");
    await client.callTool({
      name: "set_relation",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        rel: "see_also",
        target: `${other.file}#${other.id}`,
      },
    });
    // Before taflux-okf/1 the sidecar stored `target: bnd_…:sec-…` plus a
    // `target_path` hint. The edge is `{type,to,state}` now (entwurf §2.5):
    // the address is bundle id and section id, with no path to go stale.
    const md = await bundle.read(AUTH);
    expect(md).toMatch(
      new RegExp(
        // `proposed` since 2026-11-27 (ADR 0048, point 2), a person's too.
        `\\{ type: see_also, to: bnd_[0-9a-f]{6}:${other.id}, state: proposed \\}`,
      ),
    );
    expect(md).not.toContain(other.file);
    await close();
  });

  it("stores a same-file edge by section id alone", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human");
    await client.callTool({
      name: "set_relation",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        rel: "see_also",
        target: `${AUTH}#sec-b1e8d4`,
      },
    });
    expect(await bundle.read(AUTH)).toContain("to: sec-b1e8d4");
    await close();
  });

  it("a git mv needs no repair: the reference resolves by id, the confirmation stands", async () => {
    // Before taflux-okf/1 a move left a stale `target_path`, and the next
    // resolution repaired it in its own commit. With no path stored there is
    // nothing to repair; this pins that a move costs neither the reference
    // nor the confirmation of the section that holds it.
    await migrate();
    const other = await otherNote();
    const human = await connectAs(bundle.root, "human");
    await human.client.callTool({
      name: "set_relation",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        rel: "see_also",
        target: `${other.file}#${other.id}`,
      },
    });
    // Confirm it, so a repair would have a confirmation it could wrongly
    // destroy (a new edge reopens its owner first). Confirming needs a
    // signed-in person (ADR 0014).
    const confirmer = await connectAs(bundle.root, "human", {
      person: CONFIRMER,
    });
    const confirmed = await confirmer.client.callTool({
      name: "confirm_section",
      arguments: { file: AUTH, section_id: "sec-a01f22" },
    });
    expect(isError(confirmed)).toBe(false);
    await confirmer.close();
    await human.close();
    const before = await bundle.read(AUTH);

    // Move the target outside taflux, the way a person reorganising would.
    await bundle.git(["mv", other.file, "internal/guidelines/aufbewahrung.md"]);
    await bundle.git(["commit", "-q", "-m", "reorganise"]);
    const head = await bundle.git(["rev-parse", "HEAD"]);

    const second = await connectAs(bundle.root, "human");
    await second.client.callTool({ name: "rebuild_index", arguments: {} });
    const s = structured(
      await second.client.callTool({
        name: "list_relations",
        arguments: { file: AUTH, section_id: "sec-a01f22" },
      }),
    );
    const edge = (
      s["relations"] as { rel: string; file: string; dangling: boolean }[]
    ).find((r) => r.rel === "see_also")!;
    expect(edge.dangling).toBe(false);
    expect(edge.file).toBe("internal/guidelines/aufbewahrung.md");
    // Nothing was written: no repair commit, the file is byte-identical.
    expect(await bundle.git(["rev-parse", "HEAD"])).toBe(head);
    expect(await bundle.read(AUTH)).toBe(before);

    const read = structured(
      await second.client.callTool({
        name: "read_section",
        arguments: { file: AUTH, section_id: "sec-a01f22" },
      }),
    )["derived"] as { trust: string };
    expect(read.trust).toBe("confirmed");
    await second.close();
  });
});

describe("M4 — reach, visibility and the referrer register", () => {
  /** A container layout: two bundles side by side, neither inside the other. */
  async function twoBundles(): Promise<void> {
    const { client, close } = await connectAs(bundle.root, "human");
    for (const path of ["bundles/alpha", "bundles/beta", "bundles/inbox"]) {
      const res = await client.callTool({
        name: "create_bundle",
        arguments: { path, readers: ["everyone"], maintainers: ["everyone"] },
      });
      expect(isError(res)).toBe(false);
    }
    await close();
  }

  // Until 2026-11-18: «refuses a reference into a bundle this one did not
  // include» (visibility, with `includes` as the way out). Inclusions are
  // retired (ADR 0017); an edge may cross into any bundle the person may
  // read, and is stored with the far bundle's id. Asserted the other way
  // round, so that bringing the rule back is a decision, not a cleanup.
  it("accepts a reference into another bundle, stored with that bundle's id", async () => {
    await twoBundles();
    const { client, close } = await connectAs(bundle.root, "human");

    // One note in each bundle; neither relates to the other.
    const ids: Record<string, { file: string; id: string }> = {};
    for (const ns of ["bundles/alpha", "bundles/beta"]) {
      await client.callTool({
        name: "create_section",
        arguments: {
          note_title: "",
          file: `${ns.split("/")[1]}-note.md`,
          title: `Note in ${ns}`,
          body: "Something worth pointing at.",
          type: "guideline",
          classification: "internal",
          target_bundle: ns,
        },
      });
      const inboxFile = `${ns}/inbox/${ns.split("/")[1]}-note.md`;
      await client.callTool({
        name: "file_note",
        arguments: { from: inboxFile, to: ns },
      });
      const file = `${ns}/${ns.split("/")[1]}-note.md`;
      const note = structured(
        await client.callTool({ name: "read_note", arguments: { file } }),
      );
      ids[ns] = { file, id: (note["sections"] as { id: string }[])[0]!.id };
    }

    const res = await client.callTool({
      name: "set_relation",
      arguments: {
        file: ids["bundles/alpha"]!.file,
        section_id: ids["bundles/alpha"]!.id,
        rel: "see_also",
        target: `${ids["bundles/beta"]!.file}#${ids["bundles/beta"]!.id}`,
      },
    });
    expect(isError(res), JSON.stringify(structured(res))).toBe(false);
    const beta = (
      structured(
        await client.callTool({ name: "list_bundles", arguments: {} }),
      )["bundles"] as { path: string; bundle_id: string }[]
    ).find((b) => b.path === "bundles/beta")!;
    expect(await bundle.read(ids["bundles/alpha"]!.file)).toContain(
      `to: ${beta.bundle_id}:${ids["bundles/beta"]!.id}`,
    );
    await close();
  });

  it("publishes the references that leave a bundle, and resolves them", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human");
    // One bundle, so every edge stays inside it: the register is written
    // and empty, which is the state that must not be confused with
    // "not built yet".
    await client.callTool({
      name: "set_relation",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        rel: "see_also",
        target: `${AUTH}#sec-b1e8d4`,
      },
    });
    const register = await bundle.read(`${BUNDLE_ROOT}/.taflux-referrers.yaml`);
    expect(register).toContain("bundle_id:");
    expect(register).toMatch(/references:\s*\[\s*\]/);

    const run = structured(
      await client.callTool({ name: "resolve_referrers", arguments: {} }),
    );
    expect(run["broken"]).toEqual([]);
    await close();
  });
});

describe("M4 — vocabulary management", () => {
  it("lists every term with the count that makes a merge honest", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human");
    const s = structured(
      await client.callTool({ name: "list_vocabulary", arguments: {} }),
    );
    const terms = s["terms"] as {
      kind: string;
      term: string;
      usage: number;
      synonyms: string[];
    }[];
    const guideline = terms.find(
      (t) => t.kind === "type" && t.term === "guideline",
    );
    expect(guideline!.usage).toBe(1);
    const principle = terms.find(
      (t) => t.kind === "type" && t.term === "principle",
    );
    expect(principle!.usage).toBe(0);
    expect(principle!.synonyms).toContain("grundsatz");
    await close();
  });

  it("previews a merge before rewriting anything", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human");
    const preview = structured(
      await client.callTool({
        name: "merge_vocabulary_terms",
        arguments: { kind: "type", from: "guideline", into: "principle" },
      }),
    );
    expect(preview["preview"]).toBe(true);
    expect((preview["sites"] as unknown[]).length).toBe(1);
    // Nothing was written.
    expect(await bundle.read(AUTH)).toContain("type: guideline");

    const done = structured(
      await client.callTool({
        name: "merge_vocabulary_terms",
        arguments: {
          kind: "type",
          from: "guideline",
          into: "principle",
          confirm: true,
        },
      }),
    );
    expect(done["preview"]).toBe(false);
    expect(await bundle.read(AUTH)).toContain("type: principle");
    // The old term survives as a synonym, so every reference to it still
    // resolves — a merge renames, it does not erase.
    expect(await bundle.read("schema/vocabulary.md")).toContain("guideline");
    await close();
  });

  it("refuses to remove a term still in use, and reports where", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human");
    const res = structured(
      await client.callTool({
        name: "remove_vocabulary_term",
        arguments: { kind: "type", term: "guideline" },
      }),
    );
    expect((res["sites"] as unknown[]).length).toBe(1);
    expect(res["commit"]).toBeUndefined();

    // An unused one goes.
    const gone = structured(
      await client.callTool({
        name: "remove_vocabulary_term",
        arguments: { kind: "type", term: "principle" },
      }),
    );
    expect(gone["sites"]).toBeUndefined();
    expect(await bundle.read("schema/vocabulary.md")).not.toContain(
      "principle",
    );
    await close();
  });

  it("vocabulary management is human-only", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).not.toContain("merge_vocabulary_terms");
    expect(names).not.toContain("remove_vocabulary_term");
    // Reading it is not.
    expect(names).toContain("list_vocabulary");
    await close();
  });
});

describe("M4 — the actor filter, not a second protocol", () => {
  it("an agent sees nineteen tools, a human fifty-eight", async () => {
    const agent = await connectAs(bundle.root, "agent");
    const human = await connectAs(bundle.root, "human");
    const agentTools = (await agent.client.listTools()).tools.map(
      (t) => t.name,
    );
    const humanTools = (await human.client.listTools()).tools.map(
      (t) => t.name,
    );

    // set_heading is offered to both (renaming is a natural agent request).
    // set_relation_note too: an agent gives the reason for its proposal
    // (17 before the edge note, 2026-11-09).
    // set_note_title for both since 2026-11-13 (18 and 41 before).
    // propose_change is offered in filtering trust spaces only (Schritt 11).
    expect(agentTools).toHaveLength(19);
    expect(agentTools).not.toContain("propose_change");
    // Human-only additions: free_section and list_quarantine (E5-a §3.4), then
    // adopt_unaddressed_sections, then request_review (a person asks for a
    // fresh review) and set_file_defaults (36 before 2026-11-09); then
    // set_relation_note (38 before); then resolve_contradiction, human only
    // (39 before, docs/entwurf/vorrang.md); then supersede_note, human only (40
    // before, 2026-11-11); then get_accountability and set_accountability,
    // human only (42 before, 2026-11-17). On 2026-11-18 set_operator went
    // and set_bundle_roles came (ADR 0014): still 44. Then
    // run_review_cycle, human only (44 before, 2026-11-19, ADR 0023).
    // apply_proposal, human only (Schritt 9, 2026-11-20; 45 before).
    // find_sections and directory_overview, human only: the editor's lists
    // from the directory (Schritt 10, 2026-11-21; 46 before); note_context
    // (Stufe 4, same day; 48 before); check_consistency, human only (same
    // day; 49 before); list_open_contradictions, human only (ADR 0037,
    // 2026-11-23; 50 before); list_inbox, human only (Aufgabe C,
    // 2026-11-23; 51 before); list_edge_proposals and settle_relation,
    // human only (C5, 2026-11-26,
    // docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-88b88e0; 52 before);
    // request_exception, list_exception_requests and decide_exception,
    // human only (ADR 0047, 2026-11-26; 54 before); list_lapsed_exceptions,
    // human only (E3a, 2026-11-27; 57 before); check_bundle and
    // recompute_vectors, human only (ADR 0064, 2026-11-30; 58 before);
    // list_operational_notices and mark_operational_notice_done, human only (ADR 0065,
    // same day; 60 before).
    expect(humanTools).toHaveLength(62);
    expect(agentTools).not.toContain("list_operational_notices");
    expect(agentTools).not.toContain("mark_operational_notice_done");
    expect(agentTools).not.toContain("check_bundle");
    expect(agentTools).not.toContain("recompute_vectors");
    expect(agentTools).not.toContain("list_lapsed_exceptions");
    expect(agentTools).not.toContain("request_exception");
    expect(agentTools).not.toContain("list_exception_requests");
    expect(agentTools).not.toContain("decide_exception");
    expect(agentTools).not.toContain("list_edge_proposals");
    expect(agentTools).not.toContain("settle_relation");
    expect(agentTools).not.toContain("list_inbox");
    expect(agentTools).toContain("list_review_queue");
    expect(agentTools).not.toContain("list_open_contradictions");
    expect(agentTools).not.toContain("check_consistency");
    expect(agentTools).not.toContain("note_context");
    expect(agentTools).not.toContain("find_sections");
    expect(agentTools).not.toContain("directory_overview");
    expect(agentTools).not.toContain("apply_proposal");
    expect(agentTools).not.toContain("run_review_cycle");
    expect(agentTools).not.toContain("resolve_contradiction");
    expect(agentTools).not.toContain("supersede_note");
    expect(agentTools).not.toContain("adopt_unaddressed_sections");
    expect(agentTools).not.toContain("request_review");
    expect(agentTools).not.toContain("set_file_defaults");
    // One rule set, one code path: everything an agent may do, a human may
    // do. The difference is only what is withheld.
    for (const t of agentTools) expect(humanTools).toContain(t);

    // App-only tools are available to the human channel only; the model side
    // loses nothing.
    for (const appOnly of ["get_delivery_status", "list_deliveries"]) {
      expect(humanTools).toContain(appOnly);
      expect(agentTools).not.toContain(appOnly);
    }

    // Governance acts are the withheld ones, and they are not merely
    // refused on call — an agent cannot see that they exist.
    for (const t of [
      "create_bundle",
      "file_note",
      "merge_vocabulary_terms",
      "remove_vocabulary_term",
      "resolve_referrers",
      "set_bundle_roles",
    ]) {
      expect(humanTools).toContain(t);
      expect(agentTools).not.toContain(t);
    }

    // And the removed one is gone from both.
    expect(humanTools).not.toContain("split_section");
    await agent.close();
    await human.close();
  });
});

describe("M4 — attribution is asked for where the claim is made", () => {

  it("a signed-in person confirms under her own name", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human", {
      person: CONFIRMER,
    });
    const res = await client.callTool({
      name: "confirm_section",
      arguments: { file: AUTH, section_id: "sec-b1e8d4" },
    });
    expect(isError(res)).toBe(false);
    expect(await bundle.read(AUTH)).toMatch(/by: human:mmuster/);
    await close();
  });

  it("an operator in schema/repo.md has no effect, and set_operator is gone", async () => {
    await bundle.write(
      "schema/repo.md",
      "---\ntype: schema\noperator: human:mmuster\n---\n\n## Repo\n",
    );
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human");
    expect((await client.listTools()).tools.map((t) => t.name)).not.toContain(
      "set_operator",
    );
    // Until ADR 0051 this ran without a person and the confirmation was
    // refused (confirm_needs_sign_in). Since then every server has a
    // person; what counts is unchanged: nothing goes under the operator.
    await client.callTool({
      name: "confirm_section",
      arguments: { file: AUTH, section_id: "sec-b1e8d4" },
    });
    // The section confirmed here names no operator (the other section of
    // the seed was confirmed by mmuster beforehand).
    expect(await bundle.read(AUTH)).not.toMatch(/id: sec-b1e8d4[^\n]*human:mmuster/);
    await close();
  });

  it("an agent may not set roles", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "agent");
    expect((await client.listTools()).tools.map((t) => t.name)).not.toContain(
      "set_bundle_roles",
    );
    await close();
  });

  it("a new bundle names its roles and no operator", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    await client.callTool({
      name: "create_bundle",
      arguments: {
        path: "bundles/b",
        readers: ["everyone"],
        maintainers: ["everyone"],
      },
    });
    const manifest = await bundle.read("bundles/b/.taflux.yaml");
    expect(manifest).not.toContain("operator");
    expect(manifest).toMatch(/maintainers:\s*\n\s*- everyone/);
    await close();
  });
});

describe("M4 — a near-duplicate is reported where the caller will see it", () => {
  it("names the existing note in the text, not only in structuredContent", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "agent");

    const body =
      "Das Finanzamt ist die für die Steuerverwaltung zuständige Behörde. " +
      "Es veranlagt die Einkommenssteuer und erlässt Steuerbescheide.";

    const first = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: "finanzamt_master_summary.md",
        target_bundle: BUNDLE_ROOT,
        title: "Zusammenfassung: Finanzamt",
        body,
        type: "guideline",
        classification: "internal",
      },
    });
    expect(isError(first)).toBe(false);

    // A second call under a different filename with the same content — the
    // exact shape of an agent that retried instead of continuing.
    const second = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: "finanzamt_summary.md",
        target_bundle: BUNDLE_ROOT,
        title: "Zusammenfassung: Finanzamt",
        body,
        type: "guideline",
        classification: "internal",
      },
    });
    expect(isError(second)).toBe(false);

    // It is not refused — the concept is explicit that this proposes and
    // never writes state; a human decides. But the caller has to be told,
    // and an agent reads the text.
    const text = textOf(second);
    expect(text).toMatch(/POSSIBLE DUPLICATE/);
    expect(text).toMatch(/superseded_by/);
    expect(structured(second)["staleness_proposal"]).toBeTruthy();
    await close();
  });
});

describe("M4 — a failed commit leaves nothing behind", () => {
  it("refuses to start against a directory that is not a git repository", async () => {
    const { assertBundleRootIsRepo } = await import("../src/server.js");
    await expect(
      assertBundleRootIsRepo(
        { isRepo: async () => false },
        "/tmp/taflux/knowledge",
      ),
    ).rejects.toThrow(/not a git repository/);
    // And the message says how to fix it, rather than only what is wrong.
    await expect(
      assertBundleRootIsRepo({ isRepo: async () => false }, "/tmp/x"),
    ).rejects.toThrow(/git init/);
    await expect(
      assertBundleRootIsRepo({ isRepo: async () => true }, "/tmp/x"),
    ).resolves.toBeUndefined();
  });

  it("rolls the new note back when the commit fails", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human");

    // Break git the way an uninitialised bundle root does: the write
    // succeeds, the commit cannot.
    await bundle.git(["config", "core.hooksPath", "/nonexistent-hooks"]);
    const { rm } = await import("node:fs/promises");
    await rm(`${bundle.root}/.git`, { recursive: true, force: true });

    const res = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: "finanzamt_master_summary.md",
        target_bundle: BUNDLE_ROOT,
        title: "Zusammenfassung: Finanzamt",
        body: "Das Finanzamt veranlagt die Einkommenssteuer.",
        type: "guideline",
        classification: "internal",
      },
    });
    expect(isError(res)).toBe(true);

    // The point: nothing is left on disk. Otherwise the caller sees an
    // error, finds the file exists anyway, and retries under a different
    // name — which is how one instruction becomes two notes.
    const { readFile } = await import("node:fs/promises");
    await expect(
      readFile(
        `${bundle.root}/${BUNDLE_ROOT}/inbox/finanzamt_master_summary.md`,
        "utf8",
      ),
    ).rejects.toThrow();
    await expect(
      readFile(
        `${bundle.root}/${BUNDLE_ROOT}/inbox/finanzamt_master_summary.meta.yaml`,
        "utf8",
      ),
    ).rejects.toThrow();
    await close();
  });
});

describe("M4 — a note created without a type stays editable", () => {
  it("commits the placeholder and accepts the write that fixes it", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human");

    // No `type`: the write path commits a placeholder on purpose, flags it,
    // and tells the caller to re-type the section.
    const created = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: "finanzamt.md",
        target_bundle: BUNDLE_ROOT,
        title: "Zusammenfassung: Finanzamt",
        body: "Das Finanzamt veranlagt die Einkommenssteuer.",
        classification: "internal",
      },
    });
    expect(isError(created)).toBe(false);
    const flag = structured(created)["review_flag"] as { action: string };
    expect(flag.action).toMatch(/set_section_state/);

    // …and that instruction has to be followable. It was not: the gate
    // refused every write to the file because the placeholder is not a
    // curated term, so the note was frozen by the very rule meant to get it
    // reviewed.
    const file = String(structured(created)["file"]);
    const sectionId = String(structured(created)["section_id"]);
    const retyped = await client.callTool({
      name: "set_section_state",
      arguments: {
        file,
        section_id: sectionId,
        patch: { type: "guideline" },
      },
    });
    expect(isError(retyped)).toBe(false);
    // The type sits on the section line (it was in the sidecar before
    // taflux-okf/1).
    expect(await bundle.read(file)).toContain(
      `id: ${sectionId}, type: guideline`,
    );
    await close();
  });

  it("still refuses a type that is neither curated nor the placeholder", async () => {
    // Tolerating the placeholder must not open the door generally.
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: "x.md",
        title: "X",
        body: "Text.",
        type: "erfundener_typ",
        classification: "internal",
      },
    });
    expect(isError(res)).toBe(true);
    await close();
  });
});

describe("M4 — a term can be corrected, not only created", () => {
  it("renames across notes without leaving the old spelling behind", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human");
    // Preview first, like a merge: it rewrites many files at once.
    const preview = await client.callTool({
      name: "rename_vocabulary_term",
      arguments: { kind: "type", from: "guideline", to: "richtlinie" },
    });
    expect(structured(preview)["preview"]).toBe(true);

    const done = await client.callTool({
      name: "rename_vocabulary_term",
      arguments: {
        kind: "type",
        from: "guideline",
        to: "richtlinie",
        confirm: true,
      },
    });
    expect(isError(done)).toBe(false);

    const vocab = await bundle.read("schema/vocabulary.md");
    expect(vocab).toContain("richtlinie");
    // The difference from a merge: the old spelling is gone, not kept as a
    // synonym. Keeping it would enshrine the mistake being corrected.
    expect(vocab).not.toMatch(/^\s*- (type: )?guideline\s*$/m);
    expect(vocab).not.toMatch(/synonyms:[\s\S]*guideline/);
    await close();
  });

  // ADR 0044: the new name of a relation keeps its name from the other end;
  // without it the rename was refused (`vocab_reverse_required`).
  it("a renamed relation keeps its reverse name", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human");
    const done = await client.callTool({
      name: "rename_vocabulary_term",
      arguments: {
        kind: "relation",
        from: "see_also",
        to: "siehe_auch",
        confirm: true,
      },
    });
    expect(isError(done), JSON.stringify(structured(done))).toBe(false);
    const listed = await client.callTool({ name: "list_vocabulary", arguments: {} });
    const terms = structured(listed)["terms"] as { term: string; reverse?: string }[];
    expect(terms.find((t) => t.term === "siehe_auch")?.reverse).toBe("see also");
    await close();
  });

  it("refuses a rename onto a name that already resolves", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human");
    await client.callTool({
      name: "add_vocabulary_term",
      arguments: { kind: "type", term: "richtlinie" },
    });
    const res = await client.callTool({
      name: "rename_vocabulary_term",
      arguments: { kind: "type", from: "guideline", to: "richtlinie" },
    });
    expect(isError(res)).toBe(true);
    // …and names the operation that is right for two names meaning one thing.
    expect(JSON.stringify(structured(res))).toMatch(/merge_vocabulary_terms/);
    await close();
  });

  it("sets and corrects a description", async () => {
    await migrate();
    const { client, close } = await connectAs(bundle.root, "human");
    await client.callTool({
      name: "describe_vocabulary_term",
      arguments: {
        kind: "type",
        term: "guideline",
        description: "Eine Regel, der Menschen folgen.",
      },
    });
    expect(await bundle.read("schema/vocabulary.md")).toContain(
      "Eine Regel, der Menschen folgen.",
    );
    // Correctable, not write-once: a definition nobody can improve stays wrong.
    await client.callTool({
      name: "describe_vocabulary_term",
      arguments: { kind: "type", term: "guideline", description: "Kürzer." },
    });
    const vocab = await bundle.read("schema/vocabulary.md");
    expect(vocab).toContain("Kürzer.");
    expect(vocab).not.toContain("Eine Regel, der Menschen folgen.");
    await close();
  });
});

describe("the tree's shape is reported on read and refused on write", () => {
  it("list_bundles names a root manifest without breaking the repo", async () => {
    // The read path must work on a broken tree, otherwise a root manifest (from
    // older versions) could not be repaired with `git mv`. No tool creates a
    // root manifest any more, so it is written directly.
    await migrate();
    await bundle.write(
      ".taflux.yaml",
      "bundle_id: bnd_aa0011\nreaders: [everyone]\n",
    );
    // A manifest counts from its commit (ADR 0060).
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "root manifest"]);
    const { client, close } = await connectAs(bundle.root, "human");
    try {
      const res = await client.callTool({
        name: "list_bundles",
        arguments: {},
      });
      expect(isError(res)).toBe(false);
      const warnings = (structured(res)["warnings"] as string[]) ?? [];
      expect(warnings.join(" ")).toMatch(/container of bundles/);
      // The same findings, named for a client that shows them in its own
      // language: one entry per sentence, in the same order.
      const findings = structured(res)["findings"] as {
        reason: string;
        params: Record<string, unknown>;
        message: string;
      }[];
      expect(findings.map((f) => f.message)).toEqual(warnings);
      // The root manifest first, then the tree's findings: the bundle below
      // the root, and each note that now lies in both.
      expect(findings[0]).toMatchObject({
        reason: "tree_root_manifest",
        params: { manifest: ".taflux.yaml", dir: "bundles" },
      });
      expect(findings).toContainEqual(
        expect.objectContaining({
          reason: "tree_nested",
          params: { path: BUNDLE_ROOT, outer: "" },
        }),
      );
      expect(findings).toContainEqual(
        expect.objectContaining({ reason: "tree_several_bundles" }),
      );
    } finally {
      await close();
    }
  });

  it("create_bundle refuses to add a second bundle under a root one", async () => {
    // The write half, and the reason the read half only warns: adding here
    // would produce exactly the state OKF has no notion of — a bundle inside
    // a bundle. The message names the way out, because the caller did
    // nothing wrong; the tree did.
    await migrate();
    await bundle.write(
      ".taflux.yaml",
      "bundle_id: bnd_aa0011\nreaders: [everyone]\n",
    );
    // A manifest counts from its commit (ADR 0060).
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "root manifest"]);
    const { client, close } = await connectAs(bundle.root, "human");
    try {
      const res = await client.callTool({
        name: "create_bundle",
        arguments: { path: "bundles/neu", maintainers: ["everyone"] },
      });
      expect(isError(res)).toBe(true);
      const msg = textOf(res);
      expect(msg).toMatch(/container of bundles|do not nest/);
      // A root manifest trips `nestingConflicts` first, so this is the message
      // an operator sees. It must name the real fix (git mv, README), not a
      // removed tool.
      expect(msg).toMatch(/git mv/);
      expect(msg).toMatch(/create_bundle/);
      expect(msg).not.toContain("migrate_bundle");
    } finally {
      await close();
    }
  });
});
