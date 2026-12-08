import { createServer, type Server } from "node:http";

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { makeBundle, noteText, REPO_MD, type Bundle } from "./helpers.js";
import { createHttpApp } from "../src/http.js";
import { readConfig } from "../src/server.js";
import {
  createAgentTokenVerifier,
  issuerOf,
  type AgentTokenVerifier,
} from "../src/auth/agent-tokens.js";
import { withIdpIssuer } from "../src/auth/protected-resource.js";
import { startFakeIdp, type FakeIdp } from "./fake-idp.js";

/**
 * Block 6, way A (after the Keycloak test of Block 4):
 * an agent endpoint takes the access tokens of the customer's IdP and
 * checks them itself. Before: an agent endpoint knew persons only from
 * Dev-Login tokens, and refused to start with `TAFLUX_AUTH=oidc`.
 */

const ROLES =
  "---\ntype: schema\ngroups:\n  projekt-a: []\n  projekt-b: []\n---\n\n# Roles\n";

let bundle: Bundle;
let idp: FakeIdp;
let server: Server | undefined;
let base: string;
let audience: string;

beforeEach(async () => {
  bundle = await makeBundle();
  idp = await startFakeIdp([
    {
      sub: "u-anna",
      email: "anna@x.test",
      name: "Anna A",
      groups: ["projekt-a"],
    },
  ]);
  await bundle.write("schema/repo.md", REPO_MD);
  await bundle.write("schema/roles.md", ROLES);
  for (const [path, id, readers] of [
    ["a", "bnd_0a0a0a", "projekt-a"],
    ["b", "bnd_0b0b0b", "projekt-b"],
  ] as const) {
    await bundle.write(
      `${path}/.taflux.yaml`,
      // Roles (ADR 0014): every reader also changes and confirms here.
      `bundle_id: ${id}\nreaders:\n  - ${readers}\nmaintainers:\n  - ${readers}\n`,
    );
    await bundle.write(
      `${path}/x.md`,
      noteText({
        title: `Kiwi ${path}`,
        body: `## Kiwi ${path} {#sec-${id.slice(4)}}\n\nKiwi notes of ${path}.`,
        sections: [{ id: `sec-${id.slice(4)}` }],
      }),
    );
  }
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "projects"]);
});
afterEach(async () => {
  if (server) await new Promise<void>((r) => server!.close(() => r()));
  server = undefined;
  await idp.close();
  await bundle.cleanup();
});

async function listen(): Promise<AgentTokenVerifier> {
  let handle: Parameters<typeof createServer>[1] = (_q, s) => s.end();
  server = createServer((q, s) => handle!(q, s));
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", () => r()));
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
  audience = `${base}/mcp`;
  const verifier = await createAgentTokenVerifier({
    discoveryUrl: `${idp.issuer}/.well-known/openid-configuration`,
    audience,
    groupsClaim: "groups",
  });
  handle = createHttpApp({
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor: "agent",
    agentTokens: verifier,
    protectedResource: {
      resource: audience,
      authorizationServers: [idp.issuer],
    },
  });
  return verifier;
}

