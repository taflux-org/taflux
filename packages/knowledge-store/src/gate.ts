import { assertApprovalAuthorship, assertApprovalForm } from "./approval.js";
import {
  assertActor,
  type BundleMap,
  bundleTreeFindings,
  isWithinPath,
  MANIFEST_FILENAME,
  normalizeBundlePath,
} from "./bundles.js";
import { CLASSIFICATION_ORDER } from "./classification.js";
import { assertEdgeJudgementAuthorship, assertEdgeJudgementForm } from "./confirmation.js";
import { foldNote, isHumanActor, isProcessActor } from "./derive.js";
import { isOwner, isReviewInterval } from "./file-defaults.js";
import { footnoteFindings } from "./footnotes.js";
import { canonicalHeaderMismatch, headerOf, noteStateOf, PROFILE, readHeader, STATE_KEY } from "./header.js";
import { findHeadingsInBody, isSectionId, listSections, serializeDocument } from "./markdown.js";
import { WriteRuleError } from "./ports.js";
import { EDGE_NOTE_MAX, isDerivedRelation, isEdgeNote, refOfEdge, refOfStored } from "./relations.js";
import type { Actor, Edge, NoteState, ParsedDocument, SectionState, VerifiedEntry, Vocabulary } from "./types.js";
import { compactVerified } from "./verified-compaction.js";
import { canonicalizeTerm, isKnownTerm, relationRoleClaims, termForRole } from "./vocabulary.js";

/**
 * The commit gate (ADR 0068, point 17), run before every commit and as a CI
 * job. In this order; every failure rejects:
 *
 *  0. path: `_views/**`, `schema/**`, `index.md`, `log.md` get the OKF
 *     minimum only;
 *  1. OKF minimum: parsable header, non-empty `type`;
 *  2. no `*.meta.yaml` anywhere in the tree (the sidecar is gone, E1);
 *  3. vocabulary: file type, tags, section types, edge types;
 *  4. schema `taflux-okf/2`: one line per heading with an id and no line
 *     without a heading, unique ids, required fields and their values,
 *     dependencies (`superseded_by`, `retention`), `sources` references;
 *     footnotes per section (ADR 0100);
 *  5. canonical form: parse + serialise gives the header byte for byte;
 *  6. derivations: the derived fields equal a recomputation;
 *  7. authorship: new `human:` entries only in a confirmation, new
 *     `process:` entries only in an internal run, `verified` exactly as
 *     the fixed rule of ADR 0082 keeps it;
 *  8. bundle rules (membership, edge visibility).
 */

const RESERVED_VIEWS_RE = /(^|\/)_views\//;
const RESERVED_SCHEMA_RE = /(^|\/)schema\//;

export function isViewPath(rel: string): boolean {
  return RESERVED_VIEWS_RE.test(rel);
}

export function isSchemaPath(rel: string): boolean {
  return RESERVED_SCHEMA_RE.test(rel);
}

const INDEX_RE = /(^|\/)index\.md$/;
const LOG_RE = /(^|\/)log\.md$/;

export function isIndexPath(rel: string): boolean {
  return INDEX_RE.test(rel);
}

export function isReservedOkfPath(rel: string): boolean {
  return INDEX_RE.test(rel) || LOG_RE.test(rel);
}

/** The keys OKF v0.3 §8.1 defines for a bundle-root `index.md`. */
const BUNDLE_ROOT_INDEX_KEYS: readonly string[] = ["okf_version", "title", "description", "license"];

/**
 * OKF v0.3 §8, §8.1: an `index.md` has no frontmatter, except a bundle-root
 * index, which may describe the bundle with `okf_version`, `title`,
 * `description`, `license` and extension keys (`x-…`), and nothing else.
 * Any other key there would be read by no OKF reader as anything, and a
 * `type:` would make the index look like a concept (ADR 0096).
 *
 * Conformance is checked per bundle, and a bundle does not claim the bundles
 * nested inside it: a nested bundle's root index would otherwise count as a
 * subdirectory index with forbidden frontmatter.
 */
