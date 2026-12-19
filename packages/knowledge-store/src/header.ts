import { parse as parseYaml } from "yaml";
import { SOURCE_KEY, STATE_KEY } from "./header-keys.js";
import { parseDocument, serializeDocument } from "./markdown.js";
import { WriteRuleError } from "./ports.js";
import type {
  AiReview,
  Classification,
  Edge,
  FileVerified,
  Frame,
  Generated,
  NoteDefaults,
  NoteState,
  ParsedDocument,
  ProposedChange,
  Quarantine,
  Reopened,
  SectionLastChange,
  SectionState,
  SourceEntry,
  SourceTaflux,
  VerifiedEntry,
} from "./types.js";

/**
 * The `taflux-okf/2` header (ADR 0068, points 1 to 4 and 14; key names
 * ADR 0097): reading it into a model and
 * writing it back in ONE canonical form.
 *
 * Canonical means deterministic: the same data gives byte-identical text, so
 * the commit gate can check a header by parsing and re-serialising it
 * (§2.4). Any deviation — a reordered key, a multi-line section entry, a
 * comment, an unknown key — is a rejected commit, even when it is harmless in
 * content. The price is that hand edits must match the serialiser; the gain is
 * that "one section is one line" holds for every diff and every `grep`.
 *
 * The serialiser is hand-written rather than `yaml.stringify` with options:
 * the library has no switch for "flow style for exactly these nodes, block
 * for those", and its output for a given input is not a contract across
 * versions. Scalars are checked against the library parser instead (see
 * `plainIsSafe`), so the two can never disagree about what a string means.
 */

export const PROFILE = "taflux-okf/2";

export { SOURCE_KEY, STATE_KEY };

/** File-level keys in canonical order (§2.2). Nothing else is allowed (E3). */
export const FILE_KEYS = [
  "type",
  "title",
  "description",
  // OKF v0.3 §4.1: the asset the concept describes. Kept as written; only
  // an import sets it (ADR 0096, point 6).
  "resource",
  "tags",
  "status",
  "generated",
  "verified",
  "stale_after",
  "sources",
  "x-taflux-state",
] as const;

/**
 * The top-level keys of the MODEL (`NoteHeader`): the same as FILE_KEYS,
 * but the taflux block is `taflux` in the code and `x-taflux-state` in the
 * file. Only the reader and the serialiser know the file's name.
 */
const MODEL_KEYS: readonly string[] = FILE_KEYS.map((k) => (k === STATE_KEY ? "taflux" : k));

/** Keys of the taflux block (`x-taflux-state:`) in canonical order. */
export const TAFLUX_KEYS = [
  "profile",
  "classification",
  "proposed_location",
  "proposal_for",
  "proposal_base",
  "proposal_reason",
  "defaults",
  "omitted",
  "links_removed",
  "sections",
] as const;

/**
 * Section-line keys in canonical order (§2.3), with three additions: `type` after `id` (the section owns its type), `quarantine`
 * after `curation`, and `previous` last.
 */
export const SECTION_KEYS = [
  "id",
  "type",
  "validity",
  "superseded_by",
  "retention",
  "tier",
  "classification",
  "classification_confirmed_at",
  "curation",
  "quarantine",
  "owner",
  "review_interval",
  "scope",
  "origin",
  "sources",
  "monitor",
  "reopened",
  "verified",
  "last_change",
  "ai_review",
  "frame",
  "proposed_changes",
  "edges",
  "rejected_edges",
  "previous",
] as const;

const NESTED_KEYS = {
  generated: ["by", "at"],
  fileVerified: ["by", "at"],
  verified: ["by", "at", "hash"],
  last_change: ["by", "at", "hash"],
  reopened: ["at", "reason", "by"],
  quarantine: ["by", "at", "token"],
  edge: ["type", "to", "state", "note", "approval", "confirmation"],
  // ADR 0048: one flow map per rejected edge, under `rejected_edges`.
  rejectedEdge: ["type", "to", "by", "at", "s", "t"],
  // ADR 0047: one flow map per edge stays one line.
  approval: ["requested", "approved", "rejected"],
  approvalStamp: ["by", "at", "s", "t", "note"],
  proposal: ["key", "from", "to", "reason", "at"],
  ai_review: ["status", "checked_at", "evidence", "chain"],
  frame: ["features", "hash"],
  defaults: ["owner", "review_interval", "curation_cap"],
  omitted: ["count", "reasons"],
  source: ["id", "resource", "title", "author", "usage_count", "last_modified", SOURCE_KEY],
  sourceTaflux: ["doc", "version", "hash", "researched_at", "query", "imported_with"],
} satisfies Record<string, readonly string[]>;

