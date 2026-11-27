import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";

import pg from "pg";
import { describe, it, beforeAll, afterAll } from "vitest";

import {
  parseTrustSpaces,
  mostClosedSpace,
  readableBundlesFor,
  TRUST_SPACES_PATH,
  type ReadableBundles,
} from "@taflux/knowledge-store";
import {
  PostgresVecIndex,
  type QueryExplain,
  type QueryExplainCandidate,
} from "@taflux/retrieval";
import { TEST_TEMPLATE_DB, testPgUrl, testPgUrlFor } from "@taflux/retrieval/testing";

import { generateDemo } from "../../src/demo/generate.js";
import { grossScenario } from "../../src/demo/fixture-gross.js";
import { BundleFileSystem } from "../../src/fs-adapter.js";
import { loadBundleMap } from "../../src/bundle-registry.js";
import { SystemGit } from "../../src/git-adapter.js";
import { NullAuditLog } from "../../src/audit.js";
import { Indexer } from "../../src/indexer/indexer.js";
import {
  buildEmbedder,
  configuredFts,
  configuredVectorTuning,
  rerankSettingsFor,
} from "../../src/operations/search-index.js";
import { QUERIES, isExpected, type QualityQuery } from "./queries.js";

/**
 * The test searches (`pnpm --filter @taflux/mcp-server test:search-quality`;
 * docs/entwurf/demo-ausbau.md#tfx-2e9b7f0, point 6). They measure the
 * numbers for the lower bound of hits by meaning
 * (docs/entwurf/suche-nach-bedeutung-im-editor.md#tfx-a866f80): with the
 * reranker the bound on its score, without it K and the rule for the
 * largest gap of the cosine values.
 *
 * WHAT it does: builds the large demo into a folder under /tmp, reads it
 * with the real models (embedding and reranker on the machine, as in
 * INSTALL.md) into a database of its own, `taflux_quality`, on the server
 * of TAFLUX_TEST_PG_URL, and asks each request of `queries.ts` twice:
 * without the reranker and with it reading every time (decided 2026-11-26:
 * the bound needs its score also where the operator's setting would not
 * have asked; a column says whether it would have).
 *
 * The database stays between runs (decided 2026-11-26): it holds the
 * vectors already computed (`CachingEmbedder`), so a second run does not
 * ask the model for 526 sections again. TAFLUX_QUALITY_FRESH=1 drops it.
 * The demo database and `taflux_test` are never touched.
 *
 * Not red or green yet, on purpose (decided 2026-11-24): it prints a table
 * to the terminal and writes the same table, with the details per request,
 * to /tmp/suchqualitaet.md. Not part of `pnpm test` (real models, minutes).
 */

/**
 * `taflux_quality`, or with the word search's stopwords or stemmer set
 * (TAFLUX_FTS_STOPWORDS, TAFLUX_FTS_STEMMER) a database of its own per
 * setting: switching between them then rebuilds nothing, and each keeps
 * its vectors. TAFLUX_FTS_EXTRA_STOPWORDS acts on the request only.
 */
function dbName(): string {
  const fts = configuredFts(process.env);
  const key = fts?.stopwords || fts?.stemmer
    ? JSON.stringify({ s: fts.stopwords ?? [], t: fts.stemmer ?? "" })
    : "";
  return key ? `taflux_quality_fts_${createHash("sha1").update(key).digest("hex").slice(0, 8)}` : "taflux_quality";
}
const DB_NAME = dbName();
/**
 * Fixed `/tmp`, not `os.tmpdir()`: on macOS that is a folder under
 * /var/folders, and the table was not where TEST.md says (2026-11-26).
 */
const TMP = "/tmp";
const OUT_FILE = join(TMP, "suchqualitaet.md");
/** Candidates shown per request in the details, and the K for the gap. */
const DETAIL_TOP = 10;
const GAP_K = 10;

/**
 * The model settings: the operator's environment where set, otherwise the
 * values of INSTALL.md (models on this machine, 2560 numbers, shortened
 * search vector of 256). Without the key the models answer 401.
 */
