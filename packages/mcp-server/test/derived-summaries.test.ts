import { mkdtemp, rm, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import {
  collectOutgoingReferences,
  generateBundleIndex,
  noteStateOf,
  parseDocument,
  referrerPathFor,
  serializeReferrerRegister,
  isWithinPath,
} from "@taflux/knowledge-store";

import { BundleFileSystem } from "../src/fs-adapter.js";
import { SystemGit } from "../src/git-adapter.js";
import {
  descriptionOfMarkdown,
  isKnowledgePath,
  loadBundleMap,
  regenerateBundleIndexes,
  regenerateDerived,
  regenerateReferrerRegisters,
  titleOfMarkdown,
} from "../src/bundle-registry.js";
import {
  gitBlobHash,
  summaryParses,
  summarizeNote,
  SummaryStore,
} from "../src/note-summaries.js";
import { copyKgiRepo } from "./helpers.js";

/**
 * The generated files of a bundle from per-note summaries kept under the
 * content hash (docs/adr/0042-abgeleitete-dateien-aus-auszuegen.md). What
 * these tests hold:
 *
 * - the result is byte for byte what the reading of every note gave
 *   (a reference implementation of that reading is below);
 * - a write that changes no title, description or edge parses only its own
 *   notes and leaves the generated files alone, however large the bundle;
 * - a write that does change one parses only the changed note, not the
 *   other 10 000.
 */

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" });

/** The reference: every note of the repository, parsed. */
async function reference(root: string) {
  const fs = new BundleFileSystem(root);
  const bundles = await loadBundleMap(fs);
  const files = (await fs.listFiles(".")).filter(isKnowledgePath);
  const notes: { file: string; title: string; description?: string }[] = [];
  const states: { file: string; state: ReturnType<typeof noteStateOf> }[] = [];
  for (const f of files) {
    const text = await fs.readFile(f);
    const d = descriptionOfMarkdown(text);
    notes.push({ file: f, title: titleOfMarkdown(f, text), ...(d ? { description: d } : {}) });
    if (text !== null) states.push({ file: f, state: noteStateOf(parseDocument(text)) });
  }
  const out = new Map<string, string>();
  for (const b of bundles.all()) {
    const g = generateBundleIndex({ bundle: b, notes, allBundles: bundles.all() });
    out.set(g.file, g.markdown);
    const refs = collectOutgoingReferences(
      b,
      states.filter((n) => isWithinPath(b.path, n.file)),
      (f) => bundles.bundlePathOf(f),
      (id) => bundles.byId(id),
    );
    out.set(referrerPathFor(b.path), serializeReferrerRegister({ bundle_id: b.bundle_id, references: refs }));
  }
  return out;
}

describe("a note summary", () => {
  it("is kept under the hash git gives the content", () => {
    const dir = execFileSync("mktemp", ["-d"], { encoding: "utf8" }).trim();
    const text = "---\ntitle: Ä\n---\n# Ä\n\nText mit Umlaut.\n";
    execFileSync("sh", ["-c", `printf '%s' "$1" > "$2/x.md"`, "sh", text, dir]);
    const want = execFileSync("git", ["hash-object", join(dir, "x.md")], { encoding: "utf8" }).trim();
    expect(gitBlobHash(text)).toBe(want);
  });

  it("takes title, description and edges from one parse; a note without title has none (the path is added later)", () => {
    const before = summaryParses();
    const s = summarizeNote("---\ndescription: Kurz.\n---\n# Titel\n\n## A {#sec-a}\n\nText.\n");
    expect(summaryParses()).toBe(before + 1);
    expect(s.title).toBe("Titel");
    expect(s.description).toBe("Kurz.");
    expect(summarizeNote("Nur Text.\n").title).toBeUndefined();
  });
});

describe("the generated files from summaries", () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "taflux-derived-"));
    await copyKgiRepo(root);
  });
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  // Both ways of listing: from the last commit (git) and from the folder.
  it.each([
    ["from the last commit", true],
    ["from the folder", false],
  ])("are what reading every note gives, for every bundle of the demo (%s)", async (_n, withGit) => {
    const fs = new BundleFileSystem(root);
    const bundles = await loadBundleMap(fs);
    const store = new SummaryStore(null);
    const opts = { store, ...(withGit ? { git: new SystemGit(root) } : {}) };
    const paths = bundles.all().map((b) => b.path);
    // What the new way would write, else what is on disk and up to date.
    const writes = new Map(
      [
        ...(await regenerateBundleIndexes(fs, bundles, paths, opts)),
        ...(await regenerateReferrerRegisters(fs, bundles, paths, opts)),
      ].map((w) => [w.path, w.text]),
    );
    const ref = await reference(root);
    expect(ref.size).toBeGreaterThan(30);
    for (const [path, text] of ref) {
      const now = writes.get(path) ?? (await fs.readFile(path));
      expect(now, path).toBe(text);
    }
  });
});

