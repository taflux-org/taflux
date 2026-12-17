import type { InboxRepo } from "../inbox/inbox-repo.js";
import type { Directory } from "../directory.js";
import {
  type FileSystemPort,
  type GitPort,
  type GitAuthor,
  type IndexPort,
  type EmbedderPort,
  type Actor,
  type Person,
  type TrustSpace,
  type TrustSpacePolicy,
  type WithheldCount,
  type QueryHit,
  isFilteringSpace,
  resolveTrustSpace,
} from "@taflux/knowledge-store";
import { PostgresVecIndex } from "@taflux/retrieval";
import {
  configuredVectorTuning,
  rerankSettingsFor,
  loadTrustSpaces,
} from "../operations.js";
import type { EndpointProfile } from "../tool-registry.js";
import {
  NullAuditLog,
  type AuditPort,
  type PersonAuditPort,
} from "../audit.js";
import type {
  PrecedenceTerms,
} from "../operations/precedence.js";
import type { DeliveryLog } from "../delivery.js";
import type { WriteLock } from "../write-lock.js";
import type { IndexService } from "../indexer/port.js";
import type { IndexWiring } from "../indexer/wiring.js";
import type { SuggestionLogPort } from "../suggester/log.js";

/**
 * Who asks, for the reader circle: the signed-in person, or without sign-in
 * the actor (`readableBundlesFor` takes either).
 */
export function askerOf(
  ctx: Pick<ToolContext, "person" | "actor">,
): Person | Actor {
  return ctx.person ?? ctx.actor;
}

/** When each person last signed in, by her id at the IdP (ADR 0078). */
export interface SignInActivityPort {
  lastSignIns(): Promise<ReadonlyMap<string, Date>>;
}

export interface ToolContext {
  fs: FileSystemPort;
  git: GitPort;
  author: GitAuthor;
  /** Used for vocabulary near-miss detection; optional and failure-tolerant. */
  embedder?: EmbedderPort;
  /** "agent" for the MCP server, "human" for the editor backend. */
  actor: Actor;
  /**
   * The signed-in person, when this endpoint runs with sign-in (ADR 0011,
   * docs/entwurf/anmeldung.md#tfx-37b2266). Set by the server from a verified cookie or token,
   * never from a tool argument. Absent without sign-in: then the actor asks,
   * with its groups from `schema/roles.md`.
   */
  person?: Person;
  /** Lazily-built index accessor (built from the Git tree on first use). */
  getIndex: () => Promise<IndexPort>;
  /**
   * The endpoint's trust space and its index. When absent (single default
   * space), `rebuild_index` rebuilds the index from `getIndex`.
   */
  spaces?: SpaceIndexes;
  /** Capability profile of this endpoint; absent means read-write. */
  profile?: EndpointProfile;
  /**
   * The trust space, resolved in advance by `buildServer` because tool
   * registration is synchronous. `undefined` counts as filtering.
   */
  trustSpace?: TrustSpace | undefined;
  /**
   * In-memory deliveries of this process for `get_delivery_status`. Absent
   * means deliveries are rendered but cannot be looked up later.
   */
  deliveries?: DeliveryLog;
  /** Durable operations log; absent means nothing is recorded. */
  audit?: AuditPort;
  /**
   * Who changed what, when `schema/repo.md` asks for it (audit.ts,
   * FilePersonAuditLog); absent means nothing is recorded.
   */
  personAudit?: PersonAuditPort;
  /**
   * When each person last signed in (the sign-in database, ADR 0078);
   * absent without sign-in at an IdP, where it is not known.
   */
  signInActivity?: SignInActivityPort;
  /**
   * The log of edge suggestions (ADR 0085), read for the editor's list and
   * written when a person decides; absent where nobody decides (agents).
   */
  suggestionLog?: SuggestionLogPort;
  /** Needed to read the log back for the deliveries view. */
  bundleRoot?: string;
  /**
   * Prefix for the quarantine editor URL (§3.3, `TAFLUX_EDITOR_BASE_URL`).
   * Absent means a relative path, which reveals no host.
   */
  editorBaseUrl?: string;
  /**
   * Serialises the writing tools of this repository, within this process and
   * across processes (`write-lock.ts`). Absent means an in-process queue
   * only; `buildServer` always sets the repository-wide lock.
   */
  writeLock?: WriteLock;
  /**
   * The index service (`indexer/port.ts`): «neu einlesen» asks it, and the
   * counts that need the closed index come from it. Every server has one;
   * optional only for tool tests that need no index.
   */
  indexer?: IndexService;
  /**
   * The inbox repository of a filtering trust space (Schritt 8,
   * TAFLUX_INBOX_DIR): `create_section` writes there, in
   * quarantine under `clientId`, never into the main repository.
   */
  inbox?: { repo: InboxRepo; clientId: string };
  /**
   * The directory (Teil C, Schritt 7): narrows which files a workflow
   * reads. Only where the endpoint reads the most closed space's database;
   * absent, every file is read.
   */
  directory?: Directory;
}

