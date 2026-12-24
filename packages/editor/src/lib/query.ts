import type { SectionDerived, SectionState } from "./adapter.js";
import { CLASSIFICATION_ORDER } from "./classification.js";
import { KEY_ALIAS, VALUE_ALIAS } from "./i18n.js";
import { CATEGORIES, type Category } from "./review.js";

/**
 * The editor's query language: free words plus `key:value` filters.
 *
 * The query string is the whole state of a search. The folder tree, the axis
 * pickers and the typed text are displays of it, so they cannot disagree
 * («eine Wahrheit, zwei Anzeigen»).
 *
 * All functions are pure. Input is normalised to canonical English
 * (`klassifizierung:intern` and `classification:internal` parse to the same filter);
 * text written into the field uses the display language (see `setFilter`).
 */

export type AxisKey = "kind" | "classification" | "validity" | "bindingness" | "maintenance" | "reviewed";

export const AXIS_KEYS: readonly AxisKey[] = [
  "kind",
  "classification",
  "validity",
  "bindingness",
  "maintenance",
  "reviewed",
];

/**
 * Query key → field name. Query keys match the axis labels people read
 * (Kind, Classification, Valid …); field names match the header and the
 * tools. `trust` is not stored but derived (`SectionDerived`).
 */
export const AXIS_FIELD: Record<AxisKey, keyof SectionState | "trust"> = {
  kind: "type",
  classification: "classification",
  validity: "validity",
  bindingness: "tier",
  maintenance: "curation",
  reviewed: "trust",
};

/** The closed value sets. `kind` is open (curated vocabulary) and comes from the data. */
export const AXIS_VALUES: Record<Exclude<AxisKey, "kind">, readonly string[]> = {
  classification: CLASSIFICATION_ORDER,
  validity: ["current", "superseded", "retired"],
  bindingness: ["binding", "recommended", "informational"],
  maintenance: ["human_only", "human_on_doubt", "ai_curated"],
  // Derived (entwurf §3.2). `blocked` was a fourth value before taflux-okf/1.
  reviewed: ["unconfirmed", "confirmed_other_text", "confirmed"],
};

/** What the lists know of a section: its stored state and what is derived. */
export interface AxisSource {
  state: SectionState;
  derived: Pick<SectionDerived, "trust" | "last_reviewed">;
}

/**
 * The value a section carries on an axis, with the same defaults `AxesPanel`
 * displays. Filtering on a different default would hide a section that
 * visibly carries the filtered value.
 *
 * A value is missing only in a file written by hand (the parser passes the
 * entry through as it stands). The defaults are the server's
 * (Schritt 10): classification `secret`,
 * bindingness `informational` — what the server applies to such a section
 * (`stateOrClosed`, the directory), and what the lists coming from the
 * server carry.
 */
export function axisValue(row: AxisSource, key: AxisKey): string {
  const state = row.state;
  switch (key) {
    case "kind":
      return state.type ?? "";
    case "classification":
      return state.classification ?? "secret";
    case "validity":
      return state.validity;
    case "bindingness":
      return state.tier ?? "informational";
    case "maintenance":
      return state.curation;
    case "reviewed":
      return row.derived.trust;
  }
}

/** Keys that take a date rather than a value from a list. */
export const DATE_KEYS = ["confirmed", "arrived"] as const;
export type FilterKey = AxisKey | "folder" | "reason" | (typeof DATE_KEYS)[number];

const ALL_KEYS: readonly FilterKey[] = [...AXIS_KEYS, "folder", "reason", ...DATE_KEYS];

export function isFilterKey(k: string): k is FilterKey {
  return (ALL_KEYS as readonly string[]).includes(k);
}

/** Normalise a key to its canonical English form. */
export function normalizeKey(k: string): string {
  const lower = k.toLowerCase();
  return KEY_ALIAS[lower] ?? lower;
}

