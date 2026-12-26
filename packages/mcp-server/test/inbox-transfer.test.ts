import { execFile } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AUDIT_DIR } from "../src/audit.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { SystemGit } from "../src/git-adapter.js";
import { createHttpApp } from "../src/http.js";
import { removerTargetsFromEnv } from "../src/inbox/remover.js";
import { InboxTakeover, inboxSourcesFromEnv } from "../src/inbox/takeover.js";
import { countSourceSettings, inboxBundle } from "../src/inbox/transfer.js";
import { COUNT_REQUESTS_FILE, fetchRequests } from "../src/indexer/deferred-counts.js";
import { buildServer } from "../src/server.js";
import { type Bundle, connect, makeBundle } from "./helpers.js";

const run = promisify(execFile);

/**
 * The cloud endpoint on a host of its own (ADR 0083). The firewall lets
 * only the inside open connections, so the inside fetches:
 *  - the editor backend the new commits of the inbox, as a `git bundle`,
 *    with a token of its own that cannot remove files;
 *  - the index service the count requests, with the token it shows to
 *    remove files.
 * And an endpoint that only writes calls no model, so its host needs none.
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

/** The index service's token (removing files, count requests). */
const TOKEN = "inbox-token-0123456789abcdef";
/** The editor backend's token (fetching the inbox only). */
const FETCH = "fetch-token-0123456789abcdef";
const AUTHOR = { name: "t", email: "t@taflux.test" };

let bundle: Bundle;
let scratch: string;
let inboxDir: string;
let copyDir: string;
let stateDir: string;
let http: Server | undefined;
let base: string;

async function git(dir: string, args: string[]): Promise<string> {
  return (await run("git", ["-C", dir, ...args], { encoding: "utf8" })).stdout;
}

/** An agent writes a note through the write-only cloud endpoint. */
async function cloudWrites(file: string): Promise<void> {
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
  const client = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  try {
    const r = (await client.callTool({
      name: "create_section",
      arguments: {
        file,
        title: "Recherche",
        body: "Was die öffentliche KI gefunden hat.",
        note_title: "Recherche",
      },
    })) as { isError?: boolean };
    expect(r.isError).not.toBe(true);
  } finally {
    await client.close();
    await server.close();
  }
}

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
    inboxFetchToken: FETCH,
  });
  await new Promise<void>((r) => {
    http = app.listen(0, "127.0.0.1", () => r());
  });
  base = `http://127.0.0.1:${(http!.address() as AddressInfo).port}`;
}