export function assertOkfIndexConformance(file: string, doc: ParsedDocument, bundles?: BundleMap): void {
  if (!isIndexPath(file)) return;
  const keys = Object.keys(doc.frontmatter);
  if (keys.length === 0) return;
  const dir = file.replace(INDEX_RE, "");
  const here = normalizeBundlePath(dir);
  // A bundle root is any directory with a manifest (OKF §3 allows bundles in
  // subdirectories).
  const isBundleRoot = bundles ? bundles.byPath(here) !== undefined : here === "";
  if (!isBundleRoot) {
    throw new WriteRuleError(
      `OKF §8: "${file}" carries frontmatter, but an index.md may only do so at a ` +
        `BUNDLE ROOT (§12, where okf_version is declared). "${here}" is a plain ` +
        `subdirectory inside a bundle; drop the frontmatter.`,
      { reason: "index_frontmatter", params: { file, dir: here } },
    );
  }
  const extra = keys.filter((k) => !BUNDLE_ROOT_INDEX_KEYS.includes(k) && !k.startsWith("x-"));
  if (extra.length > 0) {
    const extraKeys = extra.map((k) => `\`${k}\``).join(", ");
    throw new WriteRuleError(
      `OKF §8.1: a bundle-root index.md may carry \`okf_version\`, \`title\`, ` +
        `\`description\`, \`license\` and \`x-…\` keys, and nothing else; ` +
        `"${file}" also carries ${extraKeys}. ` +
        `Anything taflux wants to record about the bundle belongs in ` +
        `${MANIFEST_FILENAME}, which is taflux's own file and not OKF's business.`,
      { reason: "index_extra_keys", params: { file, keys: extra.join(", ") } },
    );
  }
}

/**
 * The files of one bundle. Bundles do not nest (a directory is either a bundle
 * or a container of bundles), so these are simply the files below it.
 */
export function bundleScopeOf(bundle: string, files: readonly string[]): string[] {
  const ns = normalizeBundlePath(bundle);
  return files.filter((f) => isWithinPath(ns, f)).sort();
}

/** Stage 1 — OKF minimum. Applies to every `.md`. */
export function assertOkfMinimum(file: string, doc: ParsedDocument): void {
  const type = doc.frontmatter.type;
  const hasType = typeof type === "string" && type.trim() !== "";
  // OKF §9.1/§9.2 require `type` on non-reserved files only, so a hand-written
  // `index.md` or `log.md` may lack it.
  if (!hasType && isReservedOkfPath(file)) return;
  if (!hasType) {
    throw new WriteRuleError(`OKF minimum: ${file} must carry a non-empty "type" in its frontmatter`, {
      reason: "okf_type_missing",
      params: { file },
    });
  }
  if (isViewPath(file) && type !== "view") {
    throw new WriteRuleError(`OKF minimum: files under _views/** must carry type: "view" (got "${type}")`, {
      reason: "okf_type_view",
      params: { type: String(type) },
    });
  }
  if (isSchemaPath(file) && type !== "schema") {
    throw new WriteRuleError(`OKF minimum: files under schema/** must carry type: "schema" (got "${type}")`, {
      reason: "okf_type_schema",
      params: { type: String(type) },
    });
  }
}

/**
 * Stage 4, schema `taflux-okf/2` (§2.3, §5 step 4).
 *
 * Reject the line, not repair it: the gate is the last point before the text
 * becomes history, and a repair here would be a write nobody asked for.
 */
export function assertProfileSchema(file: string, doc: ParsedDocument, note: NoteState): void {
  const header = headerOf(doc);
  const fail = (msg: string): never => {
    throw new WriteRuleError(`schema ${PROFILE}: ${file}: ${msg}`, {
      reason: "header_schema",
      params: { file, detail: msg },
    });
  };
  if (!header.taflux) fail(`the header has no \`${STATE_KEY}:\` block`);
  // biome-ignore lint/style/noNonNullAssertion: fail() throws (its type is never) when the header has no taflux block, just above.
  if (header.taflux!.omitted !== undefined) {
    fail(`${STATE_KEY}.omitted is written by the export only, never in the repository`);
  }
  if (header.taflux?.links_removed !== undefined) {
    fail(`${STATE_KEY}.links_removed is written by the export only, never in the repository`);
  }
  // biome-ignore lint/style/noNonNullAssertion: fail() throws (its type is never) when the header has no taflux block, just above.
  if (header.taflux!.profile !== PROFILE) {
    fail(
      // biome-ignore lint/style/noNonNullAssertion: fail() throws (its type is never) when the header has no taflux block, just above.
      `${STATE_KEY}.profile must be "${PROFILE}" (got "${String(header.taflux!.profile)}")`,
    );
  }
  // The same rules as the write path (file-defaults.ts), so a hand edit
  // cannot put a value there that no tool would write.
  // biome-ignore lint/style/noNonNullAssertion: fail() throws (its type is never) when the header has no taflux block, just above.
  const defaults = header.taflux!.defaults;
  if (defaults !== undefined) {
    if (defaults.owner !== undefined && !isOwner(String(defaults.owner))) {
      fail(`${STATE_KEY}.defaults.owner must be a short name on one line`);
    }
    if (defaults.review_interval !== undefined && !isReviewInterval(String(defaults.review_interval))) {
      fail(`${STATE_KEY}.defaults.review_interval "${String(defaults.review_interval)}" is not 14D, 2W, 3M or 1Y`);
    }
    if (defaults.curation_cap !== undefined && !CURATION.includes(defaults.curation_cap)) {
      fail(`${STATE_KEY}.defaults.curation_cap "${String(defaults.curation_cap)}" is unknown`);
    }
  }

  const headingIds = listSections(doc)
    .map((s) => s.id)
    .filter((id) => id !== "");
  const seen = new Set<string>();
  for (const s of note.sections) {
    if (seen.has(s.id)) fail(`section id "${s.id}" appears twice`);
    seen.add(s.id);
  }
  for (const id of headingIds) {
    if (!seen.has(id)) fail(`heading {#${id}} has no line in ${STATE_KEY}.sections`);
  }
  const headingSet = new Set(headingIds);
  for (const s of note.sections) {
    if (!headingSet.has(s.id)) {
      fail(`${STATE_KEY}.sections has a line for "${s.id}" but no heading carries that id`);
    }
  }
  const sourceIds = new Set((note.sources ?? []).map((x) => x.id));
  for (const s of note.sections) assertSectionLine(s, sourceIds, fail);
  for (const src of note.sources ?? []) {
    if (!src.id || !src.resource) {
      fail(`every sources entry needs id and resource (OKF §5.1)`);
    }
  }
}

