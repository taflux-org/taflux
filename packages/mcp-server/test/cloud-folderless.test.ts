import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { type FileSystemPort, sectionChecksum } from "@taflux/knowledge-store";
import { HashingEmbedder } from "@taflux/retrieval";
import { freshTestDatabase, type TestDatabase } from "@taflux/retrieval/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SystemGit } from "../src/git-adapter.js";
import { createHttpApp } from "../src/http.js";
import {
  assertCloudAccessMatches,
  DbMetaFileSystem,
  EmptyFileSystem,
  inboxEndpointSpace,
} from "../src/inbox/cloud-endpoint.js";
import { Indexer } from "../src/indexer/indexer.js";
import { buildEmbedder, configuredVectorTuning } from "../src/operations.js";
import { buildServer, readConfig } from "../src/server.js";
import type { ToolContext } from "../src/tools/context.js";
import { resolveDisclosure } from "../src/tools/delivery-finding.js";
import { actorAsPerson, type Bundle, confirmedBy, makeBundle, noteText } from "./helpers.js";

/**
 * The endpoint of a filtering trust space without the folder of the
 * knowledge base (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-68df271, #tfx-9ebd009, #tfx-ccf96e4,
 * §2.9, §2.10; Schritt 11).
 *
 *  - It starts only with its inbox and its state folder, never with the
 *    folder of the knowledge base, and not with a foreign note in its inbox.
 *  - write_only (the default): no database; it offers writing only.
 *  - read_write: its database, and from it the metadata; it offers the
 *    reading tools too, and they answer from there.
 *  - Neither has a path to a file of the main repository.
 */

const SECRET_TEXT = "Die Pauschale der Geschäftsleitung beträgt 900 Franken.";
const OPEN_TEXT = "Reisekosten werden gegen Beleg erstattet.";
const NOTE = noteText({
  title: "Spesen",
  body: `## Regel {#sec-a10001}\n\n${OPEN_TEXT}\n\n` + `## Pauschale {#sec-b20002}\n\n${SECRET_TEXT}`,
  sections: [
    {
      id: "sec-a10001",
      classification: "public",
      classification_confirmed_at: "2026-05-01T09:00:00Z",
      verified: [confirmedBy(OPEN_TEXT)],
    },
    {
      id: "sec-b20002",
      classification: "secret",
      classification_confirmed_at: "2026-05-01T09:00:00Z",
      verified: [confirmedBy(SECRET_TEXT)],
    },
  ],
});

const policy = (access: string) => `---
type: schema
trust_spaces:
  - name: local
    max_classification: secret
  - name: cloud
    max_classification: internal
${access}---

## Trust spaces
`;

const AUTHOR = { name: "t", email: "t@taflux.test" };

let scratch: string;
let stateDir: string;
let inboxDir: string;

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), "taflux-folderless-"));
  stateDir = join(scratch, "state");
  inboxDir = join(scratch, "inbox");
  await mkdir(stateDir, { recursive: true });
});

afterEach(async () => {
  await rm(scratch, { recursive: true, force: true });
});

async function connect(profile: string, env: Record<string, string> = {}) {
  const saved = { ...process.env };
  Object.assign(process.env, env);
  try {
    const asker = await actorAsPerson(stateDir, "agent");
    const server = buildServer({
      ...(profile === "write-only" ? {} : { currentPerson: () => asker }),
      bundleRoot: stateDir,
      stateDir,
      author: AUTHOR,
      actor: "agent",
      trustSpace: "cloud",
      profile,
      inboxDir,
    });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "folderless", version: "0.0.0" });
    await Promise.all([server.connect(st), client.connect(ct)]);
    return {
      client,
      close: async () => {
        await client.close();
        await server.close();
      },
    };
  } finally {
    process.env = saved;
  }
}

