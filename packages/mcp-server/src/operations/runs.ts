import {
  appendProcessVerification,
  type DueBundle,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
  getSection,
  getSectionState,
  type IndexPort,
  type NoteState,
  normalizeIds,
  noteStateOf,
  nowIso,
  type ParsedDocument,
  parseDocument,
  type ReopenReason,
  reopenSection,
  SectionNotFoundError,
  type SourceEntry,
  selectDue,
  upsertSectionState,
  type Vocabulary,
  WriteRuleError,
} from "@taflux/knowledge-store";
import { loadBundleMap } from "../bundle-registry.js";
import { directoryOf } from "../directory.js";
import { isKnowledgeFile, parseForWrite } from "./notes.js";
import { withUniqueIds } from "./unique-ids.js";
import { finalizeWrite, loadVocabulary } from "./write-path.js";

/**
 * Internal runs (entwurf §3.2, §4: "interne Läufe"). None of them is an MCP
 * tool: they are started by the operator (CLI, schedule) or by `taflux demo`,
 * never by a request, and they write with `internalRun` set, which is what
 * lets the gate accept `process:` entries from them and nothing else.
 *
 *  - `processVerifyOp`: an internal run vouches for the current text
 *    (`process:<id>`), e.g. renewal (M6) or a machine check — OKF reads it as
 *    machine-confirmed;
 *  - `reviewCycleOp`: the rolling cycle reopens overdue sections, at most
 *    `cap` per run;
 *  - `reopenOp`: the source watcher, a cascade or a staleness hint reopens one
 *    section with its reason;
 *  - `attachSourceOp`: a research run records where text came from (a
 *    `sources` entry with `taflux.researched_at` / `query`).
 *
 * The actor of every run is `agent` for the transition rules (two actor
 * columns, docs/arbeitsweise.md#tfx-4f13e81); the `process:` name goes to
 * `generated.by`.
 */

async function loadNote(fs: FileSystemPort, file: string): Promise<{ doc: ParsedDocument; note: NoteState }> {
  const md = await fs.readFile(file);
  if (md === null) throw new SectionNotFoundError(file, "", []);
  const { doc } = await withUniqueIds(fs, (ids) => normalizeIds(parseForWrite(md, file), file, ids));
  return { doc, note: noteStateOf(doc) };
}

async function commitRun(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  _index: IndexPort | undefined,
  file: string,
  doc: ParsedDocument,
  previous: NoteState,
  next: NoteState,
  by: string,
  message: string,
): Promise<string> {
  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  const { commit } = await finalizeWrite(fs, git, author, vocab, file, doc, next, message, [], bundles, {
    actor: "agent",
    previous,
    internalRun: true,
    generatedBy: by,
  });
  return commit;
}

/** An internal run vouches for the current text of one section. */
export async function processVerifyOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  args: { file: string; section_id: string; by: string },
): Promise<{ commit: string }> {
  const { doc, note } = await loadNote(fs, args.file);
  const section = getSection(doc, args.section_id);
  if (!section) throw new SectionNotFoundError(args.file, args.section_id, []);
  const next = appendProcessVerification(note, args.section_id, {
    by: args.by,
    at: nowIso(),
    body: section.body,
  });
  return {
    commit: await commitRun(
      fs,
      git,
      author,
      index,
      args.file,
      doc,
      note,
      next,
      args.by,
      `taflux: ${args.by} verifies ${args.file}#${args.section_id}`,
    ),
  };
}

/** Reopens one section (source watcher, cascade, hint). */
export async function reopenOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  args: {
    file: string;
    section_id: string;
    reason: ReopenReason;
    by: string;
  },
): Promise<{ commit?: string; reopened: boolean }> {
  const { doc, note } = await loadNote(fs, args.file);
  const section = getSection(doc, args.section_id);
  if (!section) throw new SectionNotFoundError(args.file, args.section_id, []);
  const { note: next, reopened } = reopenSection(note, args.section_id, {
    at: nowIso(),
    reason: args.reason,
    body: section.body,
  });
  if (!reopened) return { reopened: false };
  const commit = await commitRun(
    fs,
    git,
    author,
    index,
    args.file,
    doc,
    note,
    next,
    args.by,
    `taflux: reopen ${args.file}#${args.section_id} (${args.reason})`,
  );
  return { commit, reopened: true };
}

export interface ReviewCycleResult {
  /** Overdue sections found (oldest first). */
  due: { file: string; section_id: string; stale_after: string }[];
  /** Those reopened in this run (or, with `dry_run`, that would be). */
  reopened: { file: string; section_id: string }[];
  /** Per bundle: open cycle backlog, overdue, reopened now (`DueBundle`). */
  bundles: DueBundle[];
  commits: string[];
}

/**
 * The rolling review cycle: reopens overdue sections, oldest `stale_after`
 * first, one commit per file, so that each bundle holds at most `cap`
 * sections the cycle reopened and nobody has confirmed since (`selectDue`;
 * before, `cap` was the number per run). The rest stay
 * confirmed and export a `stale_after` in the past until a later run picks
 * them. With `dry_run` nothing is written: the result says what a run would
 * reopen now.
 */
