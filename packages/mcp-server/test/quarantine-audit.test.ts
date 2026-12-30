import { readFile } from "node:fs/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { auditPathFor } from "../src/audit.js";
import { main as expireMain } from "../src/bin/expire-quarantine.js";
import { buildServer } from "../src/server.js";
import { type Bundle, CONFIRMER, makeBundle, REPO_MD, seenNow } from "./helpers.js";

/**
 * Every way into and out of quarantine is a commit. Git is the only record of
 * it: the audit log does not repeat what Git holds (ADR 0112).
 */

let bundle: Bundle;
beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/repo.md", REPO_MD);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "operator"]);
});
afterEach(async () => {
  await bundle.cleanup();
});

/** The newest commit that touched `file`: subject, trailers and diff. */
async function lastCommit(file: string): Promise<string> {
  return bundle.git(["log", "-1", "-p", "--format=%H%n%an%n%B", "--", file]);
}

/** The log of today, or "" when none was written. */
async function log(): Promise<string> {
  return readFile(auditPathFor(bundle.root, new Date().toISOString()), "utf8").catch(() => "");
}

async function writeEndpoint() {
  const server = buildServer({
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor: "agent",
    profile: "write-only",
    clientId: "acme-blindwriter",
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "q36", version: "0.0.0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

async function humanEndpoint() {
  const server = buildServer({
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor: "human",
    currentPerson: () => CONFIRMER,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "q36h", version: "0.0.0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

async function blindWrite(n = 1): Promise<{ file: string; section_id: string }> {
  const { client, close } = await writeEndpoint();
  try {
    const res = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: `internal/guidelines/b${n}.md`,
        title: `B${n}`,
        body: `Blind ${n}.`,
        type: "guideline",
        classification: "internal",
      },
    });
    const sc = (res as { structuredContent?: Record<string, unknown> }).structuredContent!;
    return {
      file: sc.file as string,
      section_id: sc.section_id as string,
    };
  } finally {
    await close();
  }
}

describe("quarantine in the history", () => {
  it("a blind write is a commit that names the client", async () => {
    const w = await blindWrite();
    const c = await lastCommit(w.file);
    expect(c).toMatch(/^\+.*quarantine: .*acme-blindwriter/m);
    expect(await log()).toBe("");
  });

  it.each(["free_section", "confirm_section"])("%s is a commit that takes the mark away", async (tool) => {
    const w = await blindWrite();
    const before = await lastCommit(w.file);
    const human = await humanEndpoint();
    try {
      const seen = tool === "confirm_section" ? { seen_hash: await seenNow(bundle.root, w.file, w.section_id) } : {};
      await human.client.callTool({ name: tool, arguments: { file: w.file, section_id: w.section_id, ...seen } });
    } finally {
      await human.close();
    }
    const c = await lastCommit(w.file);
    expect(c.split("\n")[0]).not.toBe(before.split("\n")[0]);
    expect(c).toMatch(/^-.*quarantine: /m);
    expect(c).not.toMatch(/^\+.*quarantine: /m);
    expect(await log()).toBe("");
  });

  it("the expiry run is a commit that names itself and deletes the section", async () => {
    process.env.TAFLUX_GIT_AUTHOR_NAME = "Expiry";
    process.env.TAFLUX_GIT_AUTHOR_EMAIL = "expiry@taflux.test";
    const w = await blindWrite();
    // Age it past the default window by rewriting the timestamp.
    const raw = await bundle.read(w.file);
    const old = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
    await bundle.write(w.file, raw.replace(/(quarantine: \{ by: [^,]+, at: )[^,]+/g, `$1${old}`));
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "age"]);

    expect(await expireMain(["--root", bundle.root, "--commit"])).toBe(0);

    const c = await lastCommit(w.file);
    expect(c).toMatch(/process:quarantine-expiry-/);
    expect(c).toMatch(new RegExp(`^-.*${w.section_id}`, "m"));
    expect(await log()).toBe("");
  });
});
