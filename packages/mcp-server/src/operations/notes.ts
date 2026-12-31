import {
  addressableView,
  assertAllAddressed,
  bundleTreeProblems,
  deriveSection,
  type FileSystemPort,
  getSection,
  headerOf,
  listSections,
  type NoteDefaults,
  type NoteState,
  noteFingerprint,
  noteStateOf,
  type OkfTier,
  ownerOf,
  type ParsedDocument,
  parseDocument,
  type RuleScope,
  readHeader,
  reviewIntervalOf,
  ruleScopeOf,
  type Section,
  SectionNotFoundError,
  type SectionState,
  seenHash,
  type Trust,
  unaddressedSections,
  type Vocabulary,
  WriteRuleError,
} from "@taflux/knowledge-store";
import { loadBundleMap } from "../bundle-registry.js";
import { headerWithoutQuarantine, withoutQuarantine } from "../quarantine-guard.js";

/**
 * Read operations on notes: `list_notes`, `read_note`, `read_section`, and the
 * parsing rules shared by all reads and writes.
 */

/** Reserved and non-knowledge paths (§3, §6.4 list_notes). */
const RESERVED_RE = /(^|\/)(index|log)\.md$|(^|\/)schema\//;
const VIEWS_RE = /(^|\/)_views\//;

export function isKnowledgeFile(rel: string): boolean {
  return rel.endsWith(".md") && !RESERVED_RE.test(rel) && !VIEWS_RE.test(rel);
}

export interface NoteListing {
  file: string;
  title: string;
  /** Humans only: number of sections without a stored id; absent when zero. */
  unaddressed?: number;
  /** Humans only: the file lies outside every bundle, so nothing may be written. */
  outside_bundles?: true;
}

/**
 * `list_notes`. Agents do not see files outside every bundle or without any
 * addressed section, nor one whose sections all wait in quarantine (ADR
 * 0128). Humans see every file, with those problems flagged.
 */
export async function listNotes(
  fs: FileSystemPort,
  prefix?: string,
  opts: { human?: boolean } = {},
): Promise<NoteListing[]> {
  const files = await fs.listFiles(prefix ?? ".");
  const bundles = await loadBundleMap(fs);
  const bundlePaths = [...bundles.bundlePaths()];
  const notes: NoteListing[] = [];
  for (const rel of files) {
    if (!isKnowledgeFile(rel)) continue;
    if (prefix && !rel.startsWith(prefix.replace(/\/+$/, ""))) continue;
    const text = await fs.readFile(rel);
    const parsed = text === null ? null : parseDocument(text);
    // The title too comes from what an agent may see: without a title of its
    // own, a note is named after its first heading.
    const doc = parsed && !opts.human ? withoutQuarantine(parsed).doc : parsed;
    const readable = doc ? addressableView(doc).sections.length : 0;
    const foreign = doc ? unaddressedSections(doc).length : 0;
    const outside = bundles.size > 0 && bundleTreeProblems(bundlePaths, [rel]).length > 0;
    if (!opts.human && (outside || readable === 0)) continue;
    notes.push({
      file: rel,
      title: titleOf(rel, doc),
      ...(opts.human && foreign > 0 ? { unaddressed: foreign } : {}),
      ...(opts.human && outside ? { outside_bundles: true as const } : {}),
    });
  }
  return notes.sort((a, b) => a.file.localeCompare(b.file));
}

/**
 * The title a list shows for a note: the header's own title, else the
 * first addressed h1, else the path. Also what the directory stores
 * (catalog-rows.ts, since Schritt 10), so the editor's lists name a note
 * the same way whether they come from here or from the directory.
 */
export function titleOf(rel: string, doc: ParsedDocument | null): string {
  if (!doc) return rel;
  const fmTitle = doc.frontmatter.title;
  if (typeof fmTitle === "string" && fmTitle.trim()) return fmTitle;
  // Only an addressed heading may name the file.
  const h1 = listSections(addressableView(doc)).find((s) => s.depth === 1);
  return h1?.title ?? rel;
}

