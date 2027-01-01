import {
  type Actor,
  type EmbedderPort,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
  type IndexPort,
  isFilteringSpace,
  type Person,
  type ReadableBundles,
  resolveTrustSpace,
  type TrustSpace,
  type TrustSpacePolicy,
  type WithheldCount,
} from "@taflux/knowledge-store";
import { PostgresVecIndex } from "@taflux/retrieval";
import type { AuditPort, PersonAuditPort } from "../audit.js";
import type { DeliveryLogPort } from "../delivery-log.js";
import type { Directory } from "../directory.js";
import type { InboxRepo } from "../inbox/inbox-repo.js";
import type { IndexService } from "../indexer/port.js";
import type { IndexWiring } from "../indexer/wiring.js";
import { configuredVectorTuning, loadTrustSpaces, rerankSettingsFor } from "../operations.js";
import type { SuggestionLogPort } from "../suggester/log.js";
import type { EndpointProfile } from "../tool-registry.js";
import type { WriteLock } from "../write-lock.js";

/**
 * Who asks, for the reader groups: the signed-in person, or without sign-in
 * the actor (`readableBundlesFor` takes either).
 */
export function askerOf(ctx: Pick<ToolContext, "person" | "actor">): Person | Actor {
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
   * docs/graveyard/entwurf/anmeldung.md#tfx-37b2266). Set by the server from a verified cookie or token,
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
  /** Durable operations log; absent means nothing is recorded. */
  audit?: AuditPort;
  /**
   * Who changed what, when `schema/repo.md` asks for it (audit.ts,
   * FilePersonAuditLog); absent means nothing is recorded.
   */
  personAudit?: PersonAuditPort;
  /** The encrypted log of the sections an agent received (ADR 0113); absent means nothing is recorded. */
  deliveryLog?: DeliveryLogPort;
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
  /** The folder of the logs: the operational notices are written and read there. */
  bundleRoot?: string;
  /**
   * The address of the editor (`TAFLUX_EDITOR_BASE_URL`): for the links to the
   * sections an agent gets (ADR 0135) and to what waits in quarantine (§3.3).
   * Absent means no links to sections, and for the quarantine a relative
   * path, which reveals no host.
   */
  editorBaseUrl?: string;
  /** The data of an answer leaves out what its text says (ADR 0136). Never for the editor. */
  shortData?: boolean;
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
   * admit, in the bundles the asking person may read. What lies in other
   * bundles is not mentioned, not even as a number (ADR 0009, point 8).
   *
   * The tools layer receives only this count, never a handle on the closed
   * index. The index service counts in the closed database
   * (indexer/indexer.ts, `withheld`).
   */
  withheldFor: (query: string, limit: number | undefined, readable: ReadableBundles) => Promise<WithheldCount>;
  /**
   * How many sections matching this request `mode: "strict"` dropped for
   * lacking a human confirmation, in the bundles the person may read.
   *
   * Always reported in full, since the caller can see these sections in
   * permissive mode anyway. It must never be summed with the confidentiality
   * count: comparing a strict and a permissive run would reveal the hidden
   * part.
   */
  trustWithheldFor: (query: string, limit: number | undefined, readable: ReadableBundles) => Promise<WithheldCount>;
}

/**
 * The endpoint's view of the index (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-23ede69): its own space's database, read-only, and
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

  const resolved = async (): Promise<TrustSpace> => resolveTrustSpace(await policy(), spaceName);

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

  return {
    policy,
    space: resolved,
    own,
    all: async () => undefined,
    withheldFor: async (query, limit, readable) => {
      // Any path that cannot establish a count reports it as unchecked.
      const unknown: WithheldCount = { withheld: 0, checked: false };
      try {
        const mine = await resolved();
        // An unfiltered space omits nothing for confidentiality.
        if (!isFilteringSpace(mine)) return unknown;
        return await service.withheld(mine.name, query, limit, readable.ids);
      } catch {
        return unknown;
      }
    },
    trustWithheldFor: async (query, limit, readable) => {
      const unknown: WithheldCount = { withheld: 0, checked: false };
      try {
        // Uses the endpoint's own index; nothing crosses a space boundary.
        const index = await own();
        if (!index.countWithheld) return unknown;
        return await index.countWithheld(
          { text: query, ...(limit === undefined ? {} : { limit }) },
          // Exactly what `mode: "strict"` keeps. `blocked` sections are
          // hidden in every mode, so counting them would leak their existence.
          (section) => section.trust === "confirmed",
          readable,
        );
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
export function afterPasses<T extends object>(index: T, settled: () => Promise<void>): T {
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
