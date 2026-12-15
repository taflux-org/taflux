import {
  parseDocument as parseYamlDoc,
  isMap,
  isSeq,
  YAMLMap,
  YAMLSeq,
  Document,
} from "yaml";

import type {
  Vocabulary,
  VocabularyKind,
  TypeVocabularyEntry,
  TermVocabularyEntry,
  Tier,
  Curation,
  RelationRole,
} from "./types.js";
import { parseDocument } from "./markdown.js";
import { WriteRuleError } from "./ports.js";

/**
 * The curated vocabulary, authored in the frontmatter of `schema/vocabulary.md`
 * and never hard-coded elsewhere (§3):
 *
 *   ---
 *   type: schema
 *   vocabulary:
 *     types:
 *       - type: guideline
 *         default_tier: recommended
 *         default_review_interval: 3M
 *         curation_cap: human_on_doubt
 *         description: A recommended way of working, not binding.
 *         synonyms: [guidance, richtlinie]
 *       - type: value
 *         default_tier: binding
 *     tags: [security, onboarding]
 *     relations:
 *       - term: see_also
 *         reverse: see also
 *         synonyms: [related]
 *   ---
 *
 * Bare strings are accepted wherever a term object is, except for
 * relations: each relation term needs `reverse`, its name read from the
 * target (ADR 0044). A vocabulary with a relation term without it is
 * refused (`vocab_reverse_missing`), so every edge reads the right way
 * round at both ends.
 *
 * Synonyms are aliases only: every write stores the primary term (see
 * `canonicalizeTerm`), so one idea never ends up under two spellings.
 */

const RESERVED = new Set(["view", "schema"]);

/** The frontmatter block of a markdown file; group 1 is its YAML. */
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

const TIERS = new Set<Tier>(["binding", "recommended", "informational"]);
const CURATIONS = new Set<Curation>([
  "human_only",
  "human_on_doubt",
  "ai_curated",
]);

function asTier(v: unknown): Tier | undefined {
  return typeof v === "string" && TIERS.has(v as Tier)
    ? (v as Tier)
    : undefined;
}

function asCuration(v: unknown): Curation | undefined {
  return typeof v === "string" && CURATIONS.has(v as Curation)
    ? (v as Curation)
    : undefined;
}

function asNonEmptyString(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v : undefined;
}

function asStringList(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v.filter(
    (x): x is string => typeof x === "string" && x.trim() !== "",
  );
  return out.length ? out : undefined;
}

interface RawVocabulary {
  types?: unknown;
  tags?: unknown;
  relations?: unknown;
}

/** Parses the `vocabulary` block of `schema/vocabulary.md`. */
export function parseVocabulary(schemaMarkdown: string): Vocabulary {
  const doc = parseDocument(schemaMarkdown);
  const raw = (doc.frontmatter.vocabulary ?? {}) as RawVocabulary;

  const types = new Map<string, TypeVocabularyEntry>();
  if (Array.isArray(raw.types)) {
    for (const item of raw.types) {
      const entry = parseTypeEntry(item);
      if (entry) types.set(entry.type, entry);
    }
  }

  const tagEntries = parseTermList(raw.tags);
  const relations = parseTermList(raw.relations);
  const withoutReverse = [...relations.values()]
    .filter((e) => !e.reverse)
    .map((e) => e.term);
  if (withoutReverse.length) {
    throw new WriteRuleError(
      `vocabulary: the relation term(s) ${withoutReverse.join(", ")} have no ` +
        `\`reverse\` (the name read from the target, ADR 0044); add it in ` +
        `schema/vocabulary.md`,
      {
        reason: "vocab_reverse_missing",
        params: { terms: withoutReverse.join(", ") },
      },
    );
  }

  // The role `related` is the one type allowed between two bundles that
  // each hold only for themselves (ADR 0086). It says only «these two
  // texts deal with the same thing», which reads the same from both ends;
  // a different name at the other end would claim a direction that `set_relation`
  // between two such bundles never checks. Refused like a missing reverse.
  const relatedOneWay = [...relations.values()].filter(
    (e) => e.role === "related" && e.reverse !== e.term,
  );
  const e = relatedOneWay[0];
  if (e) {
    throw new WriteRuleError(
      `vocabulary: the relation term "${e.term}" has the role "related" and ` +
        `must read the same from both ends: set its \`reverse\` to "${e.term}" ` +
        `in schema/vocabulary.md (ADR 0086)`,
      {
        reason: "vocab_related_reverse",
        params: { term: e.term, reverse: e.reverse ?? "" },
      },
    );
  }

  return {
    types,
    tags: new Set(tagEntries.keys()),
    tagEntries,
    relations,
    reserved: new Set(RESERVED),
  };
}

