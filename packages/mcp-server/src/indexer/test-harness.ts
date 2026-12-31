import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  type ClassifyInput,
  type EmbedderPort,
  isFilteringSpace,
  mostClosedSpace,
  parseTrustSpaces,
  resolveTrustSpace,
  TRUST_SPACES_PATH,
  type WithheldCount,
} from "@taflux/knowledge-store";
import { freshTestDatabase, type TestDatabase } from "@taflux/retrieval/testing";
import { AUDIT_DIR } from "../audit.js";
import { SystemGit } from "../git-adapter.js";
import { type ClassifyResult, configuredVectorTuning } from "../operations/search-index.js";
import { COUNT_REQUESTS_FILE, CountAnswerer, DeferredCountService } from "./deferred-counts.js";
import { Indexer } from "./indexer.js";
import { PassQueue } from "./pass-queue.js";
import type { IndexService } from "./port.js";
import { type IndexWiring, setTestIndexWiring, type WiringInput } from "./wiring.js";

/**
 * The index service in the test process
 * (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-23ede69, point 3).
 *
 * WHAT it does: for every repository a test builds a server for, one index
 * service with one fresh database per trust space of that repository — the
 * same arrangement as the deployment (one service, one database per space,
 * endpoints read only their own). After every commit of a server a pass
 * starts; it runs while the write answers, and every read of the index
 * waits for it (ADR 0039). So a test finds its change when it reads next.
 * A test that opens a database itself
 * (`databaseUrlFor`) waits with `settled` first.
 *
 * WHO uses it: the vitest setup files of the packages that build servers.
 * Never production code: nothing here is reachable from a setting.
 *
 * What a test must know: the service reads the COMMITTED state, like the
 * deployment's. A file a test writes into the folder without committing is
 * not in the index until it is committed.
 */
export interface TestIndexHarness {
  /** Closes every service and drops every database it created. */
  closeAll(): Promise<void>;
  /** The service of one repository, if a server was built for it. */
  serviceFor(root: string): IndexService | undefined;
  /**
   * The passes after the commits in `root` are done (ADR 0039): for a test
   * that reads a database itself (`databaseUrlFor`), not through a server.
   */
  settled(root: string): Promise<void>;
  /**
   * The database of one trust space of a repository, once a server has
   * used it: for a server in another process (`TAFLUX_PG_URL`).
   */
  databaseUrlFor(root: string, space: string): string;
}

interface Entry {
  service: HarnessService;
  urls: Map<string, string>;
  /** Indexes the servers of this repository opened (read-only). */
  readers: { close(): Promise<void> }[];
  /**
   * One count service per trust space and kind, as in the deployment,
   * where `resolveIndexWiring` shares it per process. One per server, each
   * with its own connections, would exhaust the test database with many
   * workers («too many clients»).
   */
  deferred: Map<string, DeferredCountService>;
}

class HarnessService implements IndexService {
  private first: Promise<void> | undefined;
  private indexer: Indexer | undefined;
  private answerer: CountAnswerer | undefined;
  private readonly dbs: TestDatabase[] = [];
  private readonly queue = new PassQueue(() => this.started.sync());

  constructor(
    private readonly root: string,
    private readonly embedder: EmbedderPort,
    /** Space name → database name, chosen before the databases exist. */
    private readonly names: { space: string; db: string }[],
  ) {}

  /**
   * The index service, for callers that awaited `ready` (and the pass
   * queue, which `changed` kicks only once it exists).
   */
  private get started(): Indexer {
    // biome-ignore lint/style/noNonNullAssertion: every caller awaited ready(), which sets it, or comes from the queue, which changed() kicks only once it is set.
    return this.indexer!;
  }

  ready(): Promise<void> {
    if (!this.first) {
      this.first = (async () => {
        // Once, also when a first pass fails (no embedding service) and is
        // tried again: the deployment keeps its databases too, and the
        // directory the failed pass wrote is in them (ADR 0129).
        this.indexer ??= await this.create();
        const indexer = this.indexer;
        await indexer.sync();
        // The deferred counts of the filtering spaces (Entscheid 24): read
        // the request log often, so a test waits milliseconds, not the
        // deployment's half second.
        const filtering = this.names.filter((n) => n.space !== this.names[0]?.space);
        if (filtering.length && !this.answerer) {
          this.answerer = new CountAnswerer(
            indexer,
            filtering.map((n) => ({
              space: n.space,
              requestFile: join(this.root, AUDIT_DIR, COUNT_REQUESTS_FILE),
              index: indexer.spaceIndex(n.space),
            })),
          );
          this.answerer.start(25);
        }
      })().catch((err: unknown) => {
        this.first = undefined;
        throw err;
      });
    }
    return this.first;
  }

