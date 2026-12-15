import type {
  Actor,
  ApprovalStamp,
  Edge,
  EdgeApproval,
  EdgeState,
  ParsedDocument,
  Section,
  SectionState,
} from "./types.js";
import { WriteRuleError } from "./ports.js";
import { listSections } from "./markdown.js";
import { isSectionId } from "./ids.js";

/**
 * Edges between sections (§M3, ADR 0068, point 7).
 *
 * Three kinds, one of them stored:
 *
 *  1. **Structural** (parent/child/prev/next/sibling): computed from the
 *     heading order on read. Never stored — the headings are the truth, and a
 *     stored copy was a second truth the gate had to keep in step.
 *  2. **Mentions**: computed from the links in the body on read, for the same
 *     reason.
 *  3. **Typed edges** from the curated relation vocabulary: stored ONCE, in
 *     `edges` of the owning section, as `{ type, to, state, note? }`. The far end
 *     learns about them from the index (backlinks). The former mirror copy at
 *     the far end is gone: two copies of one edge, in two files, meant every
 *     edge write touched two files and a crash between them was a
 *     contradiction.
 *
 * Edges have no trust of their own (§2.4). Adding or removing one reopens
 * both ends for review (`reason: edge`).
 */

/** The structural relation names; derived, never stored. */
export const STRUCTURAL_RELATIONS = [
  "parent",
  "child",
  "prev",
  "next",
  "sibling",
] as const;
export type StructuralRelation = (typeof STRUCTURAL_RELATIONS)[number];

/** Names computed on read; refused by `set_relation`. */
export function isStructuralRelation(rel: string): boolean {
  return (STRUCTURAL_RELATIONS as readonly string[]).includes(rel);
}

export function isDerivedRelation(rel: string): boolean {
  return (
    isStructuralRelation(rel) || rel === "mentions" || rel === "mentioned_by"
  );
}

/**
 * A resolved reference to one section. `bundleId` is the stable identity;
 * `file` is where the section lives (filled in by the resolver; empty when
 * only the bundle is known).
 */
export interface Ref {
  bundleId?: string;
  file: string;
  sectionId: string;
}

/** True when a target string is written in the bundle-id form. */
export function isBundleRef(target: string): boolean {
  return /^bnd_[0-9a-f]{6}(?:[0-9a-f]{2})*:sec-[0-9a-f]{6}/.test(target);
}

/**
 * Formats the stored address of an edge: `sec-…` within the same file,
 * otherwise `bnd_…:sec-…`. A path is never stored: files move, bundle and
 * section ids do not.
 */
export function formatTo(ref: Ref, selfFile: string): string {
  if (ref.file === selfFile || (!ref.bundleId && !ref.file)) {
    return ref.sectionId;
  }
  if (!ref.bundleId) {
    throw new WriteRuleError(
      `an edge into another file needs the target's bundle id ` +
        `(bnd_xxxxxx:sec-xxxxxx); ${ref.file} is not in a bundle`,
      { reason: "reference_invalid", params: { target: ref.file } },
    );
  }
  return `${ref.bundleId}:${ref.sectionId}`;
}

/** A human-readable form of a reference, for messages. */
export function formatRef(ref: Ref): string {
  return ref.bundleId
    ? `${ref.bundleId}:${ref.sectionId}`
    : `${ref.file}#${ref.sectionId}`;
}

/**
 * Parses a reference. Accepted spellings:
 *
 *   sec-b1e8d4                     same file
 *   bnd_7f3a91:sec-b1e8d4          the stored cross-file form
 *   path/to/note.md#sec-b1e8d4     input only (tools, links); never stored
 *   #sec-b1e8d4                    same file, input only
 */
