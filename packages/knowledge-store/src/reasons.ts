/**
 * Stable identifiers for messages a human may see, next to their English
 * text. A caller that shows the message in another language, or reacts to it,
 * branches on the identifier; the English text stays what the model reads and
 * may change without breaking anyone.
 *
 * Each entry names the parameters the message carries. The editor has one
 * translation per identifier, and a test there checks that its placeholders
 * are exactly these names, so neither side can drift alone.
 */

/** Reasons on a thrown `TafluxError` (`structuredContent.error.reason`). */
export const ERROR_REASONS = {
  // Addressing
  section_not_found: ["section", "file"],
  note_not_found: ["file"],
  unaddressed_sections: ["file", "count"],
  heading_in_body: ["section", "file", "count", "headings"],
  heading_level_range: ["level"],
  heading_level_subtree: ["section", "title", "level"],
  heading_title_invalid: [],
  heading_unchanged: [],
  // A note's own title.
  note_title_invalid: [],
  note_title_required: ["file"],
  nothing_to_adopt: ["file"],
  not_quarantined: ["file", "section"],
  not_confirmed: ["file", "section"],
  // File defaults (taflux.defaults).
  defaults_human_only: [],
  defaults_owner_invalid: [],
  defaults_interval_invalid: ["value"],
  defaults_cap_invalid: [],
  defaults_cap_below_sections: ["capValue", "sections"],
  // State transitions. Parameters ending in `Value` hold canonical axis values.
  quarantined_locked: [],
  confirm_needs_date: [],
  status_transition_illegal: ["fromValue", "toValue"],
  classification_needs_renewal: ["fromValue", "toValue"],
  curation_over_cap: ["curationValue", "capValue"],
  retention_while_current: ["retentionValue"],
  superseded_needs_target: [],
  superseded_target_missing: ["target"],
  successor_missing: ["target"],
  successor_self: [],
  successor_not_current: ["target"],
  successor_between_local: ["target"],
  delete_referenced: ["section", "referrers"],
  server_only_field: ["key"],
  // The taflux-okf/2 header and the commit gate
  header_schema: ["file", "detail"],
  header_unknown_key: ["keys"],
  header_not_canonical: ["file"],
  derived_mismatch: ["file", "fields"],
  sidecar_present: ["files"],
  authorship_human: ["file", "section"],
  authorship_process: ["file", "section"],
  authorship_removed: ["file", "section"],
  authorship_last_change: ["file", "section"],
  // Writing and importing
  type_required: [],
  body_required: [],
  promote_no_heading: [],
  import_empty: [],
  import_not_md: [],
  import_reserved_path: ["file"],
  import_no_free_name: ["file"],
  reset_phrase_wrong: ["phrase"],
  // Another write to the same repository held the write lock for longer
  // than this one was willing to wait.
  write_busy: ["seconds"],
  // The section changed between reading and saving (ADR 0019): someone else
  // saved it in the meantime, and this save would have overwritten that.
  section_changed: ["section", "file"],
  // The same for the note's own title (set_note_title).
  note_title_changed: ["file"],
  // The same for a whole note that is moved or superseded.
  note_changed: ["file"],
  // Four-eyes principle in a bundle (ADR 0019): who changed a section last
  // may not confirm it; changed outside taflux, nobody may until it is saved
  // through taflux; saving and confirming in one step is refused.
  four_eyes_self: ["section", "file"],
  four_eyes_unknown: ["section", "file"],
  // A file on disk differs from the last commit: changed outside taflux and
  // not committed. taflux writes nothing there until that is settled.
  uncommitted_change: ["file"],
  four_eyes_same_step: [],
  // The decision point (ADR 0021). A tool not offered is never registered,
  // and an unknown action never asked for; both exist so that a new path to
  // them is a refusal with a text, not a pass.
  tool_not_offered: ["tool"],
  policy_unknown_action: [],
  // Vocabulary. `kind` is type, tag or relation.
  term_empty: [],
  term_unknown: ["term", "kind"],
  term_exists: ["term", "kind"],
  term_resolves: ["term", "kind", "existing"],
  type_unknown: ["term"],
  synonym_target_unknown: ["term", "primary", "kind"],
  merge_target_unknown: ["term", "kind"],
  merge_self: [],
  name_empty: [],
  name_unchanged: ["name"],
  rename_collides: ["name", "kind"],
  // Edges
  relation_unknown: ["rel", "known"],
  relation_derived: ["rel"],
  relation_self: [],
  // Contradictions and precedence (docs/entwurf/vorrang.md).
  contradiction_open: ["other"],
  // ADR 0036: the other end lies in a bundle the asker
  // may not read. No parameters: a refusal names nothing of that bundle.
  contradiction_open_hidden: [],
  // ADR 0036: a contradiction between two rules that each hold only in
  // their own bundle is none; set_relation refuses to record one.
  contradiction_between_local: ["other"],
  // ADR 0086: between two sections in two bundles that each hold only for
  // themselves only the type with the role `related` (`related` names it);
  // an agent proposes only what the person it acts for could confirm.
  relation_between_local: ["rel", "other", "related"],
  // ADR 0086: no term has the role `related`, so no edge at all is
  // possible between two such sections (fail-closed).
  relation_related_missing: ["other"],
  // Block 4: resolving a contradiction between two such
  // rules as an exception or a replacement; its own text, because the one
  // of set_relation («leave them unconnected») does not fit resolving.
  resolve_between_local: ["rel", "other"],
  relation_unconfirmable: ["file"],
  // ADR 0036: «both hold, each for itself» arises only from resolving a
  // contradiction, like an exception (ADR 0018).
  parallel_by_resolving: ["rel", "contradiction"],
  contradiction_missing: ["other"],
  // `exception_direction` (an exception points from the including bundle
  // into the included one) went with the inclusions (ADR 0017).
  exception_cycle: ["other"],
  pair_conflict: ["other"],
  // An exception arises only from resolving a contradiction (ADR 0018).
  exception_by_resolving: ["rel", "contradiction", "refinement"],
  // A refinement says both hold (ADR 0018).
  refinement_conflict: ["other"],
  refinement_cycle: ["other"],
  // Edge notes.
  edge_note_invalid: ["max"],
  edge_note_human_only: [],
  relation_exists: ["rel", "target"],
  reference_invalid: ["target"],
  // Neither the database nor git can say where a section id is used
  // (ADR 0099): nothing is written rather than an id unchecked.
  section_lookup_unavailable: [],
  // `reference_readers` and `reference_not_included` went with the rule
  // that an edge may only point into an included bundle (ADR 0017).
  section_without_state: ["section"],
  target_note_missing: ["file"],
  target_section_missing: ["section", "file", "known"],
  target_without_state: ["file", "section"],
  edge_missing: ["rel", "target"],
  // settle_relation (docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-88b88e0):
  // only an open edge (proposal, removal wish) is decided there; and only
  // by a person.
  edge_not_open: ["rel", "target"],
  edge_settle_human_only: [],
  // ADR 0048 (docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-421d5af): the
  // confirmation of an edge and a rejected edge, written only by a judging
  // path; an agent's proposals limited and explained.
  edge_judgement_form: ["section", "what"],
  authorship_edge_judgement: ["file", "section"],
  relation_rejected: ["rel", "target"],
  relation_proposals_capped: ["max"],
  relation_note_required: ["rel"],
  // An exception across bundles (ADR 0047,
  // docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-d3c7f81).
  approval_form: ["section", "what"],
  authorship_approval: ["file", "section"],
  exception_same_bundle: [],
  exception_secret: [],
  exception_note_required: [],
  exception_exists: ["target"],
  exception_not_current: [],
  exception_request_missing: [],
  exception_request_changed: [],
  exception_four_eyes: [],
  exception_reject_note: [],
  exception_human_only: [],
  // No person known: neither signed in nor single-person mode (ADR 0016).
  exception_needs_person: [],
  edge_mirror: ["file", "section", "owner"],
  edge_derived: ["rel"],
  // Bundles and filing
  bundle_exists: ["path"],
  bundle_would_nest: ["path", "other"],
  bundle_under_root: ["path"],
  root_manifest_blocks: ["manifest", "dir"],
  readers_empty: ["bundle"],
  group_undeclared: ["group"],
  // «My area» (ADR 0078).
  area_exists: ["path"],
  area_needs_person: [],
  area_folder_taken: ["path"],
  // Deleting it with its notes (ADR 0124).
  area_delete_needs_person: [],
  area_missing: [],
  area_changed: ["count"],
  area_referenced: ["count", "refs"],
  area_referenced_partly_hidden: ["count", "refs", "hidden"],
  area_referenced_hidden: ["count"],
  // Edge suggestions by a language model (ADR 0085).
  suggestion_not_open: [],
  suggestion_policy_invalid: ["detail"],
  // ADR 0087: the suggestion was taken back by a better one of a later run.
  suggestion_withdrawn: [],
  // ADR 0087: «accept all» takes only types without a role.
  suggestion_accept_role: ["rel"],
  // ADR 0087: «accept all» wrote nothing, because these would fail.
  suggestion_accept_failed: ["count"],
  // Review intervals (ADR 0081).
  review_interval_invalid: ["interval"],
  // `include_not_bundle`, `include_self`, `include_wider`: inclusions are
  // retired (ADR 0017).
  // The reader groups at the tool boundary: the addressed file
  // lies in no bundle the asker may read. Names the path only — names and
  // existence are not a leak in the threat model (docs/entwurf/meilenstein-5.md#tfx-f2b74b4).
  bundle_not_readable: ["path"],
  // The check per bundle and «neu einlesen» per bundle (ADR 0064).
  bundle_unknown: ["path"],
  // Operational notices (ADR 0065).
  operational_notice_unknown: ["reason"],
  // The editor's lists come from the directory (Schritt 10, Entscheid 32):
  // before the index service's first pass, or without its database, the
  // list is refused; the editor says so and asks again later.
  directory_unavailable: [],
  file_outside_bundles: ["folder"],
  file_target_exists: ["file"],
  // A move refused for references it cannot rewrite
  // (docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-db682d2): places in
  // bundles the asker may not read are counted (`hidden`), never named:
  // all readable, some hidden, all hidden.
  file_referenced: ["file", "count", "refs", "folder"],
  file_referenced_partly_hidden: ["file", "count", "refs", "hidden", "folder"],
  file_referenced_hidden: ["file", "count", "hidden", "folder"],
  // Superseding a note by a copy elsewhere (supersede_note).
  supersede_quarantined: ["file"],
  supersede_placeholder_invalid: [],
  // The remaining human-visible server messages.
  // Vocabulary file and curated terms
  vocab_no_frontmatter: ["term"],
  vocab_no_block: [],
  vocab_no_list: ["kind"],
  vocab_role_claimed: ["role", "terms"],
  vocab_reverse_missing: ["terms"],
  vocab_reverse_required: ["term"],
  // ADR 0086: the term with the role `related` reads the same both ways.
  vocab_related_reverse: ["term", "reverse"],
  // ADR 0086: a term with a role is neither removed nor merged away.
  vocab_role_protected: ["term", "role"],
  vocab_role_protected_merge: ["term", "role"],
  vocab_type_file: ["type", "file"],
  vocab_tag_file: ["tag", "file"],
  vocab_type_section: ["type", "section", "file"],
  vocab_type_synonym: ["type", "canonical"],
  vocab_human_only: [],
  vocab_merge_human_only: [],
  vocab_file_missing: ["file"],
  type_add_human_only: ["term"],
  // The gate: OKF form of index.md and frontmatter
  index_frontmatter: ["file", "dir"],
  index_extra_keys: ["file", "keys"],
  okf_type_missing: ["file"],
  okf_type_view: ["type"],
  okf_type_schema: ["type"],
  body_nested_heading: ["section", "file", "level", "title"],
  // The gate: relations between sections
  pair_both: ["section", "other"],
  exception_mutual: ["section", "other"],
  pair_refinement: ["section", "other"],
  refinement_mutual: ["section", "other"],
  relation_uncurated: ["rel", "section"],
  // The header serialiser (reachable through hand-edited files)
  header_not_number: ["value"],
  header_scalar: ["valueType", "key"],
  header_map_order: ["key"],
  // Human-only acts and actor form
  confirm_human_only: [],
  confirm_not_as_seen: [],
  confirm_actor_not_human: ["actor"],
  run_actor_process: ["actor"],
  actor_invalid: ["actor"],
  accountability_human_only: [],
  accountability_invalid: [],
  free_human_only: [],
  request_review_human_only: [],
  adopt_human_only: [],
  resolve_human_only: [],
  import_human_only: [],
  supersede_human_only: [],
  file_note_human_only: [],
  reset_human_only: [],
  bundle_create_human_only: [],
  bundle_root_migration: [],
  rebuild_derived_human_only: [],
  // Bundle manifests
  manifest_bundle_id: ["got"],
  manifest_readers_missing: [],
  manifest_scope_invalid: ["value"],
  // State machine: quarantine, validity, classification, curation
  quarantine_on_transition: [],
  unquarantine_human_only: [],
  reactivate_human_only: ["fromValue", "toValue"],
  validity_propose_only: ["toValue"],
  classification_lower_human_only: ["fromValue", "toValue"],
  classification_raise_proposal: ["fromValue", "toValue"],
  classification_confirmed_clear: [],
  classification_confirmed_human_only: [],
  curation_toward_autonomy: ["fromValue", "toValue"],
  create_verified: [],
  create_classification_confirmed: [],
  create_curation: ["curationValue"],
  verified_agent: [],
  curation_human_body: ["section", "file"],
  // Tools that need something this installation cannot do
  reset_cannot_delete: [],
  inbox_cannot_delete: [],
  // Eingang je Bundle (ADR 0013).
  target_required: [],
  target_unknown: ["target"],
  target_inbox_taken: ["target", "folder"],
  // Rollen je Bundle (ADR 0014).
  role_missing_maintainer: ["path"],
  role_missing_confirmer: ["path"],
  role_missing_admin: [],
  confirm_needs_sign_in: [],
  // No known person at a call that needs one (ADR 0051): only an
  // endpoint other than the write-only one could reach it.
  person_unknown: [],
  roles_no_maintainer: ["path"],
  role_not_reader_maintainer: ["group", "path"],
  role_not_reader_confirmer: ["group", "path"],
  // Names of new files and folders (ADR 0063).
  file_name_invalid: ["name", "suggestion"],
  file_name_reserved: ["name", "suggestion"],
  folder_name_invalid: ["name", "suggestion"],
  inbox_name_taken: ["file", "suggestion"],
  // Writing
  placement_child_needs_after: [],
  quarantine_quota: ["client", "open", "limit"],
  // The inbox repository of a filtering trust space.
  inbox_meta_write: ["file"],
  inbox_note_exists: ["file"],
  not_a_proposal: ["file"],
  title_required: [],
  outcome_needs_winner: ["outcome"],
  facts_not_mapping: ["file", "section"],
  source_exists: ["file", "source"],
  // Footnotes and sources per section (ADR 0100).
  footnote_rule: ["file", "section", "label", "detail"],
  footnote_source_unknown: ["section", "labels"],
  footnote_label_invalid: ["label"],
  source_resource_missing: ["source"],
  source_not_cited: ["source"],
  source_not_found: ["file", "source"],
  source_unchanged: ["file", "source"],
  source_in_use: ["file", "source", "sections"],
  source_cited: ["file", "section", "source"],
  source_remove_human_only: [],
  source_note_changed: ["file"],
  // Managing folders and bundles (ADR 0088).
  move_notes_human_only: [],
  move_notes_empty: ["max"],
  move_notes_not_a_note: ["file"],
  move_notes_same_place: ["file"],
  move_notes_name_changes: ["file"],
  move_notes_other_bundle: ["file"],
  move_notes_inbox: ["file"],
  move_notes_not_maintainer: ["file"],
  move_notes_duplicate: ["file"],
  move_notes_refused: ["count"],
  bundle_rename_human_only: [],
  bundle_rename_not_found: ["path"],
  bundle_rename_protected: ["path"],
  bundle_rename_target_invalid: ["path"],
  bundle_rename_target_exists: ["path"],
  bundle_rename_inside_bundle: ["path"],
  bundle_delete_human_only: [],
  bundle_delete_not_found: ["bundle"],
  bundle_delete_protected: ["bundle"],
  bundle_delete_not_empty: ["bundle", "count"],
} as const satisfies Record<string, readonly string[]>;

