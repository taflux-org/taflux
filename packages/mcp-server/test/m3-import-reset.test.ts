import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { makeBundle, connect, connectAs, type Bundle } from "./helpers.js";

interface Structured {
  [k: string]: unknown;
}
function structured(res: unknown): Structured {
  return (res as { structuredContent: Structured }).structuredContent;
}
function isError(res: unknown): boolean {
  return (res as { isError?: boolean }).isError === true;
}

/** A file the reset removed; `read` throws rather than resolving to null. */
async function gone(b: Bundle, path: string): Promise<boolean> {
  try {
    await b.read(path);
    return false;
  } catch {
    return true;
  }
}

let bundle: Bundle;
beforeEach(async () => {
  bundle = await makeBundle();
});
afterEach(async () => {
  await bundle.cleanup();
});

const SOURCE = `---
title: Onboarding
type: guideline
tags: [onboarding, kubernetes]
---

Some loose text before any heading.

## Day one {#sec-abc123}

Get a laptop and an account.

### Accounts

Ask the platform team.

## Day two

Read the guidelines.
`;

describe("M3 — import: text arrives, nobody has read it yet", () => {
  it("splits along headings, mints ids, and the structure follows the levels", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "import_note",
      arguments: {
        file: "inbox/onboarding.md",
        markdown: SOURCE,
        classification: "internal",
      },
    });
    expect(isError(res)).toBe(false);
    const result = structured(res);
    const sections = result["sections"] as {
      section_id: string;
      title: string;
      level: number;
    }[];

    // Preamble + three headings = four notes; the loose text got one of its
    // own, because an unaddressable paragraph cannot be cited or reviewed.
    expect(sections.map((s) => s.title)).toEqual([
      "Onboarding",
      "Day one",
      "Accounts",
      "Day two",
    ]);
    expect(result["wrapped_preamble"]).toBe(true);
    expect(sections.map((s) => s.level)).toEqual([2, 2, 3, 2]);
    expect(sections.every((s) => /^sec-[0-9a-f]{6}$/.test(s.section_id))).toBe(
      true,
    );
    // An id the source already carried is kept: it may already be cited.
    expect(sections.map((s) => s.section_id)).toContain("sec-abc123");

    // Was: "mirrors levels" into the meta file. The level lives in the
    // heading only; the structure is computed from it on read.
    const rels = structured(
      await client.callTool({
        name: "list_relations",
        arguments: {
          file: "inbox/onboarding.md",
          section_id: sections[2]!.section_id,
        },
      }),
    )["relations"] as { rel: string; section_id: string }[];
    expect(rels.find((r) => r.rel === "parent")?.section_id).toBe(
      sections[1]!.section_id,
    );
    expect(await bundle.read("inbox/onboarding.md")).not.toContain("level:");
    await close();
  });

  it("seeds every note unconfirmed and human_only, whoever imported it", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    await client.callTool({
      name: "import_note",
      arguments: {
        file: "inbox/onboarding.md",
        markdown: SOURCE,
        classification: "internal",
      },
    });
    const note = structured(
      await client.callTool({
        name: "read_note",
        arguments: { file: "inbox/onboarding.md" },
      }),
    )["sections"] as {
      state: {
        curation: string;
        classification: string;
        type: string;
      };
      derived: { trust: string };
    }[];
    expect(note.every((s) => s.derived.trust === "unconfirmed")).toBe(true);
    expect(note.every((s) => s.state.curation === "human_only")).toBe(true);
    expect(note.every((s) => s.state.classification === "internal")).toBe(true);
    expect(note.every((s) => s.state.type === "guideline")).toBe(true);
    await close();
  });

  it("drops uncurated tags and reports them instead of writing them", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "import_note",
      arguments: {
        file: "inbox/onboarding.md",
        markdown: SOURCE,
        classification: "internal",
      },
    });
    // `onboarding` is curated in the fixture; `kubernetes` is not.
    expect(structured(res)["dropped_tags"]).toEqual(["kubernetes"]);
    const md = await bundle.read("inbox/onboarding.md");
    expect(md).toContain("onboarding");
    expect(md).not.toContain("kubernetes");
    await close();
  });

  it("falls back to the placeholder type at the lowest tier, and says so", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "import_note",
      arguments: {
        file: "internal/notes/loose.md",
        markdown: "# Random\n\nSome text.\n",
        classification: "internal",
      },
    });
    const result = structured(res);
    expect(result["type"]).toBe("unknown_type");
    const flag = result["review_flag"] as {
      action: string;
      known_types: string[];
    };
    expect(flag.action).toContain("lowest tier");
    expect(flag.known_types).toContain("guideline");

    const note = structured(
      await client.callTool({
        name: "read_note",
        arguments: { file: "inbox/loose.md" },
      }),
    )["sections"] as { state: { tier: string } }[];
    // A placeholder may never carry weight: nobody has said what this is.
    expect(note[0]!.state.tier).toBe("informational");
    await close();
  });

  it("imports a file with no headings at all as a single note", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "import_note",
      arguments: {
        file: "internal/notes/flat.md",
        markdown: "Just one paragraph, no structure whatsoever.\n",
        classification: "internal",
        title: "Flat note",
        type: "guideline",
      },
    });
    const sections = structured(res)["sections"] as { title: string }[];
    expect(sections).toHaveLength(1);
    expect(sections[0]!.title).toBe("Flat note");
    await close();
  });

  it("never overwrites: a taken path becomes the next free one", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const first = structured(
      await client.callTool({
        name: "import_note",
        arguments: {
          file: "inbox/notes.md",
          markdown: SOURCE,
          classification: "internal",
        },
      }),
    );
    const second = structured(
      await client.callTool({
        name: "import_note",
        arguments: {
          file: "inbox/notes.md",
          markdown: SOURCE,
          classification: "internal",
        },
      }),
    );
    expect(first["file"]).toBe("inbox/notes.md");
    // The clash is the importer's own housekeeping: overwriting would destroy
    // the first note's ids and every edge pointing at them.
    expect(second["file"]).toBe("inbox/notes-2.md");
    expect(second["renamed_from"]).toBe("inbox/notes.md");
    expect(await bundle.read("inbox/notes.md")).toContain("Day one");
    await close();
  });

  it("an import into a bundle's inbox is not reported as a clash", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const res = structured(
      await client.callTool({
        name: "import_note",
        arguments: {
          file: "fresh-import.md",
          markdown: SOURCE,
          classification: "internal",
        },
      }),
    );
    // Placed in the inbox, nothing was taken: no "(… was taken)" toast.
    expect(res["file"]).toBe("inbox/fresh-import.md");
    expect(res["renamed_from"]).toBeUndefined();
    await close();
  });

  it("never touches an existing note, whatever the destination", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const before = await bundle.read("internal/guidelines/auth-service.md");
    const res = await client.callTool({
      name: "import_note",
      arguments: {
        file: "internal/guidelines/auth-service.md",
        markdown: SOURCE,
        classification: "internal",
      },
    });
    expect(structured(res)["file"]).toBe(
      "internal/guidelines/auth-service-2.md",
    );
    expect(await bundle.read("internal/guidelines/auth-service.md")).toBe(
      before,
    );
    await close();
  });

  it("records a provenance pointer, and never the source path in cleartext", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    await client.callTool({
      name: "import_note",
      arguments: {
        file: "inbox/onboarding.md",
        markdown: SOURCE,
        classification: "internal",
        document_id: "dms-4711",
        revision: "v3",
      },
    });

    // The pointer is a `sources` entry of the note (OKF §5.1), with the
    // document, its revision and a hash over the extracted text under
    // `taflux`; every imported section names it.
    const md = await bundle.read("inbox/onboarding.md");
    expect(md).toMatch(
      /- \{ id: src-[0-9a-f]{6}, resource: imported document dms-4711 \(v3\), taflux: \{ doc: dms-4711, version: v3, hash: "sha256:[0-9a-f]{64}" \} \}/,
    );
    expect(md).toMatch(/origin: import, sources: \[src-[0-9a-f]{6}\]/);

    // And never the path. Path names in project archives routinely carry
    // personal names, and an import writes into a history that is
    // deliberately never rewritten.
    expect(md).not.toContain("Zusammenfassung");
    await close();
  });

  it("marks imported sections origin: import and keeps them out of the review view", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "import_note",
      arguments: {
        file: "inbox/onboarding.md",
        markdown: SOURCE,
        classification: "internal",
      },
    });
    const sections = structured(res)["sections"] as { section_id: string }[];
    expect(sections.length).toBeGreaterThan(0);
    expect(await bundle.read("inbox/onboarding.md")).toContain(
      "origin: import",
    );

    // Held back: an import of thousands would otherwise bury the handful of
    // hand-written notes, and a backlog nobody can face is not a control.
    const queue = await client.callTool({
      name: "list_review_queue",
      arguments: {},
    });
    const q = structured(queue);
    expect(q["withheld_imports"]).toBeGreaterThanOrEqual(sections.length);
    const shown = (q["items"] as { section_id: string }[]).map(
      (i) => i.section_id,
    );
    for (const s of sections) expect(shown).not.toContain(s.section_id);

    // Until retrieval surfaces one — then it joins the queue, and only it.
    const surfaced = await client.callTool({
      name: "list_review_queue",
      arguments: { surfaced: [sections[0]!.section_id] },
    });
    const after = (
      structured(surfaced)["items"] as { section_id: string }[]
    ).map((i) => i.section_id);
    expect(after).toContain(sections[0]!.section_id);
    expect(after).not.toContain(sections[1]?.section_id ?? "__none__");
    await close();
  });

  it("refuses reserved paths and non-markdown destinations", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    for (const file of [
      "schema/sneaky.md",
      "_views/sneaky.md",
      "internal/x.txt",
    ]) {
      const res = await client.callTool({
        name: "import_note",
        arguments: { file, markdown: SOURCE, classification: "internal" },
      });
      expect(isError(res), file).toBe(true);
    }
    await close();
  });

  it("is not advertised to an agent at all", async () => {
    const agent = await connect(bundle.root);
    const names = (await agent.client.listTools()).tools.map((t) => t.name);
    await agent.close();
    expect(names).not.toContain("import_note");
  });

  it("lands in exactly one commit with both files", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const before = (await bundle.git(["rev-parse", "HEAD"])).trim();
    await client.callTool({
      name: "import_note",
      arguments: {
        file: "inbox/onboarding.md",
        markdown: SOURCE,
        classification: "internal",
      },
    });
    expect((await bundle.git(["rev-parse", "HEAD~1"])).trim()).toBe(before);
    const files = await bundle.git([
      "show",
      "--name-only",
      "--format=",
      "HEAD",
    ]);
    expect(files).toContain("inbox/onboarding.md");
    // One file: there is no sidecar to commit beside it (ADR 0068, point 1).
    expect(files).not.toContain("meta.yaml");
    await close();
  });
});