const VALIDITY = ["current", "superseded", "retired"];
const RETENTION = ["lesson", "history", "reference"];
const TIER = ["binding", "recommended", "informational"];
const CURATION = ["human_only", "human_on_doubt", "ai_curated"];
const REOPEN = ["interval", "source", "neighbor", "hint", "edge", "heading", "request"];
const EDGE_STATE = ["proposed", "confirmed", "removed"];
const PROPOSABLE = ["classification", "validity", "retention", "curation"];
const INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const HASH_RE = /^sha256:[0-9a-f]{64}$/;

function assertSectionLine(s: SectionState, sourceIds: ReadonlySet<string>, fail: (msg: string) => never): void {
  const at = (what: string): string => `section "${s.id}": ${what}`;
  if (!isSectionId(s.id)) fail(at("id is not a section id"));
  if (!VALIDITY.includes(s.validity)) {
    fail(at(`validity must be one of ${VALIDITY.join(" | ")} (got "${String(s.validity)}")`));
  }
  if (s.validity === "superseded" && !s.superseded_by) {
    fail(at("validity superseded requires superseded_by"));
  }
  if (s.validity !== "superseded" && s.superseded_by !== undefined) {
    fail(at("superseded_by is only allowed on a superseded section"));
  }
  // A stored address is `sec-…` or `taflux://<bundle>/<section>` (ADR 0098):
  // a path would break when the file moves, and the former `bnd_…:sec-…`
  // is no URI. Refused here, so no other form reaches a reader.
  if (s.superseded_by !== undefined && !refOfStored(s.superseded_by, "")) {
    fail(at(`superseded_by must be sec-… or taflux://bnd_…/sec-…`));
  }
  if (s.retention !== undefined) {
    if (s.validity === "current") fail(at("retention is not allowed on a current section"));
    if (!RETENTION.includes(s.retention)) fail(at(`retention must be one of ${RETENTION.join(" | ")}`));
  }
  if (!TIER.includes(s.tier)) fail(at(`tier must be one of ${TIER.join(" | ")}`));
  if (!(CLASSIFICATION_ORDER as readonly string[]).includes(s.classification)) {
    fail(at(`classification must be one of ${CLASSIFICATION_ORDER.join(" | ")}`));
  }
  if (s.classification_confirmed_at !== undefined && !INSTANT_RE.test(s.classification_confirmed_at)) {
    fail(at("classification_confirmed_at must be an instant like 2026-09-12T10:00:00Z"));
  }
  if (!CURATION.includes(s.curation)) fail(at(`curation must be one of ${CURATION.join(" | ")}`));
  if (s.quarantine !== undefined) {
    if (!s.quarantine.by || !s.quarantine.token || !INSTANT_RE.test(s.quarantine.at)) {
      fail(at("quarantine needs by, at (instant) and token"));
    }
  }
  if (s.review_interval !== undefined && !isReviewInterval(s.review_interval))
    fail(at(`review_interval "${s.review_interval}" is not 14D, 2W, 3M or 1Y`));
  if (s.owner !== undefined && !isOwner(s.owner)) fail(at(`owner must be a short name on one line`));
  if (s.origin !== undefined && s.origin !== "import") fail(at(`origin must be "import"`));
  // A typo is refused, not read as `shared`: the value decides whether a
  // contradiction blocks a confirmation (ADR 0036).
  if (s.scope !== undefined && s.scope !== "local" && s.scope !== "shared") fail(at(`scope must be local or shared`));
  for (const id of s.sources ?? []) {
    if (!sourceIds.has(id)) fail(at(`sources names "${id}", which is not a sources entry of the file`));
  }
  if (s.reopened !== undefined) {
    if (!REOPEN.includes(s.reopened.reason) || !INSTANT_RE.test(s.reopened.at)) {
      fail(at(`reopened needs an instant and a reason (${REOPEN.join(" | ")})`));
    }
    // A person's request names the person; a run's reopening names nobody.
    if ((s.reopened.reason === "request") !== (s.reopened.by !== undefined)) {
      fail(at(`reopened.by is set exactly when the reason is "request"`));
    }
    if (s.reopened.by !== undefined && !s.reopened.by.startsWith("human:")) {
      fail(at(`reopened.by must be a human: actor`));
    }
  }
  for (const v of s.verified ?? []) {
    try {
      assertActor(v.by);
    } catch {
      fail(at(`verified.by "${v.by}" is not an OKF actor`));
    }
    if (!INSTANT_RE.test(v.at)) fail(at(`verified.at "${v.at}" is not an instant`));
    if (!HASH_RE.test(v.hash)) fail(at(`verified.hash must be sha256:<64 hex>`));
  }
  for (const p of s.proposed_changes ?? []) {
    if (!PROPOSABLE.includes(p.key)) fail(at(`proposed_changes.key "${p.key}" is not proposable`));
  }
  for (const e of s.edges ?? []) {
    if (!EDGE_STATE.includes(e.state)) fail(at(`edge state must be one of ${EDGE_STATE.join(" | ")}`));
    if (!refOfEdge(e, "")) fail(at(`edge target "${e.to}" is not sec-… or taflux://bnd_…/sec-…`));
    if (e.note !== undefined && !isEdgeNote(e.note))
      fail(at(`edge note must be one line of 1–${EDGE_NOTE_MAX} characters without leading or trailing spaces`));
  }
}

