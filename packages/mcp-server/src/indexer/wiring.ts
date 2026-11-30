import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  isFilteringSpace,
  mostClosedSpace,
  parseTrustSpaces,
  resolveTrustSpace,
  TRUST_SPACES_PATH,
  type EmbedderPort,
} from "@taflux/knowledge-store";

import { SystemGit } from "../git-adapter.js";
import type { AuditPort } from "../audit.js";
import { Indexer } from "./indexer.js";
import { InProcessIndexService } from "./in-process.js";
import { indexerClientFromEnv } from "./client.js";
import { POLL_EVERY_MS } from "./service.js";
import { checkCycleDaysFromEnv } from "./rolling-check.js";
import { AUDIT_DIR } from "../audit.js";
import { COUNT_REQUESTS_FILE, DeferredCountService } from "./deferred-counts.js";
import type { IndexService } from "./port.js";

/**
 * How an endpoint reaches its index (decided 2026-11-20,
 * docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-23ede69, Entscheide 4 and 20). Exactly
 * one of three ways; anything else refuses to start:
 *
 *  1. `TAFLUX_INDEXER_URL` + `TAFLUX_INDEXER_TOKEN`: the index service in
 *     its own container. `TAFLUX_PG_URL` names this endpoint's own space's
 *     database with a role that may only read.
 *  2. `TAFLUX_INDEXER=inprocess`: the index service in this process. Only
 *     for an endpoint of the most closed trust space; `TAFLUX_PG_URL` names
 *     that space's database with a role that may write, and it is the only
 *     database this process gets.
 *  3. Tests: `setTestIndexWiring` (indexer/test-harness.ts).
 *
 * Until 2026-11-20 there was a fourth: no setting at all, and the endpoint
 * built its own index (SQLite in memory by default, `TAFLUX_INDEX=sqlite`).
 * That is gone: SQLite is no longer part of taflux, and no endpoint writes
 * an index itself.
 */
export interface IndexWiring {
  service: IndexService;
  /**
   * This endpoint's own space's database, opened read-only. Absent for an
   * endpoint that only writes (`write-only` profile): it reads no index and
   * gets no credentials of a search database.
   */
  ownUrl: string | undefined;
  /** Stops timers and closes connections the wiring opened (tests). */
  close?: () => Promise<void>;
  /**
   * Told about every index an endpoint opens on `ownUrl`, so that whoever
   * drops the database can close the endpoint's connections first. Only
   * the test harness sets it (2026-11-20): it drops the databases of a
   * test file at its end, and an open connection then ended with a «postgres
   * connection lost» line in the output.
   */
  opened?: (index: { close(): Promise<void> }) => void;
}

export interface WiringInput {
  rootPath: string;
  /** TAFLUX_TRUST_SPACE; absent or unknown means the most closed. */
  spaceName: string | undefined;
  embedder: EmbedderPort;
  audit: AuditPort;
  /** The endpoint reads no index (profile `write-only`). */
  writeOnly?: boolean;
  /**
   * The endpoint of a filtering space without the folder (Schritt 11):
   * filtering by definition, whatever `rootPath` holds (it is the state
   * folder, without a policy).
   */
  forceFiltering?: boolean;
  env?: NodeJS.ProcessEnv;
}

type TestWiring = (input: WiringInput) => IndexWiring;
let testWiring: TestWiring | undefined;

/**
 * For tests only: every server built afterwards in this process gets its
 * index from `fn` (the test harness: one index service per repository, in
 * the test process). Never set by production code; no environment variable
 * reaches it.
 */
export function setTestIndexWiring(fn: TestWiring | undefined): void {
  testWiring = fn;
}

/**
 * One wiring per repository and trust space in a process. Why: the HTTP
 * server builds one MCP server per session, and the classify route asks
 * too; each building its own in-process index service would mean several
 * writers and several 10 s checks in one process.
 */
const shared = new Map<string, IndexWiring>();

export function resolveIndexWiring(input: WiringInput): IndexWiring {
  if (testWiring) return testWiring(input);
  const key = `${input.rootPath}\u0000${input.spaceName ?? ""}\u0000${input.writeOnly ? "w" : ""}\u0000${input.forceFiltering ? "f" : ""}`;
  let w = shared.get(key);
  if (!w) {
    w = buildWiring(input);
    shared.set(key, w);
  }
  return w;
}

/**
 * The wiring the settings ask for, without the shared cache and without
 * the test hook. Exported for the test of the start rules
 * (index-backend.test.ts); servers call `resolveIndexWiring`.
 */
export function wiringFromEnv(input: WiringInput): IndexWiring {
  return buildWiring(input);
}