function takeover(source: string, token?: string): InboxTakeover {
  const fs = new BundleFileSystem(bundle.root);
  return new InboxTakeover({
    sources: [{ name: "cloud", source, ...(token ? { token } : {}) }],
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
  scratch = await mkdtemp(join(tmpdir(), "taflux-transfer-"));
  inboxDir = join(scratch, "inbox-cloud");
  copyDir = join(scratch, "copies");
  stateDir = join(scratch, "state");
  await mkdir(stateDir, { recursive: true });
});

afterEach(async () => {
  if (http) await new Promise<void>((r) => http!.close(() => r()));
  http = undefined;
  await bundle.cleanup();
  await rm(scratch, { recursive: true, force: true });
});

describe("the inbox reaches the inside as a git bundle over HTTPS (ADR 0083)", () => {
  it("only with the editor backend's token; taken over once; afterwards only newer commits, and nothing when nothing is new", async () => {
    await cloudWrites("notes/one.md");
    await listen();
    const url = `${base}/inbox/bundle`;
    const get = (token: string) => fetch(url, { headers: { authorization: `Bearer ${token}` } });

    // Protective side: no token, a wrong one, and the index service's token
    // (which may remove files, but not read the inbox) are refused.
    expect((await fetch(url)).status).toBe(401);
    expect((await get("wrong-token-0123456789")).status).toBe(401);
    expect((await get(TOKEN)).status).toBe(401);
    // Useful side: the editor backend's token gets the bundle, and the
    // takeover reads the note from it.
    const ok = await get(FETCH);
    expect(ok.status).toBe(200);
    expect((await ok.arrayBuffer()).byteLength).toBeGreaterThan(0);
    const first = await takeover(url, FETCH).once();
    expect(first.map((i) => i.outcome)).toEqual(["taken"]);
    expect(await bundle.git(["log", "-1", "--format=%B"])).toContain("Taflux-Inbox: cloud:");

    // Nothing new: the endpoint answers 204, nothing is taken again.
    const have = (await git(inboxDir, ["rev-parse", "HEAD"])).trim();
    expect((await fetch(`${url}?have=${have}`, { headers: { authorization: `Bearer ${FETCH}` } })).status).toBe(204);
    expect(await takeover(url, FETCH).once()).toEqual([]);

    // A second note: the bundle for `have` holds only the newer commit; a
    // repository without the earlier commits refuses it at `git bundle
    // verify`, the copy accepts it.
    await cloudWrites("notes/two.md");
    const partial = await inboxBundle(inboxDir, have);
    expect(partial.status).toBe(200);
    if (partial.status === 200) {
      const empty = join(scratch, "empty.git");
      await run("git", ["init", "--bare", "--quiet", empty]);
      await expect(run("git", ["--git-dir", empty, "bundle", "verify", partial.file])).rejects.toThrow();
      await run("git", ["--git-dir", join(copyDir, "cloud.git"), "bundle", "verify", partial.file]);
      await partial.cleanup();
    }
    const second = await takeover(url, FETCH).once();
    expect(second.filter((i) => i.outcome === "taken").map((i) => i.path)).toEqual([expect.stringContaining("two")]);
  });

  it("a file that fails git bundle verify is not fetched from; a valid one is", async () => {
    await cloudWrites("notes/one.md");
    const good = await inboxBundle(inboxDir, undefined);
    expect(good.status).toBe(200);
    let serve: "garbage" | "good" = "garbage";
    const fake = createServer((_req, res) => {
      res.statusCode = 200;
      if (serve === "garbage") {
        res.end("# v2 git bundle\nnot a bundle at all\n");
      } else if (good.status === 200) {
        createReadStream(good.file).pipe(res);
      }
    });
    await new Promise<void>((r) => fake.listen(0, "127.0.0.1", () => r()));
    const url = `http://127.0.0.1:${(fake.address() as AddressInfo).port}/inbox/bundle`;
    try {
      const before = (await bundle.git(["rev-parse", "HEAD"])).trim();
      await expect(takeover(url, FETCH).once()).rejects.toThrow();
      expect((await bundle.git(["rev-parse", "HEAD"])).trim()).toBe(before);
      await expect(
        git(join(copyDir, "cloud.git"), ["rev-parse", "--verify", "-q", "refs/inbox/head"]),
      ).rejects.toThrow();

      serve = "good";
      const items = await takeover(url, FETCH).once();
      expect(items.map((i) => i.outcome)).toEqual(["taken"]);
    } finally {
      await new Promise<void>((r) => fake.close(() => r()));
      if (good.status === 200) await good.cleanup();
    }
  });
});

describe("the count requests reach the index service over HTTPS (ADR 0083)", () => {
  it("only with the index service's token, whole lines", async () => {
    await mkdir(join(stateDir, AUDIT_DIR), { recursive: true });
    const log = join(stateDir, AUDIT_DIR, COUNT_REQUESTS_FILE);
    await writeFile(log, '{"a":1}\n{"b":2}\n{"c":', "utf8");
    await listen();
    const url = `${base}/counts/requests`;

    // Protective side: no token and the editor backend's token are refused.
    expect((await fetch(url)).status).toBe(401);
    expect((await fetch(url, { headers: { authorization: `Bearer ${FETCH}` } })).status).toBe(401);
    // Useful side: whole lines only; the half line waits for the next read.
    expect(await fetchRequests(url, TOKEN)).toEqual(['{"a":1}', '{"b":2}']);
    // No file: nobody waits for a number.
    await rm(log);
    expect(await fetchRequests(url, TOKEN)).toEqual([]);
    await expect(fetchRequests(url, FETCH)).rejects.toThrow(/401/);
  });
});

describe("an address the inside fetches from is refused without TLS to another host or without a token", () => {
  it("for the inbox sources of the editor backend and the count sources of the index service", () => {
    const sources = (v: string, extra: Record<string, string> = {}) =>
      inboxSourcesFromEnv({ TAFLUX_INBOX_SOURCES: v, ...extra });
    // Allowed: a folder (no token), https with a token, http to this machine.
    expect(sources("cloud=/inbox-cloud")).toEqual([{ name: "cloud", source: "/inbox-cloud" }]);
    expect(sources("cloud=https://dmz.example/inbox/bundle", { TAFLUX_INBOX_FETCH_TOKEN_CLOUD: FETCH })[0]!.token).toBe(
      FETCH,
    );
    expect(sources("cloud=http://127.0.0.1:8848/inbox/bundle", { TAFLUX_INBOX_FETCH_TOKEN_CLOUD: FETCH })).toHaveLength(
      1,
    );
    // Refused: plain http to another host, a missing or short token, and
    // the index service's token in place of the editor backend's.
    expect(() => sources("cloud=http://dmz.example/inbox/bundle", { TAFLUX_INBOX_FETCH_TOKEN_CLOUD: FETCH })).toThrow(
      /https/,
    );
    expect(() => sources("cloud=https://dmz.example/inbox/bundle")).toThrow(/TAFLUX_INBOX_FETCH_TOKEN_CLOUD/);
    expect(() =>
      sources("cloud=https://dmz.example/inbox/bundle", { TAFLUX_INBOX_FETCH_TOKEN_CLOUD: "short" }),
    ).toThrow(/16/);
    expect(() => sources("cloud=https://dmz.example/inbox/bundle", { TAFLUX_INBOX_TOKEN_CLOUD: TOKEN })).toThrow(
      /TAFLUX_INBOX_FETCH_TOKEN_CLOUD/,
    );

    expect(countSourceSettings(["cloud"], { TAFLUX_COUNT_REQUESTS_CLOUD: "/state/x.jsonl" })).toEqual([
      { space: "cloud", requestFile: "/state/x.jsonl" },
    ]);
    expect(
      countSourceSettings(["cloud"], {
        TAFLUX_COUNT_REQUESTS_CLOUD: "https://dmz.example/counts/requests",
        TAFLUX_INBOX_TOKEN_CLOUD: TOKEN,
      })[0]!.token,
    ).toBe(TOKEN);
    expect(() =>
      countSourceSettings(["cloud"], {
        TAFLUX_COUNT_REQUESTS_CLOUD: "http://dmz.example/counts/requests",
        TAFLUX_INBOX_TOKEN_CLOUD: TOKEN,
      }),
    ).toThrow(/https/);
    expect(() =>
      countSourceSettings(["cloud"], { TAFLUX_COUNT_REQUESTS_CLOUD: "https://dmz.example/counts/requests" }),
    ).toThrow(/TAFLUX_INBOX_TOKEN_CLOUD/);
  });

  const target = (url: string) =>
    removerTargetsFromEnv({ TAFLUX_INBOX_REMOVE_CLOUD: url, TAFLUX_INBOX_TOKEN_CLOUD: TOKEN });

  it.each([
    "https://dmz.example/inbox/remove",
    // The address compose.yaml sets: a service in the same Docker network.
    "http://taflux-cloud:8848/inbox/remove",
    "http://127.0.0.1:8848/inbox/remove",
    "http://[::1]:8848/inbox/remove",
  ])("asks for removal at %s", (url) => {
    expect(target(url)).toEqual([{ name: "cloud", url, token: TOKEN }]);
  });

  it.each([
    "http://dmz.example/inbox/remove",
    "http://192.168.1.20:8848/inbox/remove",
    // The same address as one number, and an IPv6 address: no dot in either.
    "http://3232235796:8848/inbox/remove",
    "http://[fd00::20]:8848/inbox/remove",
    "ftp://taflux-cloud/inbox/remove",
    "taflux-cloud/inbox/remove",
  ])("refuses to send the removal token to %s", (url) => {
    expect(() => target(url)).toThrow(/TAFLUX_INBOX_REMOVE_CLOUD.*Refusing to start/);
  });

  it("a service name is no way around https for the addresses the inside fetches from", () => {
    expect(() =>
      countSourceSettings(["cloud"], {
        TAFLUX_COUNT_REQUESTS_CLOUD: "http://taflux-cloud:8848/counts/requests",
        TAFLUX_INBOX_TOKEN_CLOUD: TOKEN,
      }),
    ).toThrow(/https/);
  });
});

describe("an endpoint that only writes calls no model (ADR 0083, point 3)", () => {
  it("an unknown type: no model request under write_only, a model request at an endpoint that reads", async () => {
    const seen: string[] = [];
    const model = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        seen.push(body);
        const n = (JSON.parse(body || "{}") as { input?: unknown[] }).input?.length ?? 1;
        res.setHeader("content-type", "application/json");
        res.end(
          JSON.stringify({ data: Array.from({ length: n }, (_, index) => ({ index, embedding: Array(8).fill(0.1) })) }),
        );
      });
    });
    await new Promise<void>((r) => model.listen(0, "127.0.0.1", r));
    const keys = ["TAFLUX_EMBEDDER", "TAFLUX_EMBED_URL", "TAFLUX_EMBED_DIMENSION"] as const;
    const saved = keys.map((k) => process.env[k]);
    process.env.TAFLUX_EMBEDDER = "llama";
    process.env.TAFLUX_EMBED_URL = `http://127.0.0.1:${(model.address() as AddressInfo).port}/v1/embeddings`;
    process.env.TAFLUX_EMBED_DIMENSION = "8";
    const UNKNOWN = "merkblatt-xyz";
    const asked = () => seen.filter((b) => b.includes(UNKNOWN)).length;
    try {
      // Protective side: the blind writer is told the type is unknown,
      // by spelling, without a request to the model. On the folder of the
      // knowledge base, so that a vocabulary exists to compare with (an
      // empty one would ask no model either way).
      const server = buildServer({
        bundleRoot: bundle.root,
        author: AUTHOR,
        actor: "agent",
        profile: "write-only",
        clientId: "kundenportal",
        editorBaseUrl: "http://x",
      });
      const [ct, st] = InMemoryTransport.createLinkedPair();
      const blind = new Client({ name: "t", version: "0" });
      await Promise.all([server.connect(st), blind.connect(ct)]);
      try {
        const r = (await blind.callTool({
          name: "create_section",
          arguments: { file: "notes/x.md", title: "X", body: "Text.", note_title: "X", type: UNKNOWN },
        })) as { isError?: boolean; content?: { text?: string }[] };
        expect(r.isError).toBe(true);
        expect(r.content?.[0]?.text).toContain(UNKNOWN);
      } finally {
        await blind.close();
        await server.close();
      }
      expect(asked()).toBe(0);

      // Useful side: an endpoint that reads still compares by meaning.
      const reader = await connect(bundle.root);
      try {
        await reader.client.callTool({
          name: "create_section",
          arguments: {
            file: "internal/guidelines/auth-service.md",
            title: "X",
            body: "Text.",
            note_title: "",
            classification: "internal",
            type: UNKNOWN,
          },
        });
      } finally {
        await reader.close();
      }
      expect(asked()).toBeGreaterThan(0);
    } finally {
      keys.forEach((k, i) => {
        if (saved[i] === undefined) delete process.env[k];
        else process.env[k] = saved[i];
      });
      await new Promise<void>((r) => model.close(() => r()));
    }
  });
});
