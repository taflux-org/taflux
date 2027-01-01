import { createHash } from "node:crypto";
import { isHumanActor, isProcessActor } from "./actor-kinds.js";
import { CLASSIFICATION_ORDER, classificationRank, TOP_CLASSIFICATION } from "./classification.js";
import { headerOf, type NoteHeader, PROFILE } from "./header.js";
import { canonicalBody, serializeDocument } from "./markdown.js";
import { isoSeconds } from "./runtime.js";
import {
  admissionInputFor,
  effectiveClassification,
  hasPendingClassificationProposal,
  isClassificationConfirmed,
  isFilteringSpace,
  spaceAdmits,
  type TrustSpace,
} from "./trust-spaces.js";
import type {
  Classification,
  FileFold,
  FileVerified,
  Generated,
  NoteState,
  OkfTier,
  ParsedDocument,
  SectionState,
  Trust,
  VerifiedEntry,
  Vocabulary,
} from "./types.js";
import { compactNoteVerified } from "./verified-compaction.js";
import { defaultReviewIntervalForType } from "./vocabulary.js";

/**
 * Derivations (ADR 0068, point 15). Trust is not stored: it is computed from
 * `verified` (actor, instant, text hash) and `reopened`. The file-level OKF
 * fields are a fold over the sections, recomputed on every write and checked
 * by the gate by recomputing them (E7).
 */

/**
 * B: `sha256:` over the normalised section body — CRLF → LF, then trimmed.
 *
 * The same normalisation as the former confirmation anchor
 * (`confirmation.ts` `bodyHash`, entwurf Nachsatz (a)): line endings and
 * trailing blank lines do not invalidate a review; any other change does.
 * The heading is not part of B; a changed title reopens the section instead
 * (`reason: heading`).
 */
export function bodyHash(body: string): string {
  return `sha256:${createHash("sha256").update(body.replace(/\r\n/g, "\n").trim()).digest("hex")}`;
}

/**
 * B with the addresses of section links left out: `[text](…sec-b1e8d4)` is
 * hashed as `[text](sec-b1e8d4)`. The same text pointing at the same
 * sections, wherever they live (section ids are unique).
 *
 * Written by every confirmation: when a note moves, the
 * links to it in other notes get its new address, which changes their bytes
 * but not what a person read and vouched for. An entry in `verified` is
 * never rewritten (ADR 0082 drops some, changes none), so a kept older
 * entry keeps its exact B and still counts by it; a section whose
 * entry has no B goes back to review once when a move rewrites its link.
 */
export function anchorHash(body: string): string {
  return bodyHash(withoutLinkAddresses(body));
}

/**
 * A text with the addresses of its section links left out:
 * `[text](…sec-b1e8d4)` becomes `[text](sec-b1e8d4)`. What a person reads
 * is the same wherever the linked section lives; `anchorHash` and the
 * `base_body` check of write_section compare by it.
 */
export function withoutLinkAddresses(body: string): string {
  return body.replace(/\]\(\s*[^)\s]*?(sec-[0-9a-f]{4,})\s*\)/g, "]($1)");
}

/**
 * What a person has on the screen when she confirms: the title and the text,
 * as one checksum. The server gives it out with a section and gets it back
 * with `confirm_section`; if it is another one by then, she would vouch for
 * something she has not read.
 *
 * Unlike B it covers the title («at most» becomes «at least» there too), and
 * like the check when saving (`sameSectionText`, ADR 0019) it leaves out what
 * no reader sees: the addresses of links and how the Markdown is written.
 */
export function seenHash(title: string, body: string): string {
  const seen = JSON.stringify([title.trim(), canonicalBody(withoutLinkAddresses(body))]);
  return `sha256:${createHash("sha256").update(seen).digest("hex")}`;
}

/**
 * The checksum an agent gets with a section it has read whole, and sends back
 * to change it (ADR 0130): the start of `seenHash`. 12 characters, because a
 * small model copies 64 wrongly more often. 48 bits are plenty: it tells two
 * versions of one section apart, and protects against nobody.
 */