function buildWiring(input: WiringInput): IndexWiring {
  const env = input.env ?? process.env;
  const leftover = env["TAFLUX_INDEX"]?.trim();
  if (leftover && leftover !== "postgres") {
    // A configuration from before 2026-11-20 must not start with a silent
    // change of storage: say what replaced it.
    throw new Error(
      `TAFLUX_INDEX=${leftover} is no longer supported: taflux keeps its ` +
        "index in PostgreSQL only (since 2026-11-20). Remove TAFLUX_INDEX " +
        "and set TAFLUX_PG_URL with TAFLUX_INDEXER_URL, or with " +
        "TAFLUX_INDEXER=inprocess (INSTALL.md).",
    );
  }
  const url = env["TAFLUX_PG_URL"]?.trim();
  const mode = env["TAFLUX_INDEXER"]?.trim();
  const client = indexerClientFromEnv(env);
  if (mode !== undefined && mode !== "" && mode !== "inprocess") {
    throw new Error(
      `TAFLUX_INDEXER must be "inprocess" or unset, not "${mode}"`,
    );
  }
  // A filtering trust space (the cloud) may not call into the closed area
  // (decided 2026-11-19, Entscheid 15; counts since 2026-11-20 the
  // deferred way, Entscheid 24). Checked first, so neither an index
  // service in this process nor a client of the one inside can be set up.
  const policy = parseTrustSpaces(readPolicy(input.rootPath));
  const mine = input.forceFiltering
    ? { name: input.spaceName ?? "cloud", max_classification: "public" as const }
    : resolveTrustSpace(policy, input.spaceName);
  if (input.forceFiltering || isFilteringSpace(mine)) {
    if (mode === "inprocess") {
      throw new Error(
        `TAFLUX_INDEXER=inprocess in trust space "${mine.name}": refusing to ` +
          "start. Only an endpoint of the most closed trust space " +
          `("${mostClosedSpace(policy).name}") may run the index service in ` +
          "its own process; a filtering space reads a database the separate " +
          "index service fills.",
      );
    }
    if (client) {
      throw new Error(
        `TAFLUX_INDEXER_URL in trust space "${mine.name}": refusing to start. ` +
          "An endpoint of a filtering trust space does not call into the " +
          "closed area (Entscheid 15); it writes its count requests to its " +
          "own log, and the index service reads them from inside " +
          "(Entscheid 24). Remove TAFLUX_INDEXER_URL and TAFLUX_INDEXER_TOKEN.",
      );
    }
    if (!url && !input.writeOnly) {
      throw new Error(
        "TAFLUX_PG_URL is not set: an endpoint of a filtering trust space " +
          "reads its own database (a role that may only read).",
      );
    }
    const service = new DeferredCountService({
      requestFile: join(input.rootPath, AUDIT_DIR, COUNT_REQUESTS_FILE),
      ownUrl: input.writeOnly ? undefined : url,
    });
    return {
      service,
      ownUrl: input.writeOnly ? undefined : url,
      close: () => service.close(),
    };
  }
  if (client && mode === "inprocess") {
    throw new Error(
      "TAFLUX_INDEXER=inprocess and TAFLUX_INDEXER_URL together: choose one " +
        "index service, not two writers",
    );
  }
  if (!url && client && input.writeOnly) {
    // A blind writer announces its commits and reads nothing: no database.
    return { service: client, ownUrl: undefined };
  }
  if (!url) {
    throw new Error(
      "TAFLUX_PG_URL is not set: taflux keeps its index in PostgreSQL " +
        "(postgres://user:pw@host:5432/db). Without Compose, for the most " +
        "closed trust space: also TAFLUX_INDEXER=inprocess (INSTALL.md).",
    );
  }
  if (client) return { service: client, ownUrl: url };
  if (mode !== "inprocess") {
    throw new Error(
      "no index service: set TAFLUX_INDEXER_URL and TAFLUX_INDEXER_TOKEN " +
        "(the service in its own container), or TAFLUX_INDEXER=inprocess " +
        "(in this process; most closed trust space only). Since 2026-11-20 " +
        "no endpoint builds an index of its own.",
    );
  }
  // Fail closed toward the cloud: an in-process index service writes the
  // database it is given, and it must never be a filtering space's. (A
  // filtering space was refused above; this holds for any space that is
  // not the most closed one, whatever the policy says.)
  const closed = mostClosedSpace(policy);
  if (mine.name !== closed.name) {
    throw new Error(
      `TAFLUX_INDEXER=inprocess in trust space "${mine.name}": refusing to ` +
        "start. Only an endpoint of the most closed trust space " +
        `("${closed.name}") may run the index service in its own process; ` +
        "a filtering space reads a database the separate index service " +
        "fills (TAFLUX_INDEXER_URL).",
    );
  }
  const indexer = new Indexer({
    git: new SystemGit(input.rootPath),
    embedder: input.embedder,
    // One database, the own one. Not the filtering spaces' (see above).
    spaces: [{ name: closed.name, url }],
    audit: input.audit,
  });
  const service = new InProcessIndexService(indexer);
  service.startPolling(POLL_EVERY_MS);
  service.startRollingCheck(checkCycleDaysFromEnv());
  return { service, ownUrl: url, close: () => service.close() };
}

function readPolicy(root: string): string | null {
  try {
    return readFileSync(join(root, TRUST_SPACES_PATH), "utf8");
  } catch {
    return null;
  }
}