/** One space's index, built lazily and deterministically from the tree. */
export interface SpaceIndex {
  space: TrustSpace;
  index: IndexPort;
}

/**
 * The indexes a process may touch (not necessarily read).
 *
 * Tools only reach `own()`. Every endpoint only reads: the
 * index service (`indexer/port.ts`) is the only writer, wherever it runs.
 */
export interface SpaceIndexes {
  /** The endpoint's own index, opened read-only. */
  own: () => Promise<IndexPort>;
  /** The resolved space this endpoint serves. */
  space: () => Promise<TrustSpace>;
  /**
   * Every configured space's index, or `undefined` when not permitted.
   * Always `undefined`: «neu einlesen» asks the index service, which reads
   * every space.
   */
  all: () => Promise<SpaceIndex[] | undefined>;
  /** The curated policy. */
  policy: () => Promise<TrustSpacePolicy>;
  /**
   * How many sections matching this request the endpoint's space does not
   * admit.
   *
   * The tools layer receives only this count, never a handle on the closed
   * index. The index service counts in the closed database and writes the
   * ids into its own log (indexer/indexer.ts, `withheld`).
   */
  withheldFor: (
    query: string,
    limit: number | undefined,
    deliveryId: string,
  ) => Promise<WithheldCount>;
  /**
   * How many sections matching this request `mode: "strict"` dropped for
   * lacking a human confirmation.
   *
   * Always reported in full, since the caller can see these sections in
   * permissive mode anyway. It must never be summed with the confidentiality
   * count: comparing a strict and a permissive run would reveal the hidden
   * part.
   */
  trustWithheldFor: (
    query: string,
    limit: number | undefined,
    deliveryId: string,
  ) => Promise<WithheldCount>;
  /**
   * Exceptions and contradictions of the delivered hits whose other side
   * this space does not admit (docs/entwurf/vorrang.md#tfx-b0d34e4). Written to the log only
   * (reason `contradiction`, L3); the caller gets the count and no ids, and
   * the model is told nothing: naming even the existence of a hidden
   * exception would reveal it. Only filtering spaces can hide anything.
   *
   * A comparison that could not run is `checked: false` and leaves an
   * omission line with `checked: false` in the log: 0 without a line would
   * read exactly like "nothing hidden" (ADR 0007).
   */
  hiddenPrecedenceFor: (
    hits: readonly QueryHit[],
    terms: PrecedenceTerms,
    deliveryId: string,
  ) => Promise<WithheldCount>;
}

/**
 * The endpoint's view of the index (docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-23ede69): its own space's database, read-only, and
 * the index service for everything that needs the closed database. No
 * process builds an index of its own: that would be a second way to write
 * an index next to the index service, and the tests would run it, not the
 * one the deployment runs.
 */