/** Stage 4b: a heading inside a body would become a phantom section. */
export function assertSectionStructure(file: string, doc: ParsedDocument): void {
  for (const section of listSections(doc)) {
    if (!section.id) continue;
    const headings = findHeadingsInBody(section.body);
    if (headings.length > 0) {
      throw new WriteRuleError(
        `structure: the body of "${section.id}" in ${file} contains a level-` +
          // biome-ignore lint/style/noNonNullAssertion: inside `headings.length > 0`.
          `${headings[0]!.level} heading ("${headings[0]!.title}"). Each heading is ` +
          `its own section — promote it instead of nesting it.`,
        {
          reason: "body_nested_heading",
          // biome-ignore lint/style/noNonNullAssertion: inside `headings.length > 0`.
          params: { section: section.id, file, level: headings[0]!.level, title: headings[0]!.title },
        },
      );
    }
  }
}

/**
 * Stage 4c, footnotes (ADR 0100, point 4): in every section, each reference
 * `[^id]` has exactly one definition in the same section, the one taflux
 * writes from the `sources` entry `id`, and `id` stands in the section's
 * `sources` line; no definition stands without a reference. Otherwise a
 * reader of one section (a hit, the cloud index, an export) would see a
 * reference without a target, or a changed entry would change the evidence
 * of a section without taking its confirmation away.
 *
 * Fail-closed: refuses the file; it does not repair it.
 */
export function assertSectionFootnotes(file: string, doc: ParsedDocument, note: NoteState): void {
  const sources = note.sources ?? [];
  const lines = new Map(note.sections.map((s) => [s.id, s.sources] as const));
  for (const section of listSections(doc)) {
    if (!section.id) continue;
    const finding = footnoteFindings(section.body, lines.get(section.id), sources)[0];
    if (finding) {
      throw new WriteRuleError(`footnotes: ${file}#${section.id}: ${finding.detail}`, {
        reason: "footnote_rule",
        params: { file, section: section.id, label: finding.label, detail: finding.detail },
      });
    }
  }
}

/**
 * Stage 3, edge types: every stored edge names a curated relation; the
 * vocabulary gives each role to one term at most; and no pair of sections in
 * this file is both open (contradiction) and decided (exception), or an
 * exception of each other. A refinement (ADR 0018) says both rules hold, so
 * it may not stand beside a contradiction or an exception between the same
 * two sections, and two sections may not refine each other. Pairs across
 * files are checked by the write that sets the edge, which can read the far
 * file.
 */
