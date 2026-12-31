import { createHash } from "node:crypto";
import type {
  Classification,
  ClassifyInput,
  ClassifyMatch,
  EdgeEntry,
  EdgeHit,
  EmbedderPort,
  IndexEntry,
  IndexPort,
  MeaningArms,
  MeaningArmsOptions,
  OmissionSubject,
  PrecedenceNotHere,
  QueryHit,
  QueryOptions,
  QueryResult,
  ReadableBundles,
  SectionLocation,
  StoredSection,
  Tier,
  Trust,
  Validity,
  WithheldCount,
} from "@taflux/knowledge-store";
import { CLASSIFICATION_ORDER, exceptionStatusIndexed } from "@taflux/knowledge-store";
import pg from "pg";

import { excerptOf, type Span, spansOfBeginnings, spansOfBytes } from "./excerpt.js";
import { type RerankSettings, type RerankWhen, rerankHead, rerankWanted } from "./reranker.js";
import { fuseAndRank } from "./rrf.js";
import { coarseOf, isTwoPass, normalize, type VectorLayout, vectorLayout } from "./vectors.js";

/**
 * The IndexPort implementation on PostgreSQL with pgvector. Same contract and
 * the same shape as `SqliteVecIndex` (§5.6): the index is derived from the
 * git tree and can always be rebuilt; it is never the source of truth.
 *
 * Differences to the SQLite file, on purpose:
 *  - One `docs` table carries text and embedding; there are no separate
 *    `fts`/`vec` tables.
 *  - Text ranking is BM25 from the pg_search extension (ParadeDB,
 *    AGPL-3.0; `ts_rank` is no BM25), with
 *    title and id boosted 5:1 over the body like FTS5's weights. pg_search
 *    splits words by the Unicode rules, so umlauts stay part of a word —
 *    the SQLite twin drops them. The two backends need not rank alike;
 *    each must stay correct on its own, and RRF
 *    fuses ranks only, so the fused score keeps its meaning
 *    (`touchedRows` relies on that).
 *  - Vectors are stored as `halfvec` (16-bit numbers, half the space). The
 *    search index (HNSW) covers only the first `coarse` numbers
 *    (`subvector`), and the candidates are re-ordered by the full vector in
 *    the same statement (see vectors.ts for why).
 *  - Several processes may share one database (editor backend and local
 *    agent both serve the most closed space). Writes are idempotent
 *    upserts; `rebuild` serialises itself with an advisory lock so two
 *    boots cannot interleave their deletes and inserts.
 *  - The `docs` table is partitioned by reader groups (ADR 0071;
 *    Postgres partitioning, `PARTITION BY LIST (readers_key)`): all
 *    bundles with the same `readers` list share one partition, created
 *    when the first section with these groups arrives. A person who may read
 *    1 000 bundles reads only a few partitions, not 1 000
 *    (with one partition per bundle a search took about 6 s, ADR 0070).
 *    The BM25 and HNSW indexes are declared once on the parent table;
 *    Postgres creates them on every partition, also on later ones (tried
 *    with pg_search 0.26.6, community edition). A query that names reader
 *    groups (`readers_key = ANY(…)`) only visits their partitions
 *    (partition pruning). Which reader groups a search names: `readersKeysOf`.
 *
 * EVERY QUERY THAT READS SECTIONS KEEPS TO THE READABLE BUNDLES (ADR 0009,
 * ADR 0022). The reader groups (`readers_key`) only choose the partitions
 * to read; they grant nothing. Rows of a bundle whose `readers` just changed
 * lie, until the index service has read that bundle anew, beside the
 * bundles of their old reader groups. The database does not check this
 * for us: Row-Level Security, which would make PostgreSQL itself refuse rows of other bundles, is
 * deferred (ADR 0022, docs/further_dev/rls.md). So a new query here that
 * reads `docs` without `bundle_id = ANY(…)` would show a person sections
 * of bundles in her trust space she may not read — the search hits, their
 * full text, titles of related sections. What stays safe even then: the
 * other trust space (its own database, ADR 0003) and reading notes by path
 * (files, checked by `authorize()`, ADR 0021). The tripwire
 * `test/bundle-filter-tripwire.test.ts` reads every source file of every
 * package and fails on such a query, here or anywhere else, unless its
 * method is on its list with a reason why nothing unreadable reaches the
 * caller through it.
 *  - With an index service (indexer) the endpoints open this index
 *    read-only (`readOnly`): they search, the indexer writes. Their write
 *    calls are then no-ops, see `upsert`.
 */

const KEY_SEP = "\u0000";

function keyOf(file: string, section_id: string): string {
  return `${file}${KEY_SEP}${section_id}`;
}

/** Score multipliers by tier (§5.6 step 4); never by usage frequency. */
const TIER_WEIGHT: Record<Tier, number> = {
  binding: 1.3,
  recommended: 1.1,
  informational: 1.0,
};

interface RawEdgeRow {
  file: string;
  section_id: string;
  rel: string;
  origin: string;
  state: string | null;
  note: string | null;
  /** ADR 0047: the stored approval (`indexedApproval`), or null. */
  approval: string | null;
}

interface DocRow {
  id: string | number;
  file: string;
  section_id: string;
  title: string;
  body: string;
  summary: string;
  type: string | null;
  classification: string;
  classification_confirmed: boolean;
  trust_admits_cloud: boolean;
  validity: string;
  trust: string;
  tier: string | null;
  bundle: string | null;
  bundle_id: string | null;
  readers_key: string;
  depth: number;
}

export interface PostgresVecIndexOptions {
  /** A libpq connection string, e.g. postgres://user:pw@host:5432/db. */
  url: string;
  embedder: EmbedderPort;
  /** RRF candidate pool size per arm before fusion. */
  poolSize?: number;
  /** Below this best fused score, the result is flagged as a weak match. */
  weakMatchThreshold?: number;
  /** Length of the shortened search vector (MRL); see SqliteVecIndexOptions. */
  coarseDimension?: number;
  /** Candidates of the coarse pass per wanted one (default 4). */
  oversample?: number;
  /** Second stage for `query` only; see `rerankHead`. */
  rerank?: RerankSettings;
  /**
   * A search narrowed to some sections (`only`, `paths`): how many sections
   * the vector index reads at most while it looks for enough of them
   * (pgvector's `hnsw.max_scan_tuples`; TAFLUX_VECTOR_MAX_SCAN_TUPLES).
   * Default 20 000, pgvector's own (ADR 0072).
   */
  maxScanTuples?: number;
  /**
   * A narrowed search whose index pass found too few: up to this many
   * sections let through, the request is compared with each of them;
   * above it, the result says `vector_incomplete` unless the caller asked
   * for `thorough` (TAFLUX_VECTOR_EXACT_LIMIT; default 20 000; ADR 0072).
   */
  exactLimit?: number;
  /**
   * How the word search (BM25) splits title and body into words. Unset:
   * every word counts. Part of the stored layout: a
   * database built with other settings is rebuilt, like one for another
   * embedder (the vectors come back from the cache).
   */
  fts?: FtsSettings;
  /**
   * Open without creating or changing anything: the role may only read.
   * An endpoint behind an index service (indexer) opens its database so.
   * The schema must already be there and match, or every call fails with
   * a message naming the indexer.
   */
  readOnly?: boolean;
  /**
   * Leave out edges whose far end this database does not hold. Set for a
   * filtering space: there a far end may be a section the space does not
   * admit, and listing the edge would name its id. The indexer keeps such
   * edges stored, so they come back when the section becomes admitted;
   * hiding them at read time keeps incremental reads correct. The most
   * closed space shows them as dangling instead.
   *
   * Both ends: an edge is listed only when the section
   * asked about is held as well (see `backlinks`).
   */
  hideEdgesToMissing?: boolean;
}

/** A section as admission sees it (`admissionOf`). */
export interface AdmissionRow {
  file: string;
  section_id: string;
  classification: Classification;
  classification_confirmed: boolean;
  trust_admits_cloud: boolean;
}

/**
 * One candidate of a search as the measuring aid sees it
 * (`PostgresVecIndex.explainQuery`), in the order the search returned.
 */
export interface QueryExplainCandidate {
  file: string;
  section_id: string;
  title: string;
  bundle_id: string | null;
  /** Place in the text arm (BM25), from 1; absent: not found by words. */
  ftsRank?: number;
  /** Place in the vector arm, from 1; absent: not among its nearest. */
  vecRank?: number;
  /**
   * Cosine of request and section in the vector arm (1 is the same
   * direction). With a shortened search vector, the full vector's cosine
   * for the candidates it re-ordered; absent with `vecRank`.
   */
  cosine?: number;
  /** The fused value (RRF) before the tier weight. */
  fused: number;
  /** The fused value times the tier weight: the order before the reranker. */
  weighted: number;
  /** The reranker's raw score; only for sections in the head it read. */
  rerank?: number;
}

/** What `explainQuery` reports beside the answer. */
export interface QueryExplain {
  /** Every candidate after the filters, in the returned order. */
  candidates: QueryExplainCandidate[];
  /** How many keys each arm returned before the filters. */
  ftsCount: number;
  vecCount: number;
  /**
   * Absent when the search had no reranker (none configured, or
   * `rerank: false`) or fewer than two candidates. `wanted`: the `when` in force for this search asked
   * for it; `wantedBySetting`: the index's own `when` would have;
   * `read`: the reranker answered; `head`: how many it was sent.
   */
  rerank?: {
    wanted: boolean;
    wantedBySetting: boolean;
    read: boolean;
    head: number;
    error?: string;
  };
  /**
   * The request's average cosine to every section the vector arm could
   * have found (after the same conditions and bundles), for a measure
   * adjusted to the request: a request near everything (a general word)
   * gets a high mean, one near nothing a low one. Absent without a vector
   * (empty request) or without sections.
   */
  meanCosine?: number;
  /**
   * Milliseconds: embedding the request, each arm, the reranker, the mean
   * (a full scan, measuring aid only; not in `vec`), all.
   */
  ms: { embed: number; fts: number; vec: number; rerank: number; mean: number; total: number };
}

/**
 * Settings of the word search (docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md
 * §8.3c). Stopwords (Füllwörter) are dropped when the text is indexed and
 * when it is searched, for every language listed at once: the texts mix
 * the four languages of the editor, and the request's language is not the
 * interface's. A stemmer cuts words to their stem; it applies to one
 * language only, wrong for text in another.
 */
export interface FtsSettings {
  /** pg_search names, e.g. ["German", "English", "Italian", "French"]. */
  stopwords?: readonly string[];
  /** One pg_search name, e.g. "German"; unset: no stemming. */
  stemmer?: string;
  /**
   * Words taken out of the request only, before the word search (not out
   * of the index): pg_search offers no own list, and its German one keeps
   * «wer». Compared without case.
   */
  extraStopwords?: readonly string[];
}

/** The languages pg_search 0.26 knows for stopwords and stemmers. */
export const FTS_LANGUAGES = [
  "Czech",
  "Danish",
  "Dutch",
  "English",
  "Finnish",
  "French",
  "German",
  "Hungarian",
  "Italian",
  "Norwegian",
  "Polish",
  "Portuguese",
  "Russian",
  "Spanish",
  "Swedish",
] as const;

/**
 * Checks the settings and gives them in pg_search's spelling. Fail closed:
 * an unknown language stops the index instead of silently searching every
 * word (a typo would otherwise go unnoticed until the results look odd).
 */
export function normalizeFts(fts: FtsSettings | undefined): FtsSettings | undefined {
  if (!fts) return undefined;
  const known = (l: string): string => {
    const hit = FTS_LANGUAGES.find((k) => k.toLowerCase() === l.trim().toLowerCase());
    if (!hit) {
      throw new Error(`Unknown language "${l}" for the word search; known: ${FTS_LANGUAGES.join(", ")}`);
    }
    return hit;
  };
  const stopwords = (fts.stopwords ?? []).filter((l) => l.trim() !== "").map(known);
  const stemmer = fts.stemmer?.trim() ? known(fts.stemmer) : undefined;
  const extra = (fts.extraStopwords ?? []).map((w) => w.trim().toLowerCase()).filter(Boolean);
  if (!stopwords.length && !stemmer && !extra.length) return undefined;
  return {
    ...(stopwords.length ? { stopwords } : {}),
    ...(stemmer ? { stemmer } : {}),
    ...(extra.length ? { extraStopwords: extra } : {}),
  };
}

/** The tokenizer cast of the BM25 index for a text column, or none. */
function ftsTokenizer(fts: FtsSettings | undefined): string {
  const args: string[] = [];
  if (fts?.stopwords?.length) args.push(`'stopwords_language=${fts.stopwords.join(",")}'`);
  if (fts?.stemmer) args.push(`'stemmer=${fts.stemmer}'`);
  return args.length ? `::pdb.simple(${args.join(", ")})` : "";
}

/** The database is behind or built for another layout; see `readOnly`. */
export class IndexNotReadyError extends Error {
  constructor(detail: string) {
    super(
      `the search index in this database is not ready (${detail}). ` +
        "It is written by the index service (taflux-indexer); check that it " +
        "runs and has finished its first pass.",
    );
    this.name = "IndexNotReadyError";
  }
}

/** One note's complete set of sections and edges, for `applyChanges`. */
export interface NoteRows {
  file: string;
  entries: IndexEntry[];
  edges: EdgeEntry[];
}

/** A full pass written in portions (`PostgresVecIndex.beginFullWrite`, ADR 0067). */
export interface FullWrite {
  /** One portion of notes: their sections (with vectors) and edges. */
  add(notes: NoteRows[]): Promise<void>;
  /** The rest of the pass and COMMIT; the write is closed afterwards. */
  finish(change: {
    commit: string;
    pruneEdgesToMissing?: boolean;
    metaFiles?: { path: string; content: string }[];
    termUsage?: { kind: string; term: string; count: number }[];
  }): Promise<{ edgesPruned: number }>;
  /** ROLLBACK; nothing of the pass stays. Does nothing once closed. */
  abort(): Promise<void>;
}

/**
 * Version of the tables and of what the index service writes into a row. A
 * database written by an older version or for another embedder dimension is
 * dropped and rebuilt — the index is derived and `CREATE TABLE IF NOT EXISTS`
 * alone would keep old columns and fail on the first write (same reasoning
 * as the SQLite file).
 *
 * Raise it also when only the reading of a note changes (header keys, the
 * form of an id): the marker then names the same commit, so without a new
 * version nothing is read again, and a search silently misses every section
 * the older code could not read (ADR 0025, point 3).
 * `mcp-server/test/index-format.test.ts` holds the rows of a fixed note.
 *
 * 4 (ADR 0047): `docs.fingerprint`, `edges.approval`.
 * 5 (ADR 0071): `docs` partitioned by `readers_key`, `bundle_reader_groups`.
 * 6 (ADR 0073): `docs.note_title` in the BM25 index.
 * 7 (ADR 0074): `doc_files`.
 * 8 (ADR 0097, ADR 0099): the header under `x-taflux-state`, ids from 4 digits.
 * 9 (ADR 0071): `bundle_reader_groups`, until then `bundle_circles`.
 */
export const INDEX_SCHEMA_VERSION = 9;

export class PostgresVecIndex implements IndexPort {
  private readonly pool: pg.Pool;
  private readonly embedder: EmbedderPort;
  private readonly poolSize: number;
  private readonly weakMatchThreshold: number;
  private readonly layout: VectorLayout;
  private readonly fts: FtsSettings | undefined;
  private readonly rerank: RerankSettings | undefined;
  private readonly ready: Promise<void>;
  private readonly readOnly: boolean;
  private readonly hideEdgesToMissing: boolean;
  private readonly maxScanTuples: number;
  private readonly exactLimit: number;
  /** Partitions known to exist, so each is created once per process. */
  private readonly partitions = new Set<string>();