const call = async (token: string): Promise<number> =>
  (
    await fetch(`${base}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "t", version: "0" },
        },
      }),
    })
  ).status;

describe("an agent endpoint checks the IdP's tokens", () => {
  it("a valid token signs Anna in; her groups decide what she finds", async () => {
    await listen();
    const token = await idp.accessToken("u-anna", audience);
    const transport = new StreamableHTTPClientTransport(
      new URL(`${base}/mcp`),
      {
        requestInit: { headers: { authorization: `Bearer ${token}` } },
      },
    );
    const client = new Client({ name: "agent-test", version: "0" });
    await client.connect(transport);
    const res = (await client.callTool({
      name: "search_knowledge",
      arguments: { query: "kiwi notes" },
    })) as unknown as { structuredContent: { hits: { file: string }[] } };
    const found = res.structuredContent.hits.map((h) => h.file);
    expect(found).toContain("a/x.md");
    expect(found).not.toContain("b/x.md");
    await client.close();
  });

  it("names the app as the IdP knows it (azp), not as the app names itself", async () => {
    await listen();
    // Before: the trailer took the name from the MCP handshake, which an app
    // chooses freely. Now the token's azp, which the IdP vouches for.
    const token = await idp.accessToken("u-anna", audience, {
      azp: "taflux-claude",
    });
    const transport = new StreamableHTTPClientTransport(
      new URL(`${base}/mcp`),
      { requestInit: { headers: { authorization: `Bearer ${token}` } } },
    );
    const client = new Client({ name: "Some Other Name", version: "0" });
    await client.connect(transport);
    const res = (await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: "neu.md",
        target_bundle: "a",
        title: "Neu",
        body: "Text.",
        classification: "internal",
        type: "guideline",
      },
    })) as { isError?: boolean };
    expect(res.isError).toBeFalsy();
    const trailers = (
      await bundle.git(["log", "-1", "--format=%(trailers:only,unfold)"])
    ).trim();
    expect(trailers).toBe("Taflux-Actor: agent\nTaflux-Client: taflux-claude");
    await client.close();
  });

  it("refuses with 401 and the sign-in server: no token, wrong recipient, wrong issuer, foreign key, expired, an ID token", async () => {
    await listen();
    const noToken = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(noToken.status).toBe(401);
    expect(noToken.headers.get("www-authenticate")).toContain(
      "resource_metadata=",
    );
    const bad = [
      await idp.accessToken("u-anna", "http://other.test/mcp"),
      await idp.accessToken("u-anna", audience, { iss: "http://evil.test" }),
      await idp.accessToken("u-anna", audience, { key: "other" }),
      await idp.accessToken("u-anna", audience, { expiresIn: "2 minutes ago" }),
      // An ID token is for the app, not for taflux: its recipient is the app.
      await idp.accessToken("u-anna", idp.clientId),
      "not-a-jwt",
    ];
    for (const token of bad) expect(await call(token)).toBe(401);
    // The useful half: the same request with a good token passes.
    expect(await call(await idp.accessToken("u-anna", audience))).toBe(200);
  });

  // Rauthy names its issuer with a trailing slash (Block 4).
  // Before, taflux refused to start with it; now one trailing slash is the
  // only difference allowed, and tokens must carry the issuer as named.
  it("takes an issuer with a trailing slash, and then wants it in the token", async () => {
    await listen();
    const discovery = `${idp.issuer}/.well-known/openid-configuration`;
    const withSlash: typeof fetch = async (url) => {
      const res = await fetch(url);
      if (String(url) !== discovery) return res;
      const doc = (await res.json()) as Record<string, unknown>;
      return new Response(JSON.stringify({ ...doc, issuer: `${idp.issuer}/` }));
    };
    const v = await createAgentTokenVerifier(
      { discoveryUrl: discovery, audience, groupsClaim: "groups" },
      withSlash,
    );
    expect(v.issuer).toBe(`${idp.issuer}/`);
    const good = await idp.accessToken("u-anna", audience, {
      iss: `${idp.issuer}/`,
    });
    expect((await v.personFor(good))?.groups).toEqual(["projekt-a"]);
    // Without the slash it is another issuer.
    expect(await v.personFor(await idp.accessToken("u-anna", audience))).toBe(
      null,
    );
  });

  // An app compares the server it is told with the issuer the IdP names,
  // character by character (RFC 8414, §3.3); told the issuer without
  // Rauthy's trailing slash, mcp-remote refuses to sign in
  // (src/auth/protected-resource.ts, withIdpIssuer).
  it("tells apps the IdP's issuer as the IdP names it, trailing slash included", async () => {
    await listen();
    const discovery = `${idp.issuer}/.well-known/openid-configuration`;
    const withSlash: typeof fetch = async (url) => {
      const res = await fetch(url);
      if (String(url) !== discovery) return res;
      const doc = (await res.json()) as Record<string, unknown>;
      return new Response(JSON.stringify({ ...doc, issuer: `${idp.issuer}/` }));
    };
    const v = await createAgentTokenVerifier(
      { discoveryUrl: discovery, audience, groupsClaim: "groups" },
      withSlash,
    );
    // Taken from the address: without the slash.
    expect(issuerOf(discovery)).toBe(idp.issuer);
    const r = withIdpIssuer(
      { resource: audience, authorizationServers: [issuerOf(discovery), "http://other.test/auth"] },
      issuerOf(discovery),
      v.issuer,
    );
    // The IdP's own name replaces the derived one; another server stays.
    expect(r.authorizationServers).toEqual([`${idp.issuer}/`, "http://other.test/auth"]);

    // And so the endpoint serves it to apps.
    const app = createHttpApp({
      bundleRoot: bundle.root,
      author: { name: "t", email: "t@taflux.test" },
      actor: "agent",
      agentTokens: v,
      protectedResource: r,
    });
    const own = createServer((q, s) => app(q, s));
    await new Promise<void>((ok) => own.listen(0, "127.0.0.1", () => ok()));
    try {
      const addr = own.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      const doc = (await (
        await fetch(`http://127.0.0.1:${port}/.well-known/oauth-protected-resource/mcp`)
      ).json()) as { authorization_servers: string[] };
      expect(doc.authorization_servers).toEqual([`${idp.issuer}/`, "http://other.test/auth"]);
    } finally {
      await new Promise<void>((ok) => own.close(() => ok()));
    }
  });

  /**
   * ADR 0012: only this endpoint counts as recipient. Rauthy always adds
   * the app (client id); with `default_aud` it adds this endpoint too.
   */
  it("refuses a token whose recipient is only the app, takes one that also names this endpoint", async () => {
    await listen();
    const v = await createAgentTokenVerifier({
      discoveryUrl: `${idp.issuer}/.well-known/openid-configuration`,
      audience,
      groupsClaim: "groups",
    });
    expect(
      await v.personFor(await idp.accessToken("u-anna", "taflux-claude")),
    ).toBe(null);
    // Rauthy with default_aud: the app and this endpoint.
    expect(
      (
        await v.personFor(
          await idp.accessToken("u-anna", ["taflux-claude", audience]),
        )
      )?.id,
    ).toBe("u-anna");
  });

  it("refuses to start when the IdP names another issuer than its address", async () => {
    await expect(
      createAgentTokenVerifier(
        {
          discoveryUrl: `${idp.issuer}/.well-known/openid-configuration`,
          audience: "http://x/mcp",
          groupsClaim: "groups",
        },
        async () =>
          new Response(
            JSON.stringify({
              issuer: "http://evil.test",
              jwks_uri: "http://x",
            }),
          ),
      ),
    ).rejects.toThrow(/refusing to start/);
  });
});

