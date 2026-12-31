import {
  addressableView,
  deriveSection,
  deriveStructuralEdges,
  edgesOfSection,
  headerOf,
  indexedApproval,
  isDerivedRelation,
  isHumanActor,
  listSections,
  noteFingerprint,
  noteStateOf,
  type ParsedDocument,
  parseDocument,
  reviewIntervalOf,
  sectionFingerprint,
  unaddressedSections,
} from "@taflux/knowledge-store";
import type { CatalogLink, CatalogNote, CatalogSection, CatalogTerm } from "@taflux/retrieval";
import { type readView, titleOf } from "../operations/notes.js";
import { reviewFactsOfParsed } from "../operations/review-queue.js";
import { headerWithoutQuarantine, withoutQuarantine } from "../quarantine-guard.js";

/**
 * One note as the directory holds it (Teil C, §9.2/§9.5; Schritt 6):
 * every section, also those in quarantine, with its state as the file has
 * it and what follows from it. Nothing is checked here (§9.5, principle 1):
 * a wrong value goes in as it stands, so the pass does not stop on it.
 */
export function catalogNoteFor(
  path: string,
  md: string,
  blob: string,
  /** `scope`: the bundle's (ADR 0036); absent, `shared`. */
  bundle: { path: string; bundle_id: string; scope?: "local" | "shared" } | null,
  /** Doubled ids are reported, not swallowed (§9.2). */
  report?: (line: string) => void,
  /** The text parsed already (`parseDocument(md)`), if at hand. */
  parsedAlready?: ParsedDocument,
): CatalogNote {
  // Parsed once (Schritt 10: four times before, 2.4 ms a
  // note): the addressable view, the text outside taflux and the review
  // facts all come from this.
  const parsed = parsedAlready ?? parseDocument(md);
  const doc = addressableView(parsed);
  const note = noteStateOf(doc);
  const header = headerOf(doc);
  const fileType = typeof header.type === "string" ? header.type : null;
  const structural = deriveStructuralEdges(doc, path);
  const sections: CatalogSection[] = [];
  const links: CatalogLink[] = [];
  const terms: CatalogTerm[] = [];
  const seen = new Set<string>();

  terms.push(...termsOfNote(doc, note));
  // What the review list shows of each section (layout 4, Schritt 10):
  // the same function the list uses on a changed file.
  const facts = reviewFactsOfParsed(parsed);

  listSections(doc).forEach((s, position) => {
    if (!s.id) return;
    if (seen.has(s.id)) {
      report?.(`catalog: ${path}: section id ${s.id} appears twice`);
      return;
    }
    seen.add(s.id);
    const state = note.sections.find((x) => x.id === s.id);
    // The section's own review interval, or its note's: never the
    // vocabulary's default for the type (ADR 0034).
    // That default is added where it is asked for; so a change to the
    // vocabulary changes no row here, and nothing is read again.
    const interval = state ? reviewIntervalOf(state, note, undefined, undefined) : undefined;
    const d = deriveSection(state ?? {}, s.body, interval);
    // The latest human confirmation by time, as derive.ts takes it
    // (`last_reviewed`). Until Schritt 10 the last line of the
    // list: the same as long as the server appends, but not after a list
    // edited by hand or joined in a git merge, and the editor's filter
    // «confirmed before» and «last confirmed» go by the time.
    const lastVerified = d.last_reviewed
      ? (state?.verified ?? []).find((v) => isHumanActor(v.by) && v.at === d.last_reviewed)
      : undefined;
    const classification = state?.classification ?? "secret";
    const type = state?.type ?? fileType;
    sections.push({
      section_id: s.id,
      position,
      depth: s.depth,
      title: s.title,
      body: s.body,
      type: type ?? null,
      validity: state?.validity ?? "current",
      superseded_by: state?.superseded_by ?? null,
      tier: state?.tier ?? "informational",
      classification,
      classification_confirmed_at: state?.classification_confirmed_at ?? null,
      curation: state?.curation ?? "human_only",
      owner: state?.owner ?? note.defaults?.owner ?? null,
      review_interval: interval ?? null,
      trust: d.trust,
      okf: d.okf,
      fingerprint: sectionFingerprint(s.title, s.body, classification),
      quarantine_by: state?.quarantine?.by ?? null,
      quarantine_at: state?.quarantine?.at ?? null,
      reopened_reason: state?.reopened?.reason ?? null,
      reopened_at: state?.reopened?.at ?? null,
      verified_by: lastVerified?.by ?? null,
      verified_at: lastVerified?.at ?? null,
      last_reviewed: d.last_reviewed ?? null,
      last_valid_at: lastValidOf(d),
      review: (facts.get(s.id) as unknown as Record<string, unknown> | undefined) ?? null,
      last_change_by: state?.last_change?.by ?? null,
      last_change_at: state?.last_change?.at ?? null,
      last_change_hash: state?.last_change?.hash ?? null,
      agent_rewrite_of: state?.previous ?? null,
      has_proposals: (state?.proposed_changes?.length ?? 0) > 0,
      origin: state?.origin ?? null,
      // Where the rule holds (ADR 0036): the bundle's, as ruleScopeOf
      // takes it (ADR 0049, point 2; layout 9).
      scope: bundle?.scope ?? "shared",
    });
    for (const e of edgesOfSection(doc, state, path, s.id, structural, bundle?.path)) {
      // Structural edges (parent, child, sibling) follow from the
      // headings; they are not something anyone points at.
      if (e.origin === "structure") continue;
      links.push({
        src_section_id: s.id,
        kind: e.origin === "text" ? "reference" : "edge",
        rel: e.origin === "text" ? null : e.rel,
        state: e.state ?? null,
        origin: e.origin,
        dst_bundle_id: e.ref.bundleId ?? null,
        dst_section_id: e.ref.sectionId,
        note: e.note ?? null,
        // ADR 0047: times and fingerprints, never who asked or decided.
        approval: indexedApproval(e.approval),
      });
    }
  });

  return {
    path,
    bundle_id: bundle?.bundle_id ?? "",
    // As list_notes names it (Schritt 10).
    title: titleOf(path, doc),
    own_title: typeof doc.frontmatter.title === "string" && doc.frontmatter.title.trim() !== "",
    // As list_notes counts it for a person (operations/notes.ts).
    unaddressed: unaddressedSections(parsed).length,
    type: fileType,
    proposal_for: note.proposal_for ?? null,
    blob,
    fingerprint: noteFingerprint(md),
    agent_sources: agentSourcesOf(parsed),
    sections,
    links,
    terms,
  };
}

