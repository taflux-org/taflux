import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { freshTestDatabase, type TestDatabase } from "@taflux/retrieval/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createOidc, groupsFromClaims, type OidcRuntime } from "../src/auth/oidc.js";
import { createHttpApp } from "../src/http.js";
import { readConfig, readSignIn } from "../src/server.js";
import { type FakeIdp, startFakeIdp } from "./fake-idp.js";
import { type Bundle, makeBundle, noteText, REPO_MD } from "./helpers.js";

/**
 * Sign-in at an identity provider (ADR 0011, docs/graveyard/entwurf/anmeldung.md, Block 5).
 *
 * Before: the editor backend knew persons only from the Dev-Login list.
 * Now the identity provider says who signs in and in which groups she is;
 * taflux keeps a session (cookie) and asks the IdP for fresh groups when
 * the ones it has are older than the limit (10 minutes; 0 in some tests).
 * The IdP here is a small fake (fake-idp.ts); Keycloak and Rauthy follow
 * in containers.
 */

const SECRET = "0123456789abcdef0123456789abcdef-oidc";
const ROLES = "---\ntype: schema\ngroups:\n  projekt-a: []\n  projekt-b: []\n---\n\n# Roles\n";

const note = (title: string, id: string, text: string): string =>
  noteText({
    title,
    body: `## ${title} {#${id}}\n\n${text}`,
    sections: [{ id }],
  });

let bundle: Bundle;
let dir: string;
let idp: FakeIdp;
let runtime: OidcRuntime | undefined;
/** The sign-in database (taflux_auth), one per test. */
let authDb: TestDatabase;
let server: Server | undefined;
let base: string;

beforeEach(async () => {
  bundle = await makeBundle();
  dir = await mkdtemp(join(tmpdir(), "taflux-oidc-"));
  authDb = await freshTestDatabase("auth");
  idp = await startFakeIdp([
    {
      sub: "u-anna",
      email: "anna@x.test",
      name: "Anna A",
      groups: ["projekt-a"],
    },
    // Keycloak sends group paths with a leading slash.
    {
      sub: "u-bert",
      email: "bert@x.test",
      name: "Bert B",
      groups: ["/projekt-b"],
    },
  ]);
  await bundle.write("schema/repo.md", REPO_MD);
  await bundle.write("schema/roles.md", ROLES);
  for (const [path, id, readers] of [
    ["a", "bnd_0a0a0a", "projekt-a"],
    ["b", "bnd_0b0b0b", "projekt-b"],
    ["open", "bnd_0f0f0f", "everyone"],
  ] as const) {
    await bundle.write(
      `${path}/.taflux.yaml`,
      // Roles (ADR 0014): every reader also changes and confirms here.
      `bundle_id: ${id}\nreaders:\n  - ${readers}\nmaintainers:\n  - ${readers}\n`,
    );
    await bundle.write(`${path}/x.md`, note(`Kiwi ${path}`, `sec-${id.slice(4)}`, `Kiwi notes of ${path}.`));
  }
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "projects"]);
});
afterEach(async () => {
  await stop();
  await idp.close();
  await bundle.cleanup();
  await rm(dir, { recursive: true, force: true });
  await authDb.drop();
});

/** Ends the editor backend; the sign-in database stays, as at a restart. */
async function stop(): Promise<void> {
  if (server) await new Promise<void>((r) => server!.close(() => r()));
  server = undefined;
  await runtime?.close();
  runtime = undefined;
}

/** The editor backend with OIDC, on a free port (publicUrl needs the port). */
async function listen(groupsMaxAgeMs?: number): Promise<void> {
  let handle: Parameters<typeof createServer>[1] = (_q, s) => s.end();
  server = createServer((q, s) => handle!(q, s));
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", () => r()));
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
  runtime = await createOidc({
    discoveryUrl: `${idp.issuer}/.well-known/openid-configuration`,
    clientId: idp.clientId,
    clientSecret: idp.clientSecret,
    scopes: ["openid", "profile", "email"],
    groupsClaim: "groups",
    publicUrl: base,
    trustedOrigins: [],
    secret: SECRET,
    // PostgreSQL only.
    database: { kind: "postgres", url: authDb.url },
    ...(groupsMaxAgeMs !== undefined ? { groupsMaxAgeMs } : {}),
  });
  const app = createHttpApp({
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor: "human",
    oidcRuntime: runtime,
  });
  handle = app;
}

