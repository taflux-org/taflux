import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type CatalogNote, PostgresCatalog, waitingSql } from "../src/catalog.js";
import { testPgUrl } from "../src/testing.js";

/**
 * The directory (catalog schema, Teil C Schritt 6): written by
 * the owner (the index service), read by the reading role named like the
 * database (roles.sh), and every reading query bounded by the bundles the
 * asker may read (ADR 0009, ADR 0022).
 */

const URL = testPgUrl();
const OWNER = "taflux_cat_owner";
const READER = "taflux_cat_reader";
const PW = "taflux-cat-test";

function urlFor(user: string | null, db: string): string {
  const u = new globalThis.URL(URL);
  if (user) {
    u.username = user;
    u.password = PW;
  }
  u.pathname = `/${db}`;
  return u.toString();
}

const section = (id: string, extra: Partial<CatalogNote["sections"][number]> = {}) => ({
  section_id: id,
  position: 0,
  depth: 2,
  title: `Titel ${id}`,
  body: `Text von ${id} über Bahnreisen.`,
  type: "guideline",
  validity: "current",
  superseded_by: null,
  tier: "informational",
  classification: "internal",
  classification_confirmed_at: null,
  curation: "human_only",
  owner: null,
  review_interval: null,
  trust: "unconfirmed",
  okf: "unverified",
  fingerprint: `sha256:${id}`,
  quarantine_by: null,
  quarantine_at: null,
  reopened_reason: null,
  reopened_at: null,
  verified_by: null,
  verified_at: null,
  last_change_by: null,
  last_change_at: null,
  last_change_hash: null,
  agent_rewrite_of: null,
  has_proposals: false,
  origin: null,
  last_reviewed: null,
  last_valid_at: null,
  ...extra,
});

const NOTES: CatalogNote[] = [
  {
    path: "a/one.md",
    bundle_id: "bnd_a",
    title: "Eins",
    own_title: true,
    unaddressed: 0,
    type: "guideline",
    proposal_for: null,
    blob: "1".repeat(40),
    fingerprint: "",
    agent_sources: [],
    sections: [section("sec-a00001")],
    links: [
      {
        src_section_id: "sec-a00001",
        kind: "edge",
        rel: "refines",
        state: "confirmed",
        origin: "stored",
        dst_bundle_id: "bnd_b",
        dst_section_id: "sec-b00001",
      },
    ],
    terms: [{ section_id: "sec-a00001", kind: "type", term: "guideline" }],
  },
  {
    path: "b/two.md",
    bundle_id: "bnd_b",
    title: "Zwei",
    own_title: true,
    unaddressed: 0,
    type: null,
    proposal_for: null,
    blob: "2".repeat(40),
    fingerprint: "",
    agent_sources: [],
    sections: [
      section("sec-b00001"),
      section("sec-b00002", {
        quarantine_by: "cloud",
        quarantine_at: "2026-11-20T10:00:00Z",
      }),
    ],
    links: [],
    terms: [],
  },
];

