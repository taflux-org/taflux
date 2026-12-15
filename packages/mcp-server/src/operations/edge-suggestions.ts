import {
  EDGE_SUGGESTIONS_PATH,
  EDGE_SUGGESTION_DEFAULTS,
  EdgeSuggestionPolicyError,
  TafluxError,
  WriteRuleError,
  bundlePairTakesPart,
  isPersonalArea,
  parseEdgeSuggestionPolicy,
  readableBundlesFor,
  relationRole,
  serializeEdgeSuggestionPolicy,
  type Actor,
  type BundleMap,
  type EdgeSuggestionBundleRef,
  type EdgeSuggestionPolicy,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
  type IndexPort,
  type Person,
  type Principal,
  type RelationRole,
} from "@taflux/knowledge-store";

import { loadBundleMap } from "../bundle-registry.js";
import type { Directory } from "../directory.js";
import { acceptEdgesOp } from "./relations.js";
import { loadVocabulary } from "./write-path.js";
import {
  openSuggestions,
  suggestionKey,
  wasWithdrawn,
  type SettledLine,
  type SuggestedLine,
  type SuggestionLogPort,
} from "../suggester/log.js";

/**
 * The editor's side of the edge suggestions (ADR 0085, ADR 0087): the
 * list a person may decide, the decision, «accept all» and the policy.
 *
 * Check 3, before showing: a suggestion is shown only to whoever may
 * confirm at the section that would own the edge and may read both
 * sections, and, if the policy names groups, belongs to one of them; and
 * only while both bundles still take part under the policy as it is now.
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
  /** The role of `rel`, if any: the editor offers «accept all» only without one. */
  role?: RelationRole;
  /** The bundle of the owning section: the list is grouped by it. */
  bundle: string;
  note: string;
  at: string;
  /**
   * The model named an exception or «both hold, each for itself»; `rel` is
   * then the contradiction, and the editor offers «Resolve…» with this
   * outcome chosen (ADR 0087, point 3).
   */
  resolve_as?: SuggestedLine["resolve_as"];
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
    let c = counts[l.rel];
    if (!c) {
      c = { accepted: 0, rejected: 0 };
      counts[l.rel] = c;
    }
    c[l.outcome] += 1;
  }
  const base = { configured: true, days: policy.list_days, counts };
  const open = openSuggestions(lines, since);
  if (open.size === 0 || !inPolicyGroups(policy, deps.person)) return { ...base, items: [] };

  const lists = await deps.directory?.lists?.();
  if (!lists) throw unavailable();
  const map = await loadBundleMap(deps.fs);
  const vocab = await loadVocabulary(deps.fs);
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
    const holder = map.bundleOf(from.file);
    // The policy as it is now: a bundle excluded since is not shown.
    if (!holder || !bundlePairTakesPart(policy, holder, map.bundleOf(to.file))) continue;
    const mayDecide =
      deps.person === undefined || map.personHasRole(holder.path, "confirmer", deps.person);
    if (!mayDecide) continue;
    const role = relationRole(vocab, s.rel);
    items.push({
      from,
      to,
      rel: s.rel,
      ...(role ? { role } : {}),
      bundle: holder.path,
      note: s.note,
      at: s.at,
      ...(s.resolve_as ? { resolve_as: s.resolve_as } : {}),
    });
  }
  items.sort((a, b) => b.at.localeCompare(a.at));
  return { ...base, items };
}

/** The refusal for a suggestion that is not in the asker's list. */
async function notOpen(
  deps: SuggestionDeps,
  key: { from_section_id: string; to_section_id: string; rel: string },
): Promise<WriteRuleError> {
  const lines = deps.log ? await deps.log.read("") : [];
  if (wasWithdrawn(lines, key.from_section_id, key.to_section_id, key.rel)) {
    return new WriteRuleError(
      `the suggestion "${key.from_section_id}" ${key.rel} "${key.to_section_id}" ` +
        "is no longer open: a better one took its place; it may come again later",
      { reason: "suggestion_withdrawn" },
    );
  }
  return new WriteRuleError(
    `no open suggestion "${key.from_section_id}" ${key.rel} "${key.to_section_id}" ` +
      "in your list: decided already, expired, or not yours to decide",
    { reason: "suggestion_not_open" },
  );
}