/**
 * What §3.2 derives for a section, delivered next to the stored state and
 * never mixed into it (entwurf §9.3: `trust` leaves inputs and stored outputs
 * and comes back as a derived value in `structuredContent`).
 */
export interface SectionDerived {
  trust: Trust;
  okf: OkfTier;
  /** `sha256:` of the current body (B). */
  hash: string;
  last_reviewed?: string;
  stale_after?: string;
  /** Owner after the file default. */
  owner?: string;
  review_interval?: string;
  /**
   * Where the rule holds (ADR 0036): the section's own `scope`, else its
   * bundle's, else `shared`. Set by `read_note`, for the editor's marks of
   * contradictions (a contradiction between two `local` rules of
   * different bundles is none).
   */
  scope?: RuleScope;
}

export interface SectionView {
  id: string;
  title: string;
  depth: number;
  body: string;
  state: SectionState;
  derived: SectionDerived;
  /**
   * For people only: the checksum of this title and text, sent back with
   * `confirm_section` (`seenHash`). An agent confirms nothing.
   */
  seen_hash?: string;
  /**
   * The text an agent rewrite replaced, read from the commit in
   * `state.previous` (git keeps it; the header keeps only the pointer).
   */
  previous_body?: string;
}

/**
 * Fills `previous_body` from git for sections that carry `previous`. Without
 * a git that can read history it stays absent: the comparison view then has
 * nothing to show, which is visible, not wrong. For people only: the callers
 * leave it out for an agent (ADR 0110).
 */
export async function withPreviousBodies(
  view: NoteView,
  git: { show?(sha: string, path: string): Promise<string | null> },
): Promise<NoteView> {
  if (!git.show) return view;
  const sections: SectionView[] = [];
  for (const s of view.sections) {
    if (!s.state.previous) {
      sections.push(s);
      continue;
    }
    const old = await git.show(s.state.previous, view.file);
    const body = old ? parseDocument(old).sections.find((x) => x.id === s.id)?.body : undefined;
    sections.push(body !== undefined ? { ...s, previous_body: body } : s);
  }
  return { ...view, sections };
}

/** The derived view of one section. */
export function derivedOf(
  state: SectionState,
  body: string,
  note: NoteState,
  fileType: string | undefined,
  vocab?: Vocabulary,
): SectionDerived {
  const interval = reviewIntervalOf(state, note, vocab, fileType);
  const d = deriveSection(state, body, interval);
  const owner = ownerOf(note, state);
  return {
    trust: d.trust,
    okf: d.okf,
    hash: d.hash,
    ...(d.last_reviewed ? { last_reviewed: d.last_reviewed } : {}),
    ...(d.stale_after ? { stale_after: d.stale_after } : {}),
    ...(owner ? { owner } : {}),
    ...(interval ? { review_interval: interval } : {}),
  };
}

/**
 * A section's stored line, or — for an addressed heading the header does not
 * describe (a broken hand edit the gate would refuse) — the most closed
 * reading: secret, human_only, unconfirmed. Fail-closed, so a missing line
 * never widens what an agent may see.
 */
export function stateOrClosed(note: NoteState, id: string): SectionState {
  return (
    note.sections.find((s) => s.id === id) ?? {
      id,
      validity: "current",
      tier: "informational",
      classification: "secret",
      curation: "human_only",
    }
  );
}

export interface NoteView {
  file: string;
  frontmatter: Record<string, unknown>;
  /** The note's bundle (ADR 0036, with `derived.scope`); absent outside every bundle. */
  bundle_id?: string;
  sections: SectionView[];
  /** `noteFingerprint` of the file as read; the base for moving it. */
  fingerprint: string;
  /**
   * File defaults (`taflux.defaults`): owner, review interval, ceiling for
   * machine care — for sections without their own value. Absent when unset.
   */
  defaults?: NoteDefaults;
  /** Humans only: sections without a stored id (see readNote). */
  unaddressed?: { title: string; depth: number; body: string }[];
}