function parseTypeEntry(item: unknown): TypeVocabularyEntry | undefined {
  if (typeof item === "string") {
    return item.trim() ? { type: item } : undefined;
  }
  if (!item || typeof item !== "object") return undefined;
  const fields = item as Record<string, unknown>;
  const name = asNonEmptyString(fields.type);
  if (!name) return undefined;

  const entry: TypeVocabularyEntry = { type: name };
  const defaultTier = asTier(fields.default_tier);
  if (defaultTier) entry.default_tier = defaultTier;
  const interval = asNonEmptyString(fields.default_review_interval);
  if (interval) entry.default_review_interval = interval;
  const curationCap = asCuration(fields.curation_cap);
  if (curationCap) entry.curation_cap = curationCap;
  const synonyms = asStringList(fields.synonyms);
  if (synonyms) entry.synonyms = synonyms;
  const description = asNonEmptyString(fields.description);
  if (description) entry.description = description;
  return entry;
}

function parseTermList(raw: unknown): Map<string, TermVocabularyEntry> {
  const out = new Map<string, TermVocabularyEntry>();
  if (!Array.isArray(raw)) return out;
  for (const t of raw) {
    if (typeof t === "string") {
      if (t.trim()) out.set(t, { term: t });
      continue;
    }
    if (t && typeof t === "object") {
      const fields = t as Record<string, unknown>;
      const name = asNonEmptyString(fields.term);
      if (!name) continue;
      const entry: TermVocabularyEntry = { term: name };
      const synonyms = asStringList(fields.synonyms);
      if (synonyms) entry.synonyms = synonyms;
      const description = asNonEmptyString(fields.description);
      if (description) entry.description = description;
      const reverse = asNonEmptyString(fields.reverse);
      if (reverse) entry.reverse = reverse;
      const role = fields.role;
      if (
        role === "contradiction" ||
        role === "exception" ||
        role === "supersedes" ||
        role === "refinement" ||
        role === "parallel" ||
        role === "related"
      ) {
        entry.role = role;
      }
      out.set(name, entry);
    }
  }
  return out;
}

/** The type's default `tier`, used when create_section omits one. */
export function defaultTierForType(
  vocab: Vocabulary,
  type: string,
): Tier | undefined {
  return vocab.types.get(type)?.default_tier;
}

/** The type's default `review_interval`, used for `stale_after`. */
export function defaultReviewIntervalForType(
  vocab: Vocabulary,
  type: string,
): string | undefined {
  return vocab.types.get(type)?.default_review_interval;
}

/** The type's `curation_cap`: the maximum autonomy a human may set. */
export function curationCapForType(
  vocab: Vocabulary,
  type: string,
): Curation | undefined {
  return vocab.types.get(type)?.curation_cap;
}

/** True when `type` is one of the reserved OKF values (view/schema). */
export function isReservedType(vocab: Vocabulary, type: string): boolean {
  return vocab.reserved.has(type);
}

/** Every primary term of one kind, sorted. */
export function termsOf(vocab: Vocabulary, kind: VocabularyKind): string[] {
  switch (kind) {
    case "type":
      return [...vocab.types.keys()].sort();
    case "tag":
      return [...vocab.tagEntries.keys()].sort();
    case "relation":
      return [...vocab.relations.keys()].sort();
  }
}

export function describeTerm(
  vocab: Vocabulary,
  kind: VocabularyKind,
  term: string,
): string | undefined {
  if (kind === "type") return vocab.types.get(term)?.description;
  if (kind === "tag") return vocab.tagEntries.get(term)?.description;
  return vocab.relations.get(term)?.description;
}

