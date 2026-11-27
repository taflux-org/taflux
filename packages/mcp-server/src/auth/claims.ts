/**
 * The groups in an ID token, as taflux group names. Keycloak sends the full
 * path of a group (`/projekt-a`) unless told otherwise; the leading slash is
 * dropped. Anything that is not a list of strings counts as no groups —
 * the person then reads what is for `everyone`, never more.
 */
export function groupsFromClaims(
  claims: Record<string, unknown>,
  claim: string,
): string[] {
  const raw = claims[claim];
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((g): g is string => typeof g === "string")
    .map((g) => g.replace(/^\//, ""))
    .filter((g) => g !== "");
}
