import type { EmbedderPort, IndexPort, QueryOptions, QueryResult } from "@taflux/knowledge-store";
import {
  type BundleMap,
  type Classification,
  type ClassifyInput,
  type FileSystemPort,
  mostClosedSpace,
  type ParsedDocument,
  parseDocument,
  parseTrustSpaces,
  REPO_CONFIG_PATH,
  type ReadableBundles,
  type Ref,
  spaceAllowsExternalReranker,
  spaceForClassification,
  TRUST_SPACES_PATH,
  type TrustSpace,
  type TrustSpacePolicy,
} from "@taflux/knowledge-store";
import {
  DEFAULT_RERANK_FTS_TOP,
  DEFAULT_RERANK_MAX_CHARS,
  DEFAULT_RERANK_VEC_TOP,
  DEFAULT_RERANK_WHEN,
  type FtsSettings,
  HashingEmbedder,
  HttpReranker,
  LlamaServerEmbedder,
  normalizeFts,
  OllamaEmbedder,
  RERANK_WHEN_VALUES,
  type RerankSettings,
  type RerankWhen,
} from "@taflux/retrieval";
import { DEFAULT_MEANING_LAYOUT, type MeaningLayout } from "./find-sections.js";
import { assertLocalAddress, embedLocation, externalEmbedderRefusal } from "./model-access.js";
import { isKnowledgeFile } from "./notes.js";

/**
 * Search and the derived index: `search_knowledge`, the embedder and
 * vector settings, the section locator, and `classify`.
 */

export async function searchKnowledgeOp(
  index: IndexPort,
  query: string,
  mode: "permissive" | "strict",
  limit: number,
  /** What the asking principal may read (`readableBundlesFor`). */
  bundles: ReadableBundles,
  /**
   * Only these folders (`folders` of `search_knowledge`, ADR 0072), and
   * whether to compare every section in them (`thorough`).
   */
  narrow: { folders?: readonly string[]; thorough?: boolean },
  /** How much text comes with the hits (ADR 0131). */
  texts: NonNullable<QueryOptions["texts"]>,
  /** See QueryOptions.starts. */
  starts = 0,
): Promise<QueryResult> {
  return index.query(query, {
    bundles,
    mode,
    limit,
    texts,
    context: true,
    ...(starts > 0 ? { starts } : {}),
    ...(narrow.folders ? { paths: folderPrefixes(narrow.folders) } : {}),
    ...(narrow.thorough ? { thorough: true } : {}),
  });
}

/**
 * The folders an agent named, as path prefixes for the index: without
 * leading or trailing slashes, each followed by one `/`, so `brand` does
 * not take in `brandschutz/`. Duplicates dropped. A folder that does not
 * exist or that the person may not read simply finds nothing: the index
 * keeps to the readable bundles first, and the answer looks the same in
 * both cases, so it says nothing about a folder she may not read.
 */
export function folderPrefixes(folders: readonly string[]): string[] {
  return [...new Set(folders.map((f) => `${f.trim().replace(/^\/+|\/+$/g, "")}/`))];
}

/**
 * Resolves `taflux://bnd_…/sec-…` to the file holding it, by one scan of the tree. An
 * edge stores no path (ADR 0068, point 7), so whoever needs one asks the tree.
 */
export async function sectionLocator(
  fs: FileSystemPort,
  bundles: BundleMap,
  pending?: ReadonlyMap<string, string>,
  /** How a text is parsed; the index service passes its pass's cache. */
  parse: (rel: string, text: string) => ParsedDocument = (_rel, text) => parseDocument(text),
): Promise<(ref: Ref) => string | undefined> {
  const where = new Map<string, string>();
  const files = new Set(await fs.listFiles("."));
  for (const p of pending?.keys() ?? []) files.add(p);
  for (const rel of files) {
    if (!isKnowledgeFile(rel)) continue;
    const text = pending?.get(rel) ?? (await fs.readFile(rel));
    if (text === null) continue;
    const bundle = bundles.bundleOf(rel);
    if (!bundle) continue;
    for (const s of parse(rel, text).sections) {
      if (s.id) where.set(`${bundle.bundle_id}:${s.id}`, rel);
    }
  }
  return (ref) => ref.file || (ref.bundleId ? where.get(`${ref.bundleId}:${ref.sectionId}`) : undefined);
}

// Only the index service writes an index
// (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-23ede69);
// the write paths announce the commit, nothing more (git-adapter
// `onCommit`).

