import type { ExceptionStatus } from "./approval.js";
import type { ReadableBundles } from "./readable-bundles.js";
import type { Classification, Tier, Trust, Validity } from "./types.js";

/**
 * The retrieval index port (§5.4). The implementation lives in the `retrieval`
 * package, keeping this library free of SQLite. The index is derived from the
 * git tree and can always be rebuilt; it is never the source of truth.
 */

/** One indexable unit: a section with its retrieval-relevant header columns. */
export interface IndexEntry {
  file: string;
  section_id: string;
  title: string;
  body: string;
  /**
   * The title of the note the section stands in (`title` in its header),
   * when it has one. Only the word search reads it, at a lower weight than
   * the section's own title (ADR 0073); it is not part of the vector.
   */
  note_title?: string;
  /** The section's curated type. */
  type?: string;
  /** "secret" when unknown (fail-closed, §4.4). */
  classification: Classification;
  /**
   * Whether a human has settled the classification. Filtering trust spaces
   * leave unsettled entries out of their index.
   */
  classification_confirmed: boolean;
  validity: Validity;
  trust: Trust;
  /**
   * The trust half of cloud eligibility (`trustAdmitsCloud`): a human saw
   * exactly this text and the OKF tier is not unverified. A column of its own
   * so the omission checker can apply the same rule as the index build.
   */
  trust_admits_cloud: boolean;
  tier?: Tier;
  /** The bundle this section's file belongs to; "" for the repository root. */
  bundle?: string;
  /** The stable id of that bundle, used for addressing. */
  bundle_id?: string;
  /**
   * That bundle's `readers` as the manifest names them at the indexed
   * commit. The search index stores a section in the partition of its
   * bundle's reader groups (ADR 0071); required whenever `bundle_id` is
   * set, an entry without it is refused there.
   */
  readers?: readonly string[];
  /** One-line summary (~15 tokens) for the staged title lines. */
  summary?: string;
  depth: number;
  /**
   * `sectionFingerprint` of title, text and stored classification: whether
   * an exception still holds for this text (ADR 0047). Absent: the empty
   * text, so no approval matches.
   */
  fingerprint?: string;
}

export type QueryMode = "permissive" | "strict";

export interface QueryOptions {
  /**
   * The bundles this search may draw from. Required and without a default:
   * a query that forgot it would search every bundle, and the reader groups
   * of each manifest (`readers`) would be ignored without anyone seeing it.
   * Only `readableBundlesFor` (bundles.ts) makes this value. Implementations
   * apply it before ranking, in both arms (text and vector), so a section
   * outside the list never takes a candidate's place.
   */
  bundles: ReadableBundles;
  /** Default: permissive. */
  mode?: QueryMode;
  /** Default: about 10 candidates. */
  limit?: number;
  /**
   * Also sections that are not current (superseded, archived): the
   * editor's view «All» (docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md).
   * Default: current sections only, as every agent's search.
   */
  anyValidity?: boolean;
  /**
   * Only these sections compete: the editor's filters and view, resolved
   * by the directory. Applied in both arms before ranking, like `bundles`:
   * a small folder still gets its best sections, not what is left of the
   * best of all. An empty list finds nothing.
   */
  only?: readonly { file: string; section_id: string }[];
  /**
   * Only sections whose file lies in one of these folders: path prefixes
   * from the repository root, each ending in `/` (`search_knowledge`'s
   * `folders`, ADR 0072). Applied in both arms before ranking, like `only`.
   * It narrows what `bundles` allows, never widens it. An empty list
   * finds nothing.
   */
  paths?: readonly string[];
  /**
   * With `only` or `paths`: compare the request with every section they let
   * through when the vector index did not find enough of them, however many
   * there are (the editor's button «Gründlicher suchen», `thorough` of
   * `search_knowledge`; ADR 0072). Without it, above the index's
   * `exactLimit` the result says `vector_incomplete` instead.
   */
  thorough?: boolean;
  /**
   * `false`: no second stage, the fused order stays (the editor's switch
   * `TAFLUX_EDITOR_SEARCH_RERANK=off`). Default: the index's reranker, if
   * it has one.
   */
  rerank?: boolean;
  /**
   * How much text comes with the hits (ADR 0131), in characters: `excerpt` for
   * each, and the whole text of the first one if it has at most `whole` and
   * its place is reliable. Absent: no text at all; who only needs to know
   * which sections fit does not pay for it.
   */
  texts?: { excerpt: number; whole: number };
  /**
   * What an agent needs to judge the hits as a whole (ADR 0134): the headings
   * above each hit (`under`), and which words were found nowhere
   * (`words_nowhere`).
   */
  context?: true;
  /**
   * The first sections of the word search and of the vector search, this many
   * of each, are among the hits and marked `start` (ADR 0134), also where the
   * two together put others first. They count into `limit`.
   */
  starts?: number;
}

