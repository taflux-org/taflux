import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { buildServer } from "../src/server.js";
import { main as expireMain } from "../src/bin/expire-quarantine.js";
import { makeBundle, type Bundle, actorAsPerson } from "./helpers.js";
import { sectionOf } from "./helpers.js";
import { writeFile, rm } from "node:fs/promises";
import { join } from "node:path";

/**
 * E5-a §3.5 — the per-client quota and the expiry run.
 *
 * Quota: "may write" must not become "may flood the backlog". Past the limit
 * the next blind write is refused, and freeing/committing/discarding lowers the
 * count again.
 *
 * Expiry: a blind writer in a loop leaves no human at the editor, so old
 * quarantined text is deleted (git keeps it). Old goes, young stays, undated is
 * left untouched, and --older-than overrides the repo default.
 */

let bundle: Bundle;
beforeEach(async () => {
  bundle = await makeBundle();
});
afterEach(async () => {
  await bundle.cleanup();
});

async function writeEndpoint(): Promise<{
  client: Client;
  close: () => Promise<void>;
}> {
  const server = buildServer({
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor: "agent",
    profile: "write-only",
    clientId: "acme-blindwriter",
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "q35", version: "0.0.0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

async function humanEndpoint(): Promise<{
  client: Client;
  close: () => Promise<void>;
}> {
  const asker = await actorAsPerson(bundle.root, "human");
  const server = buildServer({
    currentPerson: () => asker,
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor: "human",
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "q35h", version: "0.0.0" });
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
  client: Client,
  n: number,
): Promise<{ file: string; section_id: string }> {
  const res = await client.callTool({
    name: "create_section",
    arguments: {
      note_title: "",
      file: `internal/guidelines/blind-${n}.md`,
      title: `Beobachtung ${n}`,
      body: `Blind geschrieben Nr. ${n}.`,
      type: "guideline",
      classification: "internal",
    },
  });
  const sc = (res as { structuredContent?: Record<string, unknown> })
    .structuredContent;
  if (!sc) throw new Error(`write ${n} failed: ${JSON.stringify(res)}`);
  return { file: sc["file"] as string, section_id: sc["section_id"] as string };
}

describe("per-client quarantine quota (§3.5)", () => {
  beforeEach(async () => {
    // A tiny limit so the test is fast and obvious.
    await bundle.write(
      "schema/repo.md",
      `---\ntype: schema\ncompany: Test AG\noperator: human:mmuster\nquarantine_quota_per_client: 2\n---\n\n## Repository\n`,
    );
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "repo with quota"]);
  });

  it("refuses the write that would exceed the limit, then allows it after an exit", async () => {
    const { client, close } = await writeEndpoint();
    let first: { file: string; section_id: string };
    try {
      first = await blindWrite(client, 1);
      await blindWrite(client, 2);
      // The third exceeds the limit of 2.
      const res = await client.callTool({
        name: "create_section",
        arguments: {
          note_title: "",
          file: "internal/guidelines/blind-3.md",
          title: "Beobachtung 3",
          body: "Blind geschrieben Nr. 3.",
          type: "guideline",
          classification: "internal",
        },
      });
      expect(res.isError).toBe(true);
      const text = ((res as { content?: { text?: string }[] }).content ?? [])
        .map((c) => c.text ?? "")
        .join(" ");
      expect(text).toMatch(/quota reached/i);
    } finally {
      await close();
    }

    // A human frees one — the count drops below the limit.
    const human = await humanEndpoint();
    try {
      await human.client.callTool({
        name: "free_section",
        arguments: { file: first.file, section_id: first.section_id },
      });
    } finally {
      await human.close();
    }

    // Now the client can write again.
    const { client: c2, close: close2 } = await writeEndpoint();
    try {
      const ok = await c2.callTool({
        name: "create_section",
        arguments: {
          note_title: "",
          file: "internal/guidelines/blind-3.md",
          title: "Beobachtung 3",
          body: "Blind geschrieben Nr. 3.",
          type: "guideline",
          classification: "internal",
        },
      });
      expect(ok.isError).toBeFalsy();
    } finally {
      await close2();
    }
  });
});

describe("the expiry run (§3.5)", () => {
  beforeEach(async () => {
    // The run commits, so it needs a git author in the environment.
    process.env["TAFLUX_GIT_AUTHOR_NAME"] = "Expiry Test";
    process.env["TAFLUX_GIT_AUTHOR_EMAIL"] = "expiry@taflux.test";
    await bundle.write(
      "schema/repo.md",
      `---\ntype: schema\ncompany: Test AG\noperator: human:mmuster\nquarantine_expiry_days: 14\n---\n\n## Repository\n`,
    );
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "repo with expiry"]);
  });

  /** Force a section's `quarantine.at` back by `days` by rewriting the header. */
  async function ageSection(file: string, sectionId: string, days: number) {
    const raw = await bundle.read(file);
    const old = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
      .toISOString()
      .replace(/\.\d{3}Z$/, "Z");
    // Only the instant inside `quarantine: { by: …, at: … }`, in the
    // canonical second-precise form, so the header stays canonical.
    await bundle.write(
      file,
      raw.replace(/(quarantine: \{ by: [^,]+, at: )[^,]+/g, `$1${old}`),
    );
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", `age ${sectionId}`]);
  }

  // Was "… leaves an undated one": every quarantine line carries `at` now (the
  // gate requires it), so there is no undated case to leave.
  it("deletes an old section, keeps a young one", async () => {
    const { client, close } = await writeEndpoint();
    let oldOne: { file: string; section_id: string };
    let youngOne: { file: string; section_id: string };
    try {
      oldOne = await blindWrite(client, 1);
      youngOne = await blindWrite(client, 2);
    } finally {
      await close();
    }
    // Age the first well past the 14-day window; leave the second fresh.
    await ageSection(oldOne.file, oldOne.section_id, 30);

    // A dry run writes nothing.
    const dry = await expireMain(["--root", bundle.root, "--dry-run"]);
    expect(dry).toBe(0);
    expect(await stateOf(oldOne.file, oldOne.section_id)).toBeDefined();

    // The real run deletes the old one only.
    const code = await expireMain(["--root", bundle.root, "--commit"]);
    expect(code).toBe(0);
    expect(await stateOf(oldOne.file, oldOne.section_id)).toBeUndefined();
    expect(await stateOf(youngOne.file, youngOne.section_id)).toBeDefined();
  });

  it("a failed commit puts the notes back: nothing deleted on disk, nothing committed", async () => {
    // Was: the run wrote the notes and then committed without a rollback,
    // so a failed commit left the deletion on disk, uncommitted, and the
    // servers delivered it as current while git held the old text.
    const { client, close } = await writeEndpoint();
    let s: { file: string; section_id: string };
    try {
      s = await blindWrite(client, 1);
    } finally {
      await close();
    }
    await ageSection(s.file, s.section_id, 30);
    const before = await bundle.read(s.file);
    const head = await bundle.git(["rev-parse", "HEAD"]);

    // A git lock that does not go away makes the commit fail (git-adapter
    // retries for about 1.5 s, then gives up).
    const gitLock = join(bundle.root, ".git", "index.lock");
    await writeFile(gitLock, "");
    try {
      await expect(
        expireMain(["--root", bundle.root, "--commit"]),
      ).rejects.toThrow(/index\.lock/);
    } finally {
      await rm(gitLock, { force: true });
    }

    expect(await bundle.read(s.file)).toBe(before);
    expect(await bundle.git(["rev-parse", "HEAD"])).toBe(head);
    expect(await stateOf(s.file, s.section_id)).toBeDefined();
    // And once git is free, the same run deletes it.
    expect(await expireMain(["--root", bundle.root, "--commit"])).toBe(0);
    expect(await stateOf(s.file, s.section_id)).toBeUndefined();
  });

  it("--older-than overrides the repo default", async () => {
    const { client, close } = await writeEndpoint();
    let s: { file: string; section_id: string };
    try {
      s = await blindWrite(client, 1);
    } finally {
      await close();
    }
    // Seven days old: inside the repo's 14-day window, outside a --older-than 3.
    await ageSection(s.file, s.section_id, 7);

    const notYet = await expireMain(["--root", bundle.root, "--commit"]);
    expect(notYet).toBe(0);
    expect(await stateOf(s.file, s.section_id)).toBeDefined();

    const now = await expireMain([
      "--root",
      bundle.root,
      "--older-than",
      "3",
      "--commit",
    ]);
    expect(now).toBe(0);
    expect(await stateOf(s.file, s.section_id)).toBeUndefined();
  });

  async function stateOf(file: string, sectionId: string) {
    try {
      return (await sectionOf(bundle, file, sectionId)).state;
    } catch {
      return undefined;
    }
  }
});