/** Keys whose values are always quoted (§2.4: hashes in quotes). */
const ALWAYS_QUOTED = new Set(["hash", "s", "t"]);

/** The whole header as a model. Derived fields are included as stored. */
export interface NoteHeader {
  type?: string;
  title?: string;
  description?: string;
  resource?: string;
  tags?: string[];
  status?: string;
  generated?: Generated;
  verified?: FileVerified[];
  stale_after?: string;
  sources?: SourceEntry[];
  taflux?: {
    profile?: string;
    classification?: Classification;
    proposed_location?: string;
    proposal_for?: string;
    proposal_base?: string;
    proposal_reason?: string;
    defaults?: NoteDefaults;
    /**
     * Export only (§6 step 4): how many sections the export left out, and
     * why. Never in the repository; the gate refuses it there.
     */
    omitted?: { count: number; reasons: string[] };
    /**
     * Export only, with `--links remove` (ADR 0098): how many links to
     * sections outside the export were removed from the text. Never in
     * the repository; the gate refuses it there.
     */
    links_removed?: number;
    sections: SectionState[];
  };
}

// ---------------------------------------------------------------------------
// Scalars
// ---------------------------------------------------------------------------

/**
 * Whether `s` may be written unquoted. Decided by the YAML parser itself, in
 * both contexts a value can stand in (block and flow), so the serialiser never
 * writes a plain scalar the parser would read as something else (`yes`,
 * `1e3`, `null`, `a: b`, `x, y`).
 */
function plainIsSafe(s: string, flow: boolean): boolean {
  if (s === "" || s !== s.trim()) return false;
  if (/[\n\r\t#"'`]/.test(s)) return false;
  if (/^[-?:{}[\],&*!|>%@]/.test(s)) return false;
  if (flow && /[{}[\],]/.test(s)) return false;
  try {
    const block = parseYaml(`k: ${s}`) as Record<string, unknown>;
    if (block?.k !== s) return false;
    if (looksLikeYaml11Scalar(s)) return false;
    if (!flow) return true;
    const inFlow = parseYaml(`{ k: ${s} }`) as Record<string, unknown>;
    return inFlow?.k === s;
  } catch {
    return false;
  }
}

/**
 * Whether a YAML 1.1 parser reads `s` as a boolean, a number or null. OKF
 * v0.3 §4 asks producers to quote values that look like those: a reader on
 * YAML 1.1 (PyYAML, for one) reads an unquoted `title: yes` as `true`,
 * though YAML 1.2 reads it as text. Instants are left out on purpose: §5
 * requires readers to accept them unquoted, and quoting them would rewrite
 * the header of every file (ADR 0096, point 5).
 */
function looksLikeYaml11Scalar(s: string): boolean {
  const v = (parseYaml(`k: ${s}`, { version: "1.1" }) as Record<string, unknown> | null)?.k;
  return typeof v === "boolean" || typeof v === "number" || v === null;
}

function emitScalar(value: unknown, key?: string, flow = true): string {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new WriteRuleError(`header: ${String(value)} is not a number`, {
        reason: "header_not_number",
        params: { value: String(value) },
      });
    }
    return String(value);
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value !== "string") {
    throw new WriteRuleError(`header: cannot serialise a ${typeof value} as a scalar${key ? ` (${key})` : ""}`, {
      reason: "header_scalar",
      params: { valueType: typeof value, key: key ?? "" },
    });
  }
  if (key !== undefined && ALWAYS_QUOTED.has(key)) return JSON.stringify(value);
  // JSON's double-quoted string is a valid YAML double-quoted scalar.
  return plainIsSafe(value, flow) ? value : JSON.stringify(value);
}

// ---------------------------------------------------------------------------
// Flow collections
// ---------------------------------------------------------------------------

