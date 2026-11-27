import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { makeBundle, connect, type Bundle } from "./helpers.js";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";

const FILE = "internal/guidelines/auth-service.md";

let bundle: Bundle;
let client: Client;
let close: () => Promise<void>;

beforeEach(async () => {
  bundle = await makeBundle();
  const c = await connect(bundle.root);
  client = c.client;
  close = c.close;
});

afterEach(async () => {
  await close();
  await bundle.cleanup();
});

function structured<T = Record<string, unknown>>(res: unknown): T {
  return (res as { structuredContent: T }).structuredContent;
}
function textOf(res: unknown): string {
  const content = (res as { content: { type: string; text?: string }[] })
    .content;
  return content.map((c) => c.text ?? "").join("\n");
}

describe("§9.4 MCP end-to-end", () => {
  it("E-read: read_section returns body + effective state, text + structured", async () => {
    const res = await client.callTool({
      name: "read_section",
      arguments: { file: FILE, section_id: "sec-b1e8d4" },
    });
    const sc = structured<{
      section: { id: string; title: string; body: string };
      state: Record<string, unknown>;
      derived: { trust: string; owner: string };
    }>(res);
    expect(sc.section.id).toBe("sec-b1e8d4");
    expect(sc.section.title).toBe("Timeout configuration");
    expect(sc.section.body).toContain("30 seconds");
    // Trust is derived, never stored (E6); the owner falls back to the file
    // default (the one axis besides review_interval that still does).
    expect(sc.derived.trust).toBe("unconfirmed");
    expect(sc.derived.owner).toBe("team-platform");
    expect(sc.state["trust"]).toBeUndefined();
    expect(sc.state["owner"]).toBeUndefined();
    // dual return
    expect(textOf(res)).toContain("30 seconds");
  });

  it("E-write: write_section changes the body and commits; sha resolves", async () => {
    const before = await bundle.git(["rev-list", "--count", "HEAD"]);
    const res = await client.callTool({
      name: "write_section",
      arguments: {
        file: FILE,
        section_id: "sec-b1e8d4",
        body: "The client timeout is 60 seconds.",
      },
    });
    const sc = structured<{ commit: string; body: string }>(res);
    expect(sc.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(sc.body).toContain("60 seconds");

    // The sha resolves in the repo and equals HEAD.
    const head = (await bundle.git(["rev-parse", "HEAD"])).trim();
    expect(head).toBe(sc.commit);

    // The file on disk actually changed.
    const md = await bundle.read(FILE);
    expect(md).toContain("60 seconds");
    expect(md).not.toContain("30 seconds");

    // Exactly one new commit (I-one-commit).
    const after = await bundle.git(["rev-list", "--count", "HEAD"]);
    expect(Number(after) - Number(before)).toBe(1);
  });

  it("E-dual-return: every tool returns text and structuredContent", async () => {
    const calls = [
      { name: "list_notes", arguments: {} },
      { name: "read_note", arguments: { file: FILE } },
      {
        name: "read_section",
        arguments: { file: FILE, section_id: "sec-a01f22" },
      },
      {
        name: "write_section",
        arguments: { file: FILE, section_id: "sec-b1e8d4", body: "Updated." },
      },
    ];
    for (const call of calls) {
      const res = await client.callTool(call);
      expect(textOf(res), `${call.name} text`).not.toBe("");
      expect(structured(res), `${call.name} structured`).toBeTypeOf("object");
    }
  });

  it("E-unknown-id: unknown section id returns typed error listing known ids", async () => {
    const res = await client.callTool({
      name: "read_section",
      arguments: { file: FILE, section_id: "sec-zzzzzz" },
    });
    expect((res as { isError?: boolean }).isError).toBe(true);
    const sc = structured<{ error: { code: string } }>(res);
    expect(sc.error.code).toBe("section_not_found");
    // known ids surfaced to help recovery
    expect(textOf(res)).toContain("sec-a01f22");
    expect(textOf(res)).toContain("sec-b1e8d4");
  });

  it("list_notes excludes reserved paths (index.md, schema/**)", async () => {
    const res = await client.callTool({ name: "list_notes", arguments: {} });
    const sc = structured<{ notes: { file: string }[] }>(res);
    const files = sc.notes.map((n) => n.file);
    expect(files).toContain(FILE);
    expect(files).not.toContain("index.md");
    expect(files.some((f) => f.startsWith("schema/"))).toBe(false);
  });
});

describe("§9.5 invariants & boundaries", () => {
  it("I-no-history-tool: advertised tools contain no history/log/show tool", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      "create_section",
      "delete_relation",
      "delete_section",
      "list_bundles",
      "list_notes",
      "list_relations",
      "list_review_queue",
      "list_vocabulary",
      "promote_heading",
      "propose_vocabulary_term",
      "read_note",
      "read_section",
      "search_knowledge",
      "set_heading",
      "set_note_title",
      "set_relation",
      // Since the edge note (2026-11-09): an agent gives the reason for its
      // proposal and may revise it.
      "set_relation_note",
      "set_section_state",
      "write_section",
    ]);
    for (const n of names) {
      expect(n).not.toMatch(/log|history|show|diff|blame|revert/);
    }
  });

  it("I-path-confinement: a file escaping the bundle root is rejected", async () => {
    const res = await client.callTool({
      name: "read_section",
      arguments: { file: "../../etc/passwd", section_id: "sec-a01f22" },
    });
    expect((res as { isError?: boolean }).isError).toBe(true);
    const sc = structured<{ error: { code: string } }>(res);
    expect(sc.error.code).toBe("path_confinement");
  });

  it("I-write-body-only: an agent write touches no judgement axis", async () => {
    const before = await bundle.read(FILE);
    await client.callTool({
      name: "write_section",
      arguments: {
        file: FILE,
        section_id: "sec-b1e8d4",
        body: "The client timeout is 45 seconds.",
      },
    });
    const after = await bundle.read(FILE);
    // An agent rewriting text is a proposal: the confirmation stops counting
    // by itself (its hash no longer matches) and the commit holding the
    // replaced text is recorded for the reviewer (`previous`). What it may not
    // touch is anything carrying a human judgement — classification, tier,
    // curation, validity, ownership — nor `verified` itself.
    const lineOf = (text: string): string =>
      text.split("\n").find((l) => l.includes("id: sec-b1e8d4,")) ?? "";
    const axesOf = (line: string): string =>
      line
        .replace(/, previous: [0-9a-f]+/, "")
        // Who changed it last (ADR 0020) is no judgement axis. Since ADR 0051
        // every server has a person, so a write records her here.
        .replace(/, last_change: \{[^}]*\}/, "")
        .replace(/ \}$/, "");
    expect(axesOf(lineOf(after))).toBe(axesOf(lineOf(before)));
    expect(lineOf(after)).toMatch(/previous: [0-9a-f]{40}/);
    // The other section's line, with its human confirmation, is untouched.
    const other = (t: string) =>
      t.split("\n").find((l) => l.includes("id: sec-a01f22,"));
    expect(other(after)).toBe(other(before));
  });

  it("I-one-commit: HEAD~1 is the prior head after a write", async () => {
    const prevHead = (await bundle.git(["rev-parse", "HEAD"])).trim();
    await client.callTool({
      name: "write_section",
      arguments: { file: FILE, section_id: "sec-b1e8d4", body: "New timeout." },
    });
    const parent = (await bundle.git(["rev-parse", "HEAD~1"])).trim();
    expect(parent).toBe(prevHead);
  });

  it("I-git-author: commit carries the configured author; global config untouched", async () => {
    await client.callTool({
      name: "write_section",
      arguments: { file: FILE, section_id: "sec-b1e8d4", body: "Authored." },
    });
    // Since ADR 0051 every server has a person: she is the author, and the
    // configured endpoint identity is the committer (auth/git-author.ts).
    // Until then, without a person, the endpoint was the author.
    const committerName = (await bundle.git(["log", "-1", "--format=%cn"])).trim();
    const committerEmail = (
      await bundle.git(["log", "-1", "--format=%ce"])
    ).trim();
    expect(committerName).toBe("taflux-agent");
    expect(committerEmail).toBe("agent@taflux.test");
    // The repo-local seed identity is still Seed; the server used -c, not config.
    const cfgName = (await bundle.git(["config", "user.name"])).trim();
    expect(cfgName).toBe("Seed");
  });

  it("I-no-shell-injection: a metacharacter path is handled as an argv element", async () => {
    // The path does not exist and contains shell metacharacters; it must be
    // rejected as a normal not-found/confinement error, never executed.
    const res = await client.callTool({
      name: "read_section",
      arguments: {
        file: "internal/guidelines/$(touch pwned).md",
        section_id: "sec-a01f22",
      },
    });
    expect((res as { isError?: boolean }).isError).toBe(true);
    // No file named "pwned" should have been created anywhere in the bundle.
    const listed = await bundle.git(["status", "--porcelain"]);
    expect(listed).not.toContain("pwned");
  });

  it("write_section refuses a file holding id-less text instead of healing it on the side", async () => {
    // A heading added by a raw git commit must not silently gain an id through
    // a write to another section. The write is refused with its own code and
    // neither the file nor the history changes.
    const path = "internal/guidelines/auth-service.md";
    const withUnmarked =
      (await bundle.read(path)) + "\n## Rotation policy\n\nKeys rotate.\n";
    const { writeFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    await writeFile(join(bundle.root, path), withUnmarked, "utf8");
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "add unmarked heading"]);
    const headBefore = await bundle.git(["rev-parse", "HEAD"]);

    const res = await client.callTool({
      name: "write_section",
      arguments: { file: FILE, section_id: "sec-b1e8d4", body: "Timeout v2." },
    });
    expect(res.isError).toBe(true);
    expect(
      (res as { structuredContent?: { error?: { code?: string } } })
        .structuredContent?.error?.code,
    ).toBe("unaddressed_sections");
    expect(await bundle.read(path)).toBe(withUnmarked);
    expect(await bundle.git(["rev-parse", "HEAD"])).toBe(headBefore);
  });

  it("reading neither shows the smuggled heading nor invents an id for it", async () => {
    // The read half. read_note used to normalise ids in memory with a random
    // salt: the smuggled heading appeared under a fresh id on every read, and
    // an agent could cite an address that existed nowhere.
    const path = "internal/guidelines/auth-service.md";
    const { writeFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    await writeFile(
      join(bundle.root, path),
      (await bundle.read(path)) + "\n## Rotation policy\n\nKeys rotate.\n",
      "utf8",
    );
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "add unmarked heading"]);

    const read = async () =>
      structured<{
        sections: { id: string; title: string }[];
        unaddressed?: unknown;
      }>(
        await client.callTool({ name: "read_note", arguments: { file: FILE } }),
      );
    const a = await read();
    const b = await read();
    expect(a.sections.map((s) => s.title)).not.toContain("Rotation policy");
    expect(a.sections.map((s) => s.id)).toEqual(b.sections.map((s) => s.id));
    // This client is an agent: it is not even told the text is there.
    expect(a.unaddressed).toBeUndefined();
  });
});
