import { describe, it, expect, afterEach } from "vitest";
import { writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

import { makeBundle, type Bundle } from "./helpers.js";
import { SHOW_MANY_BY_BLOB, SystemGit } from "../src/git-adapter.js";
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
      // A line break in the path cannot be named on the batch's input: it
      // is read alone, with `show`.
      "räume/zwei\nzeilen.md": "Pfad mit Zeilenumbruch.\n",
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
    expect(many.get("räume/zwei\nzeilen.md")).toBe("Pfad mit Zeilenumbruch.\n");
  });

  // From SHOW_MANY_BY_BLOB paths on, the files are named by blob id
  // (2026-11-29). The same cases as above, on that side of the threshold.
  it(`from ${SHOW_MANY_BY_BLOB} paths on (by blob id) gives what show gives, file by file`, async () => {
    bundle = await makeBundle();
    await mkdir(join(bundle.root, "räume", "été"), { recursive: true });
    const files: Record<string, string> = {
      "räume/été/Übersicht.md": "# Übersicht\n\nGrüße, déjà vu, «Anführung».\n",
      "räume/leer.md": "",
      "räume/ohne-ende.md": "kein Zeilenende",
      "räume/zeilen.md": "a\n\nb\r\nc\n\n\n",
      "räume/zwei\nzeilen.md": "Pfad mit Zeilenumbruch.\n",
      // Two files with the same text share one blob id.
      "räume/gleich-1.md": "Gleicher Text.\n",
      "räume/gleich-2.md": "Gleicher Text.\n",
    };
    for (let i = 0; i < SHOW_MANY_BY_BLOB; i++) files[`räume/viele/n-${i}.md`] = `Notiz ${i}.\n`;
    for (const [p, t] of Object.entries(files)) {
      await mkdir(join(bundle.root, p, ".."), { recursive: true });
      await writeFile(join(bundle.root, p), t, "utf8");
    }
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "files"]);
    const git = new SystemGit(bundle.root);
    const sha = (await git.head())!;
    const paths = [...Object.keys(files), "räume", "fehlt/nicht-da.md"];
    expect(paths.length).toBeGreaterThanOrEqual(SHOW_MANY_BY_BLOB);
    const many = await git.showMany(sha, paths);
    for (const p of paths) {
      // A folder is no file: show gives its listing, showMany gives null on
      // both sides of the threshold.
      if (p === "räume") continue;
      expect(many.get(p), p).toBe(await git.show(sha, p));
    }
    expect(many.get("räume")).toBeNull();
    expect(many.get("räume/gleich-2.md")).toBe("Gleicher Text.\n");
    expect(many.get("räume/zwei\nzeilen.md")).toBe("Pfad mit Zeilenumbruch.\n");
    expect(many.get("fehlt/nicht-da.md")).toBeNull();
  });

  // Until 2026-11-29 every file was named to git as <commit>:<path>, and
  // the time grew with the square of the folder's size: 10 000 files in one
  // folder 5.3 s, 100 000 files 512 s (most likely git looking each path up
  // in the folder's tree again). Named by blob id it grows with the number
  // of files only. 12 000 files: the old way about 7 s by that measurement,
  // the new one well under a second; the limit is generous so a slow
  // machine does not turn it red.
  it("reads 12 000 files of one folder in a few seconds, not in a time that grows with the square of the folder", async () => {
    bundle = await makeBundle();
    await mkdir(join(bundle.root, "gross"), { recursive: true });
    const paths = Array.from({ length: 12_000 }, (_, i) => `gross/notiz-${String(i).padStart(5, "0")}.md`);
    for (const [i, p] of paths.entries()) await writeFile(join(bundle.root, p), `Notiz ${i}.\n`, "utf8");
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "gross"]);
    const git = new SystemGit(bundle.root);
    const sha = (await git.head())!;
    const t0 = performance.now();
    const many = await git.showMany(sha, paths);
    expect(performance.now() - t0).toBeLessThan(3_000);
    expect(many.size).toBe(paths.length);
    expect(many.get("gross/notiz-11999.md")).toBe("Notiz 11999.\n");
  }, 120_000);
});
