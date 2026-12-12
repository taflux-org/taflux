import { stringify } from "yaml";

import { parseDocument } from "./markdown.js";
import type { Vocabulary } from "./types.js";
import { isDerivedRelation } from "./relations.js";
import { relationRole, termsOf } from "./vocabulary.js";

/**
 * `schema/edge-suggestions.md`: what the language model may suggest and
 * to whom (ADR 0085). In git like the vocabulary; admins change it in the
 * editor's settings, every change a commit.
 *
 * Without the file nothing is suggested. A file that cannot be read, an
 * unknown key or a value out of range is refused as a whole
 * (fail-closed): a typo must never widen what the model reads or what
 * people are shown, and silently falling back to defaults would do that
 * for a key such as `across_bundles`.
 *
 * The prose below the front matter is the task for the model, in plain
 * language. It guides the model inside these limits; it cannot widen
 * them, because every limit is checked in code.
 */

export const EDGE_SUGGESTIONS_PATH = "schema/edge-suggestions.md";

export interface EdgeSuggestionBundleRule {
  /** The bundle's path, as in the bundle map. */
  path: string;
  /** False: the bundle takes no part (neither trigger nor candidate). */
  enabled?: boolean;
  /** The relation types allowed for edges owned by this bundle. */
  relations?: string[];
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
  /** The relation types allowed where a bundle names none. */
  relations: string[];
  bundles: EdgeSuggestionBundleRule[];
  /** The task for the model, in plain language. */
  instructions: string;
}

export const EDGE_SUGGESTION_DEFAULTS: Omit<EdgeSuggestionPolicy, "instructions"> = {
  list_days: 30,
  quiet_minutes: 5,
  candidates: 5,
  across_bundles: false,
  max_per_run_per_bundle: 20,
  max_open_per_section: 5,
  visible_to_groups: [],
  relations: [],
  bundles: [],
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
  "relations",
  "bundles",
]);
const BUNDLE_KEYS = new Set(["path", "enabled", "relations"]);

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
    if (!KEYS.has(k)) throw new EdgeSuggestionPolicyError(`unknown key "${k}"`);
  }
  const out: EdgeSuggestionPolicy = {
    ...EDGE_SUGGESTION_DEFAULTS,
    visible_to_groups: [],
    relations: [],
    bundles: [],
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
  if (o["across_bundles"] !== undefined) {
    if (typeof o["across_bundles"] !== "boolean") {
      throw new EdgeSuggestionPolicyError("across_bundles must be true or false");
    }
    out.across_bundles = o["across_bundles"];
  }
  if (o["visible_to_groups"] !== undefined) {
    out.visible_to_groups = stringList(o["visible_to_groups"], "visible_to_groups");
  }
  if (o["relations"] !== undefined) out.relations = stringList(o["relations"], "relations");
  if (o["bundles"] !== undefined) {
    if (!Array.isArray(o["bundles"])) {
      throw new EdgeSuggestionPolicyError("bundles must be a list");
    }
    const seen = new Set<string>();
    for (const b of o["bundles"] as unknown[]) {
      if (!b || typeof b !== "object" || Array.isArray(b)) {
        throw new EdgeSuggestionPolicyError("each entry of bundles needs a path");
      }
      const e = b as Record<string, unknown>;
      for (const k of Object.keys(e)) {
        if (!BUNDLE_KEYS.has(k)) {
          throw new EdgeSuggestionPolicyError(`unknown key "${k}" in bundles`);
        }
      }
      if (typeof e["path"] !== "string" || e["path"].trim() === "") {
        throw new EdgeSuggestionPolicyError("each entry of bundles needs a path");
      }
      const path = e["path"].trim();
      if (seen.has(path)) throw new EdgeSuggestionPolicyError(`bundle "${path}" named twice`);
      seen.add(path);
      const rule: EdgeSuggestionBundleRule = { path };
      if (e["enabled"] !== undefined) {
        if (typeof e["enabled"] !== "boolean") {
          throw new EdgeSuggestionPolicyError(`enabled of "${path}" must be true or false`);
        }
        rule.enabled = e["enabled"];
      }
      if (e["relations"] !== undefined) {
        rule.relations = stringList(e["relations"], `relations of "${path}"`);
      }
      out.bundles.push(rule);
    }
  }
  return out;
}

/** Writes the policy back as the file, prose kept as given. */
export function serializeEdgeSuggestionPolicy(policy: EdgeSuggestionPolicy): string {
  const block: Record<string, unknown> = {
    list_days: policy.list_days,
    quiet_minutes: policy.quiet_minutes,
    candidates: policy.candidates,
    across_bundles: policy.across_bundles,
    max_per_run_per_bundle: policy.max_per_run_per_bundle,
    max_open_per_section: policy.max_open_per_section,
    visible_to_groups: policy.visible_to_groups,
    relations: policy.relations,
    bundles: policy.bundles.map((b) => ({
      path: b.path,
      ...(b.enabled !== undefined ? { enabled: b.enabled } : {}),
      ...(b.relations !== undefined ? { relations: b.relations } : {}),
    })),
  };
  const front = stringify({ type: "schema", edge_suggestions: block }).trimEnd();
  return `---\n${front}\n---\n\n${policy.instructions.trim()}\n`;
}

/** The rule of a bundle, or undefined: then the defaults apply. */
function ruleOf(policy: EdgeSuggestionPolicy, bundlePath: string): EdgeSuggestionBundleRule | undefined {
  return policy.bundles.find((b) => b.path === bundlePath);
}

/** Whether a bundle takes part (trigger and candidates). */
export function bundleTakesPart(policy: EdgeSuggestionPolicy, bundlePath: string): boolean {
  return ruleOf(policy, bundlePath)?.enabled !== false;
}

/**
 * The relation types allowed for an edge owned by a section of this
 * bundle: those of its rule or the default, and only curated relations
 * that `set_relation` accepts. Not derived ones (structural, mentions,
 * computed on read) and not the exception, which comes into being only by
 * resolving a contradiction. A name not in the vocabulary is not allowed.
 */
export function relationsFor(
  policy: EdgeSuggestionPolicy,
  bundlePath: string,
  vocab: Vocabulary,
): string[] {
  if (!bundleTakesPart(policy, bundlePath)) return [];
  const named = ruleOf(policy, bundlePath)?.relations ?? policy.relations;
  const curated = new Set(termsOf(vocab, "relation"));
  return named.filter(
    (r) => curated.has(r) && !isDerivedRelation(r) && relationRole(vocab, r) !== "exception",
  );
}
