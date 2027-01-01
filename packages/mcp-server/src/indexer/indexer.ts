import { createHash } from "node:crypto";
import {
  type BundleMap,
  bundleTreeFindings,
  type ClassifyInput,
  cloudAccessOf,
  type EdgeEntry,
  type EmbedderPort,
  type IndexEntry,
  isFilteringSpace,
  levelFitsSpace,
  manifestPathFor,
  modelDisclosureFor,
  mostClosedSpace,
  noteStateOf,
  type ParsedDocument,
  parseDocument,
  parseTrustSpaces,
  type Ref,
  readableBundlesFromIds,
  spaceAdmits,
  TRUST_SPACES_PATH,
  type TrustSpace,
  type TrustSpacePolicy,
  termForRole,
  type WithheldCount,
} from "@taflux/knowledge-store";
import {
  type BundleCheck,
  CATALOG_LAYOUT,
  CachingEmbedder,
  type CatalogNote,
  EdgeCache,
  type EdgeCacheKey,
  entriesForNote,
  type FtsSettings,
  type FullWrite,
  type NoteRows,
  PostgresCatalog,
  PostgresVecIndex,
  resolveEdges,
  sectionEmbeddingInput,
  type UnresolvedEdge,
} from "@taflux/retrieval";
import pg from "pg";
import { loadBundleMap } from "../bundle-registry.js";
import type { ChangedPath, SystemGit } from "../git-adapter.js";
import { operationalNoticesFor } from "../operational-notices.js";
import { isKnowledgeFile, readView } from "../operations/notes.js";
import { type PrecedenceTerms, rulesWithoutTheirException } from "../operations/precedence.js";
import { classifyOp, sectionLocator, structureEffect } from "../operations/search-index.js";
import { loadVocabulary, SCHEMA_VOCAB_PATH } from "../operations/write-path.js";
import { catalogNoteFor } from "./catalog-rows.js";
import { cloudRowRefusal, guardFilters } from "./cloud-guard.js";
import { GitTreeFileSystem } from "./git-tree-fs.js";
import { metaFilesOf } from "./meta-files.js";
import { NOTE_WORKER_THRESHOLD, NotePool, noteWorkerCount, noteWorkerScript } from "./note-pool.js";
import { entriesAndRefs, type NoteJob, type NoteResult, termsOfParsed } from "./note-work.js";

/**
 * The index service (indexer) (entwurf §7a).
 *
 * WHO: one process in the most closed area. It reads the knowledge files of
 * the repository — all of them, the secret ones included — and is the only
 * one that writes the search databases.
 *
 * WHAT it reads: the committed state (`git show <commit>:<path>`), never the
 * working tree, so a write that is still in progress or was rolled back
 * never reaches a database.
 *
 * WHEN: after a writer announces a commit (collected for 2 s), every 10
 * seconds on its own (changes outside taflux: `git pull`, a commit in a
 * terminal, an announcement lost while the indexer was down), on start,
 * and when a person presses
 * «neu einlesen».
 *
 * WHAT it writes, and WHERE: into each trust space's database exactly the
 * sections that space admits (`spaceAdmits`, used unchanged), plus the
 * marker "read up to commit X". Per database, the marker and the rows move
 * in one transaction (`applyChanges`).
 *
 * What it answers: the three questions an endpoint of a filtering space
 * cannot answer without the closed index — how many matching sections its
 * space withholds, which exceptions or contradictions of its hits are
 * hidden, and (`/classify`) which level a request touches. It answers with
 * numbers and levels only; the ids of withheld sections go into the audit
 * log here, in the closed area, and never to the caller.
 */

export interface IndexerSpaceConfig {
  /** The space's name in schema/trust-spaces.md. */
  name: string;
  /** Connection string with a role that may write this database. */
  url: string;
}

export interface IndexerOptions {
  git: SystemGit;
  embedder: EmbedderPort;
  spaces: IndexerSpaceConfig[];
  /** Vector layout, as for every index of this deployment. */
  coarseDimension?: number;
  oversample?: number;
  /** The word search's settings, as for every index of this deployment. */
  fts?: FtsSettings;
  /** Logs one line per pass; default console.error. */
  log?: (line: string) => void;
  /**
   * TESTS ONLY: the first filter admits every section to every space, as a
   * bug in it would. Proves that Absicherung 1 still keeps the database of
   * a filtering space clean (entwurf §2.11). Never set in production; no
   * setting reaches it.
   */
  breakFirstFilterForTest?: boolean;
  /**
   * Worker threads for the work per note (ADR 0056). Absent: as many as
   * `noteWorkerCount` says, from the built worker file beside this code
   * (none under vitest). `script: null` or `count: 0`: none. `threshold`:
   * fewer notes than this are worked out in this process (500).
   */
  noteWorkers?: { script?: URL | null; count?: number; threshold?: number };
  /**
   * Up to this many notes read by a pass the spaces write at the same time
   * (ADR 0057; counted per pass, ADR 0066); above it one after another.
   * Default `PARALLEL_WRITE_NOTES`; a test sets 0 for one after another.
   */
  parallelWriteNotes?: number;
  /**
   * Notes per portion of a full pass (ADR 0067); default
   * `FULL_PASS_PORTION`. A test sets fewer to see several portions.
   */
  portionNotes?: number;
}

/**
 * Up to this many notes read by a pass the spaces write at the same time
 * (ADR 0057, ADR 0066). The rows of every space are held until they write:
 * measured 790 MB more at 10 000 notes and two spaces. Above it, each
 * space works out and writes its rows before the next. Not for a full pass:
 * it writes in portions (ADR 0067), every space at the same time; the
 * bound holds for a small pass that reads many notes (a changed manifest,
 * «Neu einlesen»).
 */
export const PARALLEL_WRITE_NOTES = 25_000;

/**
 * Notes per portion of a full pass (ADR 0067): read, worked out and
 * written, then let go. Holding every note of a full pass would take
 * 5.7 GB at 100 000 notes, above what Node allows without being told.
 */
export const FULL_PASS_PORTION = 2_000;

/** What a space still has to do once its rows are worked out: its vectors, then the writing. */
interface DeferredWrite {
  warm: () => Promise<void>;
  write: () => Promise<void>;
}

/**
 * The directory's database refused a write (`catalogPass`), as against git
 * not being readable. Only this stops a full pass with an operational
 * notice (ADR 0067, point 5): a repository that cannot be read is not the
 * directory's fault, and its folder may be on its way out (a test deleting
 * its repository while a pass ran got the notice written into it).
 */
export class DirectoryWriteError extends Error {
  constructor(cause: unknown) {
    super((cause as Error)?.message ?? String(cause), { cause });
    this.name = "DirectoryWriteError";
  }
}

/** A write to the directory's database; its failure as `DirectoryWriteError`. */
function directoryWrite<T>(p: Promise<T>): Promise<T> {
  return p.catch((err: unknown) => {
    throw err instanceof DirectoryWriteError ? err : new DirectoryWriteError(err);
  });
}

/** `passFor` with `portioned`: this space needs a full pass (ADR 0067). */
const NEEDS_FULL: unique symbol = Symbol("needs a full pass");

/** What one pass did, per space. */
export interface PassReport {
  commit: string;
  spaces: {
    space: string;
    mode: "unchanged" | "incremental" | "full" | "write_only";
    /** write_only only: whether rows left from read_write were removed. */
    wrote?: boolean;
    notes: number;
    removed: number;
    sections: number;
    /**
     * Rows the first filter let through and Absicherung 1 refused. Zero
     * unless the first filter has a fault; each one is also a log line.
     */
    refused?: number;
  }[];
  /** Vectors asked for, and how many of them the model had to compute. */
  vectors: { asked: number; computed: number };
  /**
   * Nothing was read from git or written to a database in this pass:
   * every space at the commit already (a write_only space with nothing
   * left to remove counts as such), the directory too and already compared
   * with git. Such a pass writes no log line.
   */
  idle: boolean;
  /**
   * Whether the spaces wrote at the same time (ADR 0057): up to
   * PARALLEL_WRITE_NOTES notes read by the pass (ADR 0066).
   */
  together?: boolean;
}

interface Target {
  config: IndexerSpaceConfig;
  index: PostgresVecIndex;
}

// What a changed path asks of a pass (everything, one bundle, the metadata
// copy, or that note): `structureEffect` in operations/search-index.ts.

/**
 * Where the far end of an edge is: its file at the pass's commit. With
 * `prepare` (from the directory, ADR 0059) it knows only what it was asked
 * to prepare; every caller prepares the edges it then resolves.
 */
type Locator = ((ref: Ref) => string | undefined) & {
  prepare?: (edges: readonly UnresolvedEdge[]) => Promise<void>;
};

export class Indexer {
  private readonly targets: Target[];
  private catalog: { url: string; store: PostgresCatalog; compared: boolean } | undefined;
  private readonly embedder: CachingEmbedder;
  /**
   * The edges of every note under its blob hash (ADR 0053), in the same
   * database as the vector cache: the first configured space, which
   * `checkSpaces` holds to be the most closed one.
   */
  private readonly edgeCache: EdgeCache;
  private readonly log: (line: string) => void;
  /** One pass at a time; a request during a pass is served by the next. */
  private running: Promise<PassReport> | undefined;
  private forceFull = new Set<string>();
  /** Bundle ids to read again in the next pass (ADR 0064), and whose vectors to forget. */
  private reread = new Set<string>();
  private forgetVectorsOf = new Set<string>();
  /** Taken by the running pass from `reread`; given back if it fails. */
  /** Vectors forgotten by the last pass with `forgetVectors` (ADR 0064). */
  forgottenVectors = 0;
  private rereadNow: { bundles: Set<string>; forget: Set<string> } = { bundles: new Set(), forget: new Set() };
  /**
   * «Neu einlesen» reads the directory again too:
   * the comparison with git finds a file that differs, not rows that are
   * wrong for a file that does not (for example review facts worked out
   * by older code). Taken by the next directory pass.
   */
  private catalogFull = false;
  private policyAt: { commit: string; policy: TrustSpacePolicy } | undefined;

  private readonly lockPool: pg.Pool;

  constructor(private readonly opts: IndexerOptions) {
    const first = opts.spaces[0];
    if (first === undefined) {
      throw new Error("the index service needs at least one space database");
    }
    const script = opts.noteWorkers?.script === undefined ? noteWorkerScript() : opts.noteWorkers.script;
    const count = opts.noteWorkers?.count ?? noteWorkerCount();
    this.notePool = script && count > 0 ? new NotePool(script, count) : undefined;
    this.lockPool = new pg.Pool({ connectionString: first.url, max: 1 });
    // A lost idle connection must not end the process (as PostgresVecIndex).
    this.lockPool.on("error", () => undefined);
    this.log = opts.log ?? ((l) => console.error(`[taflux-indexer] ${l}`));
    // The vector cache lives in the most closed space's database; which one
    // that is, the policy says. Until the policy is read, the first
    // configured space is assumed and checked on the first pass.
    this.embedder = new CachingEmbedder(opts.embedder, first.url);
    this.edgeCache = new EdgeCache(first.url);
    this.targets = opts.spaces.map((config) => ({
      config,
      index: new PostgresVecIndex({
        url: config.url,
        embedder: this.embedder,
        // Every space hides edges whose far end it does not hold: in a
        // filtering space that end may be a section it does not admit, in
        // the closed one a quarantined section. A full rebuild left such
        // edges out; the indexer keeps them stored (so they return when the
        // far end does) and the read hides them.
        hideEdgesToMissing: true,
        ...(opts.coarseDimension !== undefined ? { coarseDimension: opts.coarseDimension } : {}),
        ...(opts.oversample !== undefined ? { oversample: opts.oversample } : {}),
        ...(opts.fts ? { fts: opts.fts } : {}),
      }),
    }));
  }

  /**
   * Brings every database up to HEAD. Calls during a pass do not start a
   * second one in parallel; they mark that another pass is due and get its
   * result.
   */
  async sync(
    opts: {
      full?: boolean;
      /**
       * «Bundle neu einlesen» (ADR 0064): every note of these bundles is read
       * again in the next pass, as if changed; nothing else.
       */
      bundles?: readonly string[];
      /** With `bundles`: forget their cached vectors first («Vektoren neu berechnen»). */
      forgetVectors?: boolean;
    } = {},
  ): Promise<PassReport> {
    // A call during a pass waits for it and then makes its own: the running
    // pass may have started before the commit this call is about.
    while (this.running) await this.running.catch(() => undefined);
    // «Read everything» is marked only now, for this call's own pass.
    // Marked before waiting, a pass already running would take the mark (it
    // reads it per space), and this call's pass would then find nothing to
    // do and report 0 notes.
    if (opts.full) {
      for (const t of this.targets) this.forceFull.add(t.config.name);
      this.catalogFull = true;
    }
    for (const b of opts.bundles ?? []) {
      this.reread.add(b);
      if (opts.forgetVectors) this.forgetVectorsOf.add(b);
    }
    this.running = this.pass();
    try {
      return await this.running;
    } finally {
      this.running = undefined;
    }
  }

  /**
   * One pass at a time per database, across processes (Entscheid 20): the
   * editor and the local agent may each run an index
   * service in their own process on the same database. Without this, two
   * passes could read the marker at the same time and write the same notes
   * twice, or the later one could set the marker back. A session-level
   * advisory lock on the most closed database (the first configured; see
   * `checkSpaces`), held for the whole pass. Within one process `sync`
   * already queues.
   */
  private async pass(): Promise<PassReport> {
    const lock = await this.lockPool.connect();
    try {
      await lock.query("SELECT pg_advisory_lock(hashtext('taflux-indexer'))");
      return await this.passLocked();
    } finally {
      await lock.query("SELECT pg_advisory_unlock(hashtext('taflux-indexer'))").catch(() => undefined);
      lock.release();
    }
  }

