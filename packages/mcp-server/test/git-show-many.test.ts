import { describe, it, expect, afterEach } from "vitest";
import { writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

import { makeBundle, type Bundle } from "./helpers.js";
import { SystemGit } from "../src/git-adapter.js";
import { GitTreeFileSystem } from "../src/indexer/git-tree-fs.js";

/**
 * Many files at one commit with one `git cat-file --batch` (Schritt 10,
 * 2026-11-21), for the index service's first pass. It must give exactly
 * what `git show` gives file by file: also for umlauts and accents in the
 * path and the text, an empty file, text without a closing line break,
 * and a path the commit does not have.
 */
let bundle: Bundle | undefined;
afterEach(async () => {
  await bundle?.cleanup();
  bundle = undefined;
});

describe("showMany", () => {
  it("gives what show gives, file by file", async () => {
    bundle = await makeBundle();
    await mkdir(join(bundle.root, "räume", "été"), { recursive: true });
    const files: Record<string, string> = {
      "räume/été/Übersicht.md": "# Übersicht\n\nGrüße, déjà vu, «Anführung».\n",
      "räume/leer.md": "",
      "räume/ohne-ende.md": "kein Zeilenende",
      "räume/zeilen.md": "a\n\nb\r\nc\n\n\n",
    };
    for (const [p, t] of Object.entries(files)) await writeFile(join(bundle.root, p), t, "utf8");
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "files"]);
    const git = new SystemGit(bundle.root);
    const sha = (await git.head())!;
    const paths = [...Object.keys(files), "internal/guidelines/auth-service.md", "fehlt/nicht-da.md"];
    const many = await git.showMany(sha, paths);
    for (const p of paths) expect(many.get(p), p).toBe(await git.show(sha, p));
    expect(many.get("räume/ohne-ende.md")).toBe("kein Zeilenende");
    expect(many.get("fehlt/nicht-da.md")).toBeNull();

    // The tree view gives the same after reading them at once.
    const tree = new GitTreeFileSystem(git, sha);
    await tree.prefetch(paths);
    for (const p of paths) expect(await tree.readFile(p), p).toBe(await git.show(sha, p));
  });
});