export function synonymsOf(
  vocab: Vocabulary,
  kind: VocabularyKind,
  term: string,
): string[] {
  if (kind === "type") return vocab.types.get(term)?.synonyms ?? [];
  if (kind === "tag") return vocab.tagEntries.get(term)?.synonyms ?? [];
  return vocab.relations.get(term)?.synonyms ?? [];
}

/**
 * The primary term a written term or synonym resolves to. Case-insensitive and
 * trimmed, but otherwise exact: fuzzy matching belongs in `proposeTerm`, where
 * a human decides.
 */
export function canonicalizeTerm(
  vocab: Vocabulary,
  kind: VocabularyKind,
  written: string,
): string | undefined {
  const needle = written.trim().toLowerCase();
  if (!needle) return undefined;
  for (const term of termsOf(vocab, kind)) {
    if (term.toLowerCase() === needle) return term;
    for (const syn of synonymsOf(vocab, kind, term)) {
      if (syn.trim().toLowerCase() === needle) return term;
    }
  }
  return undefined;
}

export function isKnownTerm(
  vocab: Vocabulary,
  kind: VocabularyKind,
  written: string,
): boolean {
  return canonicalizeTerm(vocab, kind, written) !== undefined;
}

/** One curated entry of any kind, for management views. */
export interface VocabularyEntryView {
  term: string;
  description?: string;
  synonyms: string[];
  default_tier?: Tier;
  default_review_interval?: string;
  curation_cap?: Curation;
  role?: RelationRole;
  /** Relations: the name read from the target (ADR 0044). */
  reverse?: string;
}

/**
 * The synonym that marked a contradiction before relation terms had a
 * `role`. Still honoured when no term claims the role, so a
 * vocabulary written then keeps working.
 */
export const CONTRADICTION_SYNONYM = "contradicts";

/** The terms that claim each role; more than one is a conflict. */
export function relationRoleClaims(
  vocab: Vocabulary,
): Map<RelationRole, string[]> {
  const out = new Map<RelationRole, string[]>();
  for (const [term, entry] of vocab.relations) {
    if (!entry.role) continue;
    out.set(entry.role, [...(out.get(entry.role) ?? []), term]);
  }
  return out;
}

/**
 * The relation term that carries `role`, or undefined when none does (or
 * when several claim it: then the vocabulary is wrong, and the gate says
 * so on the next write).
 */
export function termForRole(
  vocab: Vocabulary,
  role: RelationRole,
): string | undefined {
  const claims = relationRoleClaims(vocab).get(role) ?? [];
  if (claims.length === 1) return claims[0];
  if (claims.length > 1) return undefined;
  if (role === "contradiction") {
    if (vocab.relations.has(CONTRADICTION_SYNONYM))
      return CONTRADICTION_SYNONYM;
    for (const [term, entry] of vocab.relations) {
      if (entry.synonyms?.includes(CONTRADICTION_SYNONYM)) return term;
    }
  }
  return undefined;
}

/** The role of a stored edge type, if any. */
export function relationRole(
  vocab: Vocabulary,
  term: string,
): RelationRole | undefined {
  for (const role of [
    "contradiction",
    "exception",
    "supersedes",
    "refinement",
    "parallel",
    "related",
  ] as const) {
    if (termForRole(vocab, role) === term) return role;
  }
  return undefined;
}

/** One name under which an edge type can be read (ADR 0044). */
export interface RelationName {
  /** What is read: the term, or its `reverse`. */
  name: string;
  /** The stored type. */
  term: string;
  /** True: read from the target, the edge goes the other way round. */
  reversed: boolean;
}

/**
 * Every name an edge type is read under, for a reader that names an edge
 * from either end (the suggester, ADR 0087, point 4).
 * A type that reads the same both ways appears once. A reverse name that
 * is also another term, a synonym or another type's reverse is left out
 * (fail-closed): from that name alone nobody can tell which edge is meant,
 * nor which way round. Names compare like terms: trimmed, any case.
 */