function emitFlowValue(value: unknown, key: string | undefined): string {
  if (Array.isArray(value)) {
    // List items carry no key and are recognised by shape; a rejected edge
    // has the shape of a verification entry, so it is named by its list.
    const itemKey = key === "rejected_edges" ? "rejected_edge" : undefined;
    return `[${value.map((v) => emitFlowValue(v, itemKey)).join(", ")}]`;
  }
  if (value !== null && typeof value === "object") {
    const order = nestedOrderFor(key, value as Record<string, unknown>);
    return emitFlowMap(value as Record<string, unknown>, order);
  }
  return emitScalar(value, key);
}

/**
 * The key order for a nested map, by the key it stands under. Unknown nested
 * maps are rejected rather than sorted, so a new field cannot slip in without
 * a decision about its place.
 */
function nestedOrderFor(key: string | undefined, obj: Record<string, unknown>): readonly string[] {
  switch (key) {
    case "generated":
      return NESTED_KEYS.generated;
    case "reopened":
      return NESTED_KEYS.reopened;
    case "last_change":
      return NESTED_KEYS.last_change;
    case "quarantine":
      return NESTED_KEYS.quarantine;
    case "ai_review":
      return NESTED_KEYS.ai_review;
    case "frame":
      return NESTED_KEYS.frame;
    case "defaults":
      return NESTED_KEYS.defaults;
    case "omitted":
      return NESTED_KEYS.omitted;
    case SOURCE_KEY:
      return NESTED_KEYS.sourceTaflux;
    case "approval":
      return NESTED_KEYS.approval;
    case "requested":
    case "approved":
    case "rejected":
    case "confirmation":
      return NESTED_KEYS.approvalStamp;
    case "rejected_edge":
      return NESTED_KEYS.rejectedEdge;
    default:
      break;
  }
  // List items carry no key; recognise them by shape.
  if ("hash" in obj && "by" in obj) return NESTED_KEYS.verified;
  if ("by" in obj && "at" in obj) return NESTED_KEYS.fileVerified;
  if ("type" in obj && "to" in obj) return NESTED_KEYS.edge;
  if ("key" in obj && "to" in obj) return NESTED_KEYS.proposal;
  if ("resource" in obj) return NESTED_KEYS.source;
  if ("id" in obj && "validity" in obj) return SECTION_KEYS;
  throw new WriteRuleError(`header: no canonical key order for a map under "${key ?? "(list item)"}"`, {
    reason: "header_map_order",
    params: { key: key ?? "(list item)" },
  });
}

function emitFlowMap(obj: Record<string, unknown>, order: readonly string[]): string {
  const parts: string[] = [];
  for (const k of order) {
    const v = obj[k];
    if (v === undefined || v === null) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    parts.push(`${k}: ${emitFlowValue(v, k)}`);
  }
  const extra = Object.keys(obj).filter((k) => !order.includes(k) && obj[k] !== undefined);
  if (extra.length > 0) {
    throw new WriteRuleError(`header: unknown key(s) ${extra.map((k) => `"${k}"`).join(", ")}`, {
      reason: "header_unknown_key",
      params: { keys: extra.join(", ") },
    });
  }
  return parts.length === 0 ? "{}" : `{ ${parts.join(", ")} }`;
}

// ---------------------------------------------------------------------------
// Serialiser
// ---------------------------------------------------------------------------

/**
 * The canonical header text, without the `---` delimiters, ending in "\n".
 *
 *  - file level in block style, in the order of FILE_KEYS;
 *  - `tags` as one flow list; `generated` as one flow map;
 *  - `verified` and `sources` entries one flow line each;
 *  - `x-taflux-state.sections` one flow line per section, keys in SECTION_KEYS order;
 *  - optional keys left out, never written empty.
 */
