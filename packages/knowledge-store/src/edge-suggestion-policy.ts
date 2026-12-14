import { stringify } from "yaml";

import { isBundleId, isPersonEntry } from "./bundles.js";
import { parseDocument } from "./markdown.js";
import type { Vocabulary } from "./types.js";
import { isDerivedRelation } from "./relations.js";
import { termsOf } from "./vocabulary.js";

/**
 * `schema/edge-suggestions.md`: what the language model may suggest and
 * to whom (ADR 0085, ADR 0087). In git like the vocabulary; admins change
 * it in the editor's settings, every change a commit.
 *
 * Without the file nothing is suggested. A file that cannot be read, an
 * unknown key or a value out of range is refused as a whole
 * (fail-closed): a typo must never widen what the model reads or what
 * people are shown, and silently falling back to defaults would do that
 * for a key such as `across_bundles` or `excluded_bundles`.
 *
 * The policy no longer names relation types
 * (docs/entwurf/kantenvorschlaege-ueberarbeitung.md#tfx-89b2e57): the
 * model is offered every curated type, and what `set_relation` would
 * refuse is never written to the log. The old keys `relations` and
 * `bundles` are refused like any unknown key, with the name of the
 * migration script: read as «no longer meant», `bundles[].enabled: false`
 * would let an excluded bundle take part again without anyone noticing.
 *
 * The prose below the front matter is the task for the model, in plain
 * language. It guides the model inside these limits; it cannot widen
 * them, because every limit is checked in code.
 */

export const EDGE_SUGGESTIONS_PATH = "schema/edge-suggestions.md";

/** The script that rewrites a policy of the old format (scripts/). */
export const EDGE_SUGGESTION_MIGRATION_SCRIPT = "scripts/kantenvorschlaege-policy-migrieren.mjs";

/**
 * A bundle in one of the two lists. The id decides: a bundle whose folder
 * is renamed stays excluded. The path is only there for a person reading
 * the file, and is written anew from the bundle map on every save.
 */
export interface EdgeSuggestionBundleRef {
  bundle_id: string;
  path?: string;
}

export interface EdgeSuggestionPolicy {
  /** Days an open suggestion stays listed. */
  list_days: number;
  /** Minutes after the last change of a section before it is handled. */
  quiet_minutes: number;
  /** How many similar sections go to the model. */
  candidates: number;
  /** Whether a suggestion may link sections of two bundles. */
  across_bundles: boolean;
  /** At most this many suggestions per run and bundle. */
  max_per_run_per_bundle: number;
  /** At most this many open suggestions per section. */
  max_open_per_section: number;
  /** If not empty: only members of these groups see suggestions. */
  visible_to_groups: string[];
  /** Whether the personal areas (ADR 0078) take part, all of them together. */
  my_areas: boolean;
  /** Bundles that take no part at all: no trigger, no candidate, no text to the model. */
  excluded_bundles: EdgeSuggestionBundleRef[];
  /** Bundles whose sections are linked only within the same bundle, in neither direction across. */
  within_bundle_only: EdgeSuggestionBundleRef[];
  /** The task for the model, in plain language. */
  instructions: string;
}

export const EDGE_SUGGESTION_DEFAULTS: Omit<EdgeSuggestionPolicy, "instructions"> = {
  list_days: 30,
  quiet_minutes: 5,
  candidates: 5,
  across_bundles: true,
  max_per_run_per_bundle: 20,
  max_open_per_section: 5,
  visible_to_groups: [],
  my_areas: true,
  excluded_bundles: [],
  within_bundle_only: [],
};

/** Ranges of the numbers; outside them the policy is refused. */
const RANGES: Record<
  "list_days" | "quiet_minutes" | "candidates" | "max_per_run_per_bundle" | "max_open_per_section",
  [number, number]
> = {
  list_days: [1, 365],
  quiet_minutes: [0, 1440],
  candidates: [1, 20],
  max_per_run_per_bundle: [1, 1000],
  max_open_per_section: [1, 20],
};

const KEYS = new Set<string>([
  ...Object.keys(RANGES),
  "across_bundles",
  "visible_to_groups",
  "my_areas",
  "excluded_bundles",
  "within_bundle_only",
]);
/** The keys of the format before ADR 0087; refused with the script's name. */
const OLD_KEYS = new Set<string>(["relations", "bundles"]);
const REF_KEYS = new Set(["bundle_id", "path"]);