export async function reviewCycleOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  args: {
    cap: number;
    by?: string;
    dry_run?: boolean;
    /**
     * Another vocabulary than the stored one, for a dry run only: what a
     * changed review interval would make overdue (ADR 0081).
     */
    vocab?: Vocabulary;
  },
): Promise<ReviewCycleResult> {
  if (args.vocab && !args.dry_run) {
    throw new Error("reviewCycleOp: a vocabulary of its own only in a dry run");
  }
  const vocab = args.vocab ?? (await loadVocabulary(fs));
  const bundleMap = await loadBundleMap(fs);
  const notes: { file: string; doc: ParsedDocument; note: NoteState }[] = [];
  // Only the files that can hold an overdue or a cycle-reopened section,
  // named by the directory, plus every file changed since its marker;
  // without a usable directory every file. `selectDue` decides on what is
  // read, so the result is the same: the directory names a superset
  // (`dueCandidatePaths`). Reading and parsing every file would hold the
  // write lock that long (the caller holds it for the whole run).
  const all = [...bundleMap.all().map((b) => b.bundle_id), ""];
  const now = nowIso();
  const directory = directoryOf(fs);
  const named = directory
    ? await directory.narrow(async (store) =>
        store.dueCandidatePaths(
          all,
          dueCutoff(now, [
            ...(await store.ownReviewIntervals(all)),
            ...[...vocab.types.values()].flatMap((t) => (t.default_review_interval ? [t.default_review_interval] : [])),
          ]),
        ),
      )
    : undefined;
  for (const rel of (named ?? (await fs.listFiles("."))).sort()) {
    if (!isKnowledgeFile(rel)) continue;
    const md = await fs.readFile(rel);
    if (md === null) continue;
    const doc = parseDocument(md);
    notes.push({ file: rel, doc, note: noteStateOf(doc) });
  }
  const { due, selected, bundles } = selectDue(
    notes,
    now,
    args.cap,
    vocab,
    (file) => bundleMap.bundlePathOf(file) ?? "",
  );
  const result = {
    due: due.map((d) => ({
      file: d.file,
      section_id: d.id,
      stale_after: d.stale_after,
    })),
    reopened: selected.map((d) => ({ file: d.file, section_id: d.id })),
    bundles,
  };
  if (args.dry_run) return { ...result, commits: [] };
  const by = args.by ?? "process:taflux-review-cycle";
  const commits: string[] = [];
  const byFile = new Map<string, string[]>();
  for (const s of selected) {
    byFile.set(s.file, [...(byFile.get(s.file) ?? []), s.id]);
  }
  for (const [file, ids] of [...byFile.entries()].sort()) {
    const { doc, note } = await loadNote(fs, file);
    let next = note;
    const at = nowIso();
    for (const id of ids) {
      next = reopenSection(next, id, {
        at,
        reason: "interval",
        body: getSection(doc, id)?.body ?? "",
      }).note;
    }
    commits.push(
      await commitRun(
        fs,
        git,
        author,
        index,
        file,
        doc,
        note,
        next,
        by,
        `taflux: review cycle reopens ${ids.length} section(s) in ${file}`,
      ),
    );
  }
  return { ...result, commits };
}

/**
 * The latest confirmation instant at which a section can be overdue at
 * `now` under any of these review intervals (Aufgabe D): `now` minus the
 * shortest of them, counted short (a month as 28 days, a year as 365), and
 * one day more for the rounding of `addInterval` to seconds. Too early
 * only reads a file for nothing; too late would leave an overdue section
 * out. Without a readable interval nothing can be overdue (`addInterval`
 * gives no instant), so the start of time.
 */
export function dueCutoff(now: string, intervals: readonly string[]): string {
  const unitDays: Record<string, number> = { D: 1, W: 7, M: 28, Y: 365 };
  let minDays = Number.POSITIVE_INFINITY;
  for (const i of intervals) {
    const m = /^(\d+)\s*([DWMY])$/i.exec(i.trim());
    // biome-ignore lint/style/noNonNullAssertion: the pattern allows only D, W, M or Y in group 2, and unitDays has each.
    if (m) minDays = Math.min(minDays, Number(m[1]) * unitDays[m[2]!.toUpperCase()]!);
  }
  if (minDays === Number.POSITIVE_INFINITY) return new Date(0).toISOString();
  const ms = new Date(now).getTime() - Math.max(0, minDays - 1) * 86_400_000;
  return new Date(ms).toISOString();
}

/**
 * A research run records a source: a file-level `sources` entry (the URL in
 * `resource`, `researched_at` and `query` under `taflux`) and its id on the
 * sections that rest on it. Text and trust are untouched.
 */
export async function attachSourceOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  args: {
    file: string;
    section_ids: string[];
    source: SourceEntry;
    by: string;
  },
): Promise<{ commit: string }> {
  const { doc, note } = await loadNote(fs, args.file);
  if ((note.sources ?? []).some((s) => s.id === args.source.id)) {
    throw new WriteRuleError(`${args.file} already has a source "${args.source.id}"`, {
      reason: "source_exists",
      params: { file: args.file, source: args.source.id },
    });
  }
  let next: NoteState = {
    ...note,
    sources: [...(note.sources ?? []), args.source],
  };
  for (const id of args.section_ids) {
    const s = getSectionState(next, id);
    if (!s) throw new SectionNotFoundError(args.file, id, []);
    next = upsertSectionState(next, {
      ...s,
      sources: [...new Set([...(s.sources ?? []), args.source.id])],
    });
  }
  return {
    commit: await commitRun(
      fs,
      git,
      author,
      index,
      args.file,
      doc,
      note,
      next,
      args.by,
      `taflux: ${args.by} records source ${args.source.id} on ${args.file}`,
    ),
  };
}