  constructor(opts: PostgresVecIndexOptions) {
    this.embedder = opts.embedder;
    this.poolSize = opts.poolSize ?? 50;
    this.weakMatchThreshold = opts.weakMatchThreshold ?? 0.02;
    this.layout = vectorLayout(this.embedder, opts.coarseDimension, opts.oversample);
    this.rerank = opts.rerank;
    this.fts = normalizeFts(opts.fts);
    this.readOnly = opts.readOnly ?? false;
    this.hideEdgesToMissing = opts.hideEdgesToMissing ?? false;
    this.maxScanTuples = positiveIntOr(opts.maxScanTuples, DEFAULT_MAX_SCAN_TUPLES, "maxScanTuples");
    this.exactLimit = positiveIntOr(opts.exactLimit, DEFAULT_EXACT_LIMIT, "exactLimit");
    // pgvector's HNSW index hands a query at most `hnsw.ef_search`
    // candidates (40 unless set). The vector arm asks the index for
    // `poolSize` sections (50), or with a shortened search vector for
    // `oversample` times as many (200), which the full vector then
    // re-orders (vectorKeys). With 40, a search whose best sections lie in
    // one partition lost the rest without any error (measured recall 0.80
    // over 50, 0.99 with 100, 1 to 2 ms more;
    // docs/entwurf/leserkreis-partitionen.md#tfx-8239069). Twice what the
    // index is asked for, at least 100, so it searches beyond the bare
    // count.
    //
    // Set on every new connection, because the setting lives in the
    // session and a pool opens new sessions at any time. It is set in the
    // pool's `onConnect`, not in its `connect` event: the pool waits for
    // `onConnect` before it hands the connection out, so the first query
    // runs after the SET. In the `connect` event nobody waits: the first
    // query would queue behind the running SET, which pg 8 allows only
    // with a DeprecationWarning («Calling client.query() when the client
    // is already executing a query») and pg 9 refuses, so the first search
    // of every new connection would fail.
    //
    // A failed SET costs recall, not safety: logged, and the connection is
    // handed out all the same. Rethrowing would make the pool close the
    // connection and fail the query.
    const efSearch = hnswEfSearchFor(isTwoPass(this.layout) ? this.poolSize * this.layout.oversample : this.poolSize);
    this.pool = new pg.Pool({
      connectionString: opts.url,
      max: 4,
      onConnect: async (client) => {
        try {
          await client.query(`SET hnsw.ef_search = ${efSearch}`);
        } catch (err) {
          console.error(`[taflux] could not set hnsw.ef_search: ${err instanceof Error ? err.message : String(err)}`);
        }
      },
    });
    // An idle connection that the server closes (restart, failover, a
    // dropped database) is reported on the pool. Without a listener Node
    // treats that as an uncaught error and ends the whole endpoint; with
    // it, the pool drops the connection and the next query opens a new one.
    this.pool.on("error", (err) => {
      console.error(`[taflux] postgres connection lost: ${err.message}`);
    });
    // Every public method awaits `ready`, so a failed schema init surfaces
    // on first use and the caller's retry logic (lazy index) applies.
    this.ready = this.initSchema();
    this.ready.catch(() => {
      /* surfaced per call; an unhandled-rejection crash helps nobody */
    });
  }

  /**
   * What the stored vectors depend on beyond their length, and how the word
   * search splits words. The word search is named only when set, so a
   * database built without settings keeps its key and is not rebuilt.
   * `extraStopwords` acts on the request only and is left out.
   */
  private layoutKey(): string {
    const index =
      this.fts && (this.fts.stopwords || this.fts.stemmer)
        ? {
            fts: {
              ...(this.fts.stopwords ? { stopwords: this.fts.stopwords } : {}),
              ...(this.fts.stemmer ? { stemmer: this.fts.stemmer } : {}),
            },
          }
        : {};
    return JSON.stringify({
      coarse: this.layout.coarse,
      embedder: this.embedder.identity ?? "unnamed",
      ...index,
    });
  }