export function serializeHeader(h: NoteHeader): string {
  const lines: string[] = [];
  const top = h as unknown as Record<string, unknown>;
  const extra = Object.keys(top).filter((k) => !MODEL_KEYS.includes(k) && top[k] !== undefined);
  if (extra.length > 0) throw unknownTopLevel(extra);

  if (h.type !== undefined) lines.push(`type: ${emitScalar(h.type, undefined, false)}`);
  if (h.title !== undefined) lines.push(`title: ${emitScalar(h.title, undefined, false)}`);
  if (h.description !== undefined) {
    lines.push(`description: ${emitScalar(h.description, undefined, false)}`);
  }
  if (h.resource !== undefined) lines.push(`resource: ${emitScalar(h.resource, undefined, false)}`);
  if (h.tags !== undefined && h.tags.length > 0) {
    lines.push(`tags: ${emitFlowValue(h.tags, "tags")}`);
  }
  if (h.status !== undefined) lines.push(`status: ${emitScalar(h.status, undefined, false)}`);
  if (h.generated !== undefined) {
    lines.push(`generated: ${emitFlowValue(h.generated, "generated")}`);
  }
  if (h.verified !== undefined && h.verified.length > 0) {
    lines.push("verified:");
    for (const v of h.verified) {
      lines.push(`  - ${emitFlowMap(v as unknown as Record<string, unknown>, NESTED_KEYS.fileVerified)}`);
    }
  }
  if (h.stale_after !== undefined) {
    lines.push(`stale_after: ${emitScalar(h.stale_after, undefined, false)}`);
  }
  if (h.sources !== undefined && h.sources.length > 0) {
    lines.push("sources:");
    for (const s of h.sources) {
      // The model keeps taflux's pointer as `taflux`; the file names it
      // SOURCE_KEY.
      const { taflux: pointer, ...rest } = s;
      const entry: Record<string, unknown> = pointer === undefined ? rest : { ...rest, [SOURCE_KEY]: pointer };
      lines.push(`  - ${emitFlowMap(entry, NESTED_KEYS.source)}`);
    }
  }
  if (h.taflux !== undefined) {
    const t = h.taflux as unknown as Record<string, unknown>;
    const extraT = Object.keys(t).filter((k) => !(TAFLUX_KEYS as readonly string[]).includes(k) && t[k] !== undefined);
    if (extraT.length > 0) {
      throw new WriteRuleError(`header: unknown key(s) under ${STATE_KEY}: ${extraT.join(", ")}`, {
        reason: "header_unknown_key",
        params: { keys: extraT.join(", ") },
      });
    }
    lines.push(`${STATE_KEY}:`);
    if (h.taflux.profile !== undefined) {
      lines.push(`  profile: ${emitScalar(h.taflux.profile, undefined, false)}`);
    }
    if (h.taflux.classification !== undefined) {
      lines.push(`  classification: ${emitScalar(h.taflux.classification, undefined, false)}`);
    }
    if (h.taflux.proposed_location !== undefined) {
      lines.push(`  proposed_location: ${emitScalar(h.taflux.proposed_location, undefined, false)}`);
    }
    for (const key of ["proposal_for", "proposal_base", "proposal_reason"] as const) {
      const v = h.taflux[key];
      if (v !== undefined) lines.push(`  ${key}: ${emitScalar(v, undefined, false)}`);
    }
    if (h.taflux.defaults !== undefined && Object.values(h.taflux.defaults).some((v) => v !== undefined)) {
      lines.push(`  defaults: ${emitFlowValue(h.taflux.defaults, "defaults")}`);
    }
    if (h.taflux.omitted !== undefined) {
      lines.push(`  omitted: ${emitFlowValue(h.taflux.omitted, "omitted")}`);
    }
    if (h.taflux.links_removed !== undefined) {
      lines.push(`  links_removed: ${h.taflux.links_removed}`);
    }
    if (h.taflux.sections.length === 0) {
      lines.push("  sections: []");
    } else {
      lines.push("  sections:");
      for (const s of h.taflux.sections) {
        lines.push(`    - ${emitFlowMap(s as unknown as Record<string, unknown>, SECTION_KEYS)}`);
      }
    }
  }
  return `${lines.join("\n")}\n`;
}

// ---------------------------------------------------------------------------
// Reader
// ---------------------------------------------------------------------------

/**
 * Reads a parsed frontmatter object into the header model. Tolerant: values of
 * the wrong shape are dropped rather than thrown, so a broken file can still
 * be listed and repaired. Strictness lives in the gate, which re-serialises
 * the model and compares: whatever this reader dropped shows up there as a
 * difference. `unknown` lists top-level keys outside FILE_KEYS.
 */