/** The `settled` line for an open suggestion of the asker's list. */
async function settledLine(
  deps: SuggestionDeps,
  args: { from_section_id: string; to_section_id: string; rel: string },
  outcome: "accepted" | "rejected",
  now: Date,
): Promise<SettledLine> {
  const policy = await policyOf(deps.fs);
  const since = new Date(now.getTime() - (policy?.list_days ?? 30) * DAY).toISOString();
  // biome-ignore lint/style/noNonNullAssertion: both callers use deps.log right away, so it is set.
  const suggested = openSuggestions(await deps.log!.read(since), since).get(
    suggestionKey(args.from_section_id, args.to_section_id, args.rel),
  )!;
  return {
    kind: "settled",
    at: now.toISOString(),
    from_section_id: args.from_section_id,
    to_section_id: args.to_section_id,
    rel: args.rel,
    outcome,
    by: deps.person?.id ?? String(deps.who),
    from_hash: suggested.from.hash,
    to_hash: suggested.to.hash,
  };
}

/**
 * «Accept» (after the editor set the edge with set_relation and
 * settle_relation, or resolved the contradiction) or «Reject»: one line
 * in the log. Only for a suggestion in the asker's own list. A rejection
 * holds for these two texts: the same pair and type is not suggested
 * again until one of them changes.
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
  if (!item || !deps.log) throw await notOpen(deps, args);
  await deps.log.append(await settledLine(deps, args, args.outcome, now));
  return { settled: true };
}

/** One suggestion, as «accept all» names it. */
export interface SuggestionKey {
  from_section_id: string;
  to_section_id: string;
  rel: string;
}

/**
 * «Accept all» of a group (ADR 0087, point 10): the
 * edges, set and confirmed in one commit through `acceptEdgesOp` (the
 * checks of set_relation, all or nothing), then one `accepted` line per
 * suggestion. Only suggestions in the asker's own list, so who may decide
 * is the same as for one by one (check 3). A suggestion not in it refuses
 * the whole call, before anything is written.
 */
export async function acceptSuggestionsOp(
  deps: SuggestionDeps & {
    git: GitPort;
    author: GitAuthor;
    index: IndexPort | undefined;
    actor: Actor;
  },
  keys: readonly SuggestionKey[],
  now: Date = new Date(),
): Promise<{ commit: string; accepted: number }> {
  if (keys.length === 0) return { commit: "", accepted: 0 };
  const list = await listSuggestionsOp(deps, now);
  const items: SuggestionItem[] = [];
  for (const k of keys) {
    const item = list.items.find(
      (i) =>
        i.from.section_id === k.from_section_id &&
        i.to.section_id === k.to_section_id &&
        i.rel === k.rel,
    );
    if (!item || !deps.log) throw await notOpen(deps, k);
    items.push(item);
  }
  const { commit } = await acceptEdgesOp(
    deps.fs,
    deps.git,
    deps.author,
    deps.index,
    deps.actor,
    items.map((i) => ({
      file: i.from.file,
      section_id: i.from.section_id,
      rel: i.rel,
      target: `${i.to.file}#${i.to.section_id}`,
      note: i.note,
    })),
  );
  // After the commit: a crash in between leaves the suggestions listed,
  // and accepting them again finds the edges confirmed and writes nothing.
  // biome-ignore lint/style/noNonNullAssertion: every key passed the check of deps.log in the loop above, and keys is not empty.
  for (const k of keys) await deps.log!.append(await settledLine(deps, k, "accepted", now));
  return { commit, accepted: keys.length };
}

/** A bundle the settings can put into a list: never a personal area (ADR 0078, point 9). */
export interface PolicyBundleChoice {
  bundle_id: string;
  path: string;
}

export interface PolicyView {
  configured: boolean;
  policy: EdgeSuggestionPolicy | null;
  /** What cannot be read in the file, when it cannot. */
  error?: string;
  bundles: PolicyBundleChoice[];
}