/** A tiny cookie jar: name → value, from Set-Cookie headers. */
class Jar {
  private readonly cookies = new Map<string, string>();
  take(res: Response): void {
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const at = pair!.indexOf("=");
      const name = pair!.slice(0, at).trim();
      const value = pair!.slice(at + 1);
      if (/max-age=0/i.test(line) || value === "") this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }
  header(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

/** The browser's way through sign-in: button, IdP, callback. */
async function signIn(sub: string): Promise<Jar> {
  idp.signInAs(sub);
  const jar = new Jar();
  const start = await fetch(`${base}/auth/sign-in/social`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({ provider: "idp", callbackURL: "/" }),
  });
  expect(start.status).toBe(200);
  jar.take(start);
  const { url } = (await start.json()) as { url: string };
  expect(url.startsWith(`${idp.issuer}/authorize`)).toBe(true);
  expect(new URL(url).searchParams.get("code_challenge")).toBeTruthy();
  const atIdp = await fetch(url, { redirect: "manual" });
  const back = atIdp.headers.get("location")!;
  expect(back.startsWith(`${base}/auth/callback/idp`)).toBe(true);
  const cb = await fetch(back, {
    redirect: "manual",
    headers: { cookie: jar.header() },
  });
  expect(cb.status).toBe(302);
  jar.take(cb);
  return jar;
}

async function me(jar?: Jar): Promise<{
  status: number;
  body: {
    mode: string;
    person?: { id: string; name: string; groups: string[] };
  };
}> {
  const res = await fetch(`${base}/auth/me`, {
    headers: jar ? { cookie: jar.header() } : {},
  });
  return { status: res.status, body: (await res.json()) as never };
}

async function connect(jar: Jar): Promise<{
  client: Client;
  transport: StreamableHTTPClientTransport;
}> {
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers: { cookie: jar.header() } },
  });
  const client = new Client({ name: "oidc-test", version: "0.0.0" });
  await client.connect(transport);
  return { client, transport };
}

async function files(client: Client): Promise<string[]> {
  const res = (await client.callTool({
    name: "search_knowledge",
    arguments: { query: "kiwi notes" },
  })) as unknown as { structuredContent: { hits: { file: string }[] } };
  return res.structuredContent.hits.map((h) => h.file);
}