describe("configuration of an agent endpoint with TAFLUX_AUTH=oidc", () => {
  const env = {
    TAFLUX_BUNDLE_ROOT: "/b",
    TAFLUX_GIT_AUTHOR_NAME: "t",
    TAFLUX_GIT_AUTHOR_EMAIL: "t@t",
    TAFLUX_AUTH: "oidc",
    TAFLUX_OIDC_DISCOVERY_URL:
      "http://localhost:8180/realms/taflux/.well-known/openid-configuration",
    TAFLUX_PUBLIC_URL: "http://localhost:8849/",
    // Over HTTP: over stdio OIDC refuses to start (ADR 0051).
    TAFLUX_TRANSPORT: "http",
  };

  it("needs only the IdP and its own address; names the IdP in the 401 by default", () => {
    const c = readConfig(env);
    expect(c.agentTokens).toEqual({
      discoveryUrl: env.TAFLUX_OIDC_DISCOVERY_URL,
      audience: "http://localhost:8849/mcp",
      groupsClaim: "groups",
    });
    // Removed (ADR 0012): refused, not silently ignored.
    expect(() =>
      readConfig({ ...env, TAFLUX_OIDC_ACCEPTED_AUDIENCES: "taflux-claude" }),
    ).toThrow(/no longer exists/);
    expect(c.protectedResource).toEqual({
      resource: "http://localhost:8849/mcp",
      authorizationServers: ["http://localhost:8180/realms/taflux"],
    });
  });

  it("refuses without a public address, and with a discovery address it cannot read the issuer from", () => {
    expect(() => readConfig({ ...env, TAFLUX_PUBLIC_URL: "" })).toThrow(
      /TAFLUX_PUBLIC_URL/,
    );
    expect(() =>
      readConfig({
        ...env,
        TAFLUX_OIDC_DISCOVERY_URL: "http://localhost:8180",
      }),
    ).toThrow(/openid-configuration/);
    expect(() => readConfig({ ...env, TAFLUX_DEV_LOGIN: "1" })).toThrow(
      /together/,
    );
  });
});
