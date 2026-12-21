import {
  type Actor,
  canonicalizeTerm,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
  type IndexPort,
  setTermFieldInVocabularyMarkdown,
  TafluxError,
  type Vocabulary,
  WriteRuleError,
} from "@taflux/knowledge-store";
import { reviewCycleOp } from "./runs.js";
import { loadVocabulary, SCHEMA_VOCAB_PATH } from "./write-path.js";

/**
 * The review interval of each type (ADR 0081): `default_review_interval`
 * in the vocabulary, after which a confirmed section of that type is
 * overdue. A number and a unit, D days, W weeks, M months, Y years
 * («9M», «6W», «60D», «1Y»); empty: never overdue by its type. A file's or
 * a section's own interval still comes first.
 */
export interface IntervalChange {
  type: string;
  interval: string;
}

export interface SetIntervalsResult {
  /** Sections that are overdue with the new intervals and were not before. */
  overdue_now: number;
  /** The commit; null in a dry run or when nothing changed. */
  commit: string | null;
}

const INTERVAL = /^([1-9]\d*)\s*([DWMY])$/i;

/** The stored form: «9M», upper case, no space; "" for none. */
export function normalizeInterval(raw: string): string | null {
  const v = raw.trim();
  if (v === "") return "";
  const m = INTERVAL.exec(v);
  // biome-ignore lint/style/noNonNullAssertion: group 2 of INTERVAL is not optional, so a match always has it.
  return m ? `${m[1]}${m[2]!.toUpperCase()}` : null;
}

/** The keys of the overdue sections, as a run of the cycle would find them. */
async function overdueWith(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  vocab: Vocabulary,
): Promise<Set<string>> {
  const r = await reviewCycleOp(fs, git, author, index, {
    cap: Number.MAX_SAFE_INTEGER,
    dry_run: true,
    vocab,
  });
  return new Set(r.due.map((d) => `${d.file}#${d.section_id}`));
}

export async function setReviewIntervalsOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  actor: Actor,
  args: { changes: IntervalChange[]; dry_run?: boolean },
): Promise<SetIntervalsResult> {
  if (actor !== "human") {
    throw new WriteRuleError("the curated vocabulary is human-only", {
      reason: "vocab_human_only",
    });
  }
  const vocab = await loadVocabulary(fs);
  const changes: { type: string; interval: string }[] = [];
  for (const c of args.changes) {
    const type = canonicalizeTerm(vocab, "type", c.type);
    if (!type || !vocab.types.has(type)) {
      throw new WriteRuleError(`"${c.type}" is not a curated type`, {
        reason: "term_unknown",
        params: { term: String(c.type), kind: "type" },
      });
    }
    const interval = normalizeInterval(c.interval);
    if (interval === null) {
      throw new WriteRuleError(
        `"${c.interval}" is no review interval: a number and D, W, M or Y, ` +
          `for example 9M, 6W, 60D, 1Y; empty for none`,
        { reason: "review_interval_invalid", params: { interval: String(c.interval) } },
      );
    }
    changes.push({ type, interval });
  }
  const next: Vocabulary = { ...vocab, types: new Map(vocab.types) };
  for (const c of changes) {
    // biome-ignore lint/style/noNonNullAssertion: each change's type was checked to be in vocab.types, and next.types is a copy of it.
    const entry = { ...next.types.get(c.type)! };
    if (c.interval === "") delete entry.default_review_interval;
    else entry.default_review_interval = c.interval;
    next.types.set(c.type, entry);
  }
  const before = await overdueWith(fs, git, author, index, vocab);
  const after = await overdueWith(fs, git, author, index, next);
  const overdueNow = [...after].filter((k) => !before.has(k)).length;
  if (args.dry_run) return { overdue_now: overdueNow, commit: null };

  const current = await fs.readFile(SCHEMA_VOCAB_PATH);
  if (current === null) {
    throw new TafluxError("not_found", `no ${SCHEMA_VOCAB_PATH} to edit`, {
      reason: "vocab_file_missing",
      params: { file: SCHEMA_VOCAB_PATH },
    });
  }
  let text = current;
  for (const c of changes) {
    text = setTermFieldInVocabularyMarkdown(
      text,
      "type",
      c.type,
      "default_review_interval",
      c.interval === "" ? null : c.interval,
    );
  }
  if (text === current) return { overdue_now: overdueNow, commit: null };
  await fs.writeFile(SCHEMA_VOCAB_PATH, text);
  const commit = await git.commit(
    [SCHEMA_VOCAB_PATH],
    `taflux: set review intervals (${changes.map((c) => `${c.type} ${c.interval || "none"}`).join(", ")})`,
    author,
  );
  return { overdue_now: overdueNow, commit };
}