function modelEnv(): NodeJS.ProcessEnv {
  const key = process.env["TAFLUX_MODEL_API_KEY"] ?? process.env["TAFLUX_EMBED_API_KEY"];
  if (!key) {
    throw new Error(
      "TAFLUX_MODEL_API_KEY is not set. On the Mac: " +
        "export TAFLUX_MODEL_API_KEY=$(cat ~/models/qwen3/api-keys.txt)",
    );
  }
  const d = (name: string, value: string): string => process.env[name] || value;
  return {
    TAFLUX_EMBEDDER: "llama",
    TAFLUX_EMBED_URL: d("TAFLUX_EMBED_URL", "http://127.0.0.1:8081/v1/embeddings"),
    TAFLUX_EMBED_MODEL: d("TAFLUX_EMBED_MODEL", "qwen3-embedding-4b"),
    TAFLUX_EMBED_DIMENSION: d("TAFLUX_EMBED_DIMENSION", "2560"),
    TAFLUX_EMBED_TRUNCATABLE: d("TAFLUX_EMBED_TRUNCATABLE", "true"),
    TAFLUX_VECTOR_COARSE_DIMENSION: d("TAFLUX_VECTOR_COARSE_DIMENSION", "256"),
    TAFLUX_EMBED_API_KEY: key,
    ...(process.env["TAFLUX_EMBED_QUERY_INSTRUCTION"] !== undefined
      ? { TAFLUX_EMBED_QUERY_INSTRUCTION: process.env["TAFLUX_EMBED_QUERY_INSTRUCTION"] }
      : {}),
    TAFLUX_RERANKER: "local",
    TAFLUX_RERANK_URL: d("TAFLUX_RERANK_URL", "http://127.0.0.1:8082/v1/rerank"),
    TAFLUX_RERANK_MODEL: d("TAFLUX_RERANK_MODEL", "qwen3-reranker-4b"),
    TAFLUX_RERANK_API_KEY: key,
    TAFLUX_RERANK_FTS_TOP: d("TAFLUX_RERANK_FTS_TOP", "3"),
    TAFLUX_RERANK_VEC_TOP: d("TAFLUX_RERANK_VEC_TOP", "5"),
    TAFLUX_RERANK_WHEN: d("TAFLUX_RERANK_WHEN", "different-hits"),
    ...Object.fromEntries(
      ["TAFLUX_FTS_STOPWORDS", "TAFLUX_FTS_STEMMER", "TAFLUX_FTS_EXTRA_STOPWORDS"]
        .filter((k) => process.env[k] !== undefined)
        .map((k) => [k, process.env[k]!]),
    ),
  };
}

/**
 * Creates `taflux_quality` as a copy of the tests' template (the three
 * extensions already in it), unless it is there. Not an empty database
 * whose extensions the index creates: the index service opens its index
 * and its vector cache on the same database at once, and two
 * `CREATE EXTENSION` at the same time fail with «duplicate key» (seen
 * 2026-11-26).
 */