export function relationNames(vocab: Vocabulary): RelationName[] {
  const key = (s: string): string => s.trim().toLowerCase();
  const uses = new Map<string, number>();
  const bump = (s: string): void => {
    uses.set(key(s), (uses.get(key(s)) ?? 0) + 1);
  };
  for (const [term, entry] of vocab.relations) {
    bump(term);
    for (const syn of entry.synonyms ?? []) bump(syn);
    if (entry.reverse && key(entry.reverse) !== key(term)) bump(entry.reverse);
  }
  const out: RelationName[] = [];
  for (const term of termsOf(vocab, "relation")) {
    out.push({ name: term, term, reversed: false });
    const reverse = vocab.relations.get(term)?.reverse?.trim();
    if (!reverse || key(reverse) === key(term)) continue;
    if ((uses.get(key(reverse)) ?? 0) > 1) continue;
    out.push({ name: reverse, term, reversed: true });
  }
  return out;
}

export function vocabularyEntry(
  vocab: Vocabulary,
  kind: VocabularyKind,
  term: string,
): VocabularyEntryView | undefined {
  if (kind === "type") {
    const entry = vocab.types.get(term);
    if (!entry) return undefined;
    return {
      term,
      ...(entry.description ? { description: entry.description } : {}),
      synonyms: entry.synonyms ?? [],
      ...(entry.default_tier ? { default_tier: entry.default_tier } : {}),
      ...(entry.default_review_interval
        ? { default_review_interval: entry.default_review_interval }
        : {}),
      ...(entry.curation_cap ? { curation_cap: entry.curation_cap } : {}),
    };
  }
  if (kind === "relation") {
    const entry = vocab.relations.get(term);
    if (!entry) return undefined;
    return {
      term,
      ...(entry.description ? { description: entry.description } : {}),
      synonyms: entry.synonyms ?? [],
      ...(entry.role ? { role: entry.role } : {}),
      ...(entry.reverse ? { reverse: entry.reverse } : {}),
    };
  }
  if (!vocab.tags.has(term)) return undefined;
  return { term, synonyms: synonymsOf(vocab, "tag", term) };
}

/** A YAML list node as strings. */
function stringItems(seq: unknown): string[] {
  return (seq as { toJSON: () => unknown }).toJSON() as string[];
}

/** The term name of a vocabulary list item (a map or a bare scalar). */
function itemName(item: unknown, nameKey: string): string {
  if (isMap(item)) return String(item.get(nameKey) ?? "");
  return String((item as { value?: unknown }).value ?? item);
}

/**
 * Removes a term, including where it is another term's synonym. Only called
 * for unused terms; removing a used one would make its notes fail the commit
 * gate.
 */
export function removeTermFromVocabularyMarkdown(
  markdown: string,
  kind: VocabularyKind,
  term: string,
): string {
  const fmMatch = FRONTMATTER_RE.exec(markdown);
  if (!fmMatch) return markdown;
  const rest = markdown.slice(fmMatch[0].length);
  // biome-ignore lint/style/noNonNullAssertion: group 1 of FRONTMATTER_RE is not optional, so a match always has it.
  const doc = parseYamlDoc(fmMatch[1]!);
  const vocabMap = doc.get("vocabulary");
  if (!isMap(vocabMap)) return markdown;
  const list = (vocabMap as YAMLMap).get(LIST_KEY[kind]);
  if (!isSeq(list)) return markdown;
  const nameKey = NAME_KEY[kind];
  const items = list.items.filter((item) => itemName(item, nameKey) !== term);

  // A merge leaves the term as another entry's synonym; remove it there too.
  for (const item of items) {
    if (!isMap(item)) continue;
    const synonyms = item.get("synonyms");
    if (!isSeq(synonyms)) continue;
    const kept = stringItems(synonyms).filter(
      (s) => s.toLowerCase() !== term.toLowerCase(),
    );
    if (kept.length === 0) item.delete("synonyms");
    else item.set("synonyms", kept);
  }

  (list as YAMLSeq).items = items;
  return `---\n${String(doc).trimEnd()}\n---\n${rest}`;
}

