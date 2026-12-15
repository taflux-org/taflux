import { randomUUID } from "node:crypto";
import express, { type Request, type Response } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

import type {
  GitAuthor,
  Actor,
  TrustSpacePolicy,
} from "@taflux/knowledge-store";
import { mostClosedSpace } from "@taflux/knowledge-store";
import { buildServer } from "./server.js";
import { EmptyFileSystem } from "./inbox/cloud-endpoint.js";
import { createReadStream } from "node:fs";
import { join } from "node:path";
import {
  BUNDLE_MAX_BYTES,
  bearerMatcher,
  inboxBundle,
  requireToken,
} from "./inbox/transfer.js";
import { COUNT_REQUESTS_FILE, readRequestChunk } from "./indexer/deferred-counts.js";
import {
  InboxRequestError,
  openInboxRepo,
  removeFromInbox,
} from "./inbox/inbox-repo.js";
import { resolveProfile } from "./tool-registry.js";
import { BundleFileSystem } from "./fs-adapter.js";
import { buildEmbedder, loadTrustSpaces } from "./operations.js";
import { resolveIndexWiring } from "./indexer/wiring.js";
import { AUDIT_DIR, FileAuditLog } from "./audit.js";
import type { Person } from "@taflux/knowledge-store";
import {
  DEV_COOKIE,
  DEV_TOKEN_TTL_SECONDS,
  bearerToken,
  cookieValue,
  loadPeople,
  personForToken,
  signDevToken,
  type DevLoginConfig,
} from "./auth/dev-login.js";
import type { OidcRuntime } from "./auth/oidc.js";
import type { AgentTokenVerifier } from "./auth/agent-tokens.js";
import {
  challengeFor,
  registerProtectedResource,
  type ProtectedResource,
} from "./auth/protected-resource.js";

/**
 * Streamable HTTP transport (§1, §6.1) for browser clients such as the editor,
 * plus the health and classify endpoints. The tools are the same as over
 * stdio; the editor backend differs only by constructing the server with
 * actor "human", which the browser can never choose.
 */

export interface HttpServerConfig {
  bundleRoot: string;
  /** The inbox repository (server.ts, Config.inboxDir). */
  inboxDir?: string;
  /** Without the folder of the knowledge base (server.ts, Config.stateDir). */
  stateDir?: string;
  /** Key for POST /inbox/remove and GET /counts/requests (server.ts, Config.inboxToken). */
  inboxToken?: string;
  /** Key for GET /inbox/bundle (server.ts, Config.inboxFetchToken; ADR 0083). */
  inboxFetchToken?: string;
  author: GitAuthor;
  /** "agent" (default), or "human" for the editor backend. */
  actor?: Actor;
  /** The trust space this endpoint serves; absent means most closed. */
  trustSpace?: string;
  /** The capability profile; absent means read-write. */
  profile?: string;
  /**
   * The write-only endpoint's client id (`TAFLUX_CLIENT_ID`). Without it
   * over HTTP a write-only endpoint starts, then fails on its first request.
   */
  clientId?: string;
  /** Prefix for the quarantine editor link (`TAFLUX_EDITOR_BASE_URL`). */
  editorBaseUrl?: string;
  port?: number;
  /** Sign-in by Dev-Login (server.ts, readSignIn). */
  devLogin?: DevLoginConfig;
  /**
   * Single-person mode (ADR 0016): this person is signed in on every
   * request; at an agent endpoint the agent acts on her behalf (ADR 0051).
   * Never beside another sign-in.
   */
  singlePerson?: Person;
  /**
   * Sign-in at the identity provider, already started (auth/oidc.ts);
   * only for the editor backend (server.ts, readConfig).
   */
  oidcRuntime?: OidcRuntime;
  /** IdP tokens at an agent endpoint, already started (auth/agent-tokens.ts). */
  agentTokens?: AgentTokenVerifier;
  /** RFC 9728 metadata for agent endpoints (auth/protected-resource.ts). */
  protectedResource?: ProtectedResource;
}

