import { describe, it, expect, afterAll } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";

import {
  freshTestDatabase,
  type TestDatabase,
} from "@taflux/retrieval/testing";

/**
 * Regression guard: if the bundler moves the code of server.ts into a shared
 * chunk, dist/server.js becomes a re-export barrel, the main guard never
 * matches and the process silently exits 0. tsdown always splits shared code
 * into chunks (ADR 0090), so only this test notices. Unit tests import from source and miss this, so this test runs the built
 * artifact.
 *
 * Skipped when dist/ has not been built; CI builds first.
 */

const DIST = resolve(__dirname, "..", "dist", "server.js");
const children: ChildProcess[] = [];
let bundle = "";
let db: TestDatabase | undefined;

afterAll(async () => {
  for (const c of children) c.kill("SIGKILL");
  if (bundle) await rm(bundle, { recursive: true, force: true });
  await db?.drop();
});

async function waitForPort(
  url: string,
  body: string,
  timeoutMs = 8000,
): Promise<number> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body,
      });
      return res.status;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw new Error("server did not come up in time");
}

describe("built dist/server.js boots as a program (main-guard regression)", () => {
  it.skipIf(!existsSync(DIST))(
    "starts an HTTP MCP server and answers the initialize handshake",
    async () => {
      bundle = await mkdtemp(join(tmpdir(), "taflux-smoke-"));
      execFileSync("git", ["init", "-q"], { cwd: bundle });
      execFileSync("git", ["config", "user.email", "a@b.c"], { cwd: bundle });
      execFileSync("git", ["config", "user.name", "a"], { cwd: bundle });
      // A server starts only with an index service; here
      // the one in its own process, on a fresh database.
      db = await freshTestDatabase("smoke");

      const port = 8900 + Math.floor(Math.random() * 200);
      const child = spawn(process.execPath, [DIST], {
        env: {
          ...process.env,
          TAFLUX_TRANSPORT: "http",
          TAFLUX_ACTOR: "agent",
          // Since ADR 0051 no endpoint starts without a known person.
          TAFLUX_SINGLE_PERSON_ID: "tester",
          TAFLUX_SINGLE_PERSON_NAME: "Tester",
          TAFLUX_SINGLE_PERSON_GROUPS: "everyone",
          TAFLUX_HTTP_PORT: String(port),
          TAFLUX_BUNDLE_ROOT: bundle,
          TAFLUX_GIT_AUTHOR_NAME: "taflux-agent",
          TAFLUX_GIT_AUTHOR_EMAIL: "agent@taflux.ch",
          TAFLUX_EMBEDDER: "hashing",
          TAFLUX_PG_URL: db.url,
          TAFLUX_INDEXER: "inprocess",
        },
        stdio: "pipe",
      });
      children.push(child);

      let banner = "";
      child.stderr?.on("data", (d) => (banner += String(d)));
      child.stdout?.on("data", (d) => (banner += String(d)));

      const status = await waitForPort(
        `http://127.0.0.1:${port}/mcp`,
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-06-18",
            capabilities: {},
            clientInfo: { name: "smoke", version: "0" },
          },
        }),
      );

      expect(status).toBe(200);
      expect(banner).toContain("listening");
    },
    15000,
  );
});