export function assertRelationVocabulary(file: string, note: NoteState, vocab: Vocabulary): void {
  for (const [role, terms] of relationRoleClaims(vocab)) {
    if (terms.length > 1) {
      throw new WriteRuleError(
        `vocabulary: the role "${role}" is claimed by ${terms.join(", ")}; ` +
          `one relation term per role, or the code cannot tell which one means it`,
        { reason: "vocab_role_claimed", params: { role, terms: terms.join(", ") } },
      );
    }
  }
  const contra = termForRole(vocab, "contradiction");
  const exception = termForRole(vocab, "exception");
  const refinement = termForRole(vocab, "refinement");
  const live = (s: { edges?: Edge[] }, type: string | undefined): string[] =>
    type === undefined ? [] : (s.edges ?? []).filter((e) => e.type === type && e.state !== "removed").map((e) => e.to);
  for (const state of note.sections) {
    const open = new Set(live(state, contra));
    for (const to of live(state, exception)) {
      if (open.has(to)) {
        throw new WriteRuleError(
          `relations: ${file}#${state.id} both contradicts ${to} and is an ` +
            `exception to it; a pair is either open or decided`,
          { reason: "pair_both", params: { section: state.id, other: to } },
        );
      }
      const back = note.sections.find((s) => s.id === to);
      if (back && live(back, exception).includes(state.id)) {
        throw new WriteRuleError(
          `relations: ${file}#${state.id} and ${to} are each an exception to the other; one of them has to win`,
          { reason: "exception_mutual", params: { section: state.id, other: to } },
        );
      }
    }
  }
  // A refinement says «both hold, this one more precisely». Beside a
  // contradiction or an exception between the same pair it would say «both
  // hold» and «they disagree» at once; refining each other says nothing.
  for (const state of note.sections) {
    for (const to of live(state, refinement)) {
      const back = note.sections.find((s) => s.id === to);
      const otherWay = (type: string | undefined): boolean => back !== undefined && live(back, type).includes(state.id);
      const disagreement =
        live(state, contra).includes(to) ||
        live(state, exception).includes(to) ||
        otherWay(contra) ||
        otherWay(exception);
      if (disagreement) {
        throw new WriteRuleError(
          `relations: ${file}#${state.id} refines ${to} and also contradicts ` +
            `it or is an exception to it; a refinement says both hold`,
          { reason: "pair_refinement", params: { section: state.id, other: to } },
        );
      }
      if (otherWay(refinement)) {
        throw new WriteRuleError(
          `relations: ${file}#${state.id} and ${to} refine each other; one of them is the more precise`,
          { reason: "refinement_mutual", params: { section: state.id, other: to } },
        );
      }
    }
  }
  // «Both hold, each where it is meant to» (ADR 0036) beside a
  // contradiction or an exception between the same pair would say «both
  // hold» and «they disagree» at once, as a refinement would.
  const parallel = termForRole(vocab, "parallel");
  for (const state of note.sections) {
    for (const to of live(state, parallel)) {
      const back = note.sections.find((s) => s.id === to);
      const otherWay = (type: string | undefined): boolean => back !== undefined && live(back, type).includes(state.id);
      if (
        live(state, contra).includes(to) ||
        live(state, exception).includes(to) ||
        otherWay(contra) ||
        otherWay(exception)
      ) {
        throw new WriteRuleError(
          `relations: ${file}#${state.id} holds beside ${to} and also ` +
            `contradicts it or is an exception to it; a pair is either open ` +
            `or decided`,
          { reason: "pair_both", params: { section: state.id, other: to } },
        );
      }
    }
  }
  for (const state of note.sections) {
    for (const e of state.edges ?? []) {
      if (isDerivedRelation(e.type)) {
        throw new WriteRuleError(`relations: "${e.type}" on ${file}#${state.id} is computed on read and never stored`, {
          reason: "relation_derived",
          params: { rel: e.type },
        });
      }
      if (!isKnownTerm(vocab, "relation", e.type)) {
        throw new WriteRuleError(
          `domain vocabulary: relation "${e.type}" on ${file}#${state.id} is not ` +
            `in the curated relation vocabulary`,
          { reason: "relation_uncurated", params: { rel: e.type, section: state.id } },
        );
      }
    }
  }
}

/*
 * Stage 2d, bundle visibility, is retired (ADR 0017). It allowed
 * an edge only into the own bundle or an included one whose readers covered
 * the own, so that no edge pointed into nothing for some readers. Its reason
 * was that hiding such an edge and naming it were both wrong. Under the threat
 * model («sensitive, not highly sensitive») the existence of locked knowledge
 * is not a leak, so the edge is now allowed: whoever may not read one end does
 * not see it, only how many of which type there are. Whoever sets an edge
 * must read both ends; that is checked at the tool boundary (ADR 0010), not
 * here, because the gate does not know who writes.
 */

/**
 * Stage 2e: every knowledge file belongs to exactly one bundle (not zero, and
 * not several through nested manifests). Skipped while there are no bundles
 * at all, i.e. before migration.
 */