/**
 * The embedder this process is configured for (`TAFLUX_EMBEDDER`):
 *
 *  - `ollama` (default, also when unset): nomic-embed-text via OLLAMA_HOST.
 *  - `llama`: an OpenAI-compatible embeddings endpoint, written for
 *    llama-server with Qwen3-Embedding behind the model bridge. Needs
 *    TAFLUX_EMBED_URL (full endpoint), TAFLUX_EMBED_DIMENSION; optional
 *    TAFLUX_EMBED_MODEL, TAFLUX_EMBED_TRUNCATABLE=true (model trained for
 *    shortened vectors, MRL), TAFLUX_EMBED_QUERY_INSTRUCTION,
 *    TAFLUX_EMBED_API_KEY (sent as bearer token; llama-server `--api-key`).
 *  - `hashing`: deterministic, offline, not semantic (tests).
 *
 * `TAFLUX_EMBED_LOCATION` says where the model stands (ADR 0120): `local`
 * (default) refuses an address on the internet; `external`, only with
 * `llama`, asks `consent` before every request.
 *
 * Any other value throws: with two real embedders a typo would otherwise
 * pick the wrong model and
 * fill the index with vectors nobody asked for.
 */
export function buildEmbedder(
  env: NodeJS.ProcessEnv = process.env,
  /** Where schema/trust-spaces.md is read; without it, nothing goes to a provider. */
  consent?: Pick<FileSystemPort, "readFile">,
): EmbedderPort {
  const kind = env.TAFLUX_EMBEDDER ?? "ollama";
  const location = embedLocation(env);
  if (kind === "hashing") return new HashingEmbedder(256);
  if (location === "external" && kind !== "llama") {
    throw new Error("TAFLUX_EMBED_LOCATION=external needs TAFLUX_EMBEDDER=llama. Refusing to start.");
  }
  if (kind === "ollama") {
    const host = env.OLLAMA_HOST;
    if (host) assertLocalAddress("OLLAMA_HOST", host, EXTERNAL_EMBEDDER);
    return new OllamaEmbedder(host ? { host } : {});
  }
  if (kind === "llama") {
    const url = required(env, "TAFLUX_EMBED_URL", "TAFLUX_EMBEDDER=llama");
    const dimension = positiveInt(
      required(env, "TAFLUX_EMBED_DIMENSION", "TAFLUX_EMBEDDER=llama"),
      "TAFLUX_EMBED_DIMENSION",
    );
    if (location === "local") assertLocalAddress("TAFLUX_EMBED_URL", url, EXTERNAL_EMBEDDER);
    const instruction = env.TAFLUX_EMBED_QUERY_INSTRUCTION;
    const apiKey = env.TAFLUX_EMBED_API_KEY;
    return new LlamaServerEmbedder({
      url,
      model: env.TAFLUX_EMBED_MODEL ?? "qwen3-embedding-4b",
      dimension,
      truncatable: flag(env, "TAFLUX_EMBED_TRUNCATABLE"),
      ...(instruction !== undefined ? { queryInstruction: instruction } : {}),
      ...(apiKey ? { apiKey } : {}),
      ...(location === "external" ? { beforeRequest: () => assertConsent(consent) } : {}),
    });
  }
  throw new Error(`Unknown TAFLUX_EMBEDDER "${kind}" — use "ollama" (default), "llama" or "hashing"`);
}

const EXTERNAL_EMBEDDER = "TAFLUX_EMBED_LOCATION=external and `embedder: external` in schema/trust-spaces.md";

async function assertConsent(fs: Pick<FileSystemPort, "readFile"> | undefined): Promise<void> {
  const refusal = await externalEmbedderRefusal(fs ?? { readFile: async () => null });
  if (refusal) throw new Error(refusal);
}

/** The vector layout of every index this process builds. */
export interface VectorTuning {
  /** TAFLUX_VECTOR_COARSE_DIMENSION: shortened search vector (MRL). */
  coarseDimension?: number;
  /** TAFLUX_VECTOR_OVERSAMPLE: coarse candidates per wanted one. */
  oversample?: number;
  /**
   * TAFLUX_VECTOR_MAX_SCAN_TUPLES: how many sections the vector index reads
   * at most in a search narrowed to some sections or folders (ADR 0072).
   */
  maxScanTuples?: number;
  /**
   * TAFLUX_VECTOR_EXACT_LIMIT: up to how many sections a narrowed search
   * compares one by one when the index found too few (ADR 0072).
   */
  exactLimit?: number;
  /**
   * TAFLUX_FTS_STOPWORDS, TAFLUX_FTS_STEMMER, TAFLUX_FTS_EXTRA_STOPWORDS:
   * how the word search splits words (FtsSettings). Every index of one
   * deployment must get the same, or the endpoints refuse the indexer's
   * databases as built for another layout.
   */
  fts?: FtsSettings;
}

