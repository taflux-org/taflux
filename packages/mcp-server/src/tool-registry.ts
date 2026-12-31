import type { Actor, PolicyCapability, PolicyEndpoint, TrustSpace } from "@taflux/knowledge-store";
import { authorize, isFilteringSpace, modelDisclosureFor, spaceAdmitsEgress } from "@taflux/knowledge-store";
import {
  type Delivers,
  movedHeadings,
  noSections,
  noteOutline,
  readSections,
  relationEnds,
  reviewItems,
  searchHits,
  similarSection,
} from "./delivered-sections.js";

/**
 * The tool registry (§Endpunkt-Profile).
 *
 * All endpoints share one codebase and one capability table; an endpoint is
 * instantiated with a profile that can only remove tools, never add them. A
 * separate server per client type would let whoever reaches the weaker one
 * bypass the stronger.
 */

/**
 * Who may see a tool (§Die Protokollgrenze), mirroring MCP Apps'
 * `_meta.ui.visibility`.
 *
 * Hosts are supposed to honour that field, but this cannot be verified, so
 * the server enforces it as well: `offers` never registers an app-only tool
 * on a model endpoint.
 */
export type ToolVisibility = "app" | "model" | "both";

/**
 * Which side of the protocol boundary an endpoint sits on. Derived from the
 * server-set actor: humans use the app channel, agents the model channel.
 */
export type ToolChannel = "model" | "app";

export function channelOf(actor: Actor): ToolChannel {
  return actor === "human" ? "app" : "model";
}

/** The `_meta.ui` block for a host, or undefined when visible to both. */
export function uiMetaFor(name: string): { visibility: string[] } | undefined {
  const t = capabilityOf(name);
  if (!t || t.visibility === "both") return undefined;
  return { visibility: t.visibility === "app" ? ["app"] : ["model"] };
}

/** What an endpoint may do at all. */
export type ProfileMode = "read_write" | "read_only" | "write_only";

export interface EndpointProfile {
  /** Goes on every audit event, so one audit path serves every profile. */
  name: string;
  mode: ProfileMode;
  /**
   * Client id of a write-only endpoint (`TAFLUX_CLIENT_ID`), stamped as
   * `quarantined_by` on every section it writes. Required under write_only so
   * the per-client quota (§3.5) and the editor filter work. Taken from the
   * environment at boot, never from a tool call, because callers could forge it.
   */
  clientId?: string;
}

export const PROFILES: Record<ProfileMode, EndpointProfile> = {
  read_write: { name: "read-write", mode: "read_write" },
  read_only: { name: "read-only", mode: "read_only" },
  write_only: { name: "write-only", mode: "write_only" },
};

/**
 * Resolves a profile name from the environment. Unset means read_write, since
 * existing deployments rely on it; an unknown name falls back to read_only so
 * a typo costs capability rather than confidentiality.
 */
export function resolveProfile(name: string | undefined): EndpointProfile {
  // Both the documented kebab-case names and the internal ProfileMode
  // spellings are accepted.
  switch ((name ?? "").trim()) {
    case "read-write":
    case "read_write":
      return PROFILES.read_write;
    case "write-only":
    case "write_only":
      return PROFILES.write_only;
    case "read-only":
    case "read_only":
      return PROFILES.read_only;
    default:
      return name === undefined || name.trim() === "" ? PROFILES.read_write : PROFILES.read_only;
  }
}