  private async passLocked(): Promise<PassReport> {
    this.rereadNow = { bundles: this.reread, forget: this.forgetVectorsOf };
    this.reread = new Set();
    this.forgetVectorsOf = new Set();
    try {
      return await this.passTaken();
    } catch (err) {
      // The request stands for the next pass.
      for (const b of this.rereadNow.bundles) this.reread.add(b);
      for (const b of this.rereadNow.forget) this.forgetVectorsOf.add(b);
      throw err;
    } finally {
      this.rereadNow = { bundles: new Set(), forget: new Set() };
    }
  }

  private async passTaken(): Promise<PassReport> {
    const head = await this.opts.git.head();
    if (!head) throw new Error("the repository has no commit yet");
    const tree = new GitTreeFileSystem(this.opts.git, head);
    // Parses of an earlier pass are not kept (memory): only within one.
    this.parsed = new Map();
    this.computed = new Map();
    this.notePoolFailed = false;
    this.gitMemo = new Map();
    const policy = await this.policy(tree, head);
    this.checkSpaces(policy);
    // The spaces whose rows a pass works out (not those that only write).
    this.passSpaces = policy.spaces.filter((s) => !(isFilteringSpace(s) && cloudAccessOf(s) === "write_only"));
    const report: PassReport = {
      commit: head,
      spaces: [],
      vectors: { asked: 0, computed: 0 },
      idle: false,
    };
    // The most closed space first: it fills the vector cache, the others
    // then find every vector there.
    const closed = mostClosedSpace(policy).name;
    this.closedUrl = this.targets.find((t) => t.config.name === closed)?.config.url;
    const ordered = [...this.targets].sort(
      (a, b) => Number(b.config.name === closed) - Number(a.config.name === closed),
    );
    // First every space works out its rows, one after another. Then the
    // directory starts writing, and beside it the vectors are worked out, in
    // the order of the spaces; then every space writes, at the same time
    // (ADR 0057). Each space writes its own database in one transaction. One
    // after another, the machine would wait: 26 of 29 s of a full pass at
    // 10 000 notes and two spaces were writing.
    //
    // The directory needs no vector and does not wait for them (ADR 0129):
    // when the embedding service is down, the editor still finds a new
    // section. It must not start before every space has worked out its rows:
    // they ask it for edges as of the commit before (`notesWithEdgesTo`).
    const deferred: DeferredWrite[] = [];
    // The spaces write at the same time up to PARALLEL_WRITE_NOTES notes
    // read by this pass (ADR 0066; ADR 0057 counted every note of the
    // repository): the rows held until the writing are those of the notes
    // the pass reads. A small pass so writes at the same time without
    // listing every file of the commit.
    const together =
      (await this.notesThisPassReads(tree, head)) <= (this.opts.parallelWriteNotes ?? PARALLEL_WRITE_NOTES);
    report.together = together;
    // Spaces that need a full pass go in portions, after the others
    // (ADR 0067).
    const full: { t: Target; space: TrustSpace }[] = [];
    for (const t of ordered) {
      // biome-ignore lint/style/noNonNullAssertion: checkSpaces(policy) above throws for a configured space the policy does not declare.
      const space = policy.spaces.find((s) => s.name === t.config.name)!;
      let r: Awaited<ReturnType<Indexer["passFor"]>>;
      try {
        r = await this.passFor(t, space, tree, head, {
          ...(together ? { defer: (w: DeferredWrite) => deferred.push(w) } : {}),
          portioned: true,
        });
      } catch (err) {
        // A large pass works out the vectors and writes in here. The
        // directory is brought to the commit all the same (ADR 0129).
        await this.catalogBesides(closed, tree, head);
        throw err;
      }
      if (r === NEEDS_FULL) {
        full.push({ t, space });
        continue;
      }
      report.spaces.push(r);
      report.vectors.asked += this.embedder.lastStats.asked;
      report.vectors.computed += this.embedder.lastStats.computed;
      this.embedder.lastStats = { asked: 0, computed: 0 };
    }
    // The directory (Teil C, Schritt 6) in the most closed space's database.
    const closedTarget = this.targets.find((t) => t.config.name === closed);
    let catalog: Promise<boolean>;
    if (full.length > 0) {
      // A full pass finds the far ends of the edges in the directory
      // (ADR 0067): it is brought to the commit first, and the pass stops
      // if that fails. The spaces keep their old rows; the next pass tries
      // again.
      let wrote = false;
      try {
        if (closedTarget) wrote = await this.catalogPass(closedTarget.config.url, tree, head);
      } catch (err) {
        this.log(`catalog: pass failed, full pass not started: ${(err as Error).message}`);
        if (err instanceof DirectoryWriteError) {
          operationalNoticesFor(this.opts.git.root).note("ops_full_pass_stopped");
        }
        throw err;
      }
      catalog = Promise.resolve(!wrote);
      report.spaces.push(...(await this.fullPassInPortions(full, tree, head, report.vectors)));
      const at = (name: string) => ordered.findIndex((t) => t.config.name === name);
      report.spaces.sort((a, b) => at(a.space) - at(b.space));
    } else {
      catalog = this.catalogBesides(closed, tree, head);
    }
    try {
      // In the order of the spaces (the most closed first fills the cache),
      // so that spaces writing at the same time never compute one twice.
      for (const d of deferred) {
        await d.warm();
        report.vectors.asked += this.embedder.lastStats.asked;
        report.vectors.computed += this.embedder.lastStats.computed;
        this.embedder.lastStats = { asked: 0, computed: 0 };
      }
    } catch (err) {
      await catalog;
      throw err;
    }
    // A space that fails does not stop the others: they finish their
    // transactions, and the pass then fails with the first error; the next
    // pass reads that space again (its marker stayed).
    const written = await Promise.allSettled(deferred.map((d) => d.write()));
    const catalogIdle = await catalog;
    await this.notHerePass(policy, tree, head);
    // The writes looked the vectors up in the cache once more: not counted.
    this.embedder.lastStats = { asked: 0, computed: 0 };
    const failed = written.find((w): w is PromiseRejectedResult => w.status === "rejected");
    if (failed) throw failed.reason;
    report.idle =
      catalogIdle &&
      report.vectors.asked === 0 &&
      report.spaces.every((s) => s.mode === "unchanged" || (s.mode === "write_only" && !s.wrote));
    // One line per pass that read or wrote something; none for a pass that
    // only found the databases at the commit. A line for every pass would,
    // with a check every 10 s (service.ts), make 8 640 identical lines a
    // day, among which a line that matters is hard to find. A failure
    // writes its own line
    // (service.ts «pass failed», «catalog: pass failed» above).
    if (!report.idle)
      this.log(
        `commit ${head.slice(0, 12)}: ` +
          report.spaces.map((s) => `${s.space} ${s.mode} (${s.notes} note(s), ${s.removed} removed)`).join(", ") +
          `; vectors computed ${report.vectors.computed} of ${report.vectors.asked}`,
      );
    return report;
  }

  /**
   * The directory (Teil C, Schritt 6) in the most closed space's database,
   * beside or after the search indexes. True: it had nothing to do. A failure
   * is logged and stops nothing; the directory catches up next pass.
   */
  private async catalogBesides(closed: string, tree: GitTreeFileSystem, head: string): Promise<boolean> {
    const target = this.targets.find((t) => t.config.name === closed);
    if (!target) return true;
    try {
      return !(await this.catalogPass(target.config.url, tree, head));
    } catch (err) {
      this.log(`catalog: pass failed: ${(err as Error).message}`);
      return false;
    }
  }

  /**
   * The terms for exception and contradiction at the commit of `tree`, read
   * again only when the vocabulary changed, as `bundlesAt` does. Reading it
   * is a git process of its own: most of the time `notHerePass` took.
   */
  private keptTerms: { commit: string; terms: PrecedenceTerms } | undefined;
  private async ruleTermsAt(tree: GitTreeFileSystem): Promise<PrecedenceTerms> {
    const kept = this.keptTerms;
    // A commit git does not know (history rewritten): read it.
    const changed =
      !kept ||
      (kept.commit !== tree.sha &&
        (await this.diffSince(kept.commit, tree.sha).then(
          (changes) => changes.some((c) => c.path === SCHEMA_VOCAB_PATH || c.from === SCHEMA_VOCAB_PATH),
          () => true,
        )));
    let terms = kept?.terms;
    if (changed || !terms) {
      const vocab = await loadVocabulary(tree);
      const exception = termForRole(vocab, "exception");
      const contradiction = termForRole(vocab, "contradiction");
      terms = { ...(exception ? { exception } : {}), ...(contradiction ? { contradiction } : {}) };
    }
    this.keptTerms = { commit: tree.sha, terms };
    return terms;
  }

  /**
   * At which rules a filtering space lacks the exception or contradiction
   * that belongs to them (ADR 0114): the whole list anew for every commit,
   * from the directory. There are few such edges, and working out which
   * rules a changed exception, level or approval touches would be where a
   * mistake goes unnoticed: as a hint that is missing.
   *
   * Which sections the space holds is asked of the closed database, by the
   * rule every row passes (`cloudRowRefusal`), never of the space's own: no
   * id of a secret section goes there, not even in a question. A failure
   * leaves the marker empty; the next pass tries again.
   */
  private async notHerePass(policy: TrustSpacePolicy, tree: GitTreeFileSystem, head: string): Promise<void> {
    try {
      const todo: { t: Target; space: TrustSpace }[] = [];
      for (const t of this.targets) {
        const space = policy.spaces.find((s) => s.name === t.config.name);
        if (!space || !guardFilters(space) || cloudAccessOf(space) === "write_only") continue;
        if ((await t.index.notHereCommit()) === head) continue;
        // A space whose pass failed is not at this commit: nothing to say.
        if ((await t.index.indexedCommit()) === head) todo.push({ t, space });
      }
      if (todo.length === 0 || !this.closedUrl) return;
      const store = this.directoryStore(this.closedUrl);
      // The directory failed in this pass (logged there): next time.
      if ((await store.indexedCommit()) !== head) return;
      const terms = await this.ruleTermsAt(tree);
      const edges = await store.precedenceEdges(
        [terms.exception, terms.contradiction].filter((r): r is string => r !== undefined),
      );
      const ids = [...new Set(edges.flatMap((e) => [e.src_id, e.dst_id]))];
      const admission = await this.target(mostClosedSpace(policy).name).index.admissionOf(ids);
      const sections = new Map(admission.map((a) => [`${a.file}#${a.section_id}`, a]));
      for (const { t, space } of todo) {
        const level = modelDisclosureFor(space);
        const rules =
          level === "L0"
            ? []
            : [
                ...rulesWithoutTheirException(edges, terms, (file, id) => {
                  const row = sections.get(`${file}#${id}`);
                  return row && cloudRowRefusal(space, row) === null;
                }).values(),
              ];
        await t.index.writeNotHere(
          head,
          rules.flatMap(({ file, section_id, not_here }) =>
            level === "L2"
              ? Object.entries(not_here).map(([kind, count]) => ({ file, section_id, kind, count }))
              : [{ file, section_id, kind: "any", count: null }],
          ),
        );
      }
    } catch (err) {
      this.log(`hidden exceptions: not written, next pass tries again: ${(err as Error).message}`);
    }
  }

