import {
  REPO_CONFIG_PATH,
  STALENESS_LIST_DAYS_DEFAULT,
  TafluxError,
  WriteRuleError,
  parseRepoConfig,
  readableBundlesFor,
  serializeRepoConfig,
  termForRole,
  type Actor,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
  type Person,
  type Principal,
  type Vocabulary,
} from "@taflux/knowledge-store";
import { loadBundleMap } from "../bundle-registry.js";
import type { Directory } from "../directory.js";
import type {
  StalenessEntry,
  StalenessLine,
  StalenessLogPort,
  StalenessSettlement,
} from "../staleness-log.js";

/**
 * The list «recently created and maybe outdated» (ADR 0080): the
 * proposals the staleness search kept after a person created a section
 * (ADR 0079), as long as nobody decided on them and for at most
 * `staleness_list_days` (schema/repo.md, default 30).
 *
 * Who sees a proposal: whoever may confirm the older section, who decides
 * whether it is outdated, and whoever created the new one; each only when
 * she may read both. A proposal names a section's id and title: never
 * beyond the reader's circle.
 */

export interface StalenessItemEnd {
  file: string;
  section_id: string;
  title: string;
}

export interface StalenessItem {
  /** The section created. */
  new: StalenessItemEnd;
  /** The older section that may be outdated by it. */
  older: StalenessItemEnd;
  at: string;
  /** The asker created the new section. */
  mine: boolean;
  /** The asker may confirm the older section. */
  may_decide: boolean;
}

export interface StalenessListResult {
  days: number;
  items: StalenessItem[];
  /**
   * The relation with the role supersedes, for «Mark as superseded»
   * (the new section supersedes the older); null when the vocabulary
   * names none or several.
   */
  rel: string | null;
}

export interface StalenessDeps {
  fs: FileSystemPort;
  directory?: Directory;
  who: Person | Principal;
  person?: Person;
  vocab?: Vocabulary;
  log?: StalenessLogPort;
}

const DAY = 86_400_000;

function unavailable(): TafluxError {
  return new TafluxError(
    "directory_unavailable",
    "The directory is not ready (no pass of the index service yet, or " +
      "its database is not reachable). Nothing was read; ask again later.",
    { reason: "directory_unavailable" },
  );
}

/** The new section's id from `similar_to` (`file#section_id`). */
function newIdOf(entry: StalenessEntry): string {
  return entry.similar_to.slice(entry.similar_to.lastIndexOf("#") + 1);
}

const keyOf = (newId: string, older: string): string => `${newId}|${older}`;

export async function stalenessDaysOf(fs: FileSystemPort): Promise<number> {
  return (
    parseRepoConfig(await fs.readFile(REPO_CONFIG_PATH)).staleness_list_days ??
    STALENESS_LIST_DAYS_DEFAULT
  );
}

export async function listStalenessOp(
  deps: StalenessDeps,
  now: Date = new Date(),
): Promise<StalenessListResult> {
  const days = await stalenessDaysOf(deps.fs);
  const rel = deps.vocab ? (termForRole(deps.vocab, "supersedes") ?? null) : null;
  const since = new Date(now.getTime() - days * DAY).toISOString();
  const lines: StalenessLine[] = deps.log?.read ? await deps.log.read(since) : [];
  const settled = new Set<string>();
  const open = new Map<string, StalenessEntry>();
  for (const l of lines) {
    if ("kind" in l && l.kind === "settled") {
      settled.add(keyOf(l.section_id, l.candidate_section_id));
      continue;
    }
    const e = l as StalenessEntry;
    if (e.at < since) continue;
    open.set(keyOf(newIdOf(e), e.candidate_section_id), e);
  }
  for (const k of settled) open.delete(k);
  if (open.size === 0) return { days, items: [], rel };

  const lists = await deps.directory?.lists?.();
  if (!lists) throw unavailable();
  const map = await loadBundleMap(deps.fs);
  const readable = [...readableBundlesFor(map, deps.who).ids, ""];
  const ids = new Set<string>();
  for (const e of open.values()) {
    ids.add(newIdOf(e));
    ids.add(e.candidate_section_id);
  }
  // Only sections the asker may read come back: a proposal with an end
  // she may not read, or one since deleted, is not shown to her.
  const where = new Map<string, StalenessItemEnd>();
  for (const r of await lists.store.locate([...ids], readable)) {
    where.set(r.section_id, { file: r.path, section_id: r.section_id, title: r.title });
  }
  const items: StalenessItem[] = [];
  for (const e of open.values()) {
    const created = where.get(newIdOf(e));
    const older = where.get(e.candidate_section_id);
    if (!created || !older) continue;
    const mine = deps.person !== undefined && e.by === deps.person.id;
    const holder = map.bundlePathOf(older.file);
    const mayDecide =
      deps.person === undefined ||
      (holder !== null && map.personHasRole(holder, "confirmer", deps.person));
    if (!mine && !mayDecide) continue;
    items.push({ new: created, older, at: e.at, mine, may_decide: mayDecide });
  }
  items.sort((a, b) => b.at.localeCompare(a.at));
  return { days, items, rel };
}

/**
 * «Not outdated» or «superseded» (the caller set the edge with
 * set_relation first): the proposal leaves the list for everyone. Only
 * for someone who sees it in her list.
 */
export async function settleStalenessOp(
  deps: StalenessDeps,
  args: {
    section_id: string;
    candidate_section_id: string;
    outcome: "dismissed" | "superseded";
  },
): Promise<{ settled: true }> {
  const list = await listStalenessOp(deps);
  const item = list.items.find(
    (i) =>
      i.new.section_id === args.section_id &&
      i.older.section_id === args.candidate_section_id,
  );
  if (!item) {
    throw new WriteRuleError(
      `no open proposal "${args.section_id}" → "${args.candidate_section_id}" ` +
        `in your list: decided already, expired, or not yours to see`,
      { reason: "staleness_not_open" },
    );
  }
  if (!deps.log) {
    throw new WriteRuleError("this endpoint keeps no staleness proposals", {
      reason: "staleness_not_open",
    });
  }
  const line: StalenessSettlement = {
    kind: "settled",
    at: new Date().toISOString(),
    section_id: args.section_id,
    candidate_section_id: args.candidate_section_id,
    outcome: args.outcome,
    by: deps.person?.id ?? String(deps.who),
  };
  await deps.log.append(line);
  return { settled: true };
}

/** Sets `staleness_list_days` in schema/repo.md, as a commit. Admins. */
export async function setStalenessDaysOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  actor: Actor,
  days: number,
): Promise<{ days: number; commit: string | null }> {
  if (actor !== "human") {
    throw new WriteRuleError("only a person changes this setting", {
      reason: "staleness_days_invalid",
    });
  }
  if (!(Number.isInteger(days) && days >= 1 && days <= 365)) {
    throw new WriteRuleError("staleness_list_days must be a whole number 1–365", {
      reason: "staleness_days_invalid",
    });
  }
  const previous = await fs.readFile(REPO_CONFIG_PATH);
  const text = serializeRepoConfig(
    { ...parseRepoConfig(previous), staleness_list_days: days },
    previous,
  );
  let commit: string | null = null;
  if (text !== previous) {
    await fs.writeFile(REPO_CONFIG_PATH, text);
    commit = await git.commit([REPO_CONFIG_PATH], "taflux: set_staleness_list_days", author);
  }
  return { days, commit };
}
