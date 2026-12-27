import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SHOW_MANY_BY_BLOB, SystemGit } from "../src/git-adapter.js";
import { GitTreeFileSystem } from "../src/indexer/git-tree-fs.js";
import { gitBlobHash } from "../src/note-summaries.js";
import { type Bundle, makeBundle } from "./helpers.js";

/**
 * Many files at one commit with one `git cat-file --batch` (Schritt 10), for
 * the index service's first pass. It must give exactly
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

  // From SHOW_MANY_BY_BLOB paths on, the files are named by blob id.
  // The same cases as above, on that side of the threshold.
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

  // Named to git as <commit>:<path>, the time grows with the square of the
  // folder's size: 10 000 files in one folder 5.3 s, 100 000 files 512 s
  // (most likely git looking each path up in the folder's tree again).
  // Named by blob id it grows with the number of files only. 12 000 files:
  // by path about 7 s, by blob id well under a second; the limit is
  // generous so a slow machine does not turn it red.
  it("reads 12 000 files of one folder in a few seconds, not in a time that grows with the square of the folder", async () => {
    bundle = await makeBundle();
    const paths = Array.from({ length: 12_000 }, (_, i) => `gross/notiz-${String(i).padStart(5, "0")}.md`);
    // The commit alone, by one git process, without 12 000 files on the
    // disk: writing them took most of this test and slowed the tests that
    // run beside it. Only the commit is read here.
    const branch = (await bundle.git(["symbolic-ref", "HEAD"])).trim();
    const stream = [
      `commit ${branch}\ncommitter t <t@taflux.test> 1700000000 +0000\ndata 5\ngross\nfrom ${branch}^0\n`,
      ...paths.map((p, i) => `M 100644 inline ${p}\ndata <<END\nNotiz ${i}.\nEND\n`),
    ].join("");
    execFileSync("git", ["-C", bundle.root, "fast-import", "--quiet"], { input: stream });
    const git = new SystemGit(bundle.root);
    const sha = (await git.head())!;
    const t0 = performance.now();
    const many = await git.showMany(sha, paths);
    expect(performance.now() - t0).toBeLessThan(3_000);
    expect(many.size).toBe(paths.length);
    expect(many.get("gross/notiz-11999.md")).toBe("Notiz 11999.\n");
  }, 120_000);
});

/**
 * The tree of a commit is listed once per view: a small pass
 * of the index service listed it two to three times (paths, blobs, and
 * again in every `showMany` of 50 paths or more), at 100 000 notes 0.03 s
 * each. And a write lists only its bundle's folder (`blobsUnder`), not the
 * whole tree. Both must give what the whole listing gave before.
 */
describe("one listing of the tree", () => {
  /** The git subcommands this SystemGit starts through its `git` helper. */
  function counted(git: SystemGit): string[][] {
    const calls: string[][] = [];
    const g = git as unknown as { git: (args: string[], env?: Record<string, string>) => Promise<unknown> };
    const orig = g.git.bind(git);
    g.git = (args, env) => {
      calls.push(args);
      return orig(args, env);
    };
    return calls;
  }

  it("a view of a commit lists its tree once for paths, blobs and reads, and gives what the separate listings give", async () => {
    bundle = await makeBundle();
    await mkdir(join(bundle.root, "viele"), { recursive: true });
    for (let i = 0; i < SHOW_MANY_BY_BLOB + 5; i++)
      await writeFile(join(bundle.root, "viele", `n-${i}.md`), `Notiz ${i}.\n`, "utf8");
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "viele"]);
    const git = new SystemGit(bundle.root);
    const sha = (await git.head())!;
    const paths = await git.listTree(sha);
    const blobs = await git.blobsAt(sha);

    const calls = counted(git);
    const tree = new GitTreeFileSystem(git, sha);
    expect(await tree.listFiles(".")).toEqual([...paths].sort());
    expect(await tree.listFiles("viele")).toEqual(paths.filter((p) => p.startsWith("viele/")).sort());
    expect([...(await tree.blobs())].sort()).toEqual([...blobs].sort());
    const many = paths.filter((p) => p.startsWith("viele/"));
    expect(many.length).toBeGreaterThanOrEqual(SHOW_MANY_BY_BLOB);
    await tree.prefetch(many);
    expect(await tree.readFile("viele/n-3.md")).toBe("Notiz 3.\n");
    expect(calls.filter((a) => a[0] === "ls-tree")).toHaveLength(1);

    // Without a view, showMany still lists the tree itself.
    calls.length = 0;
    const direct = await git.showMany(sha, many);
    expect(direct.get("viele/n-3.md")).toBe("Notiz 3.\n");
    expect(calls.filter((a) => a[0] === "ls-tree")).toHaveLength(1);
  });

  it("blobsUnder lists only the folder, takes its name literally, and gives what the whole listing filtered gave", async () => {
    bundle = await makeBundle();
    const files = [
      "a/z.md",
      "a*/x.md",
      "ab/y.md",
      "a b/w.md",
      "räume/é.md",
      "a/tief/t.md",
      "oben.md",
      "a/mit\ttab.md",
      "a/mit leer.md",
    ];
    for (const p of files) {
      await mkdir(join(bundle.root, p, ".."), { recursive: true });
      await writeFile(join(bundle.root, p), `${p}\n`, "utf8");
    }
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "ordner"]);
    const git = new SystemGit(bundle.root);
    const all = await git.blobsAt((await git.head())!);
    // The listing read without a regular expression: each
    // path whole, with its own blob id, also with a tab or a space in it.
    for (const p of files) expect(all.get(p), p).toBe(gitBlobHash(`${p}\n`));
    // The reference: the whole tree, filtered.
    const before = (prefix: string) =>
      [...all]
        .filter(([path]) => prefix === "" || path.startsWith(`${prefix}/`))
        .map(([path, blob]) => ({ path, blob }))
        .sort((x, y) => x.path.localeCompare(y.path));
    const now = async (prefix: string) => (await git.blobsUnder(prefix)).sort((x, y) => x.path.localeCompare(y.path));
    for (const prefix of ["a", "a*", "ab", "a b", "räume", "a/tief", "fehlt", ""]) {
      expect(await now(prefix), prefix).toEqual(before(prefix));
    }
    expect((await now("a")).map((x) => x.path).sort()).toEqual(
      ["a/mit\ttab.md", "a/mit leer.md", "a/tief/t.md", "a/z.md"].sort(),
    );
    expect((await now("a*")).map((x) => x.path)).toEqual(["a*/x.md"]);
    expect(await now("a/")).toEqual(await now("a"));

    // The folder is named to git: git lists that tree only.
    const calls = counted(git);
    await git.blobsUnder("a");
    const listing = calls.find((a) => a[0] === "ls-tree")!;
    expect(listing.slice(-2)).toEqual(["--", "a"]);
  });
});
