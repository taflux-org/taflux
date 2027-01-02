#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import type { Actor, FileSystemPort, GitAuthor, GitPort, Person, TrustSpace } from "@taflux/knowledge-store";
import { isFilteringSpace, parseTrustSpaces, resolveTrustSpace, TRUST_SPACES_PATH } from "@taflux/knowledge-store";
import { agentInstructions } from "./agent-instructions.js";
import { wantsShortData } from "./answer-data.js";
import { currentAttribution } from "./attribution.js";
import { FileAuditLog, FilePersonAuditLog } from "./audit.js";
import { type AgentTokenConfig, createAgentTokenVerifier, issuerOf } from "./auth/agent-tokens.js";
import type { DevLoginConfig } from "./auth/dev-login.js";
import { authorFor } from "./auth/git-author.js";
import type { OidcConfig } from "./auth/oidc.js";
import { type ProtectedResource, readProtectedResource, withIdpIssuer } from "./auth/protected-resource.js";
import {
  assertDeliveryLogFolder,
  type DeliveryLogPort,
  type DeliveryLogSettings,
  FileDeliveryLog,
  readDeliveryLogSettings,
} from "./delivery-log.js";
import { CatalogDirectory, type Directory, registerDirectory } from "./directory.js";
import { BundleFileSystem } from "./fs-adapter.js";
import { SystemGit } from "./git-adapter.js";
import { gitMaintenanceAt, startGitMaintenance } from "./git-maintenance.js";
import {
  assertCloudAccessMatches,
  assertInboxEndpointStart,
  DbMetaFileSystem,
  EmptyFileSystem,
  inboxEndpointSpace,
} from "./inbox/cloud-endpoint.js";
import { type InboxRepo, openInboxRepo } from "./inbox/inbox-repo.js";
import { InboxTakeover, inboxPollSeconds, inboxSourcesFromEnv } from "./inbox/takeover.js";
import { resolveIndexWiring } from "./indexer/wiring.js";
import { operationalNoticesFor } from "./operational-notices.js";
import { assertEmbedderAllowed, buildEmbedder } from "./operations.js";
import { reviewCycleSettings, startReviewCycle } from "./review-cycle.js";
import { FileSuggestionLog } from "./suggester/log.js";
import { type EndpointProfile, resolveProfile } from "./tool-registry.js";
import type { SignInActivityPort, ToolContext } from "./tools/context.js";
import { makeSpaceIndexes, registerTools } from "./tools.js";

import { SERVER_VERSION } from "./version.js";
import { writeLockFor } from "./write-lock.js";

const SERVER_NAME = "taflux";

export interface Config {
  /**
   * The knowledge base. For the endpoint of a filtering space without the
   * folder (Schritt 11) the same as `stateDir`: logs and locks go there,
   * nothing is read from it.
   */
  bundleRoot: string;
  /**
   * TAFLUX_STATE_DIR: set, this is the endpoint of a filtering space
   * without the folder of the knowledge base (Schritt 11;
   * docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-68df271). Needs `inboxDir`.
   */
  stateDir?: string;
  author: GitAuthor;
  /** Defaults to "agent"; the editor backend constructs with "human". */
  actor?: Actor;
  /**
   * The signed-in person of this MCP session, read anew for every tool call
   * (http.ts refreshes it from the verified cookie or token of each
   * request). Required, except at a write-only endpoint (ADR 0051;
   * buildServer refuses otherwise).
   */
  currentPerson?: () => Person | undefined;
  /**
   * When each person last signed in (http.ts, from the sign-in database);
   * for the list of areas without a sign-in (ADR 0078).
   */
  signInActivity?: SignInActivityPort;
  /**
   * The trust space this endpoint serves, by name from
   * `schema/trust-spaces.md`. Like the actor it is fixed at startup, never
   * chosen by the client. Absent or unknown means the most closed space.
   */
  trustSpace?: string;
  /**
   * The capability profile: "read-write" (default), "read-only" or
   * "write-only". It filters the one shared tool registry.
   */
  profile?: string;
  /**
   * The write-only endpoint's client id (`TAFLUX_CLIENT_ID`); required under
   * write_only and ignored otherwise. Fixed at startup so callers cannot forge
   * who wrote.
   */
  clientId?: string;
  /**
   * Prefix for the app-generated quarantine editor URL (§3.3). From
   * TAFLUX_EDITOR_BASE_URL; absent yields a host-less relative path.
   */
  editorBaseUrl?: string;
  /** The data of an answer leaves out what its text says (ADR 0136, `TAFLUX_ANSWER_DATA`). Never for the editor. */
  shortData?: boolean;
  /**
   * The inbox repository of a filtering trust space (TAFLUX_INBOX_DIR,
   * Schritt 8). Set, `create_section` writes there.
   */
  inboxDir?: string;
  /**
   * The key the index service shows at POST /inbox/remove and
   * GET /counts/requests (TAFLUX_INBOX_TOKEN).
   */
  inboxToken?: string;
  /**
   * The key the editor backend shows at GET /inbox/bundle
   * (TAFLUX_INBOX_FETCH_TOKEN, ADR 0083). Without it the route is off: the
   * inbox is then read from a shared folder.
   */
  inboxFetchToken?: string;
  /**
   * Sign-in by Dev-Login (`TAFLUX_DEV_LOGIN=1`), only over HTTP. Absent: no
   * sign-in, the actor asks (docs/graveyard/entwurf/anmeldung.md#tfx-1865a61).
   */
  devLogin?: DevLoginConfig;
  /**
   * Single-person mode (`TAFLUX_SINGLE_PERSON_*`, ADR 0016): this person is
   * signed in at the editor backend, always; at an agent endpoint and over
   * stdio the agent acts on her behalf (ADR 0051).
   */
  singlePerson?: Person;
  /**
   * Sign-in at the customer's identity provider (`TAFLUX_AUTH=oidc`), for
   * the editor backend only, over HTTP.
   */
  oidc?: OidcConfig;
  /**
   * Tokens of the IdP at an agent endpoint (`TAFLUX_AUTH=oidc` there;
   * auth/agent-tokens.ts).
   */
  agentTokens?: AgentTokenConfig;
  /**
   * Where an MCP app gets a token for this agent endpoint (RFC 9728;
   * docs/graveyard/entwurf/anmeldung.md, Block 6): `TAFLUX_PUBLIC_URL` and
   * `TAFLUX_AUTH_SERVERS`. Absent: the 401 names no sign-in server.
   */
  protectedResource?: ProtectedResource;
  /** `TAFLUX_DELIVERY_LOG_*` (ADR 0113), as read; `main` opens it as `deliveryLog`. */
  deliveryLogSettings?: DeliveryLogSettings;
  /** The encrypted log of the sections an agent received, one per process. */
  deliveryLog?: DeliveryLogPort;
}

