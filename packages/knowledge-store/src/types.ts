/**
 * Public types of the knowledge-store library.
 *
 * Profile `taflux-okf/2`: every `.md` file IS an OKF v0.3 concept. Its YAML
 * header carries the native OKF fields (type, title, description, resource,
 * tags, status, generated, verified, stale_after, sources) with OKF
 * semantics, and exactly one producer key, `x-taflux-state:` (ADR 0097),
 * with one flow-style line per section. In the code the block is `taflux`.
 *
 * There is no second file. The former `*.meta.yaml` sidecar is gone: a second
 * file was a second truth that an OKF consumer never saw, and every export had
 * to translate between the two (and could get it wrong in the direction that
 * leaves the house). Now the export only filters.
 */

// The governance axes (§2.4).
export type Classification = "public" | "internal" | "confidential" | "secret";
/**
 * Axis 1, the lifecycle of a section. Called `validity`, not `status`: the key
 * `status` belongs to OKF (draft | stable | deprecated) on file level, and two
 * meanings of one key in one header would be read wrong by somebody.
 */
export type Validity = "current" | "superseded" | "retired";
export type Retention = "lesson" | "history" | "reference";
/**
 * Axis «Bindingness» / «Verbindlichkeit» in the interface; `tier` and `Tier`
 * only in the code and the header key (glossar-de-en.md, I-7).
 */
export type Tier = "binding" | "recommended" | "informational";
export type Curation = "human_only" | "human_on_doubt" | "ai_curated";

/**
 * Axis 3, DERIVED and never stored (§3.2). As a stored field every writer
 * would have to keep it in step with `last_reviewed` and the body hash;
 * three fields describing one fact drift apart in exactly the cases that
 * matter (an agent rewrite after a confirmation). It is computed from
 * `verified` and `reopened`:
 *
 *  - `confirmed`             a human entry for THIS text, newer than `reopened`
 *  - `confirmed_other_text`  a human confirmed an earlier text
 *  - `unconfirmed`           otherwise
 *
 * The former value `blocked` belonged to facts (milestone 9), not to sections.
 */
export type Trust = "confirmed" | "confirmed_other_text" | "unconfirmed";

/** OKF §5.3 trust tiers, lowest first. */
export type OkfTier = "unverified" | "machine-confirmed" | "human-reviewed";

/**
 * Why a confirmed section was reopened for review. `heading` is taflux's own
 * addition: a changed title or level is not in the body hash, but it changes
 * what the section claims to be about.
 */
/**
 * Why a section was reopened. All but `request` come from internal runs;
 * `request` is a person asking for a fresh review (for instance by someone
 * else), app-only, with `by` naming that person.
 */
export type ReopenReason = "interval" | "source" | "neighbor" | "hint" | "edge" | "heading" | "request";

/**
 * One verification event, anchored to the text it covers. `by` is an OKF
 * actor (§7): `human:<id>` entries are written only on the app-only
 * confirmation path, `process:<id>` entries only by internal runs.
 */
export interface VerifiedEntry {
  by: string;
  /** ISO 8601 instant, `Z`, seconds. */
  at: string;
  /** `sha256:<hex>` over the normalised body at that moment. */
  hash: string;
}

/**
 * Who last changed a section's content — text, title or classification —
 * through taflux, and a fingerprint of that content (ADR 0020, four-eyes
 * principle). Written by the server on every write that changes the
 * content, never by a tool argument.
 *
 * The fingerprint is what makes the name trustworthy: a change made outside
 * taflux (by hand, in git) leaves the old entry standing but no longer
 * matching, and then nobody counts as the author for sure. In a bundle with
 * `four_eyes` that blocks confirming until someone saves through taflux.
 */
export interface SectionLastChange {
  /**
   * `human:<id>` of the person; for an agent, the person it acts for. With
   * `git_author: role` a pseudonym `pseudo:<hex>` instead, so the setting still
   * keeps names out of the repository.
   */
  by: string;
  /** ISO 8601 instant, `Z`, seconds. */
  at: string;
  /** `sha256:<hex>` from `sectionFingerprint`. */
  hash: string;
}

export interface Reopened {
  at: string;
  reason: ReopenReason;
  /** Only for `request`: the person who asked (`human:<operator>`). */
  by?: string;
}

/**
 * Blind-write quarantine (E5-a). One key instead of four, so the section line
 * stays one line and `grep quarantine` finds every case.
 *
 *  - `by`: client id of the write-only endpoint (from its config, never from
 *    the request), or `outside-write-path` for adopted text.
 *  - `at`: when it entered quarantine, for the expiry run.
 *  - `token`: binds the receipt link of the blind writer to this section. A
 *    reference, not a credential.
 */
