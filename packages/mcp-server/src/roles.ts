import {
  type BundleInfo,
  type BundleMap,
  type FileSystemPort,
  normalizeBundlePath,
  type Person,
  parseRef,
  parseRepoConfig,
  personHasGroupIn,
  REPO_CONFIG_PATH,
  TafluxError,
} from "@taflux/knowledge-store";

import { inboxRoot } from "./operations/inbox.js";
import { TOOL_CAPABILITIES } from "./tool-registry.js";

/**
 * Roles at the tool boundary (ADR 0014).
 *
 * The reader groups (reader-groups.ts) say who may SEE a bundle. This file
 * says who may DO what in it:
 *  - maintainer (manifest `maintainers`): write, change, delete,
 *    restructure, file, import;
 *  - confirmer (manifest `confirmers`, default the maintainers): confirm;
 *  - admin (`admins` in schema/repo.md): administer the repository.
 *
 * WHEN: before the tool runs, after the reader groups, inside the write
 * lock for a writer (tools.ts), so a manifest changed by another writer
 * cannot slip between the check and the write.
 * FOR WHOM: every endpoint has a known person (ADR 0051,
 * docs/adr/0051-immer-eine-bekannte-person.md); her roles apply, and an
 * agent has at most the roles of the person it acts for. Without roles,
 * whoever reached an endpoint could change everything.
 * The one endpoint without a person, the write-only one, only drops notes
 * into quarantine. Confirming without a person is refused elsewhere
 * (section-state.ts).
 *
 * The rule per tool is in ROLE_RULES below. A tool of the capability table
 * without a rule is refused (`roleRuleOf`), and a test holds every tool to
 * have one, so a new tool cannot slip past.
 *
 * The decision itself is made by `authorize()` (ADR 0021; knowledge-store,
 * policy.ts); this file keeps the table and places the inputs in bundles
 * (`bundlesNamed`, used by policy-input.ts).
 */

/** What a tool needs, in which bundle. */
export type RoleRule =
  /** Reads only, or writes nothing that is knowledge. */
  | { need: "none" }
  /** The repository: `admins` in schema/repo.md. */
  | { need: "admin" }
  | {
      need: "bundle";
      /**
       * `maintainer`, `confirmer`, `both` (maintainer AND confirmer) or
       * `either` (maintainer OR confirmer).
       */
      role: "maintainer" | "confirmer" | "both" | "either";
      /**
       * Inputs that name where the tool acts. Each must lie in a bundle
       * where the person holds the role:
       *  - `file`: an existing note's bundle; a note that does not exist
       *    yet is placed by `target` below.
       *  - `bundle`: a bundle or a folder in one.
       *  - `ref`: a section reference, resolved against `file`.
       */
      args: readonly { name: string; kind: "file" | "bundle" | "ref" }[];
      /**
       * Where a NEW note lands (create_section, import_note): this input
       * names the target bundle; without it, the general inbox. Then the
       * role is checked there instead of at `file`.
       */
      newNoteTarget?: string;
      /**
       * A new note without a target may go to the general inbox (only
       * import_note). Otherwise a missing target is left to the tool,
       * which refuses it with the clearer `target_required`.
       */
      generalInboxAllowed?: boolean;
      /**
       * An input that, when true, makes the call a confirmation as well:
       * then the confirmer role is needed too, in the bundles of `args`
       * (`write_section confirm`, `supersede_note confirm`).
       */
      confirmFlag?: string;
      /**
       * For a confirmation added by `confirmFlag`: only these inputs count
       * (supersede_note confirms the copy in the target, not the source).
       */
      confirmArgs?: readonly string[];
    };

const file = (name = "file") => ({ name, kind: "file" as const });
const bundle = (name: string) => ({ name, kind: "bundle" as const });
const ref = (name: string) => ({ name, kind: "ref" as const });
const maintain = (...args: ReturnType<typeof file>[]): RoleRule => ({
  need: "bundle",
  role: "maintainer",
  args: args.length ? args : [file()],
});

/**
 * The table (ADR 0014, point 2). Agents never confirm: those tools are human-only in the
 * capability table already.
 */
