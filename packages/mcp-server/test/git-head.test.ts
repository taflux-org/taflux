import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { headFromDotGit, SystemGit } from "../src/git-adapter.js";

/**
 * `SystemGit.head` reads the newest commit from `.git` without a git
 * process, and must say what `git rev-parse HEAD` says in every layout.
 * Where the plain reading does not apply, git answers.
 */
let root: string;
const git = (...args: string[]): string => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
const commit = (text: string): string => {
  git("-c", "user.name=T", "-c", "user.email=t@example.test", "commit", "-q", "--allow-empty", "-m", text);
  return git("rev-parse", "HEAD");
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "taflux-head-"));
  git("init", "-q", "-b", "main");
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("the newest commit, read from .git", () => {
  it("needs no git process for a branch, and sees the next commit at once", async () => {
    const adapter = new SystemGit(root);
    const first = commit("one");
    const path = process.env.PATH;
    process.env.PATH = "/nonexistent";
    try {
      expect(await adapter.head()).toBe(first);
    } finally {
      process.env.PATH = path;
    }
    const second = commit("two");
    expect(second).not.toBe(first);
    expect(await adapter.head()).toBe(second);
  });

  it("reads packed refs, and the loose one once there is a newer commit", async () => {
    const adapter = new SystemGit(root);
    const first = commit("one");
    git("pack-refs", "--all");
    expect(await headFromDotGit(root)).toBe(first);
    const second = commit("two");
    expect(await adapter.head()).toBe(second);
  });

  it("reads a detached HEAD and a branch with a slash", async () => {
    const adapter = new SystemGit(root);
    const first = commit("one");
    git("checkout", "-q", "-b", "docs/one");
    const second = commit("two");
    expect(await headFromDotGit(root)).toBe(second);
    git("checkout", "-q", "--detach", first);
    expect(await adapter.head()).toBe(first);
  });

  it("is null without a commit and outside a repository", async () => {
    expect(await new SystemGit(root).head()).toBeNull();
    const plain = await mkdtemp(join(tmpdir(), "taflux-no-repo-"));
    try {
      expect(await new SystemGit(plain).head()).toBeNull();
    } finally {
      await rm(plain, { recursive: true, force: true });
    }
  });

  it("asks git in a linked worktree and in a folder of the repository", async () => {
    const first = commit("one");
    const tree = join(root, "linked");
    git("worktree", "add", "-q", "-b", "other", tree);
    expect(await headFromDotGit(tree)).toBeUndefined();
    expect(await new SystemGit(tree).head()).toBe(first);
    await mkdir(join(root, "folder"));
    expect(await new SystemGit(join(root, "folder")).head()).toBe(first);
  });

  it("never takes the older commit in packed-refs for a branch file it cannot read", async () => {
    commit("one");
    git("pack-refs", "--all");
    const second = commit("two");
    git("branch", "real", second);
    // main now names another branch; packed-refs still holds its old commit.
    await writeFile(join(root, ".git", "refs", "heads", "main"), "ref: refs/heads/real\n");
    expect(await headFromDotGit(root)).toBeUndefined();
    expect(await new SystemGit(root).head()).toBe(second);
  });
});
