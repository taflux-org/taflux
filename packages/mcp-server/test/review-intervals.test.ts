import { describe, it, expect, beforeEach, afterEach, inject } from "vitest";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { resetRuntime, type Person } from "@taflux/knowledge-store";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { buildServer } from "../src/server.js";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";
import { KGI_ALL } from "./helpers.js";

/**
 * The review interval of a type, changed by an admin (ADR 0081), on the
 * demo «Ingenieurbüro» (guideline 6M, policy 12M): a dry run says how many sections
 * become overdue at once and writes nothing; the change is one commit to
 * schema/vocabulary.md, in the stored form.
 */

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "taflux-intervals-"));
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

type Result = { isError?: boolean; structuredContent?: Record<string, unknown> };

async function call(who: Person, args: Record<string, unknown>): Promise<Result> {
  const server = buildServer({
    bundleRoot: root,
    author: { name: "t", email: "t@t" },
    actor: "human",
    currentPerson: () => who,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(st), c.connect(ct)]);
  try {
    return (await c.callTool({ name: "set_review_intervals", arguments: args })) as Result;
  } finally {
    await c.close();
    await server.close();
  }
}

const vocabulary = () => readFile(join(root, "schema/vocabulary.md"), "utf8");
const guidelineBlock = async () => {
  const text = await vocabulary();
  const at = text.indexOf("- type: guideline");
  return text.slice(at, text.indexOf("- type:", at + 1));
};
const reason = (r: Result) =>
  (r.structuredContent?.["error"] as { reason?: string } | undefined)?.reason;

describe("set_review_intervals", () => {
  it("a dry run counts what becomes overdue and writes nothing", async () => {
    const before = await vocabulary();
    // The demo confirmed in March 2026: with 6M a guideline is overdue
    // already, with 12M a policy or principle is not yet. 1D for every
    // type makes those overdue at once.
    const r = await call(KGI_ALL, {
      changes: ["policy", "guideline", "principle", "concept"].map((type) => ({
        type,
        interval: "1D",
      })),
      dry_run: true,
    });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(r.structuredContent?.["commit"]).toBeNull();
    expect(r.structuredContent?.["overdue_now"]).toBeGreaterThan(0);
    // A longer interval makes nothing overdue that was not.
    const longer = await call(KGI_ALL, {
      changes: [{ type: "guideline", interval: "100Y" }],
      dry_run: true,
    });
    expect(longer.structuredContent?.["overdue_now"]).toBe(0);
    expect(await vocabulary()).toBe(before);
  });

  it("writes the stored form in one commit; empty removes it", async () => {
    const r = await call(KGI_ALL, { changes: [{ type: "guideline", interval: " 9m " }] });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(r.structuredContent?.["commit"]).toBeTruthy();
    expect(await guidelineBlock()).toContain("default_review_interval: 9M");

    const none = await call(KGI_ALL, { changes: [{ type: "guideline", interval: "" }] });
    expect(none.isError, JSON.stringify(none)).toBeFalsy();
    expect(await guidelineBlock()).not.toContain("default_review_interval");
  });

  it("refuses an unreadable interval, an unknown type, and anyone but an admin", async () => {
    expect(
      reason(await call(KGI_ALL, { changes: [{ type: "guideline", interval: "9 Monate" }] })),
    ).toBe("review_interval_invalid");
    expect(
      reason(await call(KGI_ALL, { changes: [{ type: "gibtsnicht", interval: "9M" }] })),
    ).toBe("term_unknown");
    const thomas: Person = {
      id: "thomas.wyss",
      name: KGI_PEOPLE["thomas.wyss"]!.name,
      groups: [...KGI_PEOPLE["thomas.wyss"]!.groups],
    };
    expect(
      reason(await call(thomas, { changes: [{ type: "guideline", interval: "9M" }] })),
    ).toBe("role_missing_admin");
  });
});