async function prepareDatabase(fresh: boolean): Promise<string> {
  const admin = testPgUrl();
  const c = new pg.Client({ connectionString: admin });
  await c.connect();
  try {
    if (fresh) await c.query(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    const got = await c.query("SELECT 1 FROM pg_database WHERE datname = $1", [DB_NAME]);
    if (got.rowCount === 0) {
      await c.query(`CREATE DATABASE ${DB_NAME} TEMPLATE ${TEST_TEMPLATE_DB}`);
    }
  } finally {
    await c.end();
  }
  return testPgUrlFor(DB_NAME, admin);
}

/**
 * One request asked once: the place of the best expected section, its
 * values and those of the best wrong section.
 */
interface Measured {
  explain: QueryExplain;
  /** Place of the best expected section, from 1; undefined: not found. */
  rank?: number;
  /** Highest values among the expected sections. */
  expCosine?: number;
  expRerank?: number;
  /** Highest values among all other sections. */
  wrongCosine?: number;
  wrongRerank?: number;
  /** Places of the sections to watch (`watch`), in the same order. */
  watched: (number | undefined)[];
}

function measure(q: QualityQuery, explain: QueryExplain): Measured {
  const max = (xs: (number | undefined)[]): number | undefined => {
    const v = xs.filter((x): x is number => x !== undefined);
    return v.length ? Math.max(...v) : undefined;
  };
  const exp = explain.candidates.filter((c) => isExpected(q.expected, c));
  const wrong = explain.candidates.filter((c) => !isExpected(q.expected, c));
  const at = explain.candidates.findIndex((c) => isExpected(q.expected, c));
  return {
    explain,
    ...(at >= 0 ? { rank: at + 1 } : {}),
    ...(max(exp.map((c) => c.cosine)) !== undefined ? { expCosine: max(exp.map((c) => c.cosine))! } : {}),
    ...(max(exp.map((c) => c.rerank)) !== undefined ? { expRerank: max(exp.map((c) => c.rerank))! } : {}),
    ...(max(wrong.map((c) => c.cosine)) !== undefined ? { wrongCosine: max(wrong.map((c) => c.cosine))! } : {}),
    ...(max(wrong.map((c) => c.rerank)) !== undefined ? { wrongRerank: max(wrong.map((c) => c.rerank))! } : {}),
    watched: (q.watch ?? []).map((w) => {
      const i = explain.candidates.findIndex((c) => isExpected([w], c));
      return i >= 0 ? i + 1 : undefined;
    }),
  };
}

/**
 * The largest gap between neighbouring cosine values among the first K of
 * the vector arm (the «Knick» of §8.3, point 3): cut after place `after`.
 */
function largestGap(c: readonly QueryExplainCandidate[], k: number): { after: number; gap: number } | undefined {
  const v = c
    .map((x) => x.cosine)
    .filter((x): x is number => x !== undefined)
    .sort((a, b) => b - a)
    .slice(0, k);
  let best: { after: number; gap: number } | undefined;
  for (let i = 1; i < v.length; i++) {
    const gap = v[i - 1]! - v[i]!;
    if (!best || gap > best.gap) best = { after: i, gap };
  }
  return best;
}

const fmt = (v: number | undefined): string =>
  v === undefined ? "–" : Math.abs(v) >= 0.01 || v === 0 ? v.toFixed(3) : v.toExponential(1);
const diff = (a: number | undefined, b: number | undefined): string =>
  a === undefined || b === undefined ? "–" : fmt(a - b);
const place = (r: number | undefined): string => (r === undefined ? "–" : String(r));
const ms = (v: number): string => v.toFixed(0);

const HEAD = [
  "#",
  "Art",
  "Anfrage",
  "Rang ohne",
  "Rang mit",
  "Betrieb liest",
  "Kosinus erw.",
  "Kosinus falsch",
  "Lücke Kosinus",
  "Reranker erw.",
  "Reranker falsch",
  "Lücke Reranker",
  "Knick (K=10)",
  "ms ohne",
  "ms mit",
  "Hinweis",
];

function row(q: QualityQuery, n: number, off: Measured, on: Measured): string[] {
  const gap = largestGap(off.explain.candidates, GAP_K);
  const note = (q.watch ?? [])
    .map((w, i) => `${w.label ?? w.file}: ${place(off.watched[i])} / ${place(on.watched[i])}`)
    .join("; ");
  const err = on.explain.rerank?.error ? `Reranker-Fehler: ${on.explain.rerank.error}` : "";
  return [
    String(n),
    q.kind,
    q.text,
    q.expected.length ? place(off.rank) : "keiner",
    q.expected.length ? place(on.rank) : "keiner",
    on.explain.rerank ? (on.explain.rerank.wantedBySetting ? "ja" : "nein") : "–",
    fmt(off.expCosine),
    fmt(off.wrongCosine),
    diff(off.expCosine, off.wrongCosine),
    fmt(on.expRerank),
    fmt(on.wrongRerank),
    diff(on.expRerank, on.wrongRerank),
    gap ? `nach ${gap.after}, ${fmt(gap.gap)}` : "–",
    ms(off.explain.ms.total),
    ms(on.explain.ms.total),
    [note, err].filter(Boolean).join("; "),
  ];
}

/**
 * The measures adjusted to the request (decided 2026-11-26,
 * docs/entwurf/suche-nach-bedeutung-im-editor.md#tfx-b41c7e2): a
 * section's cosine minus how near the request is to everything. «alle»: minus the request's mean cosine
 * over all sections (`meanCosine`); «10»: minus the mean of the 10 nearest
 * (the request-side term of CSLS, cross-domain similarity local scaling).
 * Within one request this shifts every value alike; what it changes is
 * whether one bound fits all requests. Measured only: no search uses it.
 */
const ADJ_HEAD = [
  "#",
  "Art",
  "Anfrage",
  "Mittel alle",
  "Mittel 10",
  "erw. − alle",
  "falsch − alle",
  "erw. − 10",
  "falsch − 10",
];

function adjustedRow(q: QualityQuery, n: number, off: Measured): string[] {
  const all = off.explain.meanCosine;
  const near = off.explain.candidates
    .map((c) => c.cosine)
    .filter((x): x is number => x !== undefined)
    .sort((a, b) => b - a)
    .slice(0, GAP_K);
  const ten = near.length ? near.reduce((a, b) => a + b, 0) / near.length : undefined;
  return [
    String(n),
    q.kind,
    q.text,
    fmt(all),
    fmt(ten),
    diff(off.expCosine, all),
    diff(off.wrongCosine, all),
    diff(off.expCosine, ten),
    diff(off.wrongCosine, ten),
  ];
}

/**
 * The list as the editor would show it (decided 2026-11-26,
 * docs/entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4, §8.3c), from
 * the search without reranker. N per arm fetched; block 1: the S best of
 * the word search always, and every section both arms found among their N,
 * ordered by rank in the word search plus rank in the vector search (N + 1
 * when the vector search lacks it); block 2: the S best of the vector
 * search not in block 1, with a cosine at least the bound. Measured only.
 */
const MIX = {
  fetch: Number(process.env["TAFLUX_MEANING_FETCH"] ?? 6),
  shown: Number(process.env["TAFLUX_MEANING_SHOWN"] ?? 3),
  minCosine: Number(process.env["TAFLUX_MEANING_MIN_COSINE"] ?? 0.35),
};

function mixed(c: readonly QueryExplainCandidate[]): {
  first: QueryExplainCandidate[];
  second: QueryExplainCandidate[];
} {
  const n = MIX.fetch;
  const inVec = (x: QueryExplainCandidate): boolean => x.vecRank !== undefined && x.vecRank <= n;
  const first = c
    .filter((x) => x.ftsRank !== undefined && x.ftsRank <= n && (x.ftsRank <= MIX.shown || inVec(x)))
    .sort(
      (a, b) =>
        a.ftsRank! + (inVec(a) ? a.vecRank! : n + 1) - (b.ftsRank! + (inVec(b) ? b.vecRank! : n + 1)) ||
        a.ftsRank! - b.ftsRank!,
    );
  const inFirst = new Set(first);
  const second = c
    .filter((x) => inVec(x) && !inFirst.has(x) && (x.cosine ?? -1) >= MIX.minCosine)
    .sort((a, b) => a.vecRank! - b.vecRank!)
    .slice(0, MIX.shown);
  return { first, second };
}

const MIX_HEAD = ["#", "Art", "Anfrage", "Block 1", "Block 2", "erw. zuerst", "Block 1: Titel", "Block 2: Titel"];

function mixedRow(q: QualityQuery, n: number, off: Measured): string[] {
  const { first, second } = mixed(off.explain.candidates);
  const where = (() => {
    const i = first.findIndex((x) => isExpected(q.expected, x));
    if (i >= 0) return `1.${i + 1}`;
    const j = second.findIndex((x) => isExpected(q.expected, x));
    return j >= 0 ? `2.${j + 1}` : q.expected.length ? "–" : "keiner";
  })();
  const titles = (xs: QueryExplainCandidate[]): string =>
    xs.map((x) => `${isExpected(q.expected, x) ? "✓ " : ""}${x.title}`).join("; ");
  return [String(n), q.kind, q.text, String(first.length), String(second.length), where, titles(first), titles(second)];
}

function markdownTable(head: string[], rows: string[][]): string {
  const esc = (s: string): string => s.replace(/\|/g, "\\|");
  return [
    `| ${head.map(esc).join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${r.map(esc).join(" | ")} |`),
  ].join("\n");
}

