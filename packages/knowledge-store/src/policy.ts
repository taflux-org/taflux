/**
 * The decision point for permissions: `authorize()` (docs/entwurf/authorize.md,
 * decided 2026-11-18, ADR 0021).
 *
 * WHO calls it: the MCP server, before every tool call (tools.ts), when it
 * decides which tools an endpoint offers (tool-registry.ts), and when a
 * section is confirmed (four-eyes.ts).
 * WHAT it gets: everything as plain JSON — the asker's groups, the endpoint,
 * the tool's capability and role rule, the bundles the call touches with
 * their manifests. The caller gathers these (reading manifests, git); this
 * function reads nothing itself: no files, no database, no network. That
 * keeps it testable as a table (`test/policy-cases/*.json`) and callable
 * from elsewhere (the cloud gateway, milestone 5 step 7).
 * WHAT it returns: allow, or deny with the same reason ids the refusals
 * carried before (`bundle_not_readable`, `role_missing_*`, `four_eyes_*`),
 * so no message and no translation changed with it.
 *
 * Outside on purpose (decided 2026-11-18): whether a SECTION may enter a
 * trust space (`spaceAdmits`, trust-spaces.ts) and the rules of state
 * transitions (`assertStateTransition`). They judge content per section,
 * not an action, and are security surfaces of their own
 * (docs/arbeitsweise.md#tfx-4f13e81).
 *
 * The input and output are shaped as OPA expects them (subject / action /
 * resource in, a decision out), so the same table could run against a Rego
 * version later. No OPA at runtime (decided 2026-11-18).
 *
 * Deny by default: a call without a role rule is refused for a signed-in
 * person, an unknown action kind is refused.
 */

import { personHasGroupIn } from "./bundles.js";

/** A bundle as the manifest declares it. */
export interface PolicyBundle {
  id: string;
  path: string;
  readers: string[];
  maintainers: string[];
  confirmers: string[];
}

/** Who asks: a signed-in person, or the server-set actor's groups. */
export interface PolicyAsker {
  id: string;
  groups: string[];
}

/** What the tool table says of a tool (tool-registry.ts). */
export interface PolicyCapability {
  visibility: "app" | "model" | "both";
  reads: boolean;
  writes: boolean;
  worktree: boolean;
  network: boolean;
  human_only: boolean;
  no_write_only: boolean;
  /**
   * Where a filtering trust space offers the tool (Schritt 11, 2026-11-20,
   * docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-9ebd009 and §2.10). An allowlist:
   * a tool without an entry is not offered there, so a new tool stays out
   * of the cloud until someone decides otherwise.
   *  - "no": not in a filtering space (the default);
   *  - "both": in a filtering space, with either `cloud_access`;
   *  - "read_write": only where the endpoint reads its database (not
   *    under the profile write_only, i.e. `cloud_access: write_only`);
   *  - "only": in a filtering space only (propose_change).
   */
  in_filtering: "no" | "both" | "read_write" | "only";
}

/** The endpoint the call arrives at. */
export interface PolicyEndpoint {
  actor: "human" | "agent";
  profile: "read_write" | "read_only" | "write_only";
  /** A trust space is resolved for this endpoint. */
  space_resolved: boolean;
  /** The space filters (admits less than everything). */
  space_filtering: boolean;
  /** The space admits outbound channels. */
  space_egress: boolean;
}

/** The role a tool needs (roles.ts, ADR 0014). */
export type PolicyRoleRule =
  | { need: "none" }
  | { need: "admin" }
  | {
      need: "bundle";
      role: "maintainer" | "confirmer" | "both" | "either";
      /** The call is also a confirmation (`confirm: true`). */
      confirming?: boolean;
      /** For a confirmation: only targets from these inputs count. */
      confirm_inputs?: string[];
    };

/** A bundle a call touches, and through which input. */
export interface PolicyTarget {
  input: string;
  /** The value given, for the refusal (a path or a reference). */
  value: string;
  bundle: PolicyBundle;
}

/** Whether this endpoint offers the tool at all. */
export interface OfferInput {
  action: { kind: "offer"; tool: string; capability: PolicyCapability };
  subject: { endpoint: PolicyEndpoint };
}

/** One tool call, before the tool runs. */
export interface CallInput {
  action: {
    kind: "call";
    tool: string;
    capability: PolicyCapability;
    /** Absent: the tool has no role rule. */
    role?: PolicyRoleRule;
  };
  subject: {
    endpoint: PolicyEndpoint;
    /** Whose reader circle counts: the person, or the actor's groups. */
    reader: PolicyAsker;
    /**
     * The signed-in person. Absent only at the write-only endpoint since
     * ADR 0051; anywhere else the call is refused (personUnknown).
     */
    person?: PolicyAsker;
  };
  resource: {
    /** Inputs that must be readable, each placed in its bundle. */
    reads: PolicyTarget[];
    /** Bundles the call acts in, for the role. */
    acts_in: PolicyTarget[];
    /** The repository has bundles at all (else: no roles to give). */
    bundles_exist: boolean;
    /** `admins` from schema/repo.md. */
    admins: string[];
  };
}