export interface Quarantine {
  by: string;
  at: string;
  token: string;
}

/**
 * A typed edge, stored ONCE, at its owning section. The far end learns about
 * it from the index (backlinks) and the referrer register.
 *
 * An edge is not stored at both ends, and the structural edges
 * (parent/child/prev/next/sibling) and body mentions are not stored at all.
 * Each of those would be a second copy of something stored elsewhere (the
 * other end, the heading order, the body) that the gate has to keep in
 * step. They are computed on read.
 *
 * `state`: `proposed` (an agent added it; it already widens the search space,
 * shown as a proposal), `confirmed` (a human added or accepted it), `removed`
 * (an agent asked to remove a confirmed edge; removal shrinks the
 * responsibility hull, so a human settles it).
 */
export type EdgeState = "proposed" | "confirmed" | "removed";
export interface Edge {
  type: string;
  /** `sec-…` in the same file, or `taflux://bnd_…/sec-…` (ADR 0098). */
  to: string;
  state: EdgeState;
  /**
   * Why the two sections belong together, in one line (at most
   * EDGE_NOTE_MAX characters). Written by whoever set the edge; an agent's
   * note is the reason for its proposal. A confirmed edge's note is changed
   * by a person only: it explains a link a person vouched for.
   *
   * Not part of the text hash: changing it alone does not touch a
   * confirmation. Whether both ends must be reviewed again is asked at the
   * time of the change (`set_relation_note`, `reopen`).
   */
  note?: string;
  /**
   * An exception across bundles (ADR 0047): its request, approval and
   * rejection, each bound to the fingerprints of both texts. Written by
   * the server only (request_exception, decide_exception,
   * resolve_contradiction across bundles); in no input schema. Whether the
   * exception holds is worked out when read (`exceptionStatus`), never
   * stored.
   */
  approval?: EdgeApproval;
  /**
   * Who confirmed an edge with the role refinement, supersedes,
   * contradiction or parallel, and on which two texts (ADR 0048, point 4).
   * Written by the server only (settle_relation, resolve_contradiction);
   * in no input schema. Whether it still holds is worked out when read
   * (`edgeConfirmationStatus`): it lapses when either text changes.
   */
  confirmation?: ApprovalStamp;
}

/** Who asked or decided, when, and on which texts (ADR 0047, point 3). */
export interface ApprovalStamp {
  /** `human:<id>`: a signed-in person, never an agent. */
  by: string;
  at: string;
  /** `sectionFingerprint` of the exception (the owner, S). */
  s: string;
  /** `sectionFingerprint` of the rule (the target, T). */
  t: string;
}

/** A rejection names its reason; it is not bound to the texts. */
export interface RejectionStamp {
  by: string;
  at: string;
  note: string;
}

export interface EdgeApproval {
  requested?: ApprovalStamp;
  approved?: ApprovalStamp;
  rejected?: RejectionStamp;
}

/**
 * A proposal a person rejected (ADR 0048, point 5), kept at the owner's
 * section, not as an edge: many readers take every edge that is not
 * `removed` as live. `s` and `t` are the fingerprints of both texts when it
 * was rejected; while both still match, an agent may not propose the same
 * edge again.
 */
export interface RejectedEdge {
  type: string;
  to: string;
  by: string;
  at: string;
  s: string;
  t: string;
}

/** Reserved for milestone 6 (machine review); stored, not interpreted. */
export interface AiReview {
  status: string;
  checked_at: string;
  evidence?: string;
  chain?: string;
}

/** Reserved for milestone 6: the autonomy frame a section was approved for. */
export interface Frame {
  features: string[];
  hash: string;
}

/** Where a section's text came from; absent means it was written here. */
export type SectionOrigin = "import";

/** The axes an agent may ask about. Deriving keys are not on this list. */
export type ProposableKey = "classification" | "validity" | "retention" | "curation";

/** One axis change an agent proposes and a human settles. */
export interface ProposedChange {
  key: ProposableKey;
  /**
   * The value the agent saw, so a reviewer can tell when the proposal was made
   * against a value that has since changed.
   */
  from?: string;
  to: string;
  /** Shown to the reviewer. */
  reason?: string;
  /** ISO timestamp. */
  at: string;
}

/**
 * One line of `taflux.sections` (§2.3). The field order here is the canonical
 * key order of the serialiser (see `SECTION_KEYS` in header.ts).
 *
 * `classification`, `tier` and `curation` are written out on every section
 * (E11): defaults are copied at creation, not inherited at read time. So
 * `grep "classification: secret"` finds every secret section, and lowering a
 * file default cannot silently lower the sections that inherited it — that
 * operation no longer exists.
 */
