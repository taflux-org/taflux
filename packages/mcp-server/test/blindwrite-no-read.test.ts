import { describe, it, expect, beforeEach, afterEach, inject } from "vitest";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { resetRuntime } from "@taflux/knowledge-store";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { buildServer } from "../src/server.js";

import { KGI_ALL } from "./helpers.js";
/**
 * A write-only endpoint reads nothing — not even through the hint that a
 * new section resembles an existing one (found 2026-11-18 while writing the
 * demo guides: a blind write answered «POSSIBLE DUPLICATE … (Qualitätsziele)»,
 * naming an existing section's id and title).
 *
 * The useful half: an ordinary writer still gets the hint for the same
 * text. The safe half: the blind writer gets nothing of it.
 */

/** Word for word the rule in brandschutz/fluchtwege.md (sec-99d274). */
const TEXT =
  "Fluchtwege sind höchstens 35 m lang (BS-1). In Tiefgaragen messen wir " +
  "ab dem entferntesten Parkfeld.";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "taflux-blind-"));
  await cp(inject("kgiTree"), root, { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["add", "-A"], { cwd: root });
  execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init"],
    { cwd: root },
  );
});
afterEach(async () => {
  resetRuntime();
  await rm(root, { recursive: true, force: true });
});

async function write(profile?: string): Promise<string> {
  // The demo tree has roles; since ADR 0051 they apply (a person in every group).
  const asker = KGI_ALL;
  const server = buildServer({
    ...(profile === "write-only" ? {} : { currentPerson: () => asker }),
    bundleRoot: root,
    author: { name: "t", email: "t@t" },
    actor: "agent",
    ...(profile
      ? { profile, clientId: "kundenportal", editorBaseUrl: "http://x" }
      : {}),
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(st), c.connect(ct)]);
  try {
    const r = (await c.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: profile ? "portal.md" : "brandschutz/kopie.md",
        title: "Länge der Fluchtwege",
        body: TEXT,
        type: "guideline",
        classification: "internal",
        ...(profile ? {} : { target_bundle: "brandschutz" }),
      },
    })) as { isError?: boolean; content?: { text?: string }[] };
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    return JSON.stringify(r);
  } finally {
    await c.close();
    await server.close();
  }
}

describe("a blind write learns nothing about the knowledge base", () => {
  it("an ordinary writer is told of the near duplicate; a blind writer is not", async () => {
    const ordinary = await write();
    expect(ordinary).toContain("POSSIBLE DUPLICATE");
    expect(ordinary).toContain("sec-99d274");

    const blind = await write("write-only");
    expect(blind).toContain("QUARANTINED");
    expect(blind).not.toContain("POSSIBLE DUPLICATE");
    expect(blind).not.toContain("sec-99d274");
    expect(blind).not.toContain("staleness_proposal");
  });
});

describe("a write-only endpoint over HTTP (2026-11-18)", () => {
  // Until then the client id was not passed on over HTTP: the endpoint
  // started, and every request failed («requires TAFLUX_CLIENT_ID»).
  it("refuses to start without a client id, and with one it takes a blind write", async () => {
    const { createHttpApp } = await import("../src/http.js");
    const base = {
      bundleRoot: root,
      author: { name: "t", email: "t@t" },
      actor: "agent" as const,
      profile: "write-only",
    };
    expect(() => createHttpApp(base)).toThrow(/TAFLUX_CLIENT_ID/);

    const app = createHttpApp({ ...base, clientId: "kundenportal" });
    const server = await new Promise<import("node:http").Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    try {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      const { StreamableHTTPClientTransport } =
        await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
      const c = new Client({ name: "portal", version: "0" });
      await c.connect(
        new StreamableHTTPClientTransport(
          new URL(`http://127.0.0.1:${port}/mcp`),
        ),
      );
      const r = (await c.callTool({
        name: "create_section",
        arguments: {
          note_title: "",
          file: "portal.md",
          title: "Hinweis",
          body: "Ein Hinweis aus dem Portal.",
          type: "guideline",
          classification: "internal",
        },
      })) as { isError?: boolean };
      await c.close();
      expect(r.isError, JSON.stringify(r)).toBeFalsy();
      expect(JSON.stringify(r)).toContain("QUARANTINED");
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