function terminalTable(head: string[], rows: string[][]): string {
  const width = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]!.length)));
  const line = (r: string[]): string => r.map((c, i) => c.padEnd(width[i]!)).join("  ").trimEnd();
  return [line(head), width.map((w) => "-".repeat(w)).join("  "), ...rows.map(line)].join("\n");
}

/** The first candidates of one request, for the details in the file. */
function details(q: QualityQuery, n: number, off: Measured, on: Measured): string {
  const r = on.explain.rerank;
  const lines = [
    `### ${n}. «${q.text}» (${q.kind})`,
    "",
    `Erwartet: ${q.expected.length ? q.expected.map((e) => `\`${e.file}\`${e.title ? ` › ${e.title}` : ""}`).join(", ") : "keiner"}.`,
    `Wortsuche: ${off.explain.ftsCount} Treffer, Vektorsuche: ${off.explain.vecCount}.` +
      (r
        ? ` Reranker: ${r.read ? `${r.head} Abschnitte gelesen` : "nicht gelesen"}; die Einstellung des Betriebs hätte ${r.wantedBySetting ? "gelesen" : "nicht gelesen"}.`
        : " Reranker: keiner.") +
      (r?.error ? ` Fehler: ${r.error}` : ""),
    `Zeiten mit Reranker (ms): Einbetten ${ms(on.explain.ms.embed)}, Wortsuche ${ms(on.explain.ms.fts)}, Vektorsuche ${ms(on.explain.ms.vec)}, Reranker ${ms(on.explain.ms.rerank)}, gesamt ${ms(on.explain.ms.total)}.`,
    "",
  ];
  const rankOff = new Map(off.explain.candidates.map((c, i) => [`${c.file}#${c.section_id}`, i + 1]));
  const head = ["Rang mit", "Rang ohne", "erw.", "Datei › Abschnitt", "Wort-Rang", "Vektor-Rang", "Kosinus", "RRF (gewichtet)", "Reranker"];
  const rows = on.explain.candidates.slice(0, DETAIL_TOP).map((c, i) => [
    String(i + 1),
    place(rankOff.get(`${c.file}#${c.section_id}`)),
    isExpected(q.expected, c) ? "ja" : "",
    `${c.file} › ${c.title}`,
    place(c.ftsRank),
    place(c.vecRank),
    fmt(c.cosine),
    c.weighted.toFixed(4),
    fmt(c.rerank),
  ]);
  return [...lines, markdownTable(head, rows), ""].join("\n");
}