describe("M3 — reset: fenced, committed, never reachable by a machine", () => {
  it("refuses without the exact confirmation phrase, and deletes nothing", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    for (const confirm of ["", "yes", "delete all knowledge", "DELETE ALL"]) {
      const res = await client.callTool({
        name: "reset_knowledge",
        arguments: { confirm },
      });
      expect(isError(res), confirm).toBe(true);
    }
    expect(await bundle.read("internal/guidelines/auth-service.md")).toContain(
      "Overview",
    );
    await close();
  });

  it("deletes notes and their facts files but keeps the curated vocabulary", async () => {
    // The reserved facts file (§2.5) belongs to its note and goes with it.
    await bundle.write("internal/guidelines/auth-service.facts.yaml", "{}\n");
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "facts"]);
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "reset_knowledge",
      arguments: { confirm: "DELETE ALL KNOWLEDGE" },
    });
    expect(isError(res)).toBe(false);
    const result = structured(res);
    expect(result["deleted"]).toContain("internal/guidelines/auth-service.md");
    expect(result["deleted"]).toContain(
      "internal/guidelines/auth-service.facts.yaml",
    );
    // A curated vocabulary is slow human work, and it is not knowledge.
    expect(result["kept"]).toContain("schema/vocabulary.md");
    expect(await bundle.read("schema/vocabulary.md")).toContain("guideline");
    expect(await gone(bundle, "internal/guidelines/auth-service.md")).toBe(
      true,
    );

    const notes = structured(
      await client.callTool({ name: "list_notes", arguments: {} }),
    )["notes"] as unknown[];
    expect(notes).toHaveLength(0);
    await close();
  });

  it("commits the deletion instead of erasing the history", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const before = (await bundle.git(["rev-parse", "HEAD"])).trim();
    await client.callTool({
      name: "reset_knowledge",
      arguments: { confirm: "DELETE ALL KNOWLEDGE" },
    });
    // Git remains the audit trail: the parent commit still holds the notes.
    expect((await bundle.git(["rev-parse", "HEAD~1"])).trim()).toBe(before);
    const old = await bundle.git([
      "show",
      `${before}:internal/guidelines/auth-service.md`,
    ]);
    expect(old).toContain("Overview");
    await close();
  });

  it("takes the vocabulary too when the scope says everything", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "reset_knowledge",
      arguments: { confirm: "DELETE ALL KNOWLEDGE", scope: "everything" },
    });
    expect(structured(res)["deleted"]).toContain("schema/vocabulary.md");
    await close();
  });

  it("is not advertised to an agent, and refuses one that asks anyway", async () => {
    const agent = await connect(bundle.root);
    const names = (await agent.client.listTools()).tools.map((t) => t.name);
    expect(names).not.toContain("reset_knowledge");
    const res = await agent.client.callTool({
      name: "reset_knowledge",
      arguments: { confirm: "DELETE ALL KNOWLEDGE" },
    });
    expect(isError(res)).toBe(true);
    await agent.close();
    expect(await bundle.read("internal/guidelines/auth-service.md")).toContain(
      "Overview",
    );
  });

  it("leaves the bundle importable again straight afterwards", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    await client.callTool({
      name: "reset_knowledge",
      arguments: { confirm: "DELETE ALL KNOWLEDGE" },
    });
    const res = await client.callTool({
      name: "import_note",
      arguments: {
        file: "inbox/onboarding.md",
        markdown: SOURCE,
        classification: "internal",
      },
    });
    expect(isError(res)).toBe(false);
    const notes = structured(
      await client.callTool({ name: "list_notes", arguments: {} }),
    )["notes"] as unknown[];
    expect(notes).toHaveLength(1);
    await close();
  });
});