export interface ToolCapability {
  name: string;
  visibility: ToolVisibility;
  /** Changes stored knowledge; always ends in a commit. */
  writes: boolean;
  /**
   * Can return stored section text or ids. Independent of `writes`: tools that
   * return what they wrote are readers and excluded from write-only profiles.
   */
  reads: boolean;
  /**
   * Reads the working tree by path instead of going through the index.
   *
   * Separate indexes make protected sections unfindable but not unreadable,
   * since e.g. `read_note(path)` bypasses the index. Such tools are therefore
   * not offered at all in a filtering trust space.
   */
  worktree: boolean;
  /**
   * Opens an outbound channel such as web search or URL fetch.
   *
   * The inverse of `worktree`: refused in spaces that admit secret sections.
   * The tool itself is withheld rather than its requests filtered, because a
   * query formulated after reading a secret section can leak it without
   * quoting it (§Werkzeuge nach Modus).
   */
  network: boolean;
  /** Requires a server-set human actor. */
  human_only: boolean;
  /**
   * Not offered under write_only even though it reads nothing, because it
   * alters existing knowledge.
   *
   * A blind writer may only add quarantined sections via create_section. An
   * overwrite would leave injected text in the local full index, and
   * quarantining the overwrite instead would let a foreign client hide
   * confirmed knowledge (forbidden by the §3.1 transition guard).
   */
  no_write_only: boolean;
  /** Where a filtering trust space offers it (policy.ts, PolicyCapability). */
  in_filtering: "no" | "both" | "read_write" | "only";
  /**
   * How the tool meets the reader groups (`readers` in each bundle
   * manifest). A required argument of `cap`, without a default: a new tool
   * that does not say how it touches bundles does not compile, instead of
   * reading every bundle in silence (variant A).
   */
  readerGroups: ReaderGroups;
  /**
   * Which sections an answer contains, for the encrypted log (ADR 0113).
   * Required by `cap` for every tool an agent may call: a new one that does
   * not say it does not compile, instead of handing out sections unrecorded.
   * Absent for human-only tools; what people read is not recorded.
   */
  delivers?: Delivers;
}

/**
 * What an input names, for the check before the tool runs:
 *  - `file`: a knowledge file path; its bundle must be readable.
 *  - `bundle`: a bundle path (or a list of them); it must be readable.
 *  - `ref`: a section reference (`sec-…`, `path.md#sec-…`,
 *    `taflux://bnd_…/sec-…`), resolved against the tool's `file` input; the bundle it
 *    points into must be readable. A reference that cannot be placed is left
 *    to the tool, which refuses it on its own (dangling).
 */
export type ReaderGroupsArgKind = "file" | "bundle" | "ref";

/**
 * The reader groups at the tool boundary
 * (docs/graveyard/entwurf-meilenstein-5-v1.md §5, Schritt 3; variant A).
 *
 * Every tool that opens a file by its path keeps to `readers`, not only
 * the search. The check sits in
 * front of the tool (tools.ts, `registerTools`), not inside each one, so a
 * tool cannot forget it, and this table says per tool what is checked.
 */
export interface ReaderGroups {
  /** Inputs that address knowledge; each must lie in a readable bundle. */
  args: readonly { name: string; kind: ReaderGroupsArgKind }[];
  /**
   * What the output can hold beyond the knowledge named by `args`:
   *  - `addressed`: nothing beyond it (the far end of a `ref` is checked).
   *  - `filtered`: entries from several bundles; the tool itself keeps them
   *    to readable bundles, and a test holds that for each such tool.
   *  - `structure`: no section text or title — names, paths, ids, counts.
   *  - `repo_wide`: curation over every file (vocabulary, derived files,
   *    references, reset). Human-only by this table; the reader groups do
   *    not apply.
   *  - `beyond_reader_groups`: on purpose, text of a section in a bundle the
   *    asker may not read: the request for an exception, to whoever may
   *    approve it (ADR 0047, point 4). Human-only; every showing is
   *    recorded in the audit log; a test holds the list of such tools.
   */
  output: "addressed" | "filtered" | "structure" | "repo_wide" | "beyond_reader_groups";
}

/**
 * Every tool and its capabilities; the only place that decides what an
 * endpoint offers. Tools missing here are not registered at all, so an
 * unclassified tool fails visibly instead of being granted silently.
 *
 * No tool uses `network` yet. The gate is wired and tested anyway so it is in
 * place before the first outbound tool arrives.
 */