export const ROLE_RULES: Readonly<Record<string, RoleRule>> = {
  // Reading, listing, proposing a term (writes nothing).
  search_knowledge: { need: "none" },
  similar_sections: { need: "none" },
  list_notes: { need: "none" },
  read_note: { need: "none" },
  read_section: { need: "none" },
  list_relations: { need: "none" },
  list_review_queue: { need: "none" },
  find_sections: { need: "none" },
  directory_overview: { need: "none" },
  // Names of notes in readable bundles, for the explorer: reads only.
  browse_notes: { need: "none" },
  // The inbox notes of the readable bundles: reads only, as
  // list_review_queue, whose `inbox` it gives.
  list_inbox: { need: "none" },
  // The open edges she may decide (C5): reads only; the
  // operation shows only files where she holds confirmer.
  list_edge_proposals: { need: "none" },
  note_context: { need: "none" },
  list_vocabulary: { need: "none" },
  list_bundles: { need: "none" },
  propose_vocabulary_term: { need: "none" },
  get_delivery_status: { need: "none" },

  list_quarantine: { need: "none" },
  get_accountability: { need: "none" },

  // Confirming: taking responsibility, never a change of text.
  confirm_section: { need: "bundle", role: "confirmer", args: [file()] },

  // Changing knowledge.
  write_section: {
    need: "bundle",
    role: "maintainer",
    args: [file()],
    confirmFlag: "confirm",
  },
  create_section: {
    need: "bundle",
    role: "maintainer",
    args: [file()],
    newNoteTarget: "target_bundle",
  },
  import_note: {
    need: "bundle",
    role: "maintainer",
    args: [file()],
    newNoteTarget: "target_bundle",
    generalInboxAllowed: true,
  },
  set_section_state: maintain(),
  delete_section: maintain(),
  promote_heading: maintain(),
  set_heading: maintain(),
  set_note_title: maintain(),
  // Sources (ADR 0100): changing one changes the text of the sections that
  // cite it; removing one changes what a section names as its origin.
  set_source: maintain(),
  remove_source: maintain(),
  set_relation: maintain(),
  delete_relation: maintain(),
  set_relation_note: maintain(),
  // Deciding a proposed edge is a confirmation, not a change of knowledge
  // (docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-88b88e0).
  settle_relation: { need: "bundle", role: "confirmer", args: [file()] },
  // ADR 0047: asking for an exception, maintainer and confirmer where it is
  // stored; deciding, confirmer where the rule lives (checked again inside,
  // decide_exception names no file of the exception).
  request_exception: { need: "bundle", role: "both", args: [file()] },
  list_exception_requests: { need: "none" },
  list_lapsed_exceptions: { need: "none" },
  decide_exception: { need: "bundle", role: "confirmer", args: [ref("target")] },
  free_section: maintain(),
  // Schritt 9. A proposal changes nothing; reading the
  // section is checked by its reader groups. Taking one over changes the
  // section: maintainer of both notes.
  propose_change: { need: "none" },
  apply_proposal: maintain(file(), file("target_file")),
  set_file_defaults: maintain(),
  adopt_unaddressed_sections: maintain(),
  // Out of one bundle into another: both.
  file_note: {
    need: "bundle",
    role: "maintainer",
    args: [file("from"), bundle("to")],
  },
  supersede_note: {
    need: "bundle",
    role: "maintainer",
    args: [file("from"), bundle("to")],
    confirmFlag: "confirm",
    confirmArgs: ["to"],
  },
  // Taking back a confirmation: whoever changes it or vouches for it.
  request_review: { need: "bundle", role: "either", args: [file()] },
  // A judgement (confirmer) that retires a statement (maintainer).
  resolve_contradiction: {
    need: "bundle",
    role: "both",
    args: [file(), ref("other")],
  },

  // The repository.
  // The log of deliveries holds everyone's search queries: admins only.
  list_deliveries: { need: "admin" },
  create_bundle: { need: "admin" },
  // ADR 0088: renaming a bundle and deleting an empty one are the admin's,
  // as creating one. Moving notes needs the maintainer role in their one
  // bundle: move_notes checks every note itself (many files in one input,
  // which `args` cannot name).
  rename_bundle_folder: { need: "admin" },
  delete_bundle: { need: "admin" },
  move_notes: { need: "none" },
  // Anyone signed in makes her own area (ADR 0078); the operation itself
  // refuses without a person.
  create_my_area: { need: "none" },
  // Names persons by their id: admins only (ADR 0078).
  list_unused_areas: { need: "admin" },
  // Edge suggestions (ADR 0085): the list filters by reader groups, role
  // and the policy's groups itself; deciding writes only the log, the edge
  // goes through set_relation and its own rule. The policy is read by
  // everyone (the settings show it) and changed by admins.
  list_edge_suggestions: { need: "none" },
  settle_edge_suggestion: { need: "none" },
  // ADR 0087: several at once. The list it accepts from is the asker's
  // own (check 3: confirmer at the owner, reads both ends), and every
  // edge passes set_relation's checks; so no role is asked here.
  accept_edge_suggestions: { need: "none" },
  get_edge_suggestion_policy: { need: "none" },
  set_edge_suggestion_policy: { need: "admin" },
  // The vocabulary's meaning for everyone (ADR 0081).
  set_review_intervals: { need: "admin" },
  set_bundle_roles: { need: "admin" },
  set_accountability: { need: "admin" },
  add_vocabulary_term: { need: "admin" },
  // Changes a term's meaning for everyone.
  describe_vocabulary_term: { need: "admin" },
  merge_vocabulary_terms: { need: "admin" },
  rename_vocabulary_term: { need: "admin" },
  remove_vocabulary_term: { need: "admin" },
  // Walks the referrer register of EVERY bundle and reports broken
  // references with file and section, also in bundles the person may not
  // read (docs/entwurf/meilenstein-5.md#tfx-cd7de77 question 4). Until
  // then "none": it only reads, but it reads across every set of reader groups.
  resolve_referrers: { need: "admin" },
  // Reopens overdue sections in every bundle; with
  // dry_run only says what it would reopen.
  run_review_cycle: { need: "admin" },
  rebuild_index: { need: "admin" },
  check_consistency: { need: "admin" },
  check_bundle: { need: "admin" },
  recompute_vectors: { need: "admin" },
  list_operational_notices: { need: "admin" },
  mark_operational_notice_done: { need: "admin" },
  // Names groups and bundles of the whole repository (ADR 0037).
  list_open_contradictions: { need: "admin" },
  rebuild_derived: { need: "admin" },
  reset_knowledge: { need: "admin" },
};

