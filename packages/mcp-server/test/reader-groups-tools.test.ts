import { existsSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TOOL_CAPABILITIES } from "../src/tool-registry.js";
import { type Bundle, connectAs, makeBundle, noteText, REPO_MD } from "./helpers.js";

/**
 * The reader groups at the tool boundary (variant A of
 * docs/graveyard/entwurf-meilenstein-5-v1.md §5, Schritt 3).
 *
 * Before: only `search_knowledge` kept to `readers`. Every tool that opens a
 * file by its path — read_note, write_section, set_relation, … — read and
 * wrote any bundle. An agent that knew a file name read what a bundle
 * declared readable by people only.
 *
 * Now each tool declares in the capability table which inputs address
 * knowledge, and they are checked before the tool runs; tools whose output
 * spans bundles filter it themselves. The principal is the server-set actor
 * until people sign in; groups come from `schema/roles.md`.
 *
 * Each test states both halves: what must not come out, and that what may
 * come out still does.
 */

type Res = {
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  content: { text: string }[];
};

const ROLES = `---\ntype: schema\ngroups:\n  menschen: [human]\n---\n\n# Roles\n`;

const PERSONAL = noteText({
  title: "Zebra personal",
  body: "## Zebra handbook {#sec-0a0b01}\n\nZebra crossing notes for people only.",
  sections: [{ id: "sec-0a0b01" }],
});
const OPEN = noteText({
  title: "Zebra open",
  body: "## Zebra guide {#sec-0a0b02}\n\nZebra crossing notes for everyone.",
  sections: [{ id: "sec-0a0b02" }],
});
const LOCKED = noteText({
  title: "Zebra locked",
  body: "## Zebra vault {#sec-0a0b03}\n\nZebra notes nobody may read.",
  sections: [{ id: "sec-0a0b03" }],
});

let bundle: Bundle;

async function call(actor: "agent" | "human", name: string, args: Record<string, unknown>): Promise<Res> {
  const { client, close } = await connectAs(bundle.root, actor);
  try {
    return (await client.callTool({ name, arguments: args })) as Res;
  } finally {
    await close();
  }
}

function reason(res: Res): unknown {
  return (res.structuredContent?.error as { reason?: string } | undefined)?.reason;
}

beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/repo.md", REPO_MD);
  await bundle.write("schema/roles.md", ROLES);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "roles"]);
  // `personal` includes `open`, so a reference from personal into open is
  // legal (every reader of personal may read open).
  for (const [path, readers, includes] of [
    ["internal", ["everyone"], []],
    ["open", ["everyone"], []],
    ["personal", ["menschen"], ["open"]],
  ] as const) {
    const res = await call("human", "create_bundle", {
      path,
      readers: [...readers],
      maintainers: [...readers],
      includes: [...includes],
    });
    expect(res.isError).not.toBe(true);
  }
  await bundle.write("personal/zebra.md", PERSONAL);
  await bundle.write("open/zebra.md", OPEN);
  // `locked` is read by a group that has no members: nobody, the human
  // included. create_bundle refuses an undeclared group, so the manifest
  // is written by hand, as an edit in git would.
  await bundle.write("locked/.taflux.yaml", "bundle_id: bnd_0c0c0c\nreaders:\n  - niemand\n");
  await bundle.write("locked/zebra.md", LOCKED);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "zebra notes"]);
});
afterEach(async () => {
  await bundle.cleanup();
});

describe("the table: every tool says how it meets the reader groups", () => {
  it("each declared input exists in the tool's input schema", async () => {
    // A typo in `args` would switch the check off for that input without
    // anyone noticing. The schema of every offered tool is compared with
    // the table, on both endpoints.
    for (const actor of ["agent", "human"] as const) {
      const { client, close } = await connectAs(bundle.root, actor);
      const { tools } = await client.listTools();
      await close();
      for (const t of tools) {
        const cap = TOOL_CAPABILITIES.find((c) => c.name === t.name);
        expect(cap, t.name).toBeDefined();
        const props = Object.keys((t.inputSchema as { properties?: Record<string, unknown> }).properties ?? {});
        for (const a of cap!.readerGroups.args) {
          expect(props, `${t.name}.${a.name}`).toContain(a.name);
        }
      }
    }
  });

  it("curation over every file is for people only", () => {
    // `repo_wide` tools act across all bundles by design (vocabulary,
    // derived files, references, reset) and check no reader groups; that
    // is only acceptable where no agent can call them.
    const wide = TOOL_CAPABILITIES.filter((t) => t.readerGroups.output === "repo_wide");
    expect(wide.length).toBeGreaterThan(0);
    for (const t of wide) expect(t.human_only, t.name).toBe(true);
  });

  it("text beyond the reader groups: only the requests for an exception, for people only (ADR 0047)", () => {
    // The one place where the server shows a section of a bundle the asker
    // may not read: the request, to whoever may approve it. A second tool
    // here is a new decision, not an extension.
    const beyond = TOOL_CAPABILITIES.filter((t) => t.readerGroups.output === "beyond_reader_groups");
    expect(beyond.map((t) => t.name)).toEqual(["list_exception_requests"]);
    for (const t of beyond) expect(t.human_only, t.name).toBe(true);
  });
});