/**
 * How old the groups in an editor session may be, in seconds
 * (`TAFLUX_OIDC_GROUPS_MAX_AGE_SECONDS`). Only shorter than the 10 minutes
 * of ADR 0011, never longer: for trying out the renewal at an IdP without
 * waiting 10 minutes. Unset: 10 minutes.
 */
function groupsMaxAge(raw: string): { groupsMaxAgeMs?: number } {
  if (raw === "") return {};
  const s = Number(raw);
  if (!Number.isInteger(s) || s < 0 || s > 600) {
    throw new Error(
      `TAFLUX_OIDC_GROUPS_MAX_AGE_SECONDS must be a whole number 0–600 ` +
        `(at most the 10 minutes of ADR 0011), not "${raw}"`,
    );
  }
  return { groupsMaxAgeMs: s * 1000 };
}

/** The sign-in the environment asks for (docs/graveyard/entwurf/anmeldung.md#tfx-1865a61). */
export type SignInConfig =
  | { kind: "single"; person: Person }
  | ({ kind: "dev" } & DevLoginConfig)
  | ({ kind: "oidc" } & OidcConfig)
  | ({ kind: "oidc-agent" } & AgentTokenConfig);

/**
 * Which sign-in the environment asks for. Refuses the combinations that
 * must not run: Dev-Login next to a real identity provider (a person could
 * pick herself into any group), and an incomplete configuration (rather
 * than running without sign-in, silently).
 */