export function assertFileInBundle(file: string, bundles: BundleMap): void {
  if (bundles.size === 0) return;
  const findings = bundleTreeFindings([...bundles.bundlePaths()], [file]);
  if (findings.length > 0) {
    // One finding travels with its identifier, so the editor can translate
    // it. Several keep the joined English text: picking one identifier
    // would silently drop the others from the translated display.
    // biome-ignore lint/style/noNonNullAssertion: inside `findings.length > 0`.
    const { message: _first, ...detail } = findings[0]!;
    throw new WriteRuleError(findings.map((f) => f.message).join(" "), findings.length === 1 ? detail : undefined);
  }
}

/**
 * The type the write path sets when a caller omits one. Not a curated term,
 * but it must pass the gate; otherwise the note could not be edited at all,
 * including the edit that sets a real type. The section stays unconfirmed and
 * in the review queue until then.
 */
export const PLACEHOLDER_TYPE = "unknown_type";

/** Stage 2, file type and tags. Skipped for `_views/**` and `schema/**`. */
export function assertDomainVocabulary(file: string, doc: ParsedDocument, vocab: Vocabulary): void {
  if (isViewPath(file) || isSchemaPath(file)) return;

  const type = doc.frontmatter.type;
  if (typeof type === "string" && type !== PLACEHOLDER_TYPE && !vocab.types.has(type)) {
    throw new WriteRuleError(`domain vocabulary: type "${type}" in ${file} is not in the curated vocabulary`, {
      reason: "vocab_type_file",
      params: { type, file },
    });
  }

  const tags = doc.frontmatter.tags;
  if (Array.isArray(tags)) {
    for (const tag of tags) {
      if (typeof tag === "string" && !isKnownTerm(vocab, "tag", tag)) {
        throw new WriteRuleError(`domain vocabulary: tag "${tag}" in ${file} is not in the curated vocabulary`, {
          reason: "vocab_tag_file",
          params: { tag, file },
        });
      }
    }
  }
}

/**
 * Stage 2c, section types: each must be curated and stored in its canonical
 * form (a stored synonym is a write-path bug).
 */
export function assertSectionTypes(file: string, note: NoteState, vocab: Vocabulary): void {
  for (const state of note.sections) {
    if (state.type === undefined || state.type === PLACEHOLDER_TYPE) continue;
    const canonical = canonicalizeTerm(vocab, "type", state.type);
    if (!canonical) {
      throw new WriteRuleError(
        `domain vocabulary: section type "${state.type}" on ${file}#${state.id} is not in the curated vocabulary`,
        { reason: "vocab_type_section", params: { type: String(state.type), section: state.id, file } },
      );
    }
    if (canonical !== state.type) {
      throw new WriteRuleError(
        `domain vocabulary: section type "${state.type}" on ${file}#${state.id} ` +
          `is a synonym of "${canonical}"; writes must store the canonical term`,
        { reason: "vocab_type_synonym", params: { type: String(state.type), canonical } },
      );
    }
  }
}

/** Stage 2: the sidecar is gone (E1); a `*.meta.yaml` is refused. */
export function assertNoSidecars(files: readonly string[]): void {
  const found = files.filter((f) => f.endsWith(".meta.yaml"));
  if (found.length > 0) {
    throw new WriteRuleError(
      `sidecar files are not part of ${PROFILE}: ${found.join(", ")}. The ` +
        `header of the .md is the only truth (E1); delete these files.`,
      { reason: "sidecar_present", params: { files: found.join(", ") } },
    );
  }
}

/** Stage 5: the header is in canonical form (§2.4). */
export function assertCanonicalHeader(file: string, doc: ParsedDocument): void {
  const source = serializeDocument(doc);
  const mismatch = canonicalHeaderMismatch(source);
  if (mismatch !== null) {
    throw new WriteRuleError(
      `canonical form: the header of ${file} is not in the form the serialiser ` +
        `writes (one flow line per section, fixed key order, no comments, no ` +
        `unknown keys). Expected:\n${mismatch}`,
      { reason: "header_not_canonical", params: { file } },
    );
  }
}

/** Stage 6: every derived field equals its recomputation (E7). */
export function assertDerivedMatch(file: string, doc: ParsedDocument, note: NoteState, vocab?: Vocabulary): void {
  const h = headerOf(doc);
  const fold = foldNote(doc, note, vocab);
  const diffs: string[] = [];
  if (h.status !== fold.status) diffs.push(`status (${String(h.status)} ≠ ${fold.status})`);
  if (JSON.stringify(h.verified ?? null) !== JSON.stringify(fold.verified ?? null)) {
    diffs.push("verified");
  }
  if ((h.stale_after ?? null) !== (fold.stale_after ?? null)) diffs.push("stale_after");
  if (h.taflux?.classification !== fold.classification) {
    diffs.push(`${STATE_KEY}.classification (${String(h.taflux?.classification)} ≠ ${fold.classification})`);
  }
  if (diffs.length > 0) {
    throw new WriteRuleError(
      `derived fields of ${file} differ from their recomputation: ${diffs.join(", ")}. ` +
        `They are written only by the serialiser, in the same commit as the change.`,
      {
        reason: "derived_mismatch",
        params: { file, fields: diffs.join(", ") },
      },
    );
  }
}