export class EdgeSuggestionPolicyError extends Error {
  constructor(message: string) {
    super(`${EDGE_SUGGESTIONS_PATH}: ${message}`);
    this.name = "EdgeSuggestionPolicyError";
  }
}

function stringList(v: unknown, where: string): string[] {
  if (!Array.isArray(v) || !v.every((x) => typeof x === "string" && x.trim() !== "")) {
    throw new EdgeSuggestionPolicyError(`${where} must be a list of names`);
  }
  return (v as string[]).map((x) => x.trim());
}

function booleanOf(o: Record<string, unknown>, key: string): boolean | undefined {
  if (o[key] === undefined) return undefined;
  if (typeof o[key] !== "boolean") {
    throw new EdgeSuggestionPolicyError(`${key} must be true or false`);
  }
  return o[key] as boolean;
}

function bundleList(v: unknown, key: string): EdgeSuggestionBundleRef[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new EdgeSuggestionPolicyError(`${key} must be a list`);
  const seen = new Set<string>();
  const out: EdgeSuggestionBundleRef[] = [];
  for (const raw of v as unknown[]) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new EdgeSuggestionPolicyError(`each entry of ${key} needs a bundle_id`);
    }
    const e = raw as Record<string, unknown>;
    for (const k of Object.keys(e)) {
      if (!REF_KEYS.has(k)) throw new EdgeSuggestionPolicyError(`unknown key "${k}" in ${key}`);
    }
    const id = typeof e["bundle_id"] === "string" ? e["bundle_id"].trim() : "";
    // A path where the id belongs would match no bundle: the entry would
    // exclude nothing, and the bundle would take part (fail-closed: refused).
    if (!isBundleId(id)) {
      throw new EdgeSuggestionPolicyError(`each entry of ${key} needs a bundle_id (bnd_…)`);
    }
    if (seen.has(id)) throw new EdgeSuggestionPolicyError(`bundle "${id}" named twice in ${key}`);
    seen.add(id);
    if (e["path"] !== undefined && typeof e["path"] !== "string") {
      throw new EdgeSuggestionPolicyError(`the path of "${id}" in ${key} must be text`);
    }
    const path = typeof e["path"] === "string" ? e["path"].trim() : "";
    out.push({ bundle_id: id, ...(path ? { path } : {}) });
  }
  return out;
}

/** The body below the front matter (the task for the model). */
function bodyOf(markdown: string): string {
  const m = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(markdown);
  return (m ? markdown.slice(m[0].length) : markdown).trim();
}

/**
 * The policy, or null when there is no file (nothing is suggested).
 * Throws EdgeSuggestionPolicyError for anything it cannot read exactly.
 */
export function parseEdgeSuggestionPolicy(
  markdown: string | null | undefined,
): EdgeSuggestionPolicy | null {
  if (markdown === null || markdown === undefined) return null;
  let front: Record<string, unknown>;
  try {
    front = parseDocument(markdown).frontmatter;
  } catch {
    throw new EdgeSuggestionPolicyError("the front matter cannot be read");
  }
  const raw = front["edge_suggestions"];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new EdgeSuggestionPolicyError("the key edge_suggestions is missing");
  }
  const o = raw as Record<string, unknown>;
  for (const k of Object.keys(o)) {
    if (OLD_KEYS.has(k)) {
      throw new EdgeSuggestionPolicyError(
        `the key "${k}" belongs to the old format; rewrite the file with ` +
          `node ${EDGE_SUGGESTION_MIGRATION_SCRIPT}`,
      );
    }
    if (!KEYS.has(k)) throw new EdgeSuggestionPolicyError(`unknown key "${k}"`);
  }
  const out: EdgeSuggestionPolicy = {
    ...EDGE_SUGGESTION_DEFAULTS,
    visible_to_groups: [],
    excluded_bundles: [],
    within_bundle_only: [],
    instructions: bodyOf(markdown),
  };
  for (const [k, [min, max]] of Object.entries(RANGES) as [keyof typeof RANGES, [number, number]][]) {
    if (o[k] === undefined) continue;
    const n = o[k];
    if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max) {
      throw new EdgeSuggestionPolicyError(`${k} must be a whole number from ${min} to ${max}`);
    }
    out[k] = n;
  }
  const across = booleanOf(o, "across_bundles");
  if (across !== undefined) out.across_bundles = across;
  const areas = booleanOf(o, "my_areas");
  if (areas !== undefined) out.my_areas = areas;
  if (o["visible_to_groups"] !== undefined) {
    out.visible_to_groups = stringList(o["visible_to_groups"], "visible_to_groups");
  }
  out.excluded_bundles = bundleList(o["excluded_bundles"], "excluded_bundles");
  out.within_bundle_only = bundleList(o["within_bundle_only"], "within_bundle_only");
  return out;
}