export function readSignIn(env: NodeJS.ProcessEnv, actor: Actor = "human"): SignInConfig | undefined {
  const get = (k: string): string => (env[k] ?? "").trim();
  const dev = get("TAFLUX_DEV_LOGIN");
  const auth = get("TAFLUX_AUTH");
  const single = readSinglePerson(env, dev === "1" || auth !== "");
  if (single) return single;
  if (dev !== "" && dev !== "1" && dev !== "0") {
    throw new Error(`TAFLUX_DEV_LOGIN must be 1 or 0, not "${dev}"`);
  }
  if (auth !== "" && auth !== "oidc") {
    throw new Error(`TAFLUX_AUTH must be "oidc" or unset, not "${auth}"`);
  }
  if (dev === "1" && auth === "oidc") {
    throw new Error(
      "TAFLUX_DEV_LOGIN=1 and TAFLUX_AUTH=oidc together: refusing to start. " +
        "Dev-Login lets anyone pick any person; it must never run beside a " +
        "real identity provider.",
    );
  }
  if (auth === "oidc" && actor === "agent") {
    // An agent endpoint only checks the tokens apps bring (auth/
    // agent-tokens.ts): it needs the IdP and its own public address, no
    // client, secret or database of its own.
    const missing = ["TAFLUX_OIDC_DISCOVERY_URL", "TAFLUX_PUBLIC_URL"].filter((k) => get(k) === "");
    if (missing.length) {
      throw new Error(
        `TAFLUX_AUTH=oidc at an agent endpoint needs ${missing.join(", ")}. ` +
          `Refusing to start rather than run without sign-in.`,
      );
    }
    const discoveryUrl = get("TAFLUX_OIDC_DISCOVERY_URL");
    if (!/\/\.well-known\/openid-configuration\/?$/.test(discoveryUrl)) {
      throw new Error(
        "TAFLUX_OIDC_DISCOVERY_URL must end in " + "/.well-known/openid-configuration (the issuer is read from it).",
      );
    }
    // Not supported (ADR 0012). Refuse rather than ignore it, so an
    // operator does not believe the apps on the list are let in.
    if (get("TAFLUX_OIDC_ACCEPTED_AUDIENCES") !== "") {
      throw new Error(
        "TAFLUX_OIDC_ACCEPTED_AUDIENCES no longer exists: the IdP must put " +
          "this endpoint (<TAFLUX_PUBLIC_URL>/mcp) into the token's aud " +
          "(Keycloak: audience mapper; Rauthy: default_aud). See ADR 0012.",
      );
    }
    return {
      kind: "oidc-agent",
      discoveryUrl,
      audience: `${get("TAFLUX_PUBLIC_URL").replace(/\/+$/, "")}/mcp`,
      groupsClaim: get("TAFLUX_OIDC_GROUPS_CLAIM") || "groups",
    };
  }
  if (auth === "oidc") {
    const missing = ["TAFLUX_OIDC_DISCOVERY_URL", "TAFLUX_OIDC_CLIENT_ID", "TAFLUX_PUBLIC_URL"].filter(
      (k) => get(k) === "",
    );
    const secret = env.TAFLUX_AUTH_SECRET ?? "";
    if (secret.length < 32) missing.push("TAFLUX_AUTH_SECRET (32+ characters)");
    // PostgreSQL only. A configuration with TAFLUX_STATE_DIR alone refuses
    // to start and says what to set instead.
    const dbUrl = get("TAFLUX_AUTH_DB_URL");
    if (dbUrl === "") {
      missing.push(
        get("TAFLUX_STATE_DIR") !== ""
          ? "TAFLUX_AUTH_DB_URL (TAFLUX_STATE_DIR no longer holds a " +
              "sign-in database: SQLite is gone since 2026-11-20)"
          : "TAFLUX_AUTH_DB_URL",
      );
    }
    if (missing.length) {
      throw new Error(
        `TAFLUX_AUTH=oidc needs ${missing.join(", ")}. Refusing to start rather than run without sign-in.`,
      );
    }
    const list = (k: string): string[] =>
      get(k)
        .split(/[\s,]+/)
        .filter((x) => x !== "");
    const clientSecret = get("TAFLUX_OIDC_CLIENT_SECRET");
    return {
      kind: "oidc",
      discoveryUrl: get("TAFLUX_OIDC_DISCOVERY_URL"),
      clientId: get("TAFLUX_OIDC_CLIENT_ID"),
      ...(clientSecret ? { clientSecret } : {}),
      scopes: list("TAFLUX_OIDC_SCOPES").length ? list("TAFLUX_OIDC_SCOPES") : ["openid", "profile", "email"],
      groupsClaim: get("TAFLUX_OIDC_GROUPS_CLAIM") || "groups",
      publicUrl: get("TAFLUX_PUBLIC_URL").replace(/\/+$/, ""),
      ...groupsMaxAge(get("TAFLUX_OIDC_GROUPS_MAX_AGE_SECONDS")),
      trustedOrigins: list("TAFLUX_TRUSTED_ORIGINS"),
      secret,
      // The sign-in data never goes into the knowledge repository (git) nor
      // into a trust space's database (docs/graveyard/entwurf/anmeldung.md#tfx-a635a63).
      database: { kind: "postgres", url: dbUrl },
    };
  }
  if (dev !== "1") return undefined;
  const secret = env.TAFLUX_DEV_SECRET ?? "";
  const peopleFile = get("TAFLUX_DEV_PEOPLE");
  if (secret.length < 32) {
    throw new Error(
      "TAFLUX_DEV_LOGIN=1 needs TAFLUX_DEV_SECRET with at least 32 " + "characters, the same for every endpoint.",
    );
  }
  if (peopleFile === "") {
    throw new Error(
      "TAFLUX_DEV_LOGIN=1 needs TAFLUX_DEV_PEOPLE, the path of the list of " +
        "persons (e.g. docker/dev/personen.yaml).",
    );
  }
  return { kind: "dev", secret, peopleFile };
}

/**
 * Single-person mode (ADR 0016): one person runs taflux
 * for herself, without an identity provider. Whoever starts the server
 * names her in its environment; the editor backend takes her as signed in
 * on every request. Without it she could not confirm anything (ADR 0014),
 * and nothing would ever reach a filtering space.
 *
 * Not the `operator` that was removed with ADR 0014: that one any person at
 * the editor could set at run time, with a tool. This one stands in the
 * server's configuration; no tool reads or changes it.
 *
 * At an agent endpoint (and over stdio) the agent acts on her behalf,
 * with her reader groups and at most her roles, and never confirms
 * (ADR 0051, docs/adr/0051-immer-eine-bekannte-person.md; why a fixed
 * person at an endpoint any local program can reach is acceptable is
 * there too).
 *
 * Refused (fail-closed, the server does not start):
 *  - beside Dev-Login or an identity provider: two answers to «who is it»;
 *  - with an id, a name or groups missing or malformed: a half
 *    configuration must not run as someone else or as nobody.
 * Unset (no TAFLUX_SINGLE_PERSON_* at all): undefined.
 */
function readSinglePerson(env: NodeJS.ProcessEnv, otherSignIn: boolean): SignInConfig | undefined {
  const get = (k: string): string => (env[k] ?? "").trim();
  const keys = ["TAFLUX_SINGLE_PERSON_ID", "TAFLUX_SINGLE_PERSON_NAME", "TAFLUX_SINGLE_PERSON_GROUPS"];
  if (keys.every((k) => get(k) === "")) return undefined;
  if (otherSignIn) {
    throw new Error(
      "TAFLUX_SINGLE_PERSON_* together with TAFLUX_DEV_LOGIN or " +
        "TAFLUX_AUTH: refusing to start. Single-person mode is for one " +
        "person without an identity provider (ADR 0016).",
    );
  }
  const missing = keys.filter((k) => get(k) === "");
  if (missing.length) {
    throw new Error(`Single-person mode needs ${missing.join(", ")}. Refusing to start rather than run as nobody.`);
  }
  const id = get("TAFLUX_SINGLE_PERSON_ID");
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id)) {
    throw new Error(
      `TAFLUX_SINGLE_PERSON_ID "${id}": only lowercase letters, digits, ` +
        `".", "_" and "-", starting with a letter or digit (it becomes ` +
        `human:${id} in every confirmation).`,
    );
  }
  const groups = get("TAFLUX_SINGLE_PERSON_GROUPS")
    .split(/[\s,]+/)
    .filter((g) => g !== "");
  return {
    kind: "single",
    person: { id, name: get("TAFLUX_SINGLE_PERSON_NAME"), groups },
  };
}