/** Sets or corrects a term's one-line description ("" removes it). */
export function setTermDescriptionInVocabularyMarkdown(
  markdown: string,
  kind: VocabularyKind,
  term: string,
  description: string,
): string {
  return setTermFieldInVocabularyMarkdown(
    markdown,
    kind,
    term,
    "description",
    description === "" ? null : description,
  );
}

/**
 * Sets or removes (`null`) one field of a curated term in the vocabulary
 * file, keeping everything else as written: its description, or a type's
 * `default_review_interval` (ADR 0081).
 */
export function setTermFieldInVocabularyMarkdown(
  markdown: string,
  kind: VocabularyKind,
  term: string,
  field: "description" | "default_review_interval" | "role",
  value: string | null,
): string {
  const fmMatch = FRONTMATTER_RE.exec(markdown);
  if (!fmMatch) throw new WriteRuleError(`${term}: no frontmatter to edit`,
      { reason: "vocab_no_frontmatter", params: { term } },
    );
  const rest = markdown.slice(fmMatch[0].length);
  // biome-ignore lint/style/noNonNullAssertion: group 1 of FRONTMATTER_RE is not optional, so a match always has it.
  const doc = parseYamlDoc(fmMatch[1]!);
  const vocabMap = doc.get("vocabulary");
  if (!isMap(vocabMap)) throw new WriteRuleError(`no vocabulary block`,
      { reason: "vocab_no_block" },
    );
  const list = (vocabMap as YAMLMap).get(LIST_KEY[kind]);
  if (!isSeq(list)) throw new WriteRuleError(`no ${kind} list`,
      { reason: "vocab_no_list", params: { kind } },
    );

  const keyName = NAME_KEY[kind];
  const items = (list as YAMLSeq).items as unknown[];
  const idx = items.findIndex((item) => itemName(item, keyName) === term);
  if (idx < 0) {
    throw new WriteRuleError(`"${term}" is not in the ${kind} vocabulary`, {
      reason: "term_unknown",
      params: { term: String(term), kind: String(kind) },
    });
  }

  // A bare scalar entry must become a map to carry a description.
  let map: YAMLMap;
  const item = items[idx];
  if (isMap(item)) {
    map = item;
  } else {
    map = new Document({ [keyName]: term }).contents as YAMLMap;
    items[idx] = map;
  }
  if (value === null) map.delete(field);
  else map.set(field, value);

  return `---\n${String(doc).trimEnd()}\n---\n${rest}`;
}

/** The text embedded for near-miss detection: term, synonyms, description. */
export function embeddableText(
  vocab: Vocabulary,
  kind: VocabularyKind,
  term: string,
): string {
  const desc = describeTerm(vocab, kind, term);
  const syn = synonymsOf(vocab, kind, term);
  return [term, ...syn, desc ?? ""].filter(Boolean).join(" — ");
}

export interface AddTermArgs {
  kind: VocabularyKind;
  /** The new primary term, or — with `synonymOf` — the alias to register. */
  term: string;
  /** When set, `term` becomes a synonym of this existing primary term. */
  synonymOf?: string;
  description?: string;
  default_tier?: Tier;
  default_review_interval?: string;
  curation_cap?: Curation;
  /** Relations: required for a new primary term (ADR 0044). */
  reverse?: string;
}

const LIST_KEY: Record<VocabularyKind, string> = {
  type: "types",
  tag: "tags",
  relation: "relations",
};
const NAME_KEY: Record<VocabularyKind, string> = {
  type: "type",
  tag: "term",
  relation: "term",
};

/**
 * Adds a term, or a synonym of an existing term, and returns the new file
 * text. Comments and key order are preserved, since the file is hand-written.
 * Whether a term should be added is a human decision (see `proposeTerm`).
 */
