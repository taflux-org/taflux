import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { makeBundle, REPO_MD, type Bundle } from "./helpers.js";
import { createHttpApp } from "../src/http.js";
import type { Server } from "node:http";

const AUTH = "internal/guidelines/auth-service.md";

let bundle: Bundle;
let httpServer: Server;
let baseUrl: string;

async function listen(actor: "agent" | "human"): Promise<void> {
  const app = createHttpApp({
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor,
    // Since ADR 0051 no endpoint runs without a known person.
    singlePerson: { id: "tester", name: "Tester", groups: [] },
  });
  await new Promise<void>((resolve) => {
    httpServer = app.listen(0, "127.0.0.1", () => {
      const addr = httpServer.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      baseUrl = `http://127.0.0.1:${port}/mcp`;
      resolve();
    });
  });
}

async function connectHttp(): Promise<{
  client: Client;
  close: () => Promise<void>;
}> {
  const transport = new StreamableHTTPClientTransport(new URL(baseUrl));
  const client = new Client({ name: "http-test", version: "0.0.0" });
  await client.connect(transport);
  return {
    client,
    close: async () => {
      await client.close();
    },
  };
}

beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/repo.md", REPO_MD);
});
afterEach(async () => {
  if (httpServer) await new Promise<void>((r) => httpServer.close(() => r()));
  await bundle.cleanup();
});

describe("Streamable HTTP transport (E-editor-writes-through-mcp foundation)", () => {
  it("serves the same nineteen agent tools over HTTP", async () => {
    await listen("agent");
    const { client, close } = await connectHttp();
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toContain("search_knowledge");
    expect(names).toContain("set_section_state");
    // 17 before set_relation_note (2026-11-09).
    // 18 before set_note_title (2026-11-13).
    // propose_change only in a filtering space (Schritt 11, 2026-11-20).
    expect(names).toHaveLength(19);
    await close();
  });

  it("actor boundary holds over HTTP: an agent cannot confirm", async () => {
    // Agent HTTP server
    await listen("agent");
    {
      const { client, close } = await connectHttp();
      // Confirming is `confirm_section` since taflux-okf/1 (was a
      // `trust: confirmed` patch); an agent is refused either way.
      const res = (await client.callTool({
        name: "confirm_section",
        arguments: { file: AUTH, section_id: "sec-b1e8d4" },
      })) as unknown as { isError?: boolean };
      expect(res.isError).toBe(true);
      await close();
    }
  });
});

describe("/health — liveness for a container runtime", () => {
  beforeEach(async () => {
    bundle = await makeBundle();
    await bundle.write("schema/repo.md", REPO_MD);
    await bundle.write("schema/repo.md", REPO_MD);
    await listen("agent");
  });
  afterEach(async () => {
    await new Promise<void>((r) => httpServer.close(() => r()));
    await bundle.cleanup();
  });

  it("answers without a session", async () => {
    // A container runtime probes before any client has connected. A health
    // check that needed an MCP session would report a healthy server as dead
    // for its whole start-up window.
    const res = await fetch(baseUrl.replace("/mcp", "/health"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });

  it("reports nothing about the deployment", async () => {
    // The endpoint is unauthenticated by nature, so everything it says is
    // readable by anyone who can reach the port. A probe that answered
    // "cloud, read-only, 1420 sections" would hand out an inventory for free.
    const body = await (await fetch(baseUrl.replace("/mcp", "/health"))).text();
    for (const leak of [
      "cloud",
      "local",
      "secret",
      "read-write",
      "read-only",
      "agent",
      "human",
      bundle.root,
    ]) {
      expect(body).not.toContain(leak);
    }
    // One key, one value. Anything added here needs the argument above made
    // again for it.
    expect(Object.keys(JSON.parse(body) as object)).toEqual(["status"]);
  });
});