let dir: string;
let root: string;
let indexer: Indexer | undefined;
let index: PostgresVecIndex | undefined;
let readable: ReadableBundles;

beforeAll(async () => {
  const env = modelEnv();
  // Before the minutes of the build: are the models there at all?
  const embedder = buildEmbedder(env);
  try {
    await embedder.embed(["Probe"], "query");
  } catch (err) {
    throw new Error(
      `The embedding model does not answer at ${env["TAFLUX_EMBED_URL"]}: ${(err as Error).message}. ` +
        "Start it as in docs/betrieb-container.md, «Modelle auf dem Mac».",
    );
  }
  const rerank = rerankSettingsFor(undefined, env)!;
  try {
    await rerank.reranker.rerank("Probe", ["Probe", "Kantine"]);
  } catch (err) {
    throw new Error(
      `The reranker does not answer at ${env["TAFLUX_RERANK_URL"]}: ${(err as Error).message}. ` +
        "Start it as in docs/betrieb-container.md, «Modelle auf dem Mac».",
    );
  }

  dir = await mkdtemp(join(TMP, "taflux-quality-"));
  root = join(dir, "repo");
  let t0 = Date.now();
  await generateDemo(root, grossScenario());
  console.log(`Demo gebaut in ${((Date.now() - t0) / 1000).toFixed(0)} s: ${root}`);

  const url = await prepareDatabase(process.env["TAFLUX_QUALITY_FRESH"] === "1");
  const policy = parseTrustSpaces(await readFile(join(root, TRUST_SPACES_PATH), "utf8"));
  const closed = mostClosedSpace(policy).name;
  const tuning = configuredVectorTuning(env);
  // Every section, the secret ones included, as in the most closed space:
  // rights are not what this measures.
  indexer = new Indexer({
    git: new SystemGit(root),
    embedder,
    spaces: [{ name: closed, url }],
    audit: new NullAuditLog(),
    ...tuning,
    log: (l) => console.log(`[Einlesen] ${l}`),
  });
  t0 = Date.now();
  const pass = await indexer.sync();
  console.log(
    `Eingelesen in ${((Date.now() - t0) / 1000).toFixed(0)} s: ` +
      `${pass.vectors.computed} von ${pass.vectors.asked} Vektoren vom Modell berechnet, ` +
      `die übrigen aus dem Cache in ${DB_NAME}.`,
  );

  index = new PostgresVecIndex({ url, embedder, rerank, readOnly: true, ...tuning });
  // Over all bundles (rights are not what this measures), made the one
  // way a search's bundle list is made: a person in every reader group.
  const bundles = await loadBundleMap(new BundleFileSystem(root));
  const groups = [...new Set(bundles.all().flatMap((b) => bundles.readersOf(b.path)))];
  readable = readableBundlesFor(bundles, { id: "pruef-suchen", name: "Prüf-Suchen", groups });
  if (readable.ids.length !== bundles.size) {
    throw new Error(`the test searches reach ${readable.ids.length} of ${bundles.size} bundles`);
  }
});

