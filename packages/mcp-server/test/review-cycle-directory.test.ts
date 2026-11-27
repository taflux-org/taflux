import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { resetRuntime, setClock, type FileSystemPort } from "@taflux/knowledge-store";

import { buildServer } from "../src/server.js";
import { testIndexHarness } from "../src/indexer/test-harness.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { CatalogDirectory, registerDirectory } from "../src/directory.js";
import { SystemGit } from "../src/git-adapter.js";
import { reviewCycleOp, dueCutoff } from "../src/operations/runs.js";
import { isKnowledgeFile } from "../src/operations/notes.js";
import { confirmedBy, noteText, copyKgiRepo, KGI_ALL } from "./helpers.js";

/**
 * The review cycle reads only the files the directory names (Aufgabe D,
 * decided 2026-11-23): those with a section that may be overdue, by the
 * latest confirmation that counts for its text (`last_valid_at`, layout 7),
 * and those with a section the cycle reopened. It must pick what reading
 * every file picks: on the demo «Ingenieurbüro» plus hand-written cases
 * (a short interval of the section's own, a section confirmed by an
 * internal run only, one the cycle reopened, a retired one), at several
 * dates, and after a commit the directory has not read.
 */

let dir: string;
let root: string;
const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
const git = (...a: string[]) =>
  execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@taflux.test", ...a], { env });

const body = (id: string, t: string) => `## ${t} {#${id}}\n\n${t}.`;

/**
 * One case per file: the cycle reads whole files, so two cases in one
 * file would let the one carry the other in, and a directory that misses
 * one of them would go unnoticed.
 */
async function handNote(confirmA = "2025-01-01T00:00:00Z"): Promise<void> {
  const one = (name: string, id: string, t: string, section: Record<string, unknown>) =>
    writeFile(
      join(root, "grundlagen", `zyklus-${name}.md`),
      noteText({ title: `Zyklus ${t}`, body: body(id, t), sections: [{ id, ...section }] }),
    );
  // Its own interval, shorter than any default.
  await one("kurz", "sec-7d0001", "Kurz", { review_interval: "14D", verified: [confirmedBy("Kurz.", confirmA)] });
  // Confirmed by an internal run only: no person's confirmation in
  // `verified_at`, overdue all the same.
  await one("maschine", "sec-7d0002", "Maschine", {
    verified: [confirmedBy("Maschine.", "2025-06-01T00:00:00Z", "process:renewal")],
  });
  // Reopened by the cycle and not confirmed since: counts against the cap.
  await one("offen", "sec-7d0003", "Wieder offen", {
    verified: [confirmedBy("Wieder offen.", "2025-01-01T00:00:00Z")],
    reopened: { at: "2025-02-01T00:00:00Z", reason: "interval" },
  });
  await one("archiv", "sec-7d0004", "Archiviert", {
    validity: "retired",
    verified: [confirmedBy("Archiviert.", "2024-01-01T00:00:00Z")],
  });
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "taflux-cycle-dir-"));
  root = join(dir, "repo");
  await copyKgiRepo(root);
  await handNote();
  git("add", "-A");
  git("commit", "-q", "-m", "hand");
  // The demo tree has roles; since ADR 0051 they apply (a person in every group).
  const asker = KGI_ALL;
  const server = buildServer({ currentPerson: () => asker, bundleRoot: root, author: { name: "t", email: "t@taflux.test" }, actor: "human" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "cycle-dir-test", version: "0" });
  await Promise.all([server.connect(b), client.connect(a)]);
  await client.callTool({ name: "directory_overview", arguments: {} });
  await client.close();
  await server.close();
}, 300_000);

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});
afterEach(() => resetRuntime());

/** A file system that counts the knowledge files opened, with the directory registered. */
function counting(directory?: CatalogDirectory): { fs: FileSystemPort & { rootPath: string }; opened: string[] } {
  const inner = new BundleFileSystem(root);
  const opened: string[] = [];
  const fs = {
    rootPath: inner.rootPath,
    readFile: (p: string) => {
      if (isKnowledgeFile(p)) opened.push(p);
      return inner.readFile(p);
    },
    writeFile: (p: string, c: string) => inner.writeFile(p, c),
    listFiles: (g: string) => inner.listFiles(g),
  };
  if (directory) registerDirectory(fs, directory);
  return { fs, opened };
}

const DATES = ["2025-03-01T00:00:00Z", "2026-11-23T00:00:00Z", "2027-08-01T00:00:00Z", "2031-01-01T00:00:00Z"];

async function compare(directory: CatalogDirectory, label: string): Promise<number[]> {
  const sizes: number[] = [];
  const author = { name: "t", email: "t@taflux.test" };
  const g = new SystemGit(root);
  for (const at of DATES) {
    for (const cap of [0, 1, 3, 50]) {
      setClock(new Date(at));
      const all = counting();
      const old = await reviewCycleOp(all.fs, g, author, undefined, { cap, dry_run: true });
      const named = counting(directory);
      const now = await reviewCycleOp(named.fs, g, author, undefined, { cap, dry_run: true });
      expect(now, `${label} ${at} cap ${cap}`).toEqual(old);
      // It means something: fewer files read with the directory, and the
      // hand-written cases are among what the cycle sees.
      expect(named.opened.length, `${label} ${at}`).toBeLessThan(all.opened.length);
      sizes.push(old.due.length);
      if (at === DATES[3]) {
        const due = old.due.map((d) => d.section_id);
        expect(due).toContain("sec-7d0002");
        expect(due).toContain("sec-7d0001");
        expect(due).not.toContain("sec-7d0004");
        expect(old.bundles.some((b) => b.open > 0)).toBe(true);
      }
    }
  }
  return sizes;
}

describe("the review cycle with the directory", () => {
  it("picks what reading every file picks, at several dates and caps, and reads fewer files", async () => {
    await testIndexHarness()!.settled(root);
    const url = testIndexHarness()!.databaseUrlFor(root, "local");
    const directory = new CatalogDirectory(url, new SystemGit(root));
    try {
      const sizes = await compare(directory, "indexed");
      // Not empty everywhere: some dates find overdue sections.
      expect(Math.max(...sizes)).toBeGreaterThan(0);
    } finally {
      await directory.close();
    }
  }, 300_000);

  it("is exact after a commit the directory has not read", async () => {
    // By hand, past the index service: the short-interval section
    // confirmed again, later.
    await handNote("2026-11-20T00:00:00Z");
    git("add", "-A");
    git("commit", "-q", "-m", "by hand");
    await testIndexHarness()!.settled(root);
    const url = testIndexHarness()!.databaseUrlFor(root, "local");
    const directory = new CatalogDirectory(url, new SystemGit(root));
    try {
      await compare(directory, "behind");
    } finally {
      await directory.close();
    }
  }, 300_000);
});

describe("dueCutoff", () => {
  it("counts the shortest interval short, with a day to spare; no interval: the start of time", () => {
    const now = "2026-11-23T00:00:00.000Z";
    expect(dueCutoff(now, ["6M", "14D", "1Y"])).toBe("2026-11-10T00:00:00.000Z");
    expect(dueCutoff(now, ["1M"])).toBe("2026-10-27T00:00:00.000Z");
    expect(dueCutoff(now, ["0D"])).toBe(now);
    expect(dueCutoff(now, ["bald", ""])).toBe("1970-01-01T00:00:00.000Z");
  });
});