export function sectionChecksum(title: string, body: string): string {
  return seenHash(title, body).slice("sha256:".length, "sha256:".length + 12);
}

/** Whether a stored entry's hash is this body's: exact, or by `anchorHash`. */
function hashMatches(hash: string, B: string, A: string): boolean {
  return hash === B || hash === A;
}

export { isHumanActor, isProcessActor };

/** Everything §3.2 derives for one section. */
export interface SectionDerivation {
  /** B. */
  hash: string;
  trust: Trust;
  okf: OkfTier;
  /** Latest `at` of any human entry, also for an older text (last sighting). */
  last_reviewed?: string;
  stale_after?: string;
  /** The human entries for this text after R (the ones that count). */
  human: VerifiedEntry[];
  /** The process entries for this text after R. */
  process: VerifiedEntry[];
  /** H ≠ ∅: a human has seen exactly this text, at any time. */
  humanSawThisText: boolean;
}

/** `instant` + interval ("3M", "14D", "2W", "1Y"); null if unparsable. */
export function addInterval(instant: string, interval: string): string | null {
  const match = /^(\d+)\s*([DWMY])$/i.exec(interval.trim());
  if (!match) return null;
  const n = Number(match[1]);
  // biome-ignore lint/style/noNonNullAssertion: group 2 of the interval pattern is not optional, so a match always has it.
  const unit = match[2]!.toUpperCase();
  const d = new Date(instant);
  if (Number.isNaN(d.getTime())) return null;
  if (unit === "D") d.setUTCDate(d.getUTCDate() + n);
  if (unit === "W") d.setUTCDate(d.getUTCDate() + n * 7);
  if (unit === "M") d.setUTCMonth(d.getUTCMonth() + n);
  if (unit === "Y") d.setUTCFullYear(d.getUTCFullYear() + n);
  return isoSeconds(d);
}

/**
 * The review interval of a section: its own, else the file default, else the
 * default of its type (the section's type, else the file's).
 */
export function reviewIntervalOf(
  state: SectionState,
  note: Pick<NoteState, "defaults">,
  vocab: Vocabulary | undefined,
  fileType: string | undefined,
): string | undefined {
  if (state.review_interval) return state.review_interval;
  if (note.defaults?.review_interval) return note.defaults.review_interval;
  const type = state.type ?? fileType;
  return vocab && type ? defaultReviewIntervalForType(vocab, type) : undefined;
}

/** Instants compare as strings only in one format; normalise before. */
function instantMs(at: string | undefined): number {
  if (!at) return Number.NEGATIVE_INFINITY;
  const t = new Date(at).getTime();
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
}

/**
 * §3.2 for one section. `interval` is the resolved review interval (see
 * `reviewIntervalOf`); without it there is no `stale_after`.
 */
export function deriveSection(
  state: Pick<SectionState, "verified" | "reopened">,
  body: string,
  interval?: string,
): SectionDerivation {
  const B = bodyHash(body);
  const A = anchorHash(body);
  const R = instantMs(state.reopened?.at);
  const entries = state.verified ?? [];

  const humanAll = entries.filter((e) => isHumanActor(e.by));
  const H = humanAll.filter((e) => hashMatches(e.hash, B, A));
  const P = entries.filter((e) => isProcessActor(e.by) && hashMatches(e.hash, B, A));
  const Hvalid = H.filter((e) => instantMs(e.at) > R);
  const Pvalid = P.filter((e) => instantMs(e.at) > R);

  const confirmed = Hvalid.length > 0;
  const trust: Trust = confirmed
    ? "confirmed"
    : humanAll.some((e) => !hashMatches(e.hash, B, A))
      ? "confirmed_other_text"
      : "unconfirmed";
  const okf: OkfTier = confirmed ? "human-reviewed" : Pvalid.length > 0 ? "machine-confirmed" : "unverified";

  const out: SectionDerivation = {
    hash: B,
    trust,
    okf,
    human: Hvalid,
    process: Pvalid,
    humanSawThisText: H.length > 0,
  };

  const lastHuman = latest(humanAll.map((e) => e.at));
  if (lastHuman) out.last_reviewed = lastHuman;

  const lastValid = latest([...Hvalid, ...Pvalid].map((e) => e.at));
  if (lastValid && interval) {
    const s = addInterval(lastValid, interval);
    if (s) out.stale_after = s;
  }
  return out;
}