describe("the directory (catalog)", () => {
  let admin: pg.Client;
  let writer: PostgresCatalog;
  let reader: PostgresCatalog;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${READER}`);
    for (const r of [READER, OWNER]) {
      await admin.query(`DROP ROLE IF EXISTS ${r}`);
      await admin.query(`CREATE ROLE ${r} LOGIN PASSWORD '${PW}'`);
    }
    await admin.query(`CREATE DATABASE ${READER} OWNER ${OWNER}`);
    writer = new PostgresCatalog(urlFor(OWNER, READER));
    await writer.apply({ commit: "c".repeat(40), removed: [], notes: NOTES });
    reader = new PostgresCatalog(urlFor(READER, READER), { readOnly: true });
  });

  afterAll(async () => {
    await writer.close();
    await reader.close();
    await admin.query(`DROP DATABASE IF EXISTS ${READER} WITH (FORCE)`);
    await admin.query(`DROP ROLE IF EXISTS ${READER}`);
    await admin.query(`DROP ROLE IF EXISTS ${OWNER}`);
    await admin.end();
  });

  it("the reading role reads it, only within the bundles it is given", async () => {
    expect((await reader.sectionsByIds(["sec-a00001", "sec-b00001"], ["bnd_a"])).map((r) => r.section_id)).toEqual([
      "sec-a00001",
    ]);
    expect(await reader.sectionsByIds(["sec-a00001"], [])).toEqual([]);
  });

  it("holds what no search finds: sections in quarantine", async () => {
    expect((await reader.quarantined(["bnd_a", "bnd_b"])).map((r) => r.section_id)).toEqual(["sec-b00002"]);
    expect(await reader.quarantined(["bnd_a"])).toEqual([]);
  });

  it("answers «who points here», only from sources the asker may read", async () => {
    expect((await reader.linksTo("sec-b00001", ["bnd_a"])).map((r) => r.path)).toEqual(["a/one.md"]);
    expect(await reader.linksTo("sec-b00001", ["bnd_b"])).toEqual([]);
  });

  it("finds part of a word («Bahn» in «Bahnreisen»)", async () => {
    expect((await reader.sectionsMatching("Bahn", ["bnd_b"])).map((r) => r.section_id)).toEqual([
      "sec-b00001",
      "sec-b00002",
    ]);
    // A LIKE wildcard in the word is a character, not a wildcard.
    expect(await reader.sectionsMatching("%", ["bnd_b"])).toEqual([]);
  });

  it("names the section one stands below, only within the bundles it is given", async () => {
    // h2, h4, h3, h2: the h3 stands below the first h2, not below the h4
    // before it; the second h2 stands below nothing.
    const at = (id: string, position: number, depth: number) => section(id, { position, depth });
    const note: CatalogNote = {
      ...NOTES[0]!,
      path: "a/levels.md",
      sections: [at("sec-c00001", 0, 2), at("sec-c00002", 1, 4), at("sec-c00003", 2, 3), at("sec-c00004", 3, 2)],
      links: [],
      terms: [],
    };
    await writer.apply({ commit: "c".repeat(40), removed: [], notes: [note] });
    const asked = note.sections.map((s) => ({ path: note.path, section_id: s.section_id }));
    const found = await reader.parentTitles(asked, ["bnd_a"]);
    expect(Object.fromEntries(found.map((x) => [x.section_id, x.title]))).toEqual({
      "sec-c00002": "Titel sec-c00001",
      "sec-c00003": "Titel sec-c00001",
    });
    expect(await reader.parentTitles(asked, ["bnd_b"])).toEqual([]);
    await writer.apply({ commit: "c".repeat(40), removed: [note.path], notes: [] });
  });

  it("the reading role cannot write, and a note goes with its rows", async () => {
    const c = new pg.Client({ connectionString: urlFor(READER, READER) });
    await c.connect();
    try {
      await expect(c.query("DELETE FROM catalog.notes")).rejects.toThrow(/permission denied/);
    } finally {
      await c.end();
    }
    await writer.apply({ commit: "d".repeat(40), removed: ["b/two.md"], notes: [] });
    expect(await reader.quarantined(["bnd_b"])).toEqual([]);
    expect(await writer.indexedCommit()).toBe("d".repeat(40));
    expect([...(await writer.blobs()).keys()]).toEqual(["a/one.md"]);
  });
});

/**
 * The editor's word search and order hold in a database created with the
 * locale `C` (Schritt 10). The user asked that German and
 * French special characters be found without fail. `lower()` follows the
 * database's locale unless a collation is named: under `C` it leaves «Ä»
 * upper case, so «ärger» would not find «Ärger», and `ORDER BY path` puts
 * «Zürich» before «apfel». The directory names the ICU root collation
 * (`und-x-icu`) in both places; this test sees both halves: what is found,
 * and that it is found in a database where the default would fail.
 */
describe("the directory's word search in a database with the locale C", () => {
  const DB = "taflux_cat_c_locale";
  let admin: pg.Client;
  let cat: PostgresCatalog;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${DB} TEMPLATE template0 LOCALE_PROVIDER libc LC_COLLATE 'C' LC_CTYPE 'C'`);
    cat = new PostgresCatalog(urlFor(null, DB));
    const note = (path: string, id: string, body: string): CatalogNote => ({
      path,
      bundle_id: "bnd_c",
      title: path,
      own_title: false,
      unaddressed: 0,
      type: null,
      proposal_for: null,
      blob: "3".repeat(40),
      fingerprint: "",
      agent_sources: [],
      sections: [section(id, { title: "Titel", body })],
      links: [],
      terms: [],
    });
    await cat.apply({
      commit: "e".repeat(40),
      removed: [],
      notes: [
        note("c/Zürich.md", "sec-c00001", "Ärger über Öl. L’ÉCOLE « déjà vu », GARÇON, CŒUR."),
        note("c/apfel.md", "sec-c00002", "Nichts Besonderes."),
        note("c/éclair.md", "sec-c00003", "école".normalize("NFD")),
      ],
    });
  });

  afterAll(async () => {
    await cat.close();
    await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await admin.end();
  });

  const find = async (word: string) =>
    (
      await cat.findSections({
        readable: ["bnd_c"],
        words: [word.normalize("NFC").toLowerCase()],
        roles: { contradiction: [], exception: [] },
      })
    ).rows.map((r) => r.section_id);

  it("the default of this database would fail: it is really C", async () => {
    const res = await admin.query<{ l: string }>(`SELECT lower('ÄÖÜ') AS l FROM pg_database WHERE datname = $1`, [DB]);
    // Checked inside the database itself, not from the admin's.
    const c = new pg.Client({ connectionString: urlFor(null, DB) });
    await c.connect();
    try {
      expect((await c.query<{ l: string }>("SELECT lower('ÄÖÜ') AS l")).rows[0]!.l).toBe("ÄÖÜ");
    } finally {
      await c.end();
    }
    expect(res.rows.length).toBe(1);
  });

  it("finds upper-case umlauts and French letters by lower-case words, and the reverse", async () => {
    for (const w of ["ärger", "ÄRGER", "öl", "über", "l’école", "déjà", "garçon", "cœur", "«"]) {
      expect(await find(w), w).toEqual(["sec-c00001"]);
    }
  });

  it("finds a text stored decomposed (NFD) by a word typed composed, and the reverse", async () => {
    // In ICU order: «éclair» before «Zürich».
    expect(await find("école")).toEqual(["sec-c00003", "sec-c00001"]);
    expect(await find("ÉCOLE".normalize("NFD"))).toEqual(["sec-c00003", "sec-c00001"]);
  });

  it("orders files by the ICU root rules, not by bytes", async () => {
    const all = await cat.findSections({
      readable: ["bnd_c"],
      roles: { contradiction: [], exception: [] },
    });
    expect(all.rows.map((r) => r.path)).toEqual(["c/apfel.md", "c/éclair.md", "c/Zürich.md"]);
    expect(all.total).toBe(3);
  });
});