describe("reading by path keeps to the reader groups", () => {
  it("read_note: the agent is refused a people-only note, and reads the open one", async () => {
    const refused = await call("agent", "read_note", {
      file: "personal/zebra.md",
    });
    expect(refused.isError).toBe(true);
    expect(reason(refused)).toBe("bundle_not_readable");
    expect(JSON.stringify(refused)).not.toContain("for people only");
    const open = await call("agent", "read_note", { file: "open/zebra.md" });
    expect(open.isError).not.toBe(true);
    // How it is built, not its text (ADR 0133).
    expect(JSON.stringify(open)).toContain("sec-0a0b02");
  });

  it("read_sections: the same per section, and the readable one still comes", async () => {
    const res = await call("agent", "read_sections", {
      sections: [
        { file: "personal/zebra.md", section_id: "sec-0a0b01" },
        { file: "open/zebra.md", section_id: "sec-0a0b02" },
      ],
    });
    expect(res.structuredContent?.not_readable).toEqual([{ file: "personal/zebra.md", section_id: "sec-0a0b01" }]);
    expect(JSON.stringify(res)).not.toContain("for people only");
    expect(JSON.stringify(res)).toContain("for everyone");
    const human = await call("human", "read_note", { file: "personal/zebra.md" });
    expect(JSON.stringify(human)).toContain("for people only");
  });

  it("the human is refused too, where a bundle's reader groups leave him out", async () => {
    const refused = await call("human", "read_note", {
      file: "locked/zebra.md",
    });
    expect(reason(refused)).toBe("bundle_not_readable");
    expect(JSON.stringify(refused)).not.toContain("nobody may read");
  });

  it("list_notes: no titles from bundles the asker may not read", async () => {
    const agent = await call("agent", "list_notes", {});
    const files = (agent.structuredContent!.notes as { file: string }[]).map((n) => n.file);
    expect(files).not.toContain("personal/zebra.md");
    expect(files).not.toContain("locked/zebra.md");
    expect(files).toContain("open/zebra.md");
    const human = await call("human", "list_notes", {});
    const forHuman = (human.structuredContent!.notes as { file: string }[]).map((n) => n.file);
    expect(forHuman).toContain("personal/zebra.md");
    expect(forHuman).not.toContain("locked/zebra.md");
  });

  it("list_review_queue: only waiting sections the asker may read", async () => {
    const files = (r: Res): string[] => (r.structuredContent!.items as { file: string }[]).map((i) => i.file);
    const agent = files(await call("agent", "list_review_queue", {}));
    expect(agent).not.toContain("personal/zebra.md");
    expect(agent).toContain("open/zebra.md");
    const human = files(await call("human", "list_review_queue", {}));
    expect(human).toContain("personal/zebra.md");
    expect(human).not.toContain("locked/zebra.md");
  });

  it("list_inbox: only inbox notes the asker may read, the same as list_review_queue's inbox (Aufgabe C)", async () => {
    // Both halves: the readable bundle's inbox note is there, the locked
    // bundle's is not; and it equals what list_review_queue says.
    await bundle.write("personal/inbox/neu.md", PERSONAL.replace("sec-0a0b01", "sec-0a0b11"));
    await bundle.write("locked/inbox/neu.md", LOCKED.replace("sec-0a0b03", "sec-0a0b13"));
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "inbox notes"]);
    const res = await call("human", "list_inbox", {});
    expect(res.isError, JSON.stringify(res.structuredContent)).not.toBe(true);
    const inbox = res.structuredContent!.inbox as { file: string }[];
    expect(inbox.map((i) => i.file)).toContain("personal/inbox/neu.md");
    expect(inbox.map((i) => i.file)).not.toContain("locked/inbox/neu.md");
    const queue = await call("human", "list_review_queue", {});
    expect(inbox).toEqual(queue.structuredContent!.inbox);
    // An agent is not offered it (people only); list_review_queue stays.
    const agent = await call("agent", "list_inbox", {});
    expect(agent.isError).toBe(true);
  });

  it("find_sections: only sections of bundles the asker may read, in every view (Schritt 10)", async () => {
    // The editor's lists come from the directory, which holds every bundle.
    // Both halves: the readable notes are there, the locked one is not —
    // not its row, and not in the count.
    const files = (r: Res): string[] => (r.structuredContent!.rows as { file: string }[]).map((i) => i.file);
    for (const view of ["all", "review", "quarantine"] as const) {
      const res = await call("human", "find_sections", { view, words: ["zebra"] });
      expect(res.isError, JSON.stringify(res.structuredContent)).not.toBe(true);
      const got = files(res);
      if (view !== "quarantine") {
        expect(got, view).toContain("personal/zebra.md");
        expect(got, view).toContain("open/zebra.md");
      }
      expect(got, view).not.toContain("locked/zebra.md");
      expect(res.structuredContent!.total, view).toBe(got.length);
    }
    // And no agent gets the tool at all: it returns text in quarantine.
    const agent = await call("agent", "find_sections", {});
    expect(agent.isError).toBe(true);
  });

  it("directory_overview: counts and folders only of bundles the asker may read (Schritt 10)", async () => {
    const res = await call("human", "directory_overview", {});
    expect(res.isError, JSON.stringify(res.structuredContent)).not.toBe(true);
    const folders = (res.structuredContent!.folders as { folder: string }[]).map((f) => f.folder);
    expect(folders).toContain("personal");
    expect(folders).toContain("open");
    expect(folders).not.toContain("locked");
    expect((await call("agent", "directory_overview", {})).isError).toBe(true);
  });

  it("directory_overview names the readable bundles for the tree, and only those (docs/graveyard/entwurf/ordnerbaum.md#tfx-5d6dabb)", async () => {
    // Both sides in one test: the editor needs the readable ones to mark
    // them, and a bundle the asker may not read is not named.
    const res = await call("human", "directory_overview", {});
    expect(res.isError, JSON.stringify(res.structuredContent)).not.toBe(true);
    const bundles = res.structuredContent!.bundles as string[];
    expect(bundles).toContain("personal");
    expect(bundles).toContain("open");
    expect(bundles).not.toContain("locked");
  });

  it("note_context: a note named by file or by section id only from a readable bundle (Schritt 10)", async () => {
    // The file input is checked at the boundary; a note named by a section
    // id only inside the tool. Both halves for both ways.
    expect(reason(await call("human", "note_context", { file: "locked/zebra.md" }))).toBe("bundle_not_readable");
    const byId = await call("human", "note_context", { section_id: "sec-0a0b03" });
    expect(byId.isError).toBe(true);
    expect(JSON.stringify(byId.structuredContent)).not.toContain("Zebra vault");
    const open = await call("human", "note_context", { section_id: "sec-0a0b01" });
    expect(open.isError, JSON.stringify(open.structuredContent)).not.toBe(true);
    expect(open.structuredContent!.file).toBe("personal/zebra.md");
    expect((await call("agent", "note_context", { file: "open/zebra.md" })).isError).toBe(true);
  });
});

