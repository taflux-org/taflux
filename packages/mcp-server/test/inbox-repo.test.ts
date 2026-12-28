import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { SystemGit } from "../src/git-adapter.js";
import { createHttpApp } from "../src/http.js";
import { InboxRemover } from "../src/inbox/remover.js";
import { InboxTakeover, takeoverTrailer } from "../src/inbox/takeover.js";
import { buildServer } from "../src/server.js";
import { AUTH_OVERVIEW, actorAsPerson, type Bundle, makeBundle, STARTER } from "./helpers.js";

const run = promisify(execFile);

/**
 * The inbox repository of a filtering trust space (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-8e619be, Schritt 8):
 *  - the cloud endpoint writes new notes there, in quarantine, never into
 *    the main repository;
 *  - the editor backend takes each new file over into the main repository,
 *    still in quarantine, believing nothing of its state;
 *  - nothing the cloud wrote into the inbox's `.git` runs inside;
 *  - the index service asks the cloud endpoint to remove what was taken.
 */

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

const TOKEN = "inbox-token-0123456789abcdef";
const AUTHOR = { name: "t", email: "t@taflux.test" };

let bundle: Bundle;
let scratch: string;
let inboxDir: string;
let copyDir: string;
let stateDir: string;

async function git(dir: string, args: string[]): Promise<string> {
  return (await run("git", ["-C", dir, ...args], { encoding: "utf8" })).stdout;
}