export function parseRef(
  target: string,
  selfFile: string,
  /**
   * The root of the bundle `selfFile` lies in ("" for the repo root). Needed
   * for the bundle-relative OKF form `/path.md#sec-…`; without it such a
   * reference keeps no file and is found by its id (index or bundle scan).
   */
  bundleRoot?: string,
): Ref | null {
  if (isSectionId(target)) return { file: selfFile, sectionId: target };
  if (target.startsWith("/")) {
    // OKF §6.1: absolute = bundle-relative.
    const hash = target.lastIndexOf("#");
    if (hash < 0) return null;
    const sectionId = target.slice(hash + 1);
    if (!isSectionId(sectionId)) return null;
    const rel = target.slice(1, hash);
    if (bundleRoot === undefined || rel === "") {
      return { file: rel === "" ? selfFile : "", sectionId };
    }
    return { file: bundleRoot ? `${bundleRoot}/${rel}` : rel, sectionId };
  }
  const colon = target.indexOf(":");
  if (colon > 0 && isBundleRef(target)) {
    const bundleId = target.slice(0, colon);
    const sectionId = target.slice(colon + 1);
    if (!isSectionId(sectionId)) return null;
    return { bundleId, file: "", sectionId };
  }
  const hash = target.lastIndexOf("#");
  if (hash < 0) return null;
  const file = target.slice(0, hash) || selfFile;
  const sectionId = target.slice(hash + 1);
  if (!isSectionId(sectionId)) return null;
  return { file, sectionId };
}

/** A stable key for deduplicating references. */
export function refKey(ref: Ref): string {
  return formatRef(ref);
}

/** The reference of a stored edge (file empty for cross-file edges). */
export function refOfEdge(
  edge: Pick<Edge, "to"> & Partial<Edge>,
  selfFile: string,
): Ref | null {
  return parseRef(edge.to, selfFile);
}

export function findEdge(
  edges: readonly Edge[] | undefined,
  type: string,
  to: string,
): Edge | undefined {
  return (edges ?? []).find((e) => e.type === type && e.to === to);
}

/**
 * Adds an edge: `confirmed` from a human, `proposed` from an agent. Adding
 * an edge that is marked `removed` revives it. Idempotent.
 */
export function addEdge(
  edges: readonly Edge[] | undefined,
  type: string,
  to: string,
  state: EdgeState,
  note?: string,
): Edge[] {
  const out = (edges ?? []).map((e) => ({ ...e }));
  const existing = out.find((e) => e.type === type && e.to === to);
  if (!existing) {
    const clean = note === undefined ? undefined : normalizeEdgeNote(note);
    out.push({ type, to, state, ...(clean ? { note: clean } : {}) });
    return out;
  }
  if (existing.state === "removed") {
    // Set again after an agent asked to remove it: a new act. A note given
    // now replaces the old one; without one, the old note stays.
    existing.state = state;
    const clean = note === undefined ? undefined : normalizeEdgeNote(note);
    if (clean !== undefined) existing.note = clean;
  } else if (state === "confirmed") {
    existing.state = state;
  }
  return out;
}

/** The longest note an edge may have: one line, read next to the link. */
export const EDGE_NOTE_MAX = 200;

/**
 * An edge note as stored: one line, trimmed, 1–EDGE_NOTE_MAX characters.
 * One line because it stands in the section's line of the file header; a
 * longer explanation belongs in the text of a section.
 */
export function isEdgeNote(note: string): boolean {
  return (
    note.length > 0 &&
    note.length <= EDGE_NOTE_MAX &&
    note === note.trim() &&
    !/[\n\r]/.test(note)
  );
}

/**
 * Trims a note and checks it; an empty note means "no note" (undefined).
 * Refuses a note that is too long or spans lines, instead of cutting it:
 * a cut sentence can say the opposite of the whole one.
 */
export function normalizeEdgeNote(note: string): string | undefined {
  const clean = note.trim();
  if (clean === "") return undefined;
  if (!isEdgeNote(clean)) {
    throw new WriteRuleError(
      `an edge note is one line of at most ${EDGE_NOTE_MAX} characters ` +
        `(got ${clean.length}${/[\n\r]/.test(clean) ? ", several lines" : ""})`,
      {
        reason: "edge_note_invalid",
        params: { max: String(EDGE_NOTE_MAX) },
      },
    );
  }
  return clean;
}

/**
 * Sets or removes (`null` or empty) the note of an existing edge. The edge's
 * state is kept: changing a note neither confirms a proposal nor withdraws a
 * confirmation.
 *
 * A confirmed edge's note is changed by a person only. The note explains a
 * link a person vouched for; an agent rewriting it would put words in that
 * person's mouth. An agent may change the note of a proposal (its own
 * reasoning).
 */