describe("start refusals (§2.8, §2.10)", () => {
  const env = (extra: Record<string, string>) => ({
    TAFLUX_GIT_AUTHOR_NAME: "t",
    TAFLUX_GIT_AUTHOR_EMAIL: "t@taflux.test",
    TAFLUX_TRUST_SPACE: "cloud",
    TAFLUX_INBOX_DIR: inboxDir,
    TAFLUX_STATE_DIR: stateDir,
    TAFLUX_PROFILE: "write-only",
    ...extra,
  });

  it("starts with only its inbox and its state folder", () => {
    const c = readConfig(env({}));
    expect(c.stateDir).toBe(stateDir);
    expect(c.bundleRoot).toBe(stateDir);
  });

  it("refuses the folder of the knowledge base", () => {
    expect(() => readConfig(env({ TAFLUX_BUNDLE_ROOT: "/bundle" }))).toThrow(/TAFLUX_BUNDLE_ROOT is set/);
  });

  it("refuses a state or inbox folder that holds the knowledge base", async () => {
    await mkdir(join(stateDir, "schema"), { recursive: true });
    expect(() => readConfig(env({}))).toThrow(/schema\/ or a bundle manifest/);
    await rm(join(stateDir, "schema"), { recursive: true });
    await mkdir(join(inboxDir, "projekte"), { recursive: true });
    await writeFile(join(inboxDir, "projekte", ".taflux.yaml"), "bundle_id: x\n");
    expect(() => readConfig(env({}))).toThrow(/schema\/ or a bundle manifest/);
  });

  it("refuses a note in its inbox that a cloud endpoint did not write", async () => {
    await mkdir(join(inboxDir, "inbox"), { recursive: true });
    await writeFile(join(inboxDir, "inbox", "spesen.md"), NOTE);
    expect(() => readConfig(env({}))).toThrow(/not in quarantine/);
  });

  it("refuses a database under write_only, and none under read_write", () => {
    expect(() => readConfig(env({ TAFLUX_PG_URL: "postgres://x@y/z" }))).toThrow(
      /TAFLUX_PG_URL is set under the profile write-only/,
    );
    expect(() => readConfig(env({ TAFLUX_PROFILE: "read-write" }))).toThrow(/TAFLUX_PG_URL is not set/);
  });

  it("refuses without a state folder", () => {
    const e = env({});
    delete (e as Record<string, string | undefined>).TAFLUX_STATE_DIR;
    expect(() => readConfig(e)).toThrow(/TAFLUX_STATE_DIR is not set/);
  });
});