export function readHeader(fm: Record<string, unknown>): {
  header: NoteHeader;
  unknown: string[];
} {
  const h: NoteHeader = {};
  const unknown = Object.keys(fm).filter((k) => !(FILE_KEYS as readonly string[]).includes(k));
  const str = (v: unknown): string | undefined =>
    typeof v === "string" ? v : v instanceof Date ? isoOf(v) : undefined;

  const typeText = str(fm.type);
  if (typeText !== undefined) h.type = typeText;
  const titleText = str(fm.title);
  if (titleText !== undefined) h.title = titleText;
  const description = str(fm.description);
  if (description !== undefined) h.description = description;
  const resource = str(fm.resource);
  if (resource !== undefined) h.resource = resource;
  // OKF v0.3 §11.2: one item counts as a list of one, and a text under
  // `tags` is one tag, never split at commas.
  const tagList = listOf(fm.tags);
  if (tagList.length > 0) {
    h.tags = tagList.filter((t): t is string => typeof t === "string");
  }
  const statusText = str(fm.status);
  if (statusText !== undefined) h.status = statusText;
  const gen = asRecord(fm.generated);
  if (gen && typeof gen.by === "string") {
    h.generated = { by: gen.by, at: str(gen.at) ?? "" };
  }
  const ver = fm.verified;
  // OKF §5.2: a bare mapping is a one-element list.
  const verList = Array.isArray(ver) ? ver : ver ? [ver] : [];
  if (verList.length > 0) {
    h.verified = verList
      .map(asRecord)
      .filter((v): v is Record<string, unknown> => v !== undefined)
      .map((v) => ({ by: String(v.by ?? ""), at: str(v.at) ?? "" }));
  }
  const staleAfter = str(fm.stale_after);
  if (staleAfter !== undefined) h.stale_after = staleAfter;
  const sourceList = listOf(fm.sources);
  if (sourceList.length > 0) {
    h.sources = sourceList
      .map(asRecord)
      .filter((s): s is Record<string, unknown> => s !== undefined)
      .map(readSource);
  }
  const t = asRecord(fm[STATE_KEY]);
  if (t) {
    const sections = Array.isArray(t.sections)
      ? (t.sections as unknown[])
          .map(asRecord)
          .filter((s): s is Record<string, unknown> => s !== undefined)
          .map(readSection)
      : [];
    h.taflux = { sections };
    if (typeof t.profile === "string") h.taflux.profile = t.profile;
    if (typeof t.classification === "string") {
      h.taflux.classification = t.classification as Classification;
    }
    if (typeof t.proposed_location === "string") {
      h.taflux.proposed_location = t.proposed_location;
    }
    for (const key of ["proposal_for", "proposal_base", "proposal_reason"] as const) {
      if (typeof t[key] === "string") h.taflux[key] = t[key] as string;
    }
    const d = asRecord(t.defaults);
    if (d) h.taflux.defaults = pick(d, NESTED_KEYS.defaults) as NoteDefaults;
    const o = asRecord(t.omitted);
    if (o) {
      h.taflux.omitted = {
        count: Number(o.count ?? 0),
        reasons: Array.isArray(o.reasons) ? (o.reasons as string[]) : [],
      };
    }
    if (t.links_removed !== undefined) h.taflux.links_removed = Number(t.links_removed);
    for (const k of Object.keys(t)) {
      if (!(TAFLUX_KEYS as readonly string[]).includes(k)) {
        unknown.push(`${STATE_KEY}.${k}`);
      }
    }
  }
  return { header: h, unknown };
}

function readSource(s: Record<string, unknown>): SourceEntry {
  const out = pick(
    s,
    NESTED_KEYS.source.filter((k) => k !== SOURCE_KEY),
  ) as unknown as SourceEntry;
  const t = asRecord(s[SOURCE_KEY]);
  if (t) out.taflux = pick(t, NESTED_KEYS.sourceTaflux) as SourceTaflux;
  // Keep unknown keys so the gate's round trip notices them. A key named
  // `taflux` (the name before ADR 0097) would land on the model's pointer;
  // it is dropped instead, which the round trip notices as well.
  for (const k of Object.keys(s)) {
    if (!NESTED_KEYS.source.includes(k) && k !== "taflux") {
      (out as unknown as Record<string, unknown>)[k] = s[k];
    }
  }
  return out;
}