function bundleChoices(map: BundleMap): PolicyBundleChoice[] {
  return map
    .all()
    .filter((b) => !isPersonalArea(b))
    .map((b) => ({ bundle_id: b.bundle_id, path: b.path }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

/** The policy for the settings, with the bundles that can be chosen. Read by everyone. */
export async function getPolicyOp(fs: FileSystemPort): Promise<PolicyView> {
  const map = await loadBundleMap(fs);
  const bundles = bundleChoices(map);
  try {
    const policy = parseEdgeSuggestionPolicy(await fs.readFile(EDGE_SUGGESTIONS_PATH));
    // The path for reading follows the bundle map, not the file: a renamed
    // folder shows its new name.
    const named = (refs: EdgeSuggestionBundleRef[]) =>
      refs.map((r) => ({ bundle_id: r.bundle_id, path: map.byId(r.bundle_id)?.path ?? r.path ?? "" }));
    return {
      configured: policy !== null,
      policy: policy
        ? {
            ...policy,
            excluded_bundles: named(policy.excluded_bundles),
            within_bundle_only: named(policy.within_bundle_only),
          }
        : null,
      bundles,
    };
  } catch (err) {
    return { configured: false, policy: null, error: String((err as Error).message), bundles };
  }
}

/** One change of a list, for the audit log. */
export interface PolicyListChange {
  list: "excluded_bundles" | "within_bundle_only";
  bundle_id: string;
  bundle: string;
  change: "added" | "removed";
}

function listChanges(
  before: EdgeSuggestionPolicy | null,
  after: EdgeSuggestionPolicy,
  map: BundleMap,
): PolicyListChange[] {
  const out: PolicyListChange[] = [];
  for (const list of ["excluded_bundles", "within_bundle_only"] as const) {
    const was = new Set((before?.[list] ?? []).map((b) => b.bundle_id));
    const is = new Set(after[list].map((b) => b.bundle_id));
    const path = (id: string) => map.byId(id)?.path ?? "";
    for (const id of is) if (!was.has(id)) out.push({ list, bundle_id: id, bundle: path(id), change: "added" });
    for (const id of was) if (!is.has(id)) out.push({ list, bundle_id: id, bundle: path(id), change: "removed" });
  }
  return out;
}

function invalid(detail: string): WriteRuleError {
  return new WriteRuleError(detail, { reason: "suggestion_policy_invalid", params: { detail } });
}

/**
 * The lists as they are written: every id a bundle of the map, never a
 * personal area (those take part or not together, `my_areas`), the path
 * from the map. An id the map does not know is refused, not dropped: the
 * admin meant some bundle, and dropping it would let it take part.
 */
function checkedLists(policy: EdgeSuggestionPolicy, map: BundleMap): EdgeSuggestionPolicy {
  const fix = (refs: EdgeSuggestionBundleRef[], list: string): EdgeSuggestionBundleRef[] =>
    refs.map((r) => {
      const b = map.byId(r.bundle_id);
      if (!b) throw invalid(`${list}: no bundle "${r.bundle_id}"`);
      if (isPersonalArea(b)) {
        throw invalid(`${list}: personal areas take part or not together (my_areas)`);
      }
      return { bundle_id: b.bundle_id, path: b.path };
    });
  return {
    ...policy,
    excluded_bundles: fix(policy.excluded_bundles, "excluded_bundles"),
    within_bundle_only: fix(policy.within_bundle_only, "within_bundle_only"),
  };
}

/**
 * Writes schema/edge-suggestions.md as a commit. Admins (checked at the
 * tool boundary), people only. What is written is read back with the same
 * parser before it is committed: a value the process would refuse is
 * refused here, not discovered later in its log. Returns the changes of
 * the two lists, for the audit log.
 */
export async function setPolicyOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  actor: Actor,
  policy: EdgeSuggestionPolicy,
): Promise<{ commit: string | null; changes: PolicyListChange[] }> {
  if (actor !== "human") {
    throw new WriteRuleError("only a person changes the policy of edge suggestions", {
      reason: "suggestion_policy_invalid",
      params: { detail: "human only" },
    });
  }
  const map = await loadBundleMap(fs);
  const text = serializeEdgeSuggestionPolicy(checkedLists(policy, map));
  let written: EdgeSuggestionPolicy;
  try {
    // biome-ignore lint/style/noNonNullAssertion: text is a string, and only a missing text gives null.
    written = parseEdgeSuggestionPolicy(text)!;
  } catch (err) {
    throw invalid(String((err as Error).message));
  }
  const previous = await fs.readFile(EDGE_SUGGESTIONS_PATH);
  if (previous === text) return { commit: null, changes: [] };
  let before: EdgeSuggestionPolicy | null = null;
  try {
    before = parseEdgeSuggestionPolicy(previous);
  } catch {
    // An unreadable file before: every entry now counts as added.
  }
  await fs.writeFile(EDGE_SUGGESTIONS_PATH, text);
  const commit = await git.commit([EDGE_SUGGESTIONS_PATH], "taflux: set_edge_suggestion_policy", author);
  return { commit, changes: listChanges(before, written, map) };
}

/**
 * For `create_bundle` (ADR 0087, point 9):
 * the policy's text with the new bundle in «excluded», to be written in
 * the same commit as the bundle, so there is no moment in which the new
 * bundle takes part. Null without a policy: then nothing is suggested
 * anyway. A policy that cannot be read refuses the bundle too: writing
 * the bundle without its exclusion would let it take part once the file
 * is fixed.
 */
export async function policyExcluding(
  fs: FileSystemPort,
  bundle: { bundle_id: string; path: string },
): Promise<string | null> {
  const policy = await policyOf(fs);
  if (!policy) return null;
  if (policy.excluded_bundles.some((b) => b.bundle_id === bundle.bundle_id)) {
    return serializeEdgeSuggestionPolicy(policy);
  }
  return serializeEdgeSuggestionPolicy({
    ...policy,
    excluded_bundles: [...policy.excluded_bundles, { bundle_id: bundle.bundle_id, path: bundle.path }],
  });
}