/**
 * taflux runs only with a known person (ADR 0051,
 * docs/adr/0051-immer-eine-bekannte-person.md): signed in (OIDC, Dev-Login)
 * or in single-person mode. Fail-closed, the server does not start:
 *  - without any of them: without a person no roles apply, so whoever
 *    reached the port could change, delete and restructure in every
 *    bundle, and no change would name a person;
 *  - over stdio with Dev-Login or an identity provider: stdio carries no
 *    cookie and no token. Dropping the setting silently would let an
 *    operator believe sign-in was on.
 * The one exception: the write-only endpoint (a program such as a
 * customer portal). It reads nothing, and everything it writes waits in
 * quarantine until a person releases it; the release names her.
 */
export function assertKnownPerson(
  signIn: SignInConfig | undefined,
  endpoint: { writeOnly: boolean; stdio: boolean },
): void {
  if (endpoint.stdio && (signIn?.kind === "dev" || signIn?.kind === "oidc" || signIn?.kind === "oidc-agent")) {
    throw new Error(
      "TAFLUX_DEV_LOGIN or TAFLUX_AUTH over stdio: stdio carries no sign-in. " +
        "Use TAFLUX_SINGLE_PERSON_ID, TAFLUX_SINGLE_PERSON_NAME and " +
        "TAFLUX_SINGLE_PERSON_GROUPS, or TAFLUX_TRANSPORT=http. Refusing to " +
        "start (ADR 0051).",
    );
  }
  if (signIn || endpoint.writeOnly) return;
  throw new Error(
    "taflux runs only with a known person (ADR 0051). Set one of: " +
      "TAFLUX_AUTH=oidc (sign-in at your identity provider), " +
      "TAFLUX_DEV_LOGIN=1 (development only), or TAFLUX_SINGLE_PERSON_ID, " +
      "TAFLUX_SINGLE_PERSON_NAME and TAFLUX_SINGLE_PERSON_GROUPS (one person, " +
      "for a demo or a test). Refusing to start.",
  );
}

/** Reads and validates the environment configuration (§6.1). */
export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const optional = (key: string): string | undefined => env[key]?.trim() || undefined;

  const bundleRoot = env.TAFLUX_BUNDLE_ROOT?.trim() || undefined;
  // The endpoint of a filtering space without the folder (Schritt 11):
  // recognised by its inbox repository; checked before anything else.
  const inboxDir = optional("TAFLUX_INBOX_DIR");
  const inboxMode = inboxDir !== undefined;
  const stateDir = optional("TAFLUX_STATE_DIR");
  if (inboxMode) {
    assertInboxEndpointStart({
      bundleRoot,
      inboxDir,
      stateDir,
      writeOnly: resolveProfile(optional("TAFLUX_PROFILE")).mode === "write_only",
      pgUrl: optional("TAFLUX_PG_URL"),
    });
  }
  const name = env.TAFLUX_GIT_AUTHOR_NAME;
  const email = env.TAFLUX_GIT_AUTHOR_EMAIL;
  const missing: string[] = [];
  if (!bundleRoot && !inboxMode) missing.push("TAFLUX_BUNDLE_ROOT");
  if (!name) missing.push("TAFLUX_GIT_AUTHOR_NAME");
  if (!email) missing.push("TAFLUX_GIT_AUTHOR_EMAIL");
  if (missing.length) {
    throw new Error(`missing required environment variables: ${missing.join(", ")}`);
  }
  const config: Config = {
    bundleRoot: (inboxMode ? stateDir : bundleRoot) as string,
    author: { name: name as string, email: email as string },
  };
  const trustSpace = optional("TAFLUX_TRUST_SPACE");
  if (trustSpace) config.trustSpace = trustSpace;
  const profile = optional("TAFLUX_PROFILE");
  if (profile) config.profile = profile;
  const clientId = optional("TAFLUX_CLIENT_ID");
  if (clientId) config.clientId = clientId;
  const editorBaseUrl = optional("TAFLUX_EDITOR_BASE_URL");
  if (editorBaseUrl) {
    // It goes into every answer as a link: a typing error would spoil all of them.
    if (!/^https?:\/\/[^\s()#?]+$/.test(editorBaseUrl)) {
      throw new Error(`TAFLUX_EDITOR_BASE_URL is not an http(s) address: ${editorBaseUrl}`);
    }
    config.editorBaseUrl = editorBaseUrl;
  }
  if (inboxDir) config.inboxDir = inboxDir;
  if (inboxMode && stateDir) config.stateDir = stateDir;
  const inboxToken = optional("TAFLUX_INBOX_TOKEN");
  if (inboxToken) config.inboxToken = inboxToken;
  const inboxFetchToken = optional("TAFLUX_INBOX_FETCH_TOKEN");
  if (inboxFetchToken) config.inboxFetchToken = inboxFetchToken;
  const actor = env.TAFLUX_ACTOR;
  if (actor === "human") config.actor = "human";
  else if (wantsShortData(env)) config.shortData = true;
  const signIn = readSignIn(env, config.actor ?? "agent");
  if (signIn?.kind === "single") config.singlePerson = signIn.person;
  if (signIn?.kind === "dev") {
    config.devLogin = { secret: signIn.secret, peopleFile: signIn.peopleFile };
  }
  if (signIn?.kind === "oidc") {
    const { kind: _kind, ...oidc } = signIn;
    config.oidc = oidc;
  }
  if (signIn?.kind === "oidc-agent") {
    const { kind: _kind, ...tokens } = signIn;
    config.agentTokens = tokens;
  }
  const resource = readProtectedResource(
    env,
    config.actor ?? "agent",
    signIn,
    signIn?.kind === "oidc-agent" ? [issuerOf(signIn.discoveryUrl)] : [],
  );
  if (resource) config.protectedResource = resource;
  const deliveryLogSettings = readDeliveryLogSettings(env);
  if (deliveryLogSettings) config.deliveryLogSettings = deliveryLogSettings;
  // After the checks of the sign-in settings themselves, so a half
  // configuration is named by what is missing in it.
  assertKnownPerson(signIn, {
    writeOnly: resolveProfile(config.profile).mode === "write_only",
    stdio: env.TAFLUX_TRANSPORT !== "http",
  });
  return config;
}

