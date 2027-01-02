import { randomBytes } from "node:crypto";
import type { Server } from "node:http";

import express from "express";
import { exportJWK, generateKeyPair, type JWK, SignJWT } from "jose";

/**
 * A minimal OpenID Connect provider for tests (docs/graveyard/entwurf/anmeldung.md, Block 5):
 * discovery, authorization (signs in whoever the test names, no form),
 * token (code and refresh), userinfo, JWKS, and an end_session_endpoint
 * (only named; the browser would go there). RS256 ID tokens with a `groups`
 * claim, like Keycloak and Rauthy send them.
 *
 * Never used outside tests. It checks only what the tests need: the client
 * id, the redirect URI, the code. A test changes a person's groups with
 * `setGroups` to see them reach taflux at the next refresh.
 */

export interface FakeUser {
  sub: string;
  email: string;
  name: string;
  groups: string[];
}

export interface FakeIdp {
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** Who the next authorization request signs in. */
  signInAs(sub: string): void;
  setGroups(sub: string, groups: string[]): void;
  /** The `sid` of every ID token given out, the latest last. */
  sids: string[];
  /** Every request is answered with 503, as while the IdP is still starting. */
  setDown(down: boolean): void;
  /** Refresh tokens stop working, as when a person is removed at the IdP. */
  revokeAll(): void;
  /**
   * An access token as an MCP app would get it (Block 6, way A): signed
   * with the IdP's key, for the recipient `aud`, with the person's groups.
   * `over` changes or adds claims; `key: "other"` signs with a key the IdP
   * does not publish.
   */
  accessToken(
    sub: string,
    aud: string | string[],
    over?: Record<string, unknown> & { key?: "other"; expiresIn?: string },
  ): Promise<string>;
  close(): Promise<void>;
}

export async function startFakeIdp(users: FakeUser[]): Promise<FakeIdp> {
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const jwk: JWK = {
    ...(await exportJWK(publicKey)),
    kid: "k1",
    alg: "RS256",
    use: "sig",
  };
  const byId = new Map(users.map((u) => [u.sub, { ...u }]));
  const codes = new Map<string, { sub: string; nonce?: string; redirect: string }>();
  const refresh = new Map<string, string>();
  const access = new Map<string, string>();
  const sids: string[] = [];
  let current = users[0]?.sub ?? "";
  const clientId = "taflux-test";
  const clientSecret = "secret-of-the-test-client";

  const app = express();
  app.use(express.urlencoded({ extended: false }));
  let isDown = false;
  app.use((_req, res, next) => {
    if (isDown) res.status(503).end();
    else next();
  });
  let issuer = "";

  const idToken = async (sub: string, nonce?: string): Promise<string> => {
    const u = byId.get(sub)!;
    // Which sign-in it belongs to: another one in every browser.
    const sid = randomBytes(8).toString("hex");
    sids.push(sid);
    return new SignJWT({
      email: u.email,
      email_verified: true,
      name: u.name,
      groups: u.groups,
      sid,
      ...(nonce ? { nonce } : {}),
    })
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(issuer)
      .setAudience(clientId)
      .setSubject(sub)
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
  };
  const tokensFor = async (sub: string, nonce?: string) => {
    const at = randomBytes(16).toString("hex");
    const rt = randomBytes(16).toString("hex");
    access.set(at, sub);
    refresh.set(rt, sub);
    return {
      token_type: "Bearer",
      access_token: at,
      refresh_token: rt,
      expires_in: 600,
      id_token: await idToken(sub, nonce),
    };
  };

  app.get("/.well-known/openid-configuration", (_req, res) => {
    res.json({
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      userinfo_endpoint: `${issuer}/userinfo`,
      jwks_uri: `${issuer}/jwks`,
      end_session_endpoint: `${issuer}/logout`,
      response_types_supported: ["code"],
      subject_types_supported: ["public"],
      id_token_signing_alg_values_supported: ["RS256"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"],
      scopes_supported: ["openid", "email", "profile", "groups"],
    });
  });
  app.get("/jwks", (_req, res) => {
    res.json({ keys: [jwk] });
  });
  app.get("/authorize", (req, res) => {
    const q = req.query as Record<string, string>;
    if (q.client_id !== clientId) {
      res.status(400).send("unknown client");
      return;
    }
    const code = randomBytes(12).toString("hex");
    codes.set(code, {
      sub: current,
      redirect: q.redirect_uri ?? "",
      ...(q.nonce ? { nonce: q.nonce } : {}),
    });
    const to = new URL(q.redirect_uri ?? "");
    to.searchParams.set("code", code);
    if (q.state) to.searchParams.set("state", q.state);
    res.redirect(302, to.toString());
  });
  app.post("/token", async (req, res) => {
    const body = req.body as Record<string, string>;
    if (body.grant_type === "authorization_code") {
      const c = codes.get(body.code ?? "");
      codes.delete(body.code ?? "");
      if (!c || c.redirect !== body.redirect_uri) {
        res.status(400).json({ error: "invalid_grant" });
        return;
      }
      res.json(await tokensFor(c.sub, c.nonce));
      return;
    }
    if (body.grant_type === "refresh_token") {
      const sub = refresh.get(body.refresh_token ?? "");
      if (!sub) {
        res.status(400).json({ error: "invalid_grant" });
        return;
      }
      res.json(await tokensFor(sub));
      return;
    }
    res.status(400).json({ error: "unsupported_grant_type" });
  });
  app.get("/userinfo", (req, res) => {
    const at = /^Bearer (.+)$/.exec(req.header("authorization") ?? "")?.[1];
    const sub = at ? access.get(at) : undefined;
    const u = sub ? byId.get(sub) : undefined;
    if (!u) {
      res.status(401).end();
      return;
    }
    res.json({
      sub: u.sub,
      email: u.email,
      email_verified: true,
      name: u.name,
      groups: u.groups,
    });
  });

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address();
  issuer = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;

  return {
    issuer,
    clientId,
    clientSecret,
    sids,
    signInAs: (sub) => {
      current = sub;
    },
    setGroups: (sub, groups) => {
      const u = byId.get(sub);
      if (u) u.groups = groups;
    },
    setDown: (down) => {
      isDown = down;
    },
    revokeAll: () => {
      refresh.clear();
    },
    accessToken: async (sub, aud, over = {}) => {
      const { key, expiresIn, ...claims } = over;
      const u = byId.get(sub);
      const signWith = key === "other" ? (await generateKeyPair("RS256")).privateKey : privateKey;
      return new SignJWT({
        name: u?.name,
        email: u?.email,
        email_verified: true,
        groups: u?.groups ?? [],
        ...claims,
      })
        .setProtectedHeader({ alg: "RS256", kid: "k1" })
        .setIssuer(String(claims.iss ?? issuer))
        .setSubject(sub)
        .setAudience(aud)
        .setIssuedAt()
        .setExpirationTime(expiresIn ?? "10m")
        .sign(signWith);
    },
    close: () => new Promise((r) => server.close(() => r())),
  };
}
