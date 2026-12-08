import type express from "express";
import type { Request, Response } from "express";
import type { Actor } from "@taflux/knowledge-store";

/**
 * How an MCP app finds out where to sign in (RFC 9728, OAuth 2.0 Protected
 * Resource Metadata; MCP specification, «Authorization»). Part of Block 6
 * that holds for both ways of getting tokens (docs/entwurf/anmeldung.md, Block 4):
 * only the address of the sign-in server differs — the customer's IdP
 * (Keycloak, Rauthy) or taflux itself.
 *
 * WHO reads WHAT, WHEN:
 *  - An app calls `/mcp` without a token. The agent endpoint answers 401
 *    with `WWW-Authenticate: Bearer resource_metadata="<address>"`.
 *  - The app reads that address: a small JSON document naming this
 *    endpoint (`resource`) and the sign-in server(s)
 *    (`authorization_servers`).
 *  - The app signs the person in there and comes back with a token.
 *
 * The document says nothing about the knowledge; it is public, like
 * `/health`. It is served only when `TAFLUX_AUTH_SERVERS` is set.
 */

export interface ProtectedResource {
  /** This endpoint's MCP address as apps reach it, e.g. https://host/mcp. */
  resource: string;
  /** Issuer addresses of the sign-in server(s). */
  authorizationServers: string[];
}

/**
 * The sign-in servers as the IdP names itself. Without `TAFLUX_AUTH_SERVERS`
 * the address is first taken from `TAFLUX_OIDC_DISCOVERY_URL` (`issuerOf`),
 * before the IdP has been asked. Rauthy names its issuer with a slash at the
 * end, its discovery address has none. An app compares the two character by
 * character (RFC 8414, §3.3) and refuses to sign in at all («Issuer
 * mismatch» in mcp-remote). So once the token check has read the IdP's own
 * name (`AgentTokenVerifier.issuer`), that name replaces the one taken from
 * the address; any other server named stays as named.
 */
export function withIdpIssuer(
  r: ProtectedResource,
  fromAddress: string,
  issuer: string,
): ProtectedResource {
  return {
    ...r,
    authorizationServers: r.authorizationServers.map((s) => (s === fromAddress ? issuer : s)),
  };
}

/** The metadata path for a resource: `/.well-known/…` with its path behind. */
export function metadataPath(resource: string): string {
  const path = new URL(resource).pathname.replace(/\/+$/, "");
  return `/.well-known/oauth-protected-resource${path}`;
}

export function metadataUrl(r: ProtectedResource): string {
  return new URL(metadataPath(r.resource), r.resource).toString();
}

/** The 401 challenge of an agent endpoint. */
export function challengeFor(r: ProtectedResource | undefined): string {
  return r
    ? `Bearer realm="taflux", resource_metadata="${metadataUrl(r)}"`
    : 'Bearer realm="taflux"';
}

export function registerProtectedResource(
  app: express.Express,
  r: ProtectedResource,
): void {
  const doc = {
    resource: r.resource,
    authorization_servers: r.authorizationServers,
    bearer_methods_supported: ["header"],
    resource_name: "taflux",
  };
  const send = (_req: Request, res: Response): void => {
    res.set("Cache-Control", "max-age=300");
    res.json(doc);
  };
  // The path form (RFC 9728 §3.1) and, for apps that only try the root,
  // the bare form; both describe the same single resource.
  app.get(metadataPath(r.resource), send);
  if (metadataPath(r.resource) !== "/.well-known/oauth-protected-resource") {
    app.get("/.well-known/oauth-protected-resource", send);
  }
}

/**
 * Reads `TAFLUX_AUTH_SERVERS` (space- or comma-separated issuer addresses;
 * with IdP tokens at an agent endpoint the IdP by default)
 * and `TAFLUX_PUBLIC_URL` (this endpoint's address). Only for agent
 * endpoints with sign-in: without sign-in nothing asks for a token, and the
 * editor signs in through its own page.
 */
export function readProtectedResource(
  env: NodeJS.ProcessEnv,
  actor: Actor,
  signIn: unknown,
  /**
   * The sign-in server when `TAFLUX_AUTH_SERVERS` is not set: with IdP
   * tokens at an agent endpoint, that IdP (server.ts).
   */
  defaultServers: readonly string[] = [],
): ProtectedResource | undefined {
  const named = (env["TAFLUX_AUTH_SERVERS"] ?? "")
    .split(/[\s,]+/)
    .filter((s) => s !== "");
  const servers = named.length ? named : [...defaultServers];
  if (servers.length === 0) return undefined;
  if (actor !== "agent") {
    throw new Error(
      "TAFLUX_AUTH_SERVERS is for agent endpoints; the editor backend " +
        "signs in through its own page (TAFLUX_AUTH=oidc).",
    );
  }
  if (!signIn) {
    throw new Error(
      "TAFLUX_AUTH_SERVERS needs sign-in (TAFLUX_DEV_LOGIN=1 for now); " +
        "without it no request is refused, and naming a sign-in server " +
        "would mislead the apps.",
    );
  }
  const base = (env["TAFLUX_PUBLIC_URL"] ?? "").trim().replace(/\/+$/, "");
  const ok = (u: string): boolean => {
    try {
      const p = new URL(u).protocol;
      return p === "https:" || p === "http:";
    } catch {
      return false;
    }
  };
  if (!ok(base)) {
    throw new Error(
      "TAFLUX_AUTH_SERVERS needs TAFLUX_PUBLIC_URL, the address apps use " +
        "for this endpoint (e.g. https://localhost:8849).",
    );
  }
  const bad = servers.filter((s) => !ok(s));
  if (bad.length) {
    throw new Error(`TAFLUX_AUTH_SERVERS: not an address: ${bad.join(", ")}`);
  }
  return { resource: `${base}/mcp`, authorizationServers: servers };
}