export interface QueryHit {
  file: string;
  section_id: string;
  title: string;
  depth: number;
  summary: string;
  state: {
    classification: Classification;
    validity: Validity;
    trust: Trust;
    tier?: Tier;
  };
  score: number;
  /** With `context`: the headings above it, outermost first; absent when there is none. */
  under?: string[];
  /** With `starts`: one of the first of the word search or of the vector search. */
  start?: true;
  /** Characters of the whole text. */
  length: number;
  /**
   * With `texts`, at every hit without `body`: a part of the text. `match`: where the words of
   * the request stand; `start`: the beginning, because no word was found in
   * the text; `whole`: the text is no longer than an excerpt.
   */
  excerpt?: { from: "match" | "start" | "whole"; text: string };
  /** With `texts`, at the first hit at most: the whole text. */
  body?: string;
}

export interface QueryResult {
  hits: QueryHit[];
  /** With `context`: words of the request that stand in no section searched, in no form. */
  words_nowhere?: string[];
  trust_signal?: "weak_match";
  /**
   * With `only` or `paths`: the vector search did not compare the request
   * with every section they let through, and some that fit may be missing
   * (ADR 0072). The word search is complete. Asking again
   * with `thorough` all entries will be considered.
   * See QueryOptions.thorough.
   */
  vector_incomplete?: true;
}

/**
 * One directed edge in the derived graph: stored edges at their owner,
 * structural edges and mentions computed from the text. The headers are
 * authoritative; this table answers "what points at this note?" without
 * scanning them all — the far end of an edge stores nothing.
 */
export interface EdgeEntry {
  src_file: string;
  src_id: string;
  rel: string;
  dst_file: string;
  dst_id: string;
  /** `structure` | `text` | `stored`. */
  origin: string;
  /** For stored edges: `proposed` | `confirmed` | `removed`. */
  state?: string;
  /** For stored edges: the note, so the far end can show it. */
  note?: string;
  /**
   * An exception across bundles: its approval as `indexedApproval` stores
   * it (times and fingerprints, no persons; ADR 0047).
   */
  approval?: string;
}

/**
 * Where a section id currently lives. Resolves `taflux://bnd_…/sec-…` addresses to a
 * file without scanning the bundle.
 */
export interface SectionLocation {
  section_id: string;
  bundle_id?: string;
  file: string;
  title: string;
  validity: Validity;
  trust: Trust;
}

/** A section as the index holds it, for reading it by its address (`read_sections`). */
export interface StoredSection {
  file: string;
  section_id: string;
  title: string;
  depth: number;
  body: string;
  state: QueryHit["state"] & { type?: string };
}

/** A resolved neighbour, with enough state for the editor to render it. */
export interface EdgeHit {
  file: string;
  section_id: string;
  rel: string;
  origin: string;
  state?: string;
  /** Stored edges: why the two sections belong together. */
  note?: string;
  title?: string;
  validity?: Validity;
  trust?: Trust;
  /** True when the far section is not (yet) in the index. */
  dangling: boolean;
  /**
   * Stored edges with an approval block (ADR 0047): whether the exception
   * holds for the texts as they are now. Absent: no block (it holds).
   */
  exception?: ExceptionStatus;
}