/**
 * The folder value that names the asker's own area (ADR 0078), resolved by
 * the server: the area's folder carries the identity provider's id, which
 * no person should have to read or type. A real folder name starts with a
 * letter or digit (ADR 0063), so `@` never names one.
 */
export const MY_AREA = "@mine";

/** How `@mine` is written in each language; any of them is read as it. */
export const MY_AREA_ALIASES: readonly string[] = [MY_AREA, "@privat", "@prive", "@privé", "@privato"];

/** Normalise a value. Folders and kinds are data and pass through unchanged. */
export function normalizeValue(key: string, v: string): string {
  if (key === "folder" && MY_AREA_ALIASES.includes(v.toLowerCase())) {
    return MY_AREA;
  }
  if (key === "folder" || key === "kind" || isDateKey(key)) return v;
  const lower = v.toLowerCase();
  return VALUE_ALIAS[lower] ?? lower;
}

function isDateKey(k: string): boolean {
  return (DATE_KEYS as readonly string[]).includes(k);
}

export interface ParsedQuery {
  filters: Partial<Record<FilterKey, string[]>>;
  /** Free words, lower-cased. */
  terms: string[];
}

export function parseQuery(q: string): ParsedQuery {
  const filters: ParsedQuery["filters"] = {};
  const terms: string[] = [];
  for (const w of q.split(/\s+/).filter(Boolean)) {
    const i = w.indexOf(":");
    if (i > 0) {
      const k = normalizeKey(w.slice(0, i));
      const raw = w.slice(i + 1);
      if (isFilterKey(k) && raw !== "") {
        let values = filters[k];
        if (!values) {
          values = [];
          filters[k] = values;
        }
        values.push(normalizeValue(k, raw));
        continue;
      }
    }
    terms.push(w.toLowerCase());
  }
  return { filters, terms };
}

/** How a key and a value are written into the field (display language). */
export interface QueryFormat {
  key: (k: string) => string;
  value: (k: string, v: string) => string;
}

/**
 * Set one filter in the query text, or remove it when `val` is empty.
 *
 * The result ends with a space; otherwise the last filter would count as a
 * word still being typed and open the suggestion view.
 */
export function setFilter(q: string, key: FilterKey, val: string, fmt: QueryFormat): string {
  const parts = q
    .split(/\s+/)
    .filter(Boolean)
    .filter((w) => {
      const i = w.indexOf(":");
      return i <= 0 || normalizeKey(w.slice(0, i)) !== key;
    });
  if (val) parts.push(`${fmt.key(key)}:${fmt.value(key, val)}`);
  return parts.length ? `${parts.join(" ")} ` : "";
}

export function getFilter(q: string, key: FilterKey): string {
  const w = q.split(/\s+/).find((x) => {
    const i = x.indexOf(":");
    return i > 0 && normalizeKey(x.slice(0, i)) === key;
  });
  if (!w) return "";
  return normalizeValue(key, w.slice(w.indexOf(":") + 1));
}

/** Re-write every filter of a query in another display language. */
export function rewriteQuery(q: string, fmt: QueryFormat): string {
  const { filters } = parseQuery(q);
  const words = q
    .split(/\s+/)
    .filter(Boolean)
    .filter((w) => {
      const i = w.indexOf(":");
      return !(i > 0 && isFilterKey(normalizeKey(w.slice(0, i))));
    });
  let out = words.join(" ");
  for (const [k, vs] of Object.entries(filters) as [FilterKey, string[]][]) {
    for (const v of vs) {
      out = `${out.trim()} ${fmt.key(k)}:${fmt.value(k, v)}`.trim();
    }
  }
  return out ? `${out} ` : "";
}

/**
 * The views. `mine` is the own area (ADR 0078): «All notes» there, offered
 * only once the person has an area, so not among the four `CONTEXTS`.
 */