function latest(instants: string[]): string | undefined {
  let best: string | undefined;
  for (const at of instants) {
    if (best === undefined || instantMs(at) > instantMs(best)) best = at;
  }
  return best;
}

function earliest(instants: string[]): string | undefined {
  let best: string | undefined;
  for (const at of instants) {
    if (best === undefined || instantMs(at) < instantMs(best)) best = at;
  }
  return best;
}

/**
 * Cloud eligibility (§3.2, last row): the fail-closed rule.
 *
 *  - the level is resolvable and the space admits it (checked by the caller
 *    with `spaceAdmits`),
 *  - a person settled the level (`classification_confirmed_at`), with no
 *    pending raise,
 *  - H ≠ ∅: a human has seen EXACTLY this text — so any machine rewrite takes
 *    the section out of the cloud index by itself, because B changes,
 *  - and the OKF tier is not *unverified* (a reopened section without a newer
 *    entry falls out until it is looked at again).
 *
 * This is the part a filtering space adds on top of `spaceAdmits`. Checking
 * only the level confirmation would let a section with a confirmed level
 * but unconfirmed content reach the cloud index.
 */
export function trustAdmitsCloud(
  state: Pick<SectionState, "classification_confirmed_at" | "proposed_changes">,
  d: SectionDerivation,
): boolean {
  return (
    isClassificationConfirmed(state) &&
    !hasPendingClassificationProposal(state) &&
    d.humanSawThisText &&
    d.okf !== "unverified"
  );
}

/**
 * Whether a section belongs in the index (and export) of `space`. The one
 * predicate the index build, the export and every reader share.
 *
 *  - quarantined sections are in no space, not even the local full one;
 *  - a filtering space admits a section only if the level fits AND the trust
 *    rule of `trustAdmitsCloud` holds;
 *  - without a space (the local full index) everything else is in.
 */
export function sectionAdmittedTo(space: TrustSpace | undefined, state: SectionState, d: SectionDerivation): boolean {
  if (state.quarantine !== undefined) return false;
  if (!space) return true;
  if (!spaceAdmits(space, admissionInputFor(state))) return false;
  if (isFilteringSpace(space) && !trustAdmitsCloud(state, d)) return false;
  return true;
}

const TIER_RANK: Record<OkfTier, number> = {
  unverified: 0,
  "machine-confirmed": 1,
  "human-reviewed": 2,
};

/** The section bodies of a document by id. */
export function bodiesOf(doc: ParsedDocument): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of doc.sections) if (s.id) out.set(s.id, s.body);
  return out;
}

/**
 * §3.3: the file fold. Over all sections with `validity ≠ retired`:
 *
 *  - status: `deprecated` if all are superseded; else `draft` if one is not
 *    human-reviewed; else `stable`. A file with no sections is `draft`; one
 *    with only retired sections is `deprecated` (all of it is withdrawn).
 *  - verified: the file tier is its WEAKEST section's tier — the core rule: a
 *    consumer never infers more from the file than its weakest section
 *    carries. human-reviewed: per human actor one entry with the LATEST valid
 *    `at`, plus one per process actor. machine-confirmed: only the process
 *    entries. unverified: none. The latest, because an OKF v0.3 reader
 *    counts only entries not older than `generated.at` (ADR 0095): with the
 *    oldest, a file whose every section a person confirmed read as
 *    unverified as soon as one section was changed and confirmed again.
 *  - stale_after: the earliest over the sections.
 *
 * `classification` is the maximum over ALL sections, retired included, and
 * over pending raises. Deviation from the draft's "fold over non-retired":
 * a retired section's text is still in the file, and a consumer reading the
 * file as a whole reads it too; folding it out would let the header claim a
 * lower level than the text it heads. The export removes retired text first
 * and then recomputes, so the exported value is exact.
 */
