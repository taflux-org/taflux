import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import type { Person } from "@taflux/knowledge-store";

import { groupsFromClaims } from "./claims.js";

/**
 * Tokens of the customer's identity provider at an agent endpoint (Block 6,
 * way A, decided 2026-11-17 after the Keycloak test of Block 4).
 *
 * WHO sends WHAT: an MCP app (Claude, LibreChat, an own agent) signs the
 * person in at the IdP and sends her access token with every request
 * (`Authorization: Bearer …`). taflux checks it itself, without asking the
 * IdP each time:
 *  - signature with the IdP's public keys (JWKS, fetched and cached);
 *  - issuer (`iss`) = the IdP named in the configuration;
 *  - recipient (`aud`) = this endpoint (`<TAFLUX_PUBLIC_URL>/mcp`), so a
 *    token issued for another service is refused — and an ID token too,
 *    whose recipient is the app. Only this endpoint: the IdP must put it
 *    into `aud` (Keycloak: audience mapper; Rauthy: `default_aud`; ADR
 *    0012). A list of apps as further recipients existed for one day and
 *    was removed (decided 2026-11-17), because both IdPs can do it;
 *  - not expired (`exp`), with 30 seconds of tolerance for clocks.
 * The person is `sub`; her groups come from the token (`groups`), so a
 * change at the IdP applies with the next token, at the latest after its
 * lifetime (10 minutes at Keycloak, as set in the realm).
 *
 * Not here: getting tokens to the apps (way B, later), and refreshing them
 * — that is the app's work.
 */

export interface AgentTokenConfig {
  /** The IdP's discovery address (…/.well-known/openid-configuration). */
  discoveryUrl: string;
  /** This endpoint as the recipient, `<TAFLUX_PUBLIC_URL>/mcp`. */
  audience: string;
  groupsClaim: string;
}

export interface AgentTokenVerifier {
  issuer: string;
  /** The person, or null for any token that does not pass. */
  personFor(token: string | undefined): Promise<Person | null>;
}

/** Asymmetric algorithms only: with `HS256` the secret would be shared. */
const ALGORITHMS = [
  "RS256",
  "RS384",
  "RS512",
  "PS256",
  "PS384",
  "PS512",
  "ES256",
  "ES384",
  "ES512",
  "EdDSA",
];

/** The issuer a discovery address belongs to (OIDC Discovery §4). */
export function issuerOf(discoveryUrl: string): string {
  return discoveryUrl.replace(/\/\.well-known\/openid-configuration\/?$/, "");
}

/**
 * Reads the IdP's discovery once, at start. Refuses to start when the IdP
 * names another issuer than its address says: tokens would then never pass
 * or, worse, pass for the wrong issuer.
 */
export async function createAgentTokenVerifier(
  cfg: AgentTokenConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<AgentTokenVerifier> {
  const expected = issuerOf(cfg.discoveryUrl);
  const res = await fetchImpl(cfg.discoveryUrl);
  if (!res.ok) {
    throw new Error(
      `the identity provider's discovery (${cfg.discoveryUrl}) answered ` +
        `${res.status}; refusing to start without being able to check tokens`,
    );
  }
  const doc = (await res.json()) as { issuer?: unknown; jwks_uri?: unknown };
  // Rauthy names its issuer with a slash at the end
  // (`https://host/auth/v1/`, Block 4 test of 2026-11-17), its discovery
  // address has none before `/.well-known`. One slash at the end is the
  // only difference allowed; tokens must then carry the issuer exactly as
  // the IdP names it.
  const same = (a: string, b: string): boolean =>
    a.replace(/\/$/, "") === b.replace(/\/$/, "");
  if (
    typeof doc.issuer !== "string" ||
    !same(doc.issuer, expected) ||
    typeof doc.jwks_uri !== "string"
  ) {
    throw new Error(
      `the identity provider names issuer ${String(doc.issuer)}, its address ` +
        `says ${expected}; refusing to start`,
    );
  }
  const keys = createRemoteJWKSet(new URL(doc.jwks_uri));
  const issuer = doc.issuer;
  return {
    issuer,
    async personFor(token) {
      if (!token) return null;
      let payload: JWTPayload;
      try {
        ({ payload } = await jwtVerify(token, keys, {
          issuer,
          // `aud` may hold more (Rauthy adds the app); this one must be
          // among them (jose).
          audience: cfg.audience,
          algorithms: ALGORITHMS,
          clockTolerance: 30,
          requiredClaims: ["sub", "exp"],
        }));
      } catch {
        return null;
      }
      const claims = payload as Record<string, unknown>;
      const sub = String(claims["sub"]);
      const name =
        (typeof claims["name"] === "string" && claims["name"]) ||
        (typeof claims["preferred_username"] === "string" &&
          claims["preferred_username"]) ||
        sub;
      const email =
        typeof claims["email"] === "string" &&
        claims["email_verified"] !== false
          ? claims["email"]
          : undefined;
      // The app as the IdP knows it: `azp` (OIDC), else `client_id`
      // (RFC 9068). More reliable than the name the app gives itself in the
      // MCP handshake, which anyone can choose.
      const app =
        (typeof claims["azp"] === "string" && claims["azp"]) ||
        (typeof claims["client_id"] === "string" && claims["client_id"]) ||
        undefined;
      return {
        id: sub,
        name,
        groups: groupsFromClaims(claims, cfg.groupsClaim),
        ...(email ? { email } : {}),
        ...(app ? { app } : {}),
      };
    },
  };
}