export type Context = "all" | "current" | "review" | "quarantine" | "mine";
export const CONTEXTS: readonly Context[] = ["all", "current", "review", "quarantine"];
/** Every view a route or a stored page may name. */
export const VIEWS: readonly Context[] = [...CONTEXTS, "mine"];

/**
 * Filters implied by a view. They are not written into the query text, so the
 * view cannot disagree with a token someone deleted.
 *
 * `review` implies nothing (unlike the mockup's `reviewed: offen`): the review
 * stack also holds confirmed sections whose confirmation is stale or
 * outdated (editor-ux-konzept-18, A4).
 */
export const CONTEXT_IMPLIES: Record<Context, Partial<Record<AxisKey, string>>> = {
  all: {},
  current: { reviewed: "confirmed", validity: "current" },
  review: {},
  quarantine: {},
  mine: {},
};

/**
 * Whether a list holds every section of the notes it names, in the order of
 * the note: nothing narrows it but folders. A word, another filter or a view
 * with a condition of its own can leave a parent section out.
 */
export function listsWholeNotes(parsed: ParsedQuery, ctx: Context): boolean {
  return (
    (ctx === "all" || ctx === "mine") &&
    parsed.terms.length === 0 &&
    Object.keys(parsed.filters).every((key) => key === "folder")
  );
}

export interface Matchable {
  id: string;
  title: string;
  body: string;
}

/**
 * A word matches title, body or section id. The id matches in every spelling
 * it appears in: `d1a95a`, `sec-d1a95a`, `#sec-d1a95a`.
 */
export function wordHits(s: Matchable, term: string): boolean {
  const hay = foldText(`${s.title} ${s.body} ${s.id}`);
  return hay.includes(foldText(term.replace(/^#/, "")));
}

/**
 * Text and word made comparable: one form for accented letters (NFC), then
 * lower case. Copy of `foldWord` (retrieval catalog.ts), which the server's
 * lists use (`find_sections`, Schritt 10); a test holds both equal.
 */
export function foldText(s: string): string {
  return s.normalize("NFC").toLowerCase();
}

export interface FilterableRow extends Matchable, AxisSource {
  folder: string;
  category?: Category;
}

/** Apply the view's implied values, the parsed filters and the words. */
export function applyQuery<T extends FilterableRow>(
  rows: readonly T[],
  parsed: ParsedQuery,
  ctx: Context,
  /** The own area's folder, for `@mine` (ADR 0078); unknown: matches none. */
  myArea?: string,
): T[] {
  let out = rows.slice();
  for (const [k, v] of Object.entries(CONTEXT_IMPLIES[ctx]) as [AxisKey, string][]) {
    out = out.filter((r) => axisValue(r, k) === v);
  }
  for (const [k, vals] of Object.entries(parsed.filters) as [FilterKey, string[]][]) {
    if ((AXIS_KEYS as readonly string[]).includes(k)) {
      const key = k as AxisKey;
      out = out.filter((r) => vals.includes(axisValue(r, key)));
    } else if (k === "folder") {
      const real = vals.map((v) => (v === MY_AREA ? myArea : v)).filter((v): v is string => v !== undefined);
      out = out.filter((r) => real.some((v) => r.folder === v || r.folder.startsWith(`${v}/`)));
    } else if (k === "reason") {
      const wanted = vals.filter((v): v is Category => (CATEGORIES as readonly string[]).includes(v));
      out = out.filter((r) => r.category !== undefined && wanted.includes(r.category));
    } else if (k === "confirmed" && ctx !== "review") {
      // In the review view the server already applied this as `since`.
      // Elsewhere it keeps sections confirmed before the date, or never.
      const cut = vals[0] ?? "";
      out = out.filter((r) => !r.derived.last_reviewed || r.derived.last_reviewed < cut);
    }
  }
  if (parsed.terms.length) {
    out = out.filter((r) => parsed.terms.every((t) => wordHits(r, t)));
  }
  return out;
}
