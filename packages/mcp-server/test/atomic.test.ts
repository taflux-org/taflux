import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { writeSection } from "../src/operations.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { SystemGit } from "../src/git-adapter.js";
import { makeBundle, type Bundle } from "./helpers.js";
import type { GitPort, GitAuthor } from "@taflux/knowledge-store";

const FILE = "internal/guidelines/auth-service.md";
const AUTHOR: GitAuthor = { name: "taflux-agent", email: "agent@taflux.test" };

let bundle: Bundle;
beforeEach(async () => {
  bundle = await makeBundle();
});
afterEach(async () => {
  await bundle.cleanup();
});

describe("§9.2 S-atomic (write atomicity)", () => {
  it("a git commit failure leaves the git tree with no new commit", async () => {
    const fs = new BundleFileSystem(bundle.root);
    // A GitPort that always fails, simulating a failure at the commit boundary.
    const brokenGit: GitPort = {
      commit: async () => {
        throw new Error("simulated git failure");
      },
    };

    const headBefore = (await bundle.git(["rev-parse", "HEAD"])).trim();

    await expect(
      writeSection(
        fs,
        brokenGit,
        AUTHOR,
        FILE,
        "sec-b1e8d4",
        "The client timeout is 99 seconds.",
      ),
    ).rejects.toThrow(/simulated git failure/);

    // No new commit was created — HEAD is unchanged.
    const headAfter = (await bundle.git(["rev-parse", "HEAD"])).trim();
    expect(headAfter).toBe(headBefore);

    // The working-tree edit is uncommitted; git status shows it as modified but
    // it is not part of any commit, so a hard reset restores the committed state
    // exactly (proving nothing was half-committed).
    await bundle.git(["checkout", "--", FILE]);
    const restored = await bundle.read(FILE);
    expect(restored).toContain("30 seconds");
  });

  // Was: "one successful write commits .md and creates sidecar together when
  // absent". There is one file now (ADR 0068, point 1): text and header land in one commit,
  // and nothing else does.
  it("real git: one successful write commits text and header in one file, one commit", async () => {
    const fs = new BundleFileSystem(bundle.root);
    const git = new SystemGit(bundle.root);
    const before = Number(
      (await bundle.git(["rev-list", "--count", "HEAD"])).trim(),
    );
    const headerBefore = (await bundle.read(FILE)).split("---")[1]!;

    const result = await writeSection(
      fs,
      git,
      AUTHOR,
      FILE,
      "sec-b1e8d4",
      "The client timeout is 15 seconds.",
      "human",
    );
    expect(result.commit).toMatch(/^[0-9a-f]{40}$/);

    const after = Number(
      (await bundle.git(["rev-list", "--count", "HEAD"])).trim(),
    );
    expect(after - before).toBe(1);

    const files = (
      await bundle.git(["show", "--name-only", "--format=", "HEAD"])
    )
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    expect(files).toEqual([FILE]);
    // The header changed in the same commit as the text (`generated`).
    const text = await bundle.read(FILE);
    expect(text).toContain("15 seconds");
    expect(text.split("---")[1]).not.toBe(headerBefore);
  });
});