/**
 * What the write is, as the server knows it. Set by the server process, never
 * by a request.
 *
 * Entwurf Nachsatz (b): today the "confirmation" mark is in-process only —
 * the gate runs inside the server, before the commit, and the server passes
 * this flag. A commit made outside the server (by hand, by a merge) is not
 * checked by this stage at all; that needs identities and a server-side hook,
 * which belong to the milestone with authentication.
 */
export interface Authorship {
  actor: Actor;
  /** `confirm_section`, the app-only confirmation path. */
  confirming?: boolean;
  /** An internal run (review cycle, renewal) writing `process:` entries. */
  internalRun?: boolean;
  /**
   * request_exception, decide_exception, resolve_contradiction across
   * bundles: the only paths that may write an approval entry (ADR 0047).
   */
  approving?: boolean;
  /** With `approving`: the person of the call, `human:<id>` (signed in, or the single person, ADR 0016). */
  approver?: string;
  /**
   * settle_relation, resolve_contradiction: the only paths that may write
   * the confirmation of an edge or a rejected edge (ADR 0048).
   */
  settling?: boolean;
  /** With `settling`: the person of the call, `human:<id>`. */
  settler?: string;
  /**
   * Notes whose stamps this write copies (supersede_note: the old note), so
   * a carried approval or confirmation is not taken for a new one.
   */
  carried?: readonly NoteState[];
  /**
   * The name of the person this write is for (also an agent's), set by the
   * server: `human:<id>`, or its pseudonym with `git_author: role`. The only
   * name a new `last_change` may carry.
   */
  person?: string;
}

/**
 * Stage 7: authorship of trust (§4). Compared with the header BEFORE the
 * write:
 *
 *  - a new `human:` entry in `verified` only in a confirmation by a human;
 *  - a new `process:` entry only in an internal run;
 *  - `verified` holds exactly the entries the fixed rule selects from the
 *    list before plus this write's new entries (ADR 0082). Any other
 *    removal would rewrite who vouched for what; keeping an entry the rule
 *    drops would let a writer choose which history stays visible;
 *  - a new or changed `classification_confirmed_at` only from a human.
 */
export function assertAuthorship(file: string, previous: NoteState | null, next: NoteState, who: Authorship): void {
  assertApprovalAuthorship(file, previous, next, who);
  assertEdgeJudgementAuthorship(file, previous, next, who);
  const before = new Map((previous?.sections ?? []).map((s) => [s.id, s] as const));
  for (const s of next.sections) {
    const old = before.get(s.id);
    const oldKeys = new Set((old?.verified ?? []).map((v) => `${v.by}|${v.at}|${v.hash}`));
    for (const v of s.verified ?? []) {
      if (oldKeys.has(`${v.by}|${v.at}|${v.hash}`)) continue;
      if (isHumanActor(v.by) && !(who.confirming && who.actor === "human")) {
        throw new WriteRuleError(
          `authorship: ${file}#${s.id} gains a human verified entry (${v.by}) ` +
            `outside a confirmation. Human entries are written only by ` +
            `confirm_section, an app-only act.`,
          { reason: "authorship_human", params: { file, section: s.id } },
        );
      }
      if (isProcessActor(v.by) && !who.internalRun) {
        throw new WriteRuleError(
          `authorship: ${file}#${s.id} gains a process verified entry (${v.by}) outside an internal run.`,
          { reason: "authorship_process", params: { file, section: s.id } },
        );
      }
      if (!isHumanActor(v.by) && !isProcessActor(v.by)) {
        throw new WriteRuleError(`authorship: ${file}#${s.id}: a verified entry must be by human: or process:`, {
          reason: "authorship_process",
          params: { file, section: s.id },
        });
      }
    }
    assertVerifiedCompacted(file, s.id, old?.verified ?? [], s.verified ?? []);
    // `last_change` names who changed the content (ADR 0020). The server
    // writes it; a write may set it only to its own person, or drop it.
    // Without this, a write could hand authorship to someone else and so
    // let its writer confirm their own text in a four-eyes bundle.
    const lc = s.last_change;
    const wasLc = old?.last_change;
    const same =
      lc !== undefined && wasLc !== undefined && lc.by === wasLc.by && lc.at === wasLc.at && lc.hash === wasLc.hash;
    if (lc !== undefined && !same && lc.by !== who.person) {
      throw new WriteRuleError(
        `authorship: ${file}#${s.id}: last_change may name only the person ` +
          `of this write (${who.person ?? "none"}), not ${lc.by}`,
        { reason: "authorship_last_change", params: { file, section: s.id } },
      );
    }
    if (old) {
      if (
        s.classification_confirmed_at !== undefined &&
        s.classification_confirmed_at !== old.classification_confirmed_at &&
        who.actor !== "human"
      ) {
        throw new WriteRuleError(`authorship: ${file}#${s.id}: classification_confirmed_at is set only by a human`, {
          reason: "authorship_human",
          params: { file, section: s.id },
        });
      }
    } else if (s.classification_confirmed_at !== undefined && who.actor !== "human") {
      throw new WriteRuleError(`authorship: ${file}#${s.id}: classification_confirmed_at is set only by a human`, {
        reason: "authorship_human",
        params: { file, section: s.id },
      });
    }
  }
}