  private async initSchema(): Promise<void> {
    if (this.readOnly) return this.checkSchema();
    const dim = this.layout.full;
    const coarse = this.layout.coarse;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // Serialise against a second process booting at the same time.
      await client.query("SELECT pg_advisory_xact_lock(hashtext('taflux_index_schema'))");
      // pg_search needs pgvector installed first (it fails with "required
      // extension vector is not installed" otherwise).
      await client.query("CREATE EXTENSION IF NOT EXISTS vector");
      // Created by the superuser in docker/postgres/init-spaces.sh; here only
      // checked. Missing, this fails loudly on first use — there is no
      // quiet fallback to another text search.
      await client.query("CREATE EXTENSION IF NOT EXISTS pg_search");
      await client.query(`
        CREATE TABLE IF NOT EXISTS taflux_meta (
          only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
          version integer NOT NULL,
          dimension integer NOT NULL
        )`);
      await client.query("ALTER TABLE taflux_meta ADD COLUMN IF NOT EXISTS layout text");
      // "Read up to commit X" (entwurf §5): written in the same transaction
      // as the rows it describes, so marker and content never disagree.
      await client.query("ALTER TABLE taflux_meta ADD COLUMN IF NOT EXISTS indexed_commit text");
      // The commit `precedence_not_here` was worked out for (ADR 0114); every
      // other write empties it, so an interrupted pass is caught up.
      await client.query("ALTER TABLE taflux_meta ADD COLUMN IF NOT EXISTS not_here_commit text");
      const meta = await client.query("SELECT version, dimension, layout FROM taflux_meta");
      const row = meta.rows[0] as { version: number; dimension: number; layout: string | null } | undefined;
      if (row && (row.version !== INDEX_SCHEMA_VERSION || row.dimension !== dim || row.layout !== this.layoutKey())) {
        // CASCADE takes the partitions with the parent table.
        await client.query("DROP TABLE IF EXISTS docs CASCADE");
        await client.query("DROP TABLE IF EXISTS edges");
        await client.query("DROP TABLE IF EXISTS bundle_reader_groups");
        // Its name up to version 8: left standing, nothing would ever drop it.
        await client.query("DROP TABLE IF EXISTS bundle_circles");
        await client.query("DROP TABLE IF EXISTS doc_files");
        await client.query("DROP TABLE IF EXISTS meta_files");
        await client.query("DROP TABLE IF EXISTS term_usage");
        await client.query("DROP TABLE IF EXISTS precedence_not_here");
        await client.query("DELETE FROM taflux_meta");
      }
      await client.query(
        `INSERT INTO taflux_meta (version, dimension, layout) VALUES ($1, $2, $3)
         ON CONFLICT (only_row) DO UPDATE
           SET version = excluded.version, dimension = excluded.dimension,
               layout = excluded.layout`,
        [INDEX_SCHEMA_VERSION, dim, this.layoutKey()],
      );
      // `readers_key` is the partition key (ADR 0071) and therefore part of
      // every unique key. `bundle_id` stays in the key, right after it: the
      // queries that read the rows of known hits name readers_key, bundle, file
      // and id (`rowsByKeys`, `stage`) and find them by this index. A section outside
      // any bundle carries '' in both (its own partition), because a key
      // column cannot be NULL.
      await client.query(`
        CREATE TABLE IF NOT EXISTS docs (
          id bigserial,
          file text NOT NULL,
          section_id text NOT NULL,
          title text NOT NULL,
          body text NOT NULL,
          note_title text NOT NULL DEFAULT '',
          summary text NOT NULL,
          type text,
          classification text NOT NULL,
          classification_confirmed boolean NOT NULL DEFAULT false,
          validity text NOT NULL,
          trust text NOT NULL,
          trust_admits_cloud boolean NOT NULL DEFAULT false,
          tier text,
          bundle text,
          bundle_id text NOT NULL DEFAULT '',
          readers_key text NOT NULL DEFAULT '',
          depth integer NOT NULL,
          fingerprint text NOT NULL DEFAULT '',
          embedding halfvec(${dim}) NOT NULL,
          PRIMARY KEY (readers_key, bundle_id, file, section_id)
        ) PARTITION BY LIST (readers_key)`);
      // Under which reader groups the rows of each bundle are stored right
      // now (ADR 0071, point 5). Written in the same transaction as the rows
      // (`insertRows`, `pruneReaderGroups`), so it never names a set of reader groups whose rows
      // are not committed. A search takes the readable bundles from the
      // manifests and asks this table for their reader groups. Worked out from the
      // manifests instead, a bundle whose `readers` just changed would be
      // looked for in its new partition while its rows still lie in the old
      // one, and would be missing from every search until the index service
      // has run. One bundle may briefly have two rows here: its rows under
      // the old and the new reader groups within one pass.
      await client.query(`
        CREATE TABLE IF NOT EXISTS bundle_reader_groups (
          bundle_id text NOT NULL,
          readers_key text NOT NULL,
          PRIMARY KEY (bundle_id, readers_key)
        )`);
      // The bundle of every file that has sections here (ADR 0074): where a
      // section of a known file lies, without reading every partition.
      // Written with the sections (`insertRows`); a file with no section
      // left loses its row (`dropFiles`, `pruneFiles`). So it holds no path
      // of a file this space does not hold.
      await client.query(`
        CREATE TABLE IF NOT EXISTS doc_files (
          file text PRIMARY KEY,
          bundle_id text NOT NULL
        )`);
      await client.query("CREATE INDEX IF NOT EXISTS docs_section_id ON docs (section_id)");
      await client.query("CREATE INDEX IF NOT EXISTS docs_file ON docs (file)");
      // BM25 over title, id and body, declared on the parent: Postgres
      // creates it on every partition. One pg_search index per table is the
      // limit. `key_field` is gone: since pg_search 0.26 it is a no-op and
      // warned on every partition. The filter columns (validity, trust) stay
      // out of it: Postgres applies them after the index all the same,
      // which is correct and at this size not slower.
      // With stopwords or a stemmer (FtsSettings) title and body go in
      // through pg_search's tokenizer; a search on them uses it too.
      // The note's title too (ADR 0073): a word that stands only in it,
      // such as a project name, finds the note's sections.
      const tok = ftsTokenizer(this.fts);
      await client.query(
        tok
          ? `CREATE INDEX IF NOT EXISTS docs_bm25 ON docs
               USING bm25 (id, (title${tok}), section_id, (body${tok}), (note_title${tok}))`
          : `CREATE INDEX IF NOT EXISTS docs_bm25 ON docs
               USING bm25 (id, title, section_id, body, note_title)`,
      );
      // HNSW over the cosine distance of the first `coarse` numbers. The
      // query must repeat this expression exactly (coarseExpr), or Postgres
      // cannot use the index. pgvector indexes halfvec up to 4000 numbers.
      await client.query(
        `CREATE INDEX IF NOT EXISTS docs_embedding ON docs
           USING hnsw ((${coarseExpr(coarse)}) halfvec_cosine_ops)`,
      );
      await client.query(`
        CREATE TABLE IF NOT EXISTS edges (
          src_file text NOT NULL,
          src_id text NOT NULL,
          rel text NOT NULL,
          dst_file text NOT NULL,
          dst_id text NOT NULL,
          origin text NOT NULL,
          state text,
          note text,
          approval text,
          UNIQUE (src_file, src_id, rel, dst_file, dst_id)
        )`);
      await client.query("CREATE INDEX IF NOT EXISTS edges_dst ON edges (dst_file, dst_id)");
      await client.query("CREATE INDEX IF NOT EXISTS edges_src ON edges (src_file, src_id)");
      // The edges pointing at an id wherever it is (ADR 0059): a small pass
      // that moves an id deletes and rewrites them (`retarget`). Without it
      // every edge was read: about 50 ms at 100 000 notes, ten times that at
      // the planned 1 000 000.
      await client.query("CREATE INDEX IF NOT EXISTS edges_dst_id ON edges (dst_id)");
      // The metadata an endpoint without the folder needs
      // (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-4e06a1b): a fixed
      // list of files, written by the index service in the same transaction
      // as the sections, so both stem from the same commit.
      await client.query(`
        CREATE TABLE IF NOT EXISTS meta_files (
          path text PRIMARY KEY,
          content text NOT NULL,
          commit text NOT NULL
        )`);
      // How often each term is used, counted ONLY over the sections this
      // trust space admits (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-30dad5a,
      // Frage 7; §9.4). Here and not in the directory: a count over the
      // whole base would tell a filtering space how often a term stands in
      // bundles it may not see. Written by the index service in the same
      // transaction as the sections; a missing row means 0.
      await client.query(`
        CREATE TABLE IF NOT EXISTS term_usage (
          kind text NOT NULL,
          term text NOT NULL,
          count integer NOT NULL CHECK (count > 0),
          PRIMARY KEY (kind, term)
        )`);
      // What a filtering endpoint withheld, counted afterwards by the index
      // service (Entscheid 24): numbers only, never a
      // section id. The endpoint may not call inward; it waits for its row
      // here, in its own database, which the service writes from inside.
      await client.query(`
        CREATE TABLE IF NOT EXISTS delivery_omissions (
          delivery_id text NOT NULL,
          kind text NOT NULL,
          withheld integer NOT NULL CHECK (withheld >= 0),
          checked boolean NOT NULL,
          at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY (delivery_id, kind)
        )`);
      // How many of `withheld` only lack a confirmation. Added later; a
      // database from before gets the column when the index service starts.
      await client.query(
        "ALTER TABLE delivery_omissions ADD COLUMN IF NOT EXISTS unconfirmed integer NOT NULL DEFAULT 0",
      );
      // The rules here whose exception or contradiction this database does
      // not hold (ADR 0114): how many of which kind, never which. `any`
      // without a number is all the disclosure level L1 allows.
      await client.query(`
        CREATE TABLE IF NOT EXISTS precedence_not_here (
          file text NOT NULL,
          section_id text NOT NULL,
          kind text NOT NULL CHECK (kind IN ('any', 'has_exception', 'contradicts')),
          count integer CHECK (count > 0),
          PRIMARY KEY (file, section_id, kind),
          CHECK ((kind = 'any') = (count IS NULL))
        )`);
      const parts = await client.query(
        `SELECT c.relname FROM pg_inherits i
           JOIN pg_class c ON c.oid = i.inhrelid
           JOIN pg_class p ON p.oid = i.inhparent
          WHERE p.relname = 'docs'`,
      );
      for (const r of parts.rows as { relname: string }[]) {
        this.partitions.add(r.relname);
      }
      // The reading role of this database: SELECT on the parent tables
      // only (ADR 0022). Also on every start, so an older installation
      // loses the rights on partitions and on the
      // embedding cache that its default privileges had granted.
      await client.query(READER_RIGHTS_SQL);
      await client.query("COMMIT");
    } catch (err) {
      await this.rollback(client);
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Read-only open: the schema must be the one this code expects. Checked
   * before the first search, so an endpoint whose indexer has not run, or
   * runs with another embedder, says so instead of returning nothing.
   */
  private async checkSchema(): Promise<void> {
    let row: { version: number; dimension: number; layout: string | null } | undefined;
    try {
      const meta = await this.pool.query("SELECT version, dimension, layout FROM taflux_meta");
      row = meta.rows[0] as typeof row;
    } catch {
      throw new IndexNotReadyError("no taflux_meta table");
    }
    if (!row) throw new IndexNotReadyError("empty taflux_meta");
    if (row.version !== INDEX_SCHEMA_VERSION) {
      throw new IndexNotReadyError(`schema ${row.version}, this code reads ${INDEX_SCHEMA_VERSION}`);
    }
    if (row.dimension !== this.layout.full || row.layout !== this.layoutKey()) {
      throw new IndexNotReadyError("built for another embedder or vector layout than this endpoint uses");
    }
  }

  /**
   * Creates the partition of each set of reader groups that has none yet (ADR
   * 0071). Inside the caller's transaction. The partition's name is derived
   * from the reader groups' key by a hash, so no group name ever becomes part of
   * an SQL identifier; the key itself goes in as a quoted literal (DDL takes
   * no parameters).
   */
  /**
   * ROLLBACK, and the partitions this process knows are forgotten: one made
   * in the transaction rolled back is gone again, and `ensurePartitions`
   * would otherwise not make it anew ("no partition of relation docs found
   * for row" in the next write, e.g. after a full pass in portions,
   * ADR 0067, whose rollback comes after it made partitions).
   * The next write makes each partition again with `IF NOT EXISTS`.
   */
  private async rollback(client: pg.PoolClient): Promise<void> {
    await client.query("ROLLBACK").catch(() => undefined);
    this.partitions.clear();
  }

  private async ensurePartitions(client: pg.PoolClient, readersKeys: Iterable<string>): Promise<void> {
    for (const key of new Set(readersKeys)) {
      const name = partitionName(key);
      if (this.partitions.has(name)) continue;
      await client.query("SELECT pg_advisory_xact_lock(hashtext('taflux_index_partitions'))");
      await client.query(
        `CREATE TABLE IF NOT EXISTS ${name} PARTITION OF docs
           FOR VALUES IN (${client.escapeLiteral(key)})`,
      );
      // A partition is read through `docs` only (ADR 0022): an installation
      // whose default privileges still grant on new tables would otherwise
      // let the reading role query it directly.
      await client.query(revokeReaderSql(name));
      this.partitions.add(name);
    }
  }

  /**
   * Writes sections. On a read-only index (endpoint behind an indexer) this
   * and the other write calls are no-ops: the write tools still call them
   * after their commit (`reindexNote`), but here the indexer owns the
   * database, and the endpoint's role could not write anyway. The commit
   * itself announces the change to the indexer (git-adapter `onCommit`).
   */
  async upsert(entries: IndexEntry[]): Promise<void> {
    await this.ready;
    if (this.readOnly || entries.length === 0) return;
    const vectors = await this.embedEntries(entries);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // A section whose bundle changed its reader groups would otherwise stay in
      // the old partition as well: the upsert only replaces a row under the
      // same key, and the key now names another set of reader groups. `applyChanges`
      // deletes by file first and needs none of this.
      await client.query(
        `DELETE FROM docs d
          USING unnest($1::text[], $2::text[], $3::text[], $4::text[])
                AS w(bundle_id, file, section_id, readers_key)
          WHERE d.bundle_id = w.bundle_id AND d.file = w.file
            AND d.section_id = w.section_id AND d.readers_key <> w.readers_key`,
        [
          entries.map((e) => e.bundle_id ?? ""),
          entries.map((e) => e.file),
          entries.map((e) => e.section_id),
          entries.map((e) => readersKeyOf(e)),
        ],
      );
      await this.insertRows(client, entries, vectors);
      await this.pruneReaderGroups(
        client,
        entries.map((e) => e.bundle_id ?? ""),
      );
      await client.query("COMMIT");
    } catch (err) {
      await this.rollback(client);
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Works out the vectors of these entries and leaves them to the embedder
   * (its cache, `CachingEmbedder`), without writing anything (ADR 0057).
   * For the index service: every space works out its vectors one after
   * another, the most closed first, before the spaces write at the same
   * time; `applyChanges` then finds each vector in the cache. The vectors
   * are not kept here: with a real model, those of every space at once
   * would be gigabytes.
   */
  async warmVectors(entries: IndexEntry[]): Promise<void> {
    await this.ready;
    await this.embedEntries(entries);
  }

  /** The embedder input of a section; part of the embedding cache key. */
  private embedEntries(entries: IndexEntry[]): Promise<number[][]> {
    if (entries.length === 0) return Promise.resolve([]);
    return this.embedder.embed(
      entries.map((e) => sectionEmbeddingInput(e)),
      "document",
    );
  }

  private async insertRows(client: pg.PoolClient, entries: IndexEntry[], vectors: number[][]): Promise<void> {
    await this.ensurePartitions(
      client,
      entries.map((e) => readersKeyOf(e)),
    );
    await upsertMany(
      client,
      "docs",
      DOC_COLS,
      ["readers_key", "bundle_id", "file", "section_id"],
      // biome-ignore lint/style/noNonNullAssertion: embed returns one vector per entry, in the order of the entries.
      entries.map((e, i) => [...docValues(e), toVectorLiteral(normalize(vectors[i]!))]),
    );
    const pairs = new Map<string, [string, string]>();
    for (const e of entries) {
      const pair: [string, string] = [e.bundle_id ?? "", readersKeyOf(e)];
      pairs.set(JSON.stringify(pair), pair);
    }
    if (pairs.size > 0) {
      await client.query(
        `INSERT INTO bundle_reader_groups (bundle_id, readers_key)
           SELECT * FROM unnest($1::text[], $2::text[])
         ON CONFLICT DO NOTHING`,
        [[...pairs.values()].map((p) => p[0]), [...pairs.values()].map((p) => p[1])],
      );
    }
    const files = new Map<string, string>();
    for (const e of entries) files.set(e.file, e.bundle_id ?? "");
    if (files.size > 0) {
      await client.query(
        `INSERT INTO doc_files (file, bundle_id)
           SELECT * FROM unnest($1::text[], $2::text[])
         ON CONFLICT (file) DO UPDATE SET bundle_id = excluded.bundle_id`,
        [[...files.keys()], [...files.values()]],
      );
    }
  }

  /**
   * Deletes the rows of `doc_files` of these files under which no section is
   * stored any more (ADR 0074), after single sections were deleted. Before
   * `pruneReaderGroups`: the reader groups of the file's bundle say which partitions
   * to look in, so one statement per file reads only those.
   */
  private async pruneFiles(client: pg.PoolClient, files: Iterable<string>): Promise<void> {
    for (const file of new Set(files)) {
      const place = await client.query<{ bundle_id: string }>("SELECT bundle_id FROM doc_files WHERE file = $1", [
        file,
      ]);
      const bundle = place.rows[0]?.bundle_id;
      if (bundle === undefined) continue;
      const keys = await readersKeysOfBundles(client, [bundle]);
      const held =
        keys.length > 0 &&
        ((
          await client.query(
            `SELECT 1 FROM docs
              WHERE readers_key = ANY($1::text[]) AND bundle_id = $2 AND file = $3 LIMIT 1`,
            [keys, bundle, file],
          )
        ).rowCount ?? 0) > 0;
      if (!held) await client.query("DELETE FROM doc_files WHERE file = $1", [file]);
    }
  }

  /**
   * Deletes the rows of `bundle_reader_groups` of these bundles under which no
   * section is stored any more (ADR 0071): the old reader groups after a bundle's
   * rows moved, a bundle whose last note went. Inside the caller's write
   * transaction, after its deletes and inserts. One statement per pair with
   * `readers_key` as a value, so PostgreSQL plans only that one partition;
   * a statement comparing with `bundle_reader_groups` inside would plan every
   * partition. A pass touches one or a few bundles, so few statements.
   */
  private async pruneReaderGroups(client: pg.PoolClient, bundleIds: Iterable<string>): Promise<void> {
    const ids = [...new Set(bundleIds)];
    if (ids.length === 0) return;
    const pairs = await client.query<{ bundle_id: string; readers_key: string }>(
      "SELECT bundle_id, readers_key FROM bundle_reader_groups WHERE bundle_id = ANY($1::text[])",
      [ids],
    );
    for (const p of pairs.rows) {
      const held = await client.query(
        `SELECT 1 FROM docs
          WHERE readers_key = $1 AND bundle_id = ANY($2::text[]) LIMIT 1`,
        [p.readers_key, [p.bundle_id]],
      );
      if ((held.rowCount ?? 0) > 0) continue;
      await client.query("DELETE FROM bundle_reader_groups WHERE bundle_id = $1 AND readers_key = $2", [
        p.bundle_id,
        p.readers_key,
      ]);
    }
  }

  async remove(keys: { file: string; section_id: string }[]): Promise<void> {
    await this.ready;
    if (this.readOnly || keys.length === 0) return;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const gone: string[] = [];
      for (const k of keys) {
        const r = await client.query<{ bundle_id: string }>(
          "DELETE FROM docs WHERE file=$1 AND section_id=$2 RETURNING bundle_id",
          [k.file, k.section_id],
        );
        gone.push(...r.rows.map((x) => x.bundle_id));
      }
      await this.pruneFiles(
        client,
        keys.map((k) => k.file),
      );
      await this.pruneReaderGroups(client, gone);
      await client.query("COMMIT");
    } catch (err) {
      await this.rollback(client);
      throw err;
    } finally {
      client.release();
    }
  }

  /** The commit this database was last brought up to, or null. */
  async indexedCommit(): Promise<string | null> {
    await this.ready;
    const res = await this.pool.query("SELECT indexed_commit FROM taflux_meta");
    const row = res.rows[0] as { indexed_commit: string | null } | undefined;
    return row?.indexed_commit ?? null;
  }

  /**
   * The indexer's one write: for every note in `notes` its sections and
   * edges are replaced as a whole (so a section deleted from a note
   * disappears), every file in `removed` loses its sections and edges, and
   * the marker moves to `commit` — all in one transaction. A reader sees
   * the database before or after a commit's changes, never half of them,
   * and the marker never claims a commit whose rows are missing.
   *
   * `replaceAll` empties the database first (full pass after a schema
   * change, or «neu einlesen» for everything).
   */
  async applyChanges(change: {
    notes: NoteRows[];
    removed: string[];
    commit: string;
    replaceAll?: boolean;
    edges?: EdgeEntry[];
    /**
     * The edges of other notes that point at a section whose place changed
     * (ADR 0054): every row whose far end is one of `ids` is deleted and
     * `edges` written instead, besides the notes' own edges.
     */
    retarget?: { ids: string[]; edges: EdgeEntry[] };
    /**
     * When given, replaces every row of `meta_files` (entwurf §2.4). The
     * caller decides which files go in; this method writes what it gets.
     */
    metaFiles?: { path: string; content: string }[];
    /**
     * Deletes, in the same transaction, every edge one of whose ends this
     * database does not hold (Absicherung 1 for edges,
     * Entscheid 22). Set for a filtering space: such an edge would name a
     * section the space does not admit. Returns how many it deleted.
     */
    pruneEdgesToMissing?: boolean;
    /**
     * When given, replaces every row of `term_usage` (§6, Frage 7). The
     * caller counts; a count of 0 or less is not stored.
     */
    termUsage?: { kind: string; term: string; count: number }[];
  }): Promise<{ edgesPruned: number }> {
    await this.ready;
    if (this.readOnly) throw new Error("this index was opened read-only");
    const entries = change.notes.flatMap((n) => n.entries);
    // Embeddings first, outside the transaction: they may take seconds
    // (model call) and must not hold row locks meanwhile.
    const vectors = await this.embedEntries(entries);
    const client = await this.pool.connect();
    try {
      const rebuildIndexes = await this.beginWrite(client, change.replaceAll === true);
      const touched = [...new Set([...change.removed, ...change.notes.map((n) => n.file)])];
      // After `replaceAll` the tables are empty: nothing of the touched
      // files is left to delete.
      // The bundles whose rows were deleted: their reader groups in
      // `bundle_reader_groups` may now be empty (`pruneReaderGroups` below).
      const emptied: string[] = [];
      if (touched.length && !change.replaceAll) {
        const gone = await client.query<{ bundle_id: string }>(
          `WITH gone AS (DELETE FROM docs WHERE file = ANY($1) RETURNING bundle_id)
           SELECT DISTINCT bundle_id FROM gone`,
          [touched],
        );
        emptied.push(...gone.rows.map((r) => r.bundle_id));
        // Every section of these files went; `insertRows` below writes the
        // rows of those that still have some.
        await client.query("DELETE FROM doc_files WHERE file = ANY($1)", [touched]);
        await client.query("DELETE FROM edges WHERE src_file = ANY($1)", [touched]);
      }
      await this.insertRows(client, entries, vectors);
      if (!change.replaceAll) {
        await this.pruneReaderGroups(client, [...emptied, ...entries.map((e) => e.bundle_id ?? "")]);
      }
      const edgeOwners = change.notes.map((n) => n.file);
      if (edgeOwners.length && !change.replaceAll) {
        await client.query("DELETE FROM edges WHERE src_file = ANY($1)", [edgeOwners]);
      }
      if (change.retarget?.ids.length) {
        // Also rows of the changed notes themselves: they are written again
        // below with the notes' edges.
        await client.query("DELETE FROM edges WHERE dst_id = ANY($1)", [change.retarget.ids]);
      }
      const edges = [...(change.edges ?? change.notes.flatMap((n) => n.edges)), ...(change.retarget?.edges ?? [])];
      await upsertMany(
        client,
        "edges",
        EDGE_COLS,
        ["src_file", "src_id", "rel", "dst_file", "dst_id"],
        edges.map(edgeValues),
      );
      return await this.finishWrite(
        client,
        {
          ...change,
          // Only rows of `docs` of the touched files changed, and only the
          // edges written here are new: an edge can lose an end only if it
          // starts or ends in a touched file, or was written anew to a moved
          // id (ADR 0059). Checking every edge, in every small pass of a
          // filtering space, would take about 0.6 s at 100 000 notes.
          pruneScope: change.replaceAll
            ? undefined
            : { files: [...new Set([...touched, ...edgeOwners])], ids: change.retarget?.ids ?? [] },
        },
        rebuildIndexes,
      );
    } catch (err) {
      await this.rollback(client);
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * A full pass in portions (ADR 0067): one transaction that empties the
   * tables, takes the notes portion by portion (`add`) and moves the marker
   * at the end (`finish`), so a reader sees the old rows until the commit,
   * as with `applyChanges({ replaceAll: true })`. The caller holds only one
   * portion, not every note at once (5.7 GB at 100 000 notes). After an error in `add`, `abort` rolls back.
   */
  async beginFullWrite(): Promise<FullWrite> {
    await this.ready;
    if (this.readOnly) throw new Error("this index was opened read-only");
    const client = await this.pool.connect();
    let rebuildIndexes: string[];
    try {
      rebuildIndexes = await this.beginWrite(client, true);
    } catch (err) {
      await this.rollback(client);
      client.release();
      throw err;
    }
    let open = true;
    const end = (): void => {
      if (open) {
        open = false;
        client.release();
      }
    };
    return {
      add: async (notes) => {
        if (!open) throw new Error("this full write is closed");
        const entries = notes.flatMap((n) => n.entries);
        // Inside the transaction: it is open for the whole pass anyway.
        const vectors = await this.embedEntries(entries);
        await this.insertRows(client, entries, vectors);
        await upsertMany(
          client,
          "edges",
          EDGE_COLS,
          ["src_file", "src_id", "rel", "dst_file", "dst_id"],
          notes.flatMap((n) => n.edges).map(edgeValues),
        );
      },
      finish: async (p) => {
        if (!open) throw new Error("this full write is closed");
        try {
          return await this.finishWrite(client, { ...p, pruneScope: undefined }, rebuildIndexes);
        } catch (err) {
          await this.rollback(client);
          throw err;
        } finally {
          end();
        }
      },
      abort: async () => {
        if (!open) return;
        await this.rollback(client);
        end();
      },
    };
  }

  /**
   * Opens the write transaction of `applyChanges` and `beginFullWrite`.
   * With `replaceAll` the tables are emptied; returns the indexes to build
   * again at the end (an empty database, ADR 0058), else none.
   */
  private async beginWrite(client: pg.PoolClient, replaceAll: boolean): Promise<string[]> {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('taflux_index_rebuild'))");
    // An empty database (set up, a new space; ADR 0058): load without
    // the four costly indexes and build them once at the end, in this
    // transaction. Kept up row by row they cost most of the load: at
    // 10 000 notes 11.8 s, without them 3.0 s plus 1.3 s to build them.
    // Only when empty: dropping an index locks the table,
    // so every search waits until the commit — with nothing to find
    // that holds no one up; a database with content keeps answering from
    // its old rows during a full pass, (ADR 0067).
    const rebuildIndexes = replaceAll && (await isEmptyIndex(client)) ? await dropBulkIndexes(client) : [];
    if (replaceAll) {
      await client.query("DELETE FROM docs");
      await client.query("DELETE FROM edges");
      await client.query("DELETE FROM bundle_reader_groups");
      await client.query("DELETE FROM doc_files");
    }
    return rebuildIndexes;
  }

  /**
   * The end of a write transaction: edges without both ends (a filtering
   * space), the metadata copy, the term counts, the indexes of an empty
   * database, the marker, COMMIT.
   */
  private async finishWrite(
    client: pg.PoolClient,
    change: {
      commit: string;
      pruneEdgesToMissing?: boolean;
      /** Where an edge can have lost an end; undefined: every edge. */
      pruneScope: { files: string[]; ids: string[] } | undefined;
      metaFiles?: { path: string; content: string }[];
      termUsage?: { kind: string; term: string; count: number }[];
    },
    rebuildIndexes: readonly string[],
  ): Promise<{ edgesPruned: number }> {
    let edgesPruned = 0;
    if (change.pruneEdgesToMissing) {
      edgesPruned = await pruneEdgesToMissing(client, change.pruneScope);
    }
    if (change.metaFiles) {
      await client.query("DELETE FROM meta_files");
      for (const m of change.metaFiles) {
        await client.query("INSERT INTO meta_files (path, content, commit) VALUES ($1, $2, $3)", [
          m.path,
          m.content,
          change.commit,
        ]);
      }
    }
    if (change.termUsage) {
      await client.query("DELETE FROM term_usage");
      for (const u of change.termUsage) {
        if (u.count <= 0) continue;
        await client.query("INSERT INTO term_usage (kind, term, count) VALUES ($1, $2, $3)", [u.kind, u.term, u.count]);
      }
    }
    if (rebuildIndexes.length) {
      // For this transaction only; HNSW builds in memory when it fits.
      await client.query(`SET LOCAL maintenance_work_mem = '${BULK_INDEX_BUILD_MEMORY}'`);
      for (const def of rebuildIndexes) await client.query(def);
    }
    await client.query("UPDATE taflux_meta SET indexed_commit = $1, not_here_commit = NULL", [change.commit]);
    await client.query("COMMIT");
    return { edgesPruned };
  }

  /**
   * Every stored section as file and id, with what admission looks at. For
   * the index service: which sections a filtering space holds before a
   * pass, and the nightly comparison with git (Absicherung 2). Not for
   * endpoints: it reads every bundle (see the tripwire's list).
   */
  /**
   * Consistency check: the files whose rows or edges here
   * differ from what this change would write (a full pass worked out anew
   * from git, not applied). Rows compared without the vector, but each
   * must have one. Read-only.
   */
  async differingFiles(change: {
    notes: { file: string; entries: IndexEntry[]; edges: EdgeEntry[] }[];
    edges?: EdgeEntry[];
    pruneEdgesToMissing?: boolean;
  }): Promise<{ rows: number; files: string[] }> {
    await this.ready;
    const entries = change.notes.flatMap((n) => n.entries);
    const want = new Map<string, string>();
    for (const e of entries) {
      want.set(JSON.stringify([e.bundle_id ?? "", e.file, e.section_id]), JSON.stringify(docValues(e)));
    }
    let edges = (change.edges ?? change.notes.flatMap((n) => n.edges)).map(edgeValues);
    if (change.pruneEdgesToMissing) {
      const held = new Set(entries.map((e) => JSON.stringify([e.file, e.section_id])));
      edges = edges.filter((v) => held.has(JSON.stringify([v[0], v[1]])) && held.has(JSON.stringify([v[3], v[4]])));
    }
    const cols = DOC_COLS.filter((c) => c !== "embedding");
    const rows = await this.pool.query<Record<string, unknown>>(
      `SELECT ${cols.join(", ")}, embedding IS NOT NULL AS has_vector FROM docs`,
    );
    const differ = new Set<string>();
    const seen = new Set<string>();
    for (const r of rows.rows) {
      const key = JSON.stringify([r.bundle_id, r.file, r.section_id]);
      seen.add(key);
      if (want.get(key) !== JSON.stringify(cols.map((c) => r[c])) || r.has_vector !== true) {
        differ.add(String(r.file));
      }
    }
    for (const [key] of want) if (!seen.has(key)) differ.add(JSON.parse(key)[1]);
    const stored = await this.pool.query<Record<string, unknown>>(`SELECT ${EDGE_COLS.join(", ")} FROM edges`);
    const have = new Set(stored.rows.map((r) => JSON.stringify(EDGE_COLS.map((c) => r[c]))));
    const wanted = new Set(edges.map((v) => JSON.stringify(v)));
    for (const k of have) if (!wanted.has(k)) differ.add(JSON.parse(k)[0]);
    for (const k of wanted) if (!have.has(k)) differ.add(JSON.parse(k)[0]);
    return { rows: rows.rows.length, files: [...differ].sort() };
  }

  /**
   * `differingFiles` for one bundle (ADR 0064): the stored rows of the
   * bundles in `scope.bundleIds` (and, with `scope.notIn`, of every bundle id
   * not in that list: rows left from a bundle that no longer exists), and
   * the edges that start in `scope.prefix/` or in one of `scope.files`,
   * against the rows a pass would write for them. With
   * `pruneEdgesToMissing` an edge counts only if both ends are held: an end
   * in this bundle by the expected rows, an end elsewhere by this database
   * (`elsewhere`, with its bundle id), whose own check judges that row.
   */
  async differingFilesOf(
    scope: { bundleIds: readonly string[]; notIn?: readonly string[]; prefix: string | null; files: readonly string[] },
    change: {
      notes: { file: string; entries: IndexEntry[]; edges: EdgeEntry[] }[];
      pruneEdgesToMissing?: boolean;
    },
    elsewhere: readonly { bundle_id: string; file: string; section_id: string }[] = [],
  ): Promise<{ rows: number; files: string[] }> {
    await this.ready;
    const entries = change.notes.flatMap((n) => n.entries);
    const want = new Map<string, string>();
    for (const e of entries) {
      want.set(JSON.stringify([e.bundle_id ?? "", e.file, e.section_id]), JSON.stringify(docValues(e)));
    }
    let edges = change.notes.flatMap((n) => n.edges).map(edgeValues);
    if (change.pruneEdgesToMissing) {
      const held = new Set(entries.map((e) => JSON.stringify([e.file, e.section_id])));
      if (elsewhere.length > 0) {
        const there = await this.pool.query<{ file: string; section_id: string }>(
          `SELECT d.file, d.section_id FROM docs d
             JOIN unnest($1::text[], $2::text[], $3::text[]) AS w(bundle_id, file, section_id)
               ON d.bundle_id = w.bundle_id AND d.file = w.file AND d.section_id = w.section_id
            WHERE d.bundle_id = ANY($1)`,
          [elsewhere.map((x) => x.bundle_id), elsewhere.map((x) => x.file), elsewhere.map((x) => x.section_id)],
        );
        for (const r of there.rows) held.add(JSON.stringify([r.file, r.section_id]));
      }
      edges = edges.filter((v) => held.has(JSON.stringify([v[0], v[1]])) && held.has(JSON.stringify([v[3], v[4]])));
    }
    const cols = DOC_COLS.filter((c) => c !== "embedding");
    const rows = await this.pool.query<Record<string, unknown>>(
      `SELECT ${cols.join(", ")}, embedding IS NOT NULL AS has_vector FROM docs
        WHERE bundle_id = ANY($1) OR ($2::text[] IS NOT NULL AND NOT (bundle_id = ANY($2)))`,
      [[...scope.bundleIds], scope.notIn ? [...scope.notIn] : null],
    );
    const differ = new Set<string>();
    const seen = new Set<string>();
    const files = new Set(scope.files);
    for (const r of rows.rows) {
      const key = JSON.stringify([r.bundle_id, r.file, r.section_id]);
      seen.add(key);
      files.add(String(r.file));
      if (want.get(key) !== JSON.stringify(cols.map((c) => r[c])) || r.has_vector !== true) {
        differ.add(String(r.file));
      }
    }
    for (const [key] of want) if (!seen.has(key)) differ.add(JSON.parse(key)[1]);
    const stored = await this.pool.query<Record<string, unknown>>(
      `SELECT ${EDGE_COLS.join(", ")} FROM edges
        WHERE src_file = ANY($1) OR ($2::text IS NOT NULL AND starts_with(src_file, $2))`,
      [[...files], scope.prefix === null || scope.prefix === "" ? null : `${scope.prefix}/`],
    );
    const have = new Set(stored.rows.map((r) => JSON.stringify(EDGE_COLS.map((c) => r[c]))));
    const wanted = new Set(edges.map((v) => JSON.stringify(v)));
    for (const k of have) if (!wanted.has(k)) differ.add(JSON.parse(k)[0]);
    for (const k of wanted) if (!have.has(k)) differ.add(JSON.parse(k)[0]);
    return { rows: rows.rows.length, files: [...differ].sort() };
  }

  async storedSections(): Promise<
    {
      file: string;
      section_id: string;
      classification: string;
      classification_confirmed: boolean;
      trust_admits_cloud: boolean;
    }[]
  > {
    await this.ready;
    const res = await this.pool.query(
      `SELECT file, section_id, classification, classification_confirmed,
              trust_admits_cloud
         FROM docs ORDER BY file, section_id`,
    );
    return res.rows as {
      file: string;
      section_id: string;
      classification: string;
      classification_confirmed: boolean;
      trust_admits_cloud: boolean;
    }[];
  }

  /** Whether this database holds any section (ADR 0059: not all of them). */
  async hasSections(): Promise<boolean> {
    await this.ready;
    const res = await this.pool.query("SELECT 1 FROM docs LIMIT 1");
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * File and id of the stored sections of these files, in these bundles
   * (`''` for a note outside any bundle): `storedSections` for the notes of
   * a small pass (ADR 0059). PostgreSQL reads only the partitions of those
   * bundles' reader groups (ADR 0071). A bundle without a row in `bundle_reader_groups`
   * holds no section: both are written in the same transaction.
   */
  async storedSectionsOf(
    bundleIds: readonly string[],
    files: readonly string[],
  ): Promise<{ file: string; section_id: string }[]> {
    await this.ready;
    if (files.length === 0) return [];
    const readersKeys = await this.readersKeysOf(bundleIds);
    if (readersKeys.length === 0) return [];
    const res = await this.pool.query<{ file: string; section_id: string }>(
      `SELECT file, section_id FROM docs
        WHERE bundle_id = ANY($1) AND readers_key = ANY($3::text[]) AND file = ANY($2)`,
      [[...bundleIds], [...files], readersKeys],
    );
    return res.rows;
  }

  /**
   * The reader groups under which the rows of these bundles are stored
   * (ADR 0071): the partitions a query for them has to read, and only
   * those. From `bundle_reader_groups`, not from the manifests (see there). The
   * bundles themselves stay the condition on the rows; this list only
   * chooses partitions.
   */
  private readersKeysOf(bundleIds: readonly string[]): Promise<string[]> {
    return readersKeysOfBundles(this.pool, bundleIds);
  }

  /**
   * Deletes the given sections and every edge touching them (Absicherung 2,
   * nightly). Returns the numbers deleted.
   */
  async purgeSections(keys: { file: string; section_id: string }[]): Promise<{ sections: number; edges: number }> {
    await this.ready;
    if (this.readOnly) throw new Error("this index was opened read-only");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      let sections = 0;
      const gone: string[] = [];
      for (const k of keys) {
        const r = await client.query<{ bundle_id: string }>(
          "DELETE FROM docs WHERE file = $1 AND section_id = $2 RETURNING bundle_id",
          [k.file, k.section_id],
        );
        sections += r.rowCount ?? 0;
        gone.push(...r.rows.map((x) => x.bundle_id));
      }
      await this.pruneFiles(
        client,
        keys.map((k) => k.file),
      );
      await this.pruneReaderGroups(client, gone);
      const edges = await pruneEdgesToMissing(client);
      await client.query("UPDATE taflux_meta SET not_here_commit = NULL");
      await client.query("COMMIT");
      return { sections, edges };
    } catch (err) {
      await this.rollback(client);
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Replaces the edges owned by `files` (their source end), so re-indexing one
   * note never deletes another note's edges.
   */
  async upsertEdges(files: string[], edges: EdgeEntry[]): Promise<void> {
    await this.ready;
    if (this.readOnly) return;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      for (const f of files) {
        await client.query("DELETE FROM edges WHERE src_file = $1", [f]);
      }
      for (const e of edges) await insertEdge(client, e);
      await client.query("COMMIT");
    } catch (err) {
      await this.rollback(client);
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Where a section id lives now, used to repair stale path hints. Ids are
   * unique, but should a duplicate appear, the first by path is returned.
   */
  async lookupSection(sectionId: string, bundleId?: string): Promise<SectionLocation | undefined> {
    await this.ready;
    // With the bundle, only the partitions of its reader groups (ADR 0074).
    // Without, every partition: an address without a bundle is rare.
    let res: pg.QueryResult;
    if (bundleId !== undefined) {
      const keys = await this.readersKeysOf([bundleId]);
      if (keys.length === 0) return undefined;
      res = await this.pool.query(
        `SELECT section_id, bundle_id, file, title, validity, trust
           FROM docs
          WHERE readers_key = ANY($1::text[]) AND bundle_id = $2 AND section_id = $3
          ORDER BY file LIMIT 1`,
        [keys, bundleId, sectionId],
      );
    } else {
      res = await this.pool.query(
        `SELECT section_id, bundle_id, file, title, validity, trust
           FROM docs WHERE section_id = $1 ORDER BY file LIMIT 1`,
        [sectionId],
      );
    }
    const row = res.rows[0] as
      | {
          section_id: string;
          bundle_id: string | null;
          file: string;
          title: string;
          validity: string;
          trust: string;
        }
      | undefined;
    if (!row) return undefined;
    return {
      section_id: row.section_id,
      ...(row.bundle_id ? { bundle_id: row.bundle_id } : {}),
      file: row.file,
      title: row.title,
      validity: row.validity as SectionLocation["validity"],
      trust: row.trust as SectionLocation["trust"],
    };
  }

  /**
   * With `hideEdgesToMissing` BOTH ends must be held, the asked one too.
   * Checking only the far end, `backlinks` asked for the id of a
   * quarantined section — which this database does not hold — would list
   * every edge pointing at it, so the stored edge would confirm that the
   * section exists and who refers to it (E5-a §3.1).
   *
   * Both checks read only the partitions of the ends' bundles (ADR 0074):
   * the asked end through `heldHere`, the far ends through `resolveEdges`,
   * which marks an end it does not find as dangling. Written as `EXISTS`
   * in the edge query, PostgreSQL asked every partition for each edge.
   */
  async backlinks(file: string, sectionId: string): Promise<EdgeHit[]> {
    await this.ready;
    if (this.hideEdgesToMissing && !(await this.heldHere(file, sectionId))) return [];
    const res = await this.pool.query(
      `SELECT src_file AS file, src_id AS section_id, rel, origin, state, note, approval
         FROM edges e WHERE dst_file = $1 AND dst_id = $2
        ORDER BY rel, src_file, src_id`,
      [file, sectionId],
    );
    // The asked section is the target (T) of every edge here.
    return this.heldEnds(await this.resolveEdges(res.rows as RawEdgeRow[], { file, sectionId, is: "t" }));
  }

  async outlinks(file: string, sectionId: string): Promise<EdgeHit[]> {
    await this.ready;
    if (this.hideEdgesToMissing && !(await this.heldHere(file, sectionId))) return [];
    const res = await this.pool.query(
      `SELECT dst_file AS file, dst_id AS section_id, rel, origin, state, note, approval
         FROM edges e WHERE src_file = $1 AND src_id = $2
        ORDER BY rel, dst_file, dst_id`,
      [file, sectionId],
    );
    // The asked section owns every edge here (S).
    return this.heldEnds(await this.resolveEdges(res.rows as RawEdgeRow[], { file, sectionId, is: "s" }));
  }

  /**
   * `IndexPort.readSections`: by address, in the partitions of the files'
   * bundles (ADR 0074), and only in bundles the asker may read (ADR 0009).
   */
  async readSections(
    sections: readonly { file: string; section_id: string }[],
    bundles: ReadableBundles,
  ): Promise<StoredSection[]> {
    await this.ready;
    if (sections.length === 0 || bundles.ids.length === 0) return [];
    const place = await placesOfFiles(
      this.pool,
      sections.map((s) => s.file),
    );
    if (place.keys.length === 0) return [];
    const res = await this.pool.query(
      `SELECT file, section_id, title, depth, body, type, classification, validity, trust, tier FROM docs
        WHERE readers_key = ANY($3::text[]) AND bundle_id = ANY($4::text[]) AND bundle_id = ANY($5::text[])
          AND (file, section_id) IN (SELECT * FROM unnest($1::text[], $2::text[]))`,
      [sections.map((s) => s.file), sections.map((s) => s.section_id), place.keys, place.bundles, bundles.ids],
    );
    return (res.rows as (DocRow & { type: string | null })[]).map((r) => ({
      file: r.file,
      section_id: r.section_id,
      title: r.title,
      depth: r.depth,
      body: r.body,
      state: {
        classification: r.classification as Classification,
        validity: r.validity as Validity,
        trust: r.trust as Trust,
        ...(r.tier ? { tier: r.tier as Tier } : {}),
        ...(r.type ? { type: r.type } : {}),
      },
    }));
  }

  /** With `hideEdgesToMissing`, only edges whose far end is held here. */
  private heldEnds(hits: EdgeHit[]): EdgeHit[] {
    return this.hideEdgesToMissing ? hits.filter((h) => !h.dangling) : hits;
  }

  /**
   * Whether this database holds the section, reading only the partitions
   * of its file's bundle (ADR 0074).
   */
  private async heldHere(file: string, sectionId: string): Promise<boolean> {
    const place = await placesOfFiles(this.pool, [file]);
    if (place.keys.length === 0) return false;
    const res = await this.pool.query(
      `SELECT 1 FROM docs
        WHERE readers_key = ANY($1::text[]) AND bundle_id = ANY($2::text[])
          AND file = $3 AND section_id = $4 LIMIT 1`,
      [place.keys, place.bundles, file, sectionId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Adds title and state from `docs`, or marks the far end as dangling.
   * ADR 0047 (E2): also the fingerprints of both ends, read
   * here and nowhere else, so that `backlinks` and `outlinks` stay off the
   * tripwire's list (bundle-filter-tripwire.test.ts). A fingerprint is a
   * hash; it leaves this method only as the status of the exception.
   */
  private async resolveEdges(
    rows: RawEdgeRow[],
    asked: { file: string; sectionId: string; is: "s" | "t" },
  ): Promise<EdgeHit[]> {
    const out: EdgeHit[] = [];
    let askedFp: string | null | undefined;
    if (rows.some((r) => r.approval)) {
      const place = await placesOfFiles(this.pool, [asked.file]);
      const own =
        place.keys.length === 0
          ? { rows: [] }
          : await this.pool.query(
              `SELECT fingerprint FROM docs
                WHERE readers_key = ANY($1::text[]) AND bundle_id = ANY($2::text[])
                  AND file = $3 AND section_id = $4 LIMIT 1`,
              [place.keys, place.bundles, asked.file, asked.sectionId],
            );
      askedFp = (own.rows[0] as { fingerprint: string | null } | undefined)?.fingerprint ?? null;
    }
    // Every far end in one statement, not one per edge (ADR 0069), and only
    // in the partitions of the far files' bundles (ADR 0074): `doc_files`
    // names the bundles, `bundle_reader_groups` their keys. A far file without
    // a row there is not held here: its ends are dangling.
    type Far = {
      file: string;
      section_id: string;
      title: string;
      validity: string;
      trust: string;
      fingerprint: string | null;
    };
    const far = new Map<string, Far>();
    const place =
      rows.length > 0
        ? await placesOfFiles(
            this.pool,
            rows.map((r) => r.file),
          )
        : undefined;
    if (place && place.keys.length > 0) {
      const res = await this.pool.query(
        `SELECT file, section_id, title, validity, trust, fingerprint FROM docs
          WHERE readers_key = ANY($3::text[]) AND bundle_id = ANY($4::text[])
            AND (file, section_id) IN (SELECT * FROM unnest($1::text[], $2::text[]))`,
        [rows.map((r) => r.file), rows.map((r) => r.section_id), place.keys, place.bundles],
      );
      for (const f of res.rows as Far[]) {
        const key = keyOf(f.file, f.section_id);
        if (!far.has(key)) far.set(key, f);
      }
    }
    for (const r of rows) {
      const row = far.get(keyOf(r.file, r.section_id));
      const hit: EdgeHit = {
        file: r.file,
        section_id: r.section_id,
        rel: r.rel,
        origin: r.origin,
        dangling: row === undefined,
      };
      if (r.state) hit.state = r.state;
      if (r.note) hit.note = r.note;
      // ADR 0047: whether the exception holds for the texts as stored now.
      // An end this index does not hold has no fingerprint: no approval
      // matches, so the rule holds (fail-closed).
      if (r.approval) {
        const farFp = row?.fingerprint ?? null;
        const nearFp = askedFp ?? null;
        hit.exception = exceptionStatusIndexed(
          r.approval,
          asked.is === "s" ? { s: nearFp, t: farFp } : { s: farFp, t: nearFp },
        );
      }
      if (row) {
        hit.title = row.title;
        hit.validity = row.validity as Validity;
        hit.trust = row.trust as Trust;
      }
      out.push(hit);
    }
    return out;
  }

  async rebuild(all: IndexEntry[]): Promise<void> {
    await this.ready;
    if (this.readOnly) {
      throw new Error(
        "this index was opened read-only; a rebuild is the index service's " + "job (taflux-indexer, «neu einlesen»)",
      );
    }
    // Two processes sharing this database (editor backend and local agent)
    // may both boot and rebuild. The advisory lock makes one wait, so the
    // second cannot delete the rows the first is inserting.
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('taflux_index_rebuild'))");
      await client.query("DELETE FROM docs");
      await client.query("DELETE FROM edges");
      await client.query("DELETE FROM bundle_reader_groups");
      await client.query("DELETE FROM doc_files");
      await client.query("COMMIT");
    } catch (err) {
      await this.rollback(client);
      throw err;
    } finally {
      client.release();
    }
    await this.upsert(all);
  }

  /**
   * Hybrid search (§5.6): filters first, then a text and a vector rank list
   * fused by RRF, weighted by tier, and delivered in stages. Mirrors the
   * SQLite implementation step by step.
   */
  async query(q: string, opts: QueryOptions): Promise<QueryResult> {
    return (await this.runQuery(q, opts)).result;
  }

  /**
   * The two arms of `query`, each in its own order, for the editor's mixed
   * list (docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4): the
   * same conditions as `query` (readable bundles, validity, `strict`,
   * `only`), no fusion, no reranker. Each arm up to `poolSize` sections.
   */
  async meaningArms(q: string, opts: MeaningArmsOptions): Promise<MeaningArms> {
    await this.ready;
    const bundles = [...new Set(opts.bundles.ids)];
    if (bundles.length === 0 || (opts.only && opts.only.length === 0)) {
      return { fts: [], vec: [] };
    }
    const scope: Scope = { bundles, readersKeys: await this.readersKeysOf(bundles) };
    if (scope.readersKeys.length === 0) return { fts: [], vec: [] };
    const mode = opts.strict ? "strict" : "permissive";
    const validity = opts.anyValidity ? "TRUE" : "validity = 'current'";
    const ids = opts.only
      ? await this.narrowedIds(scope, `${validity} AND ${trustCondition(mode)}`, { only: opts.only })
      : undefined;
    if (ids && ids.length === 0) return { fts: [], vec: [] };
    const fts = await this.ftsRankList(q, mode, scope, validity, ids);
    const dist = new Map<string, number>();
    const report: { incomplete?: boolean } = {};
    const vec = await this.vecRankList(q, mode, scope, validity, ids, opts.thorough === true, report, {
      dist,
      ms: { embed: 0, mean: 0 },
    });
    const split = (key: string): { file: string; section_id: string } => {
      const at = key.lastIndexOf(KEY_SEP);
      return { file: key.slice(0, at), section_id: key.slice(at + KEY_SEP.length) };
    };
    return {
      fts: fts.map(split),
      // A key without a distance cannot occur (both come from one row);
      // were it missing, cosine 0 puts it below any bound (fail closed).
      vec: vec.map((k) => ({ ...split(k), cosine: 1 - (dist.get(k) ?? 1) })),
      ...(report.incomplete ? { incomplete: true as const } : {}),
    };
  }

  /**
   * The measuring aid for the test searches (`pnpm test:search-quality`,
   * docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-a866f80): the same
   * search as `query`, with the numbers behind its order. Not on IndexPort
   * on purpose: no tool and no endpoint holds this class, only the index's
   * port, so nothing a caller sends can ask for these numbers. They name
   * sections a search ranked, not only the delivered ones.
   *
   * `rerankWhen` replaces the index's own `when` for this search only, so
   * a measurement can read the reranker's score on every request; the
   * observation still says whether the index's own setting would have
   * read the head (`rerank.wantedBySetting`).
   */
  async explainQuery(
    q: string,
    opts: QueryOptions,
    how: { rerankWhen?: RerankWhen } = {},
  ): Promise<{ result: QueryResult; explain: QueryExplain }> {
    const explain: QueryExplain = {
      candidates: [],
      ftsCount: 0,
      vecCount: 0,
      ms: { embed: 0, fts: 0, vec: 0, rerank: 0, mean: 0, total: 0 },
    };
    const result = (await this.runQuery(q, opts, { explain, ...how })).result;
    return { result, explain };
  }

  private async runQuery(
    q: string,
    opts: QueryOptions,
    probe?: { explain: QueryExplain; rerankWhen?: RerankWhen },
  ): Promise<{ result: QueryResult }> {
    const started = performance.now();
    await this.ready;
    const mode = opts.mode ?? "permissive";
    const limit = opts.limit ?? 10;
    const readable = new Set(opts.bundles.ids);
    // Nothing readable: nothing to find (see SQLite twin).
    if (readable.size === 0) {
      return { result: { hits: [], trust_signal: "weak_match" } };
    }
    const bundles = [...readable];
    // The partitions to read: the reader groups of the readable bundles (ADR 0071).
    // None: none of them holds a section yet.
    const scope: Scope = { bundles, readersKeys: await this.readersKeysOf(bundles) };
    if (scope.readersKeys.length === 0) {
      return { result: { hits: [], trust_signal: "weak_match" } };
    }

    // Both arms keep to the readable bundles inside their SQL, before
    // ranking: sections of other bundles are never candidates, not
    // candidates removed afterwards. `readers_key` is the partition key, so
    // Postgres only visits the partitions of these reader groups (partition
    // pruning); every bundle with the same reader groups is readable by the same
    // people, so in a partition read here the bundle condition drops
    // nothing, except rows that have not yet moved after a change of
    // `readers` (ADR 0071).
    // The editor's filters (`only`) and its view «All» (`anyValidity`):
    // inside both arms too, before ranking (entwurf
    // suche-nach-bedeutung-im-editor §3.2).
    const only = opts.only;
    const paths = opts.paths;
    if ((only && only.length === 0) || (paths && paths.length === 0)) {
      return { result: { hits: [], trust_signal: "weak_match" } };
    }
    const onlyKeys = only ? new Set(only.map((o) => keyOf(o.file, o.section_id))) : undefined;
    // A narrowing is resolved to section ids once, for both arms
    // (`narrowedIds`).
    const ids =
      only || paths
        ? await this.narrowedIds(
            scope,
            `${opts.anyValidity ? "TRUE" : "validity = 'current'"} AND ${trustCondition(mode)}`,
            {
              ...(only ? { only } : {}),
              ...(paths ? { paths } : {}),
            },
          )
        : undefined;
    if (ids && ids.length === 0) {
      return { result: { hits: [], trust_signal: "weak_match" } };
    }
    const report: { incomplete?: boolean } = {};
    const validity = opts.anyValidity ? "TRUE" : "validity = 'current'";
    const ex = probe?.explain;
    const tFts = performance.now();
    // The bundle and reader groups of every key, from the arms' own rows:
    // `rowsByKeys` reads the candidates in their partitions only.
    const bundleOf = new Map<string, Place>();
    const ftsKeys = await this.ftsRankList(q, mode, scope, validity, ids, bundleOf);
    const tVec = performance.now();
    const dist = ex ? new Map<string, number>() : undefined;
    const mean: { cosine?: number } = {};
    const vecKeys = await this.vecRankList(
      q,
      mode,
      scope,
      validity,
      ids,
      opts.thorough === true,
      report,
      ex ? { dist, ms: ex.ms, mean } : undefined,
      bundleOf,
    );
    if (ex) {
      ex.ms.fts = tVec - tFts;
      // vecRankList put the embedding and the mean's time in; the arm is
      // the rest.
      ex.ms.vec = performance.now() - tVec - ex.ms.embed - ex.ms.mean;
      if (mean.cosine !== undefined) ex.meanCosine = mean.cosine;
      ex.ftsCount = ftsKeys.length;
      ex.vecCount = vecKeys.length;
    }
    const fused = fuseAndRank([{ keys: ftsKeys }, { keys: vecKeys }]);

    // All candidates in one statement, in their reader groups' partitions only
    // (ADR 0069, ADR 0071): a statement per candidate without its partition
    // key searches every partition each time, with 1 000 bundles about 5 s
    // per search.
    const rows = await this.rowsByKeys(
      fused.map((f) => f.key),
      bundleOf,
    );
    const candidates: { row: DocRow; score: number }[] = [];
    for (const { key, score } of fused) {
      const row = rows.get(key);
      if (!row) continue;
      if (!opts.anyValidity && row.validity !== "current") continue;
      if (onlyKeys && !onlyKeys.has(key)) continue;
      if (paths && !paths.some((p) => row.file.startsWith(p))) continue;
      if (mode === "strict" && row.trust !== "confirmed") continue;
      // Second line behind the SQL condition (see SQLite twin).
      if (!readable.has(row.bundle_id ?? "")) continue;
      candidates.push({ row, score });
    }
    const fusedOf = ex ? new Map(candidates.map((c) => [c, c.score])) : undefined;

    for (const c of candidates) {
      const tierWeight = c.row.tier ? (TIER_WEIGHT[c.row.tier as Tier] ?? 1) : 1;
      c.score *= tierWeight;
    }
    candidates.sort((a, b) => b.score - a.score);

    // Weak match on the fused score, before any reranker (see SQLite twin).
    const bestScore = candidates[0]?.score ?? 0;
    const settings =
      opts.rerank === false || !this.rerank
        ? undefined
        : probe?.rerankWhen
          ? { ...this.rerank, when: probe.rerankWhen }
          : this.rerank;
    const rerankScore = new Map<{ row: DocRow; score: number }, number>();
    const tRerank = performance.now();
    const rerank = this.rerank;
    let reranked = false;
    const ordered = await rerankHead(
      q,
      candidates,
      (c) => `${c.row.title}\n\n${c.row.body}`,
      (c) => (c.row.tier ? (TIER_WEIGHT[c.row.tier as Tier] ?? 1) : 1),
      settings,
      {
        keyOf: (c) => keyOf(c.row.file, c.row.section_id),
        fts: ftsKeys,
        vec: vecKeys,
      },
      (o) => {
        reranked = o.scores !== undefined;
        if (!ex || !rerank) return;
        o.head.forEach((c, i) => {
          // biome-ignore lint/style/noNonNullAssertion: scores holds one score per entry of head, in its order.
          if (o.scores) rerankScore.set(c, o.scores[i]!);
        });
        ex.rerank = {
          wanted: o.wanted,
          wantedBySetting: rerankWanted(rerank.when, o.fts, o.vec),
          read: o.scores !== undefined,
          head: o.head.length,
          ...(o.error !== undefined ? { error: (o.error as Error).message ?? String(o.error) } : {}),
        };
      },
    );
    const starts = new Set(
      opts.starts
        ? [...ftsKeys.slice(0, opts.starts), ...vecKeys.slice(0, opts.starts)].filter((k) => rows.has(k))
        : [],
    );
    const top = withStarts(ordered, (c) => starts.has(keyOf(c.row.file, c.row.section_id)), limit);
    const trust_signal = top.length === 0 || bestScore < this.weakMatchThreshold ? ("weak_match" as const) : undefined;

    if (ex) {
      ex.ms.rerank = performance.now() - tRerank;
      const ftsRank = new Map(ftsKeys.map((k, i) => [k, i + 1]));
      const vecRank = new Map(vecKeys.map((k, i) => [k, i + 1]));
      ex.candidates = ordered.map((c) => {
        const key = keyOf(c.row.file, c.row.section_id);
        // biome-ignore lint/style/noNonNullAssertion: dist exists exactly when ex does (see its declaration).
        const d = dist!.get(key);
        const r = rerankScore.get(c);
        const fr = ftsRank.get(key);
        const vr = vecRank.get(key);
        return {
          file: c.row.file,
          section_id: c.row.section_id,
          title: c.row.title,
          bundle_id: c.row.bundle_id,
          ...(fr !== undefined ? { ftsRank: fr } : {}),
          ...(vr !== undefined ? { vecRank: vr } : {}),
          ...(d !== undefined ? { cosine: 1 - d } : {}),
          // biome-ignore lint/style/noNonNullAssertion: fusedOf exists exactly when ex does, and holds every candidate; ordered only reorders them.
          fused: fusedOf!.get(c)!,
          weighted: c.score,
          ...(r !== undefined ? { rerank: r } : {}),
        };
      });
    }

    // Without a reranker two arms that found different sections give their
    // first ones the same score, and the tier or the alphabet decides: such a
    // first place is no reason to send the whole text (ADR 0131).
    const firstKey = top[0] ? keyOf(top[0].row.file, top[0].row.section_id) : undefined;
    const reliable = !trust_signal && (reranked || (firstKey === ftsKeys[0] && firstKey === vecKeys[0]));
    const hits = await this.withTexts(q, top, new Set(ftsKeys), reliable, opts.texts);
    const condition = `${validity} AND ${trustCondition(mode)}`;
    const [under, words_nowhere] = opts.context
      ? await Promise.all([this.headingsAbove(top.map((c) => c.row)), this.wordsNowhere(q, condition, scope, ids)])
      : [undefined, []];
    for (const h of hits) {
      const key = keyOf(h.file, h.section_id);
      const path = under?.get(key);
      if (path?.length) h.under = path;
      if (starts.has(key)) h.start = true;
    }
    if (ex) ex.ms.total = performance.now() - started;
    return {
      result: {
        hits,
        ...(words_nowhere.length ? { words_nowhere } : {}),
        ...(trust_signal ? { trust_signal } : {}),
        ...(report.incomplete ? { vector_incomplete: true as const } : {}),
      },
    };
  }

  /** Text arm: BM25, title and id boosted over body; keys, best first. */
  private async ftsRankList(
    q: string,
    mode: string,
    scope: Scope,
    validity = "validity = 'current'",
    /** A narrowed search: the ids it is narrowed to (`narrowedIds`). */
    ids?: readonly string[],
    /** Filled with each key's bundle and reader groups, for `rowsByKeys`. */
    bundleOf?: Map<string, Place>,
  ): Promise<string[]> {
    return this.bm25Keys(q, `${validity} AND ${trustCondition(mode)}`, this.poolSize, scope, ids, bundleOf);
  }

  /**
   * The request's words as the word search should see them. With stopwords
   * AND a stemmer, pg_search stems before it drops stopwords: «für» becomes
   * «fur», «allen» «all», «welche» «welch», and none of them is dropped any
   * more (of the 231 words of the German list, 80 stems
   * survive). The request is therefore cut with the stopwords alone first,
   * by pg_search itself (same list, nothing kept in this code); the index
   * then stems what is left. The texts in the index keep those stems, but a
   * request without them cannot match them. Without a stemmer the index's
   * own tokenizer already drops them, and nothing is done here.
   */
  private async searchWords(text: string): Promise<string> {
    return this.fts?.stemmer ? this.withoutStopwords(text) : text;
  }

  private async withoutStopwords(text: string): Promise<string> {
    if (!this.fts?.stopwords?.length || !hasWord(text)) return text;
    const res = await this.pool.query(
      `SELECT array_to_string($1::text::pdb.simple('stopwords_language=${this.fts.stopwords.join(",")}')::text[], ' ') AS t`,
      [text],
    );
    return (res.rows[0] as { t: string | null } | undefined)?.t ?? "";
  }

  /**
   * BM25 keys for `text` under an SQL condition (a constant string from
   * this file, never user input). The request goes in as a parameter and
   * `|||` reads it as plain words, so no search syntax can be injected.
   * Each parameter is cast explicitly: `|||` has several right-hand types,
   * and an untyped parameter would make the operator ambiguous.
   */
  private async bm25Keys(
    text: string,
    condition: string,
    limit: number,
    /**
     * The readable bundle ids and their reader groups; absent only for
     * `classify`, which rates a request for a trust space, not for a person,
     * and answers with a level only.
     */
    scope?: Scope,
    /**
     * A narrowed search: the ids it is narrowed to (`narrowedIds`), never
     * the narrowing itself (see below).
     */
    ids?: readonly string[],
    /** Filled with each key's bundle and reader groups, for `rowsByKeys`. */
    bundleOf?: Map<string, Place>,
    /** Whole words only, no word beginnings (see below): for the counts. */
    wholeWords = false,
  ): Promise<string[]> {
    text = await this.searchWords(withoutExtraStopwords(text, this.fts?.extraStopwords));
    if (!hasWord(text)) return [];
    // Added as their own conditions, not as `$n IS NULL OR …`: an OR keeps
    // the planner from pruning partitions.
    const params: unknown[] = scope
      ? [text, text, limit, [...scope.bundles], [...scope.readersKeys]]
      : [text, text, limit];
    // A narrowing as `id = ANY(…)`, a condition on one column: pg_search
    // takes it into its own scan and keeps its best `limit` among the
    // sections let through. A list of (file, id) pairs it could not take
    // in; PostgreSQL applied it after pg_search had kept the best `limit`
    // of the whole partition, and a section of a small folder was lost
    // behind 50 better ones of another bundle in the same reader groups
    // (ADR 0072).
    if (ids) params.push([...ids]);
    const narrowSql = ids ? `AND id = ANY($${params.length}::bigint[])` : "";
    // Word beginnings (ADR 0076): a word of 5 letters or more also finds
    // the words that begin with it («absturz» → «Absturzsicherung»),
    // weighted below an exact hit in the same field. Only in a search for a
    // person (`scope`); the counts stay exact.
    //
    // As a regular expression per word (`word.*`) on the words of the index:
    // `fuzzy(0, t)` treats distance 0 as an exact word and found no longer
    // one. The words hold only letters and digits (`wordBeginnings`), so no
    // pattern syntax can come in; each is a parameter.
    let prefixSql = "";
    if (scope && !wholeWords) {
      for (const word of wordBeginnings(text).split(" ").filter(Boolean).slice(0, MAX_BEGINNINGS)) {
        params.push(`${word}.*`);
        const p = `pdb.regex($${params.length}::text)`;
        prefixSql += `
               OR title @@@ ${p}::pdb.boost(2)
               OR note_title @@@ ${p}::pdb.boost(1)
               OR body @@@ ${p}::pdb.boost(0.5)`;
      }
    }
    const res = await this.pool.query(
      `SELECT file, section_id, bundle_id, readers_key
         FROM docs
        WHERE (title ||| $1::pdb.boost(5)
               OR section_id ||| $1::pdb.boost(5)
               OR note_title ||| $1::pdb.boost(2)
               OR body ||| $2::text${prefixSql})
          AND ${condition}
          ${scope ? "AND bundle_id = ANY($4::text[]) AND readers_key = ANY($5::text[])" : ""}
          ${narrowSql}
        ORDER BY pdb.score(id) DESC, id
        LIMIT $3`,
      params,
    );
    return keysOf(res.rows as DistRow[], undefined, bundleOf);
  }

  /** Vector arm: cosine KNN with the same pre-filters; keys, best first. */
  private async vecRankList(
    q: string,
    mode: string,
    scope: Scope,
    validity = "validity = 'current'",
    /** A narrowed search: the ids it is narrowed to (`narrowedIds`). */
    ids: readonly string[] | undefined,
    /** See QueryOptions.thorough. */
    thorough: boolean,
    /** Set to `incomplete` when the narrowed search could not compare all. */
    report: { incomplete?: boolean },
    /** The measuring aid only: cosine distances and the embedding time. */
    probe?: {
      dist?: Map<string, number>;
      ms: { embed: number; mean: number };
      mean?: { cosine?: number };
    },
    /** Filled with each key's bundle and reader groups, for `rowsByKeys`. */
    bundleOf?: Map<string, Place>,
  ): Promise<string[]> {
    const t0 = performance.now();
    const [qvec] = await this.embedder.embed([q], "query");
    if (probe) probe.ms.embed = performance.now() - t0;
    if (!qvec) return [];
    const condition = `${validity} AND ${trustCondition(mode)}`;
    const keys = ids
      ? await this.narrowedVectorKeys(
          qvec,
          condition,
          this.poolSize,
          scope,
          ids,
          thorough,
          report,
          probe?.dist,
          bundleOf,
        )
      : await this.vectorKeys(qvec, condition, this.poolSize, scope, probe?.dist, bundleOf);
    if (probe?.mean) {
      // The measuring aid only: how similar the request is to every
      // section it could find, on average. A full scan, so never on the
      // path of a search; `explainQuery` reports its time apart.
      const tm = performance.now();
      const res = await this.pool.query(
        `SELECT avg(1 - (embedding <=> $1::halfvec(${this.layout.full})))::float8 AS mean
           FROM docs
          WHERE ${condition}
            AND bundle_id = ANY($2::text[])
            AND readers_key = ANY($3::text[])`,
        [toVectorLiteral(normalize(qvec)), [...scope.bundles], [...scope.readersKeys]],
      );
      const m = (res.rows[0] as { mean: number | null } | undefined)?.mean;
      if (m !== null && m !== undefined) probe.mean.cosine = Number(m);
      probe.ms.mean = performance.now() - tm;
    }
    return keys;
  }

  /**
   * The ids of the sections a narrowing lets through, within the readable
   * bundles and under the search's conditions (`condition`, a constant from
   * this file). Read once per search and handed to both arms as
   * `id = ANY(…)`: the word search needs a condition pg_search can take into
   * its own scan (see `bm25Keys`), the vector search a list it can count.
   */
  private async narrowedIds(scope: Scope, condition: string, narrow: Narrowing): Promise<string[]> {
    const params: unknown[] = [[...scope.bundles], [...scope.readersKeys]];
    const sql = narrowingSql(narrow, params);
    const res = await this.pool.query<{ id: string }>(
      `SELECT id FROM docs
        WHERE ${condition}
          AND bundle_id = ANY($1::text[])
          AND readers_key = ANY($2::text[])
          ${sql}`,
      params,
    );
    return res.rows.map((r) => r.id);
  }

  /**
   * The vector arm of a search narrowed to some sections or folders (the
   * editor's filters, `search_knowledge`'s `folders`; ADR 0072):
   *
   *  1. The ids of the sections the narrowing and the conditions let
   *     through (`narrowedIds`, read once for both arms). Their number
   *     decides how many the index must find: `limit` (or the coarse
   *     pass's `limit × oversample`), or all of them when there are fewer.
   *  2. The HNSW index with pgvector's iterative scan: it reads on until
   *     that many of these ids are found, or until it has read
   *     `maxScanTuples` sections. Without the iterative scan it would hand
   *     back its nearest sections of the whole partition and the narrowing
   *     would drop most of them: a small folder came back nearly empty.
   *  3. Found too few (a folder that is a small part of its partition, or a
   *     request about something far from the folder): the request is
   *     compared with every id of step 1 (exact, complete), when there are
   *     at most `exactLimit` of them or the caller asked for `thorough`.
   *     Otherwise the keys found are returned and `report.incomplete` is
   *     set; the caller tells the person or agent, who may ask again with
   *     `thorough`. Comparing hundreds of thousands of sections because a
   *     filter does not fit the request would cost seconds for nothing.
   *
   * `condition` is a constant from this file.
   */
  private async narrowedVectorKeys(
    qvec: number[],
    condition: string,
    limit: number,
    scope: Scope,
    ids: readonly string[],
    thorough: boolean,
    report: { incomplete?: boolean },
    /** Filled with each key's cosine distance (the measuring aid only). */
    dist?: Map<string, number>,
    /** Filled with each key's bundle and reader groups, for `rowsByKeys`. */
    bundleOf?: Map<string, Place>,
  ): Promise<string[]> {
    if (ids.length === 0) return [];

    const c = this.layout.coarse;
    const twoPass = isTwoPass(this.layout);
    const wanted = twoPass ? limit * this.layout.oversample : limit;
    const target = Math.min(wanted, ids.length);
    const full = toVectorLiteral(normalize(qvec));
    const distCol = dist ? `, (embedding <=> $3::halfvec(${this.layout.full}))::float8 AS dist` : "";
    // `got`: how many the index found before the final cut to `limit`.
    const client = await this.pool.connect();
    let rows: (DistRow & { got: string })[];
    try {
      await client.query("BEGIN");
      // For this statement only. `relaxed_order`: the index may hand back
      // its rows slightly out of order; the outer query sorts them again.
      await client.query("SET LOCAL hnsw.iterative_scan = relaxed_order");
      await client.query(`SET LOCAL hnsw.max_scan_tuples = ${this.maxScanTuples}`);
      // The way is chosen here, not by the planner. With a narrowing that
      // lets few rows through, the planner estimates the index to be slow
      // and would rather read every row of the partition (a seq scan, or
      // the primary key) and sort them: on a partition of a million
      // sections a full read for every search. Switched off, the only plan
      // without an extra sort is the HNSW index; the outer sort below
      // stays as it is in every plan.
      await client.query("SET LOCAL enable_seqscan = off");
      await client.query("SET LOCAL enable_sort = off");
      const res = await client.query(
        `SELECT file, section_id, bundle_id, readers_key${distCol}, count(*) OVER () AS got FROM (
           SELECT file, section_id, bundle_id, readers_key, embedding, id
             FROM docs
            WHERE ${condition}
              AND bundle_id = ANY($5::text[])
              AND readers_key = ANY($6::text[])
              AND id = ANY($7::bigint[])
            ORDER BY ${coarseExpr(c)} <=> $1::halfvec(${c})
            LIMIT $2
         ) candidates
         ORDER BY embedding <=> $3::halfvec(${this.layout.full}), id
         LIMIT $4`,
        [toVectorLiteral(coarseOf(qvec, c)), wanted, full, limit, [...scope.bundles], [...scope.readersKeys], [...ids]],
      );
      await client.query("COMMIT");
      rows = res.rows as (DistRow & { got: string })[];
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    const first = rows[0];
    const got = first ? Number(first.got) : 0;
    if (got >= target) return keysOf(rows, dist, bundleOf);
    if (!thorough && ids.length > this.exactLimit) {
      report.incomplete = true;
      return keysOf(rows, dist, bundleOf);
    }
    // Every allowed section compared with the request, by the full vector.
    // MATERIALIZED keeps the planner from taking the HNSW index here.
    const exact = await this.pool.query(
      `WITH allowed AS MATERIALIZED (
         SELECT file, section_id, bundle_id, readers_key, embedding, id
           FROM docs
          WHERE ${condition}
            AND bundle_id = ANY($3::text[])
            AND readers_key = ANY($4::text[])
            AND id = ANY($5::bigint[])
       )
       SELECT file, section_id, bundle_id, readers_key${dist ? `, (embedding <=> $1::halfvec(${this.layout.full}))::float8 AS dist` : ""} FROM allowed
        ORDER BY embedding <=> $1::halfvec(${this.layout.full}), id
        LIMIT $2`,
      [full, limit, [...scope.bundles], [...scope.readersKeys], [...ids]],
    );
    return keysOf(exact.rows as DistRow[], dist, bundleOf);
  }

  /**
   * Nearest sections by the coarse vector (HNSW), then, with a shortened
   * layout, the `oversample`-fold candidates re-ordered by the full vector
   * in the outer query. `condition` is a constant from this file.
   */
  private async vectorKeys(
    qvec: number[],
    condition: string,
    limit: number,
    /** The readable bundles and their reader groups; absent only for `classify` (see bm25Keys). */
    scope?: Scope,
    /** Filled with each key's cosine distance (the measuring aid only). */
    dist?: Map<string, number>,
    /** Filled with each key's bundle and reader groups, for `rowsByKeys`. */
    bundleOf?: Map<string, Place>,
  ): Promise<string[]> {
    const c = this.layout.coarse;
    const coarseQ = toVectorLiteral(coarseOf(qvec, c));
    // The bundle list and then the list of keys are always the last two
    // parameters; their numbers depend on the query form. Their own
    // conditions, not an OR (see bm25Keys).
    const bundleCondition = (n: number): string =>
      scope ? `AND bundle_id = ANY($${n}::text[]) AND readers_key = ANY($${n + 1}::text[])` : "";
    const bundleParam = scope ? [[...scope.bundles], [...scope.readersKeys]] : [];
    const res = isTwoPass(this.layout)
      ? await this.pool.query(
          `SELECT file, section_id, bundle_id, readers_key${dist ? `, (embedding <=> $3::halfvec(${this.layout.full}))::float8 AS dist` : ""} FROM (
             SELECT file, section_id, bundle_id, readers_key, embedding, id
               FROM docs
              WHERE ${condition}
                ${bundleCondition(5)}
              ORDER BY ${coarseExpr(c)} <=> $1::halfvec(${c})
              LIMIT $2
           ) candidates
           ORDER BY embedding <=> $3::halfvec(${this.layout.full}), id
           LIMIT $4`,
          [coarseQ, limit * this.layout.oversample, toVectorLiteral(normalize(qvec)), limit, ...bundleParam],
        )
      : await this.pool.query(
          `SELECT file, section_id, bundle_id, readers_key${dist ? `, (${coarseExpr(c)} <=> $1::halfvec(${c}))::float8 AS dist` : ""}
             FROM docs
            WHERE ${condition}
              ${bundleCondition(3)}
            ORDER BY ${coarseExpr(c)} <=> $1::halfvec(${c})
            LIMIT $2`,
          [coarseQ, limit, ...bundleParam],
        );
    return keysOf(res.rows as DistRow[], dist, bundleOf);
  }

  /**
   * The rows of the given keys, read in one statement and only in the
   * partitions of their reader groups, within their bundles (`bundleOf`, filled
   * by the arms; ADR 0069, ADR 0071).
   * The callers keep their own order (the ranking), not the database's.
   * `query` checks the bundle of every row a second time.
   */
  private async rowsByKeys(
    keys: readonly string[],
    bundleOf: ReadonlyMap<string, Place>,
  ): Promise<Map<string, DocRow>> {
    const out = new Map<string, DocRow>();
    // A key whose bundle the arms did not name is not read: a row comes
    // only from a partition an arm found it in (fail-closed; cannot happen
    // today, every arm row carries its bundle_id, NOT NULL in docs).
    const known = keys.filter((k) => bundleOf.has(k));
    if (known.length === 0) return out;
    const files: string[] = [];
    const ids: string[] = [];
    for (const k of known) {
      const [file, section_id] = k.split(KEY_SEP);
      // biome-ignore lint/style/noNonNullAssertion: every key is built by keyOf, file + KEY_SEP + section id.
      files.push(file!);
      // biome-ignore lint/style/noNonNullAssertion: every key is built by keyOf, file + KEY_SEP + section id.
      ids.push(section_id!);
    }
    // biome-ignore lint/style/noNonNullAssertion: known holds only keys that bundleOf has (filtered above).
    const bundles = [...new Set(known.map((k) => bundleOf.get(k)!.bundle_id))];
    // biome-ignore lint/style/noNonNullAssertion: known holds only keys that bundleOf has (filtered above).
    const readersKeys = [...new Set(known.map((k) => bundleOf.get(k)!.readers_key))];
    const res = await this.pool.query(
      `SELECT * FROM docs
        WHERE bundle_id = ANY($1::text[])
          AND readers_key = ANY($4::text[])
          AND (file, section_id) IN (SELECT * FROM unnest($2::text[], $3::text[]))`,
      [bundles, files, ids, readersKeys],
    );
    for (const row of res.rows as DocRow[]) {
      const key = keyOf(row.file, row.section_id);
      if (!out.has(key)) out.set(key, row);
    }
    return out;
  }

  /**
   * The hits as a search delivers them (ADR 0131): an excerpt each, the
   * whole text of the first one at most, and no text without `texts`.
   */
  private async withTexts(
    q: string,
    ranked: { row: DocRow; score: number }[],
    foundByWord: ReadonlySet<string>,
    /** Whether the first place means something (see the caller). */
    reliable: boolean,
    texts: QueryOptions["texts"],
  ): Promise<QueryHit[]> {
    const places = texts
      ? await this.foundPlaces(
          q,
          ranked.map((c) => c.row).filter((r) => foundByWord.has(keyOf(r.file, r.section_id))),
        )
      : undefined;
    return ranked.map(({ row, score }, i) => ({
      file: row.file,
      section_id: row.section_id,
      title: row.title,
      depth: row.depth,
      summary: row.summary,
      state: {
        classification: row.classification as QueryHit["state"]["classification"],
        validity: row.validity as QueryHit["state"]["validity"],
        trust: row.trust as QueryHit["state"]["trust"],
        ...(row.tier ? { tier: row.tier as Tier } : {}),
      },
      score: round(score),
      length: row.body.length,
      ...(!texts
        ? {}
        : i === 0 && reliable && row.body.length <= texts.whole
          ? { body: row.body }
          : { excerpt: excerptOf(row.body, texts.excerpt, places?.get(row) ?? []) }),
    }));
  }

  /**
   * The headings above each hit. From this index only, so nothing in
   * quarantine and nothing this space does not admit is named; in the hits'
   * partitions only (ADR 0069, ADR 0071).
   */
  private async headingsAbove(hits: readonly DocRow[]): Promise<Map<string, string[]>> {
    const under = new Map<string, string[]>();
    if (hits.length === 0) return under;
    const files = [...new Set(hits.map((r) => r.file))];
    const [sections, parents] = await Promise.all([
      this.pool.query(
        `SELECT file, section_id, title FROM docs
          WHERE bundle_id = ANY($1::text[]) AND file = ANY($2::text[]) AND readers_key = ANY($3::text[])`,
        [[...new Set(hits.map((r) => r.bundle_id ?? ""))], files, [...new Set(hits.map((r) => r.readers_key))]],
      ),
      this.pool.query(
        "SELECT src_file, src_id, dst_id FROM edges WHERE src_file = ANY($1::text[]) AND rel = 'parent' AND origin = 'structure'",
        [files],
      ),
    ]);
    const all = sections.rows as { file: string; section_id: string; title: string }[];
    const titleOf = new Map(all.map((s) => [keyOf(s.file, s.section_id), s.title]));
    const parentOf = new Map(
      (parents.rows as { src_file: string; src_id: string; dst_id: string }[]).map((e) => [
        keyOf(e.src_file, e.src_id),
        keyOf(e.src_file, e.dst_id),
      ]),
    );
    for (const r of hits) {
      const path: string[] = [];
      const seen = new Set<string>();
      let at = parentOf.get(keyOf(r.file, r.section_id));
      while (at !== undefined && !seen.has(at)) {
        seen.add(at);
        // A heading this index does not hold is passed over, not named.
        const title = titleOf.get(at);
        if (title !== undefined) path.unshift(title);
        at = parentOf.get(at);
      }
      under.set(keyOf(r.file, r.section_id), path);
    }
    return under;
  }

  /**
   * The words of the request that no section searched contains, as the word
   * search reckons: stems, stopwords and word beginnings as in `bm25Keys`. The
   * search always finds something by meaning; without this a model cannot tell
   * «nothing about it» from «badly asked», and asks again and again (ADR 0134).
   * Only sections the person may read count, so it says nothing about others.
   */
  private async wordsNowhere(
    q: string,
    condition: string,
    scope: Scope,
    ids: readonly string[] | undefined,
  ): Promise<string[]> {
    // Without a stemmer too: a stopword stands nowhere in the index.
    const text = await this.withoutStopwords(withoutExtraStopwords(q, this.fts?.extraStopwords));
    const words = [
      ...new Map(
        text
          .split(/[^\p{L}\p{N}]+/u)
          .filter((w) => [...w].length >= 3)
          .map((w) => [w.toLowerCase(), w] as const),
      ).values(),
    ].slice(0, MAX_BEGINNINGS);
    if (words.length === 0) return [];
    const params: unknown[] = [[...scope.bundles], [...scope.readersKeys]];
    if (ids) params.push([...ids]);
    const narrowSql = ids ? "AND id = ANY($3::bigint[])" : "";
    const parts = words.map((word, i) => {
      params.push(word);
      const w = `$${params.length}::text`;
      let match = `title ||| ${w} OR note_title ||| ${w} OR body ||| ${w}`;
      const beginning = wordBeginnings(word);
      if (beginning) {
        params.push(`${beginning}.*`);
        const p = `pdb.regex($${params.length}::text)`;
        match += ` OR title @@@ ${p} OR note_title @@@ ${p} OR body @@@ ${p}`;
      }
      return `(SELECT ${i} AS i FROM docs
                WHERE (${match}) AND ${condition}
                  AND bundle_id = ANY($1::text[]) AND readers_key = ANY($2::text[]) ${narrowSql}
                LIMIT 1)`;
    });
    const res = await this.pool.query(parts.join(" UNION ALL "), params);
    const found = new Set((res.rows as { i: number }[]).map((r) => Number(r.i)));
    // As the person wrote them: taking out the stopwords made them lower case.
    const written = new Map(q.split(/[^\p{L}\p{N}]+/u).map((w) => [w.toLowerCase(), w]));
    return words.filter((_, i) => !found.has(i)).map((w) => written.get(w.toLowerCase()) ?? w);
  }

  /**
   * Where the words of the request stand in these texts, by the word search's
   * own reckoning: stems and stopwords as in the index. One statement for all, in
   * their partitions only (ADR 0069, ADR 0071).
   */
  private async foundPlaces(q: string, rows: readonly DocRow[]): Promise<Map<DocRow, Span[]>> {
    const text = await this.searchWords(withoutExtraStopwords(q, this.fts?.extraStopwords));
    if (rows.length === 0 || !hasWord(text)) return new Map();
    const res = await this.pool.query(
      `SELECT file, section_id, pdb.snippet_positions(body) AS at FROM docs
        WHERE body ||| $1::text
          AND bundle_id = ANY($2::text[]) AND readers_key = ANY($3::text[])
          AND id = ANY($4::bigint[])`,
      [
        text,
        [...new Set(rows.map((r) => r.bundle_id ?? ""))],
        [...new Set(rows.map((r) => r.readers_key))],
        rows.map((r) => r.id),
      ],
    );
    const bytes = new Map(
      (res.rows as { file: string; section_id: string; at: [number, number][] | null }[]).map((r) => [
        keyOf(r.file, r.section_id),
        r.at ?? [],
      ]),
    );
    const beginnings = wordBeginnings(text).split(" ").filter(Boolean).slice(0, MAX_BEGINNINGS);
    return new Map(
      rows.map((r) => [
        r,
        [
          ...spansOfBytes(r.body, bytes.get(keyOf(r.file, r.section_id)) ?? []),
          ...spansOfBeginnings(r.body, beginnings),
        ],
      ]),
    );
  }

  /**
   * The highest classification a request touches, read from the index only.
   * Same contract as the SQLite implementation: no validity or trust filter,
   * only a level and a count, and every error falls closed to `secret`.
   * Must only run against the most closed space's index.
   */
  async classify(input: ClassifyInput): Promise<ClassifyMatch> {
    const closed: ClassifyMatch = {
      classification: "secret",
      matched: 0,
      fail_closed: true,
    };
    const ids = input.section_ids ?? [];
    const text = (input.text ?? "").trim();
    if (ids.length === 0 && text === "") return closed;

    const levels: string[] = [];
    let matched = 0;

    try {
      await this.ready;
      if (ids.length > 0) {
        const res = await this.pool.query("SELECT section_id, classification FROM docs WHERE section_id = ANY($1)", [
          ids,
        ]);
        const rows = res.rows as {
          section_id: string;
          classification: string;
        }[];
        // An unknown id may be a section this index cannot see.
        const found = new Set(rows.map((r) => r.section_id));
        if (ids.some((id: string) => !found.has(id))) return closed;
        for (const r of rows) levels.push(r.classification);
        matched += rows.length;
      }

      if (text !== "") {
        const limit = input.limit ?? 20;
        const rows = await this.touchedRows(text, limit);
        if (rows === undefined) return closed;
        for (const row of rows) {
          levels.push(row.classification);
          matched++;
        }
      }
    } catch {
      return closed;
    }

    if (levels.length === 0) {
      // Touching no section is an answer, not a failure.
      return { classification: "public", matched: 0, fail_closed: false };
    }

    let best = 0;
    for (const level of levels) {
      const rank = CLASSIFICATION_ORDER.indexOf(level as Classification);
      if (rank < 0) return closed;
      if (rank > best) best = rank;
    }
    return {
      classification: CLASSIFICATION_ORDER[best] as Classification,
      matched,
      fail_closed: false,
    };
  }

  /**
   * The sections a free-text request touches, shared by `classify` and
   * `countWithheld` so both use the same cut (see the SQLite twin for why
   * the cut reuses `weakMatchThreshold`). `undefined` if the request could
   * not be evaluated (no embedding); callers must fall closed.
   *
   * `scope`: only sections of these bundles (`countWithheld`); `classify`
   * looks at all of them.
   */
  private async touchedRows(text: string, limit: number, scope?: Scope): Promise<DocRow[] | undefined> {
    const bundleOf = new Map<string, Place>();
    const ftsKeys = await this.classifyFtsKeys(text, limit, scope, bundleOf);
    const [qvec] = await this.embedder.embed([text], "query");
    if (!qvec) return undefined;
    const vecKeys = await this.classifyVecKeys(qvec, limit, scope, bundleOf);
    const fused = fuseAndRank([{ keys: ftsKeys }, { keys: vecKeys }]).filter(
      ({ score }) => score >= this.weakMatchThreshold,
    );
    const rows = await this.rowsByKeys(
      fused.map((f) => f.key),
      bundleOf,
    );
    const out: DocRow[] = [];
    for (const { key } of fused) {
      const row = rows.get(key);
      if (row) out.push(row);
    }
    return out;
  }

  /**
   * The omission checker: how many sections the request touches that the
   * space does not admit, within the bundles the person may read. Only a
   * count, never which ones.
   */
  async countWithheld(
    input: ClassifyInput,
    admits: (section: OmissionSubject) => boolean,
    readable: ReadableBundles,
    onlyUnconfirmed?: (section: OmissionSubject) => boolean,
  ): Promise<WithheldCount> {
    // "Could not tell" is not zero: zero would claim completeness.
    const unknown: WithheldCount = { withheld: 0, checked: false };
    const text = (input.text ?? "").trim();
    if (text === "") return unknown;
    try {
      await this.ready;
      const bundles = [...readable.ids];
      // A condition of the search itself, not a filter on its result: 20
      // better matches in unreadable bundles would otherwise push out the
      // one section the person may know about.
      const scope: Scope = { bundles, readersKeys: await this.readersKeysOf(bundles) };
      const rows = await this.touchedRows(text, input.limit ?? 20, scope);
      if (rows === undefined) return unknown;
      let withheld = 0;
      let unconfirmed = 0;
      for (const row of rows) {
        const section: OmissionSubject = {
          classification: row.classification,
          classification_confirmed: row.classification_confirmed === true,
          trust: row.trust,
          trust_admits_cloud: row.trust_admits_cloud === true,
          validity: row.validity,
        };
        if (admits(section)) continue;
        withheld += 1;
        if (onlyUnconfirmed?.(section)) unconfirmed += 1;
      }
      return { withheld, ...(onlyUnconfirmed ? { unconfirmed } : {}), checked: true };
    } catch {
      return unknown;
    }
  }

  /** Text arm for `touchedRows`, without validity or trust filter. */
  private async classifyFtsKeys(
    text: string,
    limit: number,
    scope: Scope | undefined,
    bundleOf: Map<string, Place>,
  ): Promise<string[]> {
    return this.bm25Keys(text, "true", limit, scope, undefined, bundleOf, true);
  }

  /**
   * Vector arm for `touchedRows`, without validity or trust filter; re-scored
   * like the search arm, so "touched" rests on the full vector.
   */
  private async classifyVecKeys(
    qvec: number[],
    limit: number,
    scope: Scope | undefined,
    bundleOf: Map<string, Place>,
  ): Promise<string[]> {
    return this.vectorKeys(qvec, "true", limit, scope, undefined, bundleOf);
  }

  /**
   * The metadata files of this database (`meta_files`, entwurf §2.4), for
   * an endpoint that reads them instead of the folder. Empty until the
   * index service has written them.
   */
  async metaFiles(): Promise<{ path: string; content: string; commit: string }[]> {
    await this.ready;
    const res = await this.pool.query("SELECT path, content, commit FROM meta_files ORDER BY path");
    return res.rows as { path: string; content: string; commit: string }[];
  }

  /**
   * The term counts of this trust space (`term_usage`, §6 Frage 7) and the
   * commit they stem from (`indexed_commit`, same transaction). A term
   * without a row is used 0 times. Counts, never a place.
   */
  async termUsage(): Promise<{
    commit: string | null;
    counts: { kind: string; term: string; count: number }[];
  }> {
    await this.ready;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const meta = await client.query<{ indexed_commit: string | null }>("SELECT indexed_commit FROM taflux_meta");
      const res = await client.query<{ kind: string; term: string; count: number }>(
        "SELECT kind, term, count FROM term_usage ORDER BY kind, term",
      );
      await client.query("COMMIT");
      return { commit: meta.rows[0]?.indexed_commit ?? null, counts: res.rows };
    } catch (err) {
      await this.rollback(client);
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * The index service writes what a filtering endpoint withheld from one
   * delivery (Entscheid 24): a count, never an id. Written once; a second
   * answer for the same delivery and kind is ignored.
   */
  async writeOmissionCount(row: {
    delivery_id: string;
    kind: "confidentiality" | "contradiction";
    withheld: number;
    unconfirmed?: number;
    checked: boolean;
  }): Promise<void> {
    await this.ready;
    if (this.readOnly) throw new Error("this index was opened read-only");
    await this.pool.query(
      `INSERT INTO delivery_omissions (delivery_id, kind, withheld, unconfirmed, checked)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
      [row.delivery_id, row.kind, row.withheld, row.unconfirmed ?? 0, row.checked],
    );
  }

  /** The count the index service wrote for a delivery, or undefined. */
  async omissionCount(
    deliveryId: string,
    kind: "confidentiality" | "contradiction",
  ): Promise<{ withheld: number; unconfirmed: number; checked: boolean } | undefined> {
    await this.ready;
    const res = await this.pool.query(
      `SELECT withheld, unconfirmed, checked FROM delivery_omissions
        WHERE delivery_id = $1 AND kind = $2`,
      [deliveryId, kind],
    );
    return res.rows[0] as { withheld: number; unconfirmed: number; checked: boolean } | undefined;
  }

  /**
   * What admission looks at, for these section ids (ADR 0114): the index
   * service asks its closed database which ends of an edge a filtering
   * space holds. Never asked of that space's own database: the question
   * would carry the id of a secret section there.
   */
  async admissionOf(ids: readonly string[]): Promise<AdmissionRow[]> {
    await this.ready;
    if (ids.length === 0) return [];
    const res = await this.pool.query<AdmissionRow>(
      `SELECT file, section_id, classification, classification_confirmed, trust_admits_cloud
         FROM docs WHERE section_id = ANY($1::text[])`,
      [[...ids]],
    );
    return res.rows;
  }

  /** The commit `precedence_not_here` stands for; null: to be worked out. */
  async notHereCommit(): Promise<string | null> {
    await this.ready;
    const res = await this.pool.query("SELECT not_here_commit FROM taflux_meta");
    return (res.rows[0] as { not_here_commit: string | null } | undefined)?.not_here_commit ?? null;
  }

  /**
   * Replaces the whole list (ADR 0114), only while the database is at
   * `commit`: a write in between empties the marker, and the next pass
   * works the list out again.
   */
  async writeNotHere(
    commit: string,
    rows: readonly { file: string; section_id: string; kind: string; count: number | null }[],
  ): Promise<void> {
    await this.ready;
    if (this.readOnly) throw new Error("this index was opened read-only");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const at = await client.query("UPDATE taflux_meta SET not_here_commit = $1 WHERE indexed_commit = $1", [commit]);
      if ((at.rowCount ?? 0) > 0) {
        await client.query("DELETE FROM precedence_not_here");
        await client.query(
          `INSERT INTO precedence_not_here (file, section_id, kind, count)
           SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::integer[])`,
          [rows.map((r) => r.file), rows.map((r) => r.section_id), rows.map((r) => r.kind), rows.map((r) => r.count)],
        );
      }
      await client.query("COMMIT");
    } catch (err) {
      await this.rollback(client);
      throw err;
    } finally {
      client.release();
    }
  }

  async precedenceNotHere(
    sections: readonly { file: string; section_id: string }[],
  ): Promise<Map<string, PrecedenceNotHere>> {
    await this.ready;
    const out = new Map<string, PrecedenceNotHere>();
    if (sections.length === 0) return out;
    const res = await this.pool.query<{ file: string; section_id: string; kind: string; count: number | null }>(
      `SELECT p.file, p.section_id, p.kind, p.count
         FROM precedence_not_here p
         JOIN unnest($1::text[], $2::text[]) AS h(file, section_id) USING (file, section_id)`,
      [sections.map((s) => s.file), sections.map((s) => s.section_id)],
    );
    for (const r of res.rows) {
      const key = `${r.file}#${r.section_id}`;
      const entry = out.get(key) ?? {};
      if (r.count !== null && (r.kind === "has_exception" || r.kind === "contradicts")) entry[r.kind] = r.count;
      out.set(key, entry);
    }
    return out;
  }

  /** Idempotent: a second call does nothing (pg throws on a second end). */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.pool.end();
  }

  private closed = false;
}

/**
 * The trust filter of a query mode, same meaning as the SQLite twin:
 * `strict` serves only sections a human confirmed in their current text.
 */
function trustCondition(mode: string): string {
  return mode === "strict" ? "trust = 'confirmed'" : "trust <> ''";
}

/** The first sentence of a body, cut to 15 words. */
function oneLineSummary(body: string): string {
  const flat = body.replace(/\s+/g, " ").trim();
  const firstSentence = flat.split(/(?<=[.!?])\s/)[0] ?? flat;
  const words = firstSentence.split(" ").slice(0, 15).join(" ");
  return words.length < firstSentence.length ? `${words}…` : words;
}

/**
 * The request without the operator's own stopwords (FtsSettings), word by
 * word, punctuation around a word ignored. «Wer bezahlt?» with «wer» gives
 * «bezahlt?».
 */
function withoutExtraStopwords(text: string, extra: readonly string[] | undefined): string {
  if (!extra?.length) return text;
  const drop = new Set(extra);
  return text
    .split(/\s+/)
    .filter((w) => !drop.has(w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").toLowerCase()))
    .join(" ");
}

/** Whether a request has anything BM25 could match: a letter or a digit. */
function hasWord(q: string): boolean {
  return /[\p{L}\p{N}]/u.test(q);
}

/**
 * The coarse vector as an SQL expression over the stored one. Index and
 * queries must use exactly this text, or the planner does not match them.
 */
/**
 * A row of an arm's query; `dist` only when the measuring aid asked;
 * `bundle_id` and `readers_key` so `rowsByKeys` reads only the candidates'
 * partitions.
 */
type DistRow = { file: string; section_id: string; bundle_id?: string; readers_key?: string; dist?: number };

/** Where a candidate's row lies: its bundle and its reader groups (ADR 0071). */
type Place = { bundle_id: string; readers_key: string };

/**
 * What a person's search may read: the readable bundles (the condition on
 * every row, ADR 0009) and the reader groups they are stored under (which
 * partitions PostgreSQL reads, ADR 0071; `readersKeysOf`).
 */
type Scope = { bundles: readonly string[]; readersKeys: readonly string[] };

/**
 * What a search is narrowed to beyond the readable bundles: the sections
 * the editor's filters let through (`only`) and the folders an agent named
 * (`paths`, prefixes ending in `/`). Both only narrow.
 */
type Narrowing = {
  only?: readonly { file: string; section_id: string }[];
  paths?: readonly string[];
};

/**
 * The SQL conditions of a narrowing, each its own `AND`, with its arrays
 * appended to `params` (their numbers follow the ones already there).
 * Empty for no narrowing.
 */
function narrowingSql(narrow: Narrowing | undefined, params: unknown[]): string {
  if (!narrow) return "";
  const parts: string[] = [];
  if (narrow.only) {
    params.push(
      narrow.only.map((o) => o.file),
      narrow.only.map((o) => o.section_id),
    );
    const a = params.length - 1;
    parts.push(`AND (file, section_id) IN (SELECT * FROM unnest($${a}::text[], $${a + 1}::text[]))`);
  }
  if (narrow.paths) {
    params.push([...narrow.paths]);
    parts.push(
      `AND EXISTS (SELECT 1 FROM unnest($${params.length}::text[]) AS p(prefix) WHERE starts_with(file, p.prefix))`,
    );
  }
  return parts.join("\n          ");
}

/** pgvector's own default for `hnsw.max_scan_tuples` (ADR 0072). */
const DEFAULT_MAX_SCAN_TUPLES = 20_000;
/** As many as the index reads at most: the worst search costs twice that. */
const DEFAULT_EXACT_LIMIT = 20_000;

/** A whole number above 0, or the default; anything else stops the start. */
function positiveIntOr(v: number | undefined, fallback: number, name: string): number {
  if (v === undefined) return fallback;
  if (!Number.isInteger(v) || v < 1) throw new Error(`${name} must be a whole number above 0, not ${v}`);
  return v;
}

/**
 * The keys in order; with `dist`, each key's cosine distance noted too,
 * with `bundleOf` each key's bundle and reader groups.
 */
function keysOf(rows: DistRow[], dist?: Map<string, number>, bundleOf?: Map<string, Place>): string[] {
  return rows.map((r) => {
    const key = keyOf(r.file, r.section_id);
    if (dist && r.dist !== undefined) dist.set(key, Number(r.dist));
    if (bundleOf && r.bundle_id !== undefined && r.readers_key !== undefined) {
      bundleOf.set(key, { bundle_id: r.bundle_id, readers_key: r.readers_key });
    }
    return key;
  });
}

/**
 * `hnsw.ef_search` for a query that asks the HNSW index for `candidates`
 * sections: twice that, at least 100, at most 1 000 (pgvector refuses
 * more). Above 500 candidates the index can therefore no longer search
 * twice as wide.
 */
function hnswEfSearchFor(candidates: number): number {
  return Math.min(1000, Math.max(100, Math.ceil(2 * candidates)));
}

function coarseExpr(coarse: number): string {
  return `(subvector(embedding, 1, ${coarse})::halfvec(${coarse}))`;
}

/** pgvector's input form, also for halfvec: '[0.1,0.2,…]'. */
function toVectorLiteral(vec: number[]): string {
  return `[${vec.join(",")}]`;
}

function round(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

/**
 * The text a section's vector is computed from. Its exact form is part of
 * the embedding cache key (`EMBEDDING_PREP_VERSION`): change one, raise the
 * other, or the cache hands out vectors of the old form.
 */
export function sectionEmbeddingInput(e: { title: string; body: string }): string {
  return `${e.title}\n\n${e.body}`;
}

/** Version of `sectionEmbeddingInput`; see there. */
export const EMBEDDING_PREP_VERSION = 1;

/**
 * The rights of the reading role (ADR 0022).
 *
 * WHO: the role named like the database (`taflux_closed` reads the database
 * `taflux_closed`, `taflux_cloud` reads `taflux_cloud`; docker/postgres/
 * roles.sh). WHAT: SELECT on `docs`, `edges`, `taflux_meta`, `meta_files`
 * (the metadata an endpoint without the folder reads,
 * docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-4e06a1b), `term_usage` (counts only, §6 Frage 7), `bundle_reader_groups`
 * (the reader groups a search reads, ADR 0071), `precedence_not_here`
 * (numbers only, ADR 0114) and `doc_files` (the bundle of a
 * file, for the far ends of edges, ADR 0074), nothing else — no
 * partition, not the embedding cache, which only the index service reads.
 *
 * Why the parent only: PostgreSQL checks the rights of the table a query
 * names. A query through `docs` needs no right on the partitions; a right
 * on a partition would let a query read it directly, past every rule on
 * `docs` (tried with PostgreSQL 16). So roles.sh does not give the reading
 * role SELECT on every table, present and future.
 *
 * Without such a role (tests as superuser, a single process that owns its
 * tables) nothing happens. Run by the owner (the index service).
 */
export const READER_RIGHTS_SQL = `
DO $taflux$
DECLARE reader text := current_database();
BEGIN
  IF reader <> current_user
     AND EXISTS (SELECT FROM pg_roles WHERE rolname = reader) THEN
    EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', reader);
    EXECUTE format('GRANT SELECT ON docs, edges, taflux_meta, meta_files, term_usage, delivery_omissions, precedence_not_here, bundle_reader_groups, doc_files TO %I', reader);
  END IF;
END
$taflux$`;

/**
 * Takes every right on one table from the reading role (see above). The
 * name may carry a schema (`cache.embeddings`); each part is quoted on its
 * own, since `%I` of the whole would look for a table named with a dot.
 */
export function revokeReaderSql(table: string): string {
  const parts = table.split(".");
  const target = parts.map(() => "%I").join(".");
  const args = parts.map((p) => pgString(p)).join(", ");
  return `
DO $taflux$
DECLARE reader text := current_database();
BEGIN
  IF reader <> current_user
     AND EXISTS (SELECT FROM pg_roles WHERE rolname = reader) THEN
    EXECUTE format('REVOKE ALL ON ${target} FROM %I', ${args}, reader);
  END IF;
END
$taflux$`;
}

/**
 * Takes every right on a schema from the reading role, USAGE included:
 * without USAGE no table in it is reachable, whatever its own rights say
 * (schema `cache`).
 */
export function revokeReaderSchemaSql(schema: string): string {
  return `
DO $taflux$
DECLARE reader text := current_database();
BEGIN
  IF reader <> current_user
     AND EXISTS (SELECT FROM pg_roles WHERE rolname = reader) THEN
    EXECUTE format('REVOKE ALL ON SCHEMA %I FROM %I', ${pgString(schema)}, reader);
  END IF;
END
$taflux$`;
}

/** A string literal for SQL; the names here come from `partitionName`. */
function pgString(v: string): string {
  return `'${v.replace(/'/g, "''")}'`;
}

/** At most so many words of a request count as word beginnings (ADR 0076). */
const MAX_BEGINNINGS = 8;

/** The first `limit` in their order; those that `must` be there take the place of the last others. */
function withStarts<T>(ordered: readonly T[], must: (c: T) => boolean, limit: number): T[] {
  let room = limit - ordered.filter(must).length;
  return ordered.filter((c) => must(c) || room-- > 0).slice(0, limit);
}

/**
 * The words of a request that also count as word beginnings (ADR 0076):
 * 5 letters or more, so a short word like «bau» does not take in half the
 * vocabulary. `''` when none.
 */
export function wordBeginnings(text: string): string {
  const words = text.split(/[^\p{L}\p{N}]+/u).filter((w) => [...w].length >= 5);
  return [...new Set(words.map((w) => w.toLowerCase()))].join(" ");
}

/** A pool or a client in a transaction. */
type Queryable = { query(text: string, values?: unknown[]): Promise<pg.QueryResult> };

/**
 * The reader groups under which the rows of these bundles are stored
 * (ADR 0071), from `bundle_reader_groups`.
 */
async function readersKeysOfBundles(q: Queryable, bundleIds: readonly string[]): Promise<string[]> {
  if (bundleIds.length === 0) return [];
  const res = await q.query("SELECT DISTINCT readers_key FROM bundle_reader_groups WHERE bundle_id = ANY($1::text[])", [
    [...bundleIds],
  ]);
  return (res.rows as { readers_key: string }[]).map((r) => r.readers_key).sort();
}

/**
 * Where the sections of these files lie (ADR 0074): their bundles from
 * `doc_files` and those bundles' reader groups. A query with both reads only the
 * partitions it needs. Files this database does not hold add nothing.
 */
async function placesOfFiles(q: Queryable, files: readonly string[]): Promise<{ bundles: string[]; keys: string[] }> {
  const res = await q.query(
    `SELECT DISTINCT f.bundle_id, c.readers_key
       FROM doc_files f JOIN bundle_reader_groups c ON c.bundle_id = f.bundle_id
      WHERE f.file = ANY($1::text[])`,
    [[...new Set(files)]],
  );
  const rows = res.rows as { bundle_id: string; readers_key: string }[];
  return {
    bundles: [...new Set(rows.map((r) => r.bundle_id))].sort(),
    keys: [...new Set(rows.map((r) => r.readers_key))].sort(),
  };
}

async function insertEdge(client: pg.PoolClient, e: EdgeEntry): Promise<void> {
  await client.query(
    `INSERT INTO edges (${EDGE_COLS.join(", ")})
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (src_file, src_id, rel, dst_file, dst_id) DO UPDATE SET
       origin=excluded.origin, state=excluded.state, note=excluded.note,
       approval=excluded.approval`,
    edgeValues(e),
  );
}

/** A row of `docs` in the order of DOC_COLS, without the vector. */
function docValues(e: IndexEntry): unknown[] {
  return [
    e.file,
    e.section_id,
    e.title,
    e.body,
    e.note_title ?? "",
    e.summary ?? oneLineSummary(e.body),
    e.type ?? null,
    e.classification,
    e.classification_confirmed ?? false,
    e.validity,
    e.trust,
    e.trust_admits_cloud ?? false,
    e.tier ?? null,
    e.bundle ?? null,
    e.bundle_id ?? "",
    readersKeyOf(e),
    e.depth,
    e.fingerprint ?? "",
  ];
}

/** An edge in the order of EDGE_COLS. */
function edgeValues(e: EdgeEntry): unknown[] {
  return [
    e.src_file,
    e.src_id,
    e.rel,
    e.dst_file,
    e.dst_id,
    e.origin,
    e.state ?? null,
    e.note ?? null,
    e.approval ?? null,
  ];
}

const DOC_COLS = [
  "file",
  "section_id",
  "title",
  "body",
  "note_title",
  "summary",
  "type",
  "classification",
  "classification_confirmed",
  "validity",
  "trust",
  "trust_admits_cloud",
  "tier",
  "bundle",
  "bundle_id",
  "readers_key",
  "depth",
  "fingerprint",
  "embedding",
] as const;
const EDGE_COLS = ["src_file", "src_id", "rel", "dst_file", "dst_id", "origin", "state", "note", "approval"] as const;

/**
 * Writes many rows per statement (Schritt 10), with the same
 * outcome as one statement per row in the given order: a row whose key
 * comes again later is replaced by the later one (one row at a time did
 * that with ON CONFLICT DO UPDATE; within one statement PostgreSQL would
 * refuse a key twice). An existing row is updated in every non-key
 * column, as before.
 */
async function upsertMany(
  client: pg.PoolClient,
  table: string,
  cols: readonly string[],
  key: readonly string[],
  rows: readonly unknown[][],
): Promise<void> {
  const at = key.map((k) => cols.indexOf(k));
  const last = new Map<string, unknown[]>();
  for (const r of rows) {
    const k = JSON.stringify(at.map((i) => r[i]));
    last.delete(k);
    last.set(k, r);
  }
  const unique = [...last.values()];
  const update = cols.filter((c) => !key.includes(c)).map((c) => `${c}=excluded.${c}`);
  const per = Math.max(1, Math.floor(30_000 / cols.length));
  for (let i = 0; i < unique.length; i += per) {
    const chunk = unique.slice(i, i + per);
    const params: unknown[] = [];
    const tuples = chunk.map((r) => {
      const base = params.length;
      params.push(...r);
      return `(${r.map((_, k) => `$${base + k + 1}`).join(",")})`;
    });
    await client.query(
      `INSERT INTO ${table} (${cols.join(", ")}) VALUES ${tuples.join(", ")}
       ON CONFLICT (${key.join(", ")}) DO UPDATE SET ${update.join(", ")}`,
      params,
    );
  }
}

/**
 * The indexes an empty database is loaded without (ADR 0058): BM25, HNSW
 * and the two edge indexes. The primary key and the unique key of the
 * edges stay (the upserts need them), so do the small btree indexes.
 */
export const BULK_INDEXES = ["docs_bm25", "docs_embedding", "edges_dst", "edges_src", "edges_dst_id"] as const;

/** `maintenance_work_mem` while they are built (measured with it). */
export const BULK_INDEX_BUILD_MEMORY = "1GB";

/** No commit read yet and no row in `docs`: set up, or a new space. */
async function isEmptyIndex(client: pg.PoolClient): Promise<boolean> {
  const meta = await client.query<{ indexed_commit: string | null }>("SELECT indexed_commit FROM taflux_meta");
  if (meta.rows[0]?.indexed_commit) return false;
  const any = await client.query("SELECT 1 FROM docs LIMIT 1");
  return any.rowCount === 0;
}

/**
 * Drops `BULK_INDEXES` and returns the statements that make them again,
 * exactly as they were (`pg_get_indexdef`; on the partitioned `docs` it
 * names the parent `ON ONLY`, which would leave the partitions without).
 */
async function dropBulkIndexes(client: pg.PoolClient): Promise<string[]> {
  const out: string[] = [];
  for (const name of BULK_INDEXES) {
    const r = await client.query<{ d: string | null }>("SELECT pg_get_indexdef(to_regclass($1)) AS d", [name]);
    const def = r.rows[0]?.d;
    if (!def) continue;
    out.push(def.replace(" ON ONLY ", " ON "));
    await client.query(`DROP INDEX ${name}`);
  }
  return out;
}

/**
 * The partition table of a set of reader groups: `docs_r_` and 16 hex digits of a
 * hash of its key (ADR 0071). Not the key itself — an identifier built from
 * data would need quoting everywhere and could collide with Postgres'
 * 63-byte limit.
 */
function partitionName(readersKey: string): string {
  return `docs_r_${createHash("sha256").update(readersKey).digest("hex").slice(0, 16)}`;
}

/**
 * The reader groups of an entry's bundle as the partition key (ADR 0071):
 * its `readers` without duplicates, sorted, as a JSON array, so the same
 * groups in another order give the same key. Groups, not people: taflux
 * does not know who else is in a group, and rows would move on every change
 * of membership. `''` for a section outside every bundle; no set of reader groups has it,
 * a manifest's `readers` is never empty.
 *
 * Fail-closed in the loud way: an entry of a bundle without its readers is
 * refused. Stored under some default key it would be found in a partition
 * of other bundles, and a forgotten `readers` in a caller would not show.
 */
export function readersKeyOf(e: Pick<IndexEntry, "bundle_id" | "readers">): string {
  const id = e.bundle_id ?? "";
  if (id === "") return "";
  if (!e.readers || e.readers.length === 0) {
    throw new Error(
      `index entry of bundle ${id} carries no readers; the partition of a ` +
        "section is made from its bundle's reader groups (ADR 0071)",
    );
  }
  return JSON.stringify([...new Set(e.readers)].sort());
}

/**
 * Deletes the edges whose source or target section is not in `docs`;
 * returns how many. With `scope`, only among the edges that start or end
 * in one of `files` or point at one of `ids` (ADR 0059). Two statements, not one with `OR`: with
 * `OR` Postgres cannot turn the `NOT EXISTS` into an anti join and runs a sub-query per
 * edge, which looks into every bundle partition of `docs`, so the cost
 * grows with edges times bundles. Measured at 100 000 notes in
 * 100 bundles: about 5 min with `OR`, 1.1 s plus 0.8 s as two anti joins.
 */
async function pruneEdgesToMissing(
  client: pg.PoolClient,
  scope?: { files: readonly string[]; ids: readonly string[] },
): Promise<number> {
  // A rule that is gone takes its note about a missing exception with it
  // (ADR 0114): left there, it would name a section not held here.
  await client.query(
    `DELETE FROM precedence_not_here p
      WHERE NOT EXISTS (SELECT 1 FROM docs d WHERE d.file = p.file AND d.section_id = p.section_id)`,
  );
  if (scope) {
    if (scope.files.length === 0 && scope.ids.length === 0) return 0;
    // Few candidates, each found by an index; then each end checked.
    const r = await client.query(
      `WITH c AS (
         SELECT ctid FROM edges WHERE src_file = ANY($1)
         UNION SELECT ctid FROM edges WHERE dst_file = ANY($1)
         UNION SELECT ctid FROM edges WHERE dst_id = ANY($2))
       DELETE FROM edges e USING c
        WHERE e.ctid = c.ctid
          AND NOT (EXISTS (SELECT 1 FROM docs d
                            WHERE d.file = e.src_file AND d.section_id = e.src_id)
                   AND EXISTS (SELECT 1 FROM docs d
                                WHERE d.file = e.dst_file AND d.section_id = e.dst_id))`,
      [[...scope.files], [...scope.ids]],
    );
    return r.rowCount ?? 0;
  }
  let n = 0;
  for (const [file, id] of [
    ["src_file", "src_id"],
    ["dst_file", "dst_id"],
  ] as const) {
    const r = await client.query(
      `DELETE FROM edges e
        WHERE NOT EXISTS (SELECT 1 FROM docs d
                           WHERE d.file = e.${file} AND d.section_id = e.${id})`,
    );
    n += r.rowCount ?? 0;
  }
  return n;
}