export const TOOL_CAPABILITIES: readonly ToolCapability[] = [
  // Reads through the retrieval index, so the separated indexes protect it.
  cap(
    "search_knowledge",
    { args: [], output: "filtered" },
    { reads: true, in_filtering: "read_write", delivers: searchHits },
  ),
  // Several sections by address, from the same index, so a filtering space
  // offers it too (ADR 0130). A list of files is no `args` entry: the tool
  // keeps each section to readable bundles itself, and says so per section.
  cap(
    "read_sections",
    { args: [], output: "filtered" },
    { reads: true, in_filtering: "read_write", delivers: readSections },
  ),
  // The sections similar to one a person reads, for the editor's panel
  // «Zusammenhang» (ADR 0075): the same index and readable bundles as
  // search_knowledge, without reranker. People only.
  cap("similar_sections", { args: [], output: "filtered" }, { reads: true, human_only: true }),

  // Read section text, ids or titles from the working tree.
  cap("list_notes", { args: [], output: "filtered" }, { reads: true, worktree: true, delivers: noSections }),
  cap(
    "read_note",
    { args: [{ name: "file", kind: "file" }], output: "addressed" },
    { reads: true, worktree: true, delivers: noteOutline },
  ),
  cap(
    "list_relations",
    { args: [{ name: "file", kind: "file" }], output: "filtered" },
    { reads: true, worktree: true, delivers: relationEnds },
  ),
  cap("list_review_queue", { args: [], output: "filtered" }, { reads: true, worktree: true, delivers: reviewItems }),
  // The editor's lists, from the directory of the most closed space
  // (Schritt 10). People only: it returns text of every
  // readable section, also in quarantine, which no search serves an agent.
  // Never in a filtering space (in_filtering "no"): the directory lives in
  // the closed database only. `worktree`: the review view reads the files
  // the directory names, as list_review_queue does.
  cap("find_sections", { args: [], output: "filtered" }, { reads: true, worktree: true, human_only: true }),
  // Its counts and short lists, from the same directory (Stufe 3): titles
  // of notes and of the three sections confirmed last, so `filtered`.
  // A note with what other notes store about it (Stufe 4): titles of the
  // far ends, filtered to readable bundles. `file` is checked here; a note
  // named by a section id is checked inside the tool before it is read.
  cap(
    "note_context",
    { args: [{ name: "file", kind: "file" }], output: "filtered" },
    { reads: true, worktree: true, human_only: true },
  ),
  cap("directory_overview", { args: [], output: "filtered" }, { reads: true, worktree: true, human_only: true }),
  // The explorer's notes, from the same directory: names and titles of
  // readable bundles, so `filtered`. `worktree`, as the lists beside it: a
  // filtering space must not offer names of notes it holds back.
  cap("browse_notes", { args: [], output: "filtered" }, { reads: true, worktree: true, human_only: true }),
  // The notes in an inbox (Aufgabe C): titles and proposed
  // places of the readable bundles' inbox notes, so `filtered`. People
  // only, as the editor's other lists; agents have list_review_queue.
  // `worktree`: it reads the inbox notes and the files changed since the
  // directory's marker.
  cap("list_inbox", { args: [], output: "filtered" }, { reads: true, worktree: true, human_only: true }),

  // The open edges the asker may decide (C5): titles of both
  // ends and the note, filtered to files where the asker holds confirmer
  // and far ends she may read, so `filtered`. People only: an agent cannot
  // decide an edge. `worktree`: it reads the files the directory names.
  cap("list_edge_proposals", { args: [], output: "filtered" }, { reads: true, worktree: true, human_only: true }),

  // An exception across bundles (ADR 0047). Asking: the exception's file
  // and the rule, both readable. Listing: the one tool that shows text of
  // a bundle the asker may not read (the exception, to whoever may approve
  // it); people only, every showing recorded. Deciding: the rule readable;
  // the exception is named by `exception` (`taflux://bnd_…/sec-…`), on purpose not
  // in `args`, so the asker needs no read right there, and the result
  // names nothing of it but that address.
  cap(
    "request_exception",
    {
      args: [
        { name: "file", kind: "file" },
        { name: "target", kind: "ref" },
      ],
      output: "addressed",
    },
    { reads: true, writes: true, worktree: true, human_only: true },
  ),
  cap(
    "list_exception_requests",
    { args: [], output: "beyond_reader_groups" },
    { reads: true, worktree: true, human_only: true },
  ),
  // The project's exceptions that no longer hold (E3a): titles
  // of sections in files where the asker holds confirmer, the rule's title
  // only where she may read it, so `filtered`. People only, as the
  // editor's other lists.
  cap("list_lapsed_exceptions", { args: [], output: "filtered" }, { reads: true, worktree: true, human_only: true }),
  cap(
    "decide_exception",
    { args: [{ name: "target", kind: "ref" }], output: "addressed" },
    { reads: true, writes: true, worktree: true, human_only: true },
  ),

  // Vocabulary and bundle structure carry no section content, so filtering
  // spaces keep them.
  // In a filtering space only with cloud_access: read_write (§2.10): the
  // vocabulary and the bundle names come from its database.
  cap(
    "list_vocabulary",
    { args: [], output: "structure" },
    { reads: true, in_filtering: "read_write", delivers: noSections },
  ),
  cap(
    "list_bundles",
    { args: [], output: "structure" },
    { reads: true, in_filtering: "read_write", delivers: noSections },
  ),
  cap(
    "propose_vocabulary_term",
    { args: [], output: "structure" },
    { in_filtering: "read_write", delivers: noSections },
  ),

  // The confirmation path (§E1): an attestation by a person, reading and
  // rewriting the file's header by path. Visible to both channels since it
  // discloses nothing the model may not hear.
  cap(
    "confirm_section",
    { args: [{ name: "file", kind: "file" }], output: "addressed" },
    {
      reads: true,
      writes: true,
      worktree: true,
      human_only: true,
    },
  ),

  // Writers that only echo the caller's input, never the replaced text, so
  // they count as non-reading.
  cap(
    "write_section",
    { args: [{ name: "file", kind: "file" }], output: "addressed" },
    { writes: true, no_write_only: true, delivers: noSections },
  ),
  cap(
    "create_section",
    {
      args: [
        { name: "file", kind: "file" },
        { name: "target_bundle", kind: "bundle" },
      ],
      output: "filtered",
    },
    // In a filtering space it writes into the inbox repository only.
    { writes: true, in_filtering: "both", delivers: similarSection },
  ),
  // A proposal to an existing section (Schritt 9): written into
  // the inbox repository, never into the section. Offered in a filtering
  // space only (Schritt 11); without an inbox repository it refuses.
  // Returns nothing of the section.
  cap(
    "propose_change",
    { args: [{ name: "file", kind: "file" }], output: "filtered" },
    { writes: true, in_filtering: "only", delivers: noSections },
  ),
  // «Übernehmen» of a proposal in the editor: writes the proposal's text into
  // the section it names, then removes the proposal. A person only.
  cap(
    "apply_proposal",
    {
      args: [
        { name: "file", kind: "file" },
        { name: "target_file", kind: "file" },
      ],
      output: "addressed",
    },
    { reads: true, writes: true, worktree: true, human_only: true },
  ),

  // Writers that return stored state.
  cap(
    "set_section_state",
    { args: [{ name: "file", kind: "file" }], output: "addressed" },
    { reads: true, writes: true, worktree: true, delivers: noSections },
  ),
  cap(
    "delete_section",
    { args: [{ name: "file", kind: "file" }], output: "addressed" },
    { reads: true, writes: true, worktree: true, delivers: noSections },
  ),
  cap(
    "promote_heading",
    { args: [{ name: "file", kind: "file" }], output: "addressed" },
    { reads: true, writes: true, worktree: true, delivers: noSections },
  ),
  // Sources and footnotes (ADR 0100). set_source returns the sections it
  // changed or reopened, so it reads; both channels: an agent may take
  // trust away. remove_source is for people only, like confirm_section: an
  // agent's endpoint does not list it, since what is removed is out of
  // sight and a model has no need of it.
  cap(
    "set_source",
    { args: [{ name: "file", kind: "file" }], output: "addressed" },
    { reads: true, writes: true, worktree: true, no_write_only: true, delivers: noSections },
  ),
  cap(
    "remove_source",
    { args: [{ name: "file", kind: "file" }], output: "addressed" },
    { reads: true, writes: true, worktree: true, human_only: true },
  ),
  // Returns stored titles (preview), so it reads; both channels, since
  // «rename this section» is a natural request to the agent too.
  cap(
    "set_heading",
    { args: [{ name: "file", kind: "file" }], output: "addressed" },
    { reads: true, writes: true, worktree: true, delivers: movedHeadings },
  ),
  // The title of a whole note. Both channels, like a heading;
  // it echoes only the caller's title, but changes existing knowledge, so
  // not for blind writers.
  cap(
    "set_note_title",
    { args: [{ name: "file", kind: "file" }], output: "addressed" },
    { writes: true, worktree: true, no_write_only: true, delivers: noSections },
  ),
  cap(
    "set_relation",
    {
      args: [
        { name: "file", kind: "file" },
        { name: "target", kind: "ref" },
      ],
      output: "addressed",
    },
    { reads: true, writes: true, worktree: true, delivers: noSections },
  ),
  // A person decides an open edge
  // (docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-88b88e0): both ends
  // checked as for set_relation; human only, like confirm_section.
  cap(
    "settle_relation",
    {
      args: [
        { name: "file", kind: "file" },
        { name: "target", kind: "ref" },
      ],
      output: "addressed",
    },
    { reads: true, writes: true, worktree: true, human_only: true },
  ),
  cap(
    "delete_relation",
    {
      args: [
        { name: "file", kind: "file" },
        { name: "target", kind: "ref" },
      ],
      output: "addressed",
    },
    { reads: true, writes: true, worktree: true, delivers: noSections },
  ),
  cap(
    "set_relation_note",
    {
      args: [
        { name: "file", kind: "file" },
        { name: "target", kind: "ref" },
      ],
      output: "addressed",
    },
    { reads: true, writes: true, worktree: true, delivers: noSections },
  ),
  // Deciding which of two rules is in force is a person's call.
  cap(
    "resolve_contradiction",
    {
      args: [
        { name: "file", kind: "file" },
        { name: "other", kind: "ref" },
      ],
      output: "addressed",
    },
    {
      reads: true,
      writes: true,
      worktree: true,
      human_only: true,
    },
  ),

  // Human-only tools.
  cap("resolve_referrers", { args: [], output: "repo_wide" }, { reads: true, worktree: true, human_only: true }),
  // The rolling review cycle, started by hand: writes
  // `reopened` into notes of every bundle, so it is offered only where
  // writing is.
  cap(
    "run_review_cycle",
    { args: [], output: "repo_wide" },
    { reads: true, writes: true, worktree: true, human_only: true },
  ),
  // Writes schema/vocabulary.md and commits (it was not
  // marked as writing, so a read-only endpoint offered it).
  cap("describe_vocabulary_term", { args: [], output: "structure" }, { reads: true, writes: true, human_only: true }),
  cap(
    "import_note",
    {
      args: [
        { name: "file", kind: "file" },
        { name: "target_bundle", kind: "bundle" },
      ],
      output: "addressed",
    },
    { writes: true, human_only: true },
  ),
  cap("rebuild_index", { args: [], output: "structure" }, { human_only: true }),
  cap("check_consistency", { args: [], output: "structure" }, { human_only: true }),
  // The check per bundle and its vectors anew (ADR 0064): admins only
  // (roles.ts); numbers, no knowledge, so an admin need not read the bundle.
  cap("check_bundle", { args: [], output: "structure" }, { human_only: true }),
  cap("recompute_vectors", { args: [], output: "structure" }, { human_only: true }),
  // Operational notices (ADR 0065): admins only (roles.ts). A notice may
  // name a file: the tool leaves out every path the asker may not read
  // (tools/operational-notices.ts; held by operational-notices.test.ts).
  // Both use the repository folder (`.taflux/meldungen`), no knowledge and
  // no commit: not `writes`, not `reads`, but `worktree`.
  cap("list_operational_notices", { args: [], output: "filtered" }, { worktree: true, human_only: true }),
  cap("mark_operational_notice_done", { args: [], output: "structure" }, { worktree: true, human_only: true }),
  // The admin's list of open contradictions (ADR 0037): counts per pair of
  // bundles and the groups that may resolve them, repository-wide; of each
  // end only what the asker may read. Human only: an agent never learns
  // which bundles hold what it may not read.
  cap("list_open_contradictions", { args: [], output: "structure" }, { reads: true, human_only: true }),
  cap(
    "rebuild_derived",
    { args: [], output: "repo_wide" },
    {
      reads: true,
      writes: true,
      worktree: true,
      human_only: true,
    },
  ),
  cap("reset_knowledge", { args: [], output: "repo_wide" }, { writes: true, human_only: true }),
  // Who may read, change and confirm in a bundle (ADR 0014): admins only
  // (roles.ts). Reads no knowledge, so an admin need not read the bundle.
  cap("set_bundle_roles", { args: [], output: "structure" }, { writes: true, human_only: true }),
  // Accountability settings: every person may read
  // them in the editor — they say what is recorded about her; only admins
  // change them (roles.ts, ADR 0014); agents neither.
  cap("get_accountability", { args: [], output: "structure" }, { reads: true, human_only: true }),
  cap(
    "set_accountability",
    { args: [], output: "structure" },
    { reads: true, writes: true, worktree: true, human_only: true },
  ),
  cap(
    "create_my_area",
    { args: [], output: "structure" },
    {
      reads: true,
      writes: true,
      worktree: true,
      human_only: true,
    },
  ),
  cap(
    "set_review_intervals",
    { args: [], output: "structure" },
    { reads: true, writes: true, worktree: true, human_only: true },
  ),
  // Edge suggestions by a language model (ADR 0085): the editor's list,
  // the decision (writes only the log; the edge goes through set_relation)
  // and the policy.
  cap("list_edge_suggestions", { args: [], output: "structure" }, { reads: true, human_only: true }),
  cap("settle_edge_suggestion", { args: [], output: "structure" }, { reads: true, human_only: true }),
  // ADR 0087: several suggestions, set and confirmed in one commit.
  cap(
    "accept_edge_suggestions",
    { args: [], output: "structure" },
    { reads: true, writes: true, worktree: true, human_only: true },
  ),
  cap("get_edge_suggestion_policy", { args: [], output: "structure" }, { reads: true, human_only: true }),
  cap(
    "set_edge_suggestion_policy",
    { args: [], output: "structure" },
    { reads: true, writes: true, worktree: true, human_only: true },
  ),
  cap("list_unused_areas", { args: [], output: "structure" }, { reads: true, human_only: true }),
  cap(
    "create_bundle",
    { args: [], output: "structure" },
    {
      reads: true,
      writes: true,
      worktree: true,
      human_only: true,
    },
  ),
  // ADR 0088: managing folders and bundles in the settings.
  cap("move_notes", { args: [], output: "structure" }, { reads: true, writes: true, worktree: true, human_only: true }),
  cap(
    "rename_bundle_folder",
    { args: [], output: "structure" },
    { reads: true, writes: true, worktree: true, human_only: true },
  ),
  cap("delete_bundle", { args: [], output: "structure" }, { writes: true, worktree: true, human_only: true }),
  // ADR 0124: the person's own area with its notes; a refusal may name
  // sections she may read, so it reads.
  cap(
    "delete_my_area",
    { args: [], output: "structure" },
    { reads: true, writes: true, worktree: true, human_only: true },
  ),
  cap(
    "file_note",
    {
      args: [
        { name: "from", kind: "file" },
        { name: "to", kind: "bundle" },
      ],
      output: "addressed",
    },
    {
      reads: true,
      writes: true,
      worktree: true,
      human_only: true,
    },
  ),
  // Where a move is refused: copy, retire the old note.
  cap(
    "supersede_note",
    {
      args: [
        { name: "from", kind: "file" },
        { name: "to", kind: "bundle" },
      ],
      output: "addressed",
    },
    {
      reads: true,
      writes: true,
      worktree: true,
      human_only: true,
    },
  ),
  cap("add_vocabulary_term", { args: [], output: "structure" }, { writes: true, human_only: true }),
  cap(
    "merge_vocabulary_terms",
    { args: [], output: "repo_wide" },
    {
      reads: true,
      writes: true,
      worktree: true,
      human_only: true,
    },
  ),
  cap(
    "rename_vocabulary_term",
    { args: [], output: "repo_wide" },
    {
      reads: true,
      writes: true,
      worktree: true,
      human_only: true,
    },
  ),
  cap("remove_vocabulary_term", { args: [], output: "structure" }, { writes: true, human_only: true }),
  // Quarantine review (E5-a §3.4): no agent is involved with blind-written
  // text.
  cap(
    "free_section",
    { args: [{ name: "file", kind: "file" }], output: "addressed" },
    {
      reads: true,
      writes: true,
      worktree: true,
      human_only: true,
    },
  ),
  // File defaults change how often a whole file comes up for review and how
  // far machines may care for it: a person's decision.
  cap(
    "set_file_defaults",
    { args: [{ name: "file", kind: "file" }], output: "addressed" },
    {
      reads: true,
      writes: true,
      worktree: true,
      human_only: true,
    },
  ),
  // A person asks for a fresh review; the other reopen reasons are internal
  // runs, never a request.
  cap(
    "request_review",
    { args: [{ name: "file", kind: "file" }], output: "addressed" },
    {
      reads: true,
      writes: true,
      worktree: true,
      human_only: true,
    },
  ),
  cap(
    "list_quarantine",
    { args: [{ name: "file", kind: "file" }], output: "filtered" },
    { reads: true, worktree: true, human_only: true },
  ),
  // Assigns ids to text written outside taflux; the new sections start
  // quarantined.
  cap(
    "adopt_unaddressed_sections",
    { args: [{ name: "file", kind: "file" }], output: "addressed" },
    {
      reads: true,
      writes: true,
      worktree: true,
      human_only: true,
    },
  ),
];