describe("write_only (the default)", () => {
  it("offers writing only, and /classify is not answered here", async () => {
    const c = await connect("write-only");
    try {
      const names = (await c.client.listTools()).tools.map((t) => t.name).sort();
      expect(names).toEqual(["create_section", "propose_change"]);
    } finally {
      await c.close();
    }
    const app = createHttpApp({
      bundleRoot: stateDir,
      stateDir,
      author: AUTHOR,
      actor: "agent",
      trustSpace: "cloud",
      profile: "write-only",
      inboxDir,
      inboxToken: "0123456789abcdef0123",
    });
    const server = await new Promise<import("node:http").Server>((r) => {
      const s = app.listen(0, "127.0.0.1", () => r(s));
    });
    try {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      const res = await fetch(`http://127.0.0.1:${port}/classify`, {
        method: "POST",
        body: JSON.stringify({ text: "Pauschale" }),
      });
      expect(res.status).toBe(503);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});

describe("read_write", () => {
  let bundle: Bundle;
  let local: TestDatabase;
  let cloud: TestDatabase;

  beforeEach(async () => {
    bundle = await makeBundle();
    await bundle.write("schema/trust-spaces.md", policy("    cloud_access: read_write\n"));
    await bundle.write("richtlinien/spesen.md", NOTE);
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "seed"]);
    local = await freshTestDatabase("f_local");
    cloud = await freshTestDatabase("f_cloud");
    await index();
  });

  async function index(): Promise<void> {
    const indexer = new Indexer({
      git: new SystemGit(bundle.root),
      // The same embedder the endpoint builds from the environment.
      embedder: buildEmbedder(),
      // …and the same index settings it reads from the environment.
      ...configuredVectorTuning(),
      spaces: [
        { name: "local", url: local.url },
        { name: "cloud", url: cloud.url },
      ],
      log: () => undefined,
    });
    try {
      await indexer.sync();
    } finally {
      await indexer.close();
    }
  }

  async function setDisclosure(level: string): Promise<void> {
    await bundle.write("schema/trust-spaces.md", policy(`    cloud_access: read_write\n    disclosure: ${level}\n`));
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", `disclosure ${level}`]);
    await index();
  }

  afterEach(async () => {
    await local.drop();
    await cloud.drop();
    await bundle.cleanup();
  });

  it("starts only when the database says read_write", async () => {
    const meta = new DbMetaFileSystem(cloud.url);
    try {
      await expect(assertCloudAccessMatches(meta, "cloud")).resolves.toBeUndefined();
    } finally {
      await meta.close();
    }
    await expect(assertCloudAccessMatches(new EmptyFileSystem(), "cloud")).rejects.toThrow(/holds no trust spaces/);
  });

  it("takes the disclosure level of its trust space from its database, for every answer anew", async () => {
    const meta = new DbMetaFileSystem(cloud.url, 0);
    const endpoint = (fs: FileSystemPort) =>
      ({ fs, trustSpace: inboxEndpointSpace("cloud") }) as unknown as ToolContext;
    const level = () => resolveDisclosure(endpoint(meta));
    try {
      expect(await level()).toBe("L2");
      await setDisclosure("L1");
      expect(await level()).toBe("L1");
      await setDisclosure("L0");
      expect(await level()).toBe("L0");
    } finally {
      await meta.close();
    }
    // Without its trust space or without its database: nothing is said.
    expect(await resolveDisclosure(endpoint(new EmptyFileSystem()))).toBe("L0");
    const broken = new EmptyFileSystem();
    broken.readFile = async () => {
      throw new Error("database gone");
    };
    expect(await resolveDisclosure(endpoint(broken))).toBe("L0");
  });

  it("says nothing about left-out sections with L0", async () => {
    const search = async () => {
      const c = await connect("read-write", { TAFLUX_PG_URL: cloud.url });
      try {
        return (await c.client.callTool({
          name: "search_knowledge",
          arguments: { query: "Reisekosten Beleg Pauschale Franken" },
        })) as { isError?: boolean; structuredContent?: Record<string, unknown> };
      } finally {
        await c.close();
      }
    };
    await setDisclosure("L0");
    const res = await search();
    expect(res.isError, JSON.stringify(res)).not.toBe(true);
    expect(res.structuredContent).not.toHaveProperty("omissions_checked");
    expect(res.structuredContent).not.toHaveProperty("possible_omissions");
  });

  // The endpoint has no knowledge base to ask, and its database is empty at the
  // first start: it asks its database before every search (ADR 0120).
  it("sends no question to an embedding model at a provider until its database holds the consent", async () => {
    const asked: string[] = [];
    const vectors = new HashingEmbedder(64);
    const provider = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => {
        body += c;
      });
      req.on("end", async () => {
        const { input } = JSON.parse(body) as { input: string[] };
        asked.push(...input);
        const data = (await vectors.embed(input)).map((embedding, index) => ({ index, embedding }));
        res.end(JSON.stringify({ data }));
      });
    });
    await new Promise<void>((r) => provider.listen(0, "127.0.0.1", r));
    const model = {
      TAFLUX_EMBEDDER: "llama",
      TAFLUX_EMBED_URL: `http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1/embeddings`,
      TAFLUX_EMBED_DIMENSION: "64",
    };
    const search = async () => {
      const c = await connect("read-write", { ...model, TAFLUX_EMBED_LOCATION: "external", TAFLUX_PG_URL: cloud.url });
      try {
        return (await c.client.callTool({
          name: "search_knowledge",
          arguments: { query: "Reisekosten Beleg" },
        })) as { isError?: boolean };
      } finally {
        await c.close();
      }
    };
    const policyWith = async (consent: string) => {
      const text = policy("    cloud_access: read_write\n");
      await bundle.write(
        "schema/trust-spaces.md",
        text.replace("max_classification: secret\n", `max_classification: secret\n${consent}`),
      );
      await bundle.git(["add", "-A"]);
      await bundle.git(["commit", "-q", "--allow-empty", "-m", "consent"]);
      // The index service of this test uses the same model as a local one.
      vi.stubEnv("TAFLUX_EMBED_LOCATION", "local");
      for (const [k, v] of Object.entries(model)) vi.stubEnv(k, v);
      try {
        await index();
      } finally {
        vi.unstubAllEnvs();
      }
    };
    try {
      await policyWith("");
      asked.length = 0;
      const refused = await search();
      expect(refused.isError, JSON.stringify(refused)).toBe(true);
      expect(JSON.stringify(refused)).toContain("embedder: external");
      expect(asked).toEqual([]);

      await policyWith("    embedder: external\n");
      asked.length = 0;
      // The endpoint keeps what it read from its database for five seconds.
      await vi.waitFor(async () => expect((await search()).isError).not.toBe(true), {
        timeout: 12_000,
        interval: 1000,
      });
      expect(asked.length).toBeGreaterThan(0);
      expect(asked.every((t) => t.endsWith("Query:Reisekosten Beleg"))).toBe(true);
    } finally {
      await new Promise((r) => provider.close(r));
    }
  });

  it("reads metadata and sections from its database, and nothing else", async () => {
    const c = await connect("read-write", { TAFLUX_PG_URL: cloud.url });
    try {
      const names = (await c.client.listTools()).tools.map((t) => t.name).sort();
      expect(names).toEqual([
        "create_section",
        "list_bundles",
        "list_vocabulary",
        "propose_change",
        "propose_vocabulary_term",
        "read_sections",
        "search_knowledge",
      ]);
      const vocab = (await c.client.callTool({
        name: "list_vocabulary",
        arguments: {},
      })) as { isError?: boolean };
      expect(vocab.isError).not.toBe(true);
      const hits = (await c.client.callTool({
        name: "search_knowledge",
        arguments: { query: "Reisekosten Beleg Pauschale Franken" },
      })) as { isError?: boolean; content?: { text?: string }[] };
      expect(hits.isError, JSON.stringify(hits)).not.toBe(true);
      const text = JSON.stringify(hits);
      expect(text).toContain("Beleg");
      expect(text).not.toContain("900 Franken");

      // A write naming a file of the main repository lands in the inbox;
      // the main repository is not reachable from here.
      const before = await bundle.git(["rev-parse", "HEAD"]);
      const res = (await c.client.callTool({
        name: "create_section",
        arguments: {
          file: "richtlinien/spesen.md",
          title: "Neu",
          body: "Text.",
          note_title: "Neu",
        },
      })) as { isError?: boolean; structuredContent?: { file?: string } };
      expect(res.isError, JSON.stringify(res)).not.toBe(true);
      expect(await bundle.git(["rev-parse", "HEAD"])).toBe(before);
    } finally {
      await c.close();
    }
  });

  it("a proposal needs the checksum of the text it read here; what is not here looks like what does not exist", async () => {
    const c = await connect("read-write", { TAFLUX_PG_URL: cloud.url });
    type Res = {
      isError?: boolean;
      content: { text: string }[];
      structuredContent?: { error?: { reason?: string; code?: string }; sections?: { checksum: string }[] };
    };
    const call = async (name: string, args: Record<string, unknown>) =>
      (await c.client.callTool({ name, arguments: args })) as Res;
    const propose = (section_id: string, more: Record<string, unknown>) =>
      call("propose_change", { file: "richtlinien/spesen.md", section_id, body: "Neuer Text.", ...more });
    try {
      const read = await call("read_sections", {
        sections: [{ file: "richtlinien/spesen.md", section_id: "sec-a10001" }],
      });
      const checksum = read.structuredContent?.sections?.[0]?.checksum as string;
      expect(checksum).toBe(sectionChecksum("Regel", OPEN_TEXT));

      const missing = await propose("sec-a10001", { base_body: OPEN_TEXT });
      expect(missing.isError).toBe(true);
      expect(missing.content[0]?.text).toContain("checksum is missing");
      const stale = await propose("sec-a10001", { checksum: sectionChecksum("Regel", "Ein alter Text.") });
      expect(stale.structuredContent?.error?.reason).toBe("section_changed");

      // Confidential and unknown: the same answer but for the id itself, even
      // to somebody who knows the text.
      const secret = await propose("sec-b20002", { checksum: sectionChecksum("Pauschale", SECRET_TEXT) });
      const unknown = await propose("sec-ffffff", { checksum });
      expect(secret.isError).toBe(true);
      expect(JSON.stringify(secret).replaceAll("sec-b20002", "ID")).toBe(
        JSON.stringify(unknown).replaceAll("sec-ffffff", "ID"),
      );

      const taken = await propose("sec-a10001", { checksum: checksum.toUpperCase() });
      expect(taken.isError, JSON.stringify(taken)).not.toBe(true);
    } finally {
      await c.close();
    }
  });
});

