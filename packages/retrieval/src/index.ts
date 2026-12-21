export {
  type BundleCheck,
  CATALOG_LAYOUT,
  CATALOG_READER_RIGHTS_SQL,
  CATALOG_REPO_MAIN,
  CATALOG_SCHEMA_SQL,
  CATALOG_WORDS_SQL,
  type CatalogChange,
  type CatalogContradictionRow,
  type CatalogEdgeRow,
  type CatalogFind,
  type CatalogFindRow,
  type CatalogFullWrite,
  type CatalogIncomingRow,
  type CatalogLink,
  type CatalogNote,
  type CatalogOverview,
  type CatalogSection,
  type CatalogSectionRow,
  type CatalogTerm,
  foldWord,
  PostgresCatalog,
} from "./catalog.js";
export { EDGE_CACHE_FORMAT, EdgeCache, type EdgeCacheKey, type EdgeCacheRow } from "./edge-cache.js";
export {
  DEFAULT_QUERY_INSTRUCTION,
  HashingEmbedder,
  LlamaServerEmbedder,
  type LlamaServerEmbedderOptions,
  OllamaEmbedder,
} from "./embedder.js";
export { CachingEmbedder } from "./embedding-cache.js";
export {
  edgesForNote,
  entriesForNote,
  resolveEdges,
  type UnresolvedEdge,
  unresolvedEdgesForNote,
} from "./entries.js";
export {
  EMBEDDING_PREP_VERSION,
  FTS_LANGUAGES,
  type FtsSettings,
  type FullWrite,
  IndexNotReadyError,
  type NoteRows,
  normalizeFts,
  PostgresVecIndex,
  type PostgresVecIndexOptions,
  type QueryExplain,
  type QueryExplainCandidate,
  readersKeyOf,
  sectionEmbeddingInput,
} from "./postgres-index.js";
export {
  DEFAULT_RERANK_FTS_TOP,
  DEFAULT_RERANK_MAX_CHARS,
  DEFAULT_RERANK_VEC_TOP,
  DEFAULT_RERANK_WHEN,
  HttpReranker,
  type HttpRerankerOptions,
  RERANK_WHEN_VALUES,
  type RerankArms,
  type RerankObservation,
  type RerankSettings,
  type RerankWhen,
  rerankHead,
  rerankWanted,
} from "./reranker.js";
export {
  fuseAndRank,
  type RankedList,
  RRF_K,
  reciprocalRankFusion,
} from "./rrf.js";
export {
  coarseOf,
  cosine,
  DEFAULT_OVERSAMPLE,
  normalize,
  rescore,
  type VectorLayout,
  vectorLayout,
} from "./vectors.js";
