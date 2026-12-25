#!/usr/bin/env node
import { resolve } from "node:path";

import {
  composeHeader,
  deleteSection,
  generatedFor,
  getSectionState,
  listSections,
  type NoteState,
  noteStateOf,
  nowIso,
  type ParsedDocument,
  parseDocument,
  parseRepoConfig,
  QUARANTINE_EXPIRY_DAYS_DEFAULT,
  REPO_CONFIG_PATH,
  runCommitGate,
  serializeDocument,
  unaddressedSections,
  withHeader,
} from "@taflux/knowledge-store";
import { FileAuditLog } from "../audit.js";
import { isKnowledgePath, loadBundleMap } from "../bundle-registry.js";
import { BundleFileSystem } from "../fs-adapter.js";
import { SystemGit } from "../git-adapter.js";
import { indexerClientFromEnv } from "../indexer/client.js";
import { commitOrRollback, loadVocabulary, snapshotPaths } from "../operations/write-path.js";
import { WriteBusyError, writeLockFor } from "../write-lock.js";

/**
 * `taflux-expire-quarantine`: deletes blind-written sections that stayed in
 * quarantine past the expiry window (E5-a §3.5, decision §4.3).
 *
 * Unlike proposed changes, which must never vanish unanswered, quarantined text
 * was never requested nor reachable. Without expiry, an autonomous blind writer
 * would fill the quarantine indefinitely; git history keeps deleted text.
 *
 * A CLI rather than an MCP tool, like taflux-migrate: it confirms nothing, it
 * only removes, and the commit names `process:quarantine-expiry-<date>`.
 *
 * The window is `quarantine_expiry_days` in schema/repo.md (default
 * QUARANTINE_EXPIRY_DAYS_DEFAULT), overridable with `--older-than <days>`.
 * Every quarantined section carries `quarantine.at` (the gate requires it),
 * so there is no undated case any more.
 *
 *   taflux-expire-quarantine --root .
 *   taflux-expire-quarantine --root . --older-than 7
 *   taflux-expire-quarantine --root . --dry-run
 *
 * Only `--commit` deletes; otherwise the run just reports.
 */

interface Args {
  root: string;
  olderThanDays?: number;
  commit: boolean;
  dryRun: boolean;
}

function parseArgs(argv: string[]): Args | null {
  const out: Partial<Args> = {
    root: process.cwd(),
    commit: false,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--root") out.root = argv[++i];
    else if (a === "--older-than") {
      const n = Number(argv[++i]);
      if (!Number.isFinite(n) || n <= 0) return null;
      out.olderThanDays = Math.floor(n);
    } else if (a === "--commit") out.commit = true;
    else if (a === "--dry-run") out.dryRun = true;
    else if (a === "-h" || a === "--help") return null;
    else return null;
  }
  return out as Args;
}

function usage(): void {
  process.stderr.write(
    `taflux-expire-quarantine — delete sections past the quarantine window\n\n` +
      `  --older-than <days>  window override; default from ${REPO_CONFIG_PATH} ` +
      `(quarantine_expiry_days), else ${QUARANTINE_EXPIRY_DAYS_DEFAULT}\n` +
      `  --root <dir>         repository root (default: cwd)\n` +
      `  --commit             actually delete and commit (default: report only)\n` +
      `  --dry-run            report only, never write (wins over --commit)\n`,
  );
}

interface Doomed {
  file: string;
  section: string;
  quarantined_by?: string;
  quarantined_at?: string;
  ageDays?: number;
}

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv);
  if (!args) {
    usage();
    return 2;
  }
  const root = resolve(args.root);
  if (!args.commit || args.dryRun) return expire(args, root);
  // The run reads every note, decides what to delete and rewrites the
  // files. The agent and editor servers may write the same repository
  // meanwhile, so the whole run — reading included — holds the write lock;
  // otherwise it could rewrite a note from a text another write had just
  // replaced, and drop that write.
  try {
    return await writeLockFor(root).run(() => expire(args, root));
  } catch (err) {
    if (err instanceof WriteBusyError) {
      process.stderr.write(`${err.message}\n`);
      return 1;
    }
    throw err;
  }
}