  /** The databases and the index service over them. */
  private async create(): Promise<Indexer> {
    const spaces: { name: string; url: string }[] = [];
    for (const n of this.names) {
      const db = await freshTestDatabase(n.db);
      this.dbs.push(db);
      spaces.push({ name: n.space, url: db.url });
    }
    return new Indexer({
      git: new SystemGit(this.root),
      embedder: this.embedder,
      spaces,
      log: () => undefined,
      // The same settings as the endpoint, which reads them from the
      // environment, and as the deployment's index service
      // (bin/indexer.ts). Without them a TAFLUX_FTS_* or
      // TAFLUX_VECTOR_* in the shell gave the endpoint another layout
      // than the index: «not ready».
      ...configuredVectorTuning(),
    });
  }

  /** The database of one space; only valid after `ready`. */
  urlOf(space: string): string {
    const i = this.names.findIndex((n) => n.space === space);
    const db = this.dbs[i];
    if (!db) throw new Error(`no test database for space "${space}"`);
    return db.url;
  }

  changed(): void {
    // Before the first pass nothing to do: it reads up to HEAD.
    if (!this.indexer) return;
    this.queue.kick();
  }

  async settled(): Promise<void> {
    // The first pass, if one is running, then the passes after commits.
    if (this.first) await this.first.catch(() => undefined);
    await this.queue.settled();
  }

  async reindex(bundleId?: string): Promise<unknown> {
    await this.ready();
    return this.started.sync(bundleId === undefined ? { full: true } : { bundles: [bundleId] });
  }

  async reembed(bundleId?: string): Promise<unknown> {
    await this.ready();
    return this.started.reembed(bundleId);
  }

  /**
   * A round over every bundle (ADR 0064). In tests it runs to its end
   * before the answer, so a test reads its results without waiting.
   */
  async check(): Promise<unknown> {
    await this.ready();
    await this.settled();
    const units = await this.started.checkUnits();
    for (const u of units) await this.started.checkBundle(u.bundle_id);
    return { started: true, bundles: units.length };
  }

  async checkBundle(bundleId: string): Promise<unknown> {
    await this.ready();
    await this.settled();
    return this.started.checkBundle(bundleId);
  }

  /**
   * Without starting the first pass: list_bundles asks for it, and a test
   * that only lists bundles must not fill databases for it.
   */
  async bundleChecks(): Promise<unknown> {
    if (!this.first) return { checks: [] };
    await this.first.catch(() => undefined);
    return { checks: this.indexer ? await this.indexer.bundleChecks() : [] };
  }

  async withheld(
    space: string,
    query: string,
    limit: number | undefined,
    bundles: readonly string[],
  ): Promise<WithheldCount> {
    await this.ready();
    await this.settled();
    return this.started.withheld(space, query, limit, bundles);
  }

  async classify(input: ClassifyInput): Promise<ClassifyResult | undefined> {
    try {
      await this.ready();
      await this.settled();
      return await this.started.classify(input);
    } catch {
      return undefined;
    }
  }

  async close(): Promise<void> {
    // A pass still running would write into a database about to be dropped.
    await this.settled().catch(() => undefined);
    this.answerer?.stop();
    await this.indexer?.close().catch(() => undefined);
    await Promise.all(this.dbs.map((db) => db.drop().catch(() => undefined)));
  }
}

let installed: TestIndexHarness | undefined;

/** The harness installed in this process, if any. */
export function testIndexHarness(): TestIndexHarness | undefined {
  return installed;
}