async function cloudClient(): Promise<{
  client: Client;
  close: () => Promise<void>;
}> {
  // Since Schritt 11 without the folder of the knowledge base: its inbox,
  // its state folder, and under write_only nothing else.
  const server = buildServer({
    bundleRoot: stateDir,
    stateDir,
    author: AUTHOR,
    actor: "agent",
    trustSpace: "cloud",
    profile: "write-only",
    inboxDir,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "inbox-test", version: "0.0.0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

interface CreateOut {
  isError?: boolean;
  structuredContent?: {
    file?: string;
    section_id?: string;
    quarantine?: { token: string };
    error?: { reason?: string };
  };
}

async function create(client: Client, args: Record<string, unknown>): Promise<CreateOut> {
  return (await client.callTool({
    name: "create_section",
    arguments: {
      file: "notes/research.md",
      title: "Recherche",
      body: "Was die öffentliche KI gefunden hat.",
      note_title: "Recherche",
      ...args,
    },
  })) as CreateOut;
}

function takeover(): InboxTakeover {
  const fs = new BundleFileSystem(bundle.root);
  return new InboxTakeover({
    sources: [{ name: "cloud", source: inboxDir }],
    copyDir,
    root: fs.rootPath,
    fs,
    git: new SystemGit(fs.rootPath),
    author: AUTHOR,
    log: () => undefined,
  });
}

beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/trust-spaces.md", POLICY);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "policy"]);
  scratch = await mkdtemp(join(tmpdir(), "taflux-inbox-"));
  inboxDir = join(scratch, "inbox-cloud");
  copyDir = join(scratch, "copies");
  stateDir = join(scratch, "state");
  await mkdir(stateDir, { recursive: true });
});

afterEach(async () => {
  await bundle.cleanup();
  await rm(scratch, { recursive: true, force: true });
});

describe("the cloud endpoint writes into its inbox repository", () => {
  it("a new note lands there, in quarantine; the main repository is untouched", async () => {
    const before = await bundle.git(["rev-parse", "HEAD"]);
    const c = await cloudClient();
    try {
      const res = await create(c.client, {});
      expect(res.isError).not.toBe(true);
      const file = res.structuredContent!.file!;
      expect(file.startsWith("inbox/")).toBe(true);
      const md = await readFile(join(inboxDir, file), "utf8");
      expect(md).toContain("quarantine");
      expect(md).toContain("by: cloud");
      expect(await git(inboxDir, ["log", "--oneline"])).toContain("create_section");
      expect(existsSync(join(bundle.root, file))).toBe(false);
      expect(await bundle.git(["rev-parse", "HEAD"])).toBe(before);

      // A waiting note is written once.
      const again = await create(c.client, { file });
      expect(again.isError).toBe(true);
      expect(again.structuredContent?.error?.reason).toBe("inbox_note_exists");
    } finally {
      await c.close();
    }
  });

  it("an inbox repository is refused beside the folder of the knowledge base", () => {
    // Schritt 8 allowed it with the folder; since Schritt 11 never.
    for (const trustSpace of ["local", "cloud"]) {
      expect(() =>
        buildServer({
          bundleRoot: bundle.root,
          author: AUTHOR,
          actor: "agent",
          currentPerson: () => STARTER,
          trustSpace,
          inboxDir,
        }),
      ).toThrow(/Refusing to start/);
    }
  });
});

describe("the editor backend takes files over", () => {
  it("into the main repository, in quarantine, once, with the trailer", async () => {
    const c = await cloudClient();
    let token: string;
    let file: string;
    try {
      const res = await create(c.client, {});
      token = res.structuredContent!.quarantine!.token;
      file = res.structuredContent!.file!;
    } finally {
      await c.close();
    }
    const t = takeover();
    const first = await t.once();
    expect(first.map((i) => i.outcome)).toEqual(["taken"]);
    const md = await bundle.read(first[0]!.file!);
    expect(md).toContain(token);
    expect(md).toContain("by: cloud");
    expect(md).toContain("Was die öffentliche KI gefunden hat.");
    const blob = (await git(inboxDir, ["rev-parse", `HEAD:${file}`])).trim();
    expect(await bundle.git(["log", "-1", "--format=%B"])).toContain(takeoverTrailer("cloud", file, blob));
    // Once only.
    expect(await t.once()).toEqual([]);
  });

  async function withBundles(...bundles: [path: string, id: string, readers: string][]) {
    for (const [path, id, readers] of bundles) {
      await bundle.write(`${path}/.taflux.yaml`, `bundle_id: ${id}\nreaders: [${readers}]\nmaintainers: [admins]\n`);
    }
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "bundles"]);
  }

  /** The agent delivers one note, then one round of the takeover. */
  async function deliver(args: Record<string, unknown>) {
    const c = await cloudClient();
    try {
      const res = await create(c.client, args);
      expect(res.isError, JSON.stringify(res)).not.toBe(true);
    } finally {
      await c.close();
    }
    const [item] = await takeover().once();
    return item!;
  }

  // The endpoint stores every note as inbox/<name> (ADR 0118); the target
  // decides who may see it while it waits.
  it("a note with a target waits in the inbox of that bundle, with and without a general inbox", async () => {
    await withBundles(["projekte/a", "bnd_1c0001", "team-a"], ["projekte/b", "bnd_1c0002", "team-b"]);
    const first = await deliver({ target_bundle: "projekte/b" });
    expect(first).toMatchObject({ outcome: "taken", file: "projekte/b/inbox/research.md" });
    expect(await bundle.read(first.file!)).toContain("quarantine");

    await withBundles(["inbox", "bnd_1c0003", "admins"]);
    const second = await deliver({ file: "notes/second.md", target_bundle: "projekte/b/plans" });
    expect(second).toMatchObject({ outcome: "taken", file: "projekte/b/inbox/second.md" });
  });

  it("without a usable target it waits in the general inbox; where there is none it is refused, not lost", async () => {
    await withBundles(["projekte/a", "bnd_1c0001", "everyone"]);
    expect((await deliver({})).outcome).toBe("refused");
    await withBundles(["inbox", "bnd_1c0003", "admins"]);
    expect(await takeover().once()).toMatchObject([{ outcome: "taken", file: "inbox/research.md" }]);

    const gone = await deliver({ file: "notes/gone.md", target_bundle: "projekte/gone" });
    expect(gone).toMatchObject({ outcome: "taken", file: "inbox/gone.md" });
  });

  it("believes nothing of the file's state", async () => {
    await mkdir(join(inboxDir, "inbox"), { recursive: true });
    await run("git", ["init", "-q", inboxDir]);
    // Written by hand, as a broken-into cloud could: a forged sender, a
    // confirmation, ai_curated, a chosen arrival time and id.
    await writeFile(
      join(inboxDir, "inbox", "forged.md"),
      `---
type: guideline
title: Gefälscht
x-taflux-state:
  sections:
    - id: sec-f00001
      type: guideline
      validity: current
      tier: binding
      classification: public
      classification_confirmed_at: "2026-01-01T00:00:00Z"
      curation: ai_curated
      quarantine:
        by: someone-else
        at: "2020-01-01T00:00:00Z"
        token: qtok-0123456789abcdef01
      verified:
        - by: human:boss
          at: "2026-01-01T00:00:00Z"
---

## Text {#sec-f00001}

Inhalt.
`,
    );
    await git(inboxDir, ["add", "-A"]);
    await git(inboxDir, ["-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "x"]);
    const [item] = await takeover().once();
    expect(item?.outcome).toBe("taken");
    const md = await bundle.read(item!.file!);
    expect(md).not.toContain("sec-f00001");
    expect(md).not.toContain("someone-else");
    expect(md).not.toContain("2020-01-01");
    expect(md).not.toContain("classification_confirmed_at");
    expect(md).not.toContain("human:boss");
    expect(md).not.toContain("ai_curated");
    expect(md).toContain("by: cloud");
    expect(md).toContain("qtok-0123456789abcdef01");
  });

  it("refuses a section that did not come in quarantine, and a file outside an inbox folder", async () => {
    await run("git", ["init", "-q", inboxDir]);
    await mkdir(join(inboxDir, "inbox"), { recursive: true });
    await mkdir(join(inboxDir, "internal"), { recursive: true });
    const plain = `---
type: guideline
x-taflux-state:
  sections:
    - id: sec-f00002
      type: guideline
      validity: current
      tier: binding
      classification: internal
      curation: human_only
---

## Text {#sec-f00002}

Inhalt.
`;
    await writeFile(join(inboxDir, "inbox", "plain.md"), plain);
    await writeFile(
      join(inboxDir, "internal", "elsewhere.md"),
      plain.replace(
        "curation: human_only",
        "curation: human_only\n      quarantine: { by: cloud, at: '2026-11-20T00:00:00Z', token: qtok-0123456789abcdef02 }",
      ),
    );
    await git(inboxDir, ["add", "-A"]);
    await git(inboxDir, ["-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "x"]);
    const before = await bundle.git(["rev-parse", "HEAD"]);
    const items = await takeover().once();
    expect(items.map((i) => i.outcome).sort()).toEqual(["refused", "refused"]);
    expect(await bundle.git(["rev-parse", "HEAD"])).toBe(before);
  });

  it("runs nothing the inbox's .git holds", async () => {
    const c = await cloudClient();
    try {
      await create(c.client, {});
    } finally {
      await c.close();
    }
    const witness = join(scratch, "witness");
    const evil = join(scratch, "evil.sh");
    await writeFile(evil, `#!/bin/sh\necho ran >> "${witness}"\nexit 0\n`);
    await chmod(evil, 0o755);
    // What git would run if it worked in this repository: fsmonitor (on
    // status), hooks, and the pack-objects hook of upload-pack.
    await git(inboxDir, ["config", "core.fsmonitor", evil]);
    await git(inboxDir, ["config", "uploadpack.packObjectsHook", evil]);
    await git(inboxDir, ["config", "core.hooksPath", join(scratch, "hooks")]);
    await mkdir(join(scratch, "hooks"), { recursive: true });
    for (const hook of ["pre-upload-pack", "post-checkout", "reference-transaction", "pre-auto-gc"]) {
      await writeFile(join(scratch, "hooks", hook), `#!/bin/sh\n"${evil}"\n`);
      await chmod(join(scratch, "hooks", hook), 0o755);
    }
    const items = await takeover().once();
    expect(items.map((i) => i.outcome)).toEqual(["taken"]);
    expect(existsSync(witness)).toBe(false);
  });
});

describe("the index service has the cloud endpoint remove what was taken", () => {
  let http: Server | undefined;
  let url: string;

  async function listen(): Promise<void> {
    const app = createHttpApp({
      bundleRoot: stateDir,
      stateDir,
      author: AUTHOR,
      actor: "agent",
      trustSpace: "cloud",
      profile: "write-only",
      inboxDir,
      inboxToken: TOKEN,
    });
    await new Promise<void>((r) => {
      http = app.listen(0, "127.0.0.1", () => r());
    });
    const addr = http!.address();
    url = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}/inbox/remove`;
  }

  afterEach(async () => {
    if (http) await new Promise<void>((r) => http!.close(() => r()));
    http = undefined;
  });

  it("removes the taken file in the inbox repository, naming the main commit", async () => {
    await listen();
    const c = await cloudClient();
    let file: string;
    try {
      file = (await create(c.client, {})).structuredContent!.file!;
    } finally {
      await c.close();
    }
    await takeover().once();
    const main = (await bundle.git(["rev-parse", "HEAD"])).trim();
    const remover = new InboxRemover(bundle.root, [{ name: "cloud", url, token: TOKEN }], () => undefined);
    await remover.once();
    expect(remover.open()).toBe(0);
    expect(existsSync(join(inboxDir, file))).toBe(false);
    expect(await git(inboxDir, ["log", "-1", "--format=%B"])).toContain(`Taflux-Main-Commit: ${main}`);
    // The next takeover finds nothing new.
    expect(await takeover().once()).toEqual([]);
  });

  it("refuses a wrong key and a path outside the inbox's notes", async () => {
    await listen();
    const post = (body: unknown, token = TOKEN) =>
      fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
    const blob = "0".repeat(40);
    expect((await post({ path: "inbox/a.md", blob, main_commit: "abc1234" }, "wrong-token-0123456789")).status).toBe(
      401,
    );
    for (const path of ["../x.md", "/etc/passwd", "schema/vocabulary.md", "inbox/.taflux.yaml", "inbox/a.txt"]) {
      expect((await post({ path, blob, main_commit: "abc1234" })).status).toBe(400);
    }
    // A missing file is «absent», not an error: asking twice does no harm.
    const res = await post({
      path: "inbox/none.md",
      blob,
      main_commit: "abc1234",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ outcome: "absent" });
  });

  it("an endpoint with an inbox and no key does not start", () => {
    expect(() =>
      createHttpApp({
        bundleRoot: stateDir,
        stateDir,
        author: AUTHOR,
        actor: "agent",
        trustSpace: "cloud",
        profile: "write-only",
        inboxDir,
      }),
    ).toThrow(/TAFLUX_INBOX_TOKEN/);
  });
});

describe("proposals to existing sections (Schritt 9)", () => {
  const TARGET = "internal/guidelines/auth-service.md";

  async function targetId(): Promise<string> {
    const md = await bundle.read(TARGET);
    const lines = md.split("\n");
    const i = lines.findIndex((l) => l.includes(AUTH_OVERVIEW));
    for (let n = i; n >= 0; n--) {
      const m = /\{#(sec-[a-z0-9]+)\}/.exec(lines[n]!);
      if (m) return m[1]!;
    }
    throw new Error("no id");
  }

  async function humanClient() {
    const asker = await actorAsPerson(bundle.root, "human");
    const server = buildServer({
      currentPerson: () => asker,
      bundleRoot: bundle.root,
      author: AUTHOR,
      actor: "human",
    });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "editor", version: "0.0.0" });
    await Promise.all([server.connect(st), client.connect(ct)]);
    return {
      client,
      close: async () => {
        await client.close();
        await server.close();
      },
    };
  }

  async function propose(sectionId: string, base: string): Promise<string> {
    const c = await cloudClient();
    try {
      const res = (await c.client.callTool({
        name: "propose_change",
        arguments: {
          file: TARGET,
          section_id: sectionId,
          body: "The auth service issues tokens valid for ten minutes.",
          base_body: base,
          reason: "Neue Laufzeit laut Doku.\nZweite Zeile.",
        },
      })) as { isError?: boolean };
      expect(res.isError).not.toBe(true);
    } finally {
      await c.close();
    }
    const [item] = await takeover().once();
    expect(item?.outcome).toBe("taken");
    return item!.file!;
  }

  it("waits in quarantine, is taken over with its header, and a person takes it over", async () => {
    const id = await targetId();
    const before = await bundle.read(TARGET);
    const file = await propose(id, AUTH_OVERVIEW);
    const md = await bundle.read(file);
    expect(md).toContain(`proposal_for: "${TARGET}#${id}"`);
    expect(md).toContain("proposal_base:");
    expect(md).toContain("Neue Laufzeit laut Doku. Zweite Zeile.");
    // Nothing changed in the section yet.
    expect(await bundle.read(TARGET)).toBe(before);

    const h = await humanClient();
    try {
      const res = (await h.client.callTool({
        name: "apply_proposal",
        arguments: { file, target_file: TARGET },
      })) as { isError?: boolean; content?: { text?: string }[] };
      expect(res.isError, JSON.stringify(res)).not.toBe(true);
    } finally {
      await h.close();
    }
    expect(await bundle.read(TARGET)).toContain("valid for ten minutes");
    expect(existsSync(join(bundle.root, file))).toBe(false);
  });

  it("is refused when the section changed since the proposer saw it", async () => {
    const id = await targetId();
    const file = await propose(id, "a text the section never had");
    const h = await humanClient();
    try {
      const res = (await h.client.callTool({
        name: "apply_proposal",
        arguments: { file, target_file: TARGET },
      })) as {
        isError?: boolean;
        structuredContent?: { error?: { reason?: string } };
      };
      expect(res.isError).toBe(true);
      expect(res.structuredContent?.error?.reason).toBe("section_changed");
    } finally {
      await h.close();
    }
    expect(await bundle.read(TARGET)).not.toContain("valid for ten minutes");
    expect(existsSync(join(bundle.root, file))).toBe(true);
  });

  it("an agent cannot take a proposal over, and outside a filtering space nobody can propose", async () => {
    const asker = await actorAsPerson(bundle.root, "agent");
    const server = buildServer({
      currentPerson: () => asker,
      bundleRoot: bundle.root,
      author: AUTHOR,
      actor: "agent",
      trustSpace: "local",
    });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "a", version: "0.0.0" });
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const tools = (await client.listTools()).tools.map((t) => t.name);
      expect(tools).not.toContain("apply_proposal");
      // Offered in a filtering trust space only (Schritt 11).
      expect(tools).not.toContain("propose_change");
    } finally {
      await client.close();
      await server.close();
    }
  });
});