export function createHttpApp(config: HttpServerConfig): express.Express {
  const app = express();
  // Scoped to /mcp: a global JSON parser would answer malformed /classify
  // bodies with an HTML error page instead of the fail-closed answer.
  app.use("/mcp", express.json({ limit: "8mb" }));

  // Liveness probe. It is unauthenticated, so it reports nothing about the
  // deployment, and it does not touch the (lazily built) index.
  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({ status: "ok" });
  });

  const actor = config.actor ?? "agent";
  // Fail at start, not at the first request (buildServer would refuse then).
  if (
    resolveProfile(config.profile).mode === "write_only" &&
    !config.clientId &&
    // Without the folder its sections go under its trust space's name
    // (server.ts); the editor backend files them under it anyway.
    config.stateDir === undefined
  ) {
    throw new Error(
      "a write-only endpoint requires TAFLUX_CLIENT_ID: refusing to start an " +
        "anonymous blind writer.",
    );
  }
  const signIn = signInFor(config, actor);
  if (config.oidcRuntime && config.devLogin) {
    throw new Error("Dev-Login and OIDC together: refusing to start");
  }
  // Fail-closed, as in server.ts (readSinglePerson): one answer to «who is
  // it». At an agent endpoint the agent acts on her behalf (ADR 0051).
  if (
    config.singlePerson &&
    (config.oidcRuntime || config.devLogin || config.agentTokens)
  ) {
    throw new Error(
      "Single-person mode beside another sign-in: refusing to start",
    );
  }
  if (config.oidcRuntime && actor !== "human") {
    throw new Error("OIDC sign-in pages are for the editor backend only");
  }
  if (config.agentTokens && (actor !== "agent" || config.devLogin)) {
    throw new Error(
      "IdP tokens are for agent endpoints, and never beside Dev-Login",
    );
  }
  // A known person, or the write-only endpoint (ADR 0051; server.ts,
  // assertKnownPerson). Checked here as well, so no caller starts an
  // endpoint without a person by leaving the sign-in out. Fail-closed.
  if (!signIn && resolveProfile(config.profile).mode !== "write_only") {
    throw new Error(
      "an HTTP endpoint needs a known person (sign-in or single-person " +
        "mode); only a write-only endpoint runs without one (ADR 0051). " +
        "Refusing to start.",
    );
  }
  if (config.oidcRuntime) registerOidcRoutes(app, config.oidcRuntime);
  else if (config.singlePerson) {
    registerSinglePersonRoutes(app, config.singlePerson);
  } else if (config.devLogin) {
    registerDevLoginRoutes(app, config.devLogin, actor);
  } else registerNoSignInRoutes(app);

  // Each MCP session gets its own server and transport, keyed by session id.
  // With sign-in the session also belongs to one person (docs/entwurf/anmeldung.md
  // §2): `holder` carries her, refreshed on every request so changed groups
  // apply at once, and a request of another person on the same session is
  // refused.
  interface Session {
    transport: StreamableHTTPServerTransport;
    holder: { person: Person | undefined };
  }
  const sessions = new Map<string, Session>();

  /**
   * Who asks, from the request: the person, `undefined` without sign-in
   * (only at the write-only endpoint, ADR 0051), or
   * `null` when sign-in is on and the request is not signed in. A list of
   * persons that cannot be read counts as not signed in (fail-closed).
   */
  const whoAsks = async (req: Request): Promise<Person | null | undefined> => {
    if (!signIn) return undefined;
    try {
      return await signIn(req);
    } catch {
      return null;
    }
  };
  if (config.protectedResource) {
    registerProtectedResource(app, config.protectedResource);
  }
  const refuseUnsigned = (res: Response): void => {
    if (actor === "agent") {
      res.set("WWW-Authenticate", challengeFor(config.protectedResource));
    }
    res.status(401).json({ error: "not signed in" });
  };

  app.post("/mcp", async (req: Request, res: Response) => {
    const person = await whoAsks(req);
    if (person === null) return refuseUnsigned(res);
    const sessionId = req.header("mcp-session-id");
    let session = sessionId ? sessions.get(sessionId) : undefined;
    if (session && person && session.holder.person?.id !== person.id) {
      res
        .status(403)
        .json({ error: "this MCP session belongs to another person" });
      return;
    }
    if (session) {
      session.holder.person = person;
    } else {
      const holder = { person };
      const transport: StreamableHTTPServerTransport =
        new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (id: string) => {
            sessions.set(id, { transport, holder });
          },
        });
      transport.onclose = () => {
        if (transport.sessionId) sessions.delete(transport.sessionId);
      };
      session = { transport, holder };
      const server = buildServer({
        bundleRoot: config.bundleRoot,
        author: config.author,
        actor,
        ...(config.trustSpace ? { trustSpace: config.trustSpace } : {}),
        ...(config.profile ? { profile: config.profile } : {}),
        ...(config.clientId ? { clientId: config.clientId } : {}),
        ...(config.inboxDir ? { inboxDir: config.inboxDir } : {}),
        ...(config.stateDir ? { stateDir: config.stateDir } : {}),
        ...(config.editorBaseUrl
          ? { editorBaseUrl: config.editorBaseUrl }
          : {}),
        ...(signIn ? { currentPerson: () => holder.person } : {}),
        ...(config.oidcRuntime ? { signInActivity: config.oidcRuntime } : {}),
      });
      await server.connect(transport);
    }
    await session.transport.handleRequest(req, res, req.body);
  });

  // GET opens the streaming channel, DELETE ends the session.
  const bySession = async (req: Request, res: Response) => {
    const person = await whoAsks(req);
    if (person === null) return refuseUnsigned(res);
    const sessionId = req.header("mcp-session-id");
    const session = sessionId ? sessions.get(sessionId) : undefined;
    if (!session) {
      res.status(400).json({ error: "unknown or missing mcp-session-id" });
      return;
    }
    if (person && session.holder.person?.id !== person.id) {
      res
        .status(403)
        .json({ error: "this MCP session belongs to another person" });
      return;
    }
    await session.transport.handleRequest(req, res);
  };

  app.get("/mcp", bySession);
  app.delete("/mcp", bySession);

  registerClassifyRoute(app, config);
  registerInboxRoute(app, config);

  return app;
}