export function setEdgeNote(
  edges: readonly Edge[] | undefined,
  type: string,
  to: string,
  note: string | null,
  actor: Actor,
): { edges: Edge[]; changed: boolean } {
  const out = (edges ?? []).map((e) => ({ ...e }));
  const edge = out.find((e) => e.type === type && e.to === to);
  if (!edge || edge.state === "removed") {
    throw new WriteRuleError(
      `there is no edge "${type}" to ${to} here to annotate`,
      { reason: "edge_missing", params: { rel: type, target: to } },
    );
  }
  if (edge.state === "confirmed" && actor !== "human") {
    throw new WriteRuleError(
      `the note of a confirmed edge is changed by a person only: it explains ` +
        `a link a person vouched for. Propose a new edge instead.`,
      { reason: "edge_note_human_only" },
    );
  }
  const clean = note === null ? undefined : normalizeEdgeNote(note);
  if (clean === edge.note) return { edges: out, changed: false };
  if (clean === undefined) delete edge.note;
  else edge.note = clean;
  return { edges: out, changed: true };
}

/**
 * Removes an edge. The removal of a mere proposal, or one by a judging path
 * (`immediate`: settle_relation, resolve_contradiction), drops it at once.
 * Otherwise a confirmed edge is only marked `removed`: a removed edge
 * shrinks the responsibility hull of autonomous maintenance, so a person
 * who may confirm settles it (settle_relation).
 *
 * This holds for a person too (ADR 0048, point 2):
 * `delete_relation` writes, it does not judge.
 */
export function removeEdge(
  edges: readonly Edge[] | undefined,
  type: string,
  to: string,
  immediate: boolean,
): Edge[] {
  const out = (edges ?? []).map((e) => ({ ...e }));
  const existing = out.find((e) => e.type === type && e.to === to);
  if (!existing) {
    throw new WriteRuleError(
      `no "${type}" edge to ${to} exists, so it cannot be removed`,
      { reason: "edge_missing", params: { rel: type, target: to } },
    );
  }
  if (immediate || existing.state === "proposed") {
    return out.filter((e) => !(e.type === type && e.to === to));
  }
  existing.state = "removed";
  return out;
}

/**
 * A person's decision on one open edge (`settle_relation`): a proposal
 * (`proposed`) or an agent's wish to remove a confirmed edge (`removed`).
 * `confirm` makes it confirmed (a removal wish: the edge stays); `reject`
 * drops it (a removal wish: the edge goes). A confirmed edge is refused
 * (`edge_not_open`): this path is for whoever may confirm, who may not
 * change what already holds
 * (docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-88b88e0).
 */
export function settleEdge(
  edges: readonly Edge[] | undefined,
  type: string,
  to: string,
  decision: "confirm" | "reject",
  opts: {
    /**
     * The edge is confirmed, but one of the two texts has changed since
     * (ADR 0048, point 4): it is open again, for a new confirmation or a
     * rejection.
     */
    lapsed?: boolean;
    /** The stamp a confirmation carries, for roles that bind one (ADR 0048). */
    confirmation?: ApprovalStamp;
  } = {},
): Edge[] {
  const out = (edges ?? []).map((e) => ({ ...e }));
  const existing = out.find((e) => e.type === type && e.to === to);
  if (!existing) {
    throw new WriteRuleError(
      `no "${type}" edge to ${to} exists, so there is nothing to settle`,
      { reason: "edge_missing", params: { rel: type, target: to } },
    );
  }
  // Fail-closed: anything but an open edge is refused, also an edge
  // without a state (written before edge states existed counts as
  // confirmed, `pendingEdges`).
  if (existing.state !== "proposed" && existing.state !== "removed" && !opts.lapsed) {
    throw new WriteRuleError(
      `the "${type}" edge to ${to} is confirmed; nothing waits for a decision`,
      { reason: "edge_not_open", params: { rel: type, target: to } },
    );
  }
  if (decision === "reject") {
    return out.filter((e) => !(e.type === type && e.to === to));
  }
  existing.state = "confirmed";
  if (opts.confirmation) existing.confirmation = { ...opts.confirmation };
  return out;
}

/** The edges a human must look at before confirming a section. */
export function pendingEdges(state: SectionState | undefined): Edge[] {
  return (state?.edges ?? []).filter((e) => e.state !== "confirmed");
}