export function addTermToVocabularyMarkdown(
  markdown: string,
  args: AddTermArgs,
): string {
  const term = args.term.trim();
  if (!term)
    throw new WriteRuleError("a vocabulary term may not be empty", {
      reason: "term_empty",
    });

  const fmMatch = FRONTMATTER_RE.exec(markdown);
  // biome-ignore lint/style/noNonNullAssertion: group 1 of FRONTMATTER_RE is not optional, so a match always has it.
  const frontText = fmMatch ? fmMatch[1]! : "type: schema";
  const rest = fmMatch ? markdown.slice(fmMatch[0].length) : markdown;

  const doc = parseYamlDoc(frontText);

  // Containers must be YAML nodes: a plain `{}` would break the `.get()`
  // calls below when the first term of a bundle is added.
  if (!isMap(doc.get("vocabulary"))) doc.set("vocabulary", new YAMLMap());
  const vocabMap = doc.get("vocabulary") as YAMLMap;

  const listKey = LIST_KEY[args.kind];
  if (!isSeq(vocabMap.get(listKey))) vocabMap.set(listKey, new YAMLSeq());
  const seq = vocabMap.get(listKey) as {
    items: unknown[];
    add: (v: unknown) => void;
  };

  const nameKey = NAME_KEY[args.kind];
  const findItem = (name: string): unknown =>
    (seq.items as unknown[]).find((item) => {
      if (isMap(item)) return item.get(nameKey) === name;
      const scalar = item as { value?: unknown };
      return typeof scalar.value === "string"
        ? scalar.value === name
        : item === name;
    });

  if (args.synonymOf) {
    const primary = args.synonymOf.trim();
    const item = findItem(primary);
    if (item === undefined) {
      throw new WriteRuleError(
        `cannot add "${term}" as a synonym: "${primary}" is not in the ${args.kind} vocabulary`,
        {
          reason: "synonym_target_unknown",
          params: {
            term: String(term),
            primary: String(primary),
            kind: String(args.kind),
          },
        },
      );
    }
    // A scalar entry has to grow into a map before it can carry synonyms.
    let map: YAMLMap;
    if (isMap(item)) {
      map = item;
    } else {
      const idx = (seq.items as unknown[]).indexOf(item);
      const fresh = new Document({ [nameKey]: primary }).contents as YAMLMap;
      (seq.items as unknown[])[idx] = fresh;
      map = fresh;
    }
    const existing = map.get("synonyms");
    const list = isSeq(existing) ? stringItems(existing) : [];
    const listed = (s: string): boolean =>
      list.some((x) => x.toLowerCase() === s.toLowerCase());
    if (!listed(term)) list.push(term);

    // In a merge the term is still a primary entry. Remove that entry, so the
    // name is not recorded twice, and keep its synonyms.
    const ownEntry = findItem(term);
    if (ownEntry !== undefined) {
      if (isMap(ownEntry)) {
        const inherited = ownEntry.get("synonyms");
        if (isSeq(inherited)) {
          for (const s of stringItems(inherited)) {
            if (s.toLowerCase() !== primary.toLowerCase() && !listed(s)) {
              list.push(s);
            }
          }
        }
      }
      (seq as { items: unknown[] }).items = (seq.items as unknown[]).filter(
        (i) => i !== ownEntry,
      );
    }

    map.set("synonyms", list);
  } else {
    if (findItem(term) !== undefined) {
      throw new WriteRuleError(
        `"${term}" is already in the ${args.kind} vocabulary`,
        {
          reason: "term_exists",
          params: { term: String(term), kind: String(args.kind) },
        },
      );
    }
    const record: Record<string, unknown> = { [nameKey]: term };
    if (args.kind === "relation") {
      const reverse = args.reverse?.trim();
      if (!reverse) {
        throw new WriteRuleError(
          `the relation "${term}" needs \`reverse\`: its name read from the ` +
            `target (ADR 0044), e.g. «abgelöst durch» for «ersetzt»; the term ` +
            `itself when it reads the same both ways`,
          { reason: "vocab_reverse_required", params: { term: String(term) } },
        );
      }
      record.reverse = reverse;
    }
    if (args.description) record.description = args.description;
    if (args.kind === "type") {
      if (args.default_tier) record.default_tier = args.default_tier;
      if (args.default_review_interval) {
        record.default_review_interval = args.default_review_interval;
      }
      if (args.curation_cap) record.curation_cap = args.curation_cap;
    }
    seq.add(record);
  }

  const newFront = String(doc).trimEnd();
  return `---\n${newFront}\n---\n${rest.replace(/^\n+/, "")}`;
}