export function foldNote(doc: ParsedDocument, note: NoteState, vocab?: Vocabulary): FileFold {
  const fileType = headerOf(doc).type;
  const bodies = bodiesOf(doc);
  const live = note.sections.filter((s) => s.validity !== "retired");
  const ders = live.map((s) => deriveSection(s, bodies.get(s.id) ?? "", reviewIntervalOf(s, note, vocab, fileType)));

  let status: FileFold["status"];
  if (live.length === 0) {
    status = note.sections.length > 0 ? "deprecated" : "draft";
  } else if (live.every((s) => s.validity === "superseded")) {
    status = "deprecated";
  } else if (ders.some((d) => d.okf !== "human-reviewed")) {
    status = "draft";
  } else {
    status = "stable";
  }

  const out: FileFold = {
    status,
    classification: maxClassification(note.sections),
  };

  if (ders.length > 0) {
    const fileTier = ders.reduce<OkfTier>(
      (min, d) => (TIER_RANK[d.okf] < TIER_RANK[min] ? d.okf : min),
      "human-reviewed",
    );
    if (fileTier !== "unverified") {
      const entries: VerifiedEntry[] = [];
      for (const d of ders) {
        if (fileTier === "human-reviewed") entries.push(...d.human);
        entries.push(...d.process);
      }
      out.verified = latestPerActor(entries);
    }
  }

  const stale = earliest(ders.map((d) => d.stale_after).filter((x): x is string => !!x));
  if (stale) out.stale_after = stale;
  return out;
}

/** One entry per actor with its latest instant, sorted by actor. */
function latestPerActor(entries: VerifiedEntry[]): FileVerified[] {
  const byActor = new Map<string, string>();
  for (const e of entries) {
    const prev = byActor.get(e.by);
    if (prev === undefined || instantMs(e.at) > instantMs(prev)) {
      byActor.set(e.by, e.at);
    }
  }
  return [...byActor.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([by, at]) => ({ by, at }));
}

/**
 * The highest level over the sections, pending raises included (fail-closed,
 * like `admissionInputFor`). An unreadable level counts as the top.
 */
export function maxClassification(sections: readonly SectionState[]): Classification {
  let rank = -1;
  for (const s of sections) {
    const r = classificationRank(effectiveClassification(s));
    const eff = r === undefined ? CLASSIFICATION_ORDER.length - 1 : r;
    if (eff > rank) rank = eff;
  }
  // An empty file heads no text; `public` claims nothing about any.
  return rank < 0 ? "public" : (CLASSIFICATION_ORDER[rank] ?? TOP_CLASSIFICATION);
}

/**
 * What counts as the CONTENT of a note for `generated` (ADR 0095, OKF v0.3
 * §5.2): its title, its description, and the text below the header with
 * its headings, in their order. The addresses in links to sections are
 * left out (as in `anchorHash`): a link rewritten because its target moved
 * is a repair, not a change of content. Classification, validity, edges,
 * confirmations, tags and type live in the header and are not content.
 */
export function contentFingerprint(doc: ParsedDocument): string {
  const h = headerOf(doc);
  const source = serializeDocument(doc);
  const m = /^---\n[\s\S]*?\n?---\n?/.exec(source);
  const text = (m ? source.slice(m[0].length) : source)
    .replace(/\r\n/g, "\n")
    .replace(/\]\(\s*[^)\s]*?(sec-[0-9a-f]{4,})\s*\)/g, "]($1)")
    .trim();
  return `sha256:${createHash("sha256")
    .update(JSON.stringify([h.title ?? "", h.description ?? "", text]))
    .digest("hex")}`;
}

