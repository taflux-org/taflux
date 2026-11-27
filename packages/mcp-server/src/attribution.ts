import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";

import {
  AUDIT_PERSON_DEFAULT,
  AUDIT_PERSON_RETENTION_MONTHS_DEFAULT,
  GIT_AUTHOR_DEFAULT,
  REPO_CONFIG_PATH,
  parseRepoConfig,
  type AuditPersonMode,
  type FileSystemPort,
  type GitAuthorMode,
  type Person,
} from "@taflux/knowledge-store";

/**
 * Who a tool call is attributed to, while it runs (decided 2026-11-17;
 * docs/entwurf/anmeldung.md, «Nachvollziehbarkeit»).
 *
 * WHO sets it: `registerTools` (tools.ts), once per tool call, when a person
 * is signed in — inside the write lock for a writer, so the settings read
 * from `schema/repo.md` are the ones the write sees.
 * WHO reads it: the places that name a person in git or in a note —
 * the git author (git-author.ts), `generated.by`, `verified[].by` and
 * `reopened.by` (operations/write-path.ts, section-state.ts,
 * vocabulary.ts).
 *
 * Why a call-scoped store and not one more parameter: those places sit
 * several calls deep in about a dozen operations; threading a parameter
 * through all of them would change every signature for one value, and a
 * forgotten one would silently fall back to the operator. Outside a tool
 * call (CLI, tests calling operations directly, no sign-in) there is no
 * attribution, and everything stays as before: the operator from
 * `schema/repo.md`.
 */
export interface Attribution {
  person: Person;
  gitAuthor: GitAuthorMode;
  auditPerson: AuditPersonMode;
  auditRetentionMonths: number;
}

const store = new AsyncLocalStorage<Attribution>();

export function currentAttribution(): Attribution | undefined {
  return store.getStore();
}

export function runAttributed<T>(a: Attribution, fn: () => T): T {
  return store.run(a, fn);
}

/** Reads the settings for one call; defaults where `schema/repo.md` says nothing. */
export async function attributionFor(
  fs: FileSystemPort,
  person: Person,
): Promise<Attribution> {
  let config: ReturnType<typeof parseRepoConfig> = {};
  try {
    config = parseRepoConfig(await fs.readFile(REPO_CONFIG_PATH));
  } catch {
    // An unreadable file gives the defaults, as for the quarantine settings;
    // the defaults are the cautious ones (pseudonym, never).
    config = {};
  }
  return {
    person,
    gitAuthor: config.git_author ?? GIT_AUTHOR_DEFAULT,
    auditPerson: config.audit_person ?? AUDIT_PERSON_DEFAULT,
    auditRetentionMonths:
      config.audit_person_retention_months ??
      AUDIT_PERSON_RETENTION_MONTHS_DEFAULT,
  };
}

/** The person as an OKF actor: `human:<id>` (no blanks, no colon). */
export function personActor(person: Person): string {
  const id = person.id.replace(/[\s:]+/g, "_");
  return `human:${id || "unnamed"}`;
}

/**
 * The actor written to `verified[].by` and `reopened.by`: always the
 * signed-in person, whatever `git_author` says (decided 2026-11-17: a
 * confirmation without a name confirms nothing). Undefined without sign-in:
 * then the operator, as before.
 */
export function verifierActor(): string | undefined {
  const a = currentAttribution();
  return a ? personActor(a.person) : undefined;
}

/**
 * The name written to `last_change.by` (ADR 0020, four-eyes principle):
 * the person, or with `git_author: role` a pseudonym of her (decided
 * 2026-11-18). That setting keeps persons out of the repository apart from
 * confirmations; `last_change` is written on every save, so a name there
 * would undo the setting. The pseudonym still lets the confirmation check
 * tell whether the confirmer is the author: four-eyes.ts passes both forms
 * of her name to `authorize()`, as `git_author` may have changed between
 * the change and the confirmation.
 *
 * A pseudonym, not anonymity: it is a hash of the person's id, so whoever
 * knows the ids can find out whose it is by hashing them.
 */
export function lastChangeActor(): string | undefined {
  const a = currentAttribution();
  if (!a) return undefined;
  return a.gitAuthor === "role"
    ? pseudonymOf(personActor(a.person))
    : personActor(a.person);
}

/** `pseudo:<16 hex>` for a `human:<id>` actor. */
export function pseudonymOf(actor: string): string {
  return (
    "pseudo:" +
    createHash("sha256")
      .update(`taflux-last-change:${actor}`)
      .digest("hex")
      .slice(0, 16)
  );
}

/**
 * The actor written to `generated.by` for a write in the editor: the person,
 * or `human:unnamed` when `git_author: role` keeps persons out of the
 * repository. Undefined without sign-in: then the operator, as before.
 */
export function generatedHumanActor(): string | undefined {
  const a = currentAttribution();
  if (!a) return undefined;
  return a.gitAuthor === "role" ? "human:unnamed" : personActor(a.person);
}
