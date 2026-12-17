export {
  PostgresVecIndex,
  IndexNotReadyError,
  sectionEmbeddingInput,
  readersKeyOf,
  EMBEDDING_PREP_VERSION,
  type PostgresVecIndexOptions,
  type NoteRows,
  type FullWrite,
  type QueryExplain,
  type FtsSettings,
  FTS_LANGUAGES,
  normalizeFts,
  type QueryExplainCandidate,
} from "./postgres-index.js";
export { CachingEmbedder } from "./embedding-cache.js";
export {
  PostgresCatalog,
  CATALOG_SCHEMA_SQL,
  CATALOG_READER_RIGHTS_SQL,
  CATALOG_REPO_MAIN,
  CATALOG_LAYOUT,
  type CatalogNote,
  type BundleCheck,
  type CatalogSection,
  type CatalogLink,
  type CatalogTerm,
  type CatalogChange,
  type CatalogFullWrite,
  type CatalogSectionRow,
  type CatalogFind,
  type CatalogFindRow,
  type CatalogEdgeRow,
  type CatalogContradictionRow,
  type CatalogOverview,
  type CatalogIncomingRow,
  CATALOG_WORDS_SQL,
  foldWord,
} from "./catalog.js";
export {
  OllamaEmbedder,
  HashingEmbedder,
  LlamaServerEmbedder,
  DEFAULT_QUERY_INSTRUCTION,
  type LlamaServerEmbedderOptions,
} from "./embedder.js";
export {
  HttpReranker,
  rerankHead,
  rerankWanted,
  RERANK_WHEN_VALUES,
  DEFAULT_RERANK_FTS_TOP,
  DEFAULT_RERANK_VEC_TOP,
  DEFAULT_RERANK_WHEN,
  DEFAULT_RERANK_MAX_CHARS,
  type HttpRerankerOptions,
  type RerankArms,
  type RerankObservation,
  type RerankSettings,
  type RerankWhen,
} from "./reranker.js";
export {
  normalize,
  coarseOf,
  cosine,
  rescore,
  vectorLayout,
  DEFAULT_OVERSAMPLE,
  type VectorLayout,
} from "./vectors.js";
export {
  reciprocalRankFusion,
  fuseAndRank,
  RRF_K,
  type RankedList,
} from "./rrf.js";
export {
  entriesForNote,
  edgesForNote,
  unresolvedEdgesForNote,
  resolveEdges,
  type UnresolvedEdge,
} from "./entries.js";
export { EdgeCache, EDGE_CACHE_FORMAT, type EdgeCacheKey, type EdgeCacheRow } from "./edge-cache.js";