export interface SectionState {
  /** Stable id, e.g. "sec-b1e8d4"; must match a heading marker. */
  id: string;
  /**
   * The section's curated type. It belongs to the section: the review interval
   * and curation cap hang on it (concept §Typisierung). The file `type` is the
   * OKF routing type and stays authored.
   */
  type?: string;
  validity: Validity;
  /** Required iff `validity` is `superseded`: `sec-…` or `taflux://bnd_…/sec-…`. */
  superseded_by?: string;
  /** Forbidden on `current`. */
  retention?: Retention;
  tier: Tier;
  classification: Classification;
  /**
   * When a human settled the level. Absent means the level is still a guess,
   * and filtering trust spaces omit the section. Server-side only.
   */
  classification_confirmed_at?: string;
  curation: Curation;
  quarantine?: Quarantine;
  /** A role or team, never a person; else `defaults.owner`. */
  owner?: string;
  /** E.g. "3M"; else `defaults`, else the type's default. */
  /**
   * Read and kept, without effect (ADR 0049, point 2):
   * where a rule holds is set at its bundle only (`ruleScopeOf`). A file that
   * still has it loads; `set_section_state` no longer takes it.
   */
  scope?: RuleScope;
  review_interval?: string;
  origin?: SectionOrigin;
  /** Ids of file-level `sources` entries. */
  sources?: string[];
  /** Id of a value monitor (source watcher). */
  monitor?: string;
  reopened?: Reopened;
  /** Server-side only. */
  verified?: VerifiedEntry[];
  /** Server-side only; see `SectionLastChange`. */
  last_change?: SectionLastChange;
  ai_review?: AiReview;
  frame?: Frame;
  proposed_changes?: ProposedChange[];
  edges?: Edge[];
  /** Server-side only; see `RejectedEdge` (ADR 0048). */
  rejected_edges?: RejectedEdge[];
  /**
   * The commit whose text an agent rewrite replaced, until a human has
   * compared both. Replaces the former `previous_body`, which put a whole
   * multi-line body into the header; git already has that text.
   */
  previous?: string;
}

/**
 * Per-file defaults, copied into new sections at creation. Classification and
 * tier are deliberately not here any more (E11): they are taken from the
 * anchor section, else the type, else `internal`.
 */
export interface NoteDefaults {
  owner?: string;
  review_interval?: string;
  /** A ceiling, not an actual value. */
  curation_cap?: Curation;
}

/**
 * Provenance pointer of an import or research data, `taflux` in the model,
 * `sources[].x-taflux-source` in the file (ADR 0097).
 */
export interface SourceTaflux {
  /** Opaque id of the source document. Never a file path. */
  doc?: string;
  version?: string | number;
  /** `sha256:<hex>` of the extracted text. */
  hash?: string;
  /** Research: when the web was read; `resource` is then the URL. */
  researched_at?: string;
  query?: string;
  /**
   * Import: the id of the import's own entry, on every foreign entry taken
   * over with it, meaning «came with this imported document» (ADR 0100,
   * point 8).
   */
  imported_with?: string;
}

/** One OKF `sources` entry (§5.1) with taflux's pointer under `taflux`. */
export interface SourceEntry {
  id: string;
  resource: string;
  title?: string;
  author?: string;
  usage_count?: number;
  last_modified?: string;
  taflux?: SourceTaflux;
}

/** OKF `generated` (§5.2). Primary: set by every write, never derived. */
export interface Generated {
  by: string;
  at: string;
}

/**
 * The primary taflux state of one note: what the write paths change. The
 * derived header fields (status, verified, stale_after, taflux.classification)
 * are recomputed from it on every write and never set by hand.
 */
export interface NoteState {
  defaults?: NoteDefaults;
  /**
   * The bundle proposed for a note waiting in the inbox. Cleared when filed.
   */
  proposed_location?: string;
  /**
   * A proposed change to an existing section (`propose_change`, Schritt 9): the
   * note holds the new text as its one section, waits in
   * quarantine, and names the section it is for (`file#sec-…`), a hash of
   * the text the proposer saw (sha256 hex, ADR 0019) and why.
   */
  proposal_for?: string;
  proposal_base?: string;
  proposal_reason?: string;
  sources?: SourceEntry[];
  sections: SectionState[];
}

/** File-level `verified` entry (OKF, without hash). */
export interface FileVerified {
  by: string;
  at: string;
}

/** The derived file-level fields (§3.3). */
export interface FileFold {
  status: "draft" | "stable" | "deprecated";
  verified?: FileVerified[];
  stale_after?: string;
  classification: Classification;
}

