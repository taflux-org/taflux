import type { IncomingMessage, ServerResponse } from "node:http";
import type { Person } from "@taflux/knowledge-store";
import { type BetterAuthOptions, betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import { genericOAuth } from "better-auth/plugins";
import pg from "pg";
import { groupsFromClaims } from "./claims.js";

/**
 * Sign-in at the customer's identity provider over OpenID Connect (OIDC),
 * for the editor (ADR 0011, point 1; docs/graveyard/entwurf/anmeldung.md, Block 5).
 *
 * WHO reads WHAT, WHEN and WHERE:
 *  - The person clicks «Sign in» in the editor. The editor backend sends
 *    the browser to the identity provider (IdP) with PKCE; the IdP sends it
 *    back to `/auth/callback/idp` with a code.
 *  - The editor backend exchanges the code for tokens at the IdP, checks the
 *    ID token (signature, issuer, audience, nonce: better-auth) and reads the
 *    person's id (`sub`), name and groups from it.
 *  - It writes the person, her tokens and a session into the sign-in
 *    database (`taflux_auth` in PostgreSQL, outside the knowledge
 *    repository and outside every trust space's database; docs/graveyard/entwurf/anmeldung.md
 *    §5), and sets a session cookie. There is no SQLite stand-in
 *    (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-23ede69, Entscheid 4).
 *  - On every request the editor backend reads the session from that
 *    database. Every 10 minutes (ADR 0011, point 6) it asks the IdP again
 *    with the refresh token and takes the groups from the new ID token. If
 *    that fails, the request counts as not signed in (fail-closed).
 *
 * better-auth does the protocol; taflux only maps the claims. No passwords:
 * sign-in by e-mail and password stays off.
 */

/** The provider id in better-auth; also the last part of the callback path. */
export const OIDC_PROVIDER_ID = "idp";

/** ADR 0011, point 6. */
export const GROUPS_MAX_AGE_MS = 10 * 60 * 1000;

export interface OidcConfig {
  /** `…/.well-known/openid-configuration` of the IdP. */
  discoveryUrl: string;
  clientId: string;
  clientSecret?: string;
  /** Scopes; `openid` is always among them. */
  scopes: string[];
  /** The claim holding the groups; `groups` with Keycloak and Rauthy. */
  groupsClaim: string;
  /**
   * The address the browser uses for the editor (e.g. http://localhost:8848,
   * or the Vite dev server). The IdP sends the browser back here.
   */
  publicUrl: string;
  /** Further origins allowed to call the sign-in routes (dev servers). */
  trustedOrigins: string[];
  /** Signs and encrypts sessions and stored tokens; at least 32 characters. */
  secret: string;
  /** The sign-in database (`taflux_auth`), PostgreSQL. */
  database: { kind: "postgres"; url: string };
  /** For tests; ADR 0011 says 10 minutes. */
  groupsMaxAgeMs?: number;
}

export { groupsFromClaims };

/** The payload of a JWT, unverified: only for tokens straight from the IdP. */
function jwtPayload(token: string): Record<string, unknown> | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export interface OidcRuntime {
  /** better-auth's routes under `/auth` (sign-in, callback, sign-out). */
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
  /** The signed-in person of a request, or null. */
  personFor(req: IncomingMessage): Promise<Person | null>;
  /**
   * Signs out in taflux AND says where the browser must go to be signed out
   * at the IdP too (OIDC RP-Initiated Logout 1.0). `url` is null when the IdP
   * offers no `end_session_endpoint`; `setCookies` clear the session cookie.
   */
  endSession(req: IncomingMessage): Promise<{ url: string | null; setCookies: string[] }>;
  /**
   * When each person last signed in or had her groups refreshed, by her id
   * at the IdP (ADR 0078: areas without a sign-in).
   */
  lastSignIns(): Promise<ReadonlyMap<string, Date>>;
  close(): Promise<void>;
}

/** The fields of better-auth's account row that taflux reads. */
interface IdpAccount {
  id: string;
  userId: string;
  providerId: string;
  /** The IdP's `sub` of the person. */
  accountId: string;
  idToken?: string | null;
  updatedAt: Date | string;
}

export async function createOidc(cfg: OidcConfig): Promise<OidcRuntime> {
  const pool = new pg.Pool({ connectionString: cfg.database.url });
  // A lost idle connection must not end the process (as PostgresVecIndex).
  pool.on("error", (err) => {
    console.error(`[taflux] sign-in database connection lost: ${err.message}`);
  });
  const maxAge = cfg.groupsMaxAgeMs ?? GROUPS_MAX_AGE_MS;
  const scopes = [...new Set(["openid", ...cfg.scopes])];

  const options = {
    appName: "taflux",
    baseURL: cfg.publicUrl,
    // Under /auth, beside taflux's own /auth/me: one path for the gateway.
    basePath: "/auth",
    secret: cfg.secret,
    database: pool,
    trustedOrigins: [cfg.publicUrl, ...cfg.trustedOrigins],
    // No passwords: persons exist only as the IdP says (ADR 0011).
    emailAndPassword: { enabled: false },
    // Access and refresh tokens are stored encrypted (with `secret`).
    account: { encryptOAuthTokens: true },
    session: {
      // The session may last a working day; the groups in it do not: they
      // are refreshed every 10 minutes (personFor).
      expiresIn: 60 * 60 * 12,
      updateAge: 60 * 60,
      // Which sign-in at the IdP this browser belongs to, for «Sign out». The
      // account row holds one ID token per person, that of the latest sign-in
      // in any browser. Never goes out to the browser.
      additionalFields: {
        signInIdToken: { type: "string", required: false, input: false, returned: false },
      },
    },
    databaseHooks: {
      session: {
        create: {
          // The account row was written just before, with the new ID token.
          before: async (session) => ({
            data: { ...session, signInIdToken: (await accountOf(session.userId))?.idToken ?? null },
          }),
        },
      },
    },
    plugins: [
      genericOAuth({
        config: [
          {
            providerId: OIDC_PROVIDER_ID,
            clientId: cfg.clientId,
            ...(cfg.clientSecret ? { clientSecret: cfg.clientSecret } : {}),
            discoveryUrl: cfg.discoveryUrl,
            scopes,
            pkce: true,
            // The name follows the IdP at every sign-in.
            overrideUserInfo: true,
          },
        ],
      }),
    ],
  } satisfies BetterAuthOptions;

  const auth = betterAuth(options);
  const { runMigrations } = await getMigrations(options);
  await runMigrations();
  const ctx = await auth.$context;

  // The groups are NOT copied into the user row: better-auth lets a signed-in
  // person change her own user fields (/auth/update-user), so a field there
  // would be hers to fill. They are read from the ID token in the account
  // row, which only better-auth writes — at sign-in (token checked against
  // the IdP's keys) and at a refresh (token straight from the IdP's token
  // endpoint). The row's `updatedAt` says how old they are.
  const accountOf = async (userId: string): Promise<IdpAccount | null> =>
    ((await ctx.internalAdapter.findAccounts(userId)) as IdpAccount[]).find((a) => a.providerId === OIDC_PROVIDER_ID) ??
    null;

  // One refresh per person at a time: refresh tokens may rotate, and two
  // refreshes with the same token would sign the person out.
  const inFlight = new Map<string, Promise<string[] | null>>();

  const refreshGroups = (account: IdpAccount): Promise<string[] | null> => {
    const running = inFlight.get(account.userId);
    if (running) return running;
    const p = (async () => {
      try {
        // better-auth answers with the stored ID token when the IdP sends
        // no new one. So the stored one goes first: whatever comes back
        // then is new. Without a stored ID token the next request tries
        // again (personFor), so a short IdP outage does not last 10 minutes.
        await ctx.internalAdapter.updateAccount(account.id, { idToken: null });
        const tokens = (await auth.api.refreshToken({
          body: { accountId: account.id, userId: account.userId },
          // If the IdP did not answer when this process started, better-auth
          // knows none of its addresses. It asks again only for a request
          // that names the provider; the body has no field for it. Without
          // this, everybody who was signed in before the start would count
          // as signed out until somebody signs in anew.
          query: { provider: OIDC_PROVIDER_ID },
        })) as { idToken?: string };
        if (!tokens.idToken) return null;
        const claims = jwtPayload(tokens.idToken);
        // OIDC Core §12.2: the new ID token must name the same person.
        if (!claims || String(claims.sub ?? "") !== account.accountId) {
          return null;
        }
        return groupsFromClaims(claims, cfg.groupsClaim);
      } catch {
        return null;
      } finally {
        inFlight.delete(account.userId);
      }
    })();
    inFlight.set(account.userId, p);
    return p;
  };

  // The IdP's end_session_endpoint, read once from its discovery document.
  // A failed read is not kept: the next sign-out asks again.
  let endpoint: Promise<string | null> | undefined;
  const endSessionEndpoint = (): Promise<string | null> => {
    endpoint ??= (async () => {
      const res = await fetch(cfg.discoveryUrl);
      if (!res.ok) throw new Error(`discovery: HTTP ${res.status}`);
      const doc = (await res.json()) as { end_session_endpoint?: unknown };
      return typeof doc.end_session_endpoint === "string" && doc.end_session_endpoint !== ""
        ? doc.end_session_endpoint
        : null;
    })().catch((e: unknown) => {
      endpoint = undefined;
      throw e;
    });
    return endpoint;
  };

  return {
    handler: toNodeHandler(auth),
    async endSession(req) {
      const headers = fromNodeHeaders(req.headers);
      // Read the ID token before the session is gone: it tells the IdP
      // which sign-in to end (id_token_hint). An old one is still a valid
      // hint (RP-Initiated Logout §2).
      const session = await auth.api.getSession({ headers });
      const account = session ? await accountOf(session.user.id) : null;
      const own = session
        ? await ctx.adapter.findOne<{ signInIdToken?: string | null }>({
            model: "session",
            where: [{ field: "token", value: session.session.token }],
          })
        : null;
      // Sessions from before this field: the one of the person, as it was.
      const idToken = own?.signInIdToken ?? account?.idToken ?? undefined;
      const out = await auth.api.signOut({ headers, returnHeaders: true });
      const setCookies = out.headers.getSetCookie();
      let url: string | null = null;
      // Without a session there is nothing to end at the IdP either.
      if (session) {
        let at: string | null = null;
        try {
          at = await endSessionEndpoint();
        } catch {
          // IdP unreachable: signed out in taflux all the same; the editor
          // then says that the IdP sign-in may still be open.
          at = null;
        }
        if (at) {
          const u = new URL(at);
          if (idToken) u.searchParams.set("id_token_hint", idToken);
          u.searchParams.set("client_id", cfg.clientId);
          // Must be registered at the IdP (Keycloak: «Valid post logout
          // redirect URIs»; Rauthy: post_logout_redirect_uris).
          u.searchParams.set("post_logout_redirect_uri", `${cfg.publicUrl.replace(/\/+$/, "")}/`);
          url = u.toString();
        }
      }
      return { url, setCookies };
    },
    async personFor(req) {
      const session = await auth.api.getSession({
        headers: fromNodeHeaders(req.headers),
      });
      if (!session) return null;
      const account = await accountOf(session.user.id);
      if (!account?.accountId) return null;
      let groups: string[] | null;
      const age = Date.now() - new Date(account.updatedAt).getTime();
      if (!(age <= maxAge) || !account.idToken) {
        // Groups older than 10 minutes are not used; without fresh ones the
        // request is not signed in (fail-closed).
        groups = await refreshGroups(account);
      } else {
        const claims = jwtPayload(account.idToken);
        groups =
          claims && String(claims.sub ?? "") === account.accountId ? groupsFromClaims(claims, cfg.groupsClaim) : null;
      }
      if (!groups) return null;
      return {
        id: account.accountId,
        name: session.user.name || session.user.email || account.accountId,
        groups,
        ...(session.user.email ? { email: session.user.email } : {}),
      };
    },
    async lastSignIns() {
      // The account row is written at every sign-in and every refresh of
      // the groups (personFor), so its `updatedAt` is the last time the
      // person was there. Read through better-auth, which knows its columns.
      const rows = (await ctx.adapter.findMany({
        model: "account",
        where: [{ field: "providerId", value: OIDC_PROVIDER_ID }],
        limit: 1_000_000,
      })) as IdpAccount[];
      const out = new Map<string, Date>();
      for (const r of rows) {
        const at = new Date(r.updatedAt);
        const had = out.get(r.accountId);
        if (!had || at > had) out.set(r.accountId, at);
      }
      return out;
    },
    async close() {
      await pool.end();
    },
  };
}