/**
 * Writes the policy back as the file, prose kept as given. A bundle in
 * both lists is written only as excluded: «excluded» is the safer of the
 * two and wins (docs/entwurf/kantenvorschlaege-ueberarbeitung.md#tfx-382db70).
 */
export function serializeEdgeSuggestionPolicy(policy: EdgeSuggestionPolicy): string {
  const excluded = new Set(policy.excluded_bundles.map((b) => b.bundle_id));
  const ref = (b: EdgeSuggestionBundleRef) => ({
    bundle_id: b.bundle_id,
    ...(b.path ? { path: b.path } : {}),
  });
  const block: Record<string, unknown> = {
    list_days: policy.list_days,
    quiet_minutes: policy.quiet_minutes,
    candidates: policy.candidates,
    across_bundles: policy.across_bundles,
    max_per_run_per_bundle: policy.max_per_run_per_bundle,
    max_open_per_section: policy.max_open_per_section,
    visible_to_groups: policy.visible_to_groups,
    my_areas: policy.my_areas,
    excluded_bundles: policy.excluded_bundles.map(ref),
    within_bundle_only: policy.within_bundle_only.filter((b) => !excluded.has(b.bundle_id)).map(ref),
  };
  const front = stringify({ type: "schema", edge_suggestions: block }).trimEnd();
  return `---\n${front}\n---\n\n${policy.instructions.trim()}\n`;
}

/** What the policy needs to know of a bundle. */
export interface EdgeSuggestionBundle {
  bundle_id: string;
  readers: readonly string[];
}

/**
 * A personal area (ADR 0078): a bundle whose only reader is one person.
 * The same test as `areaOf` in the server, without the person.
 */
export function isPersonalArea(bundle: Pick<EdgeSuggestionBundle, "readers">): boolean {
  return bundle.readers.length === 1 && isPersonEntry(bundle.readers[0]!);
}

/**
 * Whether a bundle takes part (trigger and candidates). Not when it is in
 * «excluded», nor when it is a personal area and the areas are switched
 * off. A file in no bundle takes no part (fail-closed): nobody could have
 * excluded it.
 */
export function bundleTakesPart(
  policy: EdgeSuggestionPolicy,
  bundle: EdgeSuggestionBundle | undefined,
): boolean {
  if (!bundle) return false;
  if (policy.excluded_bundles.some((b) => b.bundle_id === bundle.bundle_id)) return false;
  if (isPersonalArea(bundle)) return policy.my_areas;
  return true;
}

/** Whether a bundle's sections are linked only within it. */
export function withinBundleOnly(policy: EdgeSuggestionPolicy, bundleId: string): boolean {
  return policy.within_bundle_only.some((b) => b.bundle_id === bundleId);
}

/**
 * Whether two bundles may be the two ends of a suggestion: both take
 * part; two different bundles only with `across_bundles`, and only if
 * neither is in «only within its own bundle». Symmetric: it holds in both
 * directions, so a reversed suggestion
 * (docs/entwurf/kantenvorschlaege-ueberarbeitung.md#tfx-dafc4cd) is
 * checked the same way.
 */
export function bundlePairTakesPart(
  policy: EdgeSuggestionPolicy,
  a: EdgeSuggestionBundle | undefined,
  b: EdgeSuggestionBundle | undefined,
): boolean {
  if (!a || !b) return false;
  if (!bundleTakesPart(policy, a) || !bundleTakesPart(policy, b)) return false;
  if (a.bundle_id === b.bundle_id) return true;
  return (
    policy.across_bundles &&
    !withinBundleOnly(policy, a.bundle_id) &&
    !withinBundleOnly(policy, b.bundle_id)
  );
}

/**
 * The relation types offered to the model: every curated type, none of
 * the derived ones (structure, mentions), which are computed on read.
 * Which suggestions reach the log decides the same check as
 * `set_relation` (docs/entwurf/kantenvorschlaege-ueberarbeitung.md#tfx-8d2c6cd).
 */
export function suggestableRelations(vocab: Vocabulary): string[] {
  return termsOf(vocab, "relation").filter((r) => !isDerivedRelation(r));
}