function cap(
  name: string,
  readerGroups: ReaderGroups,
  over: Partial<Omit<ToolCapability, "name" | "readerGroups" | "human_only" | "delivers">> &
    ({ human_only: true; delivers?: never } | { human_only?: false; delivers: Delivers }),
): ToolCapability {
  return {
    name,
    readerGroups,
    visibility: "both",
    writes: false,
    reads: false,
    worktree: false,
    network: false,
    human_only: false,
    no_write_only: false,
    in_filtering: "no",
    ...over,
  };
}

const BY_NAME = new Map(TOOL_CAPABILITIES.map((t) => [t.name, t]));

export function capabilityOf(name: string): ToolCapability | undefined {
  return BY_NAME.get(name);
}

export interface EndpointShape {
  actor: Actor;
  profile: EndpointProfile;
  /** Absent means "no space resolved yet"; treated as filtering, fail-closed. */
  space?: TrustSpace | undefined;
}

/**
 * Whether this endpoint offers a tool. The single decision point; each gate
 * can only take tools away:
 *  1. the tool must be in the table;
 *  2. actor: human-only tools need a human;
 *  3. visibility: tools only on their declared channel;
 *  4. profile: no writers when read-only, no readers when write-only;
 *  5. space: no working-tree tools in a filtering space, no outbound tools
 *     where egress is not admitted.
 */