/** Installs the harness once per process; a second call returns it. */
export function installTestIndexHarness(): TestIndexHarness {
  if (installed) return installed;
  const entries = new Map<string, Entry>();

  const entryFor = (input: WiringInput): Entry => {
    let e = entries.get(input.rootPath);
    if (!e) {
      let text: string | null = null;
      try {
        text = readFileSync(join(input.rootPath, TRUST_SPACES_PATH), "utf8");
      } catch {
        text = null;
      }
      const policy = parseTrustSpaces(text);
      const closed = mostClosedSpace(policy).name;
      // The most closed space first: its database holds the vector cache.
      const spaces = [closed, ...policy.spaces.map((s) => s.name).filter((n) => n !== closed)];
      const names = spaces.map((space) => ({
        space,
        db: `t_${space.toLowerCase()}`,
      }));
      const service = new HarnessService(input.rootPath, input.embedder, names);
      e = { service, urls: new Map(), readers: [], deferred: new Map() };
      entries.set(input.rootPath, e);
    }
    return e;
  };

  setTestIndexWiring((input: WiringInput): IndexWiring => {
    // The endpoint without the folder (Schritt 11): as in the deployment,
    // nothing of the harness; its database is the one TAFLUX_PG_URL names
    // (a test sets it), or none under write_only.
    if (input.forceFiltering) {
      const url = input.writeOnly ? undefined : (input.env ?? process.env).TAFLUX_PG_URL?.trim();
      const deferred = new DeferredCountService({
        requestFile: join(input.rootPath, AUDIT_DIR, COUNT_REQUESTS_FILE),
        ownUrl: url,
        lookMs: 20,
      });
      return {
        service: deferred,
        ownUrl: url,
        close: () => deferred.close(),
      };
    }
    const e = entryFor(input);
    let text: string | null = null;
    try {
      text = readFileSync(join(input.rootPath, TRUST_SPACES_PATH), "utf8");
    } catch {
      text = null;
    }
    const resolved = resolveTrustSpace(parseTrustSpaces(text), input.spaceName);
    const space = resolved.name;
    // The URL is known only once the databases exist (`ready`), and every
    // reader waits for `ready` before it opens its database.
    const entry = e;
    if (isFilteringSpace(resolved)) {
      // As in the deployment (indexer/wiring.ts): a filtering endpoint
      // calls nothing inside; it asks for its counts through its request
      // log and waits for the answer in its own database.
      const key = `${space}\u0000${input.writeOnly ? "w" : ""}`;
      let deferred = entry.deferred.get(key);
      if (!deferred) {
        deferred = new DeferredCountService({
          requestFile: join(input.rootPath, AUDIT_DIR, COUNT_REQUESTS_FILE),
          ownUrl: input.writeOnly ? undefined : () => e.service.urlOf(space),
          lookMs: 20,
          ready: () => e.service.ready(),
          changed: () => e.service.changed(),
          settled: () => e.service.settled(),
        });
        entry.deferred.set(key, deferred);
        entry.readers.push(deferred);
      }
      return {
        service: deferred,
        get ownUrl(): string | undefined {
          return input.writeOnly ? undefined : e.service.urlOf(space);
        },
        opened: (index) => {
          entry.readers.push(index);
        },
      };
    }
    const wiring: IndexWiring = {
      service: e.service,
      get ownUrl(): string {
        return e.service.urlOf(space);
      },
      opened: (index) => {
        entry.readers.push(index);
      },
    };
    return wiring;
  });

  installed = {
    async closeAll() {
      // All at once: PostgreSQL writes a checkpoint for every DROP DATABASE,
      // for the whole server. Drops that wait together share one; one after
      // the other they queue behind those of every other test file, and took
      // longer than the hook may in the Docker build.
      await Promise.all(
        [...entries.values()].map(async (e) => {
          // The servers' connections first: dropping a database with FORCE
          // ends them, and each ended idle connection would print a
          // «postgres connection lost» line.
          for (const r of e.readers) await r.close().catch(() => undefined);
          await e.service.close();
        }),
      );
      entries.clear();
    },
    serviceFor(root: string) {
      return entries.get(root)?.service;
    },
    async settled(root: string) {
      await entries.get(root)?.service.settled();
    },
    databaseUrlFor(root: string, space: string) {
      const e = entries.get(root);
      if (!e) throw new Error("no index service for this repository yet");
      return e.service.urlOf(space);
    },
  };
  return installed;
}