/** Reasons of a tree-shape finding (`list_bundles` → `findings`). */
export const TREE_FINDING_REASONS = {
  tree_nested: ["path", "outer"],
  tree_no_bundle: ["file"],
  tree_several_bundles: ["file", "count", "owners"],
  tree_root_manifest: ["manifest", "dir"],
} as const satisfies Record<string, readonly string[]>;

/**
 * Operational notices (ADR 0065): what the
 * server and the index service report to the admins, with how serious it is
 * and the values each carries. A new event is a new entry here, with a text
 * `ops.<id>` in every language of the editor (a test there holds the
 * placeholders equal to these values).
 *
 *  - `error`: an error in taflux; it should never happen.
 *  - `hint`: taflux works, but slower or with more effort than it could.
 *  - `knowledge`: an error in the knowledge base itself, made outside taflux.
 */
export const OPERATIONAL_NOTICES = {
  ops_tree_refused: { severity: "error", params: [] },
  ops_check_differs: { severity: "error", params: ["bundle", "count"] },
  ops_full_pass_stopped: { severity: "error", params: [] },
  // ADR 0113: the encrypted log of what agents received could not be
  // written, or its old files not deleted. `code` as the operating system
  // names it (ENOSPC: disk full).
  ops_delivery_log_failed: { severity: "error", params: ["code"] },
  ops_delivery_log_kept: { severity: "error", params: ["code"] },
  ops_commit_hook: { severity: "hint", params: ["hook"] },
  ops_commit_gpgsign: { severity: "hint", params: [] },
  ops_commit_cleanup: { severity: "hint", params: ["value"] },
  ops_commit_encoding: { severity: "hint", params: ["value"] },
  ops_git_unchecked_trees: { severity: "hint", params: [] },
  ops_object_format: { severity: "hint", params: ["value"] },
  ops_path_not_nfc: { severity: "hint", params: [] },
  ops_name_case_only: { severity: "hint", params: [] },
  ops_doubled_id: { severity: "knowledge", params: ["bundle", "count"] },
  // ADR 0086: no term has the role `related`; between two bundles that
  // each hold only for themselves no edge can be set. An error in the
  // vocabulary: taflux cannot remove the term (point 5), so it was never
  // there or was removed by hand.
  ops_related_term_missing: { severity: "knowledge", params: [] },
} as const satisfies Record<string, { severity: "error" | "hint" | "knowledge"; params: readonly string[] }>;