  private async passFor(
    t: Target,
    space: TrustSpace,
    tree: GitTreeFileSystem,
    head: string,
    /**
     * `useCache: false`: neither read nor write `cache.note_edges`. For the
     * consistency check, which reports and changes nothing (ADR 0027).
     * `defer`: working out the vectors and writing are handed over instead of
     * done (ADR 0057, ADR 0129); without it this pass does both itself.
     * `portioned`: a full pass is not done here but answered `NEEDS_FULL`;
     * the service then does it in portions (ADR 0067). Without it (the
     * consistency check, which the tests compare with) every note at once.
     */
    opts: {
      useCache?: boolean;
      defer?: (work: DeferredWrite) => void;
      portioned?: boolean;
    } = {},
  ): Promise<PassReport["spaces"][number] | typeof NEEDS_FULL> {
    const useCache = opts.useCache !== false;
    const marker = await t.index.indexedCommit();
    // `cloud_access: write_only` (the default; Entscheid 13, Schritt 11):
    // the endpoint of this space reads no database, so nothing is written
    // into it, and what a switch from read_write left there is removed —
    // sections, edges and metadata, in one transaction.
    if (isFilteringSpace(space) && cloudAccessOf(space) === "write_only") {
      let wrote = false;
      if (marker !== head || (await t.index.hasSections())) {
        wrote = true;
      }
      const write = async (): Promise<void> => {
        if (wrote) {
          await t.index.applyChanges({
            notes: [],
            removed: [],
            commit: head,
            replaceAll: true,
            metaFiles: [],
            pruneEdgesToMissing: true,
            termUsage: [],
          });
        }
        this.forceFull.delete(t.config.name);
      };
      if (opts.defer) opts.defer({ warm: async () => undefined, write });
      else await write();
      return {
        space: space.name,
        mode: "write_only",
        wrote,
        notes: 0,
        removed: 0,
        sections: 0,
      };
    }
    const full = this.forceFull.has(t.config.name) || marker === null || !(await this.hasCommit(marker));
    // «Bundle neu einlesen» (ADR 0064): its notes, read as if changed.
    const reread = this.rereadNow.bundles;
    const rereadFiles =
      reread.size === 0
        ? []
        : await (async () => {
            const b = await this.bundlesAt(tree);
            // Each bundle's own folder (ADR 0066); the notes outside every
            // bundle, or a bundle at the root, need the whole list.
            const dirs = [...reread].map((id) => b.all().find((x) => x.bundle_id === id)?.path ?? "");
            const listed = dirs.some((d) => d === "")
              ? await tree.listFiles(".")
              : (await Promise.all(dirs.map((d) => tree.listFiles(d)))).flat();
            return listed.filter((p) => isKnowledgeFile(p) && reread.has(b.bundleOf(p)?.bundle_id ?? ""));
          })();
    let changes: ChangedPath[] = [];
    if (!full) {
      if (marker === head && rereadFiles.length === 0) {
        return {
          space: space.name,
          mode: "unchanged",
          notes: 0,
          removed: 0,
          sections: 0,
        };
      }
      changes = marker === head ? [] : await this.diffSince(marker, head);
    }
    // What the changed paths ask of the search index (ADR 0028): the
    // vocabulary, roles and repo settings do not change a
    // single row of it, only the metadata copy (reading everything again
    // for every file under `schema/` would cost 10 s at 2 000 notes).
    const effects = changes.flatMap((c) =>
      c.from !== undefined ? [structureEffect(c.path), structureEffect(c.from)] : [structureEffect(c.path)],
    );
    let structural = full || effects.includes("full");
    const metaChanged = effects.some((e) => e !== "none");

    const bundles = await this.bundlesAt(tree);
    // The blob hashes the pass needs, and the structure the edges depend on:
    // the key of `cache.note_edges` (ADR 0053, per note: ADR 0055).
    // A full pass, or one after a changed manifest, takes every file of the
    // commit (one `git ls-tree`, shared with the paths and the reads). A
    // small pass asks only for the notes it reads, their manifests and
    // `schema/` (ADR 0066): listing every file of the commit would grow
    // with them (+22 ms per pass at 100 000 notes).
    const whole = structural || effects.includes("bundle");
    const blobs = new Map<string, string>(whole ? await tree.blobs() : []);
    const need = async (paths: readonly string[]): Promise<void> => {
      if (whole) return;
      const ask = new Set<string>();
      for (const p of paths) {
        if (!blobs.has(p)) ask.add(p);
        const own = bundles.bundleOf(p);
        if (own) {
          const m = manifestPathFor(own.path);
          if (!blobs.has(m)) ask.add(m);
        }
      }
      if (ask.size > 0) for (const [k, v] of await tree.blobsOf([...ask])) blobs.set(k, v);
    };
    const structure = await this.once(tree, "edgeContext", async () =>
      // Only paths under `schema/` count (`edgeContextOf`): the same hash.
      edgeContextOf(whole ? blobs : await tree.blobsOf(await tree.listFiles("schema"))),
    );
    // The context depends on the note's folder only (its bundle): one hash
    // per folder, not per note (100 000 notes in one folder).
    const contextOfDir = new Map<string, string>();
    const keyOf = (path: string): EdgeCacheKey | undefined => {
      const blob = blobs.get(path);
      if (!blob) return undefined;
      const dir = path.slice(0, Math.max(0, path.lastIndexOf("/")));
      let context = contextOfDir.get(dir);
      if (context === undefined) {
        context = noteEdgeContext(structure, path, bundles, blobs);
        contextOfDir.set(dir, context);
      }
      return { blob, path, context };
    };

    // A changed manifest (ADR 0055): the pass for that bundle. Every note
    // whose bundle differs from the read commit's (its path or its
    // manifest) counts as changed, and so does every id in it. Undefined:
    // a manifest was unreadable or a note was in several bundles, before or
    // after; then everything.
    let moved: string[] = [];
    if (!structural && effects.includes("bundle")) {
      // biome-ignore lint/style/noNonNullAssertion: structural is false here, and full (part of structural) is true when marker is null.
      const found = await this.notesWhoseBundleChanged(tree, marker!, bundles, blobs);
      if (found === undefined) structural = true;
      else moved = found;
    }
    if (structural && opts.portioned) return NEEDS_FULL;
    // Edge targets are written as `taflux://bnd_…/sec-…`: in which file is that
    // section at `head`? A full pass reads every note anyway and finds
    // out from them (all at once, one git call). A small pass asks the
    // directory where each section was at the commit it has read, and
    // corrects that by the notes changed since (Schritt 10:
    // reading and parsing every note was 1.4 of the 1.6 s a small pass took
    // at 1 000 notes). Without a usable directory, every note.
    const locate = await this.once(tree, "locate", async (): Promise<Locator> => {
      const quick = structural ? undefined : await this.locatorFromDirectory(tree, head, bundles);
      if (quick) return quick;
      const every = (await tree.listFiles(".")).filter(isKnowledgeFile);
      await tree.prefetch(every);
      await need(every);
      await this.workOut(tree, every, blobs, bundles);
      return sectionLocator(tree, bundles, undefined, this.idsOnly);
    });

    // Every note of the commit, only where it is needed (ADR 0066): a full
    // pass, and edges when the directory cannot name the notes to read.
    const allNotes = async (): Promise<string[]> => (await tree.listFiles(".")).filter(isKnowledgeFile);
    let toRead: string[];
    let removed: string[];
    if (structural) {
      toRead = await allNotes();
      removed = [];
    } else {
      toRead = changes.filter((c) => c.status !== "D" && isKnowledgeFile(c.path)).map((c) => c.path);
      // The notes of a bundle whose manifest changed, as modified notes
      // (ADR 0055): for the pass before the commit (term counts) and the
      // ids whose place changed.
      const named = new Set(changes.flatMap((c) => (c.from ? [c.path, c.from] : [c.path])));
      const rebundled = moved.filter((rel) => !named.has(rel));
      toRead.push(...rebundled);
      changes = [...changes, ...rebundled.map((rel): ChangedPath => ({ status: "M", path: rel }))];
      // Read again on request (ADR 0064): as modified, their ids stay where they are.
      const again = rereadFiles.filter((rel) => !named.has(rel) && !rebundled.includes(rel));
      toRead.push(...again);
      changes = [...changes, ...again.map((rel): ChangedPath => ({ status: "M", path: rel }))];
      removed = changes.flatMap((c) =>
        c.status === "D" && isKnowledgeFile(c.path)
          ? [c.path]
          : c.status === "R" && c.from && isKnowledgeFile(c.from)
            ? [c.from]
            : [],
      );
    }

    /** What this pass worked out from a note's text, for the cache. */
    const computed: (EdgeCacheKey & { edges: UnresolvedEdge[] })[] = [];
    const notes: NoteRows[] = [];
    const texts = new Map<string, string>();
    // With one git process for all (a full pass has them from `locate`
    // already). One `git show` each would go unnoticed with a few changed
    // notes, but take 91 of 140 s for the pass for a bundle of 10 000
    // notes (ADR 0055), and the same for any commit that changes thousands
    // of notes.
    await tree.prefetch(toRead);
    await need(toRead);
    await this.workOut(tree, toRead, blobs, bundles);
    const refsOf: UnresolvedEdge[][] = [];
    for (const rel of toRead) {
      const md = await tree.readFile(rel);
      if (md === null) continue;
      texts.set(rel, md);
      const r = this.rowsAndRefsFor(rel, md, bundles, space, locate);
      notes.push(r.rows);
      refsOf.push(r.refs);
      const key = keyOf(rel);
      if (key) computed.push({ ...key, edges: r.refs });
    }
    // From the directory, the far ends are looked up once they are known
    // (ADR 0059), then the edges resolved again.
    if (locate.prepare) {
      await locate.prepare(refsOf.flat());
      notes.forEach((n, i) => {
        // biome-ignore lint/style/noNonNullAssertion: refsOf gets one entry for each note pushed to notes, in the same order.
        n.edges = resolveEdges(refsOf[i]!, locate);
      });
    }

    // A filtering space (Absicherung 1, Entscheid 22; entwurf §2.11):
    //  - every row passes a second, independently written check before it
    //    goes in (`cloudRowRefusal`); a refused row is left out and logged;
    //  - no edge may name a section the database does not hold: deleted in
    //    the same transaction (`pruneEdgesToMissing`). Stored and only
    //    hidden on reading, such edges would leave ids of sections the
    //    space does not admit in the database;
    //  - since such edges are gone, a section the space admits for the
    //    first time brings back the edges pointing at it only if every
    //    note's edges are computed again: done then (costly — every note
    //    is read; with the directory of part C only the notes pointing at
    //    it).
    const filtering = guardFilters(space);
    let refused = 0;
    if (filtering) {
      for (const n of notes) {
        n.entries = n.entries.filter((e) => {
          const why = cloudRowRefusal(space, e);
          if (why) {
            refused += 1;
            this.log(`Absicherung 1: ${space.name}: ${n.file}#${e.section_id} not written (${why})`);
          }
          return why === null;
        });
      }
    }
    // The edges of other notes whose far end may now be elsewhere (ADR 0054).
    // The far end of `taflux://bnd_…/sec-…` is found by the
    // section id, so only edges pointing at an id whose place changed can
    // change: an id of a note added, removed or renamed, an id that came
    // into or went out of a note, and in a filtering space an id it admits
    // for the first time (its edges were pruned while it was not admitted).
    // Their rows are written anew from the cache (ADR 0053); every other row
    // stays as it is. Deleting and writing again every note's edges would
    // cost 180 000 rows, 6.7 of 8 s at 10 000 notes (ADR 0054, Context).
    const changedIds = structural
      ? new Set<string>()
      : // biome-ignore lint/style/noNonNullAssertion: structural is false here, and full (part of structural) is true when marker is null.
        await this.idsWhosePlaceChanged(t, tree, marker!, changes, notes, texts, filtering, new Set(moved));
    let retarget: { ids: string[]; edges: EdgeEntry[] } | undefined;
    if (changedIds.size > 0) {
      const own = new Set([...notes.map((n) => n.file), ...removed]);
      // Only the notes that may hold an edge to one of these ids, from the
      // directory at this space's marker (ADR 0059): every other note is
      // unchanged since then and points at none of them. Reading every
      // note's edges would cost 1.3 s of a write at 100 000 notes.
      // biome-ignore lint/style/noNonNullAssertion: changedIds is empty when structural is true; otherwise full is false, and full is true when marker is null.
      const narrowed = await this.notesWithEdgesTo(marker!, [...changedIds]);
      if (narrowed) await need(narrowed);
      const rest = narrowed
        ? narrowed.filter((rel) => !own.has(rel) && blobs.has(rel) && isKnowledgeFile(rel))
        : (await allNotes()).filter((rel) => !own.has(rel));
      if (!narrowed) await need(rest);
      const cached = useCache
        ? await this.cachedEdges(
            space.name,
            rest.flatMap((rel) => keyOf(rel) ?? []),
          )
        : new Map<string, UnresolvedEdge[]>();
      await tree.prefetch(rest.filter((rel) => !cached.has(rel)));
      const pointing: UnresolvedEdge[] = [];
      for (const rel of rest) {
        let refs = cached.get(rel);
        if (!refs) {
          const md = await tree.readFile(rel);
          if (md === null) continue;
          refs = this.rowsAndRefsFor(rel, md, bundles, space, locate).refs;
          const key = keyOf(rel);
          if (key) computed.push({ ...key, edges: refs });
        }
        for (const e of refs) if (changedIds.has(e.ref.sectionId)) pointing.push(e);
      }
      await locate.prepare?.(pointing);
      retarget = { ids: [...changedIds], edges: resolveEdges(pointing, locate) };
    }

    // The metadata files (`meta_files`, docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-4e06a1b) change only with a structural path; written then,
    // and once into a database that has none yet. Same transaction as the
    // sections: both from `head`. Only for an endpoint without the folder
    // (ADR 0031): every space but the most closed one, whose endpoints have
    // the folder (ADR 0034). A copy left there is emptied once.
    const metaFiles = this.isMostClosed(t.config.name)
      ? (await t.index.metaFiles()).length > 0
        ? []
        : undefined
      : structural || metaChanged || (await t.index.metaFiles()).length === 0
        ? await this.metaFilesAt(tree, head)
        : undefined;
    // The term counts of a filtering space (`term_usage`, docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-30dad5a Frage 7, §9.4), only over what it admits.
    const termUsage = isFilteringSpace(space)
      ? await this.termUsageFor(t, space, {
          structural,
          marker,
          tree,
          changes,
          notes,
          texts,
          bundles,
          locate,
        })
      : undefined;
    // «Vektoren neu berechnen» for a bundle (ADR 0064): once per pass, in
    // the first space (the most closed); the others then find the new ones.
    const forget = this.rereadNow.forget;
    if (forget.size > 0) {
      const inputs = notes
        .filter((n) => forget.has(bundles.bundleOf(n.file)?.bundle_id ?? ""))
        .flatMap((n) => n.entries.map((e) => sectionEmbeddingInput(e)));
      this.forgottenVectors += await this.embedder.forgetInputs(inputs);
      this.rereadNow.forget = new Set();
    }
    const write = async (): Promise<void> => {
      await t.index.applyChanges({
        notes,
        removed,
        commit: head,
        ...(structural ? { replaceAll: true } : {}),
        ...(retarget ? { retarget } : {}),
        ...(metaFiles ? { metaFiles } : {}),
        ...(filtering ? { pruneEdgesToMissing: true } : {}),
        ...(termUsage ? { termUsage } : {}),
      });
      if (useCache) {
        await this.storeEdges(
          space.name,
          computed,
          structural ? [...blobs.keys()].filter(isKnowledgeFile).flatMap((p) => keyOf(p) ?? []) : undefined,
        );
      }
      this.forceFull.delete(t.config.name);
    };
    if (opts.defer) {
      opts.defer({ warm: () => t.index.warmVectors(notes.flatMap((n) => n.entries)), write });
    } else {
      await write();
    }
    return {
      space: space.name,
      mode: structural ? "full" : "incremental",
      notes: notes.length,
      removed: removed.length,
      sections: notes.reduce((n, x) => n + x.entries.length, 0),
      ...(filtering ? { refused } : {}),
    };
  }

