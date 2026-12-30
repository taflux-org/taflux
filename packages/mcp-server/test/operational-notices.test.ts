import { execSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SystemGit } from "../src/git-adapter.js";
import {
  markOperationalNoticeDone,
  OPERATIONAL_NOTICE_LINE_EVERY_MS,
  OPERATIONAL_NOTICE_RETRY_MS,
  OPERATIONAL_NOTICES_DIR,
  type OperationalNoticeLine,
  OperationalNoticeRecorder,
  operationalNoticesFor,
  readOperationalNotices,
} from "../src/operational-notices.js";
import { type Bundle, connectAs, makeBundle } from "./helpers.js";

/**
 * Operational notices (ADR 0065). Both
 * sides throughout: what is written and what is not, what is shown and what
 * is left out.
 */

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "taflux-notices-"));
  execSync("git init -q", { cwd: root });
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const linesOf = (): OperationalNoticeLine[] => {
  const dir = join(root, OPERATIONAL_NOTICES_DIR);
  let out: OperationalNoticeLine[] = [];
  try {
    for (const f of execSync(`ls ${JSON.stringify(dir)}`, { encoding: "utf8" })
      .split("\n")
      .filter((x) => x.endsWith(".jsonl"))) {
      out = out.concat(
        readFileSync(join(dir, f), "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l) as OperationalNoticeLine),
      );
    }
  } catch {
    // none yet
  }
  return out;
};

describe("writing a notice", () => {
  it("writes at most one line per notice and hour, carrying the count, and keeps .taflux/ out of git status", async () => {
    let now = Date.parse("2026-11-30T08:00:00Z");
    const r = new OperationalNoticeRecorder(root, () => now);
    r.note("ops_commit_hook", { hook: "pre-commit" });
    r.note("ops_commit_hook", { hook: "pre-commit" });
    r.note("ops_commit_hook", { hook: "pre-commit" });
    await r.flush();
    // The first at once; the two after it within the hour in one line.
    expect(linesOf().map((l) => l.count)).toEqual([1, 2]);
    now += OPERATIONAL_NOTICE_LINE_EVERY_MS;
    r.note("ops_commit_hook", { hook: "pre-commit" });
    await r.flush();
    expect(linesOf().map((l) => l.count)).toEqual([1, 2, 1]);
    // Nothing of it in `git status`, and no file of the working tree changed.
    expect(execSync("git status --porcelain", { cwd: root, encoding: "utf8" })).toBe("");
    expect(readFileSync(join(root, ".git", "info", "exclude"), "utf8")).toMatch(/^\.taflux\/$/m);
  });

  it("keeps a line that cannot be written, and writes it with the next one, at the time it happened", async () => {
    let now = Date.parse("2026-11-30T08:00:00Z");
    // A file where the folder should be: no write works, as on a full disk.
    writeFileSync(join(root, ".taflux"), "");
    const r = new OperationalNoticeRecorder(root, () => now);
    r.note("ops_delivery_log_failed", { code: "ENOSPC" });
    await r.flush();
    expect(linesOf()).toEqual([]);
    rmSync(join(root, ".taflux"));
    now += 5 * 60_000;
    r.note("ops_commit_gpgsign");
    await r.flush();
    expect(linesOf().map((l) => [l.reason, l.at])).toEqual([
      ["ops_delivery_log_failed", "2026-11-30T08:00:00.000Z"],
      ["ops_commit_gpgsign", "2026-11-30T08:05:00.000Z"],
    ]);
  });

  it("tries again by itself after a minute", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      writeFileSync(join(root, ".taflux"), "");
      const r = new OperationalNoticeRecorder(root, Date.now);
      r.note("ops_delivery_log_failed", { code: "ENOSPC" });
      await r.flush();
      rmSync(join(root, ".taflux"));
      expect(linesOf()).toEqual([]);
      vi.advanceTimersByTime(OPERATIONAL_NOTICE_RETRY_MS);
      await vi.waitFor(() => expect(linesOf()).toHaveLength(1));
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves .git/info/exclude alone where .gitignore names .taflux/ already", async () => {
    writeFileSync(join(root, ".gitignore"), ".taflux/\n");
    const before = (() => {
      try {
        return readFileSync(join(root, ".git", "info", "exclude"), "utf8");
      } catch {
        return "";
      }
    })();
    const r = new OperationalNoticeRecorder(root, Date.now);
    r.note("ops_commit_gpgsign");
    await r.flush();
    expect(linesOf()).toHaveLength(1);
    const after = (() => {
      try {
        return readFileSync(join(root, ".git", "info", "exclude"), "utf8");
      } catch {
        return "";
      }
    })();
    expect(after).toBe(before);
  });

  it("the git adapter notes a commit through git's index because of a hook, and none without one", async () => {
    const author = { name: "t", email: "t@taflux.test" };
    const git = new SystemGit(root);
    writeFileSync(join(root, "a.md"), "a\n");
    execSync("git add a.md && git -c user.name=t -c user.email=t@t commit -qm a", { cwd: root });
    writeFileSync(join(root, "a.md"), "b\n");
    await git.commit(["a.md"], "without hook", author);
    await operationalNoticesFor(root).flush();
    expect(linesOf()).toEqual([]);

    mkdirSync(join(root, ".git", "hooks"), { recursive: true });
    writeFileSync(join(root, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 0\n");
    chmodSync(join(root, ".git", "hooks", "pre-commit"), 0o755);
    writeFileSync(join(root, "a.md"), "c\n");
    await git.commit(["a.md"], "with hook", author);
    await operationalNoticesFor(root).flush();
    expect(linesOf().map((l) => [l.reason, l.params])).toEqual([["ops_commit_hook", { hook: "pre-commit" }]]);
  });
});

describe("reading the notices", () => {
  const write = (day: string, lines: unknown[]) => {
    mkdirSync(join(root, OPERATIONAL_NOTICES_DIR), { recursive: true });
    writeFileSync(
      join(root, OPERATIONAL_NOTICES_DIR, `${day}.jsonl`),
      `${lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n")}\n`,
    );
  };
  const now = Date.parse("2026-11-30T12:00:00Z");

  it("sums per notice, errors first, the newest examples first; skips what it cannot read; removes what is older than 90 days", async () => {
    write("2026-08-01", [
      { reason: "ops_commit_hook", at: "2026-08-01T10:00:00.000Z", count: 9, params: { hook: "x" } },
    ]);
    write("2026-11-29", [
      { reason: "ops_commit_hook", at: "2026-11-29T10:00:00.000Z", count: 2, params: { hook: "pre-commit" } },
      { reason: "ops_from_a_newer_server", at: "2026-11-29T10:00:00.000Z", count: 1, params: {} },
      "{ cut off",
    ]);
    write("2026-11-30", [
      { reason: "ops_commit_hook", at: "2026-11-30T09:00:00.000Z", count: 3, params: { hook: "pre-commit" } },
      { reason: "ops_check_differs", at: "2026-11-30T08:00:00.000Z", count: 1, params: { bundle: "a", count: 2 } },
    ]);
    const got = await readOperationalNotices(root, now);
    expect(got.map((n) => [n.reason, n.severity, n.count, n.first_at, n.last_at])).toEqual([
      ["ops_check_differs", "error", 1, "2026-11-30T08:00:00.000Z", "2026-11-30T08:00:00.000Z"],
      ["ops_commit_hook", "hint", 5, "2026-11-29T10:00:00.000Z", "2026-11-30T09:00:00.000Z"],
    ]);
    expect(got[1]!.examples.map((e) => e.at)).toEqual(["2026-11-30T09:00:00.000Z", "2026-11-29T10:00:00.000Z"]);
    expect(execSync(`ls ${JSON.stringify(join(root, OPERATIONAL_NOTICES_DIR))}`, { encoding: "utf8" })).not.toContain(
      "2026-08-01",
    );
  });

  it("a notice marked done is closed until it comes again", async () => {
    write("2026-11-30", [{ reason: "ops_tree_refused", at: "2026-11-30T09:00:00.000Z", count: 1, params: {} }]);
    await markOperationalNoticeDone(root, "ops_tree_refused", "2026-11-30T10:00:00.000Z");
    expect((await readOperationalNotices(root, now))[0]).toMatchObject({
      open: false,
      done_at: "2026-11-30T10:00:00.000Z",
    });
    write("2026-12-01", [{ reason: "ops_tree_refused", at: "2026-12-01T09:00:00.000Z", count: 1, params: {} }]);
    expect((await readOperationalNotices(root, now + 86_400_000))[0]).toMatchObject({ open: true });
  });
});

describe("the tools for the admin", () => {
  let bundle: Bundle;
  beforeEach(async () => {
    bundle = await makeBundle();
    await bundle.write(
      "locked/.taflux.yaml",
      "bundle_id: bnd_0c0c0c\nreaders:\n  - niemand\nmaintainers:\n  - niemand\n",
    );
    await bundle.write(
      "open/.taflux.yaml",
      "bundle_id: bnd_0d0d0d\nreaders:\n  - everyone\nmaintainers:\n  - everyone\n",
    );
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "bundles"]);
    mkdirSync(join(bundle.root, OPERATIONAL_NOTICES_DIR), { recursive: true });
    const at = new Date().toISOString();
    writeFileSync(
      join(bundle.root, OPERATIONAL_NOTICES_DIR, `${at.slice(0, 10)}.jsonl`),
      `${[
        { reason: "ops_path_not_nfc", at, count: 1, params: {}, path: "locked/geheim-name.md" },
        { reason: "ops_path_not_nfc", at, count: 1, params: {}, path: "open/offen.md" },
      ]
        .map((l) => JSON.stringify(l))
        .join("\n")}\n`,
    );
  });
  afterEach(async () => {
    await bundle.cleanup();
  });

  type Out = { isError?: boolean; structuredContent?: Record<string, unknown> };
  const call = async (name: string, args: Record<string, unknown>): Promise<Out> => {
    const { client, close } = await connectAs(bundle.root, "human");
    try {
      return (await client.callTool({ name, arguments: args })) as Out;
    } finally {
      await close();
    }
  };

  it("shows a path only where the admin may read it, in the report only when asked for", async () => {
    const plain = await call("list_operational_notices", {});
    expect(plain.isError).not.toBe(true);
    const notices = plain.structuredContent!.notices as { reason: string; examples: { path?: string }[] }[];
    const paths = notices.flatMap((n) => n.examples.map((e) => e.path));
    expect(paths).toContain("open/offen.md");
    expect(paths).not.toContain("locked/geheim-name.md");
    expect(JSON.stringify(plain.structuredContent)).not.toContain("geheim-name");
    expect(String(plain.structuredContent!.report)).not.toContain("offen.md");
    expect(plain.structuredContent!.open).toBe(1);

    const withPaths = await call("list_operational_notices", { with_paths: true });
    const report = String(withPaths.structuredContent!.report);
    expect(report).toContain("open/offen.md");
    expect(report).not.toContain("geheim-name");
    expect(report).toMatch(/^taflux operations report/);
  });

  it("marks a notice done, and refuses an identifier that is none", async () => {
    const done = await call("mark_operational_notice_done", { reason: "ops_path_not_nfc" });
    expect(done.isError).not.toBe(true);
    const after = await call("list_operational_notices", {});
    expect(after.structuredContent!.open).toBe(0);
    const refused = await call("mark_operational_notice_done", { reason: "ops_nothing" });
    expect(refused.isError).toBe(true);
    expect((refused.structuredContent!.error as { reason: string }).reason).toBe("operational_notice_unknown");
  });
});
