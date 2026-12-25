import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { bodyHash } from "@taflux/knowledge-store";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Adapter, ReviewItem } from "../src/lib/adapter.js";
import {
  type Corpus,
  contradictedSectionIds,
  edgeBriefs,
  folderOf,
  hasOwnTitle,
  incomingMentions,
  loadCorpus,
  loadReviewQueue,
  precedenceBriefs,
  type Row,
  reviewRows,
  rowsOf,
  unaddressedNotes,
} from "../src/lib/corpus.js";
import {
  contradictionTypes,
  exceptionTypes,
  findTargets,
  parallelTypes,
  type RelationTerm,
  refinementTypes,
  supersedeTypes,
} from "../src/lib/edges.js";
import { foldName, overviewRows } from "../src/lib/folder-tree.js";
import { AXIS_VALUES, applyQuery, type Context, foldText, parseQuery } from "../src/lib/query.js";
import { CATEGORIES, categoryOf, defaultCutoff } from "../src/lib/review.js";

/**
 * `find_sections` gives the rows the editor worked out in the browser
 * (Teil C, Schritt 10; Entscheide 30 to 32).
 *
 * The server answers the editor's query from its directory, one page at a
 * time; the reference reads every note and filters in the browser
 * (`loadCorpus`, `rowsOf`, `reviewRows`, `applyQuery`). This test runs both on the demo «Ingenieurbüro», signed in as a person in every
 * group, for many queries in every view, and holds them equal row by row:
 * which sections, in which order, and what each row shows.
 *
 * The browser's side is the reference this test measures the server
 * against.
 *
 * Two notes are added to the demo: German and French special characters
 * (ä ö ü ß ẞ, é è ê ç œ « »), stored once composed and once decomposed
 * (NFC and NFD; macOS writes the second). They must be found without fail, whichever way they were typed. Their
 * file names put ICU order and byte order apart, so the list's order is
 * checked too.
 */

interface ServerModule {
  buildServer: (opts: {
    bundleRoot: string;
    author: { name: string; email: string };
    actor: "human" | "agent";
    currentPerson?: () => { id: string; name: string; groups: string[] };
  }) => {
    connect: (t: InMemoryTransport) => Promise<void>;
    close: () => Promise<void>;
  };
}
/**
 * The path of a sibling package's source, from this file. The module
 * runner of Vitest resolves a relative specifier in `import(variable)`
 * against the test's id inside the package (`/test/…`), not against the
 * file on disk: "../../retrieval/src/testing.js" became
 * "/retrieval/src/testing.js" and the whole file failed to load. An
 * absolute path on disk is the same for every resolver.
 */
const fromHere = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));
const SERVER_MODULE = fromHere("../../mcp-server/src/server.js");
const DEMO_MODULE = fromHere("../../mcp-server/src/demo/generate.js");
const FIXTURE_MODULE = fromHere("../../mcp-server/src/demo/fixture-ingenieurbuero.js");
const HARNESS_MODULE = fromHere("../../mcp-server/src/indexer/test-harness.js");
const PG_TESTING_MODULE = fromHere("../../retrieval/src/testing.js");
// By a variable, not a literal: the editor's typecheck must not pull in
// the server's sources (see demo-quarantine.integration.test.tsx).
const FIND_MODULE = fromHere("../../mcp-server/src/operations/find-sections.js");
const CATALOG_MODULE = fromHere("../../retrieval/src/catalog.js");

let root = "";
let adapter: Adapter;
let close: () => Promise<void> = async () => {};
let harness: { closeAll: () => Promise<void> } | undefined;
let corpus: Corpus;
let queue: ReviewItem[];
const cutoff = defaultCutoff();

const SPECIAL = (form: "NFC" | "NFD", id: string) =>
  `---
title: ${"Sonderzeichen Prüfung".normalize(form)}
x-taflux-state:
  sections:
    - { id: ${id}, validity: current, tier: recommended, classification: internal, curation: human_only }
---

## ${"Größe und Maße".normalize(form)} {#${id}}

${"Die Straße in Zürich: Ärger über Öl, ÜBERMASS und GROẞE Maße. L’école française : « déjà vu », garçon, cœur, Noël, Hélène, être.".normalize(
  form,
)}

Siehe [genauer](/kantenfaelle.md#sec-5d0006) und [Regel A](/kantenfaelle.md#sec-5d0001), dazu #sec-5d0003 ohne Link.
`;