export function offers(shape: EndpointShape, name: string): boolean {
  const t = BY_NAME.get(name);
  if (!t) return false;
  return offersCapability(shape, t);
}

/** A tool's row of the table, as `authorize()` takes it (ADR 0021). */
export function policyCapability(t: ToolCapability): PolicyCapability {
  return {
    visibility: t.visibility,
    reads: t.reads,
    writes: t.writes,
    worktree: t.worktree,
    network: t.network,
    human_only: t.human_only,
    no_write_only: t.no_write_only,
    in_filtering: t.in_filtering,
  };
}

export function policyEndpoint(shape: EndpointShape): PolicyEndpoint {
  const space = shape.space;
  return {
    actor: shape.actor,
    profile: shape.profile.mode,
    space_resolved: space !== undefined,
    // No space resolved counts as filtering: fail-closed, as before.
    space_filtering: space === undefined || isFilteringSpace(space),
    space_egress: spaceAdmitsEgress(space),
  };
}

/**
 * The gate over a capability instead of a name, so tests can check shapes no
 * registered tool has yet.
 */
export function offersCapability(shape: EndpointShape, t: ToolCapability): boolean {
  // Decided by `authorize()` (ADR 0021; policy.ts, `offer`).
  return authorize({
    action: { kind: "offer", tool: t.name, capability: policyCapability(t) },
    subject: { endpoint: policyEndpoint(shape) },
  }).allow;
}