export function makeSpaceIndexes(
  fs: FileSystemPort,
  embedder: EmbedderPort,
  /** Name from TAFLUX_TRUST_SPACE; unknown or absent means most closed. */
  spaceName: string | undefined,
  /**
   * Receives the omission lines this process writes itself (strict mode,
   * and a precedence comparison that could not run).
   */
  audit: AuditPort = new NullAuditLog(),
  wiring: IndexWiring,
): SpaceIndexes {
  let policyPromise: Promise<TrustSpacePolicy> | undefined;
  let ownPromise: Promise<IndexPort> | undefined;
  const service = wiring.service;

  const policy = (): Promise<TrustSpacePolicy> => {
    if (!policyPromise) {
      policyPromise = loadTrustSpaces(fs).catch((err) => {
        policyPromise = undefined;
        throw err;
      });
    }
    return policyPromise;
  };

  const resolved = async (): Promise<TrustSpace> =>
    resolveTrustSpace(await policy(), spaceName);

  const own = (): Promise<IndexPort> => {
    if (!ownPromise) {
      ownPromise = (async () => {
        // In-process: the first pass runs before the first read, so a
        // fresh database is never searched empty.
        await service.ready();
        const space = await resolved();
        const url = wiring.ownUrl;
        if (url === undefined) {
          // Fail closed: an endpoint that only writes has no database.
          throw new Error("this endpoint only writes; it reads no index");
        }
        const index = new PostgresVecIndex({
          embedder,
          url,
          readOnly: true,
          // Edges are stored by the indexer even where their far end is not
          // in this database; hidden here (see PostgresVecIndexOptions).
          hideEdgesToMissing: true,
          ...configuredVectorTuning(),
          // The reranker, and its consent, belong to the own space.
          ...(() => {
            const rerank = rerankSettingsFor(space);
            return rerank ? { rerank } : {};
          })(),
        });
        wiring.opened?.(index);
        // Surfaces "not ready" now, so the next call tries again.
        await index.indexedCommit();
        return afterPasses(index, () => service.settled());
      })().catch((err) => {
        ownPromise = undefined;
        throw err;
      });
    }
    return ownPromise;
  };

  // Awaited so the log line is written before the delivery returns.
  const recordOmission = async (
    deliveryId: string,
    space: TrustSpace,
    reason: "confidentiality" | "trust" | "contradiction",
    sectionIds: string[],
  ): Promise<void> => {
    if (!sectionIds.length) return;
    await audit.append({
      kind: "omission",
      delivery_id: deliveryId,
      at: new Date().toISOString(),
      space: space.name,
      reason,
      checked: true,
      withheld: sectionIds.length,
      section_ids: sectionIds,
    });
  };

  /**
   * The log line for a hidden-precedence comparison that could not run. It
   * names no section, so the endpoint may write it itself, also when the
   * index service did the comparison and could not answer.
   */
  const recordPrecedenceUnchecked = async (
    deliveryId: string,
    spaceName: string,
  ): Promise<void> => {
    await audit.append({
      kind: "omission",
      delivery_id: deliveryId,
      at: new Date().toISOString(),
      space: spaceName,
      reason: "contradiction",
      checked: false,
      withheld: 0,
      section_ids: [],
    });
  };

  return {
    policy,
    space: resolved,
    own,
    all: async () => undefined,
    withheldFor: async (query, limit, deliveryId) => {
      // Any path that cannot establish a count reports it as unchecked.
      const unknown: WithheldCount = { withheld: 0, checked: false };
      try {
        const mine = await resolved();
        // An unfiltered space omits nothing for confidentiality.
        if (!isFilteringSpace(mine)) return unknown;
        // The service counts in the closed database and logs the ids there.
        return await service.withheld(mine.name, query, limit, deliveryId);
      } catch {
        return unknown;
      }
    },
    hiddenPrecedenceFor: async (hits, terms, deliveryId) => {
      // Which space is asking, for the log line when the check fails before
      // the space is resolved: the configured name, else "(unknown)".
      let logSpace = spaceName ?? "(unknown)";
      try {
        const mine = await resolved();
        logSpace = mine.name;
        // Nothing can be hidden here: checked, none.
        if (!isFilteringSpace(mine) || hits.length === 0) {
          return { withheld: 0, checked: true };
        }
        const r = await service.hiddenPrecedence(
          mine.name,
          hits,
          terms,
          deliveryId,
        );
        if (!r.checked) await recordPrecedenceUnchecked(deliveryId, mine.name);
        return r;
      } catch {
        // Fail toward "not checked", never toward "none hidden".
        await recordPrecedenceUnchecked(deliveryId, logSpace).catch(
          () => undefined,
        );
        return { withheld: 0, checked: false };
      }
    },
    trustWithheldFor: async (query, limit, deliveryId) => {
      const unknown: WithheldCount = { withheld: 0, checked: false };
      try {
        // Uses the endpoint's own index; nothing crosses a space boundary.
        const index = await own();
        if (!index.countWithheld) return unknown;
        const mine = await resolved();
        let trustIds: string[] = [];
        const result = await index.countWithheld(
          { text: query, ...(limit === undefined ? {} : { limit }) },
          // Exactly what `mode: "strict"` keeps. `blocked` sections are
          // hidden in every mode, so counting them would leak their existence.
          (section) => section.trust === "confirmed",
          (ids) => {
            trustIds = ids;
          },
        );
        await recordOmission(deliveryId, mine, "trust", trustIds);
        return result;
      } catch {
        return unknown;
      }
    },
  };
}

/**
 * The index as the tools read it: every call waits first until the passes
 * this process asked for are done (ADR 0039). A write no longer
 * waits for the pass of its commit; the next read does, so a reader in
 * this process still finds its own process's commits. Opening the index
 * does not wait: a write that only passes the index on, or does not use
 * it, does not wait for the pass of the write before it. `close` does not
 * wait either.
 */
export function afterPasses<T extends object>(
  index: T,
  settled: () => Promise<void>,
): T {
  return new Proxy(index, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver) as unknown;
      if (typeof value !== "function" || prop === "close" || prop === "constructor") {
        return value;
      }
      const fn = value as (...args: unknown[]) => unknown;
      return async (...args: unknown[]) => {
        await settled();
        return fn.apply(target, args);
      };
    },
  });
}