afterAll(async () => {
  await index?.close();
  await indexer?.close();
  if (dir) await rm(dir, { recursive: true, force: true });
});

describe("test searches against the large demo (table, not red or green)", () => {
  it("asks every request without and with the reranker and writes the table", async () => {
    const rows: string[][] = [];
    const adjusted: string[][] = [];
    const mix: string[][] = [];
    const more: string[] = [];
    let n = 0;
    for (const q of QUERIES) {
      n++;
      const opts = { bundles: readable, limit: 100 };
      const off = measure(q, (await index!.explainQuery(q.text, { ...opts, rerank: false })).explain);
      const on = measure(q, (await index!.explainQuery(q.text, opts, { rerankWhen: "always" })).explain);
      rows.push(row(q, n, off, on));
      adjusted.push(adjustedRow(q, n, off));
      mix.push(mixedRow(q, n, off));
      more.push(details(q, n, off, on));
    }
    console.log(`\n${terminalTable(HEAD, rows)}\n`);
    console.log(`Bereinigte Masse (ohne Reranker):\n${terminalTable(ADJ_HEAD, adjusted)}\n`);
    const ftsNote = JSON.stringify(configuredFts(process.env) ?? "jedes Wort zählt");
    console.log(
      `Anzeige im Editor (gemischt; je ${MIX.fetch} geholt, je ${MIX.shown} sicher, Untergrenze ${MIX.minCosine}; Wortsuche: ${ftsNote}):\n` +
        `${terminalTable(MIX_HEAD.slice(0, 6), mix.map((r) => r.slice(0, 6)))}\n`,
    );
    const doc = [
      "# Prüf-Suchen gegen die grosse Demo",
      "",
      `Lauf vom ${new Date().toISOString()}. Erzeugt von \`pnpm --filter @taflux/mcp-server test:search-quality\`.`,
      "",
      "«Rang ohne» und «Kosinus»: Suche ohne Reranker. «Rang mit» und «Reranker»: der Reranker liest bei jeder Anfrage; «Betrieb liest» sagt, ob die Einstellung des Betriebs (`TAFLUX_RERANK_WHEN`) ihn aufgerufen hätte. «erw.»: der beste erwartete Abschnitt; «falsch»: der beste übrige. «Knick»: die grösste Lücke zwischen benachbarten Kosinuswerten unter den ersten 10. «–» beim Rang: nicht gefunden; beim Kosinus: nicht unter den nächsten Abschnitten der Vektorsuche (`poolSize`, 50); beim Reranker: nicht im Kopf, den er gelesen hat. «RRF (gewichtet)»: der zusammengeführte Wert mal das Gewicht der Verbindlichkeit, die Reihenfolge ohne Reranker.",
      "",
      markdownTable(HEAD, rows),
      "",
      "## Bereinigte Masse",
      "",
      "Kosinus minus die Nähe der Anfrage zu allem: «Mittel alle» ist der durchschnittliche Kosinus der Anfrage zu allen Abschnitten, «Mittel 10» der zu ihren 10 nächsten. Innerhalb einer Anfrage verschiebt das alle Werte gleich; die Frage ist, ob danach eine Grenze für alle Anfragen passt. Nur gemessen, keine Suche benutzt es.",
      "",
      markdownTable(ADJ_HEAD, adjusted),
      "",
      "## Anzeige im Editor (gemischt)",
      "",
      `Je ${MIX.fetch} aus Wortsuche und Vektorsuche; Block 1: die ${MIX.shown} besten Worttreffer und alle, die beide Suchen unter ihren ${MIX.fetch} fanden, geordnet nach Rang Wortsuche + Rang Vektorsuche (${MIX.fetch + 1}, wenn die Vektorsuche ihn nicht hat); Block 2: die ${MIX.shown} besten übrigen der Vektorsuche mit Kosinus ab ${MIX.minCosine}. «erw. zuerst»: wo der erste erwartete Abschnitt steht (1.2 = Block 1, Platz 2). ✓ = erwartet. Wortsuche: ${ftsNote}.`,
      "",
      markdownTable(MIX_HEAD, mix),
      "",
      "## Einzelheiten je Anfrage",
      "",
      ...more,
    ].join("\n");
    await writeFile(OUT_FILE, doc);
    console.log(`Tabelle mit Einzelheiten: ${OUT_FILE}`);
  });
});