/**
 * Applies to the own index AND to the auxiliary in-memory indexes of other
 * spaces: they hold the same vectors, and in the auxiliary ones memory is
 * what the shortening saves.
 */
export function configuredVectorTuning(env: NodeJS.ProcessEnv = process.env): VectorTuning {
  const out: VectorTuning = {};
  const coarse = env.TAFLUX_VECTOR_COARSE_DIMENSION;
  if (coarse !== undefined && coarse !== "") {
    out.coarseDimension = positiveInt(coarse, "TAFLUX_VECTOR_COARSE_DIMENSION");
  }
  const over = env.TAFLUX_VECTOR_OVERSAMPLE;
  if (over !== undefined && over !== "") {
    out.oversample = positiveInt(over, "TAFLUX_VECTOR_OVERSAMPLE");
  }
  const scan = env.TAFLUX_VECTOR_MAX_SCAN_TUPLES;
  if (scan !== undefined && scan !== "") {
    out.maxScanTuples = positiveInt(scan, "TAFLUX_VECTOR_MAX_SCAN_TUPLES");
  }
  const exact = env.TAFLUX_VECTOR_EXACT_LIMIT;
  if (exact !== undefined && exact !== "") {
    out.exactLimit = positiveInt(exact, "TAFLUX_VECTOR_EXACT_LIMIT");
  }
  const fts = configuredFts(env);
  if (fts) out.fts = fts;
  return out;
}

/**
 * The word search's settings from the environment
 * (docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4, §8.3c):
 * comma lists; unset, empty or `none`: every word counts. An unknown
 * language stops the start (normalizeFts).
 */
export function configuredFts(env: NodeJS.ProcessEnv = process.env): FtsSettings | undefined {
  const list = (name: string): string[] => {
    const v = (env[name] ?? "").trim();
    if (v === "" || v.toLowerCase() === "none") return [];
    return v
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  };
  const stemmer = (env.TAFLUX_FTS_STEMMER ?? "").trim();
  try {
    return normalizeFts({
      stopwords: list("TAFLUX_FTS_STOPWORDS"),
      ...(stemmer && stemmer.toLowerCase() !== "none" ? { stemmer } : {}),
      extraStopwords: list("TAFLUX_FTS_EXTRA_STOPWORDS"),
    });
  } catch (err) {
    throw new Error(`TAFLUX_FTS_STOPWORDS / TAFLUX_FTS_STEMMER: ${(err as Error).message}`);
  }
}

/**
 * The reranker for the search of an endpoint serving `space`, or none
 * (`TAFLUX_RERANKER` unset or `none`).
 *
 *  - `local`: a service on this machine, e.g. llama-server `--reranking`
 *    behind the model bridge.
 *  - `external`: a provider outside (Cohere-format API). Refused unless the space says
 *    `reranker: external` in schema/trust-spaces.md — the reranker reads
 *    the full text of every candidate.
 *
 * Both need TAFLUX_RERANK_URL (full endpoint); optional TAFLUX_RERANK_MODEL
 * (default qwen3-reranker-4b, ADR 0045), TAFLUX_RERANK_FTS_TOP (default 3) and
 * TAFLUX_RERANK_VEC_TOP (default 5) for the head it reads,
 * TAFLUX_RERANK_WHEN (`always`, `different-hits` default,
 * `different-order`), TAFLUX_RERANK_MAX_CHARS (default 4000),
 * TAFLUX_RERANK_API_KEY (bearer token — the provider's key, or the key of
 * the local llama-server, `--api-key`). See ADR 0041.
 *
 * `local` and `external` are the operator's declaration. A "local" address
 * that leads to the internet is refused (ADR 0120). In Compose, the internal
 * network keeps it local besides: the taflux containers have no route
 * outside, and the only way to the models is the bridge to this machine.
 */