/**
 * Builds a configured McpServer. The caller attaches the transport, so the same
 * wiring serves stdio and Streamable HTTP (§6.1, §1).
 */
export function buildServer(config: Config): McpServer {
  const stateDir = config.stateDir;
  const folderless = stateDir !== undefined;
  if (folderless && !config.inboxDir) {
    throw new Error(
      "TAFLUX_STATE_DIR is for the endpoint of a filtering space with an " +
        "inbox repository (TAFLUX_INBOX_DIR). Refusing to start.",
    );
  }
  const writeOnlyProfile = resolveProfile(config.profile).mode === "write_only";
  // A server without a person only for the write-only endpoint (ADR 0051,
  // assertKnownPerson). Checked here as well, so no caller, a test
  // included, builds one by leaving the person out. Fail-closed.
  if (!config.currentPerson && !writeOnlyProfile) {
    throw new Error(
      "buildServer needs currentPerson: taflux runs only with a known " +
        "person; only a write-only endpoint runs without one (ADR 0051).",
    );
  }
  // Where logs, locks and the count requests go: the knowledge base, or
  // for the endpoint without it its state folder.
  const root = folderless ? new BundleFileSystem(stateDir).rootPath : new BundleFileSystem(config.bundleRoot).rootPath;
  // What the tools read: the knowledge base, or without it the metadata
  // in the database (read_write) or nothing at all (write_only).
  const fs: FileSystemPort = folderless
    ? folderlessMeta(writeOnlyProfile ? undefined : process.env.TAFLUX_PG_URL?.trim())
    : new BundleFileSystem(config.bundleRoot);
  const embedder = buildEmbedder(process.env, fs);
  // The one index service this endpoint uses (indexer/wiring.ts): in its own
  // container, in this process (most closed space only), or in a test.
  // Refuses to start without one: no endpoint builds an index of its own.
  const wiring = resolveIndexWiring({
    rootPath: root,
    spaceName: config.trustSpace,
    embedder,
    writeOnly: writeOnlyProfile,
    ...(folderless ? { forceFiltering: true } : {}),
  });
  const indexer = wiring.service;
  // Every commit is announced to the index service. Over HTTP it reads the
  // change about 2 s later; in this process the pass
  // runs while the write answers, and the next read waits for it
  // (ADR 0039).
  // Without the folder there is no main repository: its only commits are
  // those of its inbox repository (ctx.inbox).
  const inboxRepo = config.inboxDir ? inboxRepoFor(config.inboxDir, fs) : undefined;
  const git: GitPort = folderless
    ? // biome-ignore lint/style/noNonNullAssertion: folderless needs an inbox (checked at the start of buildServer), so inboxRepo is set.
      inboxRepo!.git
    : new SystemGit(root, {
        onCommit: (sha) => indexer.changed(sha),
      });
  const spaces = makeSpaceIndexes(fs, embedder, config.trustSpace, wiring);
  const baseProfile = resolveProfile(config.profile);
  // The per-client expiry quota (§3.5) and the editor's quarantine filter
  // depend on the client id, so an anonymous blind writer must not start.
  if (baseProfile.mode === "write_only" && !config.clientId && !folderless) {
    throw new Error(
      "a write-only endpoint requires TAFLUX_CLIENT_ID: it is written onto " +
        "every quarantined section as its provenance and drives the per-client " +
        "expiry quota. Refusing to start an anonymous blind writer.",
    );
  }
  const profile: EndpointProfile =
    config.clientId !== undefined ? { ...baseProfile, clientId: config.clientId } : baseProfile;
  // Tool registration is synchronous, so the space is resolved up front;
  // registering first and filtering later would briefly expose tools.
  const trustSpace = folderless
    ? inboxEndpointSpace(config.trustSpace)
    : resolveTrustSpaceSync(root, config.trustSpace);
  if (config.inboxDir !== undefined) {
    // An inbox repository belongs to an agent endpoint of a filtering
    // trust space; anywhere else it would move notes past the main
    // repository for nothing. Fail closed (Schritt 8).
    if ((config.actor ?? "agent") !== "agent" || !trustSpace || !isFilteringSpace(trustSpace)) {
      throw new Error(
        "TAFLUX_INBOX_DIR is for the agent endpoint of a filtering trust " + "space only. Refusing to start.",
      );
    }
    // Since Schritt 11 only without the folder of the knowledge base.
    if (!folderless) {
      throw new Error(
        "TAFLUX_INBOX_DIR needs TAFLUX_STATE_DIR, and the endpoint gets no " +
          "folder of the knowledge base (Schritt 11). Refusing to start.",
      );
    }
  }
  if (config.deliveryLog) assertDeliveryLogEndpoint(config.actor ?? "agent", profile, trustSpace);
  const instructions = agentInstructions({ actor: config.actor ?? "agent", profile, space: trustSpace });
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, instructions ? { instructions } : {});
  const directory =
    !folderless && trustSpace && !isFilteringSpace(trustSpace) && git instanceof SystemGit
      ? lazyDirectory(
          () => wiring.ownUrl,
          () => indexer.ready(),
          git,
          () => indexer.settled(),
        )
      : undefined;
  // Operations deep in a call chain find it through their file system.
  if (directory) registerDirectory(fs, directory);
  // The endpoint without the folder (read_write): the term counts of its
  // own trust space from `term_usage` (§6 Frage 7); nothing else narrows.
  const countsOnly: Directory | undefined =
    folderless && fs instanceof DbMetaFileSystem
      ? {
          narrow: async () => undefined,
          termCounts: async () => fs.termUsage(),
        }
      : undefined;
  const ctx: ToolContext = {
    fs,
    git,
    author: config.author,
    // Never chosen by the client (§4.3); only the editor backend uses "human".
    actor: config.actor ?? "agent",
    // Used for vocabulary near-miss detection, with a string-metric fallback.
    // Not under write_only (ADR 0083, point 3): a blind writer then calls no
    // model at all, so its host in the DMZ needs no model server; the
    // proposal for an unknown type compares letters only.
    ...(writeOnlyProfile ? {} : { embedder }),
    getIndex: spaces.own,
    spaces,
    profile,
    trustSpace,
    audit: new FileAuditLog(root),
    personAudit: new FilePersonAuditLog(root),
    ...(config.deliveryLog ? { deliveryLog: config.deliveryLog } : {}),
    suggestionLog: new FileSuggestionLog(root),
    ...(config.signInActivity ? { signInActivity: config.signInActivity } : {}),
    bundleRoot: folderless ? root : config.bundleRoot,
    // Shared by every server of this root in this process (one per HTTP
    // session) and, through its lock file, with the other endpoints.
    // biome-ignore lint/style/noNonNullAssertion: folderless needs an inbox (checked at the start of buildServer), so inboxRepo is set.
    writeLock: writeLockFor(folderless ? inboxRepo!.root : root),
    indexer,
    ...(config.editorBaseUrl ? { editorBaseUrl: config.editorBaseUrl } : {}),
    ...(config.shortData ? { shortData: true } : {}),
    // The directory (Teil C, Schritt 7) lives in the most closed space's
    // database: only an endpoint that reads that database gets it.
    ...(directory ? { directory } : countsOnly ? { directory: countsOnly } : {}),
    ...(config.inboxDir
      ? {
          inbox: {
            // biome-ignore lint/style/noNonNullAssertion: inside config.inboxDir, so inboxRepo is set.
            repo: inboxRepo!,
            // The inbox's name inside is the trust space; the editor
            // backend files every section under it anyway (takeover.ts).
            clientId: config.clientId ?? trustSpace?.name ?? "inbox",
          },
        }
      : {}),
  };
  // The signed-in person comes from a verified cookie or token (http.ts),
  // never from the client's own say; absent without sign-in. A getter, not
  // a copy, so a changed list of groups applies to the next call of the
  // same MCP session. (A spread would copy the value once.)
  if (config.currentPerson) {
    const current = config.currentPerson;
    Object.defineProperty(ctx, "person", { get: current, enumerable: true });
    // With sign-in the person is the author of every commit (git-author.ts).
    // The app's name is read when needed: it is known only after the MCP
    // handshake.
    const endpoint = config.author;
    const actor = ctx.actor;
    Object.defineProperty(ctx, "author", {
      get: () =>
        authorFor(
          endpoint,
          current(),
          actor,
          // The app as the IdP names it in the token, else as it names
          // itself in the MCP handshake.
          current()?.app ?? server.server.getClientVersion()?.name,
          // The setting as read for this tool call (attribution.ts).
          currentAttribution()?.gitAuthor,
        ),
      enumerable: true,
    });
  }
  registerTools(server, ctx);
  return server;
}

