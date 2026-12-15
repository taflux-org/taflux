import type {
  Actor,
  GitAuthor,
  GitAuthorMode,
  Person,
} from "@taflux/knowledge-store";

/**
 * Who stands in git for a write (ADR 0011, point 2).
 *
 * Without sign-in nothing changes: the endpoint's author
 * (`TAFLUX_GIT_AUTHOR_*`) writes, as before.
 *
 * With sign-in:
 *  - Author: the person, as `git_author` in `schema/repo.md` says:
 *      - `name`: her name and e-mail address;
 *      - `pseudonym` (default): her id from the sign-in (at Keycloak a long
 *        random number); only who may look into the IdP can tell who it is,
 *        and once she is deleted there the id names nobody;
 *      - `role`: only «taflux human» or «taflux agent», no person.
 *    A change applies to new commits only; old ones keep what they say.
 *  - Committer: the endpoint, so `git log --format=%cn` still says which
 *    endpoint wrote (editor backend, local or cloud agent).
 *  - Trailers: `Taflux-Actor: human|agent` (the person herself in the
 *    editor, or an agent on her behalf) and, for an agent, `Taflux-Client:
 *    <app>`.
 *
 * The app's name: with a token from the IdP, the app as the IdP names it
 * (`azp`, Person.app); otherwise what the app says of itself in the MCP
 * handshake (`clientInfo.name`), useful to read but not proof. It never
 * decides anything; the actor comes from the endpoint, never from the app.
 */
export function authorFor(
  endpoint: GitAuthor,
  person: Person | undefined,
  actor: Actor,
  client: string | undefined,
  mode: GitAuthorMode = "pseudonym",
): GitAuthor {
  if (!person) return endpoint;
  const pseudonym = clean(person.id) || "unknown";
  const pseudoEmail = `${emailLocal(person.id)}@users.taflux.invalid`;
  const { name, email } =
    mode === "name"
      ? {
          name: clean(person.name) || pseudonym,
          email: cleanEmail(person.email) ?? pseudoEmail,
        }
      : mode === "role"
        ? { name: `taflux ${actor}`, email: `${actor}@users.taflux.invalid` }
        : { name: pseudonym, email: pseudoEmail };
  const app = clean(client ?? "");
  return {
    name,
    email,
    committer: { name: endpoint.name, email: endpoint.email },
    trailers: [
      `Taflux-Actor: ${actor}`,
      ...(actor === "agent" && app ? [`Taflux-Client: ${app}`] : []),
    ],
  };
}

/**
 * One line, no control characters, at most 80 characters. A value with a
 * line break could add a trailer of its own (`Taflux-Actor: human`), and
 * git refuses some characters in names.
 */
function clean(value: string): string {
  return value
    // biome-ignore lint/suspicious/noControlCharactersInRegex: removing control characters from a name before it goes into a commit is the point; a newline there would forge a header line.
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

function cleanEmail(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const v = value.trim();
  return /^[^\s<>@]+@[^\s<>@]+$/.test(v) && v.length <= 254 ? v : undefined;
}

/** The person's id as the local part of an address nobody can receive. */
function emailLocal(id: string): string {
  return (
    id
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, "-")
      .slice(0, 64) || "person"
  );
}