/** What `meaningArms` keeps to, as `query` does. */
export interface MeaningArmsOptions {
  bundles: ReadableBundles;
  /** Only confirmed sections. */
  strict?: boolean;
  /** Every validity, not only current ones (the editor's view «All»). */
  anyValidity?: boolean;
  /** Only these sections (the editor's filters), before ranking. */
  only?: readonly { file: string; section_id: string }[];
  /** See QueryOptions.thorough. */
  thorough?: boolean;
}

/**
 * The two arms of a search, each in its own order, for the editor's mixed
 * list (docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4).
 * Never handed to an agent or a model: the server turns it into rows.
 */
export interface MeaningArms {
  /** The word search (BM25), best first. */
  fts: { file: string; section_id: string }[];
  /** The vector search, best first, with the cosine to the request. */
  vec: { file: string; section_id: string; cosine: number }[];
  /** See QueryResult.vector_incomplete. */
  incomplete?: true;
}

export interface IndexPort {
  upsert(entries: IndexEntry[]): Promise<void>;
  remove(keys: { file: string; section_id: string }[]): Promise<void>;
  query(q: string, opts: QueryOptions): Promise<QueryResult>;
  /**
   * The word search and the vector search of `query`, each on its own,
   * with the same conditions; no fusion, no reranker.
   */
  meaningArms?(q: string, opts: MeaningArmsOptions): Promise<MeaningArms>;
  /** Deterministic full rebuild from the git tree. */
  rebuild(all: IndexEntry[]): Promise<void>;

  /**
   * Replaces the edges whose source is one of `files`. Scoped by source file,
   * so re-indexing one note cannot drop another note's edges.
   */
  upsertEdges?(files: string[], edges: EdgeEntry[]): Promise<void>;

  /** Edges pointing at (file, section_id), for inward mentions. */
  backlinks?(file: string, sectionId: string): Promise<EdgeHit[]>;

  /** Edges leaving (file, section_id), resolved against the index. */
  outlinks?(file: string, sectionId: string): Promise<EdgeHit[]>;

  /**
   * These sections with their text, as far as this index holds them and they
   * lie in `bundles`; the others are missing, without a reason. Of every
   * validity: whoever names a section wants that one.
   */
  readSections?(
    sections: readonly { file: string; section_id: string }[],
    bundles: ReadableBundles,
  ): Promise<StoredSection[]>;

  /**
   * Where a section id lives now. Without it, the resolver reports references
   * as dangling rather than guessing. With `bundleId` (an address across
   * files carries it), only in that bundle, and only its partitions are read
   * (ADR 0074).
   */
  lookupSection?(sectionId: string, bundleId?: string): Promise<SectionLocation | undefined>;

  /**
   * The highest classification a text or a set of section ids touches.
   *
   * Unlike `query`, it includes superseded sections (a superseded
   * secret still makes the topic secret), so it must only run against the most
   * closed space. Reads only the index.
   */
  classify?(input: ClassifyInput): Promise<ClassifyMatch>;

  /**
   * Of these sections, those with an exception or contradiction this index
   * does not hold (ADR 0114), by `file#section_id`. Written by the index
   * service; empty in the most closed space.
   */
  precedenceNotHere?(
    sections: readonly { file: string; section_id: string }[],
  ): Promise<Map<string, PrecedenceNotHere>>;

  /**
   * The omission checker (M4b point 4): how many sections the request touches
   * that `admits` refuses. Runs against the most closed index, like
   * `classify`, and returns only a count: no ids, titles, ranks or scores.
   * The predicate keeps this layer unaware of trust spaces.
   *
   * Only sections of `readable` are counted. A number that included other
   * bundles would tell a person, question by question, which topics exist
   * in bundles she may not read (ADR 0009, point 8).
   *
   * `onlyUnconfirmed`: asked for each refused section, whether it only
   * lacks a confirmation; the answer then has `unconfirmed`.
   */
  countWithheld?(
    input: ClassifyInput,
    admits: (section: OmissionSubject) => boolean,
    readable: ReadableBundles,
    onlyUnconfirmed?: (section: OmissionSubject) => boolean,
  ): Promise<WithheldCount>;
}

