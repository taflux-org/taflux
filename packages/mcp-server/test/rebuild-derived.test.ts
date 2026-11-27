import { describe, it, expect, afterEach } from "vitest";

import { makeBundle, connect, connectAs, type Bundle } from "./helpers.js";

/**
 * `rebuild_derived`: regenerates every bundle's committed index.md and referrer
 * register from the tree, committing only what differs. Needed after a manual
 * `git mv`; the tests check the repair is observable and idempotent.
 */

let bundle: Bundle;
afterEach(async () => {
  await bundle?.cleanup();
});

describe("rebuild_derived regenerates committed derived files", () => {
  it("is refused for an agent: it writes every bundle's public surface", async () => {
    bundle = await makeBundle();
    const { client, close } = await connect(bundle.root); // agent
    // Human-only tools are filtered from the agent's advertised list.
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).not.toContain("rebuild_derived");
    await close();
  });

  it("rewrites a stale index.md after a hand move and commits once", async () => {
    bundle = await makeBundle();

    // A real bundle to own a derived index.md. (The seed tree has no manifest,
    // so without this there is no bundle whose index rebuild_derived would fix.)
    const human = await connectAs(bundle.root, "human");
    const made = await human.client.callTool({
      name: "create_bundle",
      arguments: {
        path: "bundles/team",
        readers: ["everyone"],
        maintainers: ["everyone"],
      },
    });
    const idxPath = (made as { structuredContent?: Record<string, unknown> })
      .structuredContent!["index_file"] as string;

    // Corrupt that committed index.md by hand, as a botched manual edit would,
    // then commit so the tree is 'clean' to git.
    await bundle.write(idxPath, "# Stale\n\nThis is wrong.\n");
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "hand edit"]);

    const res = await human.client.callTool({
      name: "rebuild_derived",
      arguments: {},
    });
    await human.close();

    expect(res.isError).toBeFalsy();
    const sc = (res as { structuredContent?: Record<string, unknown> })
      .structuredContent!;
    expect((sc["rewritten"] as string[]).length).toBeGreaterThan(0);
    expect(sc["commit"]).toBeTruthy();

    // The index.md now reflects the tree again: it carries okf_version, not the
    // stale body.
    const rebuilt = await bundle.read(idxPath);
    expect(rebuilt).not.toContain("This is wrong");
    expect(rebuilt).toMatch(/okf_version/);
  });

  it("a clean tree is a no-op: no second commit", async () => {
    bundle = await makeBundle();
    const { client, close } = await connectAs(bundle.root, "human");

    // A real bundle so the derived files actually exist to be compared.
    await client.callTool({
      name: "create_bundle",
      arguments: {
        path: "bundles/team",
        readers: ["everyone"],
        maintainers: ["everyone"],
      },
    });

    // First run settles any derived drift and may commit.
    await client.callTool({ name: "rebuild_derived", arguments: {} });
    const headAfterFirst = (await bundle.git(["rev-parse", "HEAD"])).trim();

    // Second run finds everything already correct: no write, no commit.
    const res = await client.callTool({
      name: "rebuild_derived",
      arguments: {},
    });
    await close();

    const sc = (res as { structuredContent?: Record<string, unknown> })
      .structuredContent!;
    expect(sc["commit"]).toBeNull();
    expect((sc["rewritten"] as string[]).length).toBe(0);
    const headAfterSecond = (await bundle.git(["rev-parse", "HEAD"])).trim();
    expect(headAfterSecond).toBe(headAfterFirst);
  });
});
