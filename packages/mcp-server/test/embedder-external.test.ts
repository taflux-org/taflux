import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { assertEmbedderAllowed, buildEmbedder, isOwnNetwork, rerankSettingsFor } from "../src/operations.js";
import { llmSettingsFromEnv } from "../src/suggester/llm.js";

/**
 * An embedding model at a provider (ADR 0120). It reads every section, also
 * secret ones, and every search text. Nothing goes there without the consent
 * in schema/trust-spaces.md, and a model declared as local cannot stand on
 * the internet.
 *
 * Part of `pnpm test:leak`: an image that sends texts out without the consent
 * must not be built.
 */

const spaces = (extra: string, max = "secret") =>
  `---\ntype: schema\ntrust_spaces:\n  - name: local\n    max_classification: ${max}\n${extra}---\n\n## Trust spaces\n`;
const CONSENT = "    embedder: external\n";

let provider: Server;
let sent: string[];
/** What the provider answers instead of vectors. */
let redirectTo: string | undefined;
let root: string;

beforeEach(async () => {
  sent = [];
  redirectTo = undefined;
  provider = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => {
      body += c;
    });
    req.on("end", () => {
      const { input = [] } = JSON.parse(body) as { input?: string[] };
      sent.push(...input);
      if (redirectTo) {
        res.writeHead(307, { location: redirectTo }).end();
        return;
      }
      res.end(JSON.stringify({ data: input.map((_, index) => ({ index, embedding: [1, 0] })) }));
    });
  });
  await new Promise<void>((r) => provider.listen(0, "127.0.0.1", r));
  root = await mkdtemp(join(tmpdir(), "taflux-embedder-external-"));
  await mkdir(join(root, "schema"));
});
afterEach(async () => {
  await new Promise((r) => provider.close(r));
  await rm(root, { recursive: true, force: true });
});

const url = () => `http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1/embeddings`;
const env = (extra: Record<string, string> = {}): NodeJS.ProcessEnv => ({
  TAFLUX_EMBEDDER: "llama",
  TAFLUX_EMBED_URL: url(),
  TAFLUX_EMBED_DIMENSION: "2",
  TAFLUX_EMBED_LOCATION: "external",
  ...extra,
});
const policy = (text: string) => writeFile(join(root, "schema/trust-spaces.md"), text);

describe("the consent of the knowledge base", () => {
  it.each([
    ["is missing", spaces("")],
    ["is spelled differently", spaces("    embedder: extern\n")],
    ["is the one of another model", spaces("    llm: external\n    reranker: external\n")],
    [
      "stands in a filtering space only",
      `${spaces("", "secret").replace("---\n\n", `  - name: cloud\n    max_classification: internal\n${CONSENT}---\n\n`)}`,
    ],
    ["stands in a policy whose most closed space filters", spaces(CONSENT, "internal")],
    ["cannot be parsed", "---\ntrust_spaces: [\n---\n"],
  ])("%s: nothing is sent, and a process with the knowledge base does not start", async (_what, text) => {
    await policy(text);
    const fs = new BundleFileSystem(root);
    await expect(buildEmbedder(env(), fs).embed(["geheim"])).rejects.toThrow(/embedder: external/);
    await expect(buildEmbedder(env(), fs).embed(["geheime Frage"], "query")).rejects.toThrow(/Nothing was sent/);
    await expect(assertEmbedderAllowed(fs, env())).rejects.toThrow(/Refusing to start/);
    expect(sent).toEqual([]);
  });

  it("there is no file, no place to read it, or reading fails: nothing is sent", async () => {
    await expect(buildEmbedder(env(), new BundleFileSystem(root)).embed(["a"])).rejects.toThrow(/Nothing was sent/);
    await expect(buildEmbedder(env()).embed(["a"])).rejects.toThrow(/Nothing was sent/);
    const gone = {
      readFile: async () => {
        throw new Error("database gone");
      },
    };
    await expect(buildEmbedder(env(), gone).embed(["a"])).rejects.toThrow(/cannot be read/);
    expect(sent).toEqual([]);
  });

  it("is given: the texts go; taken back: the next request already stops, also in the middle of a batch", async () => {
    await policy(spaces(CONSENT));
    const fs = new BundleFileSystem(root);
    await expect(assertEmbedderAllowed(fs, env())).resolves.toBeUndefined();
    const embedder = buildEmbedder(env(), fs);
    await embedder.embed(["eins"]);
    expect(sent).toEqual(["eins"]);

    // 40 texts are three requests; the consent ends after the first one.
    let asked = 0;
    const until = { readFile: async () => (asked++ === 0 ? spaces(CONSENT) : spaces("")) };
    sent = [];
    const many = Array.from({ length: 40 }, (_, i) => `Text ${i}`);
    await expect(buildEmbedder(env(), until).embed(many)).rejects.toThrow(/Nothing was sent/);
    expect(sent).toHaveLength(16);
  });

  it("a local model needs none", async () => {
    const local = env({ TAFLUX_EMBED_LOCATION: "local" });
    await expect(assertEmbedderAllowed(new BundleFileSystem(root), local)).resolves.toBeUndefined();
    await buildEmbedder(local).embed(["a"]);
    await buildEmbedder(env({ TAFLUX_EMBED_LOCATION: "" })).embed(["b"]);
    expect(sent).toEqual(["a", "b"]);
  });

  it("an unknown location, or a provider for an embedder that has none, stops the start", () => {
    expect(() => buildEmbedder(env({ TAFLUX_EMBED_LOCATION: "extern" }))).toThrow(/Unknown TAFLUX_EMBED_LOCATION/);
    expect(() => buildEmbedder(env({ TAFLUX_EMBEDDER: "ollama" }))).toThrow(/TAFLUX_EMBEDDER=llama/);
  });
});

