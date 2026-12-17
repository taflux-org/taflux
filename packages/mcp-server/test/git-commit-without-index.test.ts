import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { resetRuntime, setClock } from "@taflux/knowledge-store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanMessage, isGitLockBusy, NothingToCommitError, SystemGit } from "../src/git-adapter.js";
import { type Bundle, makeBundle } from "./helpers.js";

const run = promisify(execFile);

/**
 * A commit without git's index (ADR 0062): built from the changed folders
 * (hash-object, mktree, commit-tree, update-ref) instead of `git commit`,
 * which grew with every file of the repository. What must stay as it was:
 * the commit git stores, git's index in step with HEAD, a commit by hand
 * kept out while taflux commits, and `git commit` where the repository has
 * hooks or signing.
 */
let bundles: Bundle[] = [];
const ISOLATED = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
const saved: Record<string, string | undefined> = {};
beforeEach(() => {
  // The machine's own git settings (a global hook, signing) must not decide
  // which way these tests commit.
  for (const [k, v] of Object.entries(ISOLATED)) {
    saved[k] = process.env[k];
    process.env[k] = v;
  }
});
afterEach(async () => {
  for (const k of Object.keys(ISOLATED)) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  resetRuntime();
  for (const b of bundles) await b.cleanup();
  bundles = [];
});
async function bundle(): Promise<Bundle> {
  const b = await makeBundle();
  bundles.push(b);
  return b;
}
const AUTHOR = { name: "Anna A", email: "anna@x.test", trailers: ["Taflux-Actor: agent", "Taflux-Person: anna"] };

/** The git subcommands this SystemGit starts through its `git` helper. */
function counted(git: SystemGit, before?: (args: string[]) => Promise<void>): string[][] {
  const calls: string[][] = [];
  const g = git as unknown as { git: (args: string[], env?: Record<string, string>) => Promise<unknown> };
  const orig = g.git.bind(git);
  g.git = async (args, env) => {
    calls.push(args);
    if (before) await before(args);
    return orig(args, env);
  };
  return calls;
}
/** True if one of the calls was `git commit` (its arguments start with `-c user.name=…`). */
const ranCommit = (calls: string[][]) => calls.some((a) => a.includes("commit"));
/** The commit object without its parent line. */
async function commitObject(b: Bundle): Promise<string> {
  return (await b.git(["cat-file", "commit", "HEAD"])).replace(/^parent [0-9a-f]+\n/m, "");
}
async function inStep(b: Bundle): Promise<void> {
  expect(await b.git(["diff", "--cached", "--name-only"]), "index = HEAD").toBe("");
  expect(await b.git(["status", "--porcelain", "--untracked-files=all"]), "disk = HEAD").toBe("");
  // The trees taflux built are trees as git writes them.
  await b.git(["fsck", "--no-dangling", "--no-progress"]);
}