/**
 * What every read sees: only sections with a stored id (see `addressableView`).
 * Never serialise it.
 */
export function readView(markdown: string): ParsedDocument {
  return addressableView(parseDocument(markdown));
}

/**
 * What every write starts from: the file as on disk, refused if it contains
 * sections without an id, which `normalizeIds` would otherwise silently adopt,
 * or header keys outside the profile, which the serialiser would otherwise
 * silently drop (ADR 0068, point 3).
 */
export function parseForWrite(markdown: string, file: string): ParsedDocument {
  const doc = parseDocument(markdown);
  assertAllAddressed(doc, file);
  const unknown = readHeader(doc.frontmatter).unknown;
  if (unknown.length > 0) {
    throw new WriteRuleError(
      `${file} carries header key(s) outside taflux-okf/2: ${unknown.join(", ")}. ` +
        `A write would drop them; move them under \`taflux:\` by hand or remove them.`,
      { reason: "header_unknown_key", params: { keys: unknown.join(", ") } },
    );
  }
  return doc;
}

/**
 * `read_note`: the addressed sections with their effective state. Sections
 * without a stored id are reported to humans only, as plain text without id
 * or state. Sections in quarantine too are for humans only (ADR 0128); a note
 * that holds nothing else is not there for an agent.
 */
export async function readNote(
  fs: FileSystemPort,
  file: string,
  opts: { human?: boolean; vocab?: Vocabulary } = {},
): Promise<NoteView | null> {
  const md = await fs.readFile(file);
  if (md === null) return null;

  const full = parseDocument(md);
  const seen = opts.human ? undefined : withoutQuarantine(full);
  if (seen?.empty) return null;
  const parsed = seen?.doc ?? full;
  const doc = addressableView(parsed);
  const note = noteStateOf(parsed);
  const fileType = headerOf(parsed).type;
  const bundles = await loadBundleMap(fs);
  const bundleId = bundles.bundleOf(file)?.bundle_id;

  const sections: SectionView[] = listSections(doc).map((s) => {
    const state = stateOrClosed(note, s.id);
    return {
      id: s.id,
      title: s.title,
      depth: s.depth,
      body: s.body,
      state,
      derived: {
        ...derivedOf(state, s.body, note, fileType, opts.vocab),
        scope: ruleScopeOf(bundles, file),
      },
      ...(opts.human ? { seen_hash: seenHash(s.title, s.body) } : {}),
    };
  });

  const foreign = opts.human ? unaddressedSections(parsed) : [];
  const unaddressed = foreign.map((s) => ({
    title: s.title,
    depth: s.depth,
    body: s.body,
  }));
  return {
    file,
    ...(bundleId !== undefined ? { bundle_id: bundleId } : {}),
    frontmatter: seen ? headerWithoutQuarantine(full, seen.hidden) : doc.frontmatter,
    sections,
    // For «changed in the meantime» when moving the note (ADR 0019).
    fingerprint: noteFingerprint(md),
    ...(note.defaults ? { defaults: note.defaults } : {}),
    ...(unaddressed.length ? { unaddressed } : {}),
  };
}

/** `read_section`: one section with its state and derivation. */
export async function readSection(
  fs: FileSystemPort,
  file: string,
  sectionId: string,
  vocab?: Vocabulary,
): Promise<{
  file: string;
  section: Section;
  state: SectionState;
  derived: SectionDerived;
}> {
  const md = await fs.readFile(file);
  if (md === null) {
    throw new SectionNotFoundError(file, sectionId, []);
  }
  const doc = readView(md);
  const section = getSection(doc, sectionId);
  if (!section) {
    throw new SectionNotFoundError(
      file,
      sectionId,
      listSections(doc).map((s) => s.id),
    );
  }
  const note = noteStateOf(doc);
  const state = stateOrClosed(note, sectionId);
  return {
    file,
    section,
    state,
    derived: derivedOf(state, section.body, note, headerOf(doc).type, vocab),
  };
}