/** A bundle of `n` notes, committed. */
async function bigBundle(n: number): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "taflux-10k-"));
  git(root, "init", "-q");
  git(root, "config", "user.email", "t@t");
  git(root, "config", "user.name", "t");
  // No automatic housekeeping: 10 000 new objects pass git's limit for
  // `gc --auto`, which then repacks `.git/objects` in the background, and
  // the cleanup in afterAll fails with «ENOTEMPTY» while it still writes
  // (as in src/demo/generate.ts, isolatedGitEnv).
  git(root, "config", "gc.auto", "0");
  git(root, "config", "maintenance.auto", "false");
  await writeFile(join(root, ".gitignore"), ".taflux/\n");
  await mkdir(join(root, "gross"), { recursive: true });
  await writeFile(
    join(root, "gross", ".taflux.yaml"),
    "bundle_id: bnd_10c001\nreaders:\n  - everyone\nscope: shared\n",
  );
  for (let i = 0; i < n; i++) {
    const id = String(i).padStart(5, "0");
    await writeFile(
      join(root, "gross", `n${id}.md`),
      `---\ndescription: Notiz ${id}.\n---\n# Notiz ${id}\n\n## Abschnitt {#sec-${id}}\n\nText ${id}.\n`,
    );
  }
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "init");
  return root;
}

describe("a bundle of 10 000 notes", () => {
  let root: string;
  const store = new SummaryStore(null);
  beforeAll(async () => {
    root = await bigBundle(10_000);
    // The first pass parses every note once: the summaries are then known.
    const fs = new BundleFileSystem(root);
    const bundles = await loadBundleMap(fs);
    const first = await regenerateBundleIndexes(fs, bundles, ["gross"], {
      git: new SystemGit(root),
      store,
    });
    for (const w of first) await writeFile(join(root, w.path), w.text);
    for (const w of await regenerateReferrerRegisters(fs, bundles, ["gross"], { git: new SystemGit(root), store })) {
      await writeFile(join(root, w.path), w.text);
    }
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "derived");
  }, 120_000);
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("a write that keeps title, description and edges parses its own note only, reads no listing, writes nothing derived", async () => {
    const fs = new BundleFileSystem(root);
    const bundles = await loadBundleMap(fs);
    const g = new SystemGit(root);
    const listing = vi.spyOn(g, "blobsUnder");
    const file = "gross/n04711.md";
    const text = (await fs.readFile(file))!.replace("Text 04711.", "Anderer Text.");
    const before = summaryParses();
    const out = await regenerateDerived(fs, bundles, [file], {
      pending: new Map([[file, text]]),
      onlyPending: true,
      git: g,
      store,
    });
    expect(out).toEqual([]);
    expect(listing).not.toHaveBeenCalled();
    expect(summaryParses() - before).toBeLessThanOrEqual(1);
  });

  it("a new title parses the changed note only, and the index has the new line", async () => {
    const fs = new BundleFileSystem(root);
    const bundles = await loadBundleMap(fs);
    const file = "gross/n04712.md";
    const text = (await fs.readFile(file))!.replace("# Notiz 04712", "# Neuer Titel");
    const before = summaryParses();
    const out = await regenerateDerived(fs, bundles, [file], {
      pending: new Map([[file, text]]),
      onlyPending: true,
      git: new SystemGit(root),
      store,
    });
    expect(summaryParses() - before).toBeLessThanOrEqual(1);
    const index = out.find((w) => w.path === "gross/index.md");
    expect(index?.text).toContain("* [Neuer Titel](n04712.md) - Notiz 04712.");
    expect(index?.text.split("\n").filter((l) => l.startsWith("* ["))).toHaveLength(10_000);
  });

  it("a note changed past taflux and committed gets a new summary", async () => {
    const file = join(root, "gross", "n00001.md");
    await writeFile(file, (await readFile(file, "utf8")).replace("# Notiz 00001", "# Von Hand"));
    git(root, "commit", "-q", "-am", "by hand");
    const fs = new BundleFileSystem(root);
    const bundles = await loadBundleMap(fs);
    const before = summaryParses();
    const [index] = await regenerateBundleIndexes(fs, bundles, ["gross"], {
      git: new SystemGit(root),
      store,
    });
    expect(summaryParses() - before).toBe(1);
    expect(index?.text).toContain("* [Von Hand](n00001.md)");
  });
});
