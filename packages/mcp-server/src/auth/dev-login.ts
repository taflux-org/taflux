import { createHmac, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { parse as parseYaml } from "yaml";

import type { Person } from "@taflux/knowledge-store";

/**
 * Dev-Login: sign in as a person from a list, for development, tests and
 * demos (ADR 0011, point 10; docs/entwurf/anmeldung.md#tfx-f8fc615, Block 3).
 *
 * WHO reads WHAT, WHEN and WHERE:
 *  - The editor backend reads the list of persons (`TAFLUX_DEV_PEOPLE`, a
 *    YAML file outside the knowledge repository) on every request, so an
 *    edit to a person's groups applies at once.
 *  - When a person is picked, the editor backend writes a signed token into
 *    a cookie in the browser. Every MCP request of the browser carries it.
 *  - An agent endpoint takes the same kind of token in the `Authorization`
 *    header; `taflux dev-token <id>` prints one.
 *  - Every endpoint checks the signature with the shared secret
 *    (`TAFLUX_DEV_SECRET`) on every request. Nothing is stored on the
 *    server; there is no session table.
 *
 * Never with a real identity provider: the server refuses to start when
 * both are configured (server.ts, `readConfig`). A token says only who the
 * person is; her groups always come from the list, never from the token, so
 * a token cannot be forged into more rights without the secret and the list.
 */

/** How long a dev token is valid. Long, because it is only for development. */
export const DEV_TOKEN_TTL_SECONDS = 12 * 60 * 60;

/** The cookie the editor backend sets. */
export const DEV_COOKIE = "taflux_dev";

const PREFIX = "dev1";

export interface DevLoginConfig {
  /** Shared by every endpoint; at least 32 characters. */
  secret: string;
  /** Path of the YAML list of persons. */
  peopleFile: string;
}

/**
 * Reads the list of persons:
 *
 *   personen:
 *     - id: andrea.keller
 *       name: Andrea Keller
 *       gruppen: [geschaeftsleitung, projekt-a]
 *
 * A broken list throws: signing in against a list that cannot be read must
 * fail, not let anyone in with no groups.
 */
export async function loadPeople(path: string): Promise<Person[]> {
  const text = await readFile(path, "utf8");
  const raw = parseYaml(text) as unknown;
  const list = (raw as { personen?: unknown } | null)?.personen;
  if (!Array.isArray(list)) {
    throw new Error(`${path}: expected a list under "personen"`);
  }
  const seen = new Set<string>();
  return list.map((entry, i) => {
    const e = entry as {
      id?: unknown;
      name?: unknown;
      gruppen?: unknown;
      email?: unknown;
    };
    if (typeof e.id !== "string" || !/^[a-z0-9][a-z0-9._-]*$/.test(e.id)) {
      throw new Error(`${path}: person ${i + 1} needs an id (a-z, 0-9, . _ -)`);
    }
    if (seen.has(e.id)) throw new Error(`${path}: id "${e.id}" twice`);
    seen.add(e.id);
    const groups = Array.isArray(e.gruppen)
      ? e.gruppen.filter((g): g is string => typeof g === "string")
      : [];
    return {
      id: e.id,
      name: typeof e.name === "string" && e.name.trim() ? e.name : e.id,
      groups,
      ...(typeof e.email === "string" && e.email.trim()
        ? { email: e.email.trim() }
        : {}),
    };
  });
}

function sign(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

/** A token for one person, valid for `ttl` seconds from `now`. */
export function signDevToken(
  secret: string,
  personId: string,
  now: number = Date.now(),
  ttl: number = DEV_TOKEN_TTL_SECONDS,
): string {
  const payload = Buffer.from(
    JSON.stringify({ sub: personId, exp: Math.floor(now / 1000) + ttl }),
  ).toString("base64url");
  return `${PREFIX}.${payload}.${sign(secret, `${PREFIX}.${payload}`)}`;
}

/**
 * The person id in a valid, unexpired token, or null. Any doubt — wrong
 * form, wrong signature, expired — is null (fail-closed).
 */
export function verifyDevToken(
  secret: string,
  token: string,
  now: number = Date.now(),
): string | null {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== PREFIX) return null;
  const [, payload, signature] = parts as [string, string, string];
  const expected = Buffer.from(sign(secret, `${PREFIX}.${payload}`));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return null;
  }
  try {
    const claims = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as { sub?: unknown; exp?: unknown };
    if (typeof claims.sub !== "string" || typeof claims.exp !== "number") {
      return null;
    }
    if (claims.exp * 1000 <= now) return null;
    return claims.sub;
  } catch {
    return null;
  }
}

/** The value of one cookie in a `Cookie` header, or undefined. */
export function cookieValue(
  header: string | undefined,
  name: string,
): string | undefined {
  for (const part of (header ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

/** The token of a `Bearer` authorization header, or undefined. */
export function bearerToken(header: string | undefined): string | undefined {
  const m = /^Bearer\s+(\S+)$/i.exec(header ?? "");
  return m?.[1];
}

/**
 * The person a token names, looked up in the list on every call. A person
 * no longer on the list is signed out at once.
 */
export async function personForToken(
  config: DevLoginConfig,
  token: string | undefined,
): Promise<Person | null> {
  if (!token) return null;
  const id = verifyDevToken(config.secret, token);
  if (!id) return null;
  const people = await loadPeople(config.peopleFile);
  return people.find((p) => p.id === id) ?? null;
}