/**
 * A page of the list (measured at 2 000 and 20 000 notes).
 * `findSections` chooses the page's rows first and computes their columns
 * afterwards; the total is its own count. What must not change with it, both
 * halves in one test: the pages read one after another give the same rows
 * in the same order as the whole list, every page tells the count of the
 * whole list, and no row of a bundle the asker may not read appears on a
 * page or in the count. And a contradiction marks a row on the first page
 * although the section it contradicts stands only on the last one: the
 * marks are worked out from every live link, not from the page.
 */
describe("a page of the list, chosen before its rows are filled in", () => {
  const DB = "taflux_cat_pages";
  let admin: pg.Client;
  let cat: PostgresCatalog;
  const roles = { contradiction: ["contradicts"], exception: [] };

  const note = (path: string, bundle: string, ids: string[], links: CatalogNote["links"] = []): CatalogNote => ({
    path,
    bundle_id: bundle,
    title: path,
    own_title: false,
    unaddressed: 0,
    type: null,
    proposal_for: null,
    blob: "5".repeat(40),
    fingerprint: "",
    agent_sources: [],
    sections: ids.map((id, k) => section(id, { position: k, validity: "current" })),
    links,
    terms: [],
  });

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${DB}`);
    cat = new PostgresCatalog(urlFor(null, DB));
    const notes: CatalogNote[] = [];
    for (let n = 0; n < 30; n++) {
      const k = String(n).padStart(2, "0");
      const links: CatalogNote["links"] =
        n === 0
          ? [
              {
                src_section_id: "sec-p00000",
                kind: "edge",
                rel: "contradicts",
                state: "confirmed",
                origin: "stored",
                dst_bundle_id: "bnd_p",
                dst_section_id: "sec-p29001",
              },
            ]
          : [];
      notes.push(note(`p/n${k}.md`, "bnd_p", [`sec-p${k}000`, `sec-p${k}001`], links));
      // Interleaved by path: a bundle the asker may not read.
      if (n % 5 === 0) notes.push(note(`p/n${k}x.md`, "bnd_q", [`sec-q${k}000`]));
    }
    await cat.apply({ commit: "f".repeat(40), removed: [], notes });
  });

  afterAll(async () => {
    await cat.close();
    await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await admin.end();
  });

  it("pages read one after another are the whole list, each with the whole count, nothing unreadable", async () => {
    const whole = await cat.findSections({ readable: ["bnd_p"], roles });
    expect(whole.total).toBe(60);
    expect(whole.rows.length).toBe(60);
    const paged: string[] = [];
    for (let offset = 0; offset < 60; offset += 7) {
      const page = await cat.findSections({ readable: ["bnd_p"], roles, limit: 7, offset });
      expect(page.total, `offset ${offset}`).toBe(60);
      paged.push(...page.rows.map((r) => `${r.path}#${r.section_id}`));
    }
    expect(paged).toEqual(whole.rows.map((r) => `${r.path}#${r.section_id}`));
    expect(paged.some((k) => k.includes("sec-q"))).toBe(false);
    // Within a note, document order.
    expect(paged.slice(0, 2)).toEqual(["p/n00.md#sec-p00000", "p/n00.md#sec-p00001"]);
    // The other half: the same pages for someone who may read both.
    const both = await cat.findSections({ readable: ["bnd_p", "bnd_q"], roles, limit: 7 });
    expect(both.total).toBe(66);
    expect(both.rows.map((r) => r.section_id)).toContain("sec-q00000");
  });

  it("marks a contradiction on the first page whose other side stands only on the last", async () => {
    const first = await cat.findSections({ readable: ["bnd_p"], roles, limit: 5 });
    expect(first.rows.find((r) => r.section_id === "sec-p00000")?.contradicted).toBe(true);
    expect(first.rows.find((r) => r.section_id === "sec-p00001")?.contradicted).toBe(false);
    expect(first.rows.some((r) => r.section_id === "sec-p29001")).toBe(false);
    const last = await cat.findSections({ readable: ["bnd_p"], roles, limit: 5, offset: 55 });
    expect(last.rows.find((r) => r.section_id === "sec-p29001")?.contradicted).toBe(true);
  });

  it("past the end: no rows, and still the count", async () => {
    const past = await cat.findSections({ readable: ["bnd_p"], roles, limit: 5, offset: 100 });
    expect(past).toEqual({ rows: [], total: 60 });
  });
});

