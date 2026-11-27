import { describe, it, expect, beforeEach, inject } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";

import { buildServer } from "../src/server.js";
import { rebuildDerivedOp } from "../src/operations.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { SystemGit } from "../src/git-adapter.js";

import { actorAsPerson } from "./helpers.js";
/**
 * `rebuild_derived` writes `index.md` and the referrer register of every
 * bundle, the surface each bundle shows to whoever reads it. That is a
 * governance action and belongs to a person; an agent may propose it.
 *
 * Two guards hold the rule: the tool registry does not offer the tool to an
 * agent (`human_only`), and the operation refuses an agent itself
 * (`rebuild_derived_human_only`). The second is unreachable through the
 * server today (a dead guard): it stands for the day another caller reaches
 * the operation, and is tested here directly so it is not tidied away.
 *
 * Until 2026-11-27 the reason was called `rebuild_views_human_only`, from
 * the time the generated `_views/` were planned; the tool never wrote them.
 */

const EXAMPLE = inject("kgiTree");
const AUTHOR = { name: "t", email: "t@t" };

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "taflux-rebuild-derived-"));
  cpSync(EXAMPLE, root, { recursive: true });
  execSync(
    "git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init",
    { cwd: root },
  );
});

async function toolsFor(actor: "agent" | "human"): Promise<string[]> {
  const asker = await actorAsPerson(root, actor);
  const server = buildServer({ currentPerson: () => asker, bundleRoot: root, author: AUTHOR, actor });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(st), c.connect(ct)]);
  const { tools } = await c.listTools();
  await c.close();
  return tools.map((t) => t.name);
}

describe("rebuild_derived is a person's action", () => {
  it("the server offers it to a person, not to an agent", async () => {
    expect(await toolsFor("human")).toContain("rebuild_derived");
    expect(await toolsFor("agent")).not.toContain("rebuild_derived");
  });

  it("the operation refuses an agent with its own reason, and runs for a person", async () => {
    const fs = new BundleFileSystem(root);
    const git = new SystemGit(root);
    await expect(rebuildDerivedOp(fs, git, AUTHOR, "agent")).rejects.toMatchObject({
      detail: { reason: "rebuild_derived_human_only" },
    });
    await expect(rebuildDerivedOp(fs, git, AUTHOR, "human")).resolves.toMatchObject({
      rewritten: expect.any(Array),
    });
  });
});