/**
 * Resolves the trust space synchronously at startup. A missing policy document
 * yields the default single space, an unknown name the most closed one.
 */
function resolveTrustSpaceSync(root: string, name: string | undefined): TrustSpace {
  let text: string | null = null;
  try {
    text = readFileSync(join(root, TRUST_SPACES_PATH), "utf8");
  } catch {
    text = null;
  }
  return resolveTrustSpace(parseTrustSpaces(text), name);
}

/**
 * Only the agent endpoint of the most closed trust space records what it
 * delivers (ADR 0113, point 1). Fail-closed: switched on anywhere else, the
 * endpoint does not start, or somebody would believe that it records.
 */
export function assertDeliveryLogEndpoint(actor: Actor, profile: EndpointProfile, space: TrustSpace | undefined): void {
  if (actor === "agent" && profile.mode !== "write_only" && space && !isFilteringSpace(space)) return;
  throw new Error(
    "TAFLUX_DELIVERY_LOG_* is only for the agent endpoint of the most closed trust space that may read " +
      "(ADR 0113). Refusing to start.",
  );
}

/** Opens the encrypted log, or refuses to start; undefined when nothing is to be recorded. */
export async function openDeliveryLog(config: Config): Promise<FileDeliveryLog | undefined> {
  const settings = config.deliveryLogSettings;
  if (!settings) return undefined;
  assertDeliveryLogEndpoint(
    config.actor ?? "agent",
    resolveProfile(config.profile),
    config.stateDir !== undefined
      ? inboxEndpointSpace(config.trustSpace)
      : resolveTrustSpaceSync(config.bundleRoot, config.trustSpace),
  );
  await assertDeliveryLogFolder(settings.dir, config.bundleRoot);
  const log = new FileDeliveryLog(settings, operationalNoticesFor(new BundleFileSystem(config.bundleRoot).rootPath));
  await log.start();
  if (!log.records) return undefined;
  console.error(`taflux: recording encrypted which sections agents receive, kept ${settings.days} days`);
  return log;
}