describe("commit without git's index (ADR 0062)", () => {
  it("commits a change, a new file in new folders and a deletion without git commit, and leaves index and disk as HEAD", async () => {
    const b = await bundle();
    const git = new SystemGit(b.root);
    expect(await git.commitWithIndexBecause()).toBeUndefined();
    await b.write("internal/guidelines/auth-service.md", "geändert\n");
    await b.write("neu/tief/a.md", "neu\n");
    await rm(join(b.root, "index.md"));
    const calls = counted(git);
    const sha = await git.commit(["internal/guidelines/auth-service.md", "neu/tief/a.md", "index.md"], "drei", AUTHOR);
    expect(ranCommit(calls)).toBe(false);
    expect(calls.map((a) => a[0])).not.toContain("add");
    expect((await b.git(["rev-parse", "HEAD"])).trim()).toBe(sha);
    expect((await b.git(["show", "--name-status", "--format=", "HEAD"])).trim().split("\n").sort()).toEqual([
      "A\tneu/tief/a.md",
      "D\tindex.md",
      "M\tinternal/guidelines/auth-service.md",
    ]);
    await inStep(b);
    // A folder left empty disappears, as with git commit.
    await rm(join(b.root, "neu"), { recursive: true });
    await git.commit(["neu/tief/a.md"], "weg", AUTHOR);
    expect(await b.git(["ls-tree", "HEAD", "--", "neu"])).toBe("");
    await inStep(b);
  });

  it("stores the same commit git commit stores: tree, author, committer, dates, message and trailers", async () => {
    const message = "Titel mit Leerzeichen am Ende   \n\n\n\nZweite Zeile\t\n# keine Bemerkung\n\n";
    const objects: string[] = [];
    for (const withIndex of [true, false]) {
      const b = await bundle();
      const git = new SystemGit(b.root, { commitWithIndex: withIndex });
      // Names where git's order matters: a folder sorts as if its name
      // ended with «/» (after «a-b.md» and «a.md», before «a0»), bytes, not
      // letters («Z» before «a», «ä» after «y»). No «z.md» beside «Z.md»:
      // on macOS that is one file.
      const tricky = [
        "neu/a.md",
        "neu/a-b.md",
        "neu/a/x.md",
        "neu/a.b",
        "neu/a0.md",
        "neu/ä.md",
        "neu/Z.md",
        "neu/y.md",
      ];
      await b.write("internal/guidelines/auth-service.md", "geändert\n");
      for (const f of tricky) await b.write(f, `${f}\n`);
      await rm(join(b.root, "index.md"));
      setClock(new Date("2026-11-30T10:00:00Z"));
      await git.commit(["internal/guidelines/auth-service.md", ...tricky, "index.md"], message, {
        ...AUTHOR,
        committer: { name: "endpoint", email: "e@taflux.test" },
      });
      objects.push(await commitObject(b));
      // Without trailers too.
      await b.write("neu/a.md", "wieder\n");
      setClock(new Date("2026-11-30T11:00:00Z"));
      await git.commit(["neu/a.md"], "nur ein Titel", { name: "Bert B", email: "bert@x.test" });
      objects.push(await commitObject(b));
      await inStep(b);
    }
    expect(objects[2]).toBe(objects[0]);
    expect(objects[3]).toBe(objects[1]);
    expect(objects[0]).toContain("\n\nTaflux-Actor: agent\nTaflux-Person: anna\n");
  });

  it("if git refuses a tree taflux built, the write still lands, through git commit, and so do the later ones", async () => {
    const b = await bundle();
    const git = new SystemGit(b.root);
    // git hands back another id than taflux computed.
    const g = git as unknown as {
      gitInput: (args: string[], input: string | Buffer, env?: Record<string, string>) => Promise<{ stdout: string }>;
    };
    const orig = g.gitInput.bind(git);
    g.gitInput = async (args, input, env) =>
      args.includes("tree") && args.includes("--stdin-paths")
        ? { stdout: `${"0".repeat(40)}\n` }
        : orig(args, input, env);
    const calls = counted(git);
    await b.write("internal/guidelines/auth-service.md", "trotzdem\n");
    await git.commit(["internal/guidelines/auth-service.md"], "trotzdem", AUTHOR);
    expect(ranCommit(calls)).toBe(true);
    expect(await b.git(["show", "HEAD:internal/guidelines/auth-service.md"])).toBe("trotzdem\n");
    expect(existsSync(join(b.root, ".git", "index.lock"))).toBe(false);
    expect(await git.commitWithIndexBecause()).toBe("git refused a tree taflux built");
    await inStep(b);
  });

  it("a name in another Unicode form, or one that differs from a name in its folder only in case, goes through git commit", async () => {
    const b = await bundle();
    await b.git(["config", "core.ignorecase", "true"]);
    const git = new SystemGit(b.root);
    await b.write("neu/Gross.md", "eins\n");
    let calls = counted(git);
    await git.commit(["neu/Gross.md"], "eins", AUTHOR);
    expect(ranCommit(calls)).toBe(false);
    // Only in case: git add decides what that means on this machine.
    await b.write("neu/gross.md", "zwei\n");
    // Through git add (what git commit does next depends on the machine:
    // on macOS «gross.md» is «Gross.md», and there may be nothing to commit).
    const viaAdd = (c: string[][]) => c.some((a) => a[0] === "add") && !c.some((a) => a[0] === "update-ref");
    const again = new SystemGit(b.root);
    calls = counted(again);
    await again.commit(["neu/gross.md"], "zwei", AUTHOR).catch(() => undefined);
    expect(viaAdd(calls)).toBe(true);
    // «ä» as a + combining diaeresis (NFD).
    const nfd = "neu/a\u0308.md";
    await b.write(nfd, "nfd\n");
    const third = new SystemGit(b.root);
    calls = counted(third);
    await third.commit([nfd], "nfd", AUTHOR).catch(() => undefined);
    expect(viaAdd(calls)).toBe(true);
  });

  it("cleans a message as git commit -m does", () => {
    expect(cleanMessage("  \n\nA  \n\n\n\nB\t\n\n")).toBe("A\n\nB\n");
    expect(cleanMessage(" \n\t\n")).toBe("");
  });

  it("holds git's index lock while it commits: a commit by hand in that time fails, and taflux's commit stands", async () => {
    const b = await bundle();
    const git = new SystemGit(b.root);
    await b.write("hand.md", "von Hand\n");
    await b.git(["add", "hand.md"]);
    let hand: unknown = "not tried";
    counted(git, async (args) => {
      if (args[0] !== "update-ref") return;
      expect(existsSync(join(b.root, ".git", "index.lock"))).toBe(true);
      hand = await run("git", [
        "-C",
        b.root,
        "-c",
        "user.name=h",
        "-c",
        "user.email=h@h",
        "commit",
        "-q",
        "-m",
        "von Hand",
      ]).then(
        () => "committed",
        (err: { stderr?: string }) => err.stderr ?? "failed",
      );
    });
    await b.write("internal/guidelines/auth-service.md", "taflux\n");
    await git.commit(["internal/guidelines/auth-service.md"], "taflux", AUTHOR);
    expect(String(hand)).toMatch(/index\.lock/);
    expect(existsSync(join(b.root, ".git", "index.lock"))).toBe(false);
    expect((await b.git(["log", "-1", "--format=%s"])).trim()).toBe("taflux");
    // What was staged by hand is still staged, as with git commit -- <paths>.
    expect((await b.git(["diff", "--cached", "--name-only"])).trim()).toBe("hand.md");
  });

  it("waits for a lock another process holds, then fails as busy and leaves that lock where it is", async () => {
    const b = await bundle();
    const git = new SystemGit(b.root);
    const head = (await b.git(["rev-parse", "HEAD"])).trim();
    await writeFile(join(b.root, ".git", "index.lock"), "");
    await b.write("internal/guidelines/auth-service.md", "taflux\n");
    const err = await git.commit(["internal/guidelines/auth-service.md"], "taflux", AUTHOR).catch((e: unknown) => e);
    expect(isGitLockBusy(err)).toBe(true);
    expect(existsSync(join(b.root, ".git", "index.lock"))).toBe(true);
    expect((await b.git(["rev-parse", "HEAD"])).trim()).toBe(head);
  }, 20_000);

  it("reports nothing to commit for unchanged files and leaves no lock", async () => {
    const b = await bundle();
    const git = new SystemGit(b.root);
    const err = await git.commit(["internal/guidelines/auth-service.md"], "nichts", AUTHOR).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NothingToCommitError);
    expect(existsSync(join(b.root, ".git", "index.lock"))).toBe(false);
  });

  it("commits through git commit where the repository has a commit hook or signing or another cleanup", async () => {
    const b = await bundle();
    const git = new SystemGit(b.root);
    const hook = join(b.root, ".git", "hooks", "post-commit");
    await mkdir(join(b.root, ".git", "hooks"), { recursive: true });
    await writeFile(hook, `#!/bin/sh\ntouch "${join(b.root, ".git", "hook-lief")}"\n`);
    await chmod(hook, 0o755);
    expect(await git.commitWithIndexBecause()).toBe("hook post-commit");
    await b.write("internal/guidelines/auth-service.md", "mit Hook\n");
    const calls = counted(git);
    await git.commit(["internal/guidelines/auth-service.md"], "mit Hook", AUTHOR);
    expect(ranCommit(calls)).toBe(true);
    expect(existsSync(join(b.root, ".git", "hook-lief"))).toBe(true);
    // A hook that is not executable does not run in git either: without the index.
    await chmod(hook, 0o644);
    expect(await git.commitWithIndexBecause()).toBeUndefined();

    for (const [key, value, reason] of [
      ["commit.gpgSign", "true", "commit.gpgSign"],
      ["commit.cleanup", "verbatim", "commit.cleanup=verbatim"],
    ] as const) {
      const c = await bundle();
      await c.git(["config", key, value]);
      expect(await new SystemGit(c.root).commitWithIndexBecause()).toBe(reason);
    }
  });

  it("refuses a new file that .gitignore names, as git add does, and leaves no lock", async () => {
    const b = await bundle();
    const git = new SystemGit(b.root);
    await b.write(".gitignore", "*.tmp\n");
    await b.write("x.tmp", "ignoriert\n");
    await expect(git.commit(["x.tmp"], "ignoriert", AUTHOR)).rejects.toThrow(/ignored/);
    expect(existsSync(join(b.root, ".git", "index.lock"))).toBe(false);
  });

  it("keeps the executable bit as git add does", async () => {
    const b = await bundle();
    const git = new SystemGit(b.root);
    await b.write("werkzeug.sh", "#!/bin/sh\n");
    await chmod(join(b.root, "werkzeug.sh"), 0o755);
    expect((await stat(join(b.root, "werkzeug.sh"))).mode & 0o111).not.toBe(0);
    await git.commit(["werkzeug.sh"], "ausführbar", AUTHOR);
    expect((await b.git(["ls-tree", "HEAD", "--", "werkzeug.sh"])).split(" ")[0]).toBe("100755");
    await inStep(b);
  });
});

