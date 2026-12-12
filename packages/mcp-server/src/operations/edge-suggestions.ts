import {
  EDGE_SUGGESTIONS_PATH,
  EDGE_SUGGESTION_DEFAULTS,
  EdgeSuggestionPolicyError,
  TafluxError,
  WriteRuleError,
  bundleTakesPart,
  isDerivedRelation,
  parseEdgeSuggestionPolicy,
  readableBundlesFor,
  relationRole,
  serializeEdgeSuggestionPolicy,
  termsOf,
  type Actor,
  type EdgeSuggestionPolicy,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
  type Person,
  type Principal,
  type Vocabulary,
} from "@taflux/knowledge-store";

import { loadBundleMap } from "../bundle-registry.js";
import type { Directory } from "../directory.js";
import {
  openSuggestions,
  type SettledLine,
  type SuggestionLogPort,
} from "../suggester/log.js";

/**
 * The editor's side of the edge suggestions (ADR 0085): the list a person
 * may decide, the decision, and the policy.
 *
 * Check 3, before showing: a suggestion is shown only to whoever may
 * confirm at the section that would own the edge and may read both
 * sections, and, if the policy names groups, belongs to one of them.
 * Both ends are looked up in the directory among the asker's readable
 * bundles; a suggestion with an end she may not read, or one since
 * deleted, is not shown to her.
 */

export interface SuggestionItemEnd {
  file: string;
  section_id: string;
  title: string;
}

export interface SuggestionItem {
  /** The section that would own the edge. */
  from: SuggestionItemEnd;
  to: SuggestionItemEnd;
  rel: string;
  note: string;
  at: string;
}

export interface SuggestionList {
  /** Whether a policy exists (without one nothing is suggested). */
  configured: boolean;
  days: number;
  items: SuggestionItem[];
  /** Per relation type, the decisions within the period. */
  counts: Record<string, { accepted: number; rejected: number }>;
}

export interface SuggestionDeps {
  fs: FileSystemPort;
  directory?: Directory;
  who: Person | Principal;
  person?: Person;
  log?: SuggestionLogPort;
}

const DAY = 86_400_000;

/** The policy, or a refusal naming what cannot be read. */
async function policyOf(fs: FileSystemPort): Promise<EdgeSuggestionPolicy | null> {
  try {
    return parseEdgeSuggestionPolicy(await fs.readFile(EDGE_SUGGESTIONS_PATH));
  } catch (err) {
    if (err instanceof EdgeSuggestionPolicyError) {
      throw new WriteRuleError(err.message, {
        reason: "suggestion_policy_invalid",
        params: { detail: err.message },
      });
    }
    throw err;
  }
}

function unavailable(): TafluxError {
  return new TafluxError(
    "directory_unavailable",
    "The directory is not ready (no pass of the index service yet, or " +
      "its database is not reachable). Nothing was read; ask again later.",
    { reason: "directory_unavailable" },
  );
}

/** Whether the person may see suggestions at all under the policy's groups. */
function inPolicyGroups(policy: EdgeSuggestionPolicy, person: Person | undefined): boolean {
  if (policy.visible_to_groups.length === 0 || person === undefined) return true;
  return person.groups.some((g) => policy.visible_to_groups.includes(g));
}

export async function listSuggestionsOp(
  deps: SuggestionDeps,
  now: Date = new Date(),
): Promise<SuggestionList> {
  const policy = await policyOf(deps.fs);
  if (!policy) {
    return { configured: false, days: EDGE_SUGGESTION_DEFAULTS.list_days, items: [], counts: {} };
  }
  const since = new Date(now.getTime() - policy.list_days * DAY).toISOString();
  const lines = deps.log ? await deps.log.read(since) : [];
  const counts: SuggestionList["counts"] = {};
  for (const l of lines) {
    if (l.kind !== "settled" || l.at < since) continue;
    const c = (counts[l.rel] ??= { accepted: 0, rejected: 0 });
    c[l.outcome] += 1;
  }
  const base = { configured: true, days: policy.list_days, counts };
  const open = openSuggestions(lines, since);
  if (open.size === 0 || !inPolicyGroups(policy, deps.person)) return { ...base, items: [] };

  const lists = await deps.directory?.lists?.();
  if (!lists) throw unavailable();
  const map = await loadBundleMap(deps.fs);
  const readable = [...readableBundlesFor(map, deps.who).ids, ""];
  const ids = new Set<string>();
  for (const s of open.values()) {
    ids.add(s.from.section_id);
    ids.add(s.to.section_id);
  }
  const where = new Map<string, SuggestionItemEnd>();
  for (const r of await lists.store.locate([...ids], readable)) {
    where.set(r.section_id, { file: r.path, section_id: r.section_id, title: r.title });
  }
  const items: SuggestionItem[] = [];
  for (const s of open.values()) {
    const from = where.get(s.from.section_id);
    const to = where.get(s.to.section_id);
    if (!from || !to) continue;
    const holder = map.bundlePathOf(from.file);
    if (holder === null || !bundleTakesPart(policy, holder)) continue;
    const mayDecide =
      deps.person === undefined || map.personHasRole(holder, "confirmer", deps.person);
    if (!mayDecide) continue;
    items.push({ from, to, rel: s.rel, note: s.note, at: s.at });
  }
  items.sort((a, b) => b.at.localeCompare(a.at));
  return { ...base, items };
}