export function rerankSettingsFor(
  space: TrustSpace | undefined,
  env: NodeJS.ProcessEnv = process.env,
): RerankSettings | undefined {
  const kind = env.TAFLUX_RERANKER ?? "none";
  if (kind === "none" || kind === "") return undefined;
  if (kind !== "local" && kind !== "external") {
    throw new Error(`Unknown TAFLUX_RERANKER "${kind}" — use "none" (default), "local" or "external"`);
  }
  // Fail-closed: no space known, or no explicit consent, means no external
  // reranker. Checked here, before any search, rather than inside the
  // reranker, so a refused configuration never sends a single text.
  if (kind === "external" && !spaceAllowsExternalReranker(space)) {
    throw new Error(
      `TAFLUX_RERANKER=external is not allowed for trust space "${space?.name ?? "(none)"}": ` +
        "set `reranker: external` for that space in schema/trust-spaces.md, or use a local reranker",
    );
  }
  const url = required(env, "TAFLUX_RERANK_URL", `TAFLUX_RERANKER=${kind}`);
  if (kind === "local") assertLocalAddress("TAFLUX_RERANK_URL", url, "TAFLUX_RERANKER=external");
  const apiKey = env.TAFLUX_RERANK_API_KEY;
  const reranker = new HttpReranker({
    url,
    model: env.TAFLUX_RERANK_MODEL ?? "qwen3-reranker-4b",
    location: kind,
    ...(apiKey ? { apiKey } : {}),
  });
  const ftsTop = env.TAFLUX_RERANK_FTS_TOP;
  const vecTop = env.TAFLUX_RERANK_VEC_TOP;
  const maxChars = env.TAFLUX_RERANK_MAX_CHARS;
  return {
    reranker,
    ftsTop: ftsTop ? positiveInt(ftsTop, "TAFLUX_RERANK_FTS_TOP") : DEFAULT_RERANK_FTS_TOP,
    vecTop: vecTop ? positiveInt(vecTop, "TAFLUX_RERANK_VEC_TOP") : DEFAULT_RERANK_VEC_TOP,
    when: rerankWhen(env),
    maxChars: maxChars ? positiveInt(maxChars, "TAFLUX_RERANK_MAX_CHARS") : DEFAULT_RERANK_MAX_CHARS,
    // A failing reranker keeps the fused order; the operator learns it here.
    onError: (err) =>
      console.error(`[taflux] reranker failed, search kept its order: ${(err as Error).message ?? String(err)}`),
  };
}

function rerankWhen(env: NodeJS.ProcessEnv): RerankWhen {
  const v = env.TAFLUX_RERANK_WHEN;
  if (v === undefined || v === "") return DEFAULT_RERANK_WHEN;
  if (!(RERANK_WHEN_VALUES as readonly string[]).includes(v)) {
    throw new Error(`Unknown TAFLUX_RERANK_WHEN "${v}" — use ${RERANK_WHEN_VALUES.map((w) => `"${w}"`).join(", ")}`);
  }
  return v as RerankWhen;
}

/**
 * Whether the editor's search ranked by meaning uses the reranker
 * (`TAFLUX_EDITOR_SEARCH_RERANK`, `off` by default, or `on`). Only
 * `find_sections` with `ranking: "meaning"` reads it; agents' searches keep
 * the reranker as configured. Off by default: the test
 * searches showed little gain for a person scanning the list, at 1–2 s per
 * search with the 4B (docs/adr/0045-reranker-4b-nur-fuer-agenten.md).
 * Unknown values stop the server (fail closed: a typo must not switch it).
 */
export function editorSearchRerank(env: NodeJS.ProcessEnv = process.env): boolean {
  const v = (env.TAFLUX_EDITOR_SEARCH_RERANK ?? "").toLowerCase();
  if (v === "on") return true;
  if (v === "" || v === "off") return false;
  throw new Error(
    `Unknown TAFLUX_EDITOR_SEARCH_RERANK "${env.TAFLUX_EDITOR_SEARCH_RERANK}" — use "off" (default) or "on"`,
  );
}

/**
 * How the editor's mixed list is cut (TAFLUX_MEANING_FETCH, _SHOWN,
 * _MIN_COSINE; docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4).
 * Fail closed: a value that is not a number in range stops the start, so a
 * typo cannot silently show every section by meaning.
 */
export function meaningLayout(env: NodeJS.ProcessEnv = process.env): MeaningLayout {
  const num = (name: string, fallback: number, ok: (n: number) => boolean, what: string): number => {
    const v = (env[name] ?? "").trim();
    if (v === "") return fallback;
    const n = Number(v);
    if (!Number.isFinite(n) || !ok(n)) throw new Error(`${name} "${v}" — use ${what}`);
    return n;
  };
  const int = (n: number): boolean => Number.isInteger(n) && n >= 1 && n <= 50;
  const fetch = num("TAFLUX_MEANING_FETCH", DEFAULT_MEANING_LAYOUT.fetch, int, "a whole number from 1 to 50");
  const shown = num(
    "TAFLUX_MEANING_SHOWN",
    DEFAULT_MEANING_LAYOUT.shown,
    (n) => int(n) && n <= fetch,
    `a whole number from 1 to TAFLUX_MEANING_FETCH (${fetch})`,
  );
  const minCosine = num(
    "TAFLUX_MEANING_MIN_COSINE",
    DEFAULT_MEANING_LAYOUT.minCosine,
    (n) => n >= -1 && n <= 1,
    "a number from -1 to 1, e.g. 0.35",
  );
  return { fetch, shown, minCosine };
}

