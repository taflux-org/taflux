#!/usr/bin/env node
import { execFile } from "node:child_process";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";

import {
  exportBundleForSpace,
  resolveTrustSpace,
  type SourceNote,
} from "@taflux/knowledge-store";

import { BundleFileSystem } from "../fs-adapter.js";
import { isKnowledgePath, sidecarPathOf } from "../bundle-registry.js";
import { loadTrustSpaces } from "../operations.js";

const run = promisify(execFile);

/**
 * `taflux-export-space` — write the working tree a second instance may hold.
 *
 *   taflux-export-space --space cloud --out ../bundle-cloud
 *
 * A CLI and not an MCP tool, for the same reason `taflux-export` is one: this
 * is a build artifact, computed and handed over, never committed back. It also
 * has no business on the write path, where every operation ends in a commit.
 *
 * WHAT THIS IS FOR. The separated indexes protect what a TOOL can reach; they
 * say nothing about what is on the disk. An endpoint in a filtering space that
 * mounts the full tree has the secret text in its filesystem, and only the
 * absence of a reading tool keeps it there — a rule, and the wrong kind. Two
 * instances are not genuinely separated until the open one can be handed a tree
 * that never held the closed content. That tree is what this writes.
 *
 * THE GIT DECISION. The output is a FRESH repository with one commit. Copying
 * `.git` would ship every earlier revision of every removed section, and it
 * would do so invisibly, because the working tree would look perfectly correct.
 * The cost is real and is not hidden: the export has no history, so it is a
 * snapshot rather than a repository somebody can work in. That is the right
 * trade for a tree whose whole purpose is to hold less than the original.
 */

interface Args {
  space: string;
  out: string;
  force: boolean;
  dryRun: boolean;
}

function parseArgs(argv: string[]): Args | string {
  let space = "";
  let out = "";
  let force = false;
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--space") space = argv[++i] ?? "";
    else if (a === "--out") out = argv[++i] ?? "";
    else if (a === "--force") force = true;
    else if (a === "--dry-run") dryRun = true;
    else return `unknown argument: ${a}`;
  }
  if (!space) return "missing --space";
  if (!out && !dryRun) return "missing --out";
  return { space, out, force, dryRun };
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  const parsed = parseArgs(argv);
  if (typeof parsed === "string") {
    console.error(
      `${parsed}\n\n` +
        `usage: taflux-export-space --space <name> --out <dir> [--force] [--dry-run]\n` +
        `       TAFLUX_BUNDLE_ROOT must point at the source bundle.`,
    );
    return 2;
  }

  const root = process.env["TAFLUX_BUNDLE_ROOT"];
  if (!root) {
    console.error("TAFLUX_BUNDLE_ROOT is not set");
    return 2;
  }
  const fs = new BundleFileSystem(root);

  const policy = await loadTrustSpaces(fs);
  const space = resolveTrustSpace(policy, parsed.space);
  // `resolveTrustSpace` is fail-closed: an unknown name yields the MOST CLOSED
  // space. That is right for a server and wrong here — silently exporting the
  // full tree because of a typo is the one outcome this command must never
  // have. So the name is checked for real.
  if (space.name !== parsed.space) {
    console.error(
      `unknown trust space "${parsed.space}". Known: ` +
        policy.spaces.map((s) => s.name).join(", "),
    );
    return 2;
  }

  // Read every governed note.
  const notes: SourceNote[] = [];
  for (const rel of await fs.listFiles(".")) {
    if (!isKnowledgePath(rel)) continue;
    const markdown = await fs.readFile(rel);
    if (markdown === null) continue;
    notes.push({
      file: rel,
      markdown,
      sidecar: await fs.readFile(sidecarPathOf(rel)),
    });
  }

  const result = exportBundleForSpace(notes, space);

  console.error(
    `space "${space.name}": ${result.notes.length} notes kept, ` +
      `${result.omittedNotes.length} omitted, ` +
      `${result.removedSections} sections removed, ` +
      `${result.removedRelations} relations dropped`,
  );
  for (const w of result.warnings) console.error(`  warning: ${w}`);
  for (const o of result.omittedNotes) {
    console.error(`  omitted: ${o.file} (${o.reason})`);
  }

  if (parsed.dryRun) return 0;

  const outDir = resolve(parsed.out);
  // Refuse a non-empty directory unless told otherwise. Writing a filtered tree
  // OVER an unfiltered one would leave the removed files sitting there, and the
  // result would look exactly like a correct export.
  let existing: string[] = [];
  try {
    existing = await readdir(outDir);
  } catch {
    existing = [];
  }
  if (existing.length > 0 && !parsed.force) {
    console.error(
      `${outDir} is not empty. Refusing: leftover files from an earlier tree ` +
        `would survive the export and be indistinguishable from exported ones. ` +
        `Use an empty directory, or --force if you are certain.`,
    );
    return 1;
  }

  await mkdir(outDir, { recursive: true });
  for (const note of result.notes) {
    const target = join(outDir, note.file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, note.markdown, "utf8");
    if (note.sidecar !== null) {
      await writeFile(join(outDir, sidecarPathOf(note.file)), note.sidecar, "utf8");
    }
  }

  // Non-knowledge files the second instance needs to work at all: the space
  // policy, the vocabulary, the manifest. Copied verbatim — they are curation
  // and configuration, not governed sections, and none of them carries prose.
  //
  // `schema/trust-spaces.md` travels ON PURPOSE. The exported instance must be
  // able to resolve its own space, and the policy names ceilings, not content.
  for (const rel of [".taflux.yaml", "schema/vocabulary.md", "schema/trust-spaces.md", "index.md"]) {
    const text = await fs.readFile(rel);
    if (text === null) continue;
    await mkdir(dirname(join(outDir, rel)), { recursive: true });
    await writeFile(join(outDir, rel), text, "utf8");
  }

  await writeFile(
    join(outDir, ".gitignore"),
    "# taflux operations log — not knowledge, never versioned\n.taflux/\n",
    "utf8",
  );

  // A FRESH repository. See the header: carrying `.git` would ship every
  // earlier revision of every removed section, invisibly.
  await run("git", ["-C", outDir, "init", "-q"]);
  await run("git", ["-C", outDir, "add", "-A"]);
  await run("git", [
    "-C", outDir,
    "-c", "user.name=taflux-export",
    "-c", "user.email=export@taflux.invalid",
    "commit", "-q",
    "-m", `Export for trust space "${space.name}"`,
  ]);

  console.error(`written to ${outDir} (fresh repository, one commit, no history)`);
  return 0;
}

const isMain = process.argv[1] !== undefined && process.argv[1].includes("export-space");
if (isMain) {
  main().then(
    (code) => process.exit(code),
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    },
  );
}