  /**
   * A full pass in portions (ADR 0067), for every space that needs one, at
   * once: each portion of notes is read from git and worked out once (the
   * workers work it out for every space), written into each space's open
   * transaction, and let go. The far ends of the edges come from the
   * directory, which `passTaken` brought to `head` first, as in a small
   * pass (ADR 0059): every note at once (`sectionLocator`) is what held
   * the memory. Each space commits at the end; until then a reader sees
   * its old rows, as before. A space whose writing fails rolls back and
   * stops neither the others (ADR 0057) nor the pass; the pass then fails
   * with its error, and the next pass reads that space again. If reading
   * or working out fails, every space rolls back.
   */
  private async fullPassInPortions(
    full: readonly { t: Target; space: TrustSpace }[],
    tree: GitTreeFileSystem,
    head: string,
    vectors: PassReport["vectors"],
  ): Promise<PassReport["spaces"]> {
    const bundles = await this.bundlesAt(tree);
    const blobs = await tree.blobs();
    const structure = edgeContextOf(blobs);
    const contextOfDir = new Map<string, string>();
    const keyOf = (path: string): EdgeCacheKey | undefined => {
      const blob = blobs.get(path);
      if (!blob) return undefined;
      const dir = path.slice(0, Math.max(0, path.lastIndexOf("/")));
      let context = contextOfDir.get(dir);
      if (context === undefined) {
        context = noteEdgeContext(structure, path, bundles, blobs);
        contextOfDir.set(dir, context);
      }
      return { blob, path, context };
    };
    const all = (await tree.listFiles(".")).filter(isKnowledgeFile);
    const size = Math.max(1, this.opts.portionNotes ?? FULL_PASS_PORTION);
    const forget = this.rereadNow.forget;
    const per = full.map(({ t, space }) => ({
      t,
      space,
      filtering: guardFilters(space),
      counter: isFilteringSpace(space) ? this.termCounter(space) : undefined,
      report: { space: space.name, mode: "full" as const, notes: 0, removed: 0, sections: 0, refused: 0 },
      writer: undefined as FullWrite | undefined,
      failed: undefined as { error: unknown } | undefined,
    }));
    const live = () => per.filter((x) => !x.failed);
    /** A space's write failed: rolled back, left out from now on. */
    const fail = async (x: (typeof per)[number], error: unknown): Promise<void> => {
      x.failed = { error };
      this.log(`full pass: ${x.space.name}: writing failed, rolled back: ${(error as Error).message}`);
      await x.writer?.abort();
    };
    try {
      for (const x of per) {
        try {
          x.writer = await x.t.index.beginFullWrite();
        } catch (err) {
          await fail(x, err);
        }
      }
      for (let i = 0; i < all.length && live().length > 0; i += size) {
        const part = all.slice(i, i + size);
        await tree.prefetch(part);
        await this.workOut(tree, part, blobs, bundles);
        // A new one per portion: it keeps what it looked up.
        const locate = await this.locatorFromDirectory(tree, head, bundles);
        if (!locate?.prepare) {
          throw new Error("full pass: the directory cannot name the far ends of the edges");
        }
        const texts = new Map<string, string>();
        for (const rel of part) {
          const md = await tree.readFile(rel);
          if (md !== null) texts.set(rel, md);
        }
        const rowsOf = new Map<string, NoteRows[]>();
        for (const x of live()) {
          const notes: NoteRows[] = [];
          const refsOf: UnresolvedEdge[][] = [];
          const computed: (EdgeCacheKey & { edges: UnresolvedEdge[] })[] = [];
          for (const [rel, md] of texts) {
            const r = this.rowsAndRefsFor(rel, md, bundles, x.space, locate);
            notes.push(r.rows);
            refsOf.push(r.refs);
            const key = keyOf(rel);
            if (key) computed.push({ ...key, edges: r.refs });
          }
          await locate.prepare(refsOf.flat());
          notes.forEach((n, k) => {
            // biome-ignore lint/style/noNonNullAssertion: refsOf gets one entry for each note pushed to notes, in the same order.
            n.edges = resolveEdges(refsOf[k]!, locate);
          });
          // Counted before Absicherung 1 takes rows out: the counter admits
          // on its own, as `termUsageFor`.
          // biome-ignore lint/style/noNonNullAssertion: each note was made from an entry of texts, under that entry's path.
          for (const n of notes) x.counter?.add(n, texts.get(n.file)!, 1);
          if (x.filtering) {
            for (const n of notes) {
              n.entries = n.entries.filter((e) => {
                const why = cloudRowRefusal(x.space, e);
                if (why) {
                  x.report.refused += 1;
                  this.log(`Absicherung 1: ${x.space.name}: ${n.file}#${e.section_id} not written (${why})`);
                }
                return why === null;
              });
            }
          }
          rowsOf.set(x.space.name, notes);
          x.report.notes += notes.length;
          x.report.sections += notes.reduce((n, y) => n + y.entries.length, 0);
          // The cache before the rows commit: an entry follows from its key
          // (blob, path, context) alone, so it is right whatever happens to
          // the transaction (ADR 0067).
          await this.storeEdges(x.space.name, computed, undefined);
        }
        // «Vektoren neu berechnen» for a bundle (ADR 0064), in the first
        // space (the most closed), as `passFor`.
        if (forget.size > 0) {
          const inputs = (rowsOf.get(live()[0]?.space.name ?? "") ?? [])
            .filter((n) => forget.has(bundles.bundleOf(n.file)?.bundle_id ?? ""))
            .flatMap((n) => n.entries.map((e) => sectionEmbeddingInput(e)));
          this.forgottenVectors += await this.embedder.forgetInputs(inputs);
        }
        // The vectors in the order of the spaces (the most closed first fills
        // the cache), then every space writes at the same time (ADR 0057).
        // `lastStats` holds the last call only: read after each.
        for (const x of live()) {
          // biome-ignore lint/style/noNonNullAssertion: rowsOf got an entry for every space live when the rows were worked out, and live() only shrinks.
          await x.t.index.warmVectors(rowsOf.get(x.space.name)!.flatMap((n) => n.entries));
          vectors.asked += this.embedder.lastStats.asked;
          vectors.computed += this.embedder.lastStats.computed;
          this.embedder.lastStats = { asked: 0, computed: 0 };
        }
        const writing = live();
        // biome-ignore lint/style/noNonNullAssertion: a space is live only while it has not failed, and beginFullWrite either set its writer or failed it. rowsOf has an entry for each live space.
        const added = await Promise.allSettled(writing.map((x) => x.writer!.add(rowsOf.get(x.space.name)!)));
        for (let k = 0; k < writing.length; k++) {
          // biome-ignore lint/style/noNonNullAssertion: Promise.allSettled gives one result per element of the array it was given, in order.
          const a = added[k]!;
          // biome-ignore lint/style/noNonNullAssertion: Promise.allSettled gives one result per element of the array it was given, in order.
          if (a.status === "rejected") await fail(writing[k]!, a.reason);
        }
        this.embedder.lastStats = { asked: 0, computed: 0 };
        // Let the portion go.
        tree.forget(part);
        for (const rel of part) {
          this.computed.delete(rel);
          this.parsed.delete(rel);
        }
      }
      if (forget.size > 0) this.rereadNow.forget = new Set();
      const finishing = live();
      const finished = await Promise.allSettled(
        finishing.map(async (x) => {
          const metaFiles = this.isMostClosed(x.t.config.name)
            ? (await x.t.index.metaFiles()).length > 0
              ? []
              : undefined
            : await this.metaFilesAt(tree, head);
          // biome-ignore lint/style/noNonNullAssertion: a space is live only while it has not failed, and beginFullWrite either set its writer or failed it.
          await x.writer!.finish({
            commit: head,
            ...(metaFiles ? { metaFiles } : {}),
            ...(x.filtering ? { pruneEdgesToMissing: true } : {}),
            ...(x.counter ? { termUsage: x.counter.result() } : {}),
          });
        }),
      );
      for (let k = 0; k < finishing.length; k++) {
        // biome-ignore lint/style/noNonNullAssertion: Promise.allSettled gives one result per element of the array it was given, in order.
        const f = finished[k]!;
        // biome-ignore lint/style/noNonNullAssertion: Promise.allSettled gives one result per element of the array it was given, in order.
        if (f.status === "rejected") await fail(finishing[k]!, f.reason);
      }
    } catch (err) {
      await Promise.all(per.map((x) => x.writer?.abort()));
      throw err;
    }
    const keep = all.flatMap((p) => keyOf(p) ?? []);
    for (const x of live()) {
      await this.storeEdges(x.space.name, [], keep);
      this.forceFull.delete(x.t.config.name);
    }
    const failed = per.find((x) => x.failed)?.failed;
    if (failed) throw failed.error;
    return per.map((x) => {
      const { refused, ...rest } = x.report;
      return x.filtering ? { ...rest, refused } : rest;
    });
  }

  /**
   * The term counts of a filtering space after this pass (§6 Frage 7):
   * every term of a section the space admits (and written, after
   * Absicherung 1), and the note's own type and tags when at least one of
   * its sections is admitted — never a term of a note the space does not
   * see at all. After a full pass counted from every note; otherwise the
   * stored counts, less what the changed notes held at the marker, plus
   * what they hold now. Without stored counts (a database of an older
   * layout) every note is counted once.
   */
  private async termUsageFor(
    t: Target,
    space: TrustSpace,
    p: {
      structural: boolean;
      marker: string | null;
      tree: GitTreeFileSystem;
      changes: ChangedPath[];
      notes: NoteRows[];
      texts: Map<string, string>;
      bundles: Awaited<ReturnType<typeof loadBundleMap>>;
      locate: Locator;
    },
  ): Promise<{ kind: string; term: string; count: number }[]> {
    const counter = this.termCounter(space);
    const add = counter.add;
    const stored = p.structural ? undefined : await t.index.termUsage();
    if (p.structural || !stored || (stored.counts.length === 0 && (await t.index.hasSections())) || p.marker === null) {
      const tree = p.tree;
      for (const rel of (await tree.listFiles(".")).filter(isKnowledgeFile)) {
        const md = p.texts.get(rel) ?? (await tree.readFile(rel));
        if (md === null) continue;
        add(this.rowsFor(rel, md, p.bundles, space, p.locate), md, 1);
      }
    } else {
      for (const u of stored.counts) counter.set(u.kind, u.term, u.count);
      const before = new GitTreeFileSystem(this.opts.git, p.marker);
      const old = new Set<string>();
      for (const c of p.changes) {
        if (c.status !== "A" && isKnowledgeFile(c.from ?? c.path)) old.add(c.from ?? c.path);
      }
      // With one git process, as the notes at `head` (see `passFor`).
      await before.prefetch([...old]);
      for (const rel of old) {
        const md = await before.readFile(rel);
        if (md === null) continue;
        add(this.rowsFor(rel, md, p.bundles, space, p.locate), md, -1);
      }
      // biome-ignore lint/style/noNonNullAssertion: each of p.notes was made from an entry of p.texts, under that entry's path (passFor).
      for (const n of p.notes) add(n, p.texts.get(n.file)!, 1);
    }
    return counter.result();
  }

  /**
   * Counts terms as a filtering space admits them (§6 Frage 7): `add` one
   * note's rows with its text, +1 or −1; `result` the counts above 0. For
   * `termUsageFor` and, portion by portion, a full pass (ADR 0067).
   */
  private termCounter(space: TrustSpace): {
    add: (rows: NoteRows, md: string, sign: 1 | -1) => void;
    set: (kind: string, term: string, count: number) => void;
    result: () => { kind: string; term: string; count: number }[];
  } {
    const counts = new Map<string, number>();
    const key = (kind: string, term: string) => `${kind}\u0000${term}`;
    const add = (rows: NoteRows, md: string, sign: 1 | -1): void => {
      const admitted = new Set(
        rows.entries.filter((e) => !guardFilters(space) || cloudRowRefusal(space, e) === null).map((e) => e.section_id),
      );
      if (admitted.size === 0) return;
      // From a worker when one worked the text out (ADR 0056), else from the
      // parse the pass holds for this text. A text before the commit
      // (sign -1) is parsed here again (`readView`): it is not held.
      const held = this.parsed.get(rows.file);
      const terms =
        this.computedFor(rows.file, md)?.terms ??
        termsOfParsed(held && held.md === md ? held.parsed : parseDocument(md));
      for (const u of terms) {
        if (u.section_id !== null && !admitted.has(u.section_id)) continue;
        const k = key(u.kind, u.term);
        counts.set(k, (counts.get(k) ?? 0) + sign);
      }
    };
    return {
      add,
      set: (kind, term, count) => counts.set(key(kind, term), count),
      result: () =>
        [...counts]
          .filter(([, n]) => n > 0)
          .map(([k, count]) => {
            const [kind, term] = k.split("\u0000") as [string, string];
            return { kind, term, count };
          }),
    };
  }

  /** The metadata files at `commit`, read once per pass for every space. */
  private async metaFilesAt(tree: GitTreeFileSystem, commit: string): Promise<{ path: string; content: string }[]> {
    if (this.metaAt?.commit !== commit) {
      this.metaAt = { commit, files: await metaFilesOf(tree) };
    }
    return this.metaAt.files;
  }

  private metaAt: { commit: string; files: { path: string; content: string }[] } | undefined;