function required(env: NodeJS.ProcessEnv, key: string, because: string): string {
  const v = env[key];
  if (v === undefined || v === "") throw new Error(`${because} needs ${key}`);
  return v;
}

function positiveInt(value: string, key: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) {
    throw new Error(`${key} must be a positive integer, got "${value}"`);
  }
  return n;
}

/** `true`/`1`/`yes` is on; anything else, including absent, is off. */
function flag(env: NodeJS.ProcessEnv, key: string): boolean {
  const v = (env[key] ?? "").toLowerCase();
  return v === "true" || v === "1" || v === "yes";
}

// Every endpoint opens its own space's PostgreSQL database read-only, and
// the index service fills it (`indexer/wiring.ts`).

/** The curated space policy; the default policy if the file is missing. */
export async function loadTrustSpaces(fs: FileSystemPort): Promise<TrustSpacePolicy> {
  return parseTrustSpaces(await fs.readFile(TRUST_SPACES_PATH));
}

// «Neu einlesen» is a full pass of the index service
// (`Indexer.sync({ full: true })`), which reads the committed state.

export interface ClassifyResult {
  classification: Classification;
  space: string;
  /** True when the answer was reached by falling closed, not by a match. */
  fail_closed: boolean;
}

/**
 * `classify` (§Der classify-Endpunkt): the classification a request touches
 * and the space that follows from it. Fail-closed throughout: any error yields
 * the most closed space. Uses only the index and the policy, so other gates
 * can call it too.
 */
export async function classifyOp(
  index: IndexPort,
  policy: TrustSpacePolicy,
  input: ClassifyInput,
): Promise<ClassifyResult> {
  const closed = mostClosedSpace(policy);
  const failClosed: ClassifyResult = {
    classification: "secret",
    space: closed.name,
    fail_closed: true,
  };
  if (!index.classify) return failClosed;
  let match: Awaited<ReturnType<NonNullable<typeof index.classify>>>;
  try {
    match = await index.classify(input);
  } catch {
    return failClosed;
  }
  const space = match.fail_closed ? closed : spaceForClassification(policy, match.classification);
  return {
    classification: match.classification,
    space: space.name,
    fail_closed: match.fail_closed,
  };
}

/**
 * What a change to a path asks of the index service (ADR 0033, 0034;
 * `bundle`: ADR 0055), finer than
 * `changesStructure`:
 *  - `full`: read everything again (trust spaces, and every file under
 *    `schema/` not named below, to be safe);
 *  - `bundle`: a bundle manifest (`.taflux.yaml`). The pass for that bundle:
 *    its notes and the edges of other notes pointing into it (`full` would
 *    take 631 s at 100 000 notes, also for a new bundle in an empty
 *    folder);
 *  - `meta`: the vocabulary, roles and repo settings. No row of the search
 *    index (`docs`, `edges`) or of the directory (`catalog.*`) depends on
 *    them; only the copy of these files for an endpoint without the folder
 *    (`meta_files`) is written again;
 *  - `none`: anything else (a note: read as a change of that note).
 * The consistency check (ADR 0027) holds the search index and the directory
 * equal to what a full pass would write; a dependency missed here shows
 * there.
 */
export function structureEffect(path: string): "full" | "bundle" | "meta" | "none" {
  if (path === "schema/vocabulary.md" || path === "schema/roles.md" || path === REPO_CONFIG_PATH) {
    return "meta";
  }
  if (!changesStructure(path)) return "none";
  return !path.startsWith("schema/") && MANIFEST_PATH_RE.test(path) ? "bundle" : "full";
}

const MANIFEST_PATH_RE = /(^|\/)\.taflux\.yaml$/;

/**
 * Paths whose change can reach beyond their own file (schema, bundle
 * manifests, trust spaces). What each asks of the index service:
 * `structureEffect`.
 */
export function changesStructure(path: string): boolean {
  return path.startsWith("schema/") || MANIFEST_PATH_RE.test(path) || path === TRUST_SPACES_PATH;
}