/**
 * Settles a section's edges at its confirmation: `removed` edges go;
 * `proposed` ones become `confirmed` if their far end is confirmed. An edge
 * into an unconfirmed (or dangling) section stays a proposal until that
 * section is reviewed too — confirming one end does not vouch for what the
 * other end says.
 */
export function settleEdgesOnReview(
  edges: readonly Edge[] | undefined,
  selfFile: string,
  isConfirmed: (ref: Ref) => boolean,
  /**
   * Which edges a confirmation of the section settles on the way: only
   * edges without a role (ADR 0048, point 3); the others stay as they are
   * and wait for settle_relation. Without it: all.
   */
  settles: (e: Edge) => boolean = () => true,
): Edge[] | undefined {
  const out: Edge[] = [];
  for (const e of edges ?? []) {
    if (!settles(e)) {
      out.push({ ...e });
      continue;
    }
    if (e.state === "removed") continue;
    if (e.state === "confirmed") {
      out.push({ ...e });
      continue;
    }
    const ref = refOfEdge(e, selfFile);
    out.push(ref && isConfirmed(ref) ? { ...e, state: "confirmed" } : { ...e });
  }
  return out.length > 0 ? out : undefined;
}

/** An edge computed on read or stored, for listing and indexing. */
export interface ResolvedEdge {
  rel: string;
  /** Stored form (`sec-…` / `bnd_…:sec-…`) for typed edges; ref for others. */
  ref: Ref;
  origin: "structure" | "text" | "stored";
  state?: EdgeState;
  /** Typed edges only: why the two belong together. */
  note?: string;
  /** Typed edges only: an exception's request and approval (ADR 0047). */
  approval?: EdgeApproval;
  /** Typed edges only: who confirmed it, on which texts (ADR 0048). */
  confirmation?: ApprovalStamp;
}

/**
 * The structural edges of one file, from its heading levels:
 *
 * - parent  : nearest preceding section with a smaller level.
 * - child   : the inverse, in document order.
 * - prev/next: adjacent sections under the same parent.
 * - sibling : every other section under the same parent.
 */
export function deriveStructuralEdges(
  doc: ParsedDocument,
  file: string,
): Map<string, ResolvedEdge[]> {
  const sections: Section[] = listSections(doc).filter((s) => s.id);
  const out = new Map<string, ResolvedEdge[]>();
  for (const s of sections) out.set(s.id, []);

  const add = (from: string, rel: string, to: string): void => {
    // biome-ignore lint/style/noNonNullAssertion: every section got an entry in `out` before `add` is called.
    out.get(from)!.push({
      rel,
      ref: { file, sectionId: to },
      origin: "structure",
    });
  };

  const parentOf = new Map<string, string | null>();
  const stack: Section[] = [];
  for (const s of sections) {
    for (let top = stack.at(-1); top && top.depth >= s.depth; top = stack.at(-1)) {
      stack.pop();
    }
    const parent = stack.at(-1) ?? null;
    parentOf.set(s.id, parent ? parent.id : null);
    if (parent) {
      add(s.id, "parent", parent.id);
      add(parent.id, "child", s.id);
    }
    stack.push(s);
  }

  const TOP_LEVEL = "\u0000root";
  const groups = new Map<string, string[]>();
  for (const s of sections) {
    const key = parentOf.get(s.id) ?? TOP_LEVEL;
    const list = groups.get(key) ?? [];
    list.push(s.id);
    groups.set(key, list);
  }
  for (const ids of groups.values()) {
    ids.forEach((id, i) => {
      const before = ids[i - 1];
      if (before !== undefined) add(id, "prev", before);
      const after = ids[i + 1];
      if (after !== undefined) add(id, "next", after);
      for (const other of ids) {
        if (other !== id) add(id, "sibling", other);
      }
    });
  }
  return out;
}

/**
 * References in a section body, which is authoritative for mention edges:
 *   [label](other-note.md#sec-b1e8d4)   a markdown link
 *   [label](bnd_7f3a91:sec-b1e8d4)      a bundle-id link
 *   #sec-b1e8d4                          a bare jump mark (same file)
 */