/**
 * What the demo lacks, written by hand as a commit from outside would be:
 * a contradiction from an archived section (does not count), one to a
 * superseded section (does not count), one between two current sections
 * (counts at both ends), an exception, a section without a type of its
 * own in a note with a type, and a confirmation withdrawn by a reopening
 * (category «withdrawn»). Without these, a mistake in those rules would
 * not change any row of the demo (Gegenprobe).
 */
const EDGES = `---
title: Kantenfälle
type: guideline
x-taflux-state:
  sections:
    - { id: sec-5d0001, type: policy, validity: current, tier: binding, classification: internal, curation: human_only, edges: [{ type: widerspricht, to: sec-5d0002, state: confirmed }, { type: widerspricht, to: sec-5d0003, state: proposed }] }
    - { id: sec-5d0002, type: policy, validity: superseded, superseded_by: sec-5d0003, tier: binding, classification: internal, curation: human_only }
    - { id: sec-5d0003, type: policy, validity: current, tier: binding, classification: internal, curation: human_only }
    - { id: sec-5d0004, type: policy, validity: retired, tier: binding, classification: internal, curation: human_only, edges: [{ type: widerspricht, to: sec-5d0006, state: confirmed }] }
    - { id: sec-5d0005, validity: current, tier: recommended, classification: internal, curation: human_only, reopened: { at: 2026-05-01T08:00:00Z, reason: edge }, verified: [{ by: human:demo, at: 2026-04-01T08:00:00Z, hash: "${bodyHash("Hier nicht.")}" }], edges: [{ type: ausnahme_von, to: sec-5d0003, state: confirmed }] }
    - { id: sec-5d0006, type: guideline, validity: current, tier: recommended, classification: internal, curation: human_only, edges: [{ type: verfeinert, to: sec-5d0003, state: confirmed }] }
---

## Regel A {#sec-5d0001}

Gilt so, ausser [Regel B](#sec-5d0003).

## Regel A alt {#sec-5d0002}

Galt so.

## Regel B {#sec-5d0003}

Gilt anders.

## Regel C archiviert {#sec-5d0004}

Galt einmal.

## Ausnahme ohne eigene Art {#sec-5d0005}

Hier nicht.

## Genauer {#sec-5d0006}

Genauer gesagt.
`;

beforeAll(async () => {
  process.env.TAFLUX_EMBEDDER = "hashing";
  const { prepareTestTemplate } = (await import(/* @vite-ignore */ PG_TESTING_MODULE)) as {
    prepareTestTemplate: () => Promise<void>;
  };
  await prepareTestTemplate();
  const { installTestIndexHarness } = (await import(/* @vite-ignore */ HARNESS_MODULE)) as {
    installTestIndexHarness: () => { closeAll: () => Promise<void> };
  };
  harness = installTestIndexHarness();
  const { generateDemo } = (await import(/* @vite-ignore */ DEMO_MODULE)) as {
    generateDemo: (root: string, scenario: unknown) => Promise<unknown>;
  };
  const { KGI_SCENARIO, KGI_GROUPS } = (await import(/* @vite-ignore */ FIXTURE_MODULE)) as {
    KGI_SCENARIO: unknown;
    KGI_GROUPS: readonly string[];
  };
  root = join(mkdtempSync(join(tmpdir(), "taflux-find-")), "repo");
  await generateDemo(root, KGI_SCENARIO);
  const firstBundle = execFileSync("git", ["-C", root, "ls-files", "*/.taflux.yaml"], {
    encoding: "utf8",
  })
    .split("\n")
    .filter(Boolean)[0]!
    .replace(/\/\.taflux\.yaml$/, "");
  // File names chosen so that ICU order (the browser's `localeCompare`)
  // and byte order differ: «Zürich…» comes last in ICU, first in bytes;
  // «äpfel…» comes first in ICU, last in bytes.
  writeFileSync(join(root, firstBundle, "Zürich-sonderzeichen.md"), SPECIAL("NFC", "sec-5c0001"));
  writeFileSync(join(root, firstBundle, "äpfel-sonderzeichen.md"), SPECIAL("NFD", "sec-5c0002"));
  writeFileSync(join(root, firstBundle, "kantenfaelle.md"), EDGES);
  // Text written outside taflux (no stored id), in a bundle and in no bundle
  // at all: listed in the quarantine view (Stufe 3).
  writeFileSync(
    join(root, firstBundle, "fremd.md"),
    "---\ntitle: Fremd geschrieben\n---\n\n## Ohne Id\n\nVon aussen.\n\n## Noch eine\n\nAuch.\n",
  );
  writeFileSync(join(root, "ausserhalb.md"), "# Ausserhalb\n\nIn keinem Bundle.\n");
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { env, stdio: "ignore" });
  git("add", "-A");
  git("-c", "user.name=demo", "-c", "user.email=demo@example.test", "commit", "-qm", "special characters");

  const { buildServer } = (await import(/* @vite-ignore */ SERVER_MODULE)) as ServerModule;
  const server = buildServer({
    bundleRoot: root,
    author: { name: "demo", email: "demo@example.test" },
    actor: "human",
    currentPerson: () => ({ id: "demo", name: "Demo", groups: [...KGI_GROUPS] }),
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "find-it", version: "0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  adapter = {
    callTool: async (name, args) => (await client.callTool({ name, arguments: args })) as never,
  };
  close = async () => {
    await client.close();
    await server.close();
  };
  corpus = await loadCorpus(adapter);
  queue = (await loadReviewQueue(adapter, cutoff)).items;
}, 180_000);

