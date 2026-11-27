import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFile } from "node:fs/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { buildServer } from "../src/server.js";
import { auditPathFor } from "../src/audit.js";
import { main as expireMain } from "../src/bin/expire-quarantine.js";
import { makeBundle, REPO_MD, type Bundle, CONFIRMER } from "./helpers.js";

/**
 * E5-a §3.6 — every quarantine transition leaves an audit line.
 *
 * A quarantined section's whole life is four moments: it enters on the
 * write-only endpoint, and leaves by free, commit, or expire. The log must
 * account for each, at L3, with a role-level client id and an actor — never a
 * person. These tests read the raw JSONL and assert the lines appear.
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

async function readTodayLog(): Promise<Record<string, unknown>[]> {
  const path = auditPathFor(bundle.root, new Date().toISOString());
  try {
    const text = await readFile(path, "utf8");
    return text
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Record<string, unknown>);
  } catch {
    return [];
  }
}

function quarantineLines(log: Record<string, unknown>[]) {
  return log.filter((l) => l["kind"] === "quarantine");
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

async function blindWrite(
  n = 1,
): Promise<{ file: string; section_id: string }> {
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
    const sc = (res as { structuredContent?: Record<string, unknown> })
      .structuredContent!;
    return {
      file: sc["file"] as string,
      section_id: sc["section_id"] as string,
    };
  } finally {
    await close();
  }
}

describe("§3.6 quarantine audit", () => {
  it("a blind write logs an enter line naming the client", async () => {
    const w = await blindWrite();
    const lines = quarantineLines(await readTodayLog());
    const enter = lines.find(
      (l) => l["transition"] === "enter" && l["section_id"] === w.section_id,
    );
    expect(enter).toBeDefined();
    expect(enter!["client"]).toBe("acme-blindwriter");
    expect(enter!["file"]).toBe(w.file);
  });

  it("freeing logs a free line with a human actor", async () => {
    const w = await blindWrite();
    const human = await humanEndpoint();
    try {
      await human.client.callTool({
        name: "free_section",
        arguments: { file: w.file, section_id: w.section_id },
      });
    } finally {
      await human.close();
    }
    const free = quarantineLines(await readTodayLog()).find(
      (l) => l["transition"] === "free" && l["section_id"] === w.section_id,
    );
    expect(free).toBeDefined();
    expect(free!["by"]).toBe("human");
  });

  it("confirming out of quarantine logs a commit line", async () => {
    const w = await blindWrite();
    const human = await humanEndpoint();
    try {
      await human.client.callTool({
        name: "confirm_section",
        arguments: { file: w.file, section_id: w.section_id },
      });
    } finally {
      await human.close();
    }
    const commit = quarantineLines(await readTodayLog()).find(
      (l) => l["transition"] === "commit" && l["section_id"] === w.section_id,
    );
    expect(commit).toBeDefined();
    expect(commit!["by"]).toBe("human");
  });

  it("confirming a non-quarantined section logs no commit line", async () => {
    // A read-write human creates and confirms an ordinary section: confirm is
    // then the plain level-confirmer, not a quarantine exit, so no line.
    const human = await humanEndpoint();
    let file: string;
    let section: string;
    try {
      const res = await human.client.callTool({
        name: "create_section",
        arguments: {
          note_title: "",
          file: "internal/guidelines/plain.md",
          title: "Plain",
          body: "Ordinary.",
          type: "guideline",
          classification: "internal",
        },
      });
      const sc = (res as { structuredContent?: Record<string, unknown> })
        .structuredContent!;
      file = sc["file"] as string;
      section = sc["section_id"] as string;
      await human.client.callTool({
        name: "confirm_section",
        arguments: { file, section_id: section },
      });
    } finally {
      await human.close();
    }
    const commit = quarantineLines(await readTodayLog()).find(
      (l) => l["transition"] === "commit" && l["section_id"] === section,
    );
    expect(commit).toBeUndefined();
  });

  it("the expiry run logs an expire line per deleted section", async () => {
    process.env["TAFLUX_GIT_AUTHOR_NAME"] = "Expiry";
    process.env["TAFLUX_GIT_AUTHOR_EMAIL"] = "expiry@taflux.test";
    const w = await blindWrite();
    // Age it past the default window by rewriting the timestamp.
    const raw = await bundle.read(w.file);
    const old = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000)
      .toISOString()
      .replace(/\.\d{3}Z$/, "Z");
    await bundle.write(
      w.file,
      raw.replace(/(quarantine: \{ by: [^,]+, at: )[^,]+/g, `$1${old}`),
    );
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "age"]);

    const code = await expireMain(["--root", bundle.root, "--commit"]);
    expect(code).toBe(0);

    const expire = quarantineLines(await readTodayLog()).find(
      (l) => l["transition"] === "expire" && l["section_id"] === w.section_id,
    );
    expect(expire).toBeDefined();
    expect(expire!["client"]).toBe("acme-blindwriter");
    expect(String(expire!["by"])).toMatch(/^process:quarantine-expiry-/);
  });
});