  /** One note's sections and edges as `space` admits them. */
  /**
   * What every space of one pass computes the same from the same commit,
   * once per pass (Schritt 10): the bundle map, where each
   * section lives (a read of every note), each note parsed. Before, each
   * space did it again: at 1000 notes 6.7 s per space for parsing alone.
   * Kept only for the tree (commit) it was made for.
   */
  private memo: { tree: GitTreeFileSystem; values: Map<string, Promise<unknown>> } | undefined;
  private once<T>(tree: GitTreeFileSystem, key: string, make: () => Promise<T>): Promise<T> {
    if (this.memo?.tree !== tree) this.memo = { tree, values: new Map() };
    let p = this.memo.values.get(key) as Promise<T> | undefined;
    if (!p) {
      p = make();
      this.memo.values.set(key, p);
      // A failed computation is not kept: the next asks again.
      p.catch(() => this.memo?.values.delete(key));
    }
    return p;
  }
  /**
   * git answers that do not change within a pass, asked once per pass:
   * both spaces, the section locator and the directory each
   * asked whether the marker is a commit and what changed since, the same
   * marker and HEAD each time — eight git processes where two do. A commit
   * and the difference between two commits never change; the memo is
   * dropped at the start of every pass anyway (memory).
   */
  private gitMemo = new Map<string, Promise<unknown>>();
  private memoGit<T>(key: string, ask: () => Promise<T>): Promise<T> {
    let p = this.gitMemo.get(key) as Promise<T> | undefined;
    if (!p) {
      p = ask();
      this.gitMemo.set(key, p);
      p.catch(() => this.gitMemo.delete(key));
    }
    return p;
  }
  private hasCommit(sha: string): Promise<boolean> {
    return this.memoGit(`has\u0000${sha}`, () => this.opts.git.hasCommit(sha));
  }
  private diffSince(from: string, to: string): Promise<ChangedPath[]> {
    return this.memoGit(`diff\u0000${from}\u0000${to}`, () => this.opts.git.diffNameStatus(from, to));
  }

  /**
   * The bundle map at a commit (ADR 0066): the one of the last commit it
   * was read for, if no manifest and not `schema/roles.md` changed between
   * the two (`git diff`); else read from the commit's manifests, which needs
   * the list of every file. The server keeps its map the same way
   * (`committedBundleMap`, ADR 0060). Once per view of a commit.
   */
  private keptBundles: { commit: string; map: Promise<BundleMap> } | undefined;
  private bundlesAt(tree: GitTreeFileSystem): Promise<BundleMap> {
    return this.once(tree, "bundles", async () => {
      const kept = this.keptBundles;
      if (kept?.commit === tree.sha) return kept.map;
      if (kept) {
        try {
          const changes = await this.diffSince(kept.commit, tree.sha);
          const touches = changes.some((c) =>
            [c.path, c.from].some((p) => p !== undefined && (MAP_FILE_RE.test(p) || p === "schema/roles.md")),
          );
          if (!touches) {
            const map = await kept.map;
            this.keptBundles = { commit: tree.sha, map: Promise.resolve(map) };
            return map;
          }
        } catch {
          // A commit git does not know: read it.
        }
      }
      const map = loadBundleMap(tree);
      this.keptBundles = { commit: tree.sha, map };
      map.catch(() => {
        if (this.keptBundles?.map === map) this.keptBundles = undefined;
      });
      return map;
    });
  }

  /**
   * How many notes this pass reads, at most over the spaces (ADR 0066): the
   * notes changed since a space's marker; every note of the commit for a
   * full pass, a pass after a changed manifest or «Bundle neu einlesen»,
   * which list every file anyway. Decides whether the spaces write at the
   * same time (ADR 0057).
   */
  private async notesThisPassReads(tree: GitTreeFileSystem, head: string): Promise<number> {
    const every = async (): Promise<number> => (await tree.listFiles(".")).filter(isKnowledgeFile).length;
    if (this.rereadNow.bundles.size > 0) return every();
    let most = 0;
    for (const t of this.targets) {
      const marker = await t.index.indexedCommit();
      if (this.forceFull.has(t.config.name) || marker === null || !(await this.hasCommit(marker))) return every();
      if (marker === head) continue;
      const changes = await this.diffSince(marker, head);
      const effects = changes.flatMap((c) =>
        c.from !== undefined ? [structureEffect(c.path), structureEffect(c.from)] : [structureEffect(c.path)],
      );
      if (effects.includes("full") || effects.includes("bundle")) return every();
      most = Math.max(most, changes.filter((c) => c.status !== "D" && isKnowledgeFile(c.path)).length);
    }
    return most;
  }

  /**
   * `sectionLocator` for `head` from the directory: each section's file at
   * the directory's marker, with the notes changed since read from git.
   * The same answer as reading every note: for an id in several files the
   * last in path order wins, as there. Undefined when the directory cannot
   * answer (none yet, other format, marker not in this history).
   *
   * It looks up only the far ends it is asked to `prepare` (ADR 0059):
   * reading the place of every section of the directory would cost 0.5 s
   * of a write at 100 000 notes.
   */
  private async locatorFromDirectory(
    tree: GitTreeFileSystem,
    head: string,
    bundles: Awaited<ReturnType<typeof loadBundleMap>>,
  ): Promise<Locator | undefined> {
    const url = this.closedUrl;
    if (!url) return undefined;
    const store = this.directoryStore(url);
    let changes: ChangedPath[];
    try {
      const marker = await store.indexedCommit();
      if (!marker || (await store.layout()) !== CATALOG_LAYOUT) return undefined;
      if (marker !== head && !(await this.hasCommit(marker))) return undefined;
      changes = marker === head ? [] : await this.diffSince(marker, head);
    } catch {
      return undefined;
    }
    const stale = new Set(changes.flatMap((c) => (c.from ? [c.path, c.from] : [c.path])));
    // A section the directory holds under another bundle id than its
    // file has now: the manifest changed (ADR 0055). The note is read
    // again like a changed one. One look-up per folder.
    const idOfDir = new Map<string, string | undefined>();
    const idNow = (path: string) => {
      const dir = path.slice(0, Math.max(0, path.lastIndexOf("/")));
      if (!idOfDir.has(dir)) idOfDir.set(dir, bundles.bundleOf(path)?.bundle_id);
      return idOfDir.get(dir);
    };
    const pairs: [string, string][] = [];
    const read = new Set<string>();
    const readFresh = async (rels: readonly string[]): Promise<void> => {
      const todo = rels.filter((r) => !read.has(r));
      for (const r of todo) read.add(r);
      await tree.prefetch(todo);
      for (const rel of todo) {
        const text = await tree.readFile(rel);
        const bundle = bundles.bundleOf(rel);
        if (text === null || !bundle) continue;
        for (const s of this.parseOnce(rel, text).sections) {
          if (s.id) pairs.push([`${bundle.bundle_id}:${s.id}`, rel]);
        }
      }
    };
    let where = new Map<string, string>();
    // In path order, the last one wins (as `sectionLocator` over the
    // sorted file list).
    const settle = () => {
      pairs.sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
      where = new Map(pairs);
    };
    await readFresh(changes.filter((c) => c.status !== "D" && isKnowledgeFile(c.path)).map((c) => c.path));
    settle();
    const asked = new Set<string>();
    const locate: Locator = (ref) =>
      ref.file || (ref.bundleId ? where.get(`${ref.bundleId}:${ref.sectionId}`) : undefined);
    locate.prepare = async (edges) => {
      const ids = [
        ...new Set(
          edges.flatMap((e) => (!e.ref.file && e.ref.bundleId && !asked.has(e.ref.sectionId) ? [e.ref.sectionId] : [])),
        ),
      ];
      if (ids.length === 0) return;
      for (const id of ids) asked.add(id);
      const rebundled: string[] = [];
      for (const r of await store.sectionPlacesOf(ids)) {
        if (stale.has(r.path) || read.has(r.path)) continue;
        if (idNow(r.path) !== r.bundle_id) {
          rebundled.push(r.path);
          continue;
        }
        pairs.push([`${r.bundle_id}:${r.section_id}`, r.path]);
      }
      await readFresh(rebundled);
      settle();
    };
    return locate;
  }

  /**
   * The notes that may hold an edge to one of these ids, from the directory
   * (ADR 0059), when it is at `marker`; undefined when it cannot answer:
   * then every note, as before.
   */
  private async notesWithEdgesTo(marker: string, ids: readonly string[]): Promise<string[] | undefined> {
    const url = this.closedUrl;
    if (!url) return undefined;
    const store = this.directoryStore(url);
    try {
      if ((await store.indexedCommit()) !== marker || (await store.layout()) !== CATALOG_LAYOUT) {
        return undefined;
      }
      return await store.pathsWithEdgesTo(ids);
    } catch {
      return undefined;
    }
  }

  /** The directory's store, kept for the next passes (as `catalogPass`). */
  private directoryStore(url: string): PostgresCatalog {
    if (this.catalog?.url !== url) {
      void this.catalog?.store.close();
      this.catalog = { url, store: new PostgresCatalog(url), compared: false };
    }
    return this.catalog.store;
  }
  /** The most closed space's database: the directory lives there. */
  private closedUrl: string | undefined;
  private isMostClosed(name: string): boolean {
    return this.targets.find((t) => t.config.url === this.closedUrl)?.config.name === name;
  }

  private parsed = new Map<string, { md: string; parsed: ParsedDocument }>();
  /** Each text parsed once per pass (`parseDocument`), whoever asks. */
  private parseOnce = (rel: string, md: string): ParsedDocument => {
    let hit = this.parsed.get(rel);
    if (!hit || hit.md !== md) {
      hit = { md, parsed: parseDocument(md) };
      this.parsed.set(rel, hit);
    }
    return hit.parsed;
  };

  /**
   * The section ids whose place may have changed between `marker` and the
   * commit of `tree` (ADR 0054): every id of a note added, removed or
   * renamed (before and after), the ids that came into or went out of a
   * modified note, and in a filtering space the ids it admits for the first
   * time. An id that stays in the same note keeps its place: edges to it
   * are not touched, unless the note's bundle changed (`whole`, ADR 0055):
   * its address `taflux://bnd_…/sec-…` names the bundle, so a new `bundle_id` moves
   * every id of the note without moving it in the file. Reads the changed
   * notes as they were at `marker`, with one git process.
   */
  private async idsWhosePlaceChanged(
    t: Target,
    tree: GitTreeFileSystem,
    marker: string,
    changes: ChangedPath[],
    notes: NoteRows[],
    texts: Map<string, string>,
    filtering: boolean,
    whole: ReadonlySet<string>,
  ): Promise<Set<string>> {
    const out = new Set<string>();
    const idsIn = (doc: ParsedDocument): Set<string> => new Set(doc.sections.flatMap((x) => (x.id ? [x.id] : [])));
    // The text before the commit: parsed on its own (`parseOnce` keeps one
    // text per path, the one at `head`).
    const idsOf = (md: string | null | undefined): Set<string> =>
      md === null || md === undefined ? new Set() : idsIn(parseDocument(md));
    const before = new GitTreeFileSystem(this.opts.git, marker);
    const knowledge = changes.filter(
      (c) => isKnowledgeFile(c.path) || (c.from !== undefined && isKnowledgeFile(c.from)),
    );
    await before.prefetch(knowledge.filter((c) => c.status !== "A").map((c) => c.from ?? c.path));
    for (const c of knowledge) {
      const nowText = c.status === "D" ? null : (texts.get(c.path) ?? (await tree.readFile(c.path)));
      // The text at `head` parsed once per pass, as for its rows.
      const done = nowText === null ? undefined : this.computedFor(c.path, nowText);
      const now =
        nowText === null ? new Set<string>() : done ? new Set(done.ids) : idsIn(this.parseOnce(c.path, nowText));
      const wasText = c.status === "A" ? null : await before.readFile(c.from ?? c.path);
      // Unchanged text (a note of a bundle whose manifest changed, ADR
      // 0055): the same ids, without a second parse — 16 s of the pass for
      // a bundle of 10 000 notes.
      const was = wasText !== null && wasText === nowText ? now : idsOf(wasText);
      if (c.status === "M" && !whole.has(c.path)) {
        for (const id of was) if (!now.has(id)) out.add(id);
        for (const id of now) if (!was.has(id)) out.add(id);
      } else {
        for (const id of was) out.add(id);
        for (const id of now) out.add(id);
      }
    }
    if (filtering) {
      // A section this space admits for the first time: edges pointing at
      // it were pruned while it was not admitted (Absicherung 1) and must
      // come back. Only the rows of these notes (ADR 0059; every row of
      // the space would cost 0.3 s at 100 000 notes).
      const held = new Set(
        (
          await t.index.storedSectionsOf(
            [...new Set(notes.flatMap((n) => n.entries.map((e) => e.bundle_id ?? "")))],
            notes.map((n) => n.file),
          )
        ).map((r) => `${r.file}\u0000${r.section_id}`),
      );
      for (const n of notes) {
        for (const e of n.entries) {
          if (!held.has(`${n.file}\u0000${e.section_id}`)) out.add(e.section_id);
        }
      }
    }
    return out;
  }