/** A confirmation, inside the tool (ADR 0020, four-eyes principle). */
export interface ConfirmInput {
  action: {
    kind: "confirm";
    tool: string;
    /** Saving and confirming in one step. */
    same_step: boolean;
  };
  subject: {
    /** Every name the person may stand under in `last_change`. */
    person_names: string[];
  };
  resource: {
    file: string;
    section: string;
    four_eyes: boolean;
    /**
     * Who changed the content last, when known for sure (record present,
     * fingerprint matching, file committed); otherwise why not.
     */
    author: { known: true; by: string } | { known: false; why: string };
  };
}

export type PolicyInput = OfferInput | CallInput | ConfirmInput;

export type Decision =
  | { allow: true }
  | {
      allow: false;
      /** A reason id (reasons.ts). */
      reason: string;
      params: Record<string, string>;
      /** A plain explanation for the log and the message; no content. */
      detail?: string;
    };

const ALLOW: Decision = { allow: true };
const deny = (
  reason: string,
  params: Record<string, string> = {},
  detail?: string,
): Decision => ({
  allow: false,
  reason,
  params,
  ...(detail ? { detail } : {}),
});

/** The reason ids `authorize` can give; the refusal log keys on them. */
export const POLICY_REASONS: ReadonlySet<string> = new Set([
  "tool_not_offered",
  "bundle_not_readable",
  "role_missing_maintainer",
  "role_missing_confirmer",
  "role_missing_admin",
  "four_eyes_self",
  "four_eyes_unknown",
  "four_eyes_same_step",
  "policy_unknown_action",
]);

/**
 * Membership, by the one rule the rest of taflux uses too
 * (`personHasGroupIn`: a listed group of the asker, or `everyone`), so the
 * filtered lists (reader-circle.ts) and this point cannot drift apart.
 */
function inGroups(groups: readonly string[], who: PolicyAsker): boolean {
  return personHasGroupIn(groups, { id: who.id, name: who.id, groups: who.groups });
}

export function authorize(input: PolicyInput): Decision {
  switch (input.action.kind) {
    case "offer":
      return offer(input as OfferInput);
    case "call":
      return call(input as CallInput);
    case "confirm":
      return confirm(input as ConfirmInput);
    default:
      // Deny by default: an action this point does not know.
      return deny("policy_unknown_action");
  }
}

/**
 * Whether the endpoint offers the tool. Until 2026-11-18 this was
 * `offersCapability` in tool-registry.ts, unchanged in substance: a tool not
 * offered is not even registered, so a client cannot call it.
 */
function offer(input: OfferInput): Decision {
  const t = input.action.capability;
  const e = input.subject.endpoint;
  const no = (why: string) =>
    deny("tool_not_offered", { tool: input.action.tool }, why);
  if (t.human_only && e.actor !== "human") return no("people only");
  const channel = e.actor === "human" ? "app" : "model";
  if (t.visibility === "app" && channel !== "app") return no("app only");
  if (t.visibility === "model" && channel !== "model") return no("model only");
  if (e.profile === "read_only" && t.writes) return no("read-only endpoint");
  if (e.profile === "write_only" && t.reads) return no("write-only endpoint");
  if (e.profile === "write_only" && t.no_write_only) {
    return no("alters existing knowledge on a write-only endpoint");
  }
  // A filtering space, or none resolved (fail-closed): no reading by path,
  // which would pass the separated indexes by.
  if (t.worktree && (!e.space_resolved || e.space_filtering)) {
    return no("reads the working tree in a filtering space");
  }
  // Since 2026-11-20 (Schritt 11): a filtering space offers only what its
  // allowlist entry says; no tool that changes an existing file and no
  // administration. Fail-closed for an unresolved space as well.
  const filtering = !e.space_resolved || e.space_filtering;
  if (filtering) {
    // Anything but an explicit entry counts as "no" (fail-closed, also for
    // a capability written before the field existed).
    if (
      t.in_filtering !== "both" &&
      t.in_filtering !== "read_write" &&
      t.in_filtering !== "only"
    ) {
      return no("not offered in a filtering space");
    }
    if (t.in_filtering === "read_write" && e.profile === "write_only") {
      return no("reads the database; this endpoint only writes");
    }
  } else if (t.in_filtering === "only") {
    return no("for a filtering space only");
  }
  if (t.network && !e.space_egress) return no("no outbound channel here");
  return ALLOW;
}