/**
 * After a large pass the word search's GIN indexes hold no pending rows.
 * New rows of a GIN index wait in its pending list until a
 * VACUUM moves them; until then the planner prices the index as dear and
 * reads every row (a rare word: 30–40 ms instead of 0.2 ms at 2 000
 * notes). Both halves: a small pass leaves rows pending (so the mechanism
 * this test watches is real), a large pass leaves none.
 */
describe("the word search's index after a large pass", () => {
  const DB = "taflux_cat_pending";
  let admin: pg.Client;
  let cat: PostgresCatalog;
  let db: pg.Client;

  const note = (n: number): CatalogNote => ({
    path: `w/n${String(n).padStart(4, "0")}.md`,
    bundle_id: "bnd_w",
    title: `n${n}`,
    own_title: false,
    unaddressed: 0,
    type: null,
    proposal_for: null,
    blob: "6".repeat(40),
    fingerprint: "",
    agent_sources: [],
    sections: [section(`sec-w${String(n).padStart(5, "0")}`, { body: `Wort${n} Regel Frist` })],
    links: [],
    terms: [],
  });
  const pending = async (index: string): Promise<number> =>
    Number(
      (await db.query<{ n: string }>(`SELECT pending_tuples AS n FROM pgstatginindex($1::regclass)`, [index])).rows[0]!
        .n,
    );

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${DB}`);
    cat = new PostgresCatalog(urlFor(null, DB));
    db = new pg.Client({ connectionString: urlFor(null, DB) });
    await db.connect();
  });

  afterAll(async () => {
    await db.end();
    await cat.close();
    await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await admin.end();
  });

  it("a small pass leaves rows pending, a large one none", async () => {
    await cat.apply({ commit: "1".repeat(40), removed: [], notes: [0, 1, 2, 3, 4].map(note) });
    await db.query("CREATE EXTENSION IF NOT EXISTS pgstattuple");
    expect(await pending("catalog.sections_words_stored")).toBeGreaterThan(0);
    await cat.apply({
      commit: "2".repeat(40),
      removed: [],
      notes: Array.from({ length: 250 }, (_, n) => note(n + 10)),
    });
    expect(await pending("catalog.sections_words_stored")).toBe(0);
    expect(await pending("catalog.sections_words")).toBe(0);
  });
});

/**
 * The word search's stored column on a directory written before it.
 * Both halves: a reader of a schema without the column says
 * so (the server then treats the directory as unavailable, instead of
 * failing every word search), and the writer's next `ensure` adds the
 * column to the rows already there, filled, without reading them again:
 * the search finds an existing row at once.
 */
describe("the stored words column on an older directory", () => {
  const DB = "taflux_cat_words_upgrade";
  let admin: pg.Client;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${DB}`);
  });
  afterAll(async () => {
    await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await admin.end();
  });

  it("is reported missing, then added and filled by the next ensure", async () => {
    const first = new PostgresCatalog(urlFor(null, DB));
    await first.apply({
      commit: "3".repeat(40),
      removed: [],
      notes: [
        {
          path: "u/a.md",
          bundle_id: "bnd_u",
          title: "a",
          own_title: false,
          unaddressed: 0,
          type: null,
          proposal_for: null,
          blob: "7".repeat(40),
          fingerprint: "",
          agent_sources: [],
          sections: [section("sec-u00001", { body: "Die Ärger-Regel" })],
          links: [],
          terms: [],
        },
      ],
    });
    await first.close();
    // The directory as an older version left it.
    const db = new pg.Client({ connectionString: urlFor(null, DB) });
    await db.connect();
    await db.query("ALTER TABLE catalog.sections DROP COLUMN words, DROP COLUMN waits");
    const reader = new PostgresCatalog(urlFor(null, DB), { readOnly: true });
    expect(await reader.hasStoredWords()).toBe(false);
    // The index service's next pass (a new process: `ensure` once each).
    const writer = new PostgresCatalog(urlFor(null, DB));
    await writer.ensure();
    expect(await reader.hasStoredWords()).toBe(true);
    const found = await reader.findSections({
      readable: ["bnd_u"],
      words: ["ärger"],
      roles: { contradiction: [], exception: [] },
    });
    expect(found.rows.map((r) => r.section_id)).toEqual(["sec-u00001"]);
    await db.end();
    await reader.close();
    await writer.close();
  });
});