afterAll(async () => {
  await close();
  await harness?.closeAll();
  if (root) rmSync(join(root, ".."), { recursive: true, force: true, maxRetries: 5 });
});

/** Every row of a query from the server, page after page. */
async function serverRows(
  q: string,
  view: Context,
): Promise<{ rows: Row[]; total: number; precedence: Record<string, unknown> }> {
  const parsed = parseQuery(q);
  const rows: Row[] = [];
  const precedence: Record<string, unknown> = {};
  let total = -1;
  for (let offset = 0; ; offset += 100) {
    const res = await adapter.callTool("find_sections", {
      words: parsed.terms,
      filters: parsed.filters,
      view,
      offset,
      ...(view === "review" ? { since: `${cutoff}T00:00:00Z` } : {}),
    });
    expect(res.isError, JSON.stringify(res.structuredContent)).not.toBe(true);
    const sc = res.structuredContent as {
      rows: Row[];
      total: number;
      precedence: Record<string, unknown>;
    };
    total = sc.total;
    rows.push(...sc.rows);
    Object.assign(precedence, sc.precedence);
    if (sc.rows.length < 100) break;
  }
  return { rows, total, precedence };
}

/**
 * The browser's answer (the reference).
 *
 * One difference on purpose: `reviewRows` never sets `noteUntitled`, so a
 * note without a title of its own would show its path as if it were a
 * title. The server's rows say «untitled» in every view; expected here as
 * the other lists have it.
 */
function browserRows(q: string, view: Context): Row[] {
  const base = view === "review" ? reviewRows(queue, corpus) : rowsOf(corpus);
  const rows = applyQuery(base, parseQuery(q), view);
  if (view !== "review") return rows;
  const untitled = new Set(
    rowsOf(corpus)
      .filter((r) => r.noteUntitled)
      .map((r) => r.file),
  );
  return rows.map((r) => (untitled.has(r.file) ? { ...r, noteUntitled: true } : r));
}

/** What a list shows of a row; the fields the panels read. */
function shown(r: Row) {
  return {
    key: `${r.file}#${r.id}`,
    noteTitle: r.noteTitle,
    noteUntitled: r.noteUntitled ?? false,
    folder: r.folder,
    title: r.title,
    depth: r.depth,
    parent: r.parent ?? null,
    body: r.body,
    type: r.state.type ?? "",
    validity: r.state.validity,
    tier: r.state.tier,
    classification: r.state.classification,
    curation: r.state.curation,
    quarantined: !!r.state.quarantine,
    trust: r.derived.trust,
    last_reviewed: r.derived.last_reviewed ?? null,
    contradicted: r.contradicted ?? false,
    exception: r.exception ?? false,
    category: r.category ?? null,
    review: r.review ? `${r.review.reason_code}` : null,
  };
}

function words(): string[] {
  const out = new Set<string>();
  for (const n of corpus.notes) {
    for (const s of n.sections) {
      for (const w of s.title.split(/\s+/).filter((x) => x.length > 2)) {
        out.add(w);
        out.add(w.slice(0, 3));
        out.add(w.toUpperCase());
      }
      out.add(s.id.slice(4));
      out.add(s.id);
      out.add(`#${s.id}`);
    }
  }
  return [...out].slice(0, 160);
}