/**
 * `POST /classify`: the classification lookup as a language-neutral HTTP
 * endpoint (§Der classify-Endpunkt), so any gate in front of an agent can use
 * it.
 *
 * - Git-free: it reads only the index, fast enough for every request.
 * - Fail-closed: malformed input or a failing index yields the most closed
 *   space.
 *
 * It always queries the most closed index, because a filtered index cannot
 * see secret sections and would wrongly answer `public`. The answer contains
 * only a level and a space name.
 */
export function registerClassifyRoute(
  app: express.Express,
  config: HttpServerConfig,
): void {
  if (config.stateDir !== undefined) {
    // Without the folder (Schritt 11): no policy, no closed index, not
    // even the name of the most closed space. Not answered here; a gate
    // asks the local endpoint, and a failed call means the most closed
    // space (betriebshandbuch §4a).
    app.post("/classify", (_req: Request, res: Response) => {
      res.status(503).json({
        error: "classify is answered at the endpoint of the most closed trust space",
      });
    });
    return;
  }
  const fs = new BundleFileSystem(config.bundleRoot);
  // The same index service as the MCP servers of this process (the wiring
  // is shared per repository and space, indexer/wiring.ts).
  const indexer = resolveIndexWiring({
    rootPath: fs.rootPath,
    spaceName: config.trustSpace,
    embedder: buildEmbedder(),
    audit: new FileAuditLog(config.bundleRoot),
    writeOnly: resolveProfile(config.profile).mode === "write_only",
  }).service;
  let policyPromise: Promise<TrustSpacePolicy> | undefined;

  // Parses raw text itself so that every malformed body still gets a JSON
  // answer (the closed space) rather than an HTML error page.
  app.post(
    "/classify",
    express.text({ type: "*/*", limit: "1mb" }),
    async (req: Request, res: Response) => {
      let policy: TrustSpacePolicy;
      try {
        policyPromise ??= loadTrustSpaces(fs);
        policy = await policyPromise;
      } catch {
        policyPromise = undefined;
        // Without a policy there is no space name to answer with.
        res.status(503).json({ error: "trust space policy unavailable" });
        return;
      }
      const closedName = mostClosedSpace(policy).name;
      const closed = {
        classification: "secret",
        space: closedName,
        fail_closed: true,
      };

      const request = parseClassifyRequest(req.body);
      if (!request) {
        res.json(closed);
        return;
      }
      const { text, ids } = request;

      try {
        // The closed database is asked at the index service; no endpoint
        // builds a closed index for this.
        const answer = await indexer.classify({
          ...(text !== undefined ? { text } : {}),
          ...(ids?.length ? { section_ids: ids } : {}),
        });
        res.json(answer ?? closed);
      } catch {
        res.json(closed);
      }
    },
  );
}