describe("is the file on disk the committed one (ADR 0062)", () => {
  it("answers from the file's hash when it equals HEAD's blob, and from git status otherwise", async () => {
    const b = await bundle();
    const git = new SystemGit(b.root);
    const calls = counted(git);
    expect(await git.isCommitted("internal/guidelines/auth-service.md")).toBe(true);
    expect(calls.map((a) => a[0])).not.toContain("status");

    await b.write("internal/guidelines/auth-service.md", "von Hand geändert\n");
    expect(await git.isCommitted("internal/guidelines/auth-service.md")).toBe(false);
    await b.write("neu.md", "nicht committet\n");
    expect(await git.isCommitted("neu.md")).toBe(false);
    expect(await git.isCommitted("gibt-es-nicht.md")).toBe(true);

    // The one change: a different text staged by hand,
    // the file on disk back at HEAD's text. git status reports the staged
    // change; the file on disk is the committed one, and that counts now.
    const original = await b.git(["show", "HEAD:schema/vocabulary.md"]);
    await b.write("schema/vocabulary.md", "gestaged\n");
    await b.git(["add", "schema/vocabulary.md"]);
    await b.write("schema/vocabulary.md", original);
    expect((await b.git(["status", "--porcelain", "--", "schema/vocabulary.md"])).trim()).not.toBe("");
    expect(await git.isCommitted("schema/vocabulary.md")).toBe(true);
  });
});