/**
 * `generated` for a write (ADR 0095): the stored value when the content is
 * the same as before the write (`contentFingerprint`), else `candidate`
 * (this write's actor and instant). Without a stored note or a stored
 * `generated`, `candidate`.
 *
 * Were every write to set it, a confirmation would move `generated.at`
 * past itself, and an OKF v0.3 reader, which counts only confirmations not
 * older than `generated.at`, would read nearly every file as unverified.
 */
export function generatedFor(before: ParsedDocument | null, after: ParsedDocument, candidate: Generated): Generated {
  const kept = before ? headerOf(before).generated : undefined;
  if (!before || !kept) return candidate;
  return contentFingerprint(before) === contentFingerprint(after) ? kept : candidate;
}

/**
 * The complete header of a note: authored fields from the document, primary
 * state from `written` with each `verified` list compacted (ADR 0082),
 * derived fields recomputed, `generated` as given.
 */
export function composeHeader(
  doc: ParsedDocument,
  written: NoteState,
  vocab: Vocabulary | undefined,
  generated: Generated | undefined,
): NoteHeader {
  const prev = headerOf(doc);
  // Every write keeps in each section only the confirmations the fixed rule
  // selects (ADR 0082), before the file-level fields are trimmed: the gate
  // recomputes those from the written lists and would refuse a file-level
  // `verified` folded from entries the lines no longer hold.
  const note = compactNoteVerified(written);
  const fold = foldNote(doc, note, vocab);
  const h: NoteHeader = {};
  if (prev.type !== undefined) h.type = prev.type;
  if (prev.title !== undefined) h.title = prev.title;
  if (prev.description !== undefined) h.description = prev.description;
  if (prev.resource !== undefined) h.resource = prev.resource;
  if (prev.tags !== undefined && prev.tags.length > 0) h.tags = prev.tags;
  h.status = fold.status;
  if (generated) h.generated = generated;
  if (fold.verified) h.verified = fold.verified;
  if (fold.stale_after) h.stale_after = fold.stale_after;
  if (note.sources && note.sources.length > 0) h.sources = note.sources;
  h.taflux = {
    profile: PROFILE,
    classification: fold.classification,
    ...(note.proposed_location ? { proposed_location: note.proposed_location } : {}),
    ...(note.proposal_for ? { proposal_for: note.proposal_for } : {}),
    ...(note.proposal_base ? { proposal_base: note.proposal_base } : {}),
    ...(note.proposal_reason ? { proposal_reason: note.proposal_reason } : {}),
    ...(note.defaults && Object.values(note.defaults).some((v) => v) ? { defaults: note.defaults } : {}),
    sections: orderLikeHeadings(doc, note.sections),
  };
  return h;
}

/**
 * Section lines follow the heading order (§2.3). Lines without a heading keep
 * their place at the end, so the gate can name them instead of losing them.
 */
export function orderLikeHeadings(doc: ParsedDocument, sections: readonly SectionState[]): SectionState[] {
  const pos = new Map<string, number>();
  doc.sections.forEach((s, i) => {
    if (s.id) pos.set(s.id, i);
  });
  return [...sections]
    .map((s, i) => ({ s, i }))
    .sort((a, b) => {
      const pa = pos.get(a.s.id) ?? Number.MAX_SAFE_INTEGER;
      const pb = pos.get(b.s.id) ?? Number.MAX_SAFE_INTEGER;
      return pa !== pb ? pa - pb : a.i - b.i;
    })
    .map(({ s }) => s);
}

/** Convenience: the derivation of one section of a document. */
export function deriveSectionOf(
  doc: ParsedDocument,
  note: NoteState,
  id: string,
  vocab?: Vocabulary,
): SectionDerivation | undefined {
  const state = note.sections.find((s) => s.id === id);
  if (!state) return undefined;
  const body = doc.sections.find((s) => s.id === id)?.body ?? "";
  return deriveSection(state, body, reviewIntervalOf(state, note, vocab, headerOf(doc).type));
}