export function extractMentions(
  body: string,
  selfFile: string,
  /** See `parseRef`: resolves `/path.md#sec-…`. */
  bundleRoot?: string,
): Ref[] {
  const refs: Ref[] = [];
  const seen = new Set<string>();
  const add = (raw: string): void => {
    const ref = parseRef(raw, selfFile, bundleRoot);
    if (!ref) return;
    const key = formatRef(ref);
    if (seen.has(key)) return;
    seen.add(key);
    refs.push(ref);
  };

  const linkRe = /\]\(\s*([^)\s]*#?sec-[0-9a-f]{6,})\s*\)/g;
  for (const m of body.matchAll(linkRe)) {
    // biome-ignore lint/style/noNonNullAssertion: group 1 of linkRe is not optional, so a match always has it.
    const raw = m[1]!;
    if (raw.includes("#") || isBundleRef(raw)) add(raw);
  }

  // Bare jump-marks, but never the `{#sec-…}` heading-attribute spelling.
  const bareRe = /(^|[^{\w/])(#sec-[0-9a-f]{6,})/g;
  // biome-ignore lint/style/noNonNullAssertion: group 2 of bareRe is not optional, so a match always has it.
  for (const m of body.matchAll(bareRe)) add(m[2]!);

  return refs;
}

/**
 * All edges of one section: structural, mentions and stored ones, in that
 * order. Self-references are skipped.
 */
export function edgesOfSection(
  doc: ParsedDocument,
  state: SectionState | undefined,
  file: string,
  sectionId: string,
  structural?: Map<string, ResolvedEdge[]>,
  /** See `parseRef`: resolves `/path.md#sec-…` in the body. */
  bundleRoot?: string,
): ResolvedEdge[] {
  const out: ResolvedEdge[] = [
    ...((structural ?? deriveStructuralEdges(doc, file)).get(sectionId) ?? []),
  ];
  const body = doc.sections.find((s) => s.id === sectionId)?.body ?? "";
  for (const ref of extractMentions(body, file, bundleRoot)) {
    if (ref.file === file && ref.sectionId === sectionId) continue;
    out.push({ rel: "mentions", ref, origin: "text" });
  }
  for (const e of state?.edges ?? []) {
    const ref = refOfEdge(e, file);
    if (!ref) continue;
    out.push({
      rel: e.type,
      ref,
      origin: "stored",
      state: e.state,
      ...(e.note !== undefined ? { note: e.note } : {}),
      ...(e.approval !== undefined ? { approval: e.approval } : {}),
      ...(e.confirmation !== undefined ? { confirmation: e.confirmation } : {}),
    });
  }
  return out;
}

/**
 * The href taflux writes for a link in a section body:
 *   `#sec-…`            same file
 *   `/path.md#sec-…`    same bundle — OKF's bundle-relative form (§6.1), so
 *                       other OKF readers can follow it
 *   `bnd_…:sec-…`       another bundle: OKF has no form for that
 */
export function linkHref(
  to: { file: string; sectionId: string; bundleId?: string },
  fromFile: string,
  bundles: {
    from: { path: string; bundle_id: string } | null;
    to: { path: string; bundle_id: string } | null;
  },
): string {
  if (to.file === fromFile) return `#${to.sectionId}`;
  const target = bundles.to;
  const same =
    bundles.from && target && bundles.from.bundle_id === target.bundle_id;
  if (same) {
    const root = target.path;
    const rel = root ? to.file.slice(root.length + 1) : to.file;
    return `/${rel}#${to.sectionId}`;
  }
  const id = to.bundleId ?? bundles.to?.bundle_id;
  if (!id) {
    throw new WriteRuleError(
      `a link into another file needs the target's bundle id; ${to.file} is not in a bundle`,
      { reason: "reference_invalid", params: { target: to.file } },
    );
  }
  return `${id}:${to.sectionId}`;
}

/**
 * Rewrites the targets of the links in `body` for which `map` gives a new
 * href (it gets the parsed reference); the link texts stay. Returns the body
 * unchanged when nothing matches.
 */
export function rewriteLinks(
  body: string,
  selfFile: string,
  bundleRoot: string | undefined,
  map: (ref: Ref, raw: string) => string | undefined,
): string {
  return body.replace(
    /\]\(\s*([^)\s]*#?sec-[0-9a-f]{6,})\s*\)/g,
    (whole, raw: string) => {
      if (!(raw.includes("#") || isBundleRef(raw))) return whole;
      const ref = parseRef(raw, selfFile, bundleRoot);
      const next = ref ? map(ref, raw) : undefined;
      return next === undefined ? whole : `](${next})`;
    },
  );
}