function readSection(s: Record<string, unknown>): SectionState {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s)) {
    if (v === null || v === undefined) continue;
    switch (k) {
      case "verified":
        out[k] = Array.isArray(v)
          ? v
              .map(asRecord)
              .filter((e): e is Record<string, unknown> => e !== undefined)
              .map(
                (e) =>
                  ({
                    by: String(e.by ?? ""),
                    at: isoish(e.at),
                    hash: String(e.hash ?? ""),
                  }) satisfies VerifiedEntry,
              )
          : v;
        break;
      case "last_change": {
        const c = asRecord(v);
        out[k] = c
          ? ({
              by: String(c.by ?? ""),
              at: isoish(c.at),
              hash: String(c.hash ?? ""),
            } satisfies SectionLastChange)
          : v;
        break;
      }
      case "reopened": {
        const r = asRecord(v);
        out[k] = r
          ? ({
              at: isoish(r.at),
              reason: r.reason,
              ...(r.by !== undefined ? { by: String(r.by) } : {}),
            } as Reopened)
          : v;
        break;
      }
      case "quarantine": {
        const q = asRecord(v);
        out[k] = q
          ? ({
              by: String(q.by ?? ""),
              at: isoish(q.at),
              token: String(q.token ?? ""),
            } satisfies Quarantine)
          : v;
        break;
      }
      case "edges":
        out[k] = Array.isArray(v)
          ? v
              .map(asRecord)
              .filter((e): e is Record<string, unknown> => e !== undefined)
              .map((e) => {
                const edge = pick(e, NESTED_KEYS.edge);
                // A note that YAML reads as a number or a date stays text.
                if (edge.note !== undefined) edge.note = String(edge.note);
                if (edge.approval !== undefined) {
                  edge.approval = readApproval(edge.approval);
                }
                if (edge.confirmation !== undefined) {
                  edge.confirmation = readStamp(edge.confirmation);
                }
                return edge as unknown as Edge;
              })
          : v;
        break;
      case "rejected_edges":
        // ADR 0048. Unknown keys are kept (the serialiser refuses them).
        out[k] = Array.isArray(v) ? v.map((e) => readStamp(e)) : v;
        break;
      case "proposed_changes":
        out[k] = Array.isArray(v)
          ? v
              .map(asRecord)
              .filter((e): e is Record<string, unknown> => e !== undefined)
              .map((e) => {
                const p = pick(e, NESTED_KEYS.proposal);
                if (p.at !== undefined) p.at = isoish(p.at);
                return p as unknown as ProposedChange;
              })
          : v;
        break;
      case "ai_review": {
        const r = asRecord(v);
        out[k] = r ? (pick(r, NESTED_KEYS.ai_review) as unknown as AiReview) : v;
        break;
      }
      case "frame": {
        const r = asRecord(v);
        out[k] = r ? (pick(r, NESTED_KEYS.frame) as unknown as Frame) : v;
        break;
      }
      case "classification_confirmed_at":
        out[k] = isoish(v);
        break;
      default:
        // Unknown keys are kept: the serialiser refuses them, which is how
        // the gate learns about them.
        out[k] = v;
    }
  }
  return out as unknown as SectionState;
}

/**
 * The approval block of an edge (ADR 0047). Values are made text (a date
 * YAML reads stays its ISO form); unknown keys are kept, so the serialiser
 * refuses them and the gate learns of them. Not a map: kept as it is, for
 * the same reason.
 */
function readApproval(v: unknown): unknown {
  const a = asRecord(v);
  if (!a) return v;
  const out: Record<string, unknown> = {};
  for (const [k, raw] of Object.entries(a)) {
    if (raw === null || raw === undefined) continue;
    const stamp = asRecord(raw);
    if (!stamp) {
      out[k] = raw;
      continue;
    }
    const st: Record<string, unknown> = {};
    for (const [sk, sv] of Object.entries(stamp)) {
      if (sv === null || sv === undefined) continue;
      st[sk] = sk === "at" ? isoish(sv) : typeof sv === "object" ? sv : String(sv);
    }
    out[k] = st;
  }
  return out;
}

/**
 * One stamp (an edge's confirmation, a rejected edge; ADR 0048): values made
 * text, `at` in its ISO form. Not a map: kept as it is, so the gate learns
 * of it.
 */
function readStamp(v: unknown): unknown {
  const st = asRecord(v);
  if (!st) return v;
  const out: Record<string, unknown> = {};
  for (const [k, raw] of Object.entries(st)) {
    if (raw === null || raw === undefined) continue;
    out[k] = k === "at" ? isoish(raw) : typeof raw === "object" ? raw : String(raw);
  }
  return out;
}