/** The rule for a tool; a tool without one is refused (fail-closed). */
export function roleRuleOf(name: string): RoleRule | undefined {
  return ROLE_RULES[name];
}

/** Tools of the capability table without a role rule (for a test). */
export function toolsWithoutRoleRule(): string[] {
  return TOOL_CAPABILITIES.map((t) => t.name).filter((n) => ROLE_RULES[n] === undefined);
}

/** Whether the person is an admin of the repository. */
export async function personIsAdmin(fs: FileSystemPort, person: Person): Promise<boolean> {
  const config = parseRepoConfig(await fs.readFile(REPO_CONFIG_PATH));
  return personHasGroupIn(config.admins ?? [], person);
}

export type RoleName = "maintainer" | "confirmer" | "admin";

/** The refusal: names the role and where it was missing. */
export function roleMissingError(role: RoleName, path: string): TafluxError {
  const where = path === "" ? "in this repository" : `in "${path}"`;
  const what: Record<RoleName, string> = {
    maintainer: "change knowledge (role maintainer)",
    confirmer: "confirm (role confirmer)",
    admin: "administer the repository (role admin)",
  };
  // One reason per role, so a translation can name the role in its own
  // words.
  const message =
    `You may not ${what[role]} ${where}. Nothing was changed. The roles ` +
    `of a bundle stand in its manifest (maintainers, confirmers); the ` +
    `admins in schema/repo.md.`;
  return role === "admin"
    ? new TafluxError("role_missing_admin", message, {
        reason: "role_missing_admin",
      })
    : new TafluxError(`role_missing_${role}`, message, {
        reason: `role_missing_${role}`,
        params: { path },
      });
}

/** The bundles a call acts in, from the inputs the rule names. */
export async function bundlesNamed(
  fs: FileSystemPort,
  map: BundleMap,
  rule: Extract<RoleRule, { need: "bundle" }>,
  args: Record<string, unknown>,
): Promise<{ input: string; value: string; bundle: BundleInfo }[]> {
  const out: { input: string; value: string; bundle: BundleInfo }[] = [];
  const holderOf = (folder: string): BundleInfo | undefined => {
    const f = normalizeBundlePath(folder);
    return map.byPath(f) ?? map.bundleOf(`${f}/_`);
  };
  const selfFile = typeof args.file === "string" ? args.file : "";
  for (const { name, kind } of rule.args) {
    const raw = args[name];
    const values = (Array.isArray(raw) ? raw : [raw]).filter((v): v is string => typeof v === "string" && v !== "");
    for (const value of values) {
      if (kind === "file") {
        // A note that does not exist yet lands where its target says
        // (inbox.ts): the role counts there, not at the requested path.
        if (rule.newNoteTarget !== undefined && (await fs.readFile(value)) === null) {
          const target = args[rule.newNoteTarget];
          const named = typeof target === "string" && target.trim() !== "";
          if (!named && !rule.generalInboxAllowed) continue;
          const where = named ? target : inboxRoot(map);
          const b = holderOf(where);
          if (b) out.push({ input: name, value: where, bundle: b });
          continue;
        }
        const b = map.bundleOf(value);
        if (b) out.push({ input: name, value, bundle: b });
      } else if (kind === "bundle") {
        const b = holderOf(value);
        if (b) out.push({ input: name, value, bundle: b });
      } else {
        const r = parseRef(value, selfFile, map.bundlePathOf(selfFile) ?? undefined);
        if (!r) continue;
        const b = r.bundleId ? map.byId(r.bundleId) : map.bundleOf(r.file ?? "");
        if (b) out.push({ input: name, value, bundle: b });
      }
    }
  }
  return out;
}