  /**
   * The knowledge files at the commit of `tree` whose bundle is not the one
   * they had at `marker`: another bundle path, or the same with a changed
   * manifest (ADR 0055). Which field of the manifest changed does not
   * matter (a list of which field changes which row
   * was not worth it). Undefined — read everything — when a manifest at
   * `marker` cannot be read, or when at either commit a bundle lies in
   * another or a file is in several bundles: the pass for one bundle
   * relies on every note belonging to at most one, before and after.
   * Once per pass and marker.
   */
  private notesWhoseBundleChanged(
    tree: GitTreeFileSystem,
    marker: string,
    bundles: BundleMap,
    blobs: ReadonlyMap<string, string>,
  ): Promise<string[] | undefined> {
    return this.once(tree, `moved\u0000${marker}`, async () => {
      let before: BundleMap;
      let beforeBlobs: ReadonlyMap<string, string>;
      try {
        // One `git ls-tree` of the read commit for its manifests and blobs.
        const beforeTree = new GitTreeFileSystem(this.opts.git, marker);
        before = await loadBundleMap(beforeTree);
        beforeBlobs = await beforeTree.blobs();
      } catch (err) {
        this.log(
          `bundle pass: manifests at ${marker.slice(0, 12)} not readable, reading everything: ${(err as Error).message}`,
        );
        return undefined;
      }
      const sound = (map: BundleMap, files: ReadonlyMap<string, string>) =>
        !bundleTreeFindings([...map.bundlePaths()], [...files.keys()].filter(isKnowledgeFile)).some(
          (f) => f.reason === "tree_nested" || f.reason === "tree_several_bundles",
        );
      if (!sound(before, beforeBlobs) || !sound(bundles, blobs)) {
        this.log("bundle pass: a bundle in another or a note in several bundles, reading everything");
        return undefined;
      }
      const bundleKey = (map: BundleMap, files: ReadonlyMap<string, string>, rel: string) => {
        const own = map.bundleOf(rel);
        return own ? `${own.path}\u0000${files.get(manifestPathFor(own.path)) ?? ""}` : "";
      };
      return [...blobs.keys()].filter(
        (rel) => isKnowledgeFile(rel) && bundleKey(before, beforeBlobs, rel) !== bundleKey(bundles, blobs, rel),
      );
    });
  }

  private rowsFor(
    rel: string,
    md: string,
    bundles: Awaited<ReturnType<typeof loadBundleMap>>,
    space: TrustSpace,
    locate: Locator,
  ): NoteRows {
    return this.rowsAndRefsFor(rel, md, bundles, space, locate).rows;
  }

  /**
   * One note's rows as `space` admits them, and its edges before their far
   * ends are located (`refs`, what `cache.note_edges` keeps; ADR 0053). The
   * edges of the rows are `resolveEdges(refs, locate)`, the same as
   * `edgesForNote` gives: one way to work them out, cached or not.
   */
  private rowsAndRefsFor(
    rel: string,
    md: string,
    bundles: Awaited<ReturnType<typeof loadBundleMap>>,
    space: TrustSpace,
    locate: Locator,
  ): { rows: NoteRows; refs: UnresolvedEdge[] } {
    // Worked out in a worker (ADR 0056), or here: the same function
    // (`entriesAndRefs`). The parse is once per text for every space; it
    // is not changed by what is made from it.
    const done = this.computedFor(rel, md)?.spaces[space.name];
    let entries: IndexEntry[];
    let refs: UnresolvedEdge[];
    if (done) {
      ({ entries, refs } = done);
    } else {
      const own = bundles.bundleOf(rel);
      ({ entries, refs } = entriesAndRefs(
        rel,
        this.parseOnce(rel, md),
        own
          ? { path: own.path, bundle_id: own.bundle_id, readers: own.readers, scope: own.scope ?? "shared" }
          : undefined,
        // `breakFirstFilterForTest`: as if the first filter admitted all.
        this.opts.breakFirstFilterForTest ? undefined : space,
      ));
    }
    return { rows: { file: rel, entries, edges: resolveEdges(refs, locate) }, refs };
  }

  /**
   * Works these notes out in the worker threads (ADR 0056), when there are
   * at least as many not yet worked out as the threshold and a pool: for
   * every space of the pass, and the directory's row. What a worker could
   * not work out, and everything below the threshold, is worked out where
   * it is needed, as before. A failing pool is no failure of the pass.
   */
  private async workOut(
    tree: GitTreeFileSystem,
    rels: readonly string[],
    blobs: ReadonlyMap<string, string>,
    bundles: BundleMap,
  ): Promise<void> {
    if (!this.notePool || this.notePoolFailed) return;
    const todo = [...new Set(rels)].filter((r) => isKnowledgeFile(r) && !this.computed.has(r));
    if (todo.length < (this.opts.noteWorkers?.threshold ?? NOTE_WORKER_THRESHOLD)) return;
    await tree.prefetch(todo);
    const jobs: NoteJob[] = [];
    for (const rel of todo) {
      const md = await tree.readFile(rel);
      if (md === null) continue;
      const own = bundles.bundleOf(rel);
      const blob = blobs.get(rel);
      jobs.push({
        rel,
        md,
        ...(blob ? { blob } : {}),
        ...(own
          ? { bundle: { path: own.path, bundle_id: own.bundle_id, readers: own.readers, scope: own.scope ?? "shared" } }
          : {}),
      });
    }
    let results: NoteResult[];
    try {
      results = await this.notePool.run(jobs, {
        spaces: this.passSpaces,
        breakFirstFilter: this.opts.breakFirstFilterForTest === true,
      });
    } catch (err) {
      // Not again in this pass: the next pass starts the workers anew.
      this.notePoolFailed = true;
      this.log(`note workers failed, working the notes out here: ${(err as Error).message}`);
      return;
    }
    for (const [i, job] of jobs.entries()) {
      const r = results[i];
      if (r && !r.error) this.computed.set(job.rel, { md: job.md, result: r });
    }
  }

  /** What a worker worked out for this text, if it did (ADR 0056). */
  private computedFor(rel: string, md: string): NoteResult | undefined {
    const hit = this.computed.get(rel);
    return hit && hit.md === md ? hit.result : undefined;
  }

  /** For `sectionLocator`: the section ids, from a worker when there. */
  private idsOnly = (rel: string, md: string): ParsedDocument => {
    const done = this.computedFor(rel, md);
    return done ? ({ sections: done.ids.map((id) => ({ id })) } as unknown as ParsedDocument) : this.parseOnce(rel, md);
  };

  private computed = new Map<string, { md: string; result: NoteResult }>();
  private notePoolFailed = false;
  private passSpaces: TrustSpace[] = [];
  private readonly notePool: NotePool | undefined;

  /**
   * The cached edges of these notes (ADR 0053). A failure of the cache is
   * no failure of the pass: then every note is read, as before the cache.
   */
  private async cachedEdges(space: string, keys: readonly EdgeCacheKey[]): Promise<Map<string, UnresolvedEdge[]>> {
    try {
      return await this.edgeCache.get(space, keys);
    } catch (err) {
      this.log(`edge cache: not read, every note read instead: ${(err as Error).message}`);
      return new Map();
    }
  }

  /**
   * Stores what this pass worked out from the notes (ADR 0053), over what
   * was there; after a full pass (`keep`: every note at the commit) also
   * removes what no note needs any more. Only after the rows are written:
   * an entry never runs ahead of the database. A failure only costs time
   * in a later pass.
   */
  private async storeEdges(
    space: string,
    computed: (EdgeCacheKey & { edges: UnresolvedEdge[] })[],
    keep: EdgeCacheKey[] | undefined,
  ): Promise<void> {
    try {
      await this.edgeCache.put(space, computed);
      if (keep) await this.edgeCache.prune(keep);
    } catch (err) {
      this.log(`edge cache: not written: ${(err as Error).message}`);
    }
  }

  /** The trust-space policy as committed at `commit`. */
  private async policy(tree: GitTreeFileSystem, commit: string): Promise<TrustSpacePolicy> {
    if (this.policyAt?.commit !== commit) {
      this.policyAt = {
        commit,
        policy: parseTrustSpaces(await tree.readFile(TRUST_SPACES_PATH)),
      };
    }
    return this.policyAt.policy;
  }

  /**
   * Fail loud on a configuration that would fill the wrong database: a
   * configured space the policy does not know (a typo would otherwise get
   * an index of its own), and a vector cache outside the most closed space.
   */
  private checkSpaces(policy: TrustSpacePolicy): void {
    for (const t of this.targets) {
      if (!policy.spaces.some((s) => s.name === t.config.name)) {
        throw new Error(
          `space "${t.config.name}" is configured for the index service but ` + `not declared in ${TRUST_SPACES_PATH}`,
        );
      }
    }
    const closed = mostClosedSpace(policy).name;
    // biome-ignore lint/style/noNonNullAssertion: the constructor throws when no space is configured.
    if (this.opts.spaces[0]!.name !== closed) {
      throw new Error(
        `the first configured space must be the most closed one ("${closed}"): ` +
          `its database holds the vector cache`,
      );
    }
  }

  /**
   * The writing index of one space, for `CountAnswerer` (it writes the
   * counts into that space's database). Throws for an unknown space.
   */
  spaceIndex(name: string): PostgresVecIndex {
    return this.target(name).index;
  }

  private target(name: string): Target {
    const t = this.targets.find((x) => x.config.name === name);
    if (!t) throw new Error(`no database configured for space "${name}"`);
    return t;
  }

  /**
   * The policy the databases were last filled with: that of the last pass.
   * Why not HEAD: the counts and classify answer from
   * the databases, so the policy must be the one of the same commit, not
   * a newer one the next pass has not read yet. And it spares one git
   * process per search of a filtering endpoint and per classify request.
   * Before the first pass: HEAD.
   */
  private async currentPolicy(): Promise<TrustSpacePolicy> {
    if (this.policyAt) return this.policyAt.policy;
    const head = await this.opts.git.head();
    if (!head) throw new Error("the repository has no commit yet");
    return this.policy(new GitTreeFileSystem(this.opts.git, head), head);
  }

  private async closedTarget(): Promise<{
    policy: TrustSpacePolicy;
    t: Target;
  }> {
    const policy = await this.currentPolicy();
    return { policy, t: this.target(mostClosedSpace(policy).name) };
  }

  /**
   * How many sections matching `query` the space `spaceName` does not admit
   * — the same rule its database was filled with — in the bundles `bundles`
   * names, those the asking person may read. Only the count leaves,
   * and nothing is recorded (ADR 0112). Moved from the endpoint
   * (`tools/context.ts`, `withheldFor`), where a filtering endpoint built a
   * complete closed index in its own memory for this.
   */
  async withheld(
    spaceName: string,
    query: string,
    limit: number | undefined,
    bundles: readonly string[],
  ): Promise<WithheldCount> {
    const unknown: WithheldCount = { withheld: 0, checked: false };
    try {
      const { policy, t } = await this.closedTarget();
      const mine = policy.spaces.find((s) => s.name === spaceName);
      if (!mine || !isFilteringSpace(mine)) return unknown;
      const head = await this.opts.git.head();
      if (!head) return unknown;
      const map = await this.bundlesAt(new GitTreeFileSystem(this.opts.git, head));
      return await t.index.countWithheld(
        { text: query, ...(limit === undefined ? {} : { limit }) },
        (section) => spaceAdmits(mine, section) && section.trust_admits_cloud === true,
        readableBundlesFromIds(map, bundles),
        // The level would do: what is missing is a person who confirms the
        // level or the text.
        (section) => levelFitsSpace(mine, section),
      );
    } catch {
      return unknown;
    }
  }

  /** `classify` against the most closed database; fails closed. */
  async classify(input: ClassifyInput) {
    const { policy, t } = await this.closedTarget();
    return classifyOp(t.index, policy, input);
  }

  /**
   * Absicherung 2 (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-191c58d): the nightly comparison.
   *
   * WHO: the index service, in the closed area; the cloud container takes
   * no part and never sees git. WHAT: every row of every filtering space's
   * database is compared with its file in git, at the commit the database
   * was filled from: the section must exist there, and by the state the
   * FILE gives it (not the row) it must pass Absicherung 1
   * (`cloudRowRefusal`). A row that fails is deleted with every edge
   * touching it, and logged. Catches a fault of the first filter that
   * Absicherung 1 also missed (L1, at most a day), and a wrong level a
   * human has corrected in the file since (L2, the night after the
   * correction), should an incremental pass ever have missed it.
   *
   * One pass or comparison at a time, across processes (the same lock as
   * a pass).
   */
  /**
   * Consistency check: reports, repairs nothing; the
   * repair is «Neu einlesen» (`sync({ full: true })`). Compares, at the
   * commit each one has read:
   *  - the search index of every space with what a full pass would write
   *    (rows without their vector, whether a vector is there, edges);
   *  - the directory with the rows worked out anew from every note;
   *  - and counts section ids that appear twice in a note (an error in
   *    the knowledge base; the directory keeps the first, the search index
   *    the last).
   * Numbers only in the answer; the notes concerned go to the log.
   */
  async checkConsistency(): Promise<ConsistencyReport> {
    while (this.running) await this.running.catch(() => undefined);
    const lock = await this.lockPool.connect();
    try {
      await lock.query("SELECT pg_advisory_lock(hashtext('taflux-indexer'))");
      return await this.checkLocked();
    } finally {
      await lock.query("SELECT pg_advisory_unlock(hashtext('taflux-indexer'))").catch(() => undefined);
      lock.release();
    }
  }