const SPECIAL_WORDS = [
  "straße",
  "STRASSE",
  "strasse",
  "größe",
  "GRÖSSE",
  "maße",
  "ẞ",
  "groẞe",
  "zürich",
  "ZÜRICH",
  "ärger",
  "ÄRGER",
  "öl",
  "übermass",
  "prüfung",
  "école",
  "ÉCOLE",
  "déjà",
  "garçon",
  "GARÇON",
  "cœur",
  "CŒUR",
  "noël",
  "hélène",
  "être",
  "«",
  "»",
  "l’école",
  "française",
  // Typed decomposed (NFD), as macOS may send it.
  "école".normalize("NFD"),
  "zürich".normalize("NFD"),
  "GARÇON".normalize("NFD"),
  // Characters with a meaning in SQL's LIKE: taken as they are.
  "%",
  "_",
  "\\",
  "100%",
  "a_b",
];

const VIEWS: Context[] = ["all", "current", "review"];

describe("find_sections gives the rows the browser worked out", () => {
  it("the hand-written cases are there, so the rules on them are checked", () => {
    const rows = new Map(rowsOf(corpus).map((r) => [r.id, r]));
    expect(rows.get("sec-5d0001")?.contradicted).toBe(true);
    expect(rows.get("sec-5d0003")?.contradicted).toBe(true);
    expect(rows.get("sec-5d0002")?.contradicted).toBeUndefined();
    expect(rows.get("sec-5d0006")?.contradicted).toBeUndefined();
    expect(rows.get("sec-5d0005")?.exception).toBe(true);
    expect(rows.get("sec-5d0005")?.state.type).toBeUndefined();
    expect(reviewRows(queue, corpus).find((r) => r.id === "sec-5d0005")?.category).toBe("withdrawn");
  });

  it("for every view without a query, row by row", async () => {
    for (const view of VIEWS) {
      const s = await serverRows("", view);
      const b = browserRows("", view);
      const sa = s.rows.map(shown),
        ba = b.map(shown);
      for (let i = 0; i < Math.max(sa.length, ba.length); i++) {
        if (JSON.stringify(sa[i]) !== JSON.stringify(ba[i])) {
          console.log("DIFF", view, i, JSON.stringify(sa[i]), "\nBROWSER", JSON.stringify(ba[i]));
          break;
        }
      }
      expect(s.rows.map(shown), view).toEqual(b.map(shown));
      expect(s.total, view).toBe(b.length);
    }
  });

  it("for every word of the demo's titles, parts of them and every id spelling", async () => {
    for (const w of words()) {
      for (const view of VIEWS) {
        const s = await serverRows(w, view);
        expect(
          s.rows.map((r) => `${r.file}#${r.id}`),
          `${view} «${w}»`,
        ).toEqual(browserRows(w, view).map((r) => `${r.file}#${r.id}`));
      }
    }
  }, 600_000);

  it("for German and French special characters, composed or decomposed, in text and query", async () => {
    for (const w of SPECIAL_WORDS) {
      const s = await serverRows(w, "all");
      expect(
        s.rows.map((r) => r.id),
        `«${w}»`,
      ).toEqual(browserRows(w, "all").map((r) => r.id));
    }
    // And the half that must not get lost: they are found at all, in the
    // note stored composed AND the one stored decomposed.
    for (const w of ["straße", "größe", "ÄRGER", "école", "GARÇON", "cœur", "noël", "«", "école".normalize("NFD")]) {
      const s = await serverRows(w, "all");
      expect(s.rows.map((r) => r.id).sort(), `«${w}»`).toEqual(["sec-5c0001", "sec-5c0002"]);
    }
    // ß is not ss, in either: lower case only, as the browser has always
    // matched (no case folding; asked separately).
    expect((await serverRows("strasse", "all")).rows).toEqual([]);
  });

  it("for every filter value, alone and with a word", async () => {
    const queries: string[] = [];
    for (const [key, vals] of Object.entries(AXIS_VALUES)) {
      for (const v of vals) queries.push(`${key}:${v}`);
    }
    const kinds = new Set<string>();
    for (const n of corpus.notes) for (const s of n.sections) if (s.state.type) kinds.add(s.state.type);
    for (const k of kinds) queries.push(`kind:${k}`);
    for (const f of overviewRows(perNote(corpus), [])) queries.push(`folder:${f.path}`);
    for (const c of CATEGORIES) queries.push(`reason:${c}`);
    queries.push("confirmed:2026-01-01", `confirmed:${cutoff}`, "confirmed:2099-01-01");
    queries.push("classification:internal validity:current", "bindingness:binding reviewed:confirmed");
    queries.push("klassifizierung:intern", "gültigkeit:aktuell"); // German aliases
    for (const q of [...queries]) queries.push(`${q} die`);
    for (const q of queries) {
      for (const view of VIEWS) {
        const s = await serverRows(q, view);
        const sa = s.rows.map(shown),
          ba = browserRows(q, view).map(shown);
        for (let i = 0; i < Math.max(sa.length, ba.length); i++) {
          if (JSON.stringify(sa[i]) !== JSON.stringify(ba[i])) {
            console.log("DIFF", view, q, i, JSON.stringify(sa[i]), "\nBROWSER", JSON.stringify(ba[i]));
            break;
          }
        }
        expect(sa, `${view} ${q}`).toEqual(ba);
      }
    }
  }, 600_000);

  it("pages hold 100 rows, and the total is the server's", async () => {
    const all = browserRows("", "all");
    const res = await adapter.callTool("find_sections", { view: "all", offset: 0, limit: 100 });
    const sc = res.structuredContent as { rows: Row[]; total: number };
    expect(sc.total).toBe(all.length);
    expect(sc.rows.length).toBe(Math.min(100, all.length));
    const second = await adapter.callTool("find_sections", { view: "all", offset: 2, limit: 3 });
    const sc2 = second.structuredContent as { rows: Row[]; total: number };
    expect(sc2.rows.map((r) => r.id)).toEqual(all.slice(2, 5).map((r) => r.id));
    expect(sc2.total).toBe(all.length);
    const past = await adapter.callTool("find_sections", { view: "all", offset: all.length + 10 });
    const sc3 = past.structuredContent as { rows: Row[]; total: number };
    expect(sc3.rows).toEqual([]);
    expect(sc3.total).toBe(all.length);
  });

  it("the lines on precedence under each hit are the browser's", async () => {
    const b = precedenceBriefs(corpus);
    const s = await serverRows("", "all");
    const ids = s.rows.map((r) => r.id);
    const expected: Record<string, unknown> = {};
    for (const id of ids) {
      const brief = b.get(id);
      if (brief) expected[id] = brief;
    }
    expect(Object.keys(expected).length).toBeGreaterThan(0);
    expect(s.precedence).toEqual(expected);
  });

  it("directory_overview gives the counts and short lists the browser worked out (Stufe 3)", async () => {
    const res = await adapter.callTool("directory_overview", {});
    expect(res.isError, JSON.stringify(res.structuredContent)).not.toBe(true);
    const o = res.structuredContent as {
      notes: number;
      folders: { folder: string; notes: number }[];
      kinds: string[];
      unaddressed: { file: string; title: string; count: number; outside_bundles?: true }[];
      recent: Row[];
    };
    expect(o.notes).toBe(corpus.notes.length);
    // The tree from the server's counts per folder, as the editor builds
    // it now: the same as from every note before. Without bundles, so no
    // folder is left out as an inbox and the counts are compared whole.
    expect(overviewRows(o.folders, [])).toEqual(overviewRows(perNote(corpus), []));
    const kinds = new Set<string>();
    for (const n of corpus.notes) for (const x of n.sections) if (x.state.type) kinds.add(x.state.type);
    expect(o.kinds).toEqual([...kinds].sort());
    expect(o.unaddressed).toEqual(
      unaddressedNotes(corpus).map((n) => ({
        file: n.file,
        title: n.title,
        count: n.unaddressed?.length ?? 0,
        ...(n.outsideBundles ? { outside_bundles: true } : {}),
      })),
    );
    // «Recently confirmed» on the start page, as App.tsx picked them.
    const recent = rowsOf(corpus)
      .filter((r) => r.derived.last_reviewed)
      .sort((a, b) => (b.derived.last_reviewed ?? "").localeCompare(a.derived.last_reviewed ?? ""))
      .slice(0, 3);
    expect(o.recent.map(shown)).toEqual(recent.map(shown));
    expect(o.recent.length).toBe(3);
    // The hand-written cases are there, so the comparison above means
    // something: one in a bundle with two sections, one in no bundle.
    expect(o.unaddressed.map((u) => [u.file.split("/").pop(), u.count, u.outside_bundles ?? false])).toEqual(
      expect.arrayContaining([
        ["fremd.md", 2, false],
        ["ausserhalb.md", 1, true],
      ]),
    );
    // The demo has notes without a title of their own; said in every row.
    expect(corpus.notes.some((n) => !hasOwnTitle(n.frontmatter))).toBe(true);
  });

  it("note_context gives each note's edges, mentions and contradictions as the browser found them (Stufe 4)", async () => {
    const edges = edgeBriefs(corpus);
    const mentions = incomingMentions(corpus);
    const contra = contradictedSectionIds(corpus);
    let withEdges = 0;
    let withMentions = 0;
    for (const n of corpus.notes) {
      const res = await adapter.callTool("note_context", { file: n.file });
      expect(res.isError, `${n.file} ${JSON.stringify(res.structuredContent)}`).not.toBe(true);
      const sc = res.structuredContent as {
        title: string;
        outside_bundles?: true;
        edges: Record<string, unknown>;
        mentions: Record<string, unknown>;
        contradicted: string[];
        sections: { id: string }[];
      };
      const want = (m: Map<string, unknown>) =>
        Object.fromEntries(n.sections.flatMap((x) => (m.has(x.id) ? [[x.id, m.get(x.id)]] : [])));
      expect(sc.edges, n.file).toEqual(want(edges));
      expect(sc.mentions, n.file).toEqual(want(mentions));
      expect(sc.contradicted, n.file).toEqual(n.sections.filter((x) => contra.has(x.id)).map((x) => x.id));
      expect(sc.title, n.file).toBe(n.title);
      expect(sc.outside_bundles ?? false, n.file).toBe(n.outsideBundles ?? false);
      expect(
        sc.sections.map((x) => x.id),
        n.file,
      ).toEqual(n.sections.map((x) => x.id));
      withEdges += Object.keys(sc.edges).length;
      withMentions += Object.keys(sc.mentions).length;
      // Named by one of its section ids instead of the file: the same note.
      if (n.sections[0]) {
        const byId = await adapter.callTool("note_context", { section_id: n.sections[0].id });
        expect((byId.structuredContent as { file: string }).file, n.file).toBe(n.file);
      }
    }
    // Both halves mean something: there are edges and mentions to compare
    // (the hand-written notes link into «Kantenfälle»; a bare «#sec-…»
    // without a link is no mention, though the directory holds it as a
    // reference).
    expect(withEdges).toBeGreaterThan(0);
    expect(withMentions).toBeGreaterThan(0);
    const unknown = await adapter.callTool("note_context", { section_id: "sec-ffffff" });
    expect(unknown.isError).toBe(true);
  }, 300_000);

  it("choosing an edge's target finds what the form found before (Stufe 4)", async () => {
    const candidates = rowsOf(corpus).map((r) => ({
      file: r.file,
      id: r.id,
      title: r.title,
      noteTitle: r.noteTitle,
      folder: r.folder,
    }));
    const self = candidates[0]!;
    const queries = [
      ...words().slice(0, 60),
      "projekte",
      "projekt-b",
      "brandschutz flucht",
      "ZÜRICH",
      "école",
      "5d0001",
      "sec-5d0003",
    ];
    for (const q of queries) {
      const res = await adapter.callTool("find_sections", {
        target_words: q.split(/\s+/).filter(Boolean),
        except: { file: self.file, section_id: self.id },
        limit: 8,
      });
      const got = (res.structuredContent as { rows: Row[] }).rows.map((r) => `${r.file}#${r.id}`);
      expect(got, q).toEqual(
        findTargets(q, candidates, { file: self.file, id: self.id }).map((r) => `${r.file}#${r.id}`),
      );
    }
  }, 300_000);

  it("the server's copies of the editor's rules agree with them", async () => {
    // categoryOf, the relation names per role and folderOf exist twice:
    // the browser cannot import the server's modules (node-only), and the
    // server cannot import the editor's (React). Held equal here.
    const server = (await import(/* @vite-ignore */ FIND_MODULE)) as {
      categoryOf: (i: ReviewItem) => string;
      roleTypes: (v: { relations: Map<string, unknown> }) => {
        contradiction: string[];
        exception: string[];
        refinement: string[];
      };
      folderOf: (f: string) => string;
      CATEGORIES: readonly string[];
    };
    expect([...server.CATEGORIES]).toEqual([...CATEGORIES]);
    const base = {
      file: "a.md",
      section_id: "sec-000001",
      title: "t",
      validity: "current",
      reason: "",
      reason_code: "never",
    } as unknown as ReviewItem;
    for (const proposed of [[], [{}]]) {
      for (const outdated of [false, true]) {
        for (const reviewed of [undefined, "2026-01-01T00:00:00Z"]) {
          for (const trust of ["unconfirmed", "confirmed", "confirmed_other_text"]) {
            const item = {
              ...base,
              trust,
              proposed_changes: proposed,
              ...(outdated ? { confirmation_outdated: true } : {}),
              ...(reviewed ? { last_reviewed: reviewed } : {}),
            } as unknown as ReviewItem;
            expect(server.categoryOf(item)).toBe(categoryOf(item));
          }
        }
      }
    }
    const vocabs: RelationTerm[][] = [
      [],
      [{ term: "widerspricht", synonyms: [], role: "contradiction" }],
      [
        { term: "widerspricht", synonyms: ["contradicts"] },
        { term: "gegen", synonyms: ["contradicts"] },
      ],
      [
        { term: "a", synonyms: [], role: "contradiction" },
        { term: "b", synonyms: ["contradicts"], role: "contradiction" },
        { term: "x", synonyms: [], role: "exception" },
        { term: "r", synonyms: [], role: "refinement" },
        // ADR 0036: the list names «ruled differently» too.
        { term: "p", synonyms: [], role: "parallel" },
        // The old section is named «abgelöst durch».
        { term: "s", synonyms: [], role: "supersedes" },
      ],
      [
        { term: "x", synonyms: [], role: "exception" },
        { term: "y", synonyms: [], role: "exception" },
      ],
    ];
    for (const terms of vocabs) {
      const relations = new Map(terms.map((t) => [t.term, t]));
      expect(server.roleTypes({ relations })).toEqual({
        contradiction: contradictionTypes(terms),
        exception: exceptionTypes(terms),
        refinement: refinementTypes(terms),
        parallel: parallelTypes(terms),
        supersedes: supersedeTypes(terms),
      });
    }
    for (const f of ["a.md", "bundles/a.md", "bundles/x/a.md", "x/y/z.md", "bundles", "bundlesx/a.md"]) {
      expect(server.folderOf(f), f).toBe(folderOf(f));
    }
    // The link pattern of incomingMentions, copied into note-context.ts.
    const { readFileSync } = await import("node:fs");
    const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
    const pattern = (text: string) => /const LINK_TARGET = (\/.*\/g);/.exec(text)?.[1];
    expect(pattern(src("../../mcp-server/src/operations/note-context.ts"))).toBe(pattern(src("../src/lib/corpus.ts")));
  });

  it("the fold is the same in the browser and on the server", async () => {
    const { foldWord } = (await import(/* @vite-ignore */ CATALOG_MODULE)) as { foldWord: (w: string) => string };
    for (const w of [...SPECIAL_WORDS, "İstanbul", "ΣΊΣΥΦΟΣ", "ǅ", "ﬀ"]) {
      expect(foldText(w), w).toBe(foldWord(w));
    }
  });
});

describe("names are compared the same in the browser and on the server (ADR 0101)", () => {
  it("foldName: umlauts as German writes them without, accents away", async () => {
    const { foldName: onServer } = (await import(/* @vite-ignore */ CATALOG_MODULE)) as {
      foldName: (w: string) => string;
    };
    for (const w of [
      ...SPECIAL_WORDS,
      "Lüftung",
      "Lu\u0308ftung",
      "GRÖSSE",
      "Straße",
      "Café Crème",
      "baugruben_2.md",
    ]) {
      expect(foldName(w.normalize("NFC")).text, w).toBe(onServer(w));
    }
    expect(onServer("Lüftung")).toBe("lueftung");
  });
});

/** Every note as one entry of `directory_overview`'s `folders`. */
function perNote(corpus: Corpus): { folder: string; notes: number }[] {
  return corpus.notes.map((n) => ({ folder: n.folder, notes: 1 }));
}