describe("configuration", () => {
  const full = {
    TAFLUX_AUTH: "oidc",
    TAFLUX_OIDC_DISCOVERY_URL: "https://idp.test/.well-known/openid-configuration",
    TAFLUX_OIDC_CLIENT_ID: "taflux",
    TAFLUX_PUBLIC_URL: "https://taflux.test/",
    TAFLUX_AUTH_SECRET: SECRET,
    TAFLUX_AUTH_DB_URL: "postgres://x/taflux_auth",
  };

  it("reads a full configuration, with defaults for scopes and groups claim", () => {
    const c = readSignIn(full);
    expect(c).toMatchObject({
      kind: "oidc",
      scopes: ["openid", "profile", "email"],
      groupsClaim: "groups",
      publicUrl: "https://taflux.test",
      database: { kind: "postgres", url: "postgres://x/taflux_auth" },
    });
  });

  // The sign-in data lives in PostgreSQL only
  // (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-23ede69). A
  // configuration with TAFLUX_STATE_DIR alone refuses to start and names
  // what replaced it, instead of starting
  // with a sign-in database nobody configured.
  it("refuses TAFLUX_STATE_DIR without TAFLUX_AUTH_DB_URL, and says why", () => {
    const { TAFLUX_AUTH_DB_URL: _db, ...old } = full;
    expect(() => readSignIn({ ...old, TAFLUX_STATE_DIR: "/var/lib/taflux" })).toThrow(
      /TAFLUX_AUTH_DB_URL \(TAFLUX_STATE_DIR no longer holds/,
    );
  });

  it("refuses a short secret and a missing database; an agent endpoint checks tokens instead", () => {
    expect(() => readSignIn({ ...full, TAFLUX_AUTH_SECRET: "short" })).toThrow(/TAFLUX_AUTH_SECRET/);
    const { TAFLUX_AUTH_DB_URL: _drop, ...noDb } = full;
    expect(() => readSignIn(noDb)).toThrow(/TAFLUX_AUTH_DB_URL/);
    const env = {
      ...full,
      TAFLUX_BUNDLE_ROOT: "/b",
      TAFLUX_GIT_AUTHOR_NAME: "t",
      TAFLUX_GIT_AUTHOR_EMAIL: "t@t",
      // Over HTTP: over stdio OIDC refuses to start (ADR 0051).
      TAFLUX_TRANSPORT: "http",
    };
    // Until Block 6 (way A) an agent endpoint refused to start
    // here. Now it checks the IdP's tokens and needs no editor sign-in.
    const agent = readConfig({ ...env, TAFLUX_ACTOR: "agent" });
    expect(agent.oidc).toBeUndefined();
    expect(agent.agentTokens?.audience).toBe("https://taflux.test/mcp");
    // The useful half: the editor backend takes it.
    expect(readConfig({ ...env, TAFLUX_ACTOR: "human" }).oidc).toBeDefined();
  });

  it("lets the age of the groups be shortened for trying out, never lengthened", () => {
    expect(readSignIn({ ...full, TAFLUX_OIDC_GROUPS_MAX_AGE_SECONDS: "30" })).toMatchObject({ groupsMaxAgeMs: 30_000 });
    expect(readSignIn(full)).not.toHaveProperty("groupsMaxAgeMs");
    for (const bad of ["601", "-1", "abc", "1.5"]) {
      expect(() => readSignIn({ ...full, TAFLUX_OIDC_GROUPS_MAX_AGE_SECONDS: bad })).toThrow(/0–600/);
    }
  });

  it("takes groups as the IdP sends them, without Keycloak's leading slash", () => {
    expect(groupsFromClaims({ groups: ["/a", "b", 3] }, "groups")).toEqual(["a", "b"]);
    expect(groupsFromClaims({}, "groups")).toEqual([]);
  });
});

describe("the editor backend with OIDC", () => {
  it("without a session: /auth/me says oidc and 401; MCP is refused", async () => {
    await listen();
    expect(await me()).toEqual({ status: 401, body: { mode: "oidc" } });
    const res = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(res.status).toBe(401);
  });

  it("signs a person in through the IdP; her groups decide what she finds", async () => {
    await listen();
    const anna = await signIn("u-anna");
    expect(await me(anna)).toEqual({
      status: 200,
      body: {
        mode: "oidc",
        person: { id: "u-anna", name: "Anna A", groups: ["projekt-a"] },
      },
    });
    const a = await connect(anna);
    const found = await files(a.client);
    expect(found).toContain("a/x.md");
    expect(found).toContain("open/x.md");
    expect(found).not.toContain("b/x.md");
    await a.client.close();

    const bert = await signIn("u-bert");
    expect((await me(bert)).body.person?.groups).toEqual(["projekt-b"]);
    const b = await connect(bert);
    expect(await files(b.client)).toContain("b/x.md");
    await b.client.close();
  });

  it("an MCP session belongs to one person: another's cookie on it is refused", async () => {
    await listen();
    const anna = await signIn("u-anna");
    const bert = await signIn("u-bert");
    const a = await connect(anna);
    const res = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-session-id": a.transport.sessionId!,
        cookie: bert.header(),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/list" }),
    });
    expect(res.status).toBe(403);
    expect(await files(a.client)).toContain("a/x.md");
    await a.client.close();
  });

  it("changed groups at the IdP apply once the old ones are too old", async () => {
    // Limit 0: every request asks the IdP (refresh token) for fresh groups.
    await listen(0);
    const anna = await signIn("u-anna");
    const a = await connect(anna);
    const read = async () =>
      (await a.client.callTool({
        name: "read_note",
        arguments: { file: "b/x.md" },
      })) as { structuredContent?: { error?: { reason?: string } } };
    expect((await read()).structuredContent?.error?.reason).toBe("bundle_not_readable");
    idp.setGroups("u-anna", ["projekt-a", "projekt-b"]);
    expect((await read()).structuredContent?.error).toBeUndefined();
    expect((await me(anna)).body.person?.groups).toEqual(["projekt-a", "projekt-b"]);
    // Removed at the IdP (refresh refused): signed out at once (fail-closed).
    idp.revokeAll();
    expect((await me(anna)).status).toBe(401);
    await expect(read()).rejects.toThrow();
    await a.client.close().catch(() => undefined);
  });

  // As when Docker Compose starts everything at once: the editor backend is
  // sometimes ready before the IdP.
  it("started before the IdP answers: who was signed in stays so once it does", async () => {
    await listen(0);
    const anna = await signIn("u-anna");
    await stop();
    idp.setDown(true);
    await listen(0);
    // Without fresh groups nobody is signed in (fail-closed) …
    expect((await me(anna)).status).toBe(401);
    // … and nobody has to sign in anew once the IdP answers.
    idp.setDown(false);
    expect((await me(anna)).body.person?.groups).toEqual(["projekt-a"]);
  });

  it("keeps the groups it has while they are young (no IdP call per request)", async () => {
    await listen(); // default: 10 minutes
    const anna = await signIn("u-anna");
    idp.setGroups("u-anna", ["projekt-b"]);
    idp.revokeAll();
    // Still the groups from sign-in, and still signed in.
    expect((await me(anna)).body.person?.groups).toEqual(["projekt-a"]);
  });

  it("signs out: the session cookie no longer works", async () => {
    await listen();
    const anna = await signIn("u-anna");
    const out = await fetch(`${base}/auth/sign-out`, {
      method: "POST",
      headers: {
        cookie: anna.header(),
        origin: base,
        "content-type": "application/json",
      },
      body: "{}",
    });
    expect(out.status).toBe(200);
    const stale = anna.header();
    anna.take(out);
    expect((await me(anna)).status).toBe(401);
    // Not just the cookie gone: the old cookie is dead on the server too.
    const res = await fetch(`${base}/auth/me`, { headers: { cookie: stale } });
    expect(res.status).toBe(401);
  });
});