/**
 * One call, in the order the checks had before (tools.ts): offered at all,
 * then the reader circle (may she see it? ADR 0010), then the role (may she
 * do this here? ADR 0014).
 */
function call(input: CallInput): Decision {
  const offered = offer({
    action: {
      kind: "offer",
      tool: input.action.tool,
      capability: input.action.capability,
    },
    subject: { endpoint: input.subject.endpoint },
  });
  if (!offered.allow) return offered;

  for (const t of input.resource.reads) {
    if (!inGroups(t.bundle.readers, input.subject.reader)) {
      return deny("bundle_not_readable", { path: t.value });
    }
  }

  const unknown = personUnknown(input);
  if (unknown) return unknown;
  const person = input.subject.person;
  // Only the write-only endpoint gets here without a person (personUnknown):
  // it offers nothing but dropping a note into quarantine (offer), and has
  // no roles to check.
  if (!person) return ALLOW;
  const rule = input.action.role;
  // A tool without a rule is refused, so a new tool cannot slip past.
  if (!rule) return deny("role_missing_admin");
  if (rule.need === "none") return ALLOW;
  if (rule.need === "admin") {
    return inGroups(input.resource.admins, person)
      ? ALLOW
      : deny("role_missing_admin");
  }
  // A repository without bundles has no roles to give (development, tests).
  if (!input.resource.bundles_exist) return ALLOW;

  const has = (b: PolicyBundle, role: "maintainer" | "confirmer") =>
    inGroups(role === "maintainer" ? b.maintainers : b.confirmers, person);
  for (const t of input.resource.acts_in) {
    const lacking = lackingRole(t.bundle, rule.role, has);
    if (lacking) return deny(`role_missing_${lacking}`, { path: t.value });
  }
  if (rule.confirming) {
    for (const t of input.resource.acts_in) {
      if (rule.confirm_inputs && !rule.confirm_inputs.includes(t.input)) {
        continue;
      }
      if (!has(t.bundle, "confirmer")) {
        return deny("role_missing_confirmer", { path: t.value });
      }
    }
  }
  return ALLOW;
}

/**
 * A call without a known person is refused (fail-closed, ADR 0051,
 * docs/adr/0051-immer-eine-bekannte-person.md), except at the write-only
 * endpoint. A step of its own before the roles, so a test reaches it
 * alone (arbeitsweise.md, «Umgang mit Tests»).
 *
 * Until ADR 0051 a call without a person was allowed, with no roles at all
 * (ADR 0014, point 7: «whoever starts taflux has the files anyway»), so
 * whoever reached such an endpoint could change, delete and restructure
 * everything. Since ADR 0051 no endpoint but the write-only one starts
 * without a person (server.ts, assertKnownPerson), so today no caller gets
 * here without one: a guard for a new way in.
 *
 * The write-only endpoint (a program such as a customer portal) keeps
 * running without a person: it reads nothing, and what it writes waits in
 * quarantine until a person releases it.
 */
export function personUnknown(input: CallInput): Decision | undefined {
  if (input.subject.person) return undefined;
  if (input.subject.endpoint.profile === "write_only") return undefined;
  return deny("person_unknown", {}, "no known person at this endpoint");
}

function lackingRole(
  b: PolicyBundle,
  role: "maintainer" | "confirmer" | "both" | "either",
  has: (b: PolicyBundle, r: "maintainer" | "confirmer") => boolean,
): "maintainer" | "confirmer" | undefined {
  switch (role) {
    case "maintainer":
      return has(b, "maintainer") ? undefined : "maintainer";
    case "confirmer":
      return has(b, "confirmer") ? undefined : "confirmer";
    case "both":
      if (!has(b, "maintainer")) return "maintainer";
      return has(b, "confirmer") ? undefined : "confirmer";
    case "either":
      return has(b, "maintainer") || has(b, "confirmer")
        ? undefined
        : "maintainer";
  }
}

/**
 * A confirmation in a bundle with the four-eyes principle (ADR 0020): not
 * in the same step as saving, not when the author is unknown for sure, not
 * by the author.
 */
function confirm(input: ConfirmInput): Decision {
  const r = input.resource;
  if (!r.four_eyes) return ALLOW;
  if (input.action.same_step) return deny("four_eyes_same_step");
  const params = { section: r.section, file: r.file };
  if (!r.author.known) return deny("four_eyes_unknown", params, r.author.why);
  if (input.subject.person_names.includes(r.author.by)) {
    return deny("four_eyes_self", params);
  }
  return ALLOW;
}