/**
 * The waiting sections from their indexes (measured at
 * 1 million sections with 1 000 waiting: the review view 5.2–5.8 s before,
 * 66–93 ms after). Both halves in one test: the rows are those the rule
 * names (not confirmed; an open proposal; with a cut-off, a classification
 * confirmed before it or never; nothing else), and PostgreSQL can read
 * them from the indexes `sections_waiting` and `sections_class_confirmed`
 * (with sequential scans switched off, the plan names both). The second
 * half fails when the query's text and the index's no longer match, which
 * on a small table nothing else would show.
 */
describe("the waiting sections, from their indexes", () => {
  const DB = "taflux_cat_waiting";
  let admin: pg.Client;
  let cat: PostgresCatalog;
  const roles = { contradiction: [], exception: [] };
  const sec = (id: string, review: Record<string, unknown> | null) =>
    section(id, { review } as Partial<CatalogNote["sections"][number]>);

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${DB}`);
    cat = new PostgresCatalog(urlFor(null, DB));
    await cat.apply({
      commit: "8".repeat(40),
      removed: [],
      notes: [
        {
          path: "w/a.md",
          bundle_id: "bnd_w",
          title: "a",
          own_title: false,
          unaddressed: 0,
          type: null,
          proposal_for: null,
          blob: "9".repeat(40),
          fingerprint: "",
          agent_sources: [],
          links: [],
          terms: [],
          sections: [
            sec("sec-w00001", { trust: "unconfirmed", classification_confirmed_at: "2026-10-01" }),
            sec("sec-w00002", {
              trust: "confirmed",
              classification_confirmed_at: "2026-10-01",
              proposed_changes: [{ by: "agent" }],
            }),
            sec("sec-w00003", { trust: "confirmed", classification_confirmed_at: "2026-01-01" }),
            sec("sec-w00004", { trust: "confirmed" }),
            sec("sec-w00005", { trust: "confirmed", classification_confirmed_at: "2026-10-01" }),
            sec("sec-w00006", null),
          ],
        },
      ],
    });
  });
  afterAll(async () => {
    await cat.close();
    await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await admin.end();
  });

  it("are the rows the rule names, and the indexes can serve the query", async () => {
    const ids = async (since?: string) =>
      (await cat.findSections({ readable: ["bnd_w"], roles, waiting: { since } })).rows.map((r) => r.section_id).sort();
    expect(await ids()).toEqual(["sec-w00001", "sec-w00002"]);
    expect(await ids("2026-06-01")).toEqual(["sec-w00001", "sec-w00002", "sec-w00003", "sec-w00004"]);
    expect(await cat.reviewCounts(["bnd_w"], [], "2026-06-01")).toEqual({ waiting: 4, others: 0, imports: 0 });

    const db = new pg.Client({ connectionString: urlFor(null, DB) });
    await db.connect();
    try {
      await db.query("SET enable_seqscan = off");
      const plan = (
        await db.query<{ "QUERY PLAN": string }>(
          // The query's own condition (waitingSql), without the bundle
          // filter: on six rows PostgreSQL would read them through the
          // bundle's index, which says nothing here.
          `EXPLAIN SELECT count(*) FROM catalog.sections s WHERE ${waitingSql("$1")}`,
          ["2026-06-01"],
        )
      ).rows
        .map((r) => r["QUERY PLAN"])
        .join("\n");
      expect(plan).toContain("sections_waiting");
      expect(plan).toContain("sections_class_confirmed");
    } finally {
      await db.end();
    }
  });
});

/**
 * Where a rule holds, in the directory (layout 6, ADR 0036). Both halves:
 * a contradiction between two local rules of different bundles marks
 * neither row and counts as `parallel` where it is hidden; the same edge
 * with one side `shared` is a contradiction. It marks only the local side
 * (layout 9, ADR 0049), and at the shared side it does not block
 * (`blocks: false`).
 */
describe("a contradiction between two local rules of different bundles", () => {
  const DB = "taflux_cat_scope";
  let admin: pg.Client;
  let cat: PostgresCatalog;
  const roles = { contradiction: ["widerspricht"], exception: [] };
  const note = (
    path: string,
    bundle: string,
    id: string,
    scope: "local" | "shared",
    links: CatalogNote["links"] = [],
  ): CatalogNote => ({
    path,
    bundle_id: bundle,
    title: path,
    own_title: false,
    unaddressed: 0,
    type: null,
    proposal_for: null,
    blob: "4".repeat(40),
    fingerprint: "",
    agent_sources: [],
    links,
    terms: [],
    sections: [section(id, { validity: "current", scope } as Partial<CatalogNote["sections"][number]>)],
  });
  const edge = (to: string, bundle: string): CatalogNote["links"] => [
    {
      src_section_id: "sec-s00001",
      kind: "edge",
      rel: "widerspricht",
      state: "confirmed",
      origin: "stored",
      dst_bundle_id: bundle,
      dst_section_id: to,
    },
  ];

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${DB}`);
    cat = new PostgresCatalog(urlFor(null, DB));
  });
  afterAll(async () => {
    await cat.close();
    await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await admin.end();
  });

  for (const [farScope, inForce] of [
    ["local", false],
    ["shared", true],
  ] as const) {
    it(`with the other side ${farScope}: ${inForce ? "a contradiction" : "none"}`, async () => {
      await cat.apply({
        commit: (inForce ? "5" : "6").repeat(40),
        removed: [],
        replaceAll: true,
        notes: [
          note("a/s.md", "bnd_a", "sec-s00001", "local", edge("sec-t00001", "bnd_b")),
          note("b/t.md", "bnd_b", "sec-t00001", farScope),
        ],
      });
      const rows = (await cat.findSections({ readable: ["bnd_a", "bnd_b"], roles })).rows;
      expect(rows.map((r) => [r.section_id, r.contradicted])).toEqual([
        ["sec-s00001", inForce],
        ["sec-t00001", false],
      ]);
      const hidden = await cat.hiddenPrecedence(
        [{ path: "a/s.md", section_id: "sec-s00001" }],
        ["bnd_a"],
        ["widerspricht"],
      );
      expect(hidden.map((h) => [h.in_force, h.blocks])).toEqual([[inForce, true]]);
      // From the far side, which reads only its own bundle.
      const far = await cat.hiddenPrecedence(
        [{ path: "b/t.md", section_id: "sec-t00001" }],
        ["bnd_b"],
        ["widerspricht"],
      );
      expect(far.map((h) => [h.in_force, h.blocks])).toEqual([[inForce, farScope === "local"]]);
    });
  }
});