/** A parsed section: a heading and the markdown under it. */
export interface Section {
  /** "" until `normalizeIds` assigns one. */
  id: string;
  /** Heading text without the `{#…}` marker. */
  title: string;
  /** Heading level 1–6. */
  depth: number;
  /** Markdown under the heading, without the heading line. */
  body: string;
}

export interface ParsedDocument {
  frontmatter: Record<string, unknown>;
  sections: Section[];
  /** Opaque handle for lossless reserialisation; do not depend on its shape. */
  _ast: unknown;
}

export interface GitAuthor {
  name: string;
  email: string;
  /**
   * Lines appended to the commit message as git trailers, e.g.
   * `Taflux-Actor: agent` (ADR 0011, point 2). Set by the server from the
   * sign-in, never by the client.
   */
  trailers?: readonly string[];
  /**
   * The committer, when it differs from the author: with sign-in the person
   * is the author and the endpoint (TAFLUX_GIT_AUTHOR_*) the committer.
   */
  committer?: { name: string; email: string };
}

/**
 * Who drives a state transition. Set by the server, never by the client
 * (§4.3): "agent" by default, "human" only for the authenticated editor
 * backend. Only a human may confirm, lower the classification, supersede or
 * reactivate (see `assertStateTransition`).
 */
export type Actor = "agent" | "human";

/** One entry of the curated `type` vocabulary from schema/vocabulary.md. */
export interface TypeVocabularyEntry {
  type: string;
  default_tier?: Tier;
  /** E.g. "3M". */
  default_review_interval?: string;
  /** A ceiling, not an actual value. */
  curation_cap?: Curation;
  /** Alternative spellings that canonicalise to `type` on write. */
  synonyms?: string[];
  /** One sentence; embedded together with the term for near-miss detection. */
  description?: string;
}

/** A curated tag or relation name. Same shape for both; only the list differs. */
export interface TermVocabularyEntry {
  term: string;
  synonyms?: string[];
  description?: string;
  /** Relations only: what the code reads into this edge type. */
  role?: RelationRole;
  /**
   * Relations only, required (ADR 0044): the name of the edge read from its
   * target, so both ends read from the section one is reading:
   * `ausnahme_von` at the exception, «gilt mit Ausnahme von» at the rule.
   * For an edge that reads the same both ways, the term itself.
   */
  reverse?: string;
}

/**
 * The meanings the code acts on, whatever a vocabulary calls the term:
 *
 *  - `contradiction` — the two sections answer the same question
 *    differently and nobody has decided yet. Neither end may be confirmed
 *    while it stands (between current sections).
 *  - `exception` — decided: the edge's owner restricts or overrides its
 *    target, and wins where it applies.
 *  - `supersedes` — the owner replaces the target (with `superseded_by`).
 */
/**
 * What the code reads into a relation term (docs/entwurf/vorrang.md#tfx-5aeddbd).
 * `refinement` (ADR 0018): this rule states that one more
 * precisely, and both hold.
 */
export type RelationRole =
  | "contradiction"
  | "exception"
  | "supersedes"
  | "refinement"
  // ADR 0036: both rules hold, each where it is meant
  // to; no precedence, no block. Arises only from resolving a
  // contradiction (outcome `parallel`).
  | "parallel"
  // ADR 0086: the two texts deal with the same thing, nothing more. Says
  // nothing about which text holds; the only type allowed between two
  // sections in two bundles that each hold only for themselves (`scope:
  // local`). Reads the same from both ends (`reverse` is the term itself).
  // For confirming it counts as an edge without a role (ADR 0048, point 3).
  | "related";

/**
 * Where a rule is meant to hold (ADR 0036): `local` only in its own
 * bundle, `shared` beyond it. Declared per bundle in the manifest, per
 * section in the file header as a deviation; neither given: `shared`.
 */
export type RuleScope = "local" | "shared";

/**
 * The curated vocabulary. The commit gate (§6) rejects types and tags outside
 * it for knowledge files.
 */
export interface Vocabulary {
  types: Map<string, TypeVocabularyEntry>;
  tags: Set<string>;
  /** OKF reserved types ("view", "schema") for `_views/**` and `schema/**`. */
  reserved: Set<string>;
  /** Curated relation names; structural names are always allowed. */
  relations: Map<string, TermVocabularyEntry>;
  /** Full entries for tags, carrying synonyms/descriptions. */
  tagEntries: Map<string, TermVocabularyEntry>;
}

/** Which vocabulary list a term belongs to. */
export type VocabularyKind = "type" | "tag" | "relation";