describe("M3 — rebuild_index: the derived layer is disposable on purpose", () => {
  it("reindexes the tree as it stands now, without touching a note", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const head = (await bundle.git(["rev-parse", "HEAD"])).trim();
    const res = await client.callTool({ name: "rebuild_index", arguments: {} });
    expect(isError(res)).toBe(false);
    const result = structured(res);
    expect(result["files"]).toBeGreaterThan(0);
    expect(result["sections"]).toBeGreaterThan(0);
    // A rebuild is a read of the tree, so it makes no commit of its own.
    expect((await bundle.git(["rev-parse", "HEAD"])).trim()).toBe(head);
    await close();
  });

  it("catches up with a tree that moved underneath it", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    await client.callTool({
      name: "import_note",
      arguments: {
        file: "inbox/onboarding.md",
        markdown: SOURCE,
        classification: "internal",
      },
    });
    const withImport = structured(
      await client.callTool({ name: "rebuild_index", arguments: {} }),
    )["files"] as number;

    // Undo the import the way a person debugging would, outside taflux.
    await bundle.git(["revert", "--no-commit", "HEAD"]);
    await bundle.git(["commit", "-q", "-m", "revert the import"]);

    const after = structured(
      await client.callTool({ name: "rebuild_index", arguments: {} }),
    )["files"] as number;
    expect(after).toBe(withImport - 1);

    // And the reverted text is gone from search, not merely hidden.
    const hits = structured(
      await client.callTool({
        name: "search_knowledge",
        arguments: { query: "Day one laptop", mode: "permissive" },
      }),
    )["hits"] as { file: string }[];
    expect(hits.some((h) => h.file.includes("onboarding"))).toBe(false);
    await close();
  });

  it("is not advertised to an agent", async () => {
    const agent = await connect(bundle.root);
    const names = (await agent.client.listTools()).tools.map((t) => t.name);
    await agent.close();
    expect(names).not.toContain("rebuild_index");
  });
});