describe("sign-out ends the sign-in at the IdP too (RP-Initiated Logout)", () => {
  /**
   * Before: «Sign out» ended only the session in taflux. The IdP sign-in
   * stayed open, and the next «Sign in» went through without a password.
   */
  it("ends the session in taflux and names the IdP's sign-out with the ID token", async () => {
    await listen();
    const anna = await signIn("u-anna");
    const stale = anna.header();
    const out = await fetch(`${base}/auth/end-session`, {
      method: "POST",
      headers: { cookie: stale, "content-type": "application/json" },
      body: "{}",
    });
    expect(out.status).toBe(200);
    const { url } = (await out.json()) as { url: string };
    const u = new URL(url);
    expect(`${u.origin}${u.pathname}`).toBe(`${idp.issuer}/logout`);
    expect(u.searchParams.get("client_id")).toBe(idp.clientId);
    expect(u.searchParams.get("post_logout_redirect_uri")).toBe(`${base}/`);
    const hint = u.searchParams.get("id_token_hint")!;
    const claims = JSON.parse(Buffer.from(hint.split(".")[1]!, "base64url").toString("utf8")) as {
      sub: string;
      aud: string;
    };
    expect(claims.sub).toBe("u-anna");
    expect(claims.aud).toBe(idp.clientId);
    // The session is dead on the server, not just the cookie gone.
    const res = await fetch(`${base}/auth/me`, { headers: { cookie: stale } });
    expect(res.status).toBe(401);
  });

  it("ends the sign-in of this browser, not the latest one of the same person", async () => {
    // The ID token names the sign-in (`sid`). One per person was kept: signing
    // out here ended the sign-in in the other browser, and the one here, with
    // the access of its agent apps, stayed open at the IdP.
    await listen();
    const sidOf = (jwt: string): string =>
      (JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString("utf8")) as { sid: string }).sid;
    const hintOf = async (jar: Jar): Promise<string> => {
      const out = await fetch(`${base}/auth/end-session`, {
        method: "POST",
        headers: { cookie: jar.header(), "content-type": "application/json" },
        body: "{}",
      });
      const { url } = (await out.json()) as { url: string };
      return sidOf(new URL(url).searchParams.get("id_token_hint")!);
    };
    const here = await signIn("u-anna");
    const first = idp.sids.at(-1);
    const there = await signIn("u-anna");
    const second = idp.sids.at(-1);
    expect(await hintOf(here)).toBe(first);
    expect(await hintOf(there)).toBe(second);
    // The browser never gets the token itself.
    const again = await signIn("u-anna");
    const seen = await fetch(`${base}/auth/get-session`, { headers: { cookie: again.header() } });
    expect(await seen.text()).not.toMatch(/idToken|eyJ/i);
  });

  it("without a session: nothing to end at the IdP", async () => {
    await listen();
    const out = await fetch(`${base}/auth/end-session`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(out.status).toBe(200);
    expect(((await out.json()) as { url: unknown }).url).toBeNull();
  });

  it("takes JSON only, so a form on another site cannot sign a person out", async () => {
    await listen();
    const anna = await signIn("u-anna");
    const out = await fetch(`${base}/auth/end-session`, {
      method: "POST",
      headers: {
        cookie: anna.header(),
        "content-type": "application/x-www-form-urlencoded",
      },
      body: "",
    });
    expect(out.status).toBe(415);
    expect((await me(anna)).status).toBe(200);
  });
});

describe("git with OIDC: the person herself in the editor", () => {
  it("git_author: name: Anna is the author with her address from the IdP; actor human, no app", async () => {
    await bundle.write("schema/repo.md", REPO_MD.replace("type: schema\n", "type: schema\ngit_author: name\n"));
    await bundle.git(["commit", "-qam", "git_author name"]);
    await listen();
    const anna = await signIn("u-anna");
    const a = await connect(anna);
    const res = (await a.client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: "a/neu.md",
        target_bundle: "a",
        title: "Neu",
        body: "Text.",
        classification: "internal",
        type: "guideline",
      },
    })) as { structuredContent?: { error?: unknown } };
    expect(res.structuredContent?.error).toBeUndefined();
    const log = (await bundle.git(["log", "-1", "--format=%an <%ae>|%cn|%(trailers:only,unfold)"])).trim();
    expect(log).toBe("Anna A <anna@x.test>|t|Taflux-Actor: human");
    await a.client.close();
  });
});
