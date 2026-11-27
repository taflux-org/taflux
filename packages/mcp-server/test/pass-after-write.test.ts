import { describe, it, expect, afterEach, inject } from "vitest";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { resetRuntime } from "@taflux/knowledge-store";

import { PassQueue } from "../src/indexer/pass-queue.js";
import { InProcessIndexService } from "../src/indexer/in-process.js";
import type { Indexer } from "../src/indexer/indexer.js";
import { Indexer as IndexerClass } from "../src/indexer/indexer.js";
import { SystemGit } from "../src/git-adapter.js";
import { testIndexHarness } from "../src/indexer/test-harness.js";
import { afterPasses } from "../src/tools/context.js";
import { KGI_ALL, connectAs, makeBundle, type Bundle } from "./helpers.js";

/**
 * The write does not wait for the index service's pass; the next read does
 * (ADR 0039, 2026-11-23). And a pass asks git less (same day).
 *
 * Tripwires: they fail when a write waits for its pass again, when a read
 * no longer waits for it, or when a small pass reads the bundle manifests
 * one git process each again.
 */

/** A promise and the function that resolves it. */
function gate(): { open: () => void; wait: Promise<void> } {
  let open!: () => void;
  const wait = new Promise<void>((r) => (open = r));
  return { open, wait };
}

const tick = () => new Promise((r) => setTimeout(r, 20));

describe("PassQueue", () => {
  it("returns at once; commits during a pass are taken by one more pass", async () => {
    const g = gate();
    let passes = 0;
    const q = new PassQueue(async () => {
      passes += 1;
      if (passes === 1) await g.wait;
    });
    q.kick();
    q.kick();
    q.kick();
    await tick();
    // The first pass is waiting at the gate; the two kicks during it are
    // one further pass, not two.
    expect(passes).toBe(1);
    let settled = false;
    const s = q.settled().then(() => (settled = true));
    await tick();
    expect(settled).toBe(false);
    g.open();
    await s;
    expect(passes).toBe(2);
  });

  it("settles also when a pass fails", async () => {
    const q = new PassQueue(() => Promise.reject(new Error("db down")));
    q.kick();
    await expect(q.settled()).resolves.toBeUndefined();
  });
});

describe("InProcessIndexService", () => {
  it("changed() does not wait for the pass; the counts and classify do", async () => {
    const g = gate();
    const calls: string[] = [];
    const fake = {
      sync: async () => {
        calls.push("sync start");
        await g.wait;
        calls.push("sync end");
      },
      withheld: async () => {
        calls.push("withheld");
        return { withheld: 0, checked: true };
      },
      classify: async () => {
        calls.push("classify");
        return undefined;
      },
      close: async () => undefined,
    } as unknown as Indexer;
    const service = new InProcessIndexService(fake);
    expect(service.changed("abc")).toBeUndefined();
    const counted = service.withheld("cloud", "q", undefined, "d1");
    const classified = service.classify({ text: "q" });
    await tick();
    expect(calls).toEqual(["sync start"]);
    g.open();
    await Promise.all([counted, classified]);
    expect(calls.slice(0, 2)).toEqual(["sync start", "sync end"]);
    expect(calls).toContain("withheld");
    expect(calls).toContain("classify");
  });
});

describe("afterPasses (the index the tools read)", () => {
  it("every call waits for the passes; close does not", async () => {
    const g = gate();
    const seen: string[] = [];
    const index = afterPasses(
      {
        query: async () => {
          seen.push("query");
          return [];
        },
        close: async () => {
          seen.push("close");
        },
      },
      () => g.wait,
    );
    const q = index.query();
    await index.close();
    await tick();
    expect(seen).toEqual(["close"]);
    g.open();
    await q;
    expect(seen).toEqual(["close", "query"]);
  });
});

describe("through a server, with the test harness", () => {
  let bundle: Bundle;
  const original = IndexerClass.prototype.sync;
  afterEach(async () => {
    IndexerClass.prototype.sync = original;
    await bundle?.cleanup();
  });

  it("a write answers while its pass is held back; the search after it waits and finds the change", async () => {
    bundle = await makeBundle();
    const { client, close } = await connectAs(bundle.root, "human");
    try {
      // The first pass, before holding anything back.
      await client.callTool({ name: "search_knowledge", arguments: { query: "auth" } });

      const g = gate();
      let held = 0;
      IndexerClass.prototype.sync = async function (this: Indexer, ...a: Parameters<Indexer["sync"]>) {
        held += 1;
        await g.wait;
        return original.apply(this, a);
      };
      const w = (await client.callTool({
        name: "write_section",
        arguments: {
          file: "internal/guidelines/auth-service.md",
          section_id: "sec-b1e8d4",
          body: "The client timeout is 30 seconds. Zahnpastatube.",
        },
      })) as { isError?: boolean };
      // Had the write waited for its pass, it would never have answered.
      expect(w.isError).toBeFalsy();
      expect(held).toBe(1);

      let answered = false;
      const search = client
        .callTool({ name: "search_knowledge", arguments: { query: "Zahnpastatube" } })
        .then((r) => {
          answered = true;
          return r as { structuredContent?: { hits?: { file: string }[] } };
        });
      await tick();
      expect(answered).toBe(false);
      g.open();
      const hits = (await search).structuredContent?.hits ?? [];
      expect(hits.map((h) => h.file)).toContain("internal/guidelines/auth-service.md");
    } finally {
      await close();
    }
  });
});

describe("git processes of a small pass (the demo)", () => {
  let root = "";
  afterEach(async () => {
    resetRuntime();
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("reads the manifests and roles with one process, and asks for the changes once", async () => {
    root = await mkdtemp(join(tmpdir(), "taflux-pass-git-"));
    await cp(inject("kgiTree"), root, { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: root });
    execFileSync("git", ["add", "-A"], { cwd: root });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init"], { cwd: root });
    const { client, close } = await connectAs(root, "human", { person: KGI_ALL });
    const proto = SystemGit.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    const orig = { show: proto.show!, diffNameStatus: proto.diffNameStatus!, hasCommit: proto.hasCommit! };
    const count = { manifests: 0, diff: 0, hasCommit: 0 };
    try {
      // The first pass (everything), then counting from here.
      await client.callTool({ name: "search_knowledge", arguments: { query: "Fluchtweg" } });
      proto.show = function (this: unknown, ...a: unknown[]) {
        if (/(^|\/)\.taflux\.yaml$|^schema\/roles\.md$/.test(String(a[1]))) count.manifests += 1;
        return orig.show.apply(this, a);
      };
      proto.diffNameStatus = function (this: unknown, ...a: unknown[]) {
        count.diff += 1;
        return orig.diffNameStatus.apply(this, a);
      };
      proto.hasCommit = function (this: unknown, ...a: unknown[]) {
        count.hasCommit += 1;
        return orig.hasCommit.apply(this, a);
      };
      const r = (await client.callTool({
        name: "set_section_state",
        arguments: { file: "brandschutz/fluchtwege.md", section_id: "sec-99d274", patch: { tier: "recommended" } },
      })) as { isError?: boolean };
      expect(r.isError, JSON.stringify(r)).toBeFalsy();
      await testIndexHarness()!.settled(root);
      // Until 2026-11-23: 18 (16 manifests and the roles, one process
      // each), 4 and 4 (two spaces, the section locator, the directory).
      expect(count.manifests).toBe(0);
      expect(count.diff).toBe(1);
      expect(count.hasCommit).toBeLessThanOrEqual(1);
    } finally {
      Object.assign(proto, orig);
      await close();
    }
  });
});