/** The entries of `sources` an agent may see, without anything but what it needs to cite them. */
function agentSourcesOf(parsed: ParsedDocument): CatalogNote["agent_sources"] {
  const { hidden } = withoutQuarantine(parsed);
  const listed = headerWithoutQuarantine(parsed, hidden).sources;
  return (Array.isArray(listed) ? listed : []).flatMap((x: unknown) => {
    const s = x as { id?: unknown; title?: unknown; resource?: unknown } | null;
    if (typeof s?.id !== "string") return [];
    return [
      {
        id: s.id,
        ...(typeof s.title === "string" ? { title: s.title } : {}),
        ...(typeof s.resource === "string" ? { resource: s.resource } : {}),
      },
    ];
  });
}

/**
 * The terms of one note exactly as list_vocabulary counts them in a file
 * (`countFileUsage`, operations/vocabulary.ts): the note's type and tags
 * from the frontmatter (`section_id` null), each section state's own type,
 * and every edge type in the header that is not derived. The directory
 * (Schritt 7) and `term_usage` (§6, Frage 7) both count from here; a test
 * holds the counts equal to those over the files.
 */
export function termsOfNote(doc: ReturnType<typeof readView>, note: ReturnType<typeof noteStateOf>): CatalogTerm[] {
  const terms: CatalogTerm[] = [];
  const fmType = doc.frontmatter.type;
  if (typeof fmType === "string" && fmType.trim()) {
    terms.push({ section_id: null, kind: "type", term: fmType });
  }
  const fmTags = doc.frontmatter.tags;
  if (Array.isArray(fmTags)) {
    for (const t of fmTags) {
      if (typeof t === "string") terms.push({ section_id: null, kind: "tag", term: t });
    }
  }
  for (const st of note.sections) {
    if (st.type) terms.push({ section_id: st.id, kind: "type", term: st.type });
    for (const e of st.edges ?? []) {
      if (!isDerivedRelation(e.type)) {
        terms.push({ section_id: st.id, kind: "relation", term: e.type });
      }
    }
  }
  return terms;
}

/**
 * The latest confirmation that counts for the current text (layout 7,
 * Aufgabe D): a person's or an internal run's, after the last reopening
 * (`deriveSection` `human` and `process`). `stale_after` is this plus the
 * review interval. By time, as derive.ts compares instants.
 */
function lastValidOf(d: { human: { at: string }[]; process: { at: string }[] }): string | null {
  let best: string | null = null;
  let bestMs = Number.NEGATIVE_INFINITY;
  for (const e of [...d.human, ...d.process]) {
    const ms = new Date(e.at).getTime();
    if (!Number.isNaN(ms) && ms > bestMs) {
      best = e.at;
      bestMs = ms;
    }
  }
  return best;
}