/**
 * What an endpoint of a filtering space says at a rule whose exception or
 * contradiction it does not hold (ADR 0114). Without numbers (disclosure
 * level L1): that there may be something.
 */
export interface PrecedenceNotHere {
  has_exception?: number;
  contradicts?: number;
}

/**
 * What the omission checker passes to its predicate: only the axes a decision
 * depends on, never title or body.
 */
export interface OmissionSubject {
  classification?: string;
  classification_confirmed?: boolean;
  /** Derived trust. The `strict` mode axis. */
  trust?: string;
  /** See `IndexEntry.trust_admits_cloud`. */
  trust_admits_cloud?: boolean;
  validity?: string;
}

/**
 * The result of an omission check. `checked: false` (no embedder, no text, an
 * index error) is not the same as `withheld: 0`: zero claims completeness, a
 * check that did not run claims nothing.
 */
export interface WithheldCount {
  /** Touched sections the space refuses; meaningless unless `checked`. */
  withheld: number;
  /**
   * How many of `withheld` only lack a confirmation by a person; the others
   * are too confidential. Absent: not told apart, and then all of them
   * count as confidential.
   */
  unconfirmed?: number;
  checked: boolean;
}

export interface ClassifyInput {
  /** Free text — the user's opening request, typically. */
  text?: string;
  /** Explicit section ids, e.g. from a client that already holds references. */
  section_ids?: string[];
  /** Candidate pool for the text arm. */
  limit?: number;
}

export interface ClassifyMatch {
  /** The highest level touched, fail-closed "secret" when anything is unclear. */
  classification: Classification;
  /** How many indexed sections were considered. Never leaves the server. */
  matched: number;
  /** True when the answer was reached by falling closed rather than by a match. */
  fail_closed: boolean;
}

/**
 * The embedder boundary, so it can be swapped (Ollama → ONNX / Model2Vec)
 * without touching retrieval logic (§1). Its only network access is localhost.
 */
export interface EmbedderPort {
  /**
   * One vector per input text, in the same order.
   *
   * `kind` says what the text is. Instruction-aware models (Qwen3-Embedding)
   * need a task instruction in front of a search request and none in front
   * of a stored section; embedding a request like a section loses a few
   * points of recall and nothing else, so embedders that do not care may
   * ignore it. Absent means "document", which is what every caller before
   * this parameter meant.
   */
  embed(texts: string[], kind?: EmbedKind): Promise<number[][]>;
  /** The embedding dimensionality (e.g. 768 for nomic-embed-text). */
  readonly dimension: number;
  /**
   * Whether a prefix of the vector is itself a usable embedding
   * (Matryoshka representation learning, MRL). Only then may an index keep
   * a shortened vector for the coarse search; cutting a vector of a model
   * trained without MRL yields noise that still looks like a vector.
   */
  readonly truncatable?: boolean;
  /**
   * A stable name of model and input preparation. An index built with
   * another identity is rebuilt, not reused: two models of the same
   * dimension produce vectors that compare without error and mean nothing
   * to each other.
   */
  readonly identity?: string;
}

/** What a text handed to the embedder is: a search request or a section. */
export type EmbedKind = "query" | "document";

/**
 * Re-orders search candidates by reading query and text together (a
 * cross-encoder). Unlike the embedder, a reranker sees the full text of every
 * candidate at query time, which is why a remote one needs the space's
 * explicit consent (`reranker: external` in schema/trust-spaces.md).
 */
export interface RerankerPort {
  /**
   * One relevance score per document, in the order of `documents`; higher
   * is more relevant. Throws if the service fails; callers fall back to the
   * order they had.
   */
  rerank(query: string, documents: string[]): Promise<number[]>;
  /** Where the texts go: on this machine, or to a provider outside. */
  readonly location: "local" | "external";
}
