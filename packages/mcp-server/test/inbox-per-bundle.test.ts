import { mkdtemp, rm, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { makeBundle, noteText, REPO_MD, type Bundle } from "./helpers.js";
import { createHttpApp } from "../src/http.js";
import { signDevToken, type DevLoginConfig } from "../src/auth/dev-login.js";

/**
 * Eingang je Bundle (docs/entwurf/eingang-je-bundle.md, decided 2026-11-17).
 *
 * Before: every new note waited in one inbox bundle. Wide, it showed every
 * project's new notes to everyone; narrow, it hid a new note from its own
 * author. Now a new note names its target and waits in that bundle's
 * `inbox/` folder, read by that bundle's readers. Only imports (and
 * quarantined notes) may go without a target, into the general inbox with
 * its narrow reader circle.
 */

const SECRET = "0123456789abcdef0123456789abcdef-test";
const ROLES =
  "---\ntype: schema\ngroups:\n  projekt-a: []\n  projekt-b: []\n" +
  "  verwaltung: []\n---\n\n# Roles\n";
const PEOPLE =
  "personen:\n" +
  "  - id: anna\n    name: Anna A\n    gruppen: [projekt-a]\n" +
  "  - id: bert\n    name: Bert B\n    gruppen: [projekt-b]\n" +
  "  - id: vera\n    name: Vera V\n    gruppen: [verwaltung]\n";

let bundle: Bundle;
let dir: string;
let dev: DevLoginConfig;
const servers: Server[] = [];

beforeEach(async () => {
  bundle = await makeBundle();
  dir = await mkdtemp(join(tmpdir(), "taflux-inbox-"));
  dev = { secret: SECRET, peopleFile: join(dir, "personen.yaml") };
  await writeFile(dev.peopleFile, PEOPLE, "utf8");
  await bundle.write("schema/repo.md", REPO_MD);
  await bundle.write("schema/roles.md", ROLES);
  for (const [path, id, readers] of [
    ["a", "bnd_0a0a0a", "projekt-a"],
    ["b", "bnd_0b0b0b", "projekt-b"],
    ["inbox", "bnd_0e0e01", "verwaltung"],
  ] as const) {
    // Roles (ADR 0014): here every reader also changes and confirms.
    await bundle.write(
      `${path}/.taflux.yaml`,
      `bundle_id: ${id}\nreaders:\n  - ${readers}\nmaintainers:\n  - ${readers}\n`,
    );
  }
  await bundle.write(
    "a/x.md",
    noteText({
      title: "A",
      body: "## A {#sec-0a0001}\n\nProject A.",
      sections: [{ id: "sec-0a0001" }],
    }),
  );
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "seed"]);
});
afterEach(async () => {
  for (const s of servers.splice(0)) {
    await new Promise<void>((r) => s.close(() => r()));
  }
  await bundle.cleanup();
  await rm(dir, { recursive: true, force: true });
});