/** The text and/or section ids of a classify request, or null if unusable. */
function parseClassifyRequest(
  rawBody: unknown,
): { text: string | undefined; ids: string[] | undefined } | null {
  let body: unknown;
  try {
    body = typeof rawBody === "string" ? JSON.parse(rawBody) : rawBody;
  } catch {
    return null;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const fields = body as Record<string, unknown>;
  const text = typeof fields.text === "string" ? fields.text : undefined;
  const ids = Array.isArray(fields.section_ids)
    ? (fields.section_ids as unknown[]).filter(
        (v): v is string => typeof v === "string",
      )
    : undefined;
  if (text === undefined && (ids === undefined || ids.length === 0)) {
    return null;
  }
  return { text, ids };
}

/**
 * Opens the port. Resolves once it is really open; rejects when it is
 * taken or refused, so the caller says so instead of «listening».
 */
export function startHttpServer(config: HttpServerConfig): Promise<{
  close: () => void;
}> {
  const app = createHttpApp(config);
  const port = config.port ?? 8848;
  return new Promise((resolve, reject) => {
    const httpServer = app.listen(port);
    httpServer.once("listening", () =>
      resolve({ close: () => httpServer.close() }),
    );
    httpServer.once("error", (err: NodeJS.ErrnoException) => {
      reject(
        err.code === "EADDRINUSE"
          ? new Error(
              `port ${port} is already in use (another taflux, or the ` +
                `compose setup?); find it with: lsof -nP -iTCP:${port} -sTCP:LISTEN`,
            )
          : err,
      );
    });
  });
}

/**
 * How an endpoint learns who asks, per request (docs/entwurf/anmeldung.md#tfx-37b2266):
 * the editor backend (`human`) only from its cookie, an agent endpoint only
 * from a `Bearer` token. The kind of sign-in decides the actor, never a
 * value the client sends (ADR 0011, point 4). Undefined: no sign-in.
 */
function signInFor(
  config: HttpServerConfig,
  actor: Actor,
): ((req: Request) => Promise<Person | null>) | undefined {
  const single = config.singlePerson;
  if (single) return () => Promise.resolve(single);
  const oidc = config.oidcRuntime;
  if (oidc) return (req) => oidc.personFor(req);
  const tokens = config.agentTokens;
  if (tokens) {
    return (req) => tokens.personFor(bearerToken(req.header("authorization")));
  }
  const dev = config.devLogin;
  if (!dev) return undefined;
  return (req) =>
    personForToken(
      dev,
      actor === "human"
        ? cookieValue(req.header("cookie"), DEV_COOKIE)
        : bearerToken(req.header("authorization")),
    );
}

/**
 * The OIDC routes: `/auth/me` answers who is signed in; everything else
 * under `/auth` (sign-in, callback from the identity provider, sign-out)
 * is better-auth's (docs/entwurf/anmeldung.md#tfx-1865a61). No JSON parser here: better-auth
 * reads the request body itself.
 */
function registerOidcRoutes(app: express.Express, oidc: OidcRuntime): void {
  app.get("/auth/me", async (req: Request, res: Response) => {
    let person: Person | null = null;
    try {
      person = await oidc.personFor(req);
    } catch {
      person = null;
    }
    if (!person) {
      res.status(401).json({ mode: "oidc" });
      return;
    }
    res.json({
      mode: "oidc",
      person: { id: person.id, name: person.name, groups: person.groups },
    });
  });
  // Sign-out in taflux and at the IdP (RP-Initiated Logout). Before, only
  // better-auth's /auth/sign-out: the IdP sign-in stayed open, and the
  // next «Sign in» went through without a password. JSON only, so another
  // site cannot send it from a plain form (no CORS preflight there).
  app.post("/auth/end-session", (req: Request, res: Response) => {
    if (!(req.header("content-type") ?? "").startsWith("application/json")) {
      res.status(415).json({ error: "application/json expected" });
      return;
    }
    oidc
      .endSession(req)
      .then(({ url, setCookies }) => {
        if (setCookies.length > 0) res.setHeader("set-cookie", setCookies);
        res.json({ url });
      })
      .catch(() => {
        if (!res.headersSent)
          res.status(500).json({ error: "sign-out failed" });
      });
  });
  // Express 5 needs a name for the wildcard; a bare `/auth/*` matches
  // nothing there, and every sign-in route of better-auth would answer 404.
  app.all("/auth/*splat", (req: Request, res: Response) => {
    oidc.handler(req, res).catch(() => {
      if (!res.headersSent) res.status(500).json({ error: "sign-in failed" });
    });
  });
}

/**
 * Single-person mode (ADR 0016): `/auth/me` names the configured person.
 * There is no sign-in and no sign-out: she is set in the server's
 * environment, and the editor says so instead of offering «Sign out».
 */
function registerSinglePersonRoutes(
  app: express.Express,
  person: Person,
): void {
  app.get("/auth/me", (_req: Request, res: Response) => {
    res.json({
      mode: "single",
      person: { id: person.id, name: person.name, groups: person.groups },
    });
  });
}

/**
 * Without a person: only the write-only endpoint (ADR 0051), which no
 * editor talks to. Kept so `/auth/me` answers there rather than 404.
 */
function registerNoSignInRoutes(app: express.Express): void {
  app.get("/auth/me", (_req: Request, res: Response) => {
    res.json({ mode: "none" });
  });
}

/**
 * The Dev-Login routes. Only the editor backend (`human`) hands out a
 * cookie; an agent endpoint answers `/auth/me` for its bearer token, so a
 * client can check its token.
 */
function registerDevLoginRoutes(
  app: express.Express,
  dev: DevLoginConfig,
  actor: Actor,
): void {
  app.use("/auth", express.json({ limit: "16kb" }));
  const tokenOf = (req: Request): string | undefined =>
    actor === "human"
      ? cookieValue(req.header("cookie"), DEV_COOKIE)
      : bearerToken(req.header("authorization"));
  const publicPerson = (p: Person) => ({
    id: p.id,
    name: p.name,
    groups: p.groups,
  });

  app.get("/auth/me", async (req: Request, res: Response) => {
    let person: Person | null = null;
    try {
      person = await personForToken(dev, tokenOf(req));
    } catch {
      person = null;
    }
    if (!person) {
      res.status(401).json({ mode: "dev" });
      return;
    }
    res.json({ mode: "dev", person: publicPerson(person) });
  });
  if (actor !== "human") return;

  app.get("/auth/dev/people", async (_req: Request, res: Response) => {
    try {
      const people = await loadPeople(dev.peopleFile);
      res.json({ people: people.map(publicPerson) });
    } catch {
      res.status(503).json({ error: "the list of persons cannot be read" });
    }
  });

  app.post("/auth/dev/login", async (req: Request, res: Response) => {
    const id = (req.body as { id?: unknown } | undefined)?.id;
    let people: Person[];
    try {
      people = await loadPeople(dev.peopleFile);
    } catch {
      res.status(503).json({ error: "the list of persons cannot be read" });
      return;
    }
    const person = people.find((p) => p.id === id);
    if (!person) {
      res.status(404).json({ error: "no such person" });
      return;
    }
    res.set(
      "Set-Cookie",
      devCookie(
        req,
        signDevToken(dev.secret, person.id),
        DEV_TOKEN_TTL_SECONDS,
      ),
    );
    res.json({ mode: "dev", person: publicPerson(person) });
  });

  app.post("/auth/logout", (req: Request, res: Response) => {
    res.set("Set-Cookie", devCookie(req, "", 0));
    res.json({ mode: "dev" });
  });
}

/**
 * HttpOnly, so no script reads it; SameSite=Lax, so another site cannot
 * send it along with a POST. `Secure` when the request came over HTTPS
 * (directly or through rpxy), not on plain local HTTP, where the browser
 * would drop it.
 */
function devCookie(req: Request, value: string, maxAge: number): string {
  const https =
    req.secure || req.header("x-forwarded-proto")?.split(",")[0] === "https";
  return (
    `${DEV_COOKIE}=${encodeURIComponent(value)}; HttpOnly; SameSite=Lax; ` +
    `Path=/; Max-Age=${maxAge}` +
    (https ? "; Secure" : "")
  );
}

/**
 * `POST /inbox/remove` (Schritt 8, Entscheid 23 as changed): the index
 * service, from inside, asks this endpoint to
 * remove a file of its inbox repository that the editor backend has taken
 * into the main repository. The endpoint commits the removal in its own
 * repository; nobody inside runs git there.
 *
 * Only with TAFLUX_INBOX_DIR, and then only with TAFLUX_INBOX_TOKEN (start
 * refused without). The answer is a status and one word, nothing more.
 */
export function registerInboxRoute(
  app: express.Express,
  config: HttpServerConfig,
): void {
  if (!config.inboxDir) return;
  const token = config.inboxToken ?? "";
  if (token.length < 16) {
    throw new Error(
      "TAFLUX_INBOX_DIR needs TAFLUX_INBOX_TOKEN (at least 16 characters): " +
        "the index service shows it to remove taken-over files. Refusing to start.",
    );
  }
  const indexServiceMay = bearerMatcher(token);
  // Removing touches only the inbox repository itself, never metadata.
  const repo = openInboxRepo(config.inboxDir, new EmptyFileSystem());
  registerTransferRoutes(app, config, indexServiceMay);
  app.post(
    "/inbox/remove",
    express.json({ limit: "4kb" }),
    async (req: Request, res: Response) => {
      if (!indexServiceMay(req.get("authorization"))) {
        res.status(401).json({ outcome: "unauthorized" });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const { path, blob, main_commit } = body;
      if (
        typeof path !== "string" ||
        typeof blob !== "string" ||
        typeof main_commit !== "string"
      ) {
        res.status(400).json({ outcome: "bad_request" });
        return;
      }
      try {
        const outcome = await removeFromInbox(
          repo,
          path,
          blob,
          main_commit,
          config.author,
        );
        res.status(200).json({ outcome });
      } catch (err) {
        if (err instanceof InboxRequestError) {
          res.status(400).json({ outcome: "bad_request" });
          return;
        }
        res.status(500).json({ outcome: "failed" });
      }
    },
  );
}

/**
 * The two routes through which the inside fetches from a cloud endpoint on
 * a host of its own (ADR 0083); the firewall allows only connections
 * opened from inside.
 *
 *  - `GET /inbox/bundle?have=<commit>`: the new commits of the inbox as a
 *    `git bundle`, for the editor backend, with TAFLUX_INBOX_FETCH_TOKEN.
 *    Off without that token (the inbox is then read from a shared folder).
 *    A token of its own: whoever holds it reads the inbox but cannot remove
 *    files from it.
 *  - `GET /counts/requests?after=<byte>`: whole lines of the request log,
 *    for the index service, with the token it shows to remove files.
 *
 * The answers say nothing beyond what was asked: a status, the bundle, or
 * the lines.
 */
function registerTransferRoutes(
  app: express.Express,
  config: HttpServerConfig,
  indexServiceMay: (authorization: string | undefined) => boolean,
): void {
  // biome-ignore lint/style/noNonNullAssertion: called only in the branch of the inbox, where config.inboxDir is set.
  const inboxDir = config.inboxDir!;
  if (config.inboxFetchToken !== undefined) {
    const editorMay = bearerMatcher(
      requireToken(config.inboxFetchToken, "TAFLUX_INBOX_FETCH_TOKEN", "GET /inbox/bundle"),
    );
    app.get("/inbox/bundle", async (req: Request, res: Response) => {
      if (!editorMay(req.get("authorization"))) {
        res.status(401).end();
        return;
      }
      const have = typeof req.query.have === "string" ? req.query.have : undefined;
      try {
        const got = await inboxBundle(inboxDir, have);
        if (got.status !== 200) {
          if (got.status === 413) {
            console.error(`taflux: inbox bundle of ${got.bytes} bytes refused (limit ${BUNDLE_MAX_BYTES})`);
          }
          res.status(got.status).end();
          return;
        }
        res.status(200).type("application/octet-stream");
        const stream = createReadStream(got.file);
        const done = () => void got.cleanup();
        res.on("close", done);
        stream.on("error", () => {
          res.destroy();
        });
        stream.pipe(res);
      } catch {
        res.status(500).end();
      }
    });
  }
  const requestFile = join(config.bundleRoot, AUDIT_DIR, COUNT_REQUESTS_FILE);
  app.get("/counts/requests", async (req: Request, res: Response) => {
    if (!indexServiceMay(req.get("authorization"))) {
      res.status(401).end();
      return;
    }
    const after = Number(req.query.after ?? "0");
    if (!Number.isInteger(after) || after < 0) {
      res.status(400).end();
      return;
    }
    try {
      res.status(200).json(await readRequestChunk(requestFile, after));
    } catch {
      res.status(500).end();
    }
  });
}