function pick(obj: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    const v = obj[k];
    if (v === undefined || v === null) continue;
    out[k] = v instanceof Date ? isoOf(v) : v;
  }
  return out;
}

/**
 * A list field as a list (OKF v0.3 §11.2): absent, null and empty are none;
 * a single item is a list of one.
 */
function listOf(v: unknown): unknown[] {
  if (v === undefined || v === null || v === "") return [];
  return Array.isArray(v) ? v : [v];
}

function unknownTopLevel(keys: readonly string[]): WriteRuleError {
  return new WriteRuleError(
    `header: unknown top-level key(s) ${keys.map((k) => `"${k}"`).join(", ")}; ` +
      `everything taflux records goes under \`${STATE_KEY}:\` (ADR 0097)`,
    { reason: "header_unknown_key", params: { keys: keys.join(", ") } },
  );
}

function asRecord(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
}

function isoOf(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function isoish(v: unknown): string {
  if (v instanceof Date) return isoOf(v);
  return typeof v === "string" ? v : String(v ?? "");
}

// ---------------------------------------------------------------------------
// Document glue
// ---------------------------------------------------------------------------

const FRONTMATTER_RE = /^---\n([\s\S]*?)\n?---\n?/;

/** The raw header text between the delimiters, or null without one. */
export function rawHeaderText(source: string): string | null {
  const m = FRONTMATTER_RE.exec(source);
  if (!m) return null;
  // biome-ignore lint/style/noNonNullAssertion: group 1 of FRONTMATTER_RE is not optional, so a match always has it.
  const inner = m[1]!;
  return inner === "" ? "" : inner.endsWith("\n") ? inner : `${inner}\n`;
}

/** The header model of a parsed document. */
export function headerOf(doc: ParsedDocument): NoteHeader {
  return readHeader(doc.frontmatter).header;
}

/** The primary taflux state of a note (what the write paths change). */
export function noteStateOf(doc: ParsedDocument): NoteState {
  const h = headerOf(doc);
  const out: NoteState = { sections: h.taflux?.sections ?? [] };
  if (h.taflux?.defaults) out.defaults = h.taflux.defaults;
  if (h.taflux?.proposed_location) {
    out.proposed_location = h.taflux.proposed_location;
  }
  for (const key of ["proposal_for", "proposal_base", "proposal_reason"] as const) {
    const v = h.taflux?.[key];
    if (v) out[key] = v;
  }
  if (h.sources && h.sources.length > 0) out.sources = h.sources;
  return out;
}

/**
 * Replaces the document's header with `header`, serialised canonically. The
 * body stays byte-for-byte. A ParsedDocument serialises from its AST, so
 * mutating `frontmatter` has no effect; use this instead.
 */
export function withHeader(doc: ParsedDocument, header: NoteHeader): ParsedDocument {
  const source = serializeDocument(doc);
  const m = FRONTMATTER_RE.exec(source);
  const body = m ? source.slice(m[0].length) : source;
  const separatedBody = body === "" ? "" : body.startsWith("\n") ? body : `\n${body}`;
  return parseDocument(`---\n${serializeHeader(header)}---\n${separatedBody}`);
}

/**
 * Round trip of the header (§2.4, gate step 5): parse + serialise must give
 * the stored text byte for byte. Returns the canonical text on mismatch.
 */
export function canonicalHeaderMismatch(source: string): string | null {
  const raw = rawHeaderText(source);
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = parseYaml(raw);
  } catch {
    return "(unparsable)";
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return "(not a mapping)";
  }
  // Unknown top-level keys are a mismatch, named. Checked on the file's own
  // keys: the model calls the taflux block `taflux`, so a file still
  // carrying a key `taflux` must not pass as the block.
  const unknownKeys = Object.keys(parsed as object).filter((k) => !(FILE_KEYS as readonly string[]).includes(k));
  if (unknownKeys.length > 0) return `(${unknownTopLevel(unknownKeys).message})`;
  const { header } = readHeader(parsed as Record<string, unknown>);
  let canonical: string;
  try {
    canonical = serializeHeader(header);
  } catch (err) {
    return `(${(err as Error).message})`;
  }
  return canonical === raw ? null : canonical;
}