/**
 * The egress decision, re-exported from knowledge-store because it is a
 * property of the trust space. An unresolved space refuses egress, and so does
 * the implicit single space without a curated policy, since it holds the whole
 * working tree.
 */
export { spaceAdmitsEgress };

/** The tool names this endpoint offers, in table order. */
export function toolsFor(shape: EndpointShape): string[] {
  return TOOL_CAPABILITIES.filter((t) => offers(shape, t.name)).map((t) => t.name);
}

/**
 * Checks the concept's profile assurances and throws on a violation, so a
 * mistake fails startup and the build.
 */
export function assertProfileInvariants(shape: EndpointShape): void {
  const offered = toolsFor(shape).map((n) => BY_NAME.get(n) as ToolCapability);

  if (shape.profile.mode === "read_only") {
    const writers = offered.filter((t) => t.writes).map((t) => t.name);
    if (writers.length) {
      throw new Error(`read-only profile offers writing tools: ${writers.join(", ")}`);
    }
  }
  if (shape.profile.mode === "write_only") {
    const readers = offered.filter((t) => t.reads).map((t) => t.name);
    if (readers.length) {
      throw new Error(`write-only profile offers reading tools: ${readers.join(", ")}`);
    }
    const altering = offered.filter((t) => t.no_write_only).map((t) => t.name);
    if (altering.length) {
      throw new Error(
        `write-only profile offers tools that alter existing knowledge: ` +
          `${altering.join(", ")} — a blind writer may add (create_section, ` +
          `quarantined) but not overwrite.`,
      );
    }
  }
  const channel = channelOf(shape.actor);
  const wrongChannel = offered.filter((t) => t.visibility !== "both" && t.visibility !== channel);
  if (wrongChannel.length) {
    throw new Error(
      `${channel} channel offers tools declared for the other side: ${wrongChannel.map((t) => t.name).join(", ")}`,
    );
  }
  if (shape.space && isFilteringSpace(shape.space)) {
    const bypass = offered.filter((t) => t.worktree).map((t) => t.name);
    if (bypass.length) {
      throw new Error(
        `filtering trust space "${shape.space.name}" offers working-tree tools, ` +
          `which bypass the index entirely: ${bypass.join(", ")}`,
      );
    }
  }
  if (!spaceAdmitsEgress(shape.space)) {
    const outbound = offered.filter((t) => t.network).map((t) => t.name);
    if (outbound.length) {
      const where = shape.space ? `trust space "${shape.space.name}"` : "an unresolved trust space";
      throw new Error(
        `${where} holds secret sections and offers outbound tools: ` +
          `${outbound.join(", ")}. The query itself is the exfiltration.`,
      );
    }
  }
  // Nothing that can read the whole working tree may also talk to the
  // outside. Implied by the two gates above, but checked on the offered set
  // so that a future change to either gate fails at startup.
  if (offered.some((t) => t.worktree) && offered.some((t) => t.network)) {
    throw new Error(
      "endpoint offers both working-tree reach and an outbound channel: " +
        offered
          .filter((t) => t.worktree || t.network)
          .map((t) => t.name)
          .join(", "),
    );
  }
}

