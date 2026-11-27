import { describe, it, expect, afterEach } from "vitest";
import { symlink, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { makeBundle, type Bundle } from "./helpers.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { SystemGit } from "../src/git-adapter.js";
import { withBundleMapOnce } from "../src/bundle-registry.js";
import { committedPerDirectory } from "../src/operations/note-context.js";

/**
 * Three shortcuts on the read path (2026-11-22, measured at 20 000 notes:
 * opening one note took 112–198 ms, 19–21 ms of it in the database).
 * Each test asserts that the shortcut answers as the long way did.
 */
let bundle: Bundle | undefined;
afterEach(async () => {
  await bundle?.cleanup();
  bundle = undefined;
});

describe("the manifests, found through `find`", () => {
  /**
   * Both halves: `find` (fast) and the walk in JavaScript (when `find` is
   * missing) give the same list, at any depth. A depth limit was
   * considered and not taken: a bundle five folders down would be unseen
   * and its files counted to the bundle above (another reader circle).
   */
  it("lists the same files as the walk, at any depth, without .git, node_modules or links", async () => {
    bundle = await makeBundle();
    await bundle.write(".taflux.yaml", "x");
    await bundle.write("a/b/c/d/e/.taflux.yaml", "x");
    await bundle.write("a/x.taflux.yaml", "x");
    await bundle.write("node_modules/p/.taflux.yaml", "x");
    await bundle.write(".git/hidden/.taflux.yaml", "x");
    await bundle.write("outside/.taflux.yaml", "x");
    await symlink(join(bundle.root, "outside"), join(bundle.root, "linked-dir"));
    await mkdir(join(bundle.root, "f"), { recursive: true });
    await symlink(join(bundle.root, ".taflux.yaml"), join(bundle.root, "f", ".taflux.yaml"));
    const fs = new BundleFileSystem(bundle.root);
    const expected = [".taflux.yaml", "a/b/c/d/e/.taflux.yaml", "outside/.taflux.yaml"];
    expect(await fs.listNamed(".taflux.yaml")).toEqual(expected);
    const path = process.env["PATH"];
    process.env["PATH"] = "/nonexistent";
    try {
      expect(await fs.listNamed(".taflux.yaml")).toEqual(expected);
    } finally {
      process.env["PATH"] = path;
    }
  });
});

describe("the newest commit, once per read-only call", () => {
  /**
   * Both halves: inside a read-only call the second question gets the
   * first answer (one git process, not two); outside, a commit made in
   * between is seen at once, as a writer needs it.
   */
  it("inside a call one answer; outside, every question asks git", async () => {
    bundle = await makeBundle();
    const git = new SystemGit(bundle.root);
    const commitOne = async (): Promise<void> => {
      await bundle!.write(`n${Math.random()}.md`, "x");
      await bundle!.git(["add", "-A"]);
      await bundle!.git(["commit", "-q", "-m", "n"]);
    };
    await withBundleMapOnce(async () => {
      const first = await git.head();
      await commitOne();
      expect(await git.head()).toBe(first);
    });
    const before = await git.head();
    await commitOne();
    const after = await git.head();
    expect(after).not.toBe(before);
    expect(after).toBe((await bundle.git(["rev-parse", "HEAD"])).trim());
  });
});

describe("«not committed» from the directory, git otherwise", () => {
  const blob = (text: string): string => {
    const b = Buffer.from(text, "utf8");
    return createHash("sha1").update(`blob ${b.length}\0`).update(b).digest("hex");
  };
  const depsWith = (fs: BundleFileSystem, marker: string, head: string, stored: string | null) => {
    const asked: { path: string; readable: string[] }[] = [];
    return {
      asked,
      deps: {
        fs,
        who: { actor: "human" as const, groups: [] },
        directory: {
          lists: async () => ({
            store: {
              blobOf: async (path: string, readable: string[]) => {
                asked.push({ path, readable });
                return stored;
              },
            },
            marker,
            head,
            waitFor: async () => true,
          }),
        },
      } as unknown as Parameters<typeof committedPerDirectory>[0],
    };
  };

  /**
   * The checksum is git's own: the blob of the committed file, as
   * `git hash-object` gives it, proves it. Both halves: the same bytes are
   * "committed"; one byte more, a directory behind HEAD or a note it does
   * not hold is "cannot tell" (undefined: the caller asks git), never
   * "uncommitted" and never "committed".
   */
  it("proves only the committed bytes at the newest commit", async () => {
    bundle = await makeBundle();
    const fs = new BundleFileSystem(bundle.root);
    const md = await bundle.read("internal/guidelines/auth-service.md");
    const gitsOwn = (await bundle.git(["rev-parse", "HEAD:internal/guidelines/auth-service.md"])).trim();
    expect(blob(md)).toBe(gitsOwn);
    const file = "internal/guidelines/auth-service.md";

    const same = depsWith(fs, "c1", "c1", gitsOwn);
    expect(await committedPerDirectory(same.deps, file, md)).toBe(true);
    // Asked for this path, within what the asker may read.
    expect(same.asked[0]?.path).toBe(file);
    expect(same.asked[0]?.readable).toContain("");

    expect(await committedPerDirectory(depsWith(fs, "c1", "c1", gitsOwn).deps, file, md + "x")).toBeUndefined();
    expect(await committedPerDirectory(depsWith(fs, "c0", "c1", gitsOwn).deps, file, md)).toBeUndefined();
    expect(await committedPerDirectory(depsWith(fs, "c1", "c1", null).deps, file, md)).toBeUndefined();
  });
});