describe("writing into a bundle the asker may not read is refused, and nothing changes", () => {
  it("write_section: refused, file and history untouched", async () => {
    const before = await bundle.read("personal/zebra.md");
    const head = (await bundle.git(["rev-parse", "HEAD"])).trim();
    const res = await call("agent", "write_section", {
      file: "personal/zebra.md",
      section_id: "sec-0a0b01",
      body: "Overwritten by an agent.",
    });
    expect(reason(res)).toBe("bundle_not_readable");
    expect(await bundle.read("personal/zebra.md")).toBe(before);
    expect((await bundle.git(["rev-parse", "HEAD"])).trim()).toBe(head);
    // The useful half: in the open bundle the same call passes the reader
    // groups and reaches the tool, which applies its own rule (here: a body
    // maintained by humans is not rewritten by an agent).
    const open = await call("agent", "write_section", {
      file: "open/zebra.md",
      section_id: "sec-0a0b02",
      body: "Zebra crossing notes for everyone, revised.",
    });
    expect(reason(open)).toBe("curation_human_body");
  });

  it("create_section with target_bundle: refused for the agent", async () => {
    const res = await call("agent", "create_section", {
      file: "fresh.md",
      title: "Fresh",
      body: "Something new.",
      note_title: "Fresh note",
      target_bundle: "personal",
      type: "guideline",
    });
    expect(reason(res)).toBe("bundle_not_readable");
    expect(existsSync(join(bundle.root, "personal/fresh.md"))).toBe(false);
  });

  it("set_relation: no edge to a section the asker may not read", async () => {
    const res = await call("agent", "set_relation", {
      file: "open/zebra.md",
      section_id: "sec-0a0b02",
      rel: "see_also",
      target: "personal/zebra.md#sec-0a0b01",
    });
    expect(reason(res)).toBe("bundle_not_readable");
  });
});

describe("relations name no far end the asker may not read", () => {
  it("an incoming edge from a people-only bundle is left out for the agent, shown to the human", async () => {
    const set = await call("human", "set_relation", {
      file: "personal/zebra.md",
      section_id: "sec-0a0b01",
      rel: "see_also",
      target: "open/zebra.md#sec-0a0b02",
      note: "Private reason for the link.",
    });
    expect(set.isError, JSON.stringify(set)).not.toBe(true);
    const args = { file: "open/zebra.md", section_id: "sec-0a0b02" };
    const agent = await call("agent", "list_relations", args);
    expect(agent.isError).not.toBe(true);
    const seen = JSON.stringify(agent);
    expect(seen).not.toContain("personal/zebra.md");
    expect(seen).not.toContain("Private reason");
    const human = await call("human", "list_relations", args);
    expect(JSON.stringify(human)).toContain("personal/zebra.md");
  });
});