/** Why a section was left out of a delivery; each has its own secrecy needs. */
export type OmissionReason = "trust" | "validity" | "confidentiality" | "contradiction" | "permission";

/** L0 nothing · L1 existence · L2 + count and reason · L3 + id and pointer. */
export type DisclosureLevel = "L0" | "L1" | "L2" | "L3";

/** Where the finding is going. */
export type DisclosureChannel = "model" | "human" | "log";

/**
 * The disclosure matrix. The model column depends on the trust space, the
 * human column on permission; only the `policy` cells are configurable.
 */
const MATRIX: Record<
  OmissionReason,
  {
    model: DisclosureLevel | "policy";
    human: DisclosureLevel;
    log: DisclosureLevel;
  }
> = {
  // Already in the open index and delivered with a marker.
  trust: { model: "L3", human: "L3", log: "L3" },
  validity: { model: "L3", human: "L3", log: "L3" },
  // The model level is resolved from the space in disclosureFor.
  confidentiality: { model: "policy", human: "L2", log: "L3" },
  contradiction: { model: "policy", human: "L2", log: "L3" },
  // Not disclosed even to the human, who may not know the section exists.
  permission: { model: "L0", human: "L0", log: "L3" },
};

/**
 * How much may be said about an omission on a channel. Derived from the space
 * only, so disclosing confidentiality omissions in a cloud space cannot be
 * configured at all.
 */
export function disclosureFor(
  reason: OmissionReason,
  channel: DisclosureChannel,
  space: TrustSpace | undefined,
): DisclosureLevel {
  const row = MATRIX[reason];
  if (channel === "log") return row.log;
  if (channel === "human") return row.human;
  if (row.model !== "policy") return row.model;
  // An unresolved space fails closed.
  if (!space) return "L0";
  if (!isFilteringSpace(space)) return "L3";
  return modelDisclosureFor(space);
}