/**
 * Refuses to start against a directory that is not a git repository.
 *
 * Every write ends in a commit. In a plain directory the files would be
 * written and the commit would then fail, so callers retry under a different
 * name and end up with duplicate notes.
 */
export async function assertBundleRootIsRepo(git: { isRepo(): Promise<boolean> }, root: string): Promise<void> {
  if (await git.isRepo()) return;
  throw new Error(
    `"${root}" is not a git repository. taflux commits every write, so it cannot ` +
      `work against a plain directory — writes would land on disk and then fail ` +
      `to commit. Run: git init "${root}" && git -C "${root}" commit --allow-empty -m "taflux: init"`,
  );
}

async function main(): Promise<void> {
  const config = readConfig();
  if (config.stateDir === undefined) {
    const repo = new SystemGit(new BundleFileSystem(config.bundleRoot).rootPath);
    await assertBundleRootIsRepo(repo, config.bundleRoot);
    // The endpoint without the folder starts without this check: its database
    // is empty at first. It asks before every request instead (ADR 0120).
    await assertEmbedderAllowed(new BundleFileSystem(config.bundleRoot));
    await repo.tuneForManyFiles({ fsmonitor: process.env.TAFLUX_GIT_FSMONITOR?.trim() === "true" });
  } else if (resolveProfile(config.profile).mode !== "write_only") {
    // read_write (§2.10): the profile must match cloud_access as the
    // database has it from schema/trust-spaces.md.
    const meta = folderlessMeta(process.env.TAFLUX_PG_URL?.trim());
    await assertCloudAccessMatches(meta, config.trustSpace);
  }
  const deliveryLog = await openDeliveryLog(config);
  if (deliveryLog) config.deliveryLog = deliveryLog;
  // TAFLUX_TRANSPORT=http selects Streamable HTTP; stdio is the default.
  if (process.env.TAFLUX_TRANSPORT === "http") {
    const { startHttpServer } = await import("./http.js");
    const port = Number(process.env.TAFLUX_HTTP_PORT ?? "8848");
    const actor = config.actor ?? "agent";
    // The rolling review cycle runs in the editor's server only: one process
    // per repository, the one that writes for
    // people anyway. Read before the port opens, so a wrong value stops
    // the start.
    const cycle = reviewCycleSettings();
    if (cycle.enabled && actor !== "human") {
      throw new Error(
        "TAFLUX_REVIEW_CYCLE=on belongs to the editor backend " +
          "(TAFLUX_ACTOR=human) only: two processes must never run the cycle",
      );
    }
    // git's housekeeping at night (git-maintenance.ts): read before the
    // port opens, so a wrong time stops the start. Every writing process
    // then leaves out the housekeeping after commits; only the editor's
    // server runs the nightly one.
    const maintenanceAt = gitMaintenanceAt();
    // Taking files over from the inbox repositories of filtering trust
    // spaces (Schritt 8): the editor backend only, like the review cycle.
    const inboxSources = inboxSourcesFromEnv(process.env);
    const pollSeconds = inboxPollSeconds(process.env);
    const inboxCopyDir = process.env.TAFLUX_INBOX_COPY_DIR?.trim();
    if (inboxSources.length && (actor !== "human" || !inboxCopyDir)) {
      throw new Error(
        "TAFLUX_INBOX_SOURCES belongs to the editor backend " +
          "(TAFLUX_ACTOR=human) and needs TAFLUX_INBOX_COPY_DIR. Refusing to start.",
      );
    }
    const { oidc, agentTokens, ...rest } = config;
    const oidcRuntime = oidc ? await (await import("./auth/oidc.js")).createOidc(oidc) : undefined;
    const tokenVerifier = agentTokens ? await createAgentTokenVerifier(agentTokens) : undefined;
    // Apps are told the IdP's issuer as the IdP names it (withIdpIssuer).
    const protectedResource =
      rest.protectedResource && agentTokens && tokenVerifier
        ? withIdpIssuer(rest.protectedResource, issuerOf(agentTokens.discoveryUrl), tokenVerifier.issuer)
        : rest.protectedResource;
    await startHttpServer({
      ...rest,
      ...(protectedResource ? { protectedResource } : {}),
      actor,
      port,
      ...(oidcRuntime ? { oidcRuntime } : {}),
      ...(tokenVerifier ? { agentTokens: tokenVerifier } : {}),
    });
    console.error(
      `taflux MCP server (http) listening on :${port} as ${actor} ` +
        `in trust space "${config.trustSpace ?? "(most closed)"}"`,
    );
    if (inboxSources.length && inboxCopyDir) {
      const fs = new BundleFileSystem(config.bundleRoot);
      const indexer = resolveIndexWiring({
        rootPath: fs.rootPath,
        spaceName: config.trustSpace,
        embedder: buildEmbedder(process.env, fs),
      }).service;
      new InboxTakeover({
        sources: inboxSources,
        copyDir: inboxCopyDir,
        root: fs.rootPath,
        fs,
        git: new SystemGit(fs.rootPath, {
          onCommit: (sha) => indexer.changed(sha),
        }),
        author: config.author,
        lock: writeLockFor(fs.rootPath),
        directory: lazyDirectory(
          () => process.env.TAFLUX_PG_URL?.trim() || undefined,
          () => indexer.ready(),
          new SystemGit(fs.rootPath),
          () => indexer.settled(),
        ),
      }).start(pollSeconds * 1000);
      console.error(
        `taflux: taking files over from the inbox of ${inboxSources
          .map((s) => s.name)
          .join(", ")} every ${pollSeconds} s`,
      );
    }
    if (maintenanceAt && actor === "human" && config.bundleRoot) {
      const root = new BundleFileSystem(config.bundleRoot).rootPath;
      startGitMaintenance(root, writeLockFor(root), maintenanceAt);
      console.error(`taflux: git maintenance nightly at ${maintenanceAt}`);
    }
    if (cycle.enabled) {
      const fs = new BundleFileSystem(config.bundleRoot);
      // The same index service as the endpoint's (shared per repository).
      const indexer = resolveIndexWiring({
        rootPath: fs.rootPath,
        spaceName: config.trustSpace,
        embedder: buildEmbedder(process.env, fs),
        writeOnly: resolveProfile(config.profile).mode === "write_only",
      }).service;
      startReviewCycle(
        {
          fs,
          // Its commits are announced to the index service like any other.
          git: new SystemGit(fs.rootPath, {
            onCommit: (sha) => indexer.changed(sha),
          }),
          author: config.author,
          // No index of its own: the index service reads the commits.
          index: undefined,
          audit: new FileAuditLog(config.bundleRoot),
          lock: writeLockFor(fs.rootPath),
        },
        cycle,
      );
      console.error(`taflux: review cycle daily at ${cycle.at}, at most ${cycle.cap} open per bundle`);
    }
    return;
  }
  // stdio runs in single-person mode, or as a write-only endpoint without a
  // person (assertKnownPerson; ADR 0051;
  // docs/graveyard/entwurf/anmeldung.md#tfx-b0a0562, decision 3).
  const single = config.singlePerson;
  const server = buildServer({
    ...config,
    ...(single ? { currentPerson: () => single } : {}),
  });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

/** One inbox repository per folder and process (every HTTP session shares it). */
const inboxRepos = new Map<string, InboxRepo>();
export function inboxRepoFor(dir: string, meta: FileSystemPort): InboxRepo {
  let repo = inboxRepos.get(dir);
  if (!repo) {
    repo = openInboxRepo(dir, meta);
    inboxRepos.set(dir, repo);
  }
  return repo;
}

/** One metadata reader per database and process (shared by every session). */
const metas = new Map<string, FileSystemPort>();
function folderlessMeta(url: string | undefined): FileSystemPort {
  const key = url ?? "";
  let meta = metas.get(key);
  if (!meta) {
    meta = url ? new DbMetaFileSystem(url) : new EmptyFileSystem();
    metas.set(key, meta);
  }
  return meta;
}

/**
 * The directory of an endpoint, opened on first use: the database URL is
 * known only once the index service is ready (in the tests: once the
 * harness has its databases). One per process and URL.
 */
const directories = new Map<string, CatalogDirectory>();
export function lazyDirectory(
  url: () => string | undefined,
  ready: () => Promise<void>,
  git: SystemGit,
  /**
   * The passes this process asked for are done (ADR 0039). Only the lists
   * wait for it: they show the rows as stored. Every other question
   * corrects the rows by what git changed since the directory's marker
   * (`CatalogDirectory.since`), so a write that uses the directory does
   * not wait for the pass of the write before it.
   */
  settled: () => Promise<void> = () => Promise.resolve(),
): Directory {
  // The first pass is awaited once and may fail: without the embedding
  // service there is no search index, but the directory is written (ADR
  // 0129). Whether it can be used, its own marker says (`lists`). Asked only
  // once: a failed first pass would otherwise be made again at every opening
  // of a note; the service tries again on its own.
  let firstPass: Promise<void> | undefined;
  const open = async (): Promise<CatalogDirectory | undefined> => {
    firstPass ??= ready().catch(() => undefined);
    await firstPass;
    const u = url();
    if (!u) return undefined;
    // By database and folder: the same database never serves two
    // folders in production, but the directory must read the git of its own.
    const key = `${u}\u0000${git.root}`;
    let dir = directories.get(key);
    if (!dir) {
      dir = new CatalogDirectory(u, git);
      directories.set(key, dir);
    }
    return dir;
  };
  return {
    async narrow(candidates) {
      try {
        return await (await open())?.narrow(candidates);
      } catch {
        return undefined;
      }
    },
    async takenIds(candidates, idsOf) {
      try {
        return await (await open())?.takenIds(candidates, idsOf);
      } catch {
        return undefined;
      }
    },
    async termCounts(countFile) {
      try {
        return await (await open())?.termCounts(countFile);
      } catch {
        return undefined;
      }
    },
    async lists() {
      try {
        const dir = await open();
        await settled();
        return await dir?.lists();
      } catch {
        return undefined;
      }
    },
    async reviewSource(readable, since, roles) {
      try {
        return await (await open())?.reviewSource(readable, since, roles);
      } catch {
        return undefined;
      }
    },
    async reviewQueue(q) {
      try {
        return await (await open())?.reviewQueue(q);
      } catch {
        return undefined;
      }
    },
  };
}

// Stays the last statement of this file: main() runs at once, and a `const`
// further down would not exist yet (a read-write endpoint without the
// knowledge base then stopped with "Cannot access 'metas'").
//
// Start only when run directly, not when imported by tests. Paths are compared
// after resolving because import.meta.url percent-encodes characters such as
// spaces.
const entryPath = process.argv[1] ? resolve(process.argv[1]) : "";
const selfPath = fileURLToPath(import.meta.url);
const isMain = entryPath !== "" && entryPath === selfPath;
if (isMain) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
