/**
 * The adapter contract between panels and the MCP server, plus the view types
 * of the tools' `structuredContent`.
 *
 * Panels receive `callTool` by injection and never import a transport, so they
 * can be mounted in another shell (§9). Every mutation goes through the same
 * MCP tools the agent uses; the backend authenticates a human and sets
 * `actor: "human"` server-side.
 */

import type { Classification } from "./classification.js";

export interface ToolResult {
  content: { type: string; text?: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export type CallTool = (name: string, args: Record<string, unknown>) => Promise<ToolResult>;

/** A thrown value as display text. */
/**
 * The stable identifier of a tool error, if the server named one
 * (`reasons.ts` in the knowledge store). Branch on this, never on the text.
 */
export function errorReason(res: ToolResult): string | undefined {
  const error = res.structuredContent?.error as { reason?: string } | undefined;
  return error?.reason;
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Injected into every panel. */
export interface Adapter {
  callTool: CallTool;
}

export interface NoteListing {
  file: string;
  title: string;
  /** Human listings only: sections without a stored id (written outside taflux). */
  unaddressed?: number;
  /** Human listings only: the file lies outside every bundle. */
  outside_bundles?: true;
}

/** A section written outside taflux: no id, no state, never rendered. */
export interface UnaddressedSection {
  title: string;
  depth: number;
  body: string;
}

/** A typed edge as the header stores it, once, at its owner (entwurf §2.5). */
export interface Edge {
  type: string;
  /** `sec-…` in the same file, or `taflux://bnd_…/sec-…`. */
  to: string;
  state: "proposed" | "confirmed" | "removed";
  /** Why the two sections belong together (one line, at most 200 chars). */
  note?: string;
}

/** One `verified` entry: who vouched for which text, when. */
export interface VerifiedEntry {
  by: string;
  at: string;
  hash: string;
}

/**
 * A section's stored state: one line of the header's `taflux.sections`.
 * Trust is not in here; it is derived (`SectionDerived`).
 */
export interface SectionState {
  id: string;
  /** The section's own curated type (a file is only the container). */
  type?: string;
  validity: "current" | "superseded" | "retired";
  superseded_by?: string;
  retention?: "lesson" | "history" | "reference";
  tier?: "binding" | "recommended" | "informational";
  classification?: Classification;
  classification_confirmed_at?: string;
  curation: "human_only" | "human_on_doubt" | "ai_curated";
  quarantine?: { by: string; at: string; token: string };
  owner?: string;
  review_interval?: string;
  origin?: string;
  /** Ids of the note's `sources` entries the section rests on (ADR 0100). */
  sources?: string[];
  reopened?: { at: string; reason: string };
  verified?: VerifiedEntry[];
  edges?: Edge[];
  /** The commit holding the text an agent rewrite replaced. */
  previous?: string;
  /**
   * Read and kept, without effect (ADR 0049): where a
   * rule holds is set at its bundle only.
   */
  scope?: "local" | "shared";
  /** Axis changes an agent is asking for and a human has not answered. */
  proposed_changes?: {
    key: "classification" | "validity" | "retention" | "curation";
    from?: string;
    to: string;
    reason?: string;
    at: string;
  }[];
}

export type Trust = "confirmed" | "confirmed_other_text" | "unconfirmed";

/** The values the server derives from the state and the text (§3.2). */
export interface SectionDerived {
  trust: Trust;
  okf: "unverified" | "machine-confirmed" | "human-reviewed";
  hash: string;
  /** Latest human confirmation of any text. */
  last_reviewed?: string;
  stale_after?: string;
  owner?: string;
  review_interval?: string;
  /** Where the rule holds: its bundle's (ADR 0036, ADR 0049). */
  scope?: "local" | "shared";
}

export interface SectionView {
  id: string;
  title: string;
  depth: number;
  body: string;
  state: SectionState;
  derived: SectionDerived;
  /**
   * The server's checksum of this title and text; «Confirm» sends it back,
   * so that only what is on the screen is confirmed.
   */
  seen_hash?: string;
  /** The text an agent rewrite replaced, read by the server from git. */
  previous_body?: string;
}

/**
 * File defaults (`taflux.defaults`), for sections without their own value.
 * Never a classification or a confirmation.
 */
export interface NoteDefaults {
  owner?: string;
  review_interval?: string;
  curation_cap?: SectionState["curation"];
}

export interface NoteView {
  file: string;
  /** The note's bundle (ADR 0036, for `derived.scope`). */
  bundle_id?: string;
  frontmatter: Record<string, unknown>;
  sections: SectionView[];
  defaults?: NoteDefaults;
  /** Human reads only: text in this file that carries no stored id. */
  unaddressed?: UnaddressedSection[];
  /** Fingerprint of the note as read; the base for moving it (ADR 0019). */
  fingerprint?: string;
  /**
   * Asked for with `precedence_hidden: true`: per section, how
   * many exceptions, contradictions and refinements it has with a section
   * in a bundle this person may not read. Kind and count only.
   */
  precedence_hidden?: Record<string, HiddenPrecedence[]>;
  /** The server could not reach its index, so it could not count them. */
  precedence_hidden_unchecked?: boolean;
  /**
   * `note_context` (ADR 0037): sections an open contradiction with a
   * section this person may not read keeps from being confirmed.
   */
  contradicted_hidden?: string[];
  /** With `contradicted_hidden`: the admin groups, whom to ask. */
  admin_groups?: string[];
}

/** Edges left out of a section's precedence because the far side is unreadable. */
export interface HiddenPrecedence {
  kind:
    | "exception_to"
    // ADR 0047: an exception across bundles that does not hold (the rule
    // does), named at the exception only.
    | "exception_requested"
    | "exception_lapsed"
    | "exception_rejected"
    | "has_exception"
    | "contradicts"
    // ADR 0049: at a rule that holds beyond its bundle; open only in the
    // other bundle, whose rule holds only there.
    | "contradicted_locally"
    | "refines"
    | "refined_by"
    // ADR 0036: both hold, each where it is meant to.
    | "parallel";
  count: number;
}

export interface SearchHit {
  file: string;
  section_id: string;
  title: string;
  depth: number;
  summary: string;
  /** The index's view of the state: the axes it filters and ranks on. */
  state: {
    classification: NonNullable<SectionState["classification"]>;
    validity: SectionState["validity"];
    trust: Trust;
    tier?: SectionState["tier"];
  };
  score: number;
  body?: string;
}

/** One resolved edge as list_relations returns it. */
export interface RelationView {
  rel: string;
  target: string;
  file: string;
  section_id: string;
  /** `structure` | `text` | `stored` | `incoming`. */
  origin: "structure" | "text" | "stored" | "incoming";
  /** Typed edges only. */
  state?: Edge["state"];
  /**
   * Own typed edges whose role binds a confirmation (ADR 0048): whether it
   * still holds for both texts.
   */
  confirmation?: "confirmed" | "lapsed";
  /** True for an edge another section owns and points at this one. */
  incoming?: boolean;
  /** Typed edges: why the two sections belong together. */
  note?: string;
  /** What the code reads into the edge type (vocabulary `role`). */
  role?: "contradiction" | "exception" | "supersedes" | "refinement" | "parallel" | "related";
  /** Incoming typed edges: the name read from this end (ADR 0044). */
  reverse?: string;
  /**
   * Contradictions only, false when it is none (ADR 0036): both rules hold
   * only in their own bundle. It blocks nothing.
   */
  in_force?: false;
  /**
   * Contradictions only, false when it is in force but blocks only the
   * other side (ADR 0049): this rule holds beyond its bundle, the other
   * only in its own.
   */
  blocks?: false;
  /** Contradictions: what resolving could look like (server-computed). */
  resolve?: {
    suggestion: {
      winner: "this" | "other" | null;
      hint: "binding" | "unordered" | "same_bundle";
    };
    exception_this_wins: boolean;
    exception_other_wins: boolean;
    supersede_this_wins: boolean;
    supersede_other_wins: boolean;
  };
  title?: string;
  validity?: SectionState["validity"];
  trust?: Trust;
  dangling: boolean;
  /**
   * An exception from a rule in another bundle with a request (ADR 0047),
   * at the section that asked: whether it holds now (E3a). Absent for an
   * exception without a request (it holds, as before).
   */
  exception?: {
    status: "requested" | "approved" | "lapsed" | "rejected";
    rejected_note?: string;
  };
}

export interface RelationsView {
  file: string;
  section_id: string;
  relations: RelationView[];
  pending: RelationView[];
  /**
   * Edges left out because their other side lies in a bundle the person
   * may not read: how many of which type, nothing more (ADR 0017). Absent when
   * nothing was left out.
   */
  not_readable?: { rel: string; count: number }[];
}

/** The near-miss evidence a write returns instead of inventing a term. */
export interface TermNeighbour {
  term: string;
  score: number;
  description?: string;
  method: "embedding" | "string";
}

export interface TermProposal {
  kind: "type" | "tag" | "relation";
  written: string;
  resolved_to?: string;
  near_misses: TermNeighbour[];
  question: string;
  known_terms: string[];
}

/**
 * One row of `list_review_queue`, mirroring the server's `ReviewItem`.
 *
 * The kind of review work is derived from evidence rather than stored as a
 * status, so it cannot drift: `proposed_changes` (a machine is asking),
 * missing `last_reviewed` (never reviewed), `confirmation_outdated` (reviewed,
 * but a different text), `reopened` (a run asked for a fresh look) and
 * `stale_confirmation` (confirmed before the cut-off).
 */
export interface ReviewItem {
  file: string;
  section_id: string;
  title: string;
  type?: string;
  tier?: "binding" | "recommended" | "informational";
  validity: string;
  /** Derived (§3.2). */
  trust: Trust;
  bundle?: string;
  origin?: string;
  classification_confirmed_at?: string;
  /** The latest human confirmation, of any text. Absent means: never read. */
  last_reviewed?: string;
  reopened?: { at: string; reason: string };
  stale_confirmation?: boolean;
  confirmation_outdated?: boolean;
  proposed_changes?: SectionState["proposed_changes"];
  reason: string;
  /** `reason` as an identifier; absent from servers older than this editor. */
  reason_code?: "proposal" | "import" | "outdated" | "pending_edges" | "never" | "reopened";
}

export interface ReviewQueueView {
  items: ReviewItem[];
  withheld_imports: number;
  inbox: { file: string; title: string; proposed_location?: string }[];
}

/** One quarantined, blind-written section awaiting human review (E5-a §3.4). */
export interface QuarantineItem {
  file: string;
  section_id: string;
  title: string;
  /** The blind-written text, shown so a person reads it before acting. */
  body: string;
  /** As `SectionView.seen_hash`, for «Release and confirm». */
  seen_hash?: string;
  /** Which write-only client produced it. */
  quarantined_by?: string;
  /** The token the receipt URL carries; binds the receipt to this section. */
  quarantine_token?: string;
  /** When the blind write landed. Server-set, output only (E-UX4). */
  quarantined_at?: string;
  type?: string;
  classification?: Classification;
  bundle?: string;
  /**
   * A proposal to an existing section (Schritt 9): the section
   * (`file#sec-…`), why, its text now (absent where the person may not
   * read it), and whether it changed since the proposal.
   */
  proposal_for?: string;
  proposal_reason?: string;
  target_body?: string;
  target_changed?: boolean;
}

export interface QuarantineView {
  items: QuarantineItem[];
}

export interface SearchResult {
  hits: SearchHit[];
  toc: {
    file: string;
    sections: { section_id: string; title: string; depth: number }[];
  }[];
  trust_signal?: "weak_match";
}
