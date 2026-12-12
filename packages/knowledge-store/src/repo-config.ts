import { parseDocument } from "./markdown.js";

/**
 * `schema/repo.md`: settings of the whole repository, which is a container of
 * bundles and has no manifest of its own.
 *
 *   ---
 *   type: schema
 *   company: Acme Retail AG
 *   admins: [administration]
 *   ---
 *
 * The file lives under `schema/` with the other repo-wide, hand-curated
 * documents.
 *
 * `company` is a display name only; no folder name is derived from it.
 */

export const REPO_CONFIG_PATH = "schema/repo.md";

const DEFAULT_REPO_CONFIG_BODY =
  "\n\n## Repository\n\nRepo-weite Angaben. Siehe `docs/glossary.md#repo-konfiguration`.\n";

export interface RepoConfig {
  /** Display name of the organisation this knowledge belongs to. */
  company?: string;
  /**
   * The groups that administer the repository (ADR 0014): create bundles
   * and set their roles, the vocabulary, the accountability settings,
   * rebuild the index, reset the knowledge. Missing: nobody. Being admin
   * grants no reading or writing of knowledge.
   */
  admins?: string[];
  /**
   * Days a quarantined section is kept before the expiry run (§3.5) deletes it
   * from the working tree (git history keeps it), so blind writes do not pile
   * up. Overridable per run with `--older-than`.
   */
  quarantine_expiry_days?: number;
  /**
   * Maximum open quarantined sections per write-only client (§3.5); further
   * blind writes from that client are refused.
   */
  quarantine_quota_per_client?: number;
  /**
   * Who stands as author in git when a person is signed in: `name` (name and
   * e-mail address), `pseudonym` (the stable
   * id from the sign-in, readable only with access to the IdP), `role`
   * (only «taflux human» or «taflux agent»). Default `pseudonym`.
   */
  git_author?: GitAuthorMode;
  /**
   * Whether the audit log names the person: `never`, or `changes` (every
   * write, never a search). Default `never`.
   */
  audit_person?: AuditPersonMode;
  /** How long entries with a person are kept, in months. Default 12. */
  audit_person_retention_months?: number;
  /**
   * After how many days without a sign-in of its only reader an area
   * («My area», ADR 0078) appears in the admins' list. Default 365. The
   * list only shows it; the operator decides.
   */
  area_unused_days?: number;
  /**
   * How many days a proposal «maybe outdated» stays in the list unless
   * someone decides on it (ADR 0080). Default 30.
   */
  staleness_list_days?: number;
}

export type GitAuthorMode = "name" | "pseudonym" | "role";
export type AuditPersonMode = "never" | "changes";
export const GIT_AUTHOR_MODES: readonly GitAuthorMode[] = [
  "name",
  "pseudonym",
  "role",
];
export const AUDIT_PERSON_MODES: readonly AuditPersonMode[] = [
  "never",
  "changes",
];
export const GIT_AUTHOR_DEFAULT: GitAuthorMode = "pseudonym";
export const AUDIT_PERSON_DEFAULT: AuditPersonMode = "never";
export const AUDIT_PERSON_RETENTION_MONTHS_DEFAULT = 12;
export const AREA_UNUSED_DAYS_DEFAULT = 365;
export const STALENESS_LIST_DAYS_DEFAULT = 30;

/**
 * Quarantine defaults when `schema/repo.md` sets none: two weeks gives a human
 * time to review without letting a poisoned section linger; fifty open
 * sections caps a runaway client.
 */
export const QUARANTINE_EXPIRY_DAYS_DEFAULT = 14;
export const QUARANTINE_QUOTA_PER_CLIENT_DEFAULT = 50;

/** Parses `schema/repo.md`; a missing or unreadable file yields an empty config. */
export function parseRepoConfig(
  markdown: string | null | undefined,
): RepoConfig {
  if (!markdown || markdown.trim() === "") return {};
  let front: Record<string, unknown>;
  try {
    front = parseDocument(markdown).frontmatter;
  } catch {
    return {};
  }
  const out: RepoConfig = {};
  const company = front["company"];
  if (typeof company === "string" && company.trim() !== "") {
    out.company = company.trim();
  }
  const admins = front["admins"];
  if (Array.isArray(admins)) {
    out.admins = admins.filter(
      (g): g is string => typeof g === "string" && g.trim() !== "",
    );
  }
  // Invalid values fall back to the defaults instead of failing the read.
  const expiry = front["quarantine_expiry_days"];
  if (typeof expiry === "number" && Number.isFinite(expiry) && expiry > 0) {
    out.quarantine_expiry_days = Math.floor(expiry);
  }
  const quota = front["quarantine_quota_per_client"];
  if (typeof quota === "number" && Number.isFinite(quota) && quota > 0) {
    out.quarantine_quota_per_client = Math.floor(quota);
  }
  const gitAuthor = front["git_author"];
  if (GIT_AUTHOR_MODES.includes(gitAuthor as GitAuthorMode)) {
    out.git_author = gitAuthor as GitAuthorMode;
  }
  const auditPerson = front["audit_person"];
  if (AUDIT_PERSON_MODES.includes(auditPerson as AuditPersonMode)) {
    out.audit_person = auditPerson as AuditPersonMode;
  }
  const retention = front["audit_person_retention_months"];
  if (
    typeof retention === "number" &&
    Number.isFinite(retention) &&
    retention > 0
  ) {
    out.audit_person_retention_months = Math.floor(retention);
  }
  const unused = front["area_unused_days"];
  if (typeof unused === "number" && Number.isFinite(unused) && unused > 0) {
    out.area_unused_days = Math.floor(unused);
  }
  const listDays = front["staleness_list_days"];
  if (typeof listDays === "number" && Number.isFinite(listDays) && listDays > 0) {
    out.staleness_list_days = Math.floor(listDays);
  }
  return out;
}

/** Serialises a config to `schema/repo.md`, keeping the existing prose body. */
export function serializeRepoConfig(
  config: RepoConfig,
  previousText?: string | null,
): string {
  const front = [
    "---",
    "type: schema",
    ...(config.company ? [`company: ${config.company}`] : []),
    ...(config.admins ? [`admins: [${config.admins.join(", ")}]`] : []),
    ...(config.quarantine_expiry_days !== undefined
      ? [`quarantine_expiry_days: ${config.quarantine_expiry_days}`]
      : []),
    ...(config.quarantine_quota_per_client !== undefined
      ? [`quarantine_quota_per_client: ${config.quarantine_quota_per_client}`]
      : []),
    ...(config.git_author ? [`git_author: ${config.git_author}`] : []),
    ...(config.audit_person ? [`audit_person: ${config.audit_person}`] : []),
    ...(config.audit_person_retention_months !== undefined
      ? [
          `audit_person_retention_months: ${config.audit_person_retention_months}`,
        ]
      : []),
    ...(config.area_unused_days !== undefined
      ? [`area_unused_days: ${config.area_unused_days}`]
      : []),
    ...(config.staleness_list_days !== undefined
      ? [`staleness_list_days: ${config.staleness_list_days}`]
      : []),
    "---",
  ].join("\n");
  const body = previousText?.includes("---")
    ? previousText
        .split(/^---\s*$/m)
        .slice(2)
        .join("---")
    : DEFAULT_REPO_CONFIG_BODY;
  return `${front}${body}`;
}