/**
 * Stage 7, the list `verified` (rule 5 in ADR 0082): the written list is exactly what
 * `compactVerified` selects from the list before the write plus the entries
 * new in this write. Fail-closed: refuses a list that lost an entry the rule
 * keeps, and one that holds an entry the rule drops. Compared as sets of
 * entries; the order is not part of the rule. An entry dropped earlier
 * cannot come back unnoticed: it is new to this write and so falls under
 * the human and process checks above.
 */
function assertVerifiedCompacted(
  file: string,
  section: string,
  before: readonly VerifiedEntry[],
  after: readonly VerifiedEntry[],
): void {
  const key = (v: VerifiedEntry): string => `${v.by}|${v.at}|${v.hash}`;
  const beforeKeys = new Set(before.map(key));
  const added = after.filter((v) => !beforeKeys.has(key(v)));
  const expected = new Set(compactVerified([...before, ...added]).map(key));
  const written = new Set(after.map(key));
  for (const k of expected) {
    if (!written.has(k)) {
      throw new WriteRuleError(
        `authorship: ${file}#${section} loses a verified entry the fixed rule keeps (ADR 0082)`,
        { reason: "authorship_removed", params: { file, section } },
      );
    }
  }
  for (const k of written) {
    if (!expected.has(k)) {
      throw new WriteRuleError(
        `authorship: ${file}#${section} keeps a verified entry the fixed rule drops (ADR 0082)`,
        { reason: "authorship_removed", params: { file, section } },
      );
    }
  }
}

export interface GateOptions {
  bundles?: BundleMap;
  /** All files of the tree, for stage 2. */
  treeFiles?: readonly string[];
  /** The note state before this write; null for a new file. Stage 7. */
  previous?: NoteState | null;
  /** Without it, stage 7 is skipped (CI over a finished tree). */
  authorship?: Authorship;
}

/** True for files that are knowledge notes (not schema, views, index, log). */
export function isKnowledgePath(file: string): boolean {
  return file.endsWith(".md") && !isViewPath(file) && !isSchemaPath(file) && !isReservedOkfPath(file);
}

/** Runs the full gate for one file. */
export function runCommitGate(file: string, doc: ParsedDocument, vocab: Vocabulary, opts: GateOptions = {}): void {
  // 0 + 1
  assertOkfMinimum(file, doc);
  assertOkfIndexConformance(file, doc, opts.bundles);
  if (!isKnowledgePath(file)) return;
  // 2
  if (opts.treeFiles) assertNoSidecars(opts.treeFiles);
  // 3
  assertDomainVocabulary(file, doc, vocab);
  const unknown = readHeader(doc.frontmatter).unknown;
  if (unknown.length > 0) {
    throw new WriteRuleError(
      `${file}: unknown header key(s) ${unknown.join(", ")}. Everything taflux ` +
        `records goes under \`${STATE_KEY}:\` (ADR 0097).`,
      { reason: "header_unknown_key", params: { keys: unknown.join(", ") } },
    );
  }
  const note = noteStateOf(doc);
  assertSectionTypes(file, note, vocab);
  assertRelationVocabulary(file, note, vocab);
  assertApprovalForm(file, note, vocab);
  assertEdgeJudgementForm(file, note, vocab);
  // 4
  assertProfileSchema(file, doc, note);
  assertSectionStructure(file, doc);
  assertSectionFootnotes(file, doc, note);
  // 5
  assertCanonicalHeader(file, doc);
  // 6
  assertDerivedMatch(file, doc, note, vocab);
  // 7
  if (opts.authorship) {
    assertAuthorship(file, opts.previous ?? null, note, opts.authorship);
  }
  // 8
  if (opts.bundles) {
    assertFileInBundle(file, opts.bundles);
  }
}