/** An endpoint with Dev-Login; returns a client for the person. */
async function as(
  actor: "agent" | "human",
  person: string,
): Promise<{
  call: (name: string, args: object) => Promise<Res>;
  close: () => Promise<void>;
}> {
  const app = createHttpApp({
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor,
    devLogin: dev,
  });
  const base = await new Promise<string>((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve(
        `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`,
      );
    });
    servers.push(server);
  });
  // The editor backend (human) takes only its cookie, an agent endpoint a
  // Bearer token (dev-login.test.ts).
  let headers: Record<string, string>;
  if (actor === "human") {
    const login = await fetch(`${base}/auth/dev/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: person }),
    });
    headers = {
      cookie: (login.headers.get("set-cookie") ?? "").split(";")[0]!,
    };
  } else {
    headers = { Authorization: `Bearer ${signDevToken(SECRET, person)}` };
  }
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers },
  });
  const client = new Client({ name: "inbox-test", version: "0.0.0" });
  await client.connect(transport);
  return {
    call: async (name, args) =>
      (await client.callTool({ name, arguments: { ...args } })) as Res,
    close: () => client.close(),
  };
}

interface Res {
  isError?: boolean;
  structuredContent?: Record<string, unknown> & {
    error?: { reason?: string };
  };
}

const newNote = (file: string, target?: string): object => ({
  note_title: "",
  file,
  ...(target !== undefined ? { target_bundle: target } : {}),
  title: "Neu",
  body: "Mango notes.",
  classification: "internal",
  type: "guideline",
});

const reason = (r: Res): string | undefined =>
  r.structuredContent?.error?.reason;

describe("a new note waits in the inbox of its target bundle", () => {
  it("lands in <bundle>/inbox/, readable by that bundle's readers only", async () => {
    const anna = await as("agent", "anna");
    const res = await anna.call("create_section", newNote("neu.md", "a"));
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent?.["file"]).toBe("a/inbox/neu.md");
    expect(
      (res.structuredContent?.["placement"] as { proposed_location: string })
        .proposed_location,
    ).toBe("a");
    // Before: in the one inbox; Anna would not have seen her own note
    // there if it was narrow.
    const read = await anna.call("read_note", { file: "a/inbox/neu.md" });
    expect(read.isError).toBeFalsy();

    const bert = await as("agent", "bert");
    const denied = await bert.call("read_note", { file: "a/inbox/neu.md" });
    expect(reason(denied)).toBe("bundle_not_readable");
    // The review list names it for Anna, not for Bert.
    const queue = async (c: typeof anna): Promise<string[]> =>
      (
        (await c.call("list_review_queue", {})).structuredContent?.[
          "inbox"
        ] as { file: string }[]
      ).map((i) => i.file);
    expect(await queue(anna)).toEqual(["a/inbox/neu.md"]);
    expect(await queue(bert)).toEqual([]);
    await anna.close();
    await bert.close();
  });

  it("a folder inside a bundle as target: the inbox is that bundle's", async () => {
    const anna = await as("agent", "anna");
    const res = await anna.call(
      "create_section",
      newNote("neu.md", "a/berichte"),
    );
    expect(res.structuredContent?.["file"]).toBe("a/inbox/neu.md");
    expect(
      (res.structuredContent?.["placement"] as { proposed_location: string })
        .proposed_location,
    ).toBe("a/berichte");
    await anna.close();
  });

  it("refuses a new note without a target, or with the general inbox, or an unknown one", async () => {
    const anna = await as("agent", "anna");
    expect(reason(await anna.call("create_section", newNote("n1.md")))).toBe(
      "target_required",
    );
    // The general inbox is no target: for Anna it is not even readable,
    // for Vera, who reads it, it still is no target.
    expect(
      reason(await anna.call("create_section", newNote("n2.md", "inbox"))),
    ).toBe("bundle_not_readable");
    const vera = await as("agent", "vera");
    expect(
      reason(await vera.call("create_section", newNote("n2.md", "inbox"))),
    ).toBe("target_required");
    await vera.close();
    expect(
      reason(await anna.call("create_section", newNote("n3.md", "nirgends"))),
    ).toBe("target_unknown");
    // A bundle she may not read: refused before the tool runs.
    expect(
      reason(await anna.call("create_section", newNote("n4.md", "b"))),
    ).toBe("bundle_not_readable");
    await anna.close();
  });

  it("a section added to an existing note needs no target", async () => {
    const anna = await as("agent", "anna");
    const res = await anna.call("create_section", {
      file: "a/x.md",
      title: "Mehr",
      body: "More.",
      type: "guideline",
    });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent?.["file"]).toBe("a/x.md");
    await anna.close();
  });

  it("refuses a target whose inbox folder is another bundle", async () => {
    await bundle.write(
      "a/inbox/.taflux.yaml",
      "bundle_id: bnd_0a0a01\nreaders:\n  - projekt-a\nmaintainers:\n  - projekt-a\n",
    );
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "nested"]);
    const anna = await as("agent", "anna");
    // a/inbox is a bundle of its own, so a/ has no inbox of its own: the
    // note would land in another reader circle.
    expect(
      reason(await anna.call("create_section", newNote("n.md", "a"))),
    ).toBe("target_inbox_taken");
    await anna.close();
  });
});

describe("only imports go without a target, into the general inbox", () => {
  it("an import without a target waits in the general inbox, narrow", async () => {
    const vera = await as("human", "vera");
    const res = await vera.call("import_note", {
      file: "import.md",
      markdown: "# Import\n\n## Teil\n\nImported text.\n",
      classification: "internal",
    });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent?.["file"]).toBe("inbox/import.md");
    await vera.close();
    const anna = await as("human", "anna");
    expect(
      reason(await anna.call("read_note", { file: "inbox/import.md" })),
    ).toBe("bundle_not_readable");
    // With a target, in that bundle's inbox.
    const own = await anna.call("import_note", {
      file: "import.md",
      markdown: "# Import\n\n## Teil\n\nImported text.\n",
      classification: "internal",
      target_bundle: "a",
    });
    expect(own.structuredContent?.["file"]).toBe("a/inbox/import.md");
    await anna.close();
  });
});

describe("list_bundles says where a person may put a new note", () => {
  it("marks readable bundles for the asker and the general inbox", async () => {
    const anna = await as("agent", "anna");
    const res = await anna.call("list_bundles", {});
    const rows = (
      res.structuredContent?.["bundles"] as {
        path: string;
        readable: boolean;
        general_inbox: boolean;
      }[]
    ).map((b) => [b.path, b.readable, b.general_inbox]);
    expect(rows).toEqual(
      expect.arrayContaining([
        ["a", true, false],
        ["b", false, false],
        ["inbox", false, true],
      ]),
    );
    await anna.close();
  });
});

describe("filing moves the note out of the bundle's inbox", () => {
  it("into the bundle itself; the empty inbox folder goes", async () => {
    const agent = await as("agent", "anna");
    await agent.call("create_section", newNote("neu.md", "a"));
    await agent.close();
    const human = await as("human", "anna");
    const res = await human.call("file_note", {
      from: "a/inbox/neu.md",
      to: "a",
    });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent?.["to"]).toBe("a/neu.md");
    await expect(stat(join(bundle.root, "a", "inbox"))).rejects.toThrow();
    // «Zuletzt geändert von» (read_note last_change): from git, following
    // the move; the default git_author pseudonym puts her id.
    const read = await human.call("read_note", {
      file: "a/neu.md",
      last_change: true,
    });
    const last = read.structuredContent?.["last_change"] as {
      by: string;
      at: string;
      actor?: string;
    };
    expect(last.by).toBe("anna");
    expect(last.actor).toBe("human");
    expect(Number.isNaN(Date.parse(last.at))).toBe(false);
    // Without asking, no git call and no field.
    const plain = await human.call("read_note", { file: "a/neu.md" });
    expect(plain.structuredContent?.["last_change"]).toBeUndefined();
    await human.close();
  });
});