describe("a local model stands in the own network", () => {
  it.each([
    "http://127.0.0.1:8081/v1",
    "http://localhost:8081",
    "http://[::1]:8081",
    "http://models:8080/v1/embeddings",
    "http://host.docker.internal:8081",
    "https://taflux.localhost:8848",
    "http://studio.local",
    "http://10.1.2.3",
    "http://172.16.0.1",
    "http://172.31.255.254",
    "http://192.168.139.161",
    "http://[fd00::1]",
    // 127.0.0.1 in another spelling.
    "http://2130706433",
  ])("%s is", (address) => expect(isOwnNetwork(address)).toBe(true));

  it.each([
    "https://api.infomaniak.com/2/ai/1/openai/v1/embeddings",
    "http://8.8.8.8",
    "http://172.32.0.1",
    "http://172.15.0.1",
    "http://192.169.0.1",
    "http://11.0.0.1",
    "http://[2001:db8::1]",
    // The metadata service of cloud providers, and an address of all computers.
    "http://169.254.169.254",
    "http://0.0.0.0",
    // Only look like the own network.
    "https://localhost.example.com",
    "https://10.0.0.1.example.com",
    "https://models@api.example.com/v1",
    "https://api.example.com/models:8080/.local",
    // 8.8.8.8 in another spelling.
    "http://134744072",
    "http://[::ffff:8.8.8.8]",
    "not an address",
    "",
  ])("%s is not", (address) => expect(isOwnNetwork(address)).toBe(false));

  it("the embedding model, the reranker and the language model refuse the internet as local", () => {
    const provider = "https://api.example.com/v1/x";
    expect(() => buildEmbedder(env({ TAFLUX_EMBED_LOCATION: "", TAFLUX_EMBED_URL: provider }))).toThrow(
      /TAFLUX_EMBED_URL leads out of the own network/,
    );
    expect(() => buildEmbedder({ OLLAMA_HOST: provider })).toThrow(/OLLAMA_HOST leads out/);
    expect(() => rerankSettingsFor(undefined, { TAFLUX_RERANKER: "local", TAFLUX_RERANK_URL: provider })).toThrow(
      /TAFLUX_RERANK_URL leads out/,
    );
    const llm = { TAFLUX_LLM_URL: provider, TAFLUX_LLM_MODEL: "m" };
    expect(() => llmSettingsFromEnv({ ...llm, TAFLUX_LLM: "local" })).toThrow(/TAFLUX_LLM_URL leads out/);
    expect(llmSettingsFromEnv({ ...llm, TAFLUX_LLM: "external" }).location).toBe("external");
  });

  // The check sees only the address in the setting.
  it("a model cannot pass the texts on to another address", async () => {
    const reached = vi.fn();
    const other = createServer((_req, res) => {
      reached();
      res.end("{}");
    });
    await new Promise<void>((r) => other.listen(0, "127.0.0.1", r));
    try {
      redirectTo = `http://127.0.0.1:${(other.address() as AddressInfo).port}/`;
      await expect(buildEmbedder(env({ TAFLUX_EMBED_LOCATION: "local" })).embed(["geheim"])).rejects.toThrow();
      const rerank = rerankSettingsFor(undefined, { TAFLUX_RERANKER: "local", TAFLUX_RERANK_URL: url() })!;
      await expect(rerank.reranker.rerank("q", ["geheim"])).rejects.toThrow();
      expect(reached).not.toHaveBeenCalled();
    } finally {
      await new Promise((r) => other.close(r));
    }
  });
});