async function expire(args: NonNullable<ReturnType<typeof parseArgs>>, root: string): Promise<number> {
  const fs = new BundleFileSystem(root);

  const repo = parseRepoConfig(await fs.readFile(REPO_CONFIG_PATH));
  const windowDays = args.olderThanDays ?? repo.quarantine_expiry_days ?? QUARANTINE_EXPIRY_DAYS_DEFAULT;
  const now = Date.now();
  const cutoffMs = windowDays * 24 * 60 * 60 * 1000;
  const stamp = new Date().toISOString().slice(0, 10);

  const doomed: Doomed[] = [];
  // Expired, but in a file that also holds id-less text: left alone.
  const blocked: Doomed[] = [];
  const undated: Doomed[] = [];
  // Changes per file, so a file with several expired sections is rewritten
  // once.
  const edits = new Map<string, { doc: ParsedDocument; note: NoteState; previous: NoteState }>();

  for (const rel of await fs.listFiles(".")) {
    if (!isKnowledgePath(rel)) continue;
    const md = await fs.readFile(rel);
    if (md === null) continue;
    // Not normalised: normalizeIds would silently assign ids to hand-added
    // sections. Files with id-less text are reported instead of pruned.
    const doc = parseDocument(md);
    const foreign = unaddressedSections(doc).length;
    const note = noteStateOf(doc);

    for (const section of listSections(doc)) {
      const q = getSectionState(note, section.id)?.quarantine;
      if (!q) continue;
      const ageMs = now - Date.parse(q.at);
      if (Number.isNaN(ageMs)) {
        undated.push({ file: rel, section: section.id, quarantined_by: q.by });
        continue;
      }
      if (ageMs < cutoffMs) continue;

      doomed.push({
        file: rel,
        section: section.id,
        quarantined_by: q.by,
        quarantined_at: q.at,
        ageDays: Math.floor(ageMs / (24 * 60 * 60 * 1000)),
      });

      if (foreign > 0) {
        blocked.push({ file: rel, section: section.id });
        continue;
      }
      const cur = edits.get(rel) ?? { doc, note, previous: note };
      const next = deleteSection(cur.doc, cur.note, section.id);
      edits.set(rel, {
        doc: next.doc,
        note: next.note,
        previous: cur.previous,
      });
    }
  }

  process.stdout.write(
    `${args.commit && !args.dryRun ? "Deleting" : "Would delete"} ` +
      `${doomed.length} quarantined section(s) older than ${windowDays} day(s).\n`,
  );
  for (const d of doomed.slice(0, 40)) {
    process.stdout.write(
      `  ${d.file}#${d.section}` +
        (d.quarantined_by ? ` (${d.quarantined_by})` : "") +
        (d.ageDays !== undefined ? ` · ${d.ageDays}d old` : "") +
        `\n`,
    );
  }
  if (doomed.length > 40) {
    process.stdout.write(`  … and ${doomed.length - 40} more\n`);
  }
  if (blocked.length > 0) {
    process.stdout.write(
      `\n  ${blocked.length} expired section(s) sit in a file that also holds ` +
        `text without a stored id (written outside taflux). Rewriting the file would ` +
        `give that text an id on the side, so it is left untouched — take the text ` +
        `in with adopt_unaddressed_sections or remove it, then run again:\n`,
    );
    for (const b of blocked.slice(0, 20)) {
      process.stdout.write(`    ${b.file}#${b.section}\n`);
    }
  }
  if (undated.length > 0) {
    process.stdout.write(
      `\n  ${undated.length} quarantined section(s) have an unreadable ` +
        `quarantine.at. Left untouched — free, confirm, or discard them in ` +
        `the editor:\n`,
    );
    for (const u of undated.slice(0, 20)) {
      process.stdout.write(`    ${u.file}#${u.section}\n`);
    }
  }

  if (!args.commit || args.dryRun) {
    process.stdout.write(
      `\n${args.dryRun ? "Dry run" : "Report only"}: nothing written. ` +
        `Re-run with --commit to delete the ${doomed.length} section(s) above.\n`,
    );
    return 0;
  }
  if (edits.size === 0) {
    process.stdout.write(`\nNothing to delete.\n`);
    return 0;
  }

  const name = process.env.TAFLUX_GIT_AUTHOR_NAME;
  const email = process.env.TAFLUX_GIT_AUTHOR_EMAIL;
  if (!name || !email) {
    process.stderr.write(
      `changes computed but not committed: set TAFLUX_GIT_AUTHOR_NAME and ` +
        `TAFLUX_GIT_AUTHOR_EMAIL to record the expiry commit.\n`,
    );
    return 2;
  }

  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  const by = `process:quarantine-expiry-${stamp}`;
  // All files pass the gate before the first one is written. Gated and
  // written in turn, a file refused by the gate would leave the files
  // before it rewritten on disk and uncommitted.
  const rewrites: { path: string; text: string }[] = [];
  for (const [rel, edit] of edits) {
    // ADR 0095: a new `generated` only where the run changes the text.
    const stored = await fs.readFile(rel);
    const generated = generatedFor(stored === null ? null : parseDocument(stored), edit.doc, { by, at: nowIso() });
    const finalDoc = withHeader(edit.doc, composeHeader(edit.doc, edit.note, vocab, generated));
    // Every file the run rewrites passes the gate, like every other write.
    runCommitGate(rel, finalDoc, vocab, {
      bundles,
      previous: edit.previous,
      authorship: { actor: "agent", internalRun: true },
    });
    rewrites.push({ path: rel, text: serializeDocument(finalDoc) });
  }

  // One commit or nothing, like every tool write: a failed commit puts the
  // previous texts back. Before, a failed commit left the rewritten notes
  // on disk without a commit, and the servers delivered them as current
  // while git held the old text. The snapshot is taken inside the write
  // lock (see `main`), so it is the text no other write is changing.
  const touched = rewrites.map((r) => r.path);
  const snap = await snapshotPaths(fs, touched);
  for (const r of rewrites) await fs.writeFile(r.path, r.text);

  // Announced to the index service like every other commit.
  const indexer = indexerClientFromEnv();
  const git = new SystemGit(root, indexer ? { onCommit: (sha) => indexer.changed(sha) } : {});
  const commit = await commitOrRollback(
    fs,
    git,
    touched,
    `taflux: quarantine expiry (process:quarantine-expiry-${stamp})\n\n` +
      `Deleted ${doomed.length} quarantined section(s) older than ${windowDays} ` +
      `day(s). Blind-written text that no human reviewed in time; git history ` +
      `retains it.`,
    { name, email },
    snap,
  );

  // §3.6: one "expire" line per deleted section. Best-effort: a log failure
  // must not fail a run that already committed.
  const audit = new FileAuditLog(root);
  for (const d of doomed) {
    await audit.append({
      kind: "quarantine",
      at: new Date().toISOString(),
      transition: "expire",
      file: d.file,
      section_id: d.section,
      ...(d.quarantined_by ? { client: d.quarantined_by } : {}),
      by,
    });
  }

  process.stdout.write(`\nCommitted ${commit}.\n`);
  return 0;
}

// Start only when run directly, not when imported by tests.
const invoked = process.argv[1] ?? "";
if (invoked.includes("taflux-expire-quarantine") || invoked.endsWith("expire-quarantine.js")) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
      process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`);
      process.exit(1);
    },
  );
}