  private async checkLocked(): Promise<ConsistencyReport> {
    const head = await this.opts.git.head();
    if (!head) throw new Error("the repository has no commit yet");
    const policy = await this.policy(new GitTreeFileSystem(this.opts.git, head), head);
    const report: ConsistencyReport = { spaces: [], directory: null, doubled_ids: 0 };
    for (const t of this.targets) {
      const space = policy.spaces.find((x) => x.name === t.config.name);
      const commit = await t.index.indexedCommit();
      if (!space || !commit) continue;
      const tree = new GitTreeFileSystem(this.opts.git, commit);
      // What a full pass would write, without writing: the pass itself,
      // against a stand-in for the database that only takes the rows.
      let expected: Parameters<PostgresVecIndex["applyChanges"]>[0] | undefined;
      const standIn = {
        config: t.config,
        index: {
          indexedCommit: async () => null,
          storedSections: async () => [],
          storedSectionsOf: async () => [],
          hasSections: async () => false,
          metaFiles: async () => [],
          applyChanges: async (c: Parameters<PostgresVecIndex["applyChanges"]>[0]) => {
            expected = c;
            return { edgesPruned: 0 };
          },
        } as unknown as PostgresVecIndex,
      };
      const wasFull = this.forceFull.has(t.config.name);
      // Without the edge cache (ADR 0053): the check works everything out
      // from the notes, and it writes nothing, not even the cache.
      await this.passFor(standIn, space, tree, commit, { useCache: false });
      if (wasFull) this.forceFull.add(t.config.name);
      const want = expected ?? { notes: [], removed: [], commit };
      const found = await t.index.differingFiles(want);
      for (const f of found.files) this.log(`consistency: ${space.name}: ${f} differs from git at ${commit}`);
      report.spaces.push({ space: space.name, commit, rows: found.rows, differing_notes: found.files.length });
    }
    // The directory, in the most closed space's database.
    const closed = this.targets.find((t) => t.config.name === mostClosedSpace(policy).name);
    if (closed) {
      const store = new PostgresCatalog(closed.config.url);
      try {
        const commit = await store.indexedCommit();
        if (commit) {
          const tree = new GitTreeFileSystem(this.opts.git, commit);
          const blobs = await tree.blobs();
          const bundles = await loadBundleMap(tree);
          const knowledge = [...blobs.keys()].filter(isKnowledgeFile);
          await tree.prefetch(knowledge);
          const notes: CatalogNote[] = [];
          for (const p of knowledge) {
            const md = await tree.readFile(p);
            const blob = blobs.get(p);
            if (md === null || !blob) continue;
            const own = bundles.bundleOf(p);
            notes.push(
              catalogNoteFor(
                p,
                md,
                blob,
                own ? { path: own.path, bundle_id: own.bundle_id, scope: own.scope ?? "shared" } : null,
                (line) => {
                  report.doubled_ids += 1;
                  this.log(`consistency: ${line}`);
                },
              ),
            );
          }
          const differ = await store.differingNotes(notes, commit);
          for (const f of differ) this.log(`consistency: directory: ${f} differs from git at ${commit}`);
          report.directory = { commit, notes: notes.length, differing_notes: differ.length };
        }
      } finally {
        await store.close();
      }
    }
    return report;
  }

  /**
   * The units of the rolling check at HEAD (ADR 0064): every bundle, and
   * `''` for the notes outside every bundle and for rows left from a bundle
   * that is gone. In path order.
   */
  async checkUnits(): Promise<CheckUnit[]> {
    const head = await this.opts.git.head();
    if (!head) return [];
    const bundles = await loadBundleMap(new GitTreeFileSystem(this.opts.git, head));
    return [
      ...bundles
        .all()
        .map((b) => ({ bundle_id: b.bundle_id, path: b.path }))
        .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
      { bundle_id: "", path: "" },
    ];
  }

  /** The last check of every unit, from the directory's database. */
  async bundleChecks(): Promise<BundleCheck[]> {
    const head = await this.opts.git.head();
    if (!head) return [];
    const policy = await this.policy(new GitTreeFileSystem(this.opts.git, head), head);
    const closed = mostClosedSpace(policy).name;
    const url = this.targets.find((t) => t.config.name === closed)?.config.url;
    return url ? this.directoryStore(url).bundleChecks() : [];
  }

  /**
   * The unit to check next (ADR 0064): one never checked first, in path
   * order, else the one checked longest ago. Undefined without commits.
   */
  async nextCheckUnit(): Promise<{ unit: CheckUnit; units: number } | undefined> {
    const units = await this.checkUnits();
    if (units.length === 0) return undefined;
    const last = new Map((await this.bundleChecks()).map((c) => [c.bundle_id, c.checked_at]));
    const never = units.find((u) => !last.has(u.bundle_id));
    if (never) return { unit: never, units: units.length };
    // biome-ignore lint/style/noNonNullAssertion: `never` above returns when a unit has no entry in last, and units is not empty.
    const oldest = [...units].sort((a, b) => (last.get(a.bundle_id)! < last.get(b.bundle_id)! ? -1 : 1))[0]!;
    return { unit: oldest, units: units.length };
  }

  /**
   * Checks one bundle (ADR 0064):
   * worked out anew from git, at the commit each database has read, and
   * compared with
   *  - in every space: the bundle's rows and the edges that start in it
   *    (the far ends looked up in the directory, not in every note);
   *  - the directory's notes of the bundle; those that differ are read
   *    again (Regel 3, ADR 0025);
   *  - and counts section ids that appear twice in a note.
   * The search index is not repaired (ADR 0027): «Bundle neu einlesen».
   * Numbers in the answer; the notes concerned go to the log. Holds the
   * pass's lock, so no pass writes while it compares.
   */
  async checkBundle(bundleId: string): Promise<BundleCheckReport> {
    while (this.running) await this.running.catch(() => undefined);
    const lock = await this.lockPool.connect();
    try {
      await lock.query("SELECT pg_advisory_lock(hashtext('taflux-indexer'))");
      return await this.checkBundleLocked(bundleId);
    } finally {
      await lock.query("SELECT pg_advisory_unlock(hashtext('taflux-indexer'))").catch(() => undefined);
      lock.release();
    }
  }

  private async checkBundleLocked(bundleId: string): Promise<BundleCheckReport> {
    const head = await this.opts.git.head();
    if (!head) throw new Error("the repository has no commit yet");
    const policy = await this.policy(new GitTreeFileSystem(this.opts.git, head), head);
    this.checkSpaces(policy);
    // Parses and git answers of the last pass are not reused (memory).
    this.parsed = new Map();
    this.computed = new Map();
    this.gitMemo = new Map();
    const closed = mostClosedSpace(policy).name;
    this.closedUrl = this.targets.find((t) => t.config.name === closed)?.config.url;
    const headBundles = await loadBundleMap(new GitTreeFileSystem(this.opts.git, head));
    const knownIds = headBundles.all().map((b) => b.bundle_id);
    const outside = bundleId === "";
    if (!outside && !knownIds.includes(bundleId)) {
      throw new TafluxBundleUnknown(bundleId);
    }
    const unitAt = async (tree: GitTreeFileSystem) => {
      const bundles = await this.bundlesAt(tree);
      const own = outside ? undefined : bundles.all().find((b) => b.bundle_id === bundleId);
      // The bundle's own folder (ADR 0066); the notes outside every bundle,
      // or a bundle at the root, need every file of the commit.
      const listed = own && own.path !== "" ? await tree.listFiles(own.path) : await tree.listFiles(".");
      const files = listed.filter((p) => isKnowledgeFile(p) && (bundles.bundleOf(p)?.bundle_id ?? "") === bundleId);
      return { bundles, files, prefix: own ? own.path : null };
    };
    const scopeOf = (files: string[], prefix: string | null) => ({
      bundleIds: [bundleId],
      ...(outside ? { notIn: knownIds } : {}),
      prefix,
      files,
    });
    const report: BundleCheckReport = {
      bundle_id: bundleId,
      // biome-ignore lint/style/noNonNullAssertion: a bundle id not in knownIds threw TafluxBundleUnknown above.
      path: outside ? "" : headBundles.all().find((b) => b.bundle_id === bundleId)!.path,
      commit: head,
      spaces: [],
      directory: null,
      doubled_ids: 0,
    };
    for (const t of this.targets) {
      const space = policy.spaces.find((x) => x.name === t.config.name);
      const commit = await t.index.indexedCommit();
      if (!space || !commit) continue;
      const tree = new GitTreeFileSystem(this.opts.git, commit);
      const { bundles, files, prefix } = await unitAt(tree);
      // A space that holds nothing (write_only): every row there differs.
      const writeOnly = isFilteringSpace(space) && cloudAccessOf(space) === "write_only";
      const filtering = writeOnly || guardFilters(space);
      const notes: NoteRows[] = [];
      if (!writeOnly) {
        const locate =
          (await this.locatorFromDirectory(tree, commit, bundles)) ??
          (await (async (): Promise<Locator> => {
            const every = (await tree.listFiles(".")).filter(isKnowledgeFile);
            await tree.prefetch(every);
            return sectionLocator(tree, bundles, undefined, this.idsOnly);
          })());
        await tree.prefetch(files);
        const refsOf: UnresolvedEdge[][] = [];
        for (const rel of files) {
          const md = await tree.readFile(rel);
          if (md === null) continue;
          const r = this.rowsAndRefsFor(rel, md, bundles, space, locate);
          notes.push(r.rows);
          refsOf.push(r.refs);
        }
        if (locate.prepare) {
          await locate.prepare(refsOf.flat());
          notes.forEach((n, i) => {
            // biome-ignore lint/style/noNonNullAssertion: refsOf gets one entry for each note pushed to notes, in the same order.
            n.edges = resolveEdges(refsOf[i]!, locate);
          });
        }
        if (guardFilters(space)) {
          for (const n of notes) n.entries = n.entries.filter((e) => cloudRowRefusal(space, e) === null);
        }
      }
      const mine = new Set(files);
      const elsewhere = filtering
        ? notes.flatMap((n) =>
            n.edges
              .filter((e) => !mine.has(e.dst_file))
              .map((e) => ({
                bundle_id: bundles.bundleOf(e.dst_file)?.bundle_id ?? "",
                file: e.dst_file,
                section_id: e.dst_id,
              })),
          )
        : [];
      const found = await t.index.differingFilesOf(
        scopeOf(files, prefix),
        { notes, ...(filtering ? { pruneEdgesToMissing: true } : {}) },
        elsewhere,
      );
      for (const f of found.files) this.log(`consistency: ${space.name}: ${f} differs from git at ${commit}`);
      report.spaces.push({ space: space.name, commit, rows: found.rows, differing_notes: found.files.length });
    }
    // The directory, in the most closed space's database; what differs is
    // read again (ADR 0064, decision 2).
    if (this.closedUrl) {
      const store = this.directoryStore(this.closedUrl);
      const commit = await store.indexedCommit();
      if (commit && (await store.layout()) === CATALOG_LAYOUT) {
        const tree = new GitTreeFileSystem(this.opts.git, commit);
        const { bundles, files } = await unitAt(tree);
        const blobs = await tree.blobsOf(files);
        await tree.prefetch(files);
        const notes: CatalogNote[] = [];
        for (const p of files) {
          const md = await tree.readFile(p);
          const blob = blobs.get(p);
          if (md === null || !blob) continue;
          const own = bundles.bundleOf(p);
          notes.push(
            catalogNoteFor(
              p,
              md,
              blob,
              own ? { path: own.path, bundle_id: own.bundle_id, scope: own.scope ?? "shared" } : null,
              (line) => {
                report.doubled_ids += 1;
                this.log(`consistency: ${line}`);
              },
            ),
          );
        }
        const differ = await store.differingNotesOf(notes, commit, {
          bundleIds: [bundleId],
          ...(outside ? { notIn: knownIds } : {}),
          paths: files,
        });
        let repaired = 0;
        if (differ.length > 0) {
          for (const f of differ) this.log(`consistency: directory: ${f} differs from git at ${commit}; read again`);
          const wrong = new Set(differ);
          // A note stored under this bundle that git puts in another one is
          // written anew with its own bundle, not dropped: otherwise it would
          // be missing from the directory until that bundle's check.
          const own = new Set(files);
          for (const [k, v] of await tree.blobsOf(differ.filter((p) => !own.has(p)))) blobs.set(k, v);
          const elsewhere = differ.filter((p) => !own.has(p) && blobs.has(p) && isKnowledgeFile(p));
          await tree.prefetch(elsewhere);
          const moved: CatalogNote[] = [];
          for (const p of elsewhere) {
            const md = await tree.readFile(p);
            if (md === null) continue;
            const b = bundles.bundleOf(p);
            moved.push(
              catalogNoteFor(
                p,
                md,
                // biome-ignore lint/style/noNonNullAssertion: elsewhere keeps only the paths that blobs has.
                blobs.get(p)!,
                b ? { path: b.path, bundle_id: b.bundle_id, scope: b.scope ?? "shared" } : null,
                (line) => this.log(`consistency: ${line}`),
              ),
            );
          }
          await store.apply({
            commit,
            removed: differ.filter((p) => !blobs.has(p) || !isKnowledgeFile(p)),
            notes: [...notes.filter((n) => wrong.has(n.path)), ...moved],
          });
          repaired = differ.length;
        }
        report.directory = { commit, notes: notes.length, differing_notes: differ.length, repaired };
      }
      await store.recordBundleCheck({
        bundle_id: bundleId,
        path: report.path,
        checked_at: new Date().toISOString(),
        commit: head,
        differing: report.spaces.reduce((n, x) => n + x.differing_notes, 0) + (report.directory?.differing_notes ?? 0),
        repaired: report.directory?.repaired ?? 0,
        doubled: report.doubled_ids,
      });
    }
    // Operational notices for the admins (ADR 0065): a cache that differs
    // from git is an error in taflux; a doubled id is one in the knowledge.
    const differs = report.spaces.reduce((n, x) => n + x.differing_notes, 0) + (report.directory?.differing_notes ?? 0);
    const where = report.path || "(outside bundles)";
    if (differs > 0)
      operationalNoticesFor(this.opts.git.root).note("ops_check_differs", { bundle: where, count: differs });
    if (report.doubled_ids > 0) {
      operationalNoticesFor(this.opts.git.root).note("ops_doubled_id", { bundle: where, count: report.doubled_ids });
    }
    return report;
  }

  async reconcile(): Promise<{ space: string; checked: number; deleted: number; edges: number }[]> {
    while (this.running) await this.running.catch(() => undefined);
    const lock = await this.lockPool.connect();
    try {
      await lock.query("SELECT pg_advisory_lock(hashtext('taflux-indexer'))");
      return await this.reconcileLocked();
    } finally {
      await lock.query("SELECT pg_advisory_unlock(hashtext('taflux-indexer'))").catch(() => undefined);
      lock.release();
    }
  }