export type OperationalNoticeReason = keyof typeof OPERATIONAL_NOTICES;
export type OperationalNoticeSeverity = (typeof OPERATIONAL_NOTICES)[OperationalNoticeReason]["severity"];

/** Why an item is in the review queue (`list_review_queue` → `reason_code`). */
export const REVIEW_REASONS = ["proposal", "import", "outdated", "reopened", "pending_edges", "never"] as const;

export type ErrorReason = keyof typeof ERROR_REASONS;
export type TreeFindingReason = keyof typeof TREE_FINDING_REASONS;
export type ReviewReason = (typeof REVIEW_REASONS)[number];

type Detail<T extends Record<string, readonly string[]>> = {
  [R in keyof T]: T[R] extends readonly []
    ? { reason: R; params?: undefined }
    : { reason: R; params: Record<T[R][number], string | number> };
}[keyof T];

/**
 * What a `TafluxError` may carry besides its code and English message. A
 * tree-shape finding may travel as an error detail too: the write path
 * refuses with the same sentence the read path reports.
 */
export type ErrorDetail = Detail<typeof ERROR_REASONS> | Detail<typeof TREE_FINDING_REASONS>;

/** One tree-shape finding: the identifier, its values, and the English sentence. */
export type TreeFinding = Detail<typeof TREE_FINDING_REASONS> & {
  message: string;
};