/**
 * «Accept» (after the editor set the edge with set_relation and
 * settle_relation) or «Reject»: one line in the log. Only for a suggestion
 * in the asker's own list. A rejection holds for these two texts: the
 * same pair and type is not suggested again until one of them changes.
 */
export async function settleSuggestionOp(
  deps: SuggestionDeps,
  args: {
    from_section_id: string;
    to_section_id: string;
    rel: string;
    outcome: "accepted" | "rejected";
  },
  now: Date = new Date(),
): Promise<{ settled: true }> {
  const list = await listSuggestionsOp(deps, now);
  const item = list.items.find(
    (i) =>
      i.from.section_id === args.from_section_id &&
      i.to.section_id === args.to_section_id &&
      i.rel === args.rel,
  );
  if (!item || !deps.log) {
    throw new WriteRuleError(
      `no open suggestion "${args.from_section_id}" ${args.rel} "${args.to_section_id}" ` +
        "in your list: decided already, expired, or not yours to decide",
      { reason: "suggestion_not_open" },
    );
  }
  const policy = await policyOf(deps.fs);
  const since = new Date(now.getTime() - (policy?.list_days ?? 30) * DAY).toISOString();
  const suggested = openSuggestions(await deps.log.read(since), since).get(
    `${args.from_section_id}|${args.to_section_id}|${args.rel}`,
  )!;
  const line: SettledLine = {
    kind: "settled",
    at: now.toISOString(),
    from_section_id: args.from_section_id,
    to_section_id: args.to_section_id,
    rel: args.rel,
    outcome: args.outcome,
    by: deps.person?.id ?? String(deps.who),
    from_hash: suggested.from.hash,
    to_hash: suggested.to.hash,
  };
  await deps.log.append(line);
  return { settled: true };
}

/** The relation types an admin may allow: curated, settable, not the exception. */
export function suggestableRelations(vocab: Vocabulary): string[] {
  return termsOf(vocab, "relation").filter(
    (r) => !isDerivedRelation(r) && relationRole(vocab, r) !== "exception",
  );
}

export interface PolicyView {
  configured: boolean;
  policy: EdgeSuggestionPolicy | null;
  /** What cannot be read in the file, when it cannot. */
  error?: string;
  relations: string[];
  bundles: string[];
}

/** The policy for the settings, with what can be chosen. Read by everyone. */
export async function getPolicyOp(fs: FileSystemPort, vocab: Vocabulary): Promise<PolicyView> {
  const map = await loadBundleMap(fs);
  const choice = {
    relations: suggestableRelations(vocab),
    bundles: map.all().map((b) => b.path).sort(),
  };
  try {
    const policy = parseEdgeSuggestionPolicy(await fs.readFile(EDGE_SUGGESTIONS_PATH));
    return { configured: policy !== null, policy, ...choice };
  } catch (err) {
    return { configured: false, policy: null, error: String((err as Error).message), ...choice };
  }
}

/**
 * Writes schema/edge-suggestions.md as a commit. Admins (checked at the
 * tool boundary), people only. What is written is read back with the same
 * parser before it is committed: a value the process would refuse is
 * refused here, not discovered later in its log.
 */
export async function setPolicyOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  actor: Actor,
  policy: EdgeSuggestionPolicy,
): Promise<{ commit: string | null }> {
  if (actor !== "human") {
    throw new WriteRuleError("only a person changes the policy of edge suggestions", {
      reason: "suggestion_policy_invalid",
      params: { detail: "human only" },
    });
  }
  const text = serializeEdgeSuggestionPolicy(policy);
  try {
    parseEdgeSuggestionPolicy(text);
  } catch (err) {
    throw new WriteRuleError(String((err as Error).message), {
      reason: "suggestion_policy_invalid",
      params: { detail: String((err as Error).message) },
    });
  }
  const previous = await fs.readFile(EDGE_SUGGESTIONS_PATH);
  if (previous === text) return { commit: null };
  await fs.writeFile(EDGE_SUGGESTIONS_PATH, text);
  const commit = await git.commit([EDGE_SUGGESTIONS_PATH], "taflux: set_edge_suggestion_policy", author);
  return { commit };
}