/**
 * The term counts at the endpoint without the folder (Teil C, Schritt 7;
 * entwurf §6 Frage 7, §9.4): counted by the index service
 * only over what the space admits, into `term_usage` of its database, so
 * `list_vocabulary` there does not show 0 for every term.
 */
describe("read_write: term counts from term_usage", () => {
  const LOHN = noteText({
    type: "principle",
    title: "Lohn",
    body: `## Lohnband {#sec-c30003}\n\n${SECRET_TEXT}`,
    sections: [
      {
        id: "sec-c30003",
        classification: "secret",
        classification_confirmed_at: "2026-05-01T09:00:00Z",
        verified: [confirmedBy(SECRET_TEXT)],
      },
    ],
  }).replace(/^type: principle$/m, "type: principle\ntags: [security]");
  const spesen = (secretClass: string) =>
    noteText({
      title: "Spesen",
      body: `## Regel {#sec-a10001}\n\n${OPEN_TEXT}\n\n` + `## Pauschale {#sec-b20002}\n\n${SECRET_TEXT}`,
      sections: [
        {
          id: "sec-a10001",
          classification: "public",
          classification_confirmed_at: "2026-05-01T09:00:00Z",
          verified: [confirmedBy(OPEN_TEXT)],
        },
        {
          id: "sec-b20002",
          type: "principle",
          classification: secretClass as "secret",
          classification_confirmed_at: "2026-05-01T09:00:00Z",
          verified: [confirmedBy(SECRET_TEXT)],
        },
      ],
    });

  let bundle: Bundle;
  let local: TestDatabase;
  let cloud: TestDatabase;
  let indexer: Indexer;

  beforeEach(async () => {
    bundle = await makeBundle();
    await bundle.write("schema/trust-spaces.md", policy("    cloud_access: read_write\n"));
    await bundle.write("richtlinien/spesen.md", spesen("secret"));
    await bundle.write("richtlinien/lohn.md", LOHN);
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "seed"]);
    local = await freshTestDatabase("t_local");
    cloud = await freshTestDatabase("t_cloud");
    indexer = new Indexer({
      git: new SystemGit(bundle.root),
      embedder: buildEmbedder(),
      // …and the same index settings it reads from the environment.
      ...configuredVectorTuning(),
      spaces: [
        { name: "local", url: local.url },
        { name: "cloud", url: cloud.url },
      ],
      log: () => undefined,
    });
    await indexer.sync();
  });

  afterEach(async () => {
    await indexer.close();
    await local.drop();
    await cloud.drop();
    await bundle.cleanup();
  });

  const usage = async (): Promise<Record<string, number>> => {
    const c = await connect("read-write", { TAFLUX_PG_URL: cloud.url });
    try {
      const res = (await c.client.callTool({
        name: "list_vocabulary",
        arguments: {},
      })) as {
        structuredContent?: { terms?: { kind: string; term: string; usage: number }[] };
      };
      return Object.fromEntries((res.structuredContent?.terms ?? []).map((t) => [`${t.kind}:${t.term}`, t.usage]));
    } finally {
      await c.close();
    }
  };

  it("counts only what the space admits, and follows each commit", async () => {
    // Admitted: spesen.md (one public section) with its type guideline.
    // Not admitted: the secret section's type, and lohn.md entirely.
    let u = await usage();
    expect(u["type:guideline"]).toBe(1);
    expect(u["type:principle"]).toBe(0);
    expect(u["tag:security"]).toBe(0);

    // A commit: the secret section becomes internal (admitted now), and
    // lohn.md goes away. Counted again only for the changed notes.
    await bundle.write("richtlinien/spesen.md", spesen("internal"));
    await bundle.git(["rm", "-q", "richtlinien/lohn.md"]);
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "change"]);
    const pass = await indexer.sync();
    expect(pass.spaces.find((s) => s.space === "cloud")?.mode).toBe("incremental");
    u = await usage();
    expect(u["type:guideline"]).toBe(1);
    expect(u["type:principle"]).toBe(1);
    expect(u["tag:security"]).toBe(0);

    // The same numbers as a full count.
    await indexer.sync({ full: true });
    expect(await usage()).toEqual(u);

    // A note that was counted goes away: its terms are taken off.
    await bundle.git(["rm", "-q", "richtlinien/spesen.md"]);
    await bundle.git(["commit", "-q", "-m", "gone"]);
    expect((await indexer.sync()).spaces.find((s) => s.space === "cloud")?.mode).toBe("incremental");
    u = await usage();
    expect(u["type:guideline"]).toBe(0);
    expect(u["type:principle"]).toBe(0);
  });
});