  private async reconcileLocked(): Promise<{ space: string; checked: number; deleted: number; edges: number }[]> {
    const policy = await this.currentPolicy();
    const out: { space: string; checked: number; deleted: number; edges: number }[] = [];
    for (const t of this.targets) {
      const space = policy.spaces.find((x) => x.name === t.config.name);
      if (!space || !guardFilters(space)) continue;
      const commit = await t.index.indexedCommit();
      if (!commit) continue;
      const tree = new GitTreeFileSystem(this.opts.git, commit);
      const bundles = await loadBundleMap(tree);
      const rows = await t.index.storedSections();
      const bad: { file: string; section_id: string }[] = [];
      const byFile = new Map<string, string[]>();
      for (const r of rows) {
        byFile.set(r.file, [...(byFile.get(r.file) ?? []), r.section_id]);
      }
      // Every file at once (`git cat-file --batch`, by blob id). One
      // `git show <commit>:<path>` per file would be a process each, and
      // each looks the path up in the tree again, which in one large
      // folder grows faster than linearly (see showMany).
      await tree.prefetch([...byFile.keys()]);
      for (const [file, ids] of byFile) {
        const md = await tree.readFile(file);
        // Unfiltered on purpose: the state as the file gives it, judged by
        // the second check alone, not by the filter under suspicion.
        const own = md === null ? undefined : bundles.bundleOf(file);
        const derived =
          md === null
            ? new Map<string, IndexEntry>()
            : new Map(
                entriesForNote(
                  file,
                  readView(md),
                  noteStateOf(parseDocument(md)),
                  own ? { path: own.path, bundle_id: own.bundle_id, readers: own.readers } : undefined,
                ).map((e) => [e.section_id, e]),
              );
        for (const id of ids) {
          const d = derived.get(id);
          const why =
            md === null ? "file not in git" : d === undefined ? "section not in the file" : cloudRowRefusal(space, d);
          if (why) {
            bad.push({ file, section_id: id });
            this.log(`Absicherung 2: ${space.name}: ${file}#${id} deleted (${why})`);
          }
        }
      }
      const purged = await t.index.purgeSections(bad);
      out.push({
        space: space.name,
        checked: rows.length,
        deleted: purged.sections,
        edges: purged.edges,
      });
    }
    return out;
  }

  /**
   * «Vektoren neu berechnen»: forget the cached vectors, then a full pass.
   * With a bundle id (ADR 0064): only the vectors of that bundle's sections,
   * then its notes are read again.
   */
  async reembed(bundleId?: string): Promise<{ forgotten: number; report: PassReport }> {
    if (bundleId !== undefined) {
      this.forgottenVectors = 0;
      const report = await this.sync({ bundles: [bundleId], forgetVectors: true });
      return { forgotten: this.forgottenVectors, report };
    }
    const forgotten = await this.embedder.forgetModel();
    const report = await this.sync({ full: true });
    return { forgotten, report };
  }

  /** Marker per space, for `/status`. */
  async status(): Promise<{
    head: string | null;
    spaces: { space: string; indexed_commit: string | null }[];
  }> {
    const head = await this.opts.git.head();
    const spaces = [];
    for (const t of this.targets) {
      spaces.push({
        space: t.config.name,
        indexed_commit: await t.index.indexedCommit(),
      });
    }
    return { head, spaces };
  }

  /**
   * The directory (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md Teil C, §9;
   * Schritt 6): every note of the main repository with every
   * section, also those in quarantine, in the most closed space only
   * (Entscheid 27). Own marker (`catalog.repos.indexed_commit`); a
   * structural change or a missing marker reads everything. After an
   * incremental pass, and on the first pass of this process, the blobs in
   * the directory are compared with `git ls-tree` and every file that
   * differs is read again (§8, Regel 3).
   */
  private async catalogPass(url: string, tree: GitTreeFileSystem, head: string): Promise<boolean> {
    // Returns whether the directory was read or written (PassReport.idle).
    if (this.catalog?.url !== url) {
      await this.catalog?.store.close();
      this.catalog = { url, store: new PostgresCatalog(url), compared: false };
    }
    const store = this.catalog.store;
    await directoryWrite(store.ensure());
    const marker = await store.indexedCommit();
    let full =
      this.catalogFull ||
      marker === null ||
      (await store.layout()) !== CATALOG_LAYOUT ||
      !(await this.hasCommit(marker));
    let changes: ChangedPath[] = [];
    if (!full && marker !== head) {
      // biome-ignore lint/style/noNonNullAssertion: full is true when marker is null.
      changes = await this.diffSince(marker!, head);
      // Only what changes every note (ADR 0033, 0034): the vocabulary,
      // roles and repo settings change no row of the directory.
      full = changes.some((c) =>
        [c.path, ...(c.from !== undefined ? [c.from] : [])].some((p) => {
          return structureEffect(p) === "full";
        }),
      );
    }
    const bundles = await this.bundlesAt(tree);
    const bundleChanged =
      !full &&
      marker !== head &&
      changes.some((c) => [c.path, ...(c.from ? [c.from] : [])].some((p) => structureEffect(p) === "bundle"));
    // Every file's blob for a full pass, the first comparison of this process
    // and a changed manifest; else only those of the notes this pass reads
    // and compares (ADR 0066), without listing every file of the commit.
    const whole = full || !this.catalog.compared || bundleChanged;
    const blobs = new Map<string, string>(whole ? await tree.blobs() : []);
    const need = async (paths: readonly string[]): Promise<void> => {
      if (whole) return;
      const ask = paths.filter((p) => !blobs.has(p));
      if (ask.length > 0) for (const [k, v] of await tree.blobsOf(ask)) blobs.set(k, v);
    };
    /** The notes of these bundles at `head`: their folders, or every file for `''` or a root bundle. */
    const notesOf = async (ids: ReadonlySet<string>): Promise<string[]> => {
      const dirs = [...ids].map((id) => bundles.all().find((b) => b.bundle_id === id)?.path ?? "");
      const listed =
        whole || dirs.some((d) => d === "")
          ? await tree.listFiles(".")
          : (await Promise.all(dirs.map((d) => tree.listFiles(d)))).flat();
      return listed.filter((p) => isKnowledgeFile(p) && ids.has(bundles.bundleOf(p)?.bundle_id ?? ""));
    };
    // A changed manifest: the notes of that bundle, as in `passFor` (ADR 0055).
    let moved: string[] = [];
    if (bundleChanged) {
      // biome-ignore lint/style/noNonNullAssertion: bundleChanged is true only when full was false, and full starts true when marker is null.
      const found = await this.notesWhoseBundleChanged(tree, marker!, bundles, blobs);
      if (found === undefined) full = true;
      else moved = found;
    }
    const build = async (paths: string[]): Promise<CatalogNote[]> => {
      const out: CatalogNote[] = [];
      await need(paths);
      await tree.prefetch(paths);
      await this.workOut(tree, paths, blobs, bundles);
      for (const p of paths) {
        const md = await tree.readFile(p);
        const blob = blobs.get(p);
        if (md === null || !blob) continue;
        const done = this.computedFor(p, md);
        if (done?.catalog && done.catalog.blob === blob) {
          for (const l of done.log) this.log(l);
          out.push(done.catalog);
          continue;
        }
        const own = bundles.bundleOf(p);
        out.push(
          catalogNoteFor(
            p,
            md,
            blob,
            own ? { path: own.path, bundle_id: own.bundle_id, scope: own.scope ?? "shared" } : null,
            (l) => this.log(l),
            this.parseOnce(p, md),
          ),
        );
      }
      return out;
    };
    if (full) {
      // In portions, in one transaction (ADR 0067): each portion is read,
      // worked out, written and let go.
      const all = [...blobs.keys()].filter(isKnowledgeFile);
      const size = Math.max(1, this.opts.portionNotes ?? FULL_PASS_PORTION);
      const writer = await directoryWrite(store.beginFullWrite());
      try {
        for (let i = 0; i < all.length; i += size) {
          const part = all.slice(i, i + size);
          const notes = await build(part);
          await directoryWrite(writer.add(notes, head));
          tree.forget(part);
          for (const p of part) {
            this.computed.delete(p);
            this.parsed.delete(p);
          }
        }
        await directoryWrite(writer.finish(head));
      } catch (err) {
        await writer.abort();
        throw err;
      }
      // Only once written: a failed pass leaves the request standing.
      this.catalogFull = false;
      this.catalog.compared = true;
      return true;
    }
    // «Bundle neu einlesen» (ADR 0064): its notes again, in the directory too.
    const reread = this.rereadNow.bundles;
    const again = reread.size === 0 ? [] : await notesOf(reread);
    if (marker === head && again.length > 0) {
      const notes = await build(again);
      await directoryWrite(store.apply({ commit: head, removed: [], notes }));
    }
    if (marker !== head) {
      const toRead = [
        ...new Set([
          ...changes.filter((c) => c.status !== "D" && isKnowledgeFile(c.path)).map((c) => c.path),
          ...moved,
          ...again,
        ]),
      ];
      const removed = changes.flatMap((c) =>
        c.status === "D" && isKnowledgeFile(c.path)
          ? [c.path]
          : c.status === "R" && c.from && isKnowledgeFile(c.from)
            ? [c.from]
            : [],
      );
      const notes = await build(toRead);
      await directoryWrite(store.apply({ commit: head, removed, notes }));
    } else if (this.catalog.compared) {
      return again.length > 0;
    }
    // Regel 3: the directory against git. On the first pass of this process
    // every note; after that only the notes of the bundles this pass wrote
    // (ADR 0064): every other bundle is compared by its own check, at least
    // once per cycle. Every note after every pass would grow with the stock
    // (about 0.55 s per pass at 1 000 000 notes, estimated).
    const wrote = this.catalog.compared
      ? new Set(
          [...changes.flatMap((c) => (c.from !== undefined ? [c.path, c.from] : [c.path])), ...moved].map(
            (p) => bundles.bundleOf(p)?.bundle_id ?? "",
          ),
        )
      : undefined;
    const compare = wrote === undefined ? [...blobs.keys()].filter(isKnowledgeFile) : await notesOf(wrote);
    const held = wrote === undefined ? await store.blobs() : await store.blobsOf([...wrote]);
    await need([...compare, ...held.keys()]);
    const differ = compare.filter((p) => held.get(p) !== blobs.get(p));
    const extra = [...held.keys()].filter((p) => !blobs.has(p));
    if (differ.length || extra.length) {
      this.log(`catalog: ${differ.length + extra.length} note(s) differed from git; read again`);
      const notes = await build(differ);
      await directoryWrite(store.apply({ commit: head, removed: extra, notes }));
    }
    this.catalog.compared = true;
    return true;
  }

  async close(): Promise<void> {
    await this.notePool?.close();
    await this.catalog?.store.close();
    for (const t of this.targets) await t.index.close();
    await this.embedder.close();
    await this.edgeCache.close();
    await this.lockPool.end();
  }
}

/**
 * The structure the edges of every note depend on, as one hash (ADR 0053):
 * every path under `schema/` and the trust spaces (`structureEffect`,
 * "full" and "meta") with its blob hash. "meta" (vocabulary, roles, repo
 * settings) is in it although the edges do not read those files today: if
 * one day they do, a forgotten format number cannot make old entries
 * count. It costs one slow pass after such a change. The manifests are not
 * in it (ADR 0055): a note's edges depend on its own bundle only, which
 * `noteEdgeContext` adds; with them a change to one manifest would make
 * every entry useless.
 */
/** A bundle manifest, wherever it lies (the bundle map reads them). */
const MAP_FILE_RE = /(^|\/)\.taflux\.yaml$/;

export function edgeContextOf(blobs: ReadonlyMap<string, string>): string {
  const parts = [...blobs]
    .filter(([path]) => {
      const e = structureEffect(path);
      return e === "full" || e === "meta";
    })
    .map(([path, blob]) => `${path}\u0000${blob}`)
    .sort();
  return createHash("sha256").update(parts.join("\n")).digest("hex");
}

/**
 * The `context` of one note's entry in `cache.note_edges` (ADR 0055): the
 * structure of every note (`edgeContextOf`) and the manifest of the note's
 * own bundle, its path and blob hash. The whole manifest, though the edges
 * read only the bundle's path (`bundleRoot`) today: if one day they read
 * another field, no old entry can count. A note in no bundle: the
 * structure and nothing else.
 */
export function noteEdgeContext(
  structure: string,
  path: string,
  bundles: BundleMap,
  blobs: ReadonlyMap<string, string>,
): string {
  const own = bundles.bundleOf(path);
  if (!own) return structure;
  const manifest = manifestPathFor(own.path);
  return createHash("sha256")
    .update(`${structure}\u0000${manifest}\u0000${blobs.get(manifest) ?? ""}`)
    .digest("hex");
}

/** One unit of the rolling check (ADR 0064); `''`: outside every bundle. */
export interface CheckUnit {
  bundle_id: string;
  path: string;
}

/** What the check of one bundle found (ADR 0064). Numbers only. */
export interface BundleCheckReport {
  bundle_id: string;
  path: string;
  commit: string;
  spaces: { space: string; commit: string; rows: number; differing_notes: number }[];
  directory: { commit: string; notes: number; differing_notes: number; repaired: number } | null;
  doubled_ids: number;
}

/** A bundle id the check was asked for that is no bundle at HEAD. */
export class TafluxBundleUnknown extends Error {
  constructor(readonly bundleId: string) {
    super(`no bundle ${bundleId} at HEAD`);
    this.name = "TafluxBundleUnknown";
  }
}

export interface ConsistencyReport {
  spaces: { space: string; commit: string; rows: number; differing_notes: number }[];
  directory: { commit: string; notes: number; differing_notes: number } | null;
  /** Section ids that appear twice in a note (in the directory's pass). */
  doubled_ids: number;
}
