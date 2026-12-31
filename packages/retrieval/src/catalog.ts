import pg from "pg";

/**
 * The directory of the most closed trust space (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md Teil C, §3, §9.2, §9.5; Schritt 6).
 *
 * Every note and every section of the main repository, also what no search
 * may find (sections in quarantine), for the lists of the server and the
 * editor: the review list, quarantine, «which file holds sec-…», «who
 * points here». Written only by the index service, in the database of the
 * most closed trust space, never in a filtering space's (Entscheid 27:
 * only the main repository is read).
 *
 * Derived from git like everything in the database (§8): it may be dropped
 * at any time; the index service reads everything again.
 *
 * Every reading query takes the bundles the asker may read as a required
 * argument (ADR 0009); the tripwire test (ADR 0022) holds every query here
 * to it.
 */

export const CATALOG_REPO_MAIN = "main";
/**
 * Raised when what the index service writes into a row changes; a
 * directory written with another value is read anew (2: has_proposals and
 * origin; 3: Schritt 10: `verified_at` is the
 * latest human confirmation by time, as `derive.ts` takes it, not the last
 * line of the list; the note title is the one `list_notes` gives, with
 * `own_title`; 4: the review facts per section, `review`, so the review
 * list needs no file; 5: `review_interval` is the section's
 * or note's own, never the vocabulary's default, ADR 0034;
 * 6: `scope`, where a section's rule holds, its own or its bundle's, ADR 0036;
 * 7: `last_valid_at`, the latest confirmation that
 * counts for the current text, by a person or an internal run, for the
 * review cycle, Aufgabe D; 8: `links.approval`, an exception's
 * approval as `indexedApproval` stores it, ADR 0047; 9:
 * `scope` is the bundle's only, a section's own no longer counts, ADR 0049;
 * 10: the header under `x-taflux-state` and ids from 4 digits, ADR 0097 and
 * ADR 0099; 11: `notes.fingerprint` and `notes.agent_sources`, ADR 0133).
 *
 * Also when only the reading of a note changes: the comparison with git sees
 * the same files, so rows an older code wrote without the sections it could
 * not read would stay (`mcp-server/test/index-format.test.ts`).
 */
export const CATALOG_LAYOUT = 11;

/** Marks the waiting condition among the WHERE clauses (findSections). */
const WAITING_HEAD = "/* waiting */";

/**
 * The part of "waits for review" that does not depend on the query: not
 * confirmed, or with an open proposal. Written without a table alias: it
 * is the definition of the stored column `waits` (schema below), which
 * PostgreSQL computes when a row is written.
 */
const WAITING_ALWAYS = `COALESCE(review IS NOT NULL
            AND ((review->>'trust') <> 'confirmed'
                 OR jsonb_array_length(COALESCE(review->'proposed_changes', '[]'::jsonb)) > 0), false)`;

/**
 * A section waits for review (layout 4): not confirmed, or with an open
 * proposal, or, with a `since` (SQL text, a parameter or NULL), with a
 * classification confirmed before it or never. Compared as text, as
 * review-queue.ts compares (`<` on the header's strings).
 *
 * The first part is the stored column `waits`, with a
 * partial index (an index over only the rows that wait), and the part
 * that depends on `since` has an index of its own: PostgreSQL reads only
 * the waiting rows. Measured at 1 million
 * sections with 1 000 waiting: the review view 5.2–5.8 s, its counts
 * 0.6–0.7 s. A partial index on the condition itself was tried first: the
 * planner took `review IS NOT NULL` out of it, no longer matched the
 * index's predicate, guessed a third of all rows waiting, and read the
 * whole table. A column has statistics of its own, so the guess is right.
 * The meaning is the same: R AND (A OR B OR C) is (R AND (A OR B)) OR
 * (R AND C), and `waits` is R AND (A OR B).
 */
export function waitingSql(since: string): string {
  return `${WAITING_HEAD} (s.waits
          OR (${since}::text IS NOT NULL AND s.review IS NOT NULL
              AND ((s.review->>'classification_confirmed_at') IS NULL
                   OR (s.review->>'classification_confirmed_at') COLLATE "C" < ${since}::text COLLATE "C")))`;
}

/**
 * What a person can settle in the review list (ADR 0125), as bundle ids and
 * the names `last_change_by` may hold for her. The caller works the bundles
 * out from her roles AND the reader groups; each query compares with the
 * readable bundles as well.
 */
export interface Settler {
  /** Bundles where she confirms. */
  confirm: readonly string[];
  /** Of them, those with the four-eyes principle (ADR 0020). */
  fourEyes: readonly string[];
  /** Bundles where she changes: there she answers an agent's proposal. */
  change: readonly string[];
  names: readonly string[];
}

/**
 * Whether the person can settle a section `s`: confirm it, not being its
 * last author under four eyes, or answer a proposal. Columns of the row
 * itself, so no other table is read.
 */
function settledBySql(who: Settler, p: (v: unknown) => string): string {
  return `((s.bundle_id = ANY(${p([...who.confirm])}::text[])
            AND NOT (s.bundle_id = ANY(${p([...who.fourEyes])}::text[])
                     AND COALESCE(s.last_change_by = ANY(${p([...who.names])}::text[]), false)))
           OR (s.bundle_id = ANY(${p([...who.change])}::text[]) AND s.has_proposals))`;
}

/** Notes written or removed in one pass from which the tables are analysed. */
const ANALYZE_AFTER = 200;

/**
 * The text a word search looks in, and how both sides are made comparable
 * (Schritt 10: German and French special
 * characters must match without fail).
 *
 * - `normalize(…, NFC)`: «é» may be stored as one character or as «e» plus
 *   a combining accent (macOS often writes the second). Without it a word
 *   typed one way does not find the text written the other way.
 * - `lower(… COLLATE "und-x-icu")`: the ICU root rules for upper and lower
 *   case, the same Unicode rules the browser's `toLowerCase` uses (checked:
 *   «ÄÖÜ ÀÂÇÉÈÊËÎÏÔŒÙÛŸ Æ ẞ İ» comes out identical). Without the explicit
 *   collation `lower` follows the database's own locale; in a database
 *   created with the locale `C` it leaves «Ä» upper case, and «ärger» would
 *   not find «Ärger».
 *
 * The caller folds each word the same way in JavaScript
 * (`word.normalize("NFC").toLowerCase()`), and the editor its own text
 * (`wordHits`); a test holds the three equal. The folded
 * text is the stored column `catalog.sections.words`, which PostgreSQL
 * computes with exactly this expression when a row is written (schema
 * below); the search compares with the column.
 */
export const CATALOG_WORDS_SQL = "s.words";

/** The fold of a search word, as `CATALOG_WORDS_SQL` folds the text. */
export function foldWord(word: string): string {
  return word.normalize("NFC").toLowerCase();
}

const UMLAUTS: Record<string, string> = { ä: "ae", ö: "oe", ü: "ue", ß: "ss" };

/**
 * A word made comparable with a file or folder name: names are written
 * without umlauts and accents (ADR 0063), so «lüftung» must find
 * `lueftungstechnik`. Copy of `foldName` in the editor (folder-tree.ts); a
 * test holds both equal, and one holds `nameFoldSql` equal to this.
 */
export function foldName(text: string): string {
  return [...text.normalize("NFC")]
    .map((ch) => {
      const lower = ch.toLowerCase();
      return UMLAUTS[lower] ?? lower.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    })
    .join("");
}

/** `foldName` in SQL, for the text a word is looked for in. */
const nameFoldSql = (expr: string): string => {
  const lower = `lower(normalize(${expr}, NFC) COLLATE "und-x-icu")`;
  const plain = Object.entries(UMLAUTS).reduce((sql, [from, to]) => `replace(${sql}, '${from}', '${to}')`, lower);
  return `regexp_replace(normalize(${plain}, NFD), '[\\u0300-\\u036f]', '', 'g')`;
};

/** The schema; idempotent. Grants for the reader at the end (ADR 0022). */
export const CATALOG_SCHEMA_SQL = `
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE SCHEMA IF NOT EXISTS catalog;
CREATE TABLE IF NOT EXISTS catalog.repos (
  repo_id        text PRIMARY KEY,
  kind           text NOT NULL,
  trust_space    text,
  indexed_commit text
);
CREATE TABLE IF NOT EXISTS catalog.notes (
  note_id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  repo_id      text NOT NULL REFERENCES catalog.repos ON DELETE CASCADE,
  path         text NOT NULL,
  bundle_id    text NOT NULL DEFAULT '',
  title        text NOT NULL,
  type         text,
  proposal_for text,
  blob         text NOT NULL,
  commit       text NOT NULL,
  UNIQUE (repo_id, path)
);
CREATE INDEX IF NOT EXISTS notes_bundle ON catalog.notes (bundle_id);
CREATE INDEX IF NOT EXISTS notes_proposal ON catalog.notes (proposal_for)
  WHERE proposal_for IS NOT NULL;
CREATE TABLE IF NOT EXISTS catalog.sections (
  note_id        bigint NOT NULL REFERENCES catalog.notes ON DELETE CASCADE,
  section_id     text   NOT NULL,
  bundle_id      text   NOT NULL,
  position       integer NOT NULL,
  depth          integer NOT NULL,
  title          text    NOT NULL,
  body           text    NOT NULL,
  type           text,
  validity       text NOT NULL,
  superseded_by  text,
  tier           text NOT NULL,
  classification text NOT NULL,
  classification_confirmed_at timestamptz,
  curation       text NOT NULL,
  owner          text,
  review_interval text,
  trust          text NOT NULL,
  okf            text NOT NULL,
  fingerprint    text NOT NULL,
  quarantine_by   text,
  quarantine_at   timestamptz,
  reopened_reason text,
  reopened_at     timestamptz,
  verified_by     text,
  verified_at     timestamptz,
  last_change_by   text,
  last_change_at   timestamptz,
  last_change_hash text,
  agent_rewrite_of text,
  PRIMARY KEY (note_id, section_id)
);
-- Since 2026-11-21 (Schritt 7, decided by the user): what the review list
-- needs beyond §9.5. Whether an agent proposes a change (the proposals
-- themselves stay in the file), and the section's origin ('import', …).
ALTER TABLE catalog.sections ADD COLUMN IF NOT EXISTS has_proposals boolean NOT NULL DEFAULT false;
ALTER TABLE catalog.sections ADD COLUMN IF NOT EXISTS origin text;
-- Since layout 6 (2026-11-23, ADR 0036): where the section's rule holds
-- (local | shared). Since layout 9 (2026-11-27, ADR 0049) its bundle's
-- only. A contradiction between two local sections of different bundles is
-- none (contradictionInForce); one between a shared and a local rule of
-- different bundles blocks only the local one (contradictionBlocks).
ALTER TABLE catalog.sections ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'shared';
-- Since layout 7 (2026-11-23, Aufgabe D): the latest confirmation that
-- counts for the current text (derive.ts: a person's or an internal run's
-- \`verified\` entry for this text, after the last reopening). The review
-- cycle is due from it plus the review interval; the interval is added at
-- the query (the vocabulary's default for a type is not stored, ADR 0034).
-- \`verified_at\` cannot serve: it is a person's confirmation only, also of
-- an older text.
ALTER TABLE catalog.sections ADD COLUMN IF NOT EXISTS last_valid_at timestamptz;
-- The layout of the rows; another value than the code's means: read all again.
ALTER TABLE catalog.repos ADD COLUMN IF NOT EXISTS layout integer;
CREATE INDEX IF NOT EXISTS sections_id ON catalog.sections (section_id);
CREATE INDEX IF NOT EXISTS sections_bundle
  ON catalog.sections (bundle_id, validity, trust);
CREATE INDEX IF NOT EXISTS sections_quar
  ON catalog.sections (quarantine_by, quarantine_at)
  WHERE quarantine_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS sections_due ON catalog.sections (bundle_id, verified_at)
  WHERE validity = 'current';
CREATE INDEX IF NOT EXISTS sections_words ON catalog.sections
  USING gin ((title || ' ' || body) gin_trgm_ops);
-- The editor's word search (CATALOG_WORDS_SQL). Since 2026-11-22 the
-- folded text is a stored column, computed by PostgreSQL when a row is
-- written; the index is on the column. Until then the search folded the
-- text of every row anew in each query (an expression index,
-- \`sections_words_folded\`, helped only to find the page, not to count):
-- counting the rows with a frequent word took 35 ms at 2 000 notes, from
-- the column 2.3 ms. Adding the column to a filled table rewrites it once
-- (seconds at 60 000 sections, the table locked meanwhile); nothing is
-- read again from git. The text lies in the table twice since.
ALTER TABLE catalog.sections ADD COLUMN IF NOT EXISTS words text
  GENERATED ALWAYS AS (lower(normalize(title || ' ' || body || ' ' || section_id, NFC) COLLATE "und-x-icu")) STORED;
CREATE INDEX IF NOT EXISTS sections_words_stored ON catalog.sections
  USING gin (words gin_trgm_ops);
DROP INDEX IF EXISTS catalog.sections_words_folded;
-- Since 2026-11-22 (measured at 2 000 and 20 000 notes): the lists' order,
-- read from an index. With them a page of the list walks the notes in the
-- order shown (ICU, as findSections sorts) and their sections by position,
-- and stops after the page. Without them every readable row was joined and
-- sorted for each page: 22 ms at 2 000 notes, about 300 ms at 20 000.
CREATE INDEX IF NOT EXISTS notes_order
  ON catalog.notes ((path COLLATE "und-x-icu"), path);
CREATE INDEX IF NOT EXISTS sections_order ON catalog.sections (note_id, position);
-- Since Schritt 10: whether the note's header carries a title of its own;
-- the lists say «untitled» otherwise (editor: hasOwnTitle).
ALTER TABLE catalog.notes ADD COLUMN IF NOT EXISTS own_title boolean NOT NULL DEFAULT false;
-- Since Schritt 10: how many sections of the note have no stored id (text
-- written outside taflux); the quarantine view lists such notes for a person.
ALTER TABLE catalog.notes ADD COLUMN IF NOT EXISTS unaddressed integer NOT NULL DEFAULT 0;
-- Since layout 11 (ADR 0133): what read_note gives an agent beside the
-- sections, so it needs no file. The sources are stored as an agent may see
-- them: which section names which source is in the text, not in a column.
ALTER TABLE catalog.notes ADD COLUMN IF NOT EXISTS fingerprint text NOT NULL DEFAULT '';
ALTER TABLE catalog.notes ADD COLUMN IF NOT EXISTS agent_sources jsonb NOT NULL DEFAULT '[]'::jsonb;
-- Since Schritt 10: the latest human confirmation exactly as derive.ts
-- gives it (last_reviewed), as text, so the editor shows the same
-- instant it showed before. verified_at holds the same instant as a
-- time, for comparing.
ALTER TABLE catalog.sections ADD COLUMN IF NOT EXISTS last_reviewed text;
-- Since layout 4 (Schritt 10, 2026-11-21): what the review list shows of a
-- current section outside quarantine, as the file header gives it (texts
-- verbatim, review-queue.ts ReviewFacts); NULL for any other section.
-- Written by the index service; the list reads it instead of every file.
ALTER TABLE catalog.sections ADD COLUMN IF NOT EXISTS review jsonb;
-- Since 2026-11-22 (measured at 1 million sections, 1 000 of them
-- waiting): the waiting sections, for the review view and its counts
-- (waitingSql). \`waits\` is what waits whatever the query, computed by
-- PostgreSQL when a row is written; the partial index holds only those
-- rows. The second index serves the part that depends on the query's
-- cut-off (a classification confirmed before it, or never); not partial,
-- since PostgreSQL keeps statistics for the expression only so and would
-- otherwise guess a third of all rows before the cut-off. Without them
-- every review query checked every section: 5.2–5.8 s for the review
-- view. Adding the column to a filled table rewrites it once, as for
-- \`words\` above; nothing is read again from git.
ALTER TABLE catalog.sections ADD COLUMN IF NOT EXISTS waits boolean
  GENERATED ALWAYS AS (${WAITING_ALWAYS}) STORED;
CREATE INDEX IF NOT EXISTS sections_waiting ON catalog.sections (note_id, section_id)
  WHERE waits;
CREATE INDEX IF NOT EXISTS sections_class_confirmed
  ON catalog.sections (((review->>'classification_confirmed_at') COLLATE "C"));
CREATE TABLE IF NOT EXISTS catalog.links (
  note_id        bigint NOT NULL REFERENCES catalog.notes ON DELETE CASCADE,
  src_section_id text   NOT NULL,
  src_bundle_id  text   NOT NULL,
  kind           text   NOT NULL,
  rel            text,
  state          text,
  origin         text,
  dst_bundle_id  text,
  dst_section_id text   NOT NULL
);
CREATE INDEX IF NOT EXISTS links_dst ON catalog.links (dst_section_id);
-- Since Schritt 10 (Stufe 4): the reason given for an edge (shown under an
-- open note, also at the far end), and the order of the links within their
-- note, so a list of edges comes out in the order of the file.
ALTER TABLE catalog.links ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE catalog.links ADD COLUMN IF NOT EXISTS ord integer NOT NULL DEFAULT 0;
-- Since layout 8 (2026-11-26, ADR 0047): an exception's approval, times and
-- fingerprints only (\`indexedApproval\`); compared with the two sections'
-- fingerprints when read.
ALTER TABLE catalog.links ADD COLUMN IF NOT EXISTS approval text;
CREATE INDEX IF NOT EXISTS links_src ON catalog.links (note_id, src_section_id);
-- The few exceptions and contradictions among all edges (ADR 0114), read
-- after every commit.
CREATE INDEX IF NOT EXISTS links_rel ON catalog.links (rel) WHERE kind = 'edge' AND origin = 'stored';
CREATE TABLE IF NOT EXISTS catalog.section_terms (
  note_id    bigint NOT NULL REFERENCES catalog.notes ON DELETE CASCADE,
  section_id text,
  bundle_id  text NOT NULL,
  kind       text NOT NULL,
  term       text NOT NULL
);
CREATE INDEX IF NOT EXISTS section_terms_term
  ON catalog.section_terms (kind, term, bundle_id);
CREATE INDEX IF NOT EXISTS section_terms_note ON catalog.section_terms (note_id);
-- The rolling check per bundle (ADR 0064): when each bundle was last
-- checked, at which commit, and what was found. Numbers only. '' is the
-- unit of notes outside every bundle and rows of bundles that are gone.
CREATE TABLE IF NOT EXISTS catalog.bundle_checks (
  bundle_id  text PRIMARY KEY,
  path       text NOT NULL,
  checked_at timestamptz NOT NULL,
  commit     text NOT NULL,
  differing  integer NOT NULL,
  repaired   integer NOT NULL,
  doubled    integer NOT NULL
);
INSERT INTO catalog.repos (repo_id, kind) VALUES ('${CATALOG_REPO_MAIN}', 'main')
  ON CONFLICT (repo_id) DO NOTHING;
`;

/**
 * The reader of the database (named like it, as in READER_RIGHTS_SQL)
 * reads the five tables of the directory and the results of the check per
 * bundle (ADR 0064), by name (ADR 0022).
 */
export const CATALOG_READER_RIGHTS_SQL = `
DO $taflux$
DECLARE reader text := current_database();
BEGIN
  IF reader <> current_user
     AND EXISTS (SELECT FROM pg_roles WHERE rolname = reader) THEN
    EXECUTE format('GRANT USAGE ON SCHEMA catalog TO %I', reader);
    EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA catalog FROM %I', reader);
    EXECUTE format('GRANT SELECT ON catalog.repos, catalog.notes, catalog.sections, catalog.links, catalog.section_terms, catalog.bundle_checks TO %I', reader);
  END IF;
END
$taflux$`;

/** The last check of one bundle (ADR 0064). */
export interface BundleCheck {
  bundle_id: string;
  path: string;
  /** ISO time. */
  checked_at: string;
  commit: string;
  /** Notes that differ from git, summed over the spaces and the directory. */
  differing: number;
  /** Of them, notes of the directory read again (ADR 0064, decision 2). */
  repaired: number;
  /** Section ids that appear twice in a note. */
  doubled: number;
}

/** One section as the index service writes it. Empty is `null`. */
export interface CatalogSection {
  section_id: string;
  position: number;
  depth: number;
  title: string;
  body: string;
  type: string | null;
  validity: string;
  superseded_by: string | null;
  tier: string;
  classification: string;
  classification_confirmed_at: string | null;
  curation: string;
  owner: string | null;
  review_interval: string | null;
  trust: string;
  okf: string;
  fingerprint: string;
  quarantine_by: string | null;
  quarantine_at: string | null;
  reopened_reason: string | null;
  reopened_at: string | null;
  verified_by: string | null;
  verified_at: string | null;
  last_change_by: string | null;
  last_change_at: string | null;
  last_change_hash: string | null;
  agent_rewrite_of: string | null;
  has_proposals: boolean;
  origin: string | null;
  /** Where the rule holds (layout 6, ADR 0036); absent: `shared`. */
  scope?: "local" | "shared";
  /** `derive.ts` `last_reviewed`, verbatim; `verified_at` is the same instant. */
  last_reviewed: string | null;
  /**
   * The latest confirmation that counts for the current text, by a person
   * or an internal run (layout 7): what `stale_after` is counted from.
   */
  last_valid_at: string | null;
  /** Review facts (layout 4); null unless current and outside quarantine. */
  review?: Record<string, unknown> | null;
}

export interface CatalogLink {
  src_section_id: string;
  kind: "edge" | "reference";
  rel: string | null;
  state: string | null;
  origin: string | null;
  dst_bundle_id: string | null;
  dst_section_id: string;
  /** The reason given for a stored edge (`edges[].note`). */
  note?: string | null;
  /** ADR 0047: `indexedApproval` of the edge, or null. */
  approval?: string | null;
}

export interface CatalogTerm {
  section_id: string | null;
  kind: string;
  term: string;
}

export interface CatalogNote {
  path: string;
  bundle_id: string;
  /** As `list_notes` gives it: header title, first h1, else the path. */
  title: string;
  /** The header carries a non-blank title of its own. */
  own_title: boolean;
  /** Sections without a stored id (text written outside taflux). */
  unaddressed: number;
  type: string | null;
  proposal_for: string | null;
  blob: string;
  /** `noteFingerprint` of the file, the base for `set_source`. */
  fingerprint: string;
  /** The sources an agent may see: without those only sections in quarantine name (ADR 0128). */
  agent_sources: OutlineSource[];
  sections: CatalogSection[];
  links: CatalogLink[];
  terms: CatalogTerm[];
}

/** One entry of a note's `sources`, as an agent gets it. */
export interface OutlineSource {
  id: string;
  title?: string;
  resource?: string;
}

/** How a note is built, for an agent (ADR 0133): no text, and nothing in quarantine. */
export interface NoteOutline {
  file: string;
  title: string;
  type?: string;
  fingerprint: string;
  sources: OutlineSource[];
  sections: {
    section_id: string;
    title: string;
    depth: number;
    /** Characters of the text. */
    length: number;
    state: { classification: string; validity: string; tier: string; trust: string; type?: string };
  }[];
}

export interface CatalogChange {
  commit: string;
  /** Empty the directory first (full pass). */
  replaceAll?: boolean;
  /** Paths no longer in the repository. */
  removed: string[];
  /** Notes written anew (replacing their earlier rows). */
  notes: CatalogNote[];
}

/** A full pass of the directory written in portions (`PostgresCatalog.beginFullWrite`, ADR 0067). */
export interface CatalogFullWrite {
  /** One portion of notes, read at `commit`. */
  add(notes: readonly CatalogNote[], commit: string): Promise<void>;
  /** Moves the marker to `commit` and commits; closed afterwards. */
  finish(commit: string): Promise<void>;
  /** ROLLBACK; nothing of the pass stays. Does nothing once closed. */
  abort(): Promise<void>;
}

/** What `findSections` filters by (Schritt 10). Words come folded (`foldWord`). */
export interface CatalogFind {
  readable: readonly string[];
  words?: readonly string[];
  /**
   * Words for choosing an edge's target (Stufe 4, `findTargets` in the
   * editor): each a part of the section's title, its note's title, the
   * note's folder path or the section id. Not the text.
   */
  targetWords?: readonly string[];
  /** Leave this one section out (the edge's own end). */
  except?: { path: string; section_id: string };
  /** The section's own type. */
  types?: readonly string[];
  classification?: readonly string[];
  validity?: readonly string[];
  tier?: readonly string[];
  curation?: readonly string[];
  trust?: readonly string[];
  /** Navigation folders (`folderOf`): the folder or one below it. */
  folders?: readonly string[];
  /** Keep sections never confirmed by a human, or last before this instant. */
  confirmedBefore?: string;
  /** Only sections in quarantine. */
  quarantined?: boolean;
  /** Only these sections (the review list's). */
  only?: readonly { path: string; section_id: string }[];
  /**
   * Leave the texts out (`body` empty): for joining many rows when only
   * one page of them is shown (the review view, Schritt 10).
   */
  noBody?: boolean;
  /**
   * Only the sections that wait for review (layout 4): not confirmed, or
   * with an open proposal, or (with `since`) with a classification
   * confirmed before `since` or never. Compared as text, as
   * review-queue.ts compares (`<` on the header's strings). The rows carry
   * `review`, the stored facts.
   */
  waiting?: { since?: string | undefined };
  /**
   * The review view's order and page, in the database (Schritt 10; with
   * `waiting`). Imports are left out (held back until retrieval surfaces
   * them; the editor surfaces none). Each row gets its `category`, as
   * `categoryOf` (find-sections.ts) gives it, «contradiction» first; a
   * document's urgency is the first category among all its rows before
   * any filter. Ordered by urgency, then note title and file in the
   * collation of `collation` (an ICU collation name checked by the
   * caller, `collationFor`), then document order.
   */
  reviewOrder?: {
    /** The categories in the order of urgency. */
    categories: readonly string[];
    /** Only rows of these categories. */
    reasons?: readonly string[];
    collation: string;
    /**
     * Only what this person can settle (ADR 0125); the answer then counts
     * the other waiting rows that pass the filters in `others`. A
     * document's urgency comes from her rows only.
     */
    settler?: Settler;
  };
  /** Only sections touched by a live contradiction. */
  contradictedOnly?: boolean;
  /** The relation names that mean a contradiction, an exception. */
  roles: { contradiction: readonly string[]; exception: readonly string[] };
  /** Absent: every row. */
  limit?: number;
  offset?: number;
}

export interface CatalogFindRow {
  /** With `reviewOrder` only. */
  category?: string;
  path: string;
  note_title: string;
  own_title: boolean;
  section_id: string;
  position: number;
  depth: number;
  title: string;
  body: string;
  type: string | null;
  validity: string;
  tier: string;
  classification: string;
  curation: string;
  trust: string;
  last_reviewed: string | null;
  quarantine_by: string | null;
  quarantine_at: string | null;
  contradicted: boolean;
  exception: boolean;
  /** With `waiting` only: who changed the section last (ADR 0020). */
  last_change_by?: string | null;
}

export interface CatalogOverview {
  notes: number;
  /** Notes per navigation folder (`folderOf`; '' for the top). */
  folders: { folder: string; notes: number }[];
  /** The sections' own types, unordered. */
  kinds: string[];
  /** Notes with text written outside taflux. */
  unaddressed: { path: string; title: string; unaddressed: number; bundle_id: string }[];
}

/** What `browseNotes` lists: the notes directly in a folder, or by name. */
export interface CatalogBrowse {
  readable: readonly string[];
  /** The notes directly in this navigation folder (`folderOf`). */
  folder?: string;
  /** Notes whose path or title holds every word; folded (`foldName`). */
  words?: readonly string[];
  /**
   * The inbox folder of each bundle, as a path with a trailing slash: what
   * lies there is left out of `below` (ADR 0093).
   */
  inboxes: readonly { bundle_id: string; prefix: string }[];
  limit: number;
  offset: number;
}

export interface CatalogBrowseRow {
  path: string;
  title: string;
  own_title: boolean;
  sections: number;
}

export interface CatalogIncomingRow {
  src_path: string;
  src_id: string;
  src_title: string;
  src_body: string;
  kind: "edge" | "reference";
  rel: string | null;
  state: string | null;
  note: string | null;
  dst_id: string;
}

export interface CatalogEdgeRow {
  src_path: string;
  src_id: string;
  src_title: string;
  dst_path: string;
  dst_id: string;
  dst_title: string;
  rel: string;
  state: string | null;
  /** Bundle and scope of each side, for ADR 0036 ('' = outside every bundle). */
  src_bundle: string;
  src_scope: string;
  dst_bundle: string;
  dst_scope: string;
  /** ADR 0047: the stored approval and the fingerprints of both ends. */
  approval: string | null;
  src_fp: string;
  dst_fp: string;
}

/**
 * One live contradiction edge (`contradictionEdges`). Path, id and title
 * are '' for an end in a bundle the asker may not read.
 */
export interface CatalogContradictionRow {
  src_bundle: string;
  src_path: string;
  src_id: string;
  src_title: string;
  src_scope: string;
  dst_bundle: string;
  dst_path: string;
  dst_id: string;
  dst_title: string;
  dst_scope: string;
  state: string | null;
}

/** One edge of `precedenceEdges`: its two ends, and what decides its kind. */
export interface PrecedenceEdgeRow {
  rel: string;
  /** ADR 0047: the stored approval of an exception across bundles. */
  approval: string | null;
  src_path: string;
  src_id: string;
  src_scope: "local" | "shared";
  src_bundle: string;
  src_fp: string;
  dst_path: string;
  dst_id: string;
  dst_scope: "local" | "shared";
  dst_bundle: string;
  dst_fp: string;
}

/** A section as a reading query returns it (bundle filter applied). */
export interface CatalogSectionRow {
  path: string;
  bundle_id: string;
  section_id: string;
  title: string;
  validity: string;
  trust: string;
  quarantine_by: string | null;
}

const SECTION_COLS = [
  "section_id",
  "position",
  "depth",
  "title",
  "body",
  "type",
  "validity",
  "superseded_by",
  "tier",
  "classification",
  "classification_confirmed_at",
  "curation",
  "owner",
  "review_interval",
  "trust",
  "okf",
  "fingerprint",
  "quarantine_by",
  "quarantine_at",
  "reopened_reason",
  "reopened_at",
  "verified_by",
  "verified_at",
  "last_change_by",
  "last_change_at",
  "last_change_hash",
  "agent_rewrite_of",
  "has_proposals",
  "origin",
  "scope",
  "last_reviewed",
  "review",
  "last_valid_at",
] as const;

export class PostgresCatalog {
  private readonly pool: pg.Pool;
  private ensured: Promise<void> | undefined;

  constructor(
    url: string,
    private readonly opts: { readOnly?: boolean } = {},
  ) {
    // The writer (index service) needs one connection at a time. A reader
    // serves the editor's lists, which ask several things at once after a
    // write (list, counts, open note, review list): with two connections
    // they waited for each other, up to eight seconds in a test
    // (Schritt 10). Eight, as the search index's reader has.
    this.pool = new pg.Pool({ connectionString: url, max: opts.readOnly ? 8 : 2 });
    // An idle connection the server closes must not end the process.
    this.pool.on("error", () => undefined);
  }

  /** Creates schema and rights (writer only); once per process. */
  ensure(): Promise<void> {
    if (this.opts.readOnly) return Promise.resolve();
    this.ensured ??= (async () => {
      const client = await this.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(hashtext('taflux_catalog_schema'))");
        await client.query(CATALOG_SCHEMA_SQL);
        await client.query(CATALOG_READER_RIGHTS_SQL);
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    })().catch((err) => {
      this.ensured = undefined;
      throw err;
    });
    return this.ensured;
  }

  /** «Read up to commit X» for the main repository; null before the first pass. */
  async indexedCommit(): Promise<string | null> {
    try {
      const res = await this.pool.query<{ indexed_commit: string | null }>(
        "SELECT indexed_commit FROM catalog.repos WHERE repo_id = $1",
        [CATALOG_REPO_MAIN],
      );
      return res.rows[0]?.indexed_commit ?? null;
    } catch {
      return null;
    }
  }

  /** Writes one pass in one transaction, with the marker (§8, Regel 3). */
  async apply(change: CatalogChange): Promise<void> {
    await this.ensure();
    const client = await this.pool.connect();
    try {
      await this.beginWrite(client, change.replaceAll === true);
      const gone = [...new Set([...change.removed, ...change.notes.map((n) => n.path)])];
      // After `replaceAll` nothing is left to delete (ADR 0067).
      if (gone.length && !change.replaceAll) {
        await client.query("DELETE FROM catalog.notes WHERE repo_id = $1 AND path = ANY($2)", [
          CATALOG_REPO_MAIN,
          gone,
        ]);
      }
      await insertNotes(client, change.notes, change.commit);
      await this.finishWrite(client, change.commit);
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    if (change.replaceAll || change.notes.length + change.removed.length >= ANALYZE_AFTER) {
      await this.afterManyRows();
    }
  }

  /**
   * A full pass in portions (ADR 0067), as `apply({ replaceAll: true })`
   * in one transaction, but the caller hands the notes portion by portion
   * and holds only one. After an error in `add`, `abort` rolls back.
   */
  async beginFullWrite(): Promise<CatalogFullWrite> {
    await this.ensure();
    const client = await this.pool.connect();
    try {
      await this.beginWrite(client, true);
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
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
      add: async (notes, commit) => {
        if (!open) throw new Error("this full write is closed");
        await insertNotes(client, notes, commit);
      },
      finish: async (commit) => {
        if (!open) throw new Error("this full write is closed");
        try {
          await this.finishWrite(client, commit);
        } catch (err) {
          await client.query("ROLLBACK").catch(() => undefined);
          throw err;
        } finally {
          end();
        }
        await this.afterManyRows();
      },
      abort: async () => {
        if (!open) return;
        await client.query("ROLLBACK").catch(() => undefined);
        end();
      },
    };
  }

  private async beginWrite(client: pg.PoolClient, replaceAll: boolean): Promise<void> {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('taflux_catalog_write'))");
    if (replaceAll) {
      await client.query("DELETE FROM catalog.notes WHERE repo_id = $1", [CATALOG_REPO_MAIN]);
    }
  }

  private async finishWrite(client: pg.PoolClient, commit: string): Promise<void> {
    await client.query("UPDATE catalog.repos SET indexed_commit = $2, layout = $3 WHERE repo_id = $1", [
      CATALOG_REPO_MAIN,
      commit,
      CATALOG_LAYOUT,
    ]);
    await client.query("COMMIT");
  }

  /**
   * After many new rows the planner's numbers are stale until autovacuum
   * runs (minutes): measured at 2000 notes, the review view
   * takes 1.7 s instead of 0.06 s for its join. ANALYZE takes about
   * 0.15 s there. A failure does not undo the pass: only slower.
   */
  private async afterManyRows(): Promise<void> {
    await this.pool
      .query("ANALYZE catalog.notes, catalog.sections, catalog.links, catalog.section_terms")
      .catch(() => undefined);
    // New rows of a GIN index (the word search, `sections_words*`) wait
    // in the index's pending list until a VACUUM moves them into the
    // index proper; ANALYZE does not. Until then the planner prices the
    // index as dear and reads every row instead: measured at 2 000 notes,
    // a rare word takes 30–40 ms instead of 0.2 ms, for as
    // long as autovacuum had not come by. `gin_clean_pending_list` does
    // only that move (no VACUUM of the table). Same rule as ANALYZE: a
    // failure leaves the search slower, never wrong.
    await this.pool
      .query(
        `SELECT gin_clean_pending_list('catalog.sections_words'::regclass),
                gin_clean_pending_list('catalog.sections_words_stored'::regclass)`,
      )
      .catch(() => undefined);
  }

  /**
   * The blob (git's checksum of the file) of one note at the commit the
   * directory has read, or null; for a note the asker may read only
   * (opening a note tells whether the file on disk is the
   * committed one without starting git, see note-context.ts).
   */
  async blobOf(path: string, readable: string[]): Promise<string | null> {
    const res = await this.pool.query<{ blob: string }>(
      `SELECT blob FROM catalog.notes
        WHERE repo_id = $1 AND path = $2 AND bundle_id = ANY($3)`,
      [CATALOG_REPO_MAIN, path, readable],
    );
    return res.rows[0]?.blob ?? null;
  }

  /**
   * Path → blob of every note: for the comparison with git (§8, Regel 3).
   * The index service only; no person asks this, so no bundle filter.
   */
  async blobs(): Promise<Map<string, string>> {
    const res = await this.pool.query<{ path: string; blob: string }>(
      "SELECT path, blob FROM catalog.notes WHERE repo_id = $1",
      [CATALOG_REPO_MAIN],
    );
    return new Map(res.rows.map((r) => [r.path, r.blob]));
  }

  /**
   * `blobs` for the notes of some bundles: the comparison with git after a
   * small pass, for the bundles it wrote (Regel 3 since ADR 0064). The
   * index service only.
   */
  async blobsOf(bundleIds: readonly string[]): Promise<Map<string, string>> {
    const res = await this.pool.query<{ path: string; blob: string }>(
      "SELECT path, blob FROM catalog.notes WHERE repo_id = $1 AND bundle_id = ANY($2)",
      [CATALOG_REPO_MAIN, [...bundleIds]],
    );
    return new Map(res.rows.map((r) => [r.path, r.blob]));
  }

  /** Records the check of one bundle (ADR 0064); the index service only. */
  async recordBundleCheck(c: BundleCheck): Promise<void> {
    await this.ensure();
    await this.pool.query(
      `INSERT INTO catalog.bundle_checks (bundle_id, path, checked_at, commit, differing, repaired, doubled)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (bundle_id) DO UPDATE SET path = EXCLUDED.path, checked_at = EXCLUDED.checked_at,
         commit = EXCLUDED.commit, differing = EXCLUDED.differing, repaired = EXCLUDED.repaired,
         doubled = EXCLUDED.doubled`,
      [c.bundle_id, c.path, c.checked_at, c.commit, c.differing, c.repaired, c.doubled],
    );
  }

  /**
   * The last check of these bundles (ADR 0064). Numbers and a date per
   * bundle id; the server shows them to admins only.
   */
  async bundleChecks(bundleIds?: readonly string[]): Promise<BundleCheck[]> {
    try {
      const res = await this.pool.query<BundleCheck & { checked_at: Date }>(
        `SELECT bundle_id, path, checked_at, commit, differing, repaired, doubled
           FROM catalog.bundle_checks
          WHERE $1::text[] IS NULL OR bundle_id = ANY($1)`,
        [bundleIds ? [...bundleIds] : null],
      );
      return res.rows.map((r) => ({ ...r, checked_at: new Date(r.checked_at).toISOString() }));
    } catch {
      // A database from before ADR 0064 has no table yet: nothing checked.
      return [];
    }
  }

  /**
   * How often each term is used, over the whole main repository, with the
   * paths in `except` left out (the caller counts those files itself,
   * because they changed since the marker). Numbers only, as
   * `list_vocabulary` has always given them (Schritt 7).
   */
  async termCounts(except: string[]): Promise<Map<string, number>> {
    const res = await this.pool.query<{ kind: string; term: string; n: string }>(
      `SELECT t.kind, t.term, count(*) AS n
         FROM catalog.section_terms t JOIN catalog.notes n USING (note_id)
        WHERE NOT (n.path = ANY($1))
        GROUP BY t.kind, t.term`,
      [except],
    );
    return new Map(res.rows.map((r) => [`${r.kind}\u0000${r.term}`, Number(r.n)]));
  }

  /** Paths of the notes that use a term (Schritt 7, part 2). Paths only. */
  async pathsWithTerm(kind: string, term: string): Promise<string[]> {
    const res = await this.pool.query<{ path: string }>(
      `SELECT DISTINCT n.path
         FROM catalog.section_terms t JOIN catalog.notes n USING (note_id)
        WHERE t.kind = $1 AND t.term = $2 ORDER BY n.path`,
      [kind, term],
    );
    return res.rows.map((r) => r.path);
  }

  /** Paths of the notes that point at one of these sections. Paths only. */
  async pathsLinkingTo(sectionIds: string[]): Promise<string[]> {
    if (sectionIds.length === 0) return [];
    const res = await this.pool.query<{ path: string }>(
      `SELECT DISTINCT n.path
         FROM catalog.links l JOIN catalog.notes n USING (note_id)
        WHERE l.dst_section_id = ANY($1) ORDER BY n.path`,
      [sectionIds],
    );
    return res.rows.map((r) => r.path);
  }

  /**
   * Paths of the notes that may hold an edge to one of these sections: those
   * that point at one (`catalog.links`), and those holding a section with
   * that id, whose headings give edges to it (structure; an id in several
   * notes). For the index service's small pass (ADR 0059): only these
   * notes' edges are rewritten when an id moves. Paths only.
   */
  async pathsWithEdgesTo(sectionIds: readonly string[]): Promise<string[]> {
    if (sectionIds.length === 0) return [];
    const res = await this.pool.query<{ path: string }>(
      `SELECT n.path FROM catalog.links l JOIN catalog.notes n USING (note_id)
        WHERE l.dst_section_id = ANY($1)
       UNION
       SELECT n.path FROM catalog.sections s JOIN catalog.notes n USING (note_id)
        WHERE s.section_id = ANY($1)`,
      [[...sectionIds]],
    );
    return res.rows.map((r) => r.path);
  }

  /**
   * Which of `candidates` are section ids somewhere in the repository,
   * leaving out the notes at `except` (to keep new ids unique in the whole
   * base, ADR 0099). Asks for the candidates only, by the index on
   * `section_id`: reading every id (4 million rows at the planning size)
   * for each new heading would cost more than the write.
   */
  async takenSectionIds(candidates: readonly string[], except: readonly string[]): Promise<string[]> {
    if (candidates.length === 0) return [];
    const res = await this.pool.query<{ section_id: string }>(
      `SELECT DISTINCT s.section_id
         FROM catalog.sections s JOIN catalog.notes n USING (note_id)
        WHERE s.section_id = ANY($1) AND NOT (n.path = ANY($2))`,
      [[...candidates], [...except]],
    );
    return res.rows.map((r) => r.section_id);
  }

  /** The layout the rows were written with; null before the first pass. */
  /**
   * Whether the schema has the stored columns `words` and `waits`.
   * They come with the index service's next pass, which adds
   * them (`ensure`); a server started before that would fail every word
   * search and every review query with "column does not exist". Its
   * readers ask this and, until then, treat the directory as unavailable,
   * as they do a row layout of an older version. Kept once true: a column
   * is never taken away.
   */
  async hasStoredWords(): Promise<boolean> {
    if (this.storedWords) return true;
    try {
      const res = await this.pool.query<{ n: string }>(
        `SELECT count(*) AS n FROM pg_attribute
          WHERE attrelid = to_regclass('catalog.sections')
            AND attname IN ('words', 'waits') AND NOT attisdropped`,
      );
      this.storedWords = Number(res.rows[0]?.n ?? 0) === 2;
    } catch {
      return false;
    }
    return this.storedWords;
  }
  private storedWords = false;

  async layout(): Promise<number | null> {
    try {
      const res = await this.pool.query<{ layout: number | null }>(
        "SELECT layout FROM catalog.repos WHERE repo_id = $1",
        [CATALOG_REPO_MAIN],
      );
      return res.rows[0]?.layout ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Paths of the notes with a section that belongs on the review list
   * (Schritt 7): current, not in quarantine, and not confirmed, or with a
   * proposal, or confirmed before `since`. Paths only; the review list
   * reads those files and decides there, as before.
   */
  async reviewPaths(since?: string): Promise<string[]> {
    const res = await this.pool.query<{ path: string }>(
      `SELECT DISTINCT n.path
         FROM catalog.notes n JOIN catalog.sections s USING (note_id)
        WHERE s.validity = 'current' AND s.quarantine_by IS NULL
          AND (s.trust <> 'confirmed' OR s.has_proposals
               OR ($1::timestamptz IS NOT NULL
                   AND (s.classification_confirmed_at IS NULL
                        OR s.classification_confirmed_at < $1::timestamptz)))
        ORDER BY n.path`,
      [since ?? null],
    );
    return res.rows.map((r) => r.path);
  }

  /**
   * The review facts of the sections that wait (Schritt 10, layout 4):
   * not confirmed, or with an open proposal, or (with `since`) with a
   * classification confirmed before `since` or never. Compared as text,
   * as review-queue.ts compares (`<` on the header's strings). Only the
   * readable bundles ('' for files outside every bundle). The list is
   * built from these rows without reading the files; the caller adds the
   * files changed since the directory's marker, read from disk.
   */
  async reviewFacts(
    readable: readonly string[],
    since?: string,
    roles: CatalogFind["roles"] = { contradiction: [], exception: [] },
  ): Promise<(CatalogFindRow & { review: Record<string, unknown> })[]> {
    const res = await this.findSections({ readable, roles, waiting: { since }, noBody: true });
    return res.rows as (CatalogFindRow & { review: Record<string, unknown> })[];
  }

  /**
   * One page of `list_review_queue` in the database (Aufgabe C): the waiting
   * sections of `readable` in the list's order,
   * cut to `limit`, and how many imports not yet surfaced wait in
   * `importsIn` (the list's `withheld_imports`). Sections of `exclude` (the
   * files changed or removed since the directory's marker) are left out:
   * the caller reads those files and sorts their items in.
   *
   * The order is the list's (review-queue.ts): an open proposal first,
   * then by the tier the header gives (binding, recommended, anything else
   * as informational), then file and section id in the ICU root order,
   * which is the order of JavaScript's `localeCompare` (both ICU, no
   * tailoring; a test holds the two equal). Reading the stored facts of
   * every waiting section, making an item of each and cutting at the end
   * would take 1.6–6.7 s at 20 000 notes (60 000 sections waiting) for
   * 20 items.
   */
  async reviewQueuePage(q: {
    readable: readonly string[];
    importsIn: readonly string[];
    since?: string;
    surfaced: readonly string[];
    exclude: readonly string[];
    limit: number;
  }): Promise<{ rows: { path: string; section_id: string; review: Record<string, unknown> }[]; withheld: number }> {
    const rows =
      q.readable.length === 0
        ? { rows: [] }
        : await this.pool.query<{ path: string; section_id: string; review: Record<string, unknown> }>(
            `SELECT n.path, s.section_id, s.review
               FROM catalog.sections s JOIN catalog.notes n USING (note_id)
              WHERE s.bundle_id = ANY($1) AND ${waitingSql("$2")}
                AND n.path <> ALL($3::text[])
                AND ((s.review->>'origin') IS DISTINCT FROM 'import' OR s.section_id = ANY($4::text[]))
              ORDER BY jsonb_array_length(COALESCE(s.review->'proposed_changes', '[]'::jsonb)) > 0 DESC,
                       CASE s.review->>'tier' WHEN 'binding' THEN 0 WHEN 'recommended' THEN 1 ELSE 2 END,
                       n.path COLLATE "und-x-icu", s.section_id COLLATE "und-x-icu"
              LIMIT $5`,
            [q.readable, q.since ?? null, q.exclude, q.surfaced, q.limit],
          );
    const withheld =
      q.importsIn.length === 0
        ? { rows: [{ n: "0" }] }
        : await this.pool.query<{ n: string }>(
            `SELECT count(*) AS n
               FROM catalog.sections s JOIN catalog.notes n USING (note_id)
              WHERE s.bundle_id = ANY($1) AND ${waitingSql("$2")}
                AND n.path <> ALL($3::text[])
                AND (s.review->>'origin') = 'import' AND s.section_id <> ALL($4::text[])`,
            [q.importsIn, q.since ?? null, q.exclude, q.surfaced],
          );
    return { rows: rows.rows, withheld: Number(withheld.rows[0]?.n ?? 0) };
  }

  /**
   * The review intervals the sections and notes of these bundles set
   * themselves (`review_interval`, ADR 0034: never the vocabulary's
   * default). For the review cycle's cut-off (Aufgabe D).
   */
  async ownReviewIntervals(bundles: readonly string[]): Promise<string[]> {
    if (bundles.length === 0) return [];
    const res = await this.pool.query<{ i: string }>(
      `SELECT DISTINCT s.review_interval AS i FROM catalog.sections s
        WHERE s.bundle_id = ANY($1) AND s.review_interval IS NOT NULL`,
      [bundles],
    );
    return res.rows.map((r) => r.i);
  }

  /**
   * The files the review cycle has to read (Aufgabe D): those
   * with a section that may be overdue, the latest confirmation that
   * counts for its text at or before `cutoff`, and those with a section
   * the cycle reopened (`selectDue` counts them per bundle). Paths only:
   * the cycle reads these files and decides there, as before. `cutoff`
   * is now minus the shortest review interval in use, rounded down (the
   * caller's), so no overdue section is left out; the files it names too
   * many are read for nothing. Refused (an error) when the rows are of
   * another layout: without `last_valid_at` (layout 7) they would leave
   * overdue sections out, and the caller reads every file instead.
   */
  async dueCandidatePaths(bundles: readonly string[], cutoff: string): Promise<string[]> {
    if ((await this.layout()) !== CATALOG_LAYOUT) {
      throw new Error("the directory's rows are of another layout");
    }
    if (bundles.length === 0) return [];
    const res = await this.pool.query<{ path: string }>(
      `SELECT DISTINCT n.path
         FROM catalog.sections s JOIN catalog.notes n USING (note_id)
        WHERE s.bundle_id = ANY($1) AND s.validity <> 'retired'
          AND (s.reopened_reason = 'interval' OR s.last_valid_at <= $2::timestamptz)`,
      [bundles, cutoff],
    );
    return res.rows.map((r) => r.path);
  }

  /**
   * How many sections wait for review in the readable bundles, without
   * the imports (held back), and how many imports wait in `importsIn`
   * (the editor's start page; Schritt 10). As the list counts them.
   */
  async reviewCounts(
    readable: readonly string[],
    importsIn: readonly string[],
    since?: string,
    /** Count apart what this person can settle (`waiting`) and the rest (`others`). */
    settler?: Settler,
  ): Promise<{ waiting: number; others: number; imports: number }> {
    if (readable.length === 0 && importsIn.length === 0) return { waiting: 0, others: 0, imports: 0 };
    const params: unknown[] = [readable, since ?? null, [...new Set([...readable, ...importsIn])], importsIn];
    const hers = settler ? settledBySql(settler, (v) => `$${params.push(v)}`) : "true";
    const res = await this.pool.query<{ waiting: string; others: string; imports: string }>(
      `SELECT count(*) FILTER (WHERE s.bundle_id = ANY($1) AND ${hers}
                AND (s.review->>'origin') IS DISTINCT FROM 'import') AS waiting,
              count(*) FILTER (WHERE s.bundle_id = ANY($1) AND NOT ${hers}
                AND (s.review->>'origin') IS DISTINCT FROM 'import') AS others,
              count(*) FILTER (WHERE s.bundle_id = ANY($4)
                AND (s.review->>'origin') = 'import') AS imports
         FROM catalog.sections s
        WHERE s.bundle_id = ANY($3) AND ${waitingSql("$2")}`,
      params,
    );
    const r = res.rows[0];
    return { waiting: Number(r?.waiting ?? 0), others: Number(r?.others ?? 0), imports: Number(r?.imports ?? 0) };
  }

  /**
   * The paths of the readable bundles with a folder `inbox` in them: every
   * inbox note is among them (the general inbox ends in `inbox`, a
   * bundle's own is its folder `inbox/`); the caller picks the inbox notes
   * (`isInboxFile`). Not every path: at 2000 notes that cost time for
   * nothing (Schritt 10).
   */
  /**
   * Paths of the notes in these bundles that store an open edge: a
   * proposal or an agent's wish to remove one (`list_edge_proposals`,
   * docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-88b88e0). Paths only:
   * the caller reads those files, checks the roles there and resolves the
   * far ends (the file is the truth).
   */
  async openEdgePaths(readable: readonly string[]): Promise<string[]> {
    if (readable.length === 0) return [];
    const res = await this.pool.query<{ path: string }>(
      `SELECT DISTINCT n.path
         FROM catalog.links l JOIN catalog.notes n USING (note_id)
        WHERE n.bundle_id = ANY($1) AND l.kind = 'edge' AND l.origin = 'stored'
          AND l.state IN ('proposed', 'removed')`,
      [readable],
    );
    return res.rows.map((r) => r.path);
  }

  /**
   * Paths of the notes in these bundles that store a confirmed edge of one
   * of these relations (`list_edge_proposals`, ADR 0048: a confirmation of
   * a refinement, supersession, contradiction or parallel may have lapsed).
   * Paths only: the caller reads the files and compares the fingerprints.
   */
  async confirmedEdgePaths(readable: readonly string[], rels: readonly string[]): Promise<string[]> {
    if (readable.length === 0 || rels.length === 0) return [];
    const res = await this.pool.query<{ path: string }>(
      `SELECT DISTINCT n.path
         FROM catalog.links l JOIN catalog.notes n USING (note_id)
        WHERE n.bundle_id = ANY($1) AND l.kind = 'edge' AND l.origin = 'stored'
          AND l.state = 'confirmed' AND l.rel = ANY($2)`,
      [readable, rels],
    );
    return res.rows.map((r) => r.path);
  }

  /**
   * Paths of the notes in these bundles that store an edge with an
   * approval block (`list_lapsed_exceptions`, ADR 0047; E3a).
   * Paths only: the caller reads those files, checks the roles there and
   * works out from both texts whether the exception still holds.
   */
  async approvalPaths(readable: readonly string[]): Promise<string[]> {
    if (readable.length === 0) return [];
    const res = await this.pool.query<{ path: string }>(
      `SELECT DISTINCT n.path
         FROM catalog.links l JOIN catalog.notes n USING (note_id)
        WHERE n.bundle_id = ANY($1) AND l.kind = 'edge' AND l.origin = 'stored'
          AND l.approval IS NOT NULL`,
      [readable],
    );
    return res.rows.map((r) => r.path);
  }

  /**
   * Paths of the notes that store an exception (`rel`) into one of these
   * bundles, from another bundle (`list_exception_requests`, ADR 0047) or,
   * from the same one (ADR 0048, point 4).
   * Also notes in bundles the asker may not read: the request is the one
   * place where the server shows such a section (ADR 0047, point 4). Paths
   * only, never shown: the caller reads those files and decides there what
   * it shows.
   */
  async exceptionPaths(rel: string, targets: readonly string[]): Promise<string[]> {
    if (targets.length === 0) return [];
    const res = await this.pool.query<{ path: string }>(
      `SELECT DISTINCT n.path
         FROM catalog.links l JOIN catalog.notes n USING (note_id)
        WHERE l.kind = 'edge' AND l.origin = 'stored' AND l.rel = $1
          AND (l.dst_bundle_id = ANY($2) OR (l.dst_bundle_id IS NULL AND n.bundle_id = ANY($2)))`,
      [rel, targets],
    );
    return res.rows.map((r) => r.path);
  }

  async inboxCandidates(readable: readonly string[]): Promise<string[]> {
    if (readable.length === 0) return [];
    const res = await this.pool.query<{ path: string }>(
      `SELECT n.path FROM catalog.notes n
        WHERE n.bundle_id = ANY($1)
          AND (n.path LIKE 'inbox/%' OR n.path LIKE '%/inbox/%')`,
      [readable],
    );
    return res.rows.map((r) => r.path);
  }

  /**
   * Paths of the notes that hold a section in quarantine, optionally only
   * from one sender. Paths only: the caller reads those files (the file is
   * the truth, §8 Regel 4) and checks the reader groups on them. For the
   * quota per client and the quarantine list (Schritt 7).
   */
  async quarantinePaths(by?: string): Promise<string[]> {
    const res = await this.pool.query<{ path: string }>(
      `SELECT DISTINCT n.path
         FROM catalog.notes n JOIN catalog.sections s USING (note_id)
        WHERE s.quarantine_by IS NOT NULL
          AND ($1::text IS NULL OR s.quarantine_by = $1)
        ORDER BY n.path`,
      [by ?? null],
    );
    return res.rows.map((r) => r.path);
  }

  /** Which notes hold these section ids, among the readable bundles. */
  async sectionsByIds(ids: string[], readable: readonly string[]): Promise<CatalogSectionRow[]> {
    if (ids.length === 0 || readable.length === 0) return [];
    const res = await this.pool.query<CatalogSectionRow>(
      `SELECT n.path, s.bundle_id, s.section_id, s.title, s.validity, s.trust,
              s.quarantine_by
         FROM catalog.sections s JOIN catalog.notes n USING (note_id)
        WHERE s.section_id = ANY($1) AND s.bundle_id = ANY($2)
        ORDER BY n.path, s.position`,
      [ids, readable],
    );
    return res.rows;
  }

  /**
   * The notes of the readable bundles with at least one section outside
   * quarantine, for an agent. A note without a title of its own is named after
   * its first h1, as `list_notes` does, but never after one in quarantine.
   */
  async agentNotes(readable: readonly string[], prefix?: string): Promise<{ file: string; title: string }[]> {
    if (readable.length === 0) return [];
    const res = await this.pool.query<{ file: string; title: string }>(
      `SELECT n.path AS file, CASE WHEN n.own_title THEN n.title ELSE COALESCE(h.title, n.path) END AS title
         FROM catalog.notes n
         LEFT JOIN LATERAL (SELECT s.title FROM catalog.sections s
                             WHERE s.note_id = n.note_id AND s.depth = 1 AND s.quarantine_by IS NULL
                             ORDER BY s.position LIMIT 1) h ON true
        WHERE n.repo_id = $1 AND n.bundle_id = ANY($2)
          AND ($3::text IS NULL OR starts_with(n.path, $3))
          AND EXISTS (SELECT 1 FROM catalog.sections s
                       WHERE s.note_id = n.note_id AND s.quarantine_by IS NULL)`,
      [CATALOG_REPO_MAIN, [...readable], prefix || null],
    );
    return res.rows;
  }

  /** One of these notes, how it is built (`NoteOutline`); in one statement, so all of it is of one pass. */
  async noteOutline(path: string, readable: readonly string[]): Promise<NoteOutline | undefined> {
    if (readable.length === 0) return undefined;
    const res = await this.pool.query<{
      title: string;
      own_title: boolean;
      type: string | null;
      fingerprint: string;
      agent_sources: OutlineSource[];
      section_id: string;
      heading: string;
      depth: number;
      length: number;
      classification: string;
      validity: string;
      tier: string;
      trust: string;
      section_type: string | null;
    }>(
      `SELECT n.title, n.own_title, n.type, n.fingerprint, n.agent_sources, s.section_id, s.title AS heading,
              s.depth, char_length(s.body) AS length, s.classification, s.validity, s.tier, s.trust,
              s.type AS section_type
         FROM catalog.notes n JOIN catalog.sections s USING (note_id)
        WHERE n.repo_id = $1 AND n.path = $2 AND n.bundle_id = ANY($3) AND s.quarantine_by IS NULL
        ORDER BY s.position`,
      [CATALOG_REPO_MAIN, path, [...readable]],
    );
    const [n] = res.rows;
    if (!n) return undefined;
    return {
      file: path,
      title: n.own_title ? n.title : (res.rows.find((s) => s.depth === 1)?.heading ?? path),
      ...(n.type ? { type: n.type } : {}),
      fingerprint: n.fingerprint,
      sources: n.agent_sources,
      sections: res.rows.map((s) => ({
        section_id: s.section_id,
        title: s.heading,
        depth: s.depth,
        length: s.length,
        state: {
          classification: s.classification,
          validity: s.validity,
          tier: s.tier,
          trust: s.trust,
          ...(s.section_type ? { type: s.section_type } : {}),
        },
      })),
    };
  }

  /** Sections in quarantine, among the readable bundles. */
  async quarantined(readable: readonly string[]): Promise<CatalogSectionRow[]> {
    if (readable.length === 0) return [];
    const res = await this.pool.query<CatalogSectionRow>(
      `SELECT n.path, s.bundle_id, s.section_id, s.title, s.validity, s.trust,
              s.quarantine_by
         FROM catalog.sections s JOIN catalog.notes n USING (note_id)
        WHERE s.quarantine_by IS NOT NULL AND s.bundle_id = ANY($1)
        ORDER BY s.quarantine_at, n.path, s.position`,
      [readable],
    );
    return res.rows;
  }

  /** Who points at this section, among the readable bundles of the source. */
  async linksTo(
    sectionId: string,
    readable: readonly string[],
  ): Promise<{ path: string; src_section_id: string; kind: string; rel: string | null }[]> {
    if (readable.length === 0) return [];
    const res = await this.pool.query(
      `SELECT n.path, l.src_section_id, l.kind, l.rel
         FROM catalog.links l JOIN catalog.notes n USING (note_id)
        WHERE l.dst_section_id = $1 AND l.src_bundle_id = ANY($2)
        ORDER BY n.path, l.src_section_id`,
      [sectionId, readable],
    );
    return res.rows as {
      path: string;
      src_section_id: string;
      kind: string;
      rel: string | null;
    }[];
  }

  /** Sections whose title or text contain `word` (part of a word, §3.3). */
  async sectionsMatching(word: string, readable: readonly string[], limit = 50): Promise<CatalogSectionRow[]> {
    if (readable.length === 0 || word.trim() === "") return [];
    const res = await this.pool.query<CatalogSectionRow>(
      `SELECT n.path, s.bundle_id, s.section_id, s.title, s.validity, s.trust,
              s.quarantine_by
         FROM catalog.sections s JOIN catalog.notes n USING (note_id)
        WHERE (s.title || ' ' || s.body) ILIKE '%' || $1 || '%'
          AND s.bundle_id = ANY($2)
        ORDER BY n.path, s.position
        LIMIT $3`,
      [escapeLike(word), readable, limit],
    );
    return res.rows;
  }

  /**
   * The editor's lists (Schritt 10, `find_sections`): the sections of the
   * readable bundles that pass every filter, one page of them, with the
   * total. `readable` is required as everywhere here; `''` stands for the
   * files outside every bundle, which a person sees (`readerView`).
   *
   * Ordered like the editor's list before: by file (ICU root order, as
   * `localeCompare` in `list_notes`), then document order.
   *
   * `contradicted` and `exception` mark a section touched by a live edge of
   * one of `roles` at either end, worked out over the readable sections
   * only, exactly as the editor did over the notes it had loaded
   * (`touchedBy`, corpus.ts): only edges from a current section; an edge
   * whose far side is readable but not current does not count, one whose
   * far side is not readable does.
   */
  /**
   * Where each section lives: bundle, id and file of every section in a
   * bundle (Schritt 10). The index service resolves edge
   * targets written as `taflux://bnd_…/sec-…` with it in a small pass, instead of
   * reading and parsing every note. Index service only; no person asks.
   */
  /**
   * `sectionPlaces` for these ids only (ADR 0059): the index service's
   * small pass asks for the far ends its edges name, not for every section.
   */
  async sectionPlacesOf(
    sectionIds: readonly string[],
  ): Promise<{ bundle_id: string; section_id: string; path: string }[]> {
    if (sectionIds.length === 0) return [];
    const res = await this.pool.query<{ bundle_id: string; section_id: string; path: string }>(
      `SELECT s.bundle_id, s.section_id, n.path
         FROM catalog.sections s JOIN catalog.notes n USING (note_id)
        WHERE s.bundle_id <> ''
          AND s.section_id = ANY($1)`,
      [[...sectionIds]],
    );
    return res.rows;
  }

  async sectionPlaces(): Promise<{ bundle_id: string; section_id: string; path: string }[]> {
    const res = await this.pool.query<{ bundle_id: string; section_id: string; path: string }>(
      `SELECT s.bundle_id, s.section_id, n.path
         FROM catalog.sections s JOIN catalog.notes n USING (note_id)
        WHERE s.bundle_id <> ''`,
    );
    return res.rows;
  }

  /**
   * Consistency check: the notes whose rows differ from these
   * (worked out anew from the files in git). The rows are written into
   * temporary copies of the tables, in a transaction that is rolled back,
   * and compared column by column in SQL, so the same types compare (no
   * conversion in JavaScript). Paths only, sorted. Writer only.
   */
  async differingNotes(notes: readonly CatalogNote[], commit: string): Promise<string[]> {
    await this.ensure();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      for (const t of ["notes", "sections", "links", "section_terms"]) {
        await client.query(
          `CREATE TEMP TABLE ${t} (LIKE catalog.${t} INCLUDING DEFAULTS INCLUDING IDENTITY) ON COMMIT DROP`,
        );
      }
      await insertNotes(client, notes, commit, "pg_temp");
      const cmp = (sel: (schema: string) => string): string =>
        `(${sel("catalog")} EXCEPT ${sel("pg_temp")}) UNION (${sel("pg_temp")} EXCEPT ${sel("catalog")})`;
      const noteCols =
        "n.path, n.bundle_id, n.title, n.own_title, n.unaddressed, n.type, n.proposal_for, n.blob, n.fingerprint, n.agent_sources";
      const sectionCols = ["bundle_id", ...SECTION_COLS].map((c) => `s.${c}`).join(", ");
      // Plain templates (no template inside a template), so the
      // tripwire test reads each of them.
      const notesOf = (x: string): string =>
        `SELECT ${noteCols} FROM ${x}.notes n WHERE n.repo_id = '${CATALOG_REPO_MAIN}'`;
      const sectionsOf = (x: string): string =>
        `SELECT n.path, ${sectionCols} FROM ${x}.sections s JOIN ${x}.notes n USING (note_id)`;
      const linksOf = (x: string): string =>
        `SELECT n.path, l.src_section_id, l.src_bundle_id, l.kind, l.rel, l.state, l.origin, l.dst_bundle_id, l.dst_section_id, l.note, l.ord, l.approval FROM ${x}.links l JOIN ${x}.notes n USING (note_id)`;
      const termsOf = (x: string): string =>
        `SELECT n.path, t.section_id, t.bundle_id, t.kind, t.term FROM ${x}.section_terms t JOIN ${x}.notes n USING (note_id)`;
      const parts = [notesOf, sectionsOf, linksOf, termsOf].map((sel, k) => `SELECT path FROM (${cmp(sel)}) p${k}`);
      const res = await client.query<{ path: string }>(
        `SELECT DISTINCT path FROM (${parts.join(" UNION ")}) a ORDER BY 1`,
      );
      return res.rows.map((r) => r.path);
    } finally {
      await client.query("ROLLBACK").catch(() => undefined);
      client.release();
    }
  }

  /**
   * `differingNotes` for one bundle (ADR 0064): the notes worked out anew
   * for it against the directory's notes of `scope.bundleIds` and of
   * `scope.paths` (a note stored under another bundle id is found there
   * too); with `scope.notIn`, also every note whose bundle id is not in
   * that list (left from a bundle that is gone). The index service only.
   */
  async differingNotesOf(
    notes: readonly CatalogNote[],
    commit: string,
    scope: { bundleIds: readonly string[]; notIn?: readonly string[]; paths: readonly string[] },
  ): Promise<string[]> {
    await this.ensure();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      for (const t of ["notes", "sections", "links", "section_terms"]) {
        await client.query(
          `CREATE TEMP TABLE ${t} (LIKE catalog.${t} INCLUDING DEFAULTS INCLUDING IDENTITY) ON COMMIT DROP`,
        );
      }
      await insertNotes(client, notes, commit, "pg_temp");
      // The scope is written into each query, not shared: the tripwire test
      // (bundle-filter-tripwire.test.ts) reads every query by itself.
      const cmp = (sel: (schema: string) => string): string =>
        `(${sel("catalog")} EXCEPT ${sel("pg_temp")}) UNION (${sel("pg_temp")} EXCEPT ${sel("catalog")})`;
      const noteCols =
        "n.path, n.bundle_id, n.title, n.own_title, n.unaddressed, n.type, n.proposal_for, n.blob, n.fingerprint, n.agent_sources";
      const sectionCols = ["bundle_id", ...SECTION_COLS].map((c) => `s.${c}`).join(", ");
      const notesOf = (x: string): string =>
        `SELECT ${noteCols} FROM ${x}.notes n WHERE n.repo_id = '${CATALOG_REPO_MAIN}' AND (n.bundle_id = ANY($1) OR n.path = ANY($2) OR ($3::text[] IS NOT NULL AND NOT (n.bundle_id = ANY($3))))`;
      const sectionsOf = (x: string): string =>
        `SELECT n.path, ${sectionCols} FROM ${x}.sections s JOIN ${x}.notes n USING (note_id) WHERE (n.bundle_id = ANY($1) OR n.path = ANY($2) OR ($3::text[] IS NOT NULL AND NOT (n.bundle_id = ANY($3))))`;
      const linksOf = (x: string): string =>
        `SELECT n.path, l.src_section_id, l.src_bundle_id, l.kind, l.rel, l.state, l.origin, l.dst_bundle_id, l.dst_section_id, l.note, l.ord, l.approval FROM ${x}.links l JOIN ${x}.notes n USING (note_id) WHERE (n.bundle_id = ANY($1) OR n.path = ANY($2) OR ($3::text[] IS NOT NULL AND NOT (n.bundle_id = ANY($3))))`;
      const termsOf = (x: string): string =>
        `SELECT n.path, t.section_id, t.bundle_id, t.kind, t.term FROM ${x}.section_terms t JOIN ${x}.notes n USING (note_id) WHERE (n.bundle_id = ANY($1) OR n.path = ANY($2) OR ($3::text[] IS NOT NULL AND NOT (n.bundle_id = ANY($3))))`;
      const parts = [notesOf, sectionsOf, linksOf, termsOf].map((sel, k) => `SELECT path FROM (${cmp(sel)}) p${k}`);
      const res = await client.query<{ path: string }>(
        `SELECT DISTINCT path FROM (${parts.join(" UNION ")}) a ORDER BY 1`,
        [[...scope.bundleIds], [...scope.paths], scope.notIn ? [...scope.notIn] : null],
      );
      return res.rows.map((r) => r.path);
    } finally {
      await client.query("ROLLBACK").catch(() => undefined);
      client.release();
    }
  }

  /**
   * The ICU collation for a display language (`de`, `fr-CH`, …) as the
   * database knows it, else `und-x-icu` (the root order). Checked against
   * pg_collation: the name goes into the query text.
   */
  async collationFor(locale: string | undefined): Promise<string> {
    const tries = locale ? [`${locale}-x-icu`, `${locale.split("-")[0]}-x-icu`] : [];
    if (tries.length === 0) return "und-x-icu";
    const res = await this.pool.query<{ collname: string }>(
      `SELECT collname FROM pg_collation WHERE collname = ANY($1)`,
      [tries],
    );
    const have = new Set(res.rows.map((r) => r.collname));
    return tries.find((t) => have.has(t)) ?? "und-x-icu";
  }

  async findSections(q: CatalogFind): Promise<{ rows: CatalogFindRow[]; total: number; others?: number }> {
    if (q.readable.length === 0) return { rows: [], total: 0 };
    const params: unknown[] = [q.readable, [...q.roles.contradiction], [...q.roles.exception]];
    const p = (v: unknown): string => {
      params.push(v);
      return `$${params.length}`;
    };
    const where: string[] = ["s.bundle_id = ANY($1)"];
    for (const w of q.words ?? []) {
      where.push(`${CATALOG_WORDS_SQL} LIKE '%' || ${p(escapeLike(w))} || '%'`);
    }
    for (const w of q.targetWords ?? []) {
      where.push(`${TARGET_WORDS_SQL} LIKE '%' || ${p(escapeLike(w))} || '%'`);
    }
    if (q.except) {
      where.push(`NOT (n.path = ${p(q.except.path)} AND s.section_id = ${p(q.except.section_id)})`);
    }
    const anyOf = (col: string, vals: readonly string[] | undefined): void => {
      if (vals) where.push(`${col} = ANY(${p([...vals])})`);
    };
    anyOf("s.classification", q.classification);
    anyOf("s.validity", q.validity);
    anyOf("s.tier", q.tier);
    anyOf("s.curation", q.curation);
    anyOf("s.trust", q.trust);
    if (q.types) {
      where.push(`(${OWN_TYPE_SQL}) = ANY(${p([...q.types])})`);
    }
    if (q.folders) {
      const ors = q.folders.map((f) => `(${FOLDER_SQL} = ${p(f)} OR ${FOLDER_SQL} LIKE ${p(`${escapeLike(f)}/%`)})`);
      where.push(`(${ors.join(" OR ") || "false"})`);
    }
    if (q.confirmedBefore !== undefined) {
      where.push(`(s.verified_at IS NULL OR s.verified_at < ${p(q.confirmedBefore)}::timestamptz)`);
    }
    if (q.quarantined) where.push("s.quarantine_by IS NOT NULL");
    if (q.only) {
      where.push(
        `(n.path, s.section_id) IN (SELECT * FROM unnest(${p(q.only.map((o) => o.path))}::text[], ${p(q.only.map((o) => o.section_id))}::text[]))`,
      );
    }
    if (q.contradictedOnly) where.push("s.section_id IN (SELECT id FROM contra)");
    if (q.waiting) {
      where.push(waitingSql(q.waiting.since === undefined ? "NULL" : p(q.waiting.since)));
    }
    const ro = q.reviewOrder;
    if (ro && (!q.waiting || !/^[A-Za-z0-9-]+$/.test(ro.collation))) {
      throw new Error("reviewOrder needs waiting and a plain collation name");
    }
    const page = q.limit === undefined ? "" : `LIMIT ${p(q.limit)} OFFSET ${p(q.offset ?? 0)}`;
    const withs = `WITH live AS (
         SELECT l.src_section_id AS src, l.dst_section_id AS dst, l.rel,
                f.scope AS src_scope, f.bundle_id AS src_bundle,
                d.scope AS dst_scope, d.bundle_id AS dst_bundle
           FROM catalog.links l
           JOIN catalog.sections f
             ON f.note_id = l.note_id AND f.section_id = l.src_section_id
           LEFT JOIN LATERAL (
             SELECT d.scope, d.bundle_id FROM catalog.sections d
              WHERE d.section_id = l.dst_section_id
              LIMIT 1) d ON true
          WHERE l.kind = 'edge' AND l.origin = 'stored'
            AND l.state IS DISTINCT FROM 'removed'
            AND f.validity = 'current' AND f.bundle_id = ANY($1)
            AND NOT EXISTS (
              SELECT 1 FROM catalog.sections d
               WHERE d.section_id = l.dst_section_id AND d.bundle_id = ANY($1)
                 AND d.validity <> 'current')
            -- ADR 0036: a contradiction between two rules that each hold
            -- only in their own bundle is none (contradictionInForce). Only
            -- contradictions: an exception is a decision and stays one.
            AND NOT (l.rel = ANY($2) AND f.scope = 'local' AND EXISTS (
              SELECT 1 FROM catalog.sections d
               WHERE d.section_id = l.dst_section_id AND d.scope = 'local'
                 AND d.bundle_id <> f.bundle_id))
       ),
       -- ADR 0049: a shared rule is not marked by a local rule of another
       -- bundle (contradictionBlocks); the local side is. An unknown far
       -- side marks (COALESCE ... false: fail-closed).
       contra AS (
         SELECT src AS id FROM live WHERE rel = ANY($2)
            AND NOT COALESCE(src_scope = 'shared' AND dst_scope = 'local'
                             AND src_bundle <> dst_bundle, false)
         UNION SELECT dst FROM live WHERE rel = ANY($2)
            AND NOT COALESCE(dst_scope = 'shared' AND src_scope = 'local'
                             AND src_bundle <> dst_bundle, false)
       ),
       excep AS (
         SELECT src AS id FROM live WHERE rel = ANY($3)
         UNION SELECT dst FROM live WHERE rel = ANY($3)
       )`;
    const columns = (wait: boolean): string => `n.path, n.title AS note_title, n.own_title, s.section_id,
              s.position, s.depth, s.title, ${q.noBody ? "''::text AS body" : "s.body"}, (${OWN_TYPE_SQL}) AS type,
              s.validity, s.tier, s.classification, s.curation, s.trust,
              s.last_reviewed, s.quarantine_by, s.quarantine_at,
              s.section_id IN (SELECT id FROM contra) AS contradicted,
              s.section_id IN (SELECT id FROM excep) AS exception,
              ${wait ? "s.review, s.last_change_by," : ""}`;
    const from = `FROM catalog.sections s JOIN catalog.notes n USING (note_id)
        WHERE ${where.join("\n          AND ")}`;
    let sql: string;
    if (ro) {
      // The review view (Schritt 10, measured at 20 000 notes, 60 000
      // sections waiting): every waiting section is read ONCE, with its
      // note. A note's urgency (the first category among all its waiting
      // rows, before any filter) and the count of the rows that pass the
      // filters are window functions over that one read; then the page.
      // 122–132 ms, against 307–469 ms with three passes over the waiting
      // rows; at 2 000 notes 12–15 ms against 31–39 ms. Not faster: the
      // urgency of a note is known only when all its rows are, so every
      // waiting row is read and the page sorted from all of them.
      //
      // `base` holds what the urgency is taken over: readable, waiting, no
      // import (the conditions of `where` that say so). `keep` says
      // whether a row passes the view's other filters; the reasons filter
      // the category, which only `base` knows.
      const cats = p([...ro.categories]);
      // biome-ignore lint/style/noNonNullAssertion: reviewOrder requires q.waiting (checked above), and q.waiting pushed waitingSql into where.
      const waitingOnly = where.find((w) => w.startsWith(WAITING_HEAD))!;
      const filters = where.filter((w) => w !== where[0] && w !== waitingOnly);
      const hers = ro.settler ? settledBySql(ro.settler, p) : undefined;
      const reasons = ro.reasons ? `AND category = ANY(${p([...ro.reasons])})` : "";
      sql = `${withs},
       base AS (
         SELECT s.note_id, s.section_id, s.position, n.title AS note_title, n.path AS note_path,
                CASE WHEN s.section_id IN (SELECT id FROM contra) THEN 'contradiction'
                     WHEN jsonb_array_length(COALESCE(s.review->'proposed_changes', '[]'::jsonb)) > 0 THEN 'asked'
                     WHEN (s.review->>'trust') = 'confirmed_other_text' THEN 'outdated'
                     WHEN (s.review->>'last_reviewed') IS NULL THEN 'never'
                     WHEN (s.review->>'trust') = 'unconfirmed' THEN 'withdrawn'
                     ELSE 'stale' END AS category,
                (${filters.length ? filters.join("\n                 AND ") : "true"}) AS keep
                ${hers ? `, ${hers} AS hers` : ""}
           FROM catalog.sections s JOIN catalog.notes n USING (note_id)
          WHERE s.bundle_id = ANY($1) AND ${waitingOnly}
            AND (s.review->>'origin') IS DISTINCT FROM 'import'
       ),
       ranked AS (
         SELECT base.*, min(array_position(${cats}::text[], category)) OVER (PARTITION BY note_id) AS urgency
           FROM base
          ${hers ? "WHERE hers" : ""}
       ),
       picked AS (
         SELECT ranked.*, count(*) OVER () AS total
           FROM ranked
          WHERE keep ${reasons}
       ),
       hit AS (
         SELECT note_id, section_id, category, urgency, total
           FROM picked
          ORDER BY urgency, note_title COLLATE "${ro.collation}", note_path COLLATE "${ro.collation}", position
          ${page}
       )
       SELECT ${columns(true)}
              hit.category,
              ${hers ? `(SELECT count(*) FROM base WHERE keep AND NOT hers ${reasons}) AS others,` : ""}
              hit.total
         FROM hit JOIN catalog.sections s USING (note_id, section_id)
              JOIN catalog.notes n USING (note_id)
        -- Again here, though \`hit\` holds readable rows only: this join
        -- reads the sections a second time, and the filter on it keeps a
        -- later change to \`hit\` from showing a row of another bundle
        -- (bundle-filter-tripwire.test.ts reads this text).
        WHERE s.bundle_id = ANY($1)
        ORDER BY hit.urgency, n.title COLLATE "${ro.collation}", n.path COLLATE "${ro.collation}", s.position`;
    } else if (q.waiting) {
      // The waiting rows come unordered and uncounted: the review list
      // orders and counts them itself (thousands of rows; Schritt 10).
      sql = `${withs}
       SELECT ${columns(true)} 0 AS total
         ${from}
        ${page}`;
    } else {
      // The page first, then its columns (measured at 2 000
      // and 20 000 notes). `hit` chooses the page's rows by the order's
      // keys alone; the text, the type and whether a contradiction touches
      // a row are computed for those rows only. The count is
      // its own subquery over the same rows; counting alone is cheap. The
      // contradiction sets (`contra`, `excep`) still come from every live
      // link: a row on the page is marked even when the section it
      // contradicts is on no page.
      sql = `${withs},
       hit AS (
         SELECT s.note_id, s.section_id
           ${from}
          ORDER BY n.path COLLATE "und-x-icu", n.path, s.position
          ${page}
       )
       SELECT ${columns(false)}
              (SELECT count(*) ${from}) AS total
         FROM hit JOIN catalog.sections s USING (note_id, section_id)
              JOIN catalog.notes n USING (note_id)
        -- Again here, though \`hit\` holds readable rows only: this join
        -- reads the sections a second time, and the filter on it keeps a
        -- later change to \`hit\` from showing a row of another bundle
        -- (bundle-filter-tripwire.test.ts reads this text).
        WHERE s.bundle_id = ANY($1)
        ORDER BY n.path COLLATE "und-x-icu", n.path, s.position`;
    }
    const res = await this.pool.query<CatalogFindRow & { total: string; others?: string }>(sql, params);
    const total = q.waiting && !ro ? res.rows.length : res.rows[0] ? Number(res.rows[0].total) : 0;
    if (res.rows.length === 0 && (q.offset ?? 0) > 0) {
      // Past the end: the count still has to be told.
      const again = await this.findSections({ ...q, offset: 0, limit: 1 });
      return { rows: [], total: again.total, ...(again.others !== undefined ? { others: again.others } : {}) };
    }
    let others = ro?.settler ? Number(res.rows[0]?.others ?? 0) : undefined;
    if (ro?.settler && res.rows.length === 0) {
      // None of hers: no row carries the number, so all are others'.
      const { settler: _s, ...anyone } = ro;
      others = (await this.findSections({ ...q, reviewOrder: anyone, offset: 0, limit: 1 })).total;
    }
    return {
      ...(others !== undefined ? { others } : {}),
      rows: res.rows.map(({ total: _t, others: _o, ...r }) => ({
        ...r,
        quarantine_at: isoOrNull(r.quarantine_at),
      })),
      total,
    };
  }

  /**
   * What the editor's start page and search field show about the whole
   * readable base (Schritt 10, Stufe 3): how many notes, how many per
   * folder (the editor builds the tree from it, `folderTree`), the
   * sections' own types (`kinds`), and the notes holding text written outside
   * taflux.
   */
  async overview(readable: readonly string[]): Promise<CatalogOverview> {
    if (readable.length === 0) {
      return { notes: 0, folders: [], kinds: [], unaddressed: [] };
    }
    const folders = await this.pool.query<{ folder: string; n: string }>(
      `SELECT ${FOLDER_SQL} AS folder, count(*) AS n
         FROM catalog.notes n
        WHERE n.bundle_id = ANY($1)
        GROUP BY 1`,
      [readable],
    );
    const kinds = await this.pool.query<{ term: string }>(
      `SELECT DISTINCT t.term
         FROM catalog.section_terms t
         JOIN catalog.sections s
           ON s.note_id = t.note_id AND s.section_id = t.section_id
        WHERE t.kind = 'type' AND t.bundle_id = ANY($1) AND s.bundle_id = ANY($1)`,
      [readable],
    );
    const unaddressed = await this.pool.query<{
      path: string;
      title: string;
      unaddressed: number;
      bundle_id: string;
    }>(
      `SELECT n.path, n.title, n.unaddressed, n.bundle_id
         FROM catalog.notes n
        WHERE n.unaddressed > 0 AND n.bundle_id = ANY($1)
        ORDER BY n.path COLLATE "und-x-icu", n.path`,
      [readable],
    );
    return {
      notes: folders.rows.reduce((sum, r) => sum + Number(r.n), 0),
      folders: folders.rows.map((r) => ({ folder: r.folder, notes: Number(r.n) })),
      kinds: kinds.rows.map((r) => r.term),
      unaddressed: unaddressed.rows,
    };
  }

  /**
   * The explorer's notes, one page at a time (`browse_notes`): directly in a
   * folder, or found by name. Only from readable bundles, filtered before
   * anything is counted: a folder of another bundle answers like one that
   * does not exist. With `folder` also how many notes and sections lie in it
   * and below, an inbox left out as in every folder tree.
   */
  async browseNotes(
    q: CatalogBrowse,
  ): Promise<{ rows: CatalogBrowseRow[]; total: number; below?: { notes: number; sections: number } }> {
    if (q.readable.length === 0) {
      return { rows: [], total: 0, ...(q.folder !== undefined ? { below: { notes: 0, sections: 0 } } : {}) };
    }
    const params: unknown[] = [q.readable];
    const p = (v: unknown): string => {
      params.push(v);
      return `$${params.length}`;
    };
    const where: string[] = [];
    if (q.folder !== undefined) where.push(`${FOLDER_SQL} = ${p(q.folder)}`);
    const path = nameFoldSql("regexp_replace(n.path, '^bundles/', '')");
    const title = nameFoldSql("n.title");
    const starts: string[] = [];
    for (const w of q.words ?? []) {
      const word = p(escapeLike(w));
      where.push(`(${path} LIKE '%' || ${word} || '%' OR ${title} LIKE '%' || ${word} || '%')`);
      starts.push(
        `regexp_replace(${path}, '^.*/', '') LIKE ${word} || '%'`,
        `(n.own_title AND ${title} LIKE ${word} || '%')`,
      );
    }
    const rows = await this.pool.query<CatalogBrowseRow & { total: string }>(
      `SELECT n.path, n.title, n.own_title, count(*) OVER () AS total,
              (SELECT count(*)::int FROM catalog.sections s WHERE s.note_id = n.note_id) AS sections
         FROM catalog.notes n
        WHERE n.bundle_id = ANY($1)${where.map((c) => ` AND ${c}`).join("")}
        ORDER BY ${starts.length > 0 ? `(${starts.join(" OR ")}) DESC, ` : ""}n.path COLLATE "und-x-icu", n.path
        LIMIT ${p(q.limit)} OFFSET ${p(q.offset)}`,
      params,
    );
    // A page past the end holds no row to read the total from.
    let total = Number(rows.rows[0]?.total ?? 0);
    if (rows.rows.length === 0 && q.offset > 0) total = (await this.browseNotes({ ...q, offset: 0, limit: 1 })).total;
    const found = {
      rows: rows.rows.map((r) => ({ path: r.path, title: r.title, own_title: r.own_title, sections: r.sections })),
      total,
    };
    if (q.folder === undefined) return found;
    const below = await this.pool.query<{ notes: number; sections: number }>(
      `SELECT count(*)::int AS notes,
              coalesce(sum((SELECT count(*) FROM catalog.sections s WHERE s.note_id = n.note_id)), 0)::int AS sections
         FROM catalog.notes n
        WHERE n.bundle_id = ANY($1)
          AND (${FOLDER_SQL} = $2 OR ${FOLDER_SQL} LIKE $3)
          AND NOT EXISTS (
            SELECT 1 FROM unnest($4::text[], $5::text[]) AS i (bundle_id, prefix)
             WHERE i.bundle_id = n.bundle_id AND starts_with(n.path, i.prefix))`,
      [
        q.readable,
        q.folder,
        q.folder === "" ? "%" : `${escapeLike(q.folder)}/%`,
        q.inboxes.map((i) => i.bundle_id),
        q.inboxes.map((i) => i.prefix),
      ],
    );
    return { ...found, below: below.rows[0] ?? { notes: 0, sections: 0 } };
  }

  /**
   * The sections a person confirmed last, newest first (the start page's
   * «recently confirmed», three of them). By the text of the instant, as
   * the editor ordered them; equal instants in list order.
   */
  async lastConfirmed(readable: readonly string[], n: number, roles: CatalogFind["roles"]): Promise<CatalogFindRow[]> {
    const top = await this.pool.query<{ path: string; section_id: string }>(
      `SELECT n.path, s.section_id
         FROM catalog.sections s JOIN catalog.notes n USING (note_id)
        WHERE s.last_reviewed IS NOT NULL AND s.bundle_id = ANY($1)
        ORDER BY s.last_reviewed COLLATE "C" DESC, n.path COLLATE "und-x-icu", n.path, s.position
        LIMIT $2`,
      [readable, n],
    );
    if (top.rows.length === 0) return [];
    const found = await this.findSections({ readable, only: top.rows, roles });
    const at = new Map(top.rows.map((r, i) => [`${r.path}#${r.section_id}`, i]));
    return found.rows.sort(
      (a, b) => (at.get(`${a.path}#${a.section_id}`) ?? 0) - (at.get(`${b.path}#${b.section_id}`) ?? 0),
    );
  }

  /**
   * The precedence edges of these sections whose far end lies in a bundle
   * the asker may NOT read (Schritt 10): what
   * `read_note` reports as `precedence_hidden`. Counted from the search
   * index with two queries per section, a page of 100 rows would take
   * about 1.5 s at 2000 notes.
   *
   * Only kinds and far files come back, no title or text of the far end:
   * the caller counts. The far end must exist and be current (`live` in
   * precedence.ts); a file outside every bundle ('') counts as not
   * readable there too. `readable` here are bundle ids WITHOUT ''. The
   * bundle filter of this query is the inverse of the others on purpose
   * (`NOT (… = ANY($3))`): it names what is withheld, by number only.
   */
  async hiddenPrecedence(
    keys: readonly { path: string; section_id: string }[],
    readable: readonly string[],
    rels: readonly string[],
  ): Promise<
    {
      path: string;
      section_id: string;
      dir: "out" | "in";
      rel: string;
      /** False for an edge between two local rules of different bundles (ADR 0036). */
      in_force: boolean;
      /**
       * False when the far side is a local rule of another bundle and this
       * one is shared (ADR 0049, `contradictionBlocks`).
       */
      blocks: boolean;
      /** ADR 0047: the stored approval and the fingerprints of owner and target. */
      approval: string | null;
      src_fp: string;
      dst_fp: string;
    }[]
  > {
    if (keys.length === 0 || rels.length === 0) return [];
    const res = await this.pool.query<{
      path: string;
      section_id: string;
      dir: "out" | "in";
      rel: string;
      in_force: boolean;
      blocks: boolean | null;
      approval: string | null;
      src_fp: string;
      dst_fp: string;
    }>(
      `WITH h(path, sid) AS (SELECT * FROM unnest($1::text[], $2::text[]))
       SELECT * FROM (
         SELECT h.path, h.sid AS section_id, 'out' AS dir, l.rel,
                NOT (s.scope = 'local' AND t.scope = 'local' AND s.bundle_id <> t.bundle_id) AS in_force,
                NOT (s.scope = 'shared' AND t.scope = 'local' AND s.bundle_id <> t.bundle_id) AS blocks,
                l.approval, s.fingerprint AS src_fp, t.fingerprint AS dst_fp,
                tn.path AS far_path, t.section_id AS far_id, 0 AS side
           FROM h
           JOIN catalog.notes n ON n.path = h.path
           JOIN catalog.sections s ON s.note_id = n.note_id AND s.section_id = h.sid
           JOIN catalog.links l ON l.note_id = n.note_id AND l.src_section_id = h.sid
           JOIN catalog.sections t ON t.section_id = l.dst_section_id
           JOIN catalog.notes tn ON tn.note_id = t.note_id
          WHERE s.validity = 'current' AND l.kind = 'edge' AND l.origin = 'stored'
            AND l.state IS DISTINCT FROM 'removed' AND l.rel = ANY($4)
            AND t.validity = 'current' AND NOT (t.bundle_id = ANY($3))
            -- A far end in another bundle is named «taflux://bnd_…/sec-…»;
            -- a bare id names a section of the same file, as the search
            -- index resolves it. Without this, a bare id to another
            -- bundle's section would count here and not there.
            AND t.bundle_id = l.dst_bundle_id
         UNION ALL
         SELECT h.path, h.sid, 'in', l.rel,
                NOT (s.scope = 'local' AND f.scope = 'local' AND s.bundle_id <> f.bundle_id),
                NOT (s.scope = 'shared' AND f.scope = 'local' AND s.bundle_id <> f.bundle_id),
                l.approval, f.fingerprint, s.fingerprint,
                fn.path, f.section_id, 1
           FROM h
           JOIN catalog.notes n ON n.path = h.path
           JOIN catalog.sections s ON s.note_id = n.note_id AND s.section_id = h.sid
           JOIN catalog.links l ON l.dst_section_id = h.sid
           JOIN catalog.sections f ON f.note_id = l.note_id AND f.section_id = l.src_section_id
           JOIN catalog.notes fn ON fn.note_id = f.note_id
          WHERE s.validity = 'current' AND l.kind = 'edge' AND l.origin = 'stored'
            AND l.state IS DISTINCT FROM 'removed' AND l.rel = ANY($4)
            AND f.validity = 'current' AND NOT (f.bundle_id = ANY($3))
            AND l.dst_bundle_id = s.bundle_id
       ) x
       ORDER BY path, section_id, side, rel COLLATE "C", far_path COLLATE "C", far_id COLLATE "C"`,
      [keys.map((k) => k.path), keys.map((k) => k.section_id), readable, [...rels]],
    );
    return res.rows.map(({ path, section_id, dir, rel, in_force, blocks, approval, src_fp, dst_fp }) => ({
      path,
      section_id,
      dir,
      rel,
      in_force,
      // NULL (a side outside every bundle) blocks: fail-closed.
      blocks: blocks !== false,
      approval,
      src_fp,
      dst_fp,
    }));
  }

  /**
   * Every stored edge of these kinds between two current sections, whoever
   * may read them (ADR 0114): for the index service, which works out at
   * which rules a filtering space has to say that something is missing. The
   * same conditions as `hiddenPrecedence`, and no proposals; paths, ids and what decides the
   * kind, never a title, text or note.
   */
  async precedenceEdges(rels: readonly string[]): Promise<PrecedenceEdgeRow[]> {
    if (rels.length === 0) return [];
    const res = await this.pool.query<PrecedenceEdgeRow>(
      `SELECT l.rel, l.approval,
              sn.path AS src_path, s.section_id AS src_id, s.scope AS src_scope,
              s.bundle_id AS src_bundle, s.fingerprint AS src_fp,
              tn.path AS dst_path, t.section_id AS dst_id, t.scope AS dst_scope,
              t.bundle_id AS dst_bundle, t.fingerprint AS dst_fp
         FROM catalog.links l
         JOIN catalog.notes sn ON sn.note_id = l.note_id
         JOIN catalog.sections s ON s.note_id = l.note_id AND s.section_id = l.src_section_id
         JOIN catalog.sections t ON t.section_id = l.dst_section_id AND t.bundle_id = l.dst_bundle_id
         JOIN catalog.notes tn ON tn.note_id = t.note_id
        WHERE l.kind = 'edge' AND l.origin = 'stored' AND l.rel = ANY($1)
          AND l.state IS DISTINCT FROM 'removed' AND l.state IS DISTINCT FROM 'proposed'
          AND s.validity = 'current' AND t.validity = 'current'`,
      [[...rels]],
    );
    return res.rows;
  }

  /**
   * Where these sections are, among the readable bundles: path and title
   * (Stufe 4: the far end of an edge, a section named only by its id).
   */
  async locate(
    ids: readonly string[],
    readable: readonly string[],
  ): Promise<{ path: string; section_id: string; title: string }[]> {
    if (ids.length === 0 || readable.length === 0) return [];
    const res = await this.pool.query<{ path: string; section_id: string; title: string }>(
      `SELECT n.path, s.section_id, s.title
         FROM catalog.sections s JOIN catalog.notes n USING (note_id)
        WHERE s.section_id = ANY($1) AND s.bundle_id = ANY($2)
        ORDER BY n.path COLLATE "und-x-icu", n.path, s.position`,
      [[...ids], readable],
    );
    return res.rows;
  }

  /**
   * Links from readable sections of OTHER notes to these sections (Stufe
   * 4, the open note): stored edges with their reason, and references in
   * the text. With the source's title and text (a reference is checked
   * against the text by the caller), in file order.
   */
  async linksInto(
    ids: readonly string[],
    exceptPath: string,
    readable: readonly string[],
  ): Promise<CatalogIncomingRow[]> {
    if (ids.length === 0 || readable.length === 0) return [];
    const res = await this.pool.query<CatalogIncomingRow>(
      `SELECT n.path AS src_path, f.section_id AS src_id, f.title AS src_title,
              f.body AS src_body, l.kind, l.rel, l.state, l.note, l.dst_section_id AS dst_id
         FROM catalog.links l
         JOIN catalog.sections f
           ON f.note_id = l.note_id AND f.section_id = l.src_section_id
         JOIN catalog.notes n ON n.note_id = f.note_id
        WHERE l.dst_section_id = ANY($1) AND f.bundle_id = ANY($2)
          AND n.path <> $3
          AND (l.kind = 'reference' OR (l.origin = 'stored' AND l.state IS DISTINCT FROM 'removed'))
        ORDER BY n.path COLLATE "und-x-icu", n.path, f.position, l.ord`,
      [[...ids], readable, exceptPath],
    );
    return res.rows;
  }

  /**
   * The live edges of the given sections to and from other readable,
   * current sections, with the far side's file and title: for the lines on
   * precedence under a hit (`precedenceBriefs`, corpus.ts) and the edges of
   * an open note. Both ends readable; the far end of an outgoing edge that
   * is not readable gives no row (it is counted by the index, ADR 0017).
   */
  /**
   * Every live contradiction edge between two current sections, in all
   * bundles (ADR 0037, the admin's list «Contradictions»): both ends with
   * bundle and scope. Path, id and title of an end only when its bundle is
   * in `readable` (empty otherwise): the rows count every contradiction,
   * they name only what the asker may read. Every row comes back, also
   * between two unreadable bundles: the list counts them (bundle ids and
   * scope only); the tool is for admins and humans only.
   */
  async contradictionEdges(rels: readonly string[], readable: readonly string[]): Promise<CatalogContradictionRow[]> {
    if (rels.length === 0) return [];
    const res = await this.pool.query<CatalogContradictionRow>(
      `SELECT f.bundle_id AS src_bundle, f.scope AS src_scope,
              CASE WHEN f.bundle_id = ANY($2) THEN fn.path ELSE '' END AS src_path,
              CASE WHEN f.bundle_id = ANY($2) THEN l.src_section_id ELSE '' END AS src_id,
              CASE WHEN f.bundle_id = ANY($2) THEN f.title ELSE '' END AS src_title,
              t.bundle_id AS dst_bundle, t.scope AS dst_scope,
              CASE WHEN t.bundle_id = ANY($2) THEN tn.path ELSE '' END AS dst_path,
              CASE WHEN t.bundle_id = ANY($2) THEN l.dst_section_id ELSE '' END AS dst_id,
              CASE WHEN t.bundle_id = ANY($2) THEN t.title ELSE '' END AS dst_title,
              l.state
         FROM catalog.links l
         JOIN catalog.sections f
           ON f.note_id = l.note_id AND f.section_id = l.src_section_id
         JOIN catalog.notes fn ON fn.note_id = f.note_id
         JOIN catalog.sections t ON t.section_id = l.dst_section_id
         JOIN catalog.notes tn ON tn.note_id = t.note_id
        WHERE l.kind = 'edge' AND l.origin = 'stored'
          AND l.state IS DISTINCT FROM 'removed'
          AND l.rel = ANY($1)
          AND f.validity = 'current' AND t.validity = 'current'
          AND (l.dst_bundle_id IS NULL OR t.bundle_id = l.dst_bundle_id)
        ORDER BY f.bundle_id, t.bundle_id, fn.path COLLATE "und-x-icu", f.position`,
      [rels, readable],
    );
    return res.rows;
  }

  /**
   * The title of the section each of these stands below in its note: the
   * nearest one before it with a higher heading. A section at the top of
   * its note has none and gives no row (ADR 0106).
   */
  async parentTitles(
    sections: readonly { path: string; section_id: string }[],
    readable: readonly string[],
  ): Promise<{ path: string; section_id: string; title: string }[]> {
    if (sections.length === 0 || readable.length === 0) return [];
    const res = await this.pool.query<{ path: string; section_id: string; title: string }>(
      `SELECT n.path, s.section_id, p.title
         FROM unnest($1::text[], $2::text[]) AS w(path, section_id)
         JOIN catalog.notes n ON n.path = w.path
         JOIN catalog.sections s ON s.note_id = n.note_id AND s.section_id = w.section_id
         JOIN LATERAL (
           SELECT a.title FROM catalog.sections a
            WHERE a.note_id = s.note_id AND a.position < s.position AND a.depth < s.depth
            ORDER BY a.position DESC
            LIMIT 1
         ) p ON true
        WHERE s.bundle_id = ANY($3)`,
      [sections.map((x) => x.path), sections.map((x) => x.section_id), readable],
    );
    return res.rows;
  }

  async liveEdges(sectionIds: readonly string[], readable: readonly string[]): Promise<CatalogEdgeRow[]> {
    if (sectionIds.length === 0 || readable.length === 0) return [];
    const res = await this.pool.query<CatalogEdgeRow>(
      `SELECT fn.path AS src_path, l.src_section_id AS src_id, f.title AS src_title,
              tn.path AS dst_path, l.dst_section_id AS dst_id, t.title AS dst_title,
              l.rel, l.state,
              f.bundle_id AS src_bundle, f.scope AS src_scope,
              t.bundle_id AS dst_bundle, t.scope AS dst_scope,
              l.approval, f.fingerprint AS src_fp, t.fingerprint AS dst_fp
         FROM catalog.links l
         JOIN catalog.sections f
           ON f.note_id = l.note_id AND f.section_id = l.src_section_id
         JOIN catalog.notes fn ON fn.note_id = f.note_id
         JOIN catalog.sections t ON t.section_id = l.dst_section_id
         JOIN catalog.notes tn ON tn.note_id = t.note_id
        WHERE l.kind = 'edge' AND l.origin = 'stored'
          AND l.state IS DISTINCT FROM 'removed'
          AND f.validity = 'current' AND t.validity = 'current'
          AND f.bundle_id = ANY($2) AND t.bundle_id = ANY($2)
          AND (l.src_section_id = ANY($1) OR l.dst_section_id = ANY($1))
        ORDER BY fn.path COLLATE "und-x-icu", f.position, l.rel, tn.path, t.position`,
      [sectionIds, readable],
    );
    return res.rows;
  }

  async close(): Promise<void> {
    await this.pool.end().catch(() => undefined);
  }
}

/**
 * The text an edge's target is looked for in (Stufe 4): the editor's
 * `findTargets` joined section title, note title, folder and id. Folded as
 * `CATALOG_WORDS_SQL`.
 */
const TARGET_WORDS_SQL = `lower(normalize(s.title || ' ' || n.title || ' ' || ${"regexp_replace(regexp_replace(CASE WHEN strpos(n.path, '/') = 0 THEN '' ELSE regexp_replace(n.path, '/[^/]*$', '') END, '^bundles/', ''), '^bundles$', '')"} || ' ' || s.section_id, NFC) COLLATE "und-x-icu")`;

/** The section's own type, as the editor shows it (not the note's). */
const OWN_TYPE_SQL = `SELECT min(tt.term) FROM catalog.section_terms tt
   WHERE tt.note_id = s.note_id AND tt.section_id = s.section_id
     AND tt.kind = 'type' AND tt.bundle_id = ANY($1)`;

/** The editor's folder of a file (folderOf): its directory without bundles/. */
const FOLDER_SQL = `regexp_replace(regexp_replace(CASE WHEN strpos(n.path, '/') = 0 THEN '' ELSE regexp_replace(n.path, '/[^/]*$', '') END, '^bundles/', ''), '^bundles$', '')`;

function isoOrNull(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * Writes notes with their sections, links and terms, many rows per
 * statement (Schritt 10: row by row the first pass over 2000
 * notes spent 4.8 s here, bundled 0.6 s). Same rows as one by one: a
 * doubled section id keeps the first (the index service reports it).
 */
async function insertNotes(
  client: pg.PoolClient,
  notes: readonly CatalogNote[],
  commit: string,
  /** `catalog`, or `pg_temp` for the consistency check's copy. */
  schema = "catalog",
): Promise<void> {
  if (notes.length === 0) return;
  const ids = await insertRows(
    client,
    `${schema}.notes`,
    [
      "repo_id",
      "path",
      "bundle_id",
      "title",
      "own_title",
      "unaddressed",
      "type",
      "proposal_for",
      "blob",
      "fingerprint",
      "agent_sources",
      "commit",
    ],
    notes.map((n) => [
      CATALOG_REPO_MAIN,
      n.path,
      n.bundle_id,
      n.title,
      n.own_title,
      n.unaddressed,
      n.type,
      n.proposal_for,
      n.blob,
      n.fingerprint,
      JSON.stringify(n.agent_sources),
      commit,
    ]),
    ["note_id", "path"],
  );
  // By path, not by position: PostgreSQL does not promise RETURNING in
  // the order of VALUES.
  const idOf = new Map(ids.map((r) => [r.path as string, r.note_id]));
  const sections: unknown[][] = [];
  const links: unknown[][] = [];
  const terms: unknown[][] = [];
  notes.forEach((n) => {
    const noteId = idOf.get(n.path);
    const seen = new Set<string>();
    for (const s of n.sections) {
      if (seen.has(s.section_id)) continue;
      seen.add(s.section_id);
      sections.push([noteId, n.bundle_id, ...SECTION_COLS.map((c) => (c === "scope" ? (s.scope ?? "shared") : s[c]))]);
    }
    for (const [ord, l] of n.links.entries()) {
      links.push([
        noteId,
        l.src_section_id,
        n.bundle_id,
        l.kind,
        l.rel,
        l.state,
        l.origin,
        l.dst_bundle_id,
        l.dst_section_id,
        l.note ?? null,
        ord,
        l.approval ?? null,
      ]);
    }
    for (const t of n.terms) terms.push([noteId, t.section_id, n.bundle_id, t.kind, t.term]);
  });
  await insertRows(client, `${schema}.sections`, ["note_id", "bundle_id", ...SECTION_COLS], sections);
  await insertRows(
    client,
    `${schema}.links`,
    [
      "note_id",
      "src_section_id",
      "src_bundle_id",
      "kind",
      "rel",
      "state",
      "origin",
      "dst_bundle_id",
      "dst_section_id",
      "note",
      "ord",
      "approval",
    ],
    links,
  );
  await insertRows(client, `${schema}.section_terms`, ["note_id", "section_id", "bundle_id", "kind", "term"], terms);
}

/** Parameters per statement: PostgreSQL takes at most 65 535. */
const MAX_PARAMS = 30_000;

/**
 * Multi-row INSERT in chunks; the values take their types from the
 * columns, as in a one-row INSERT. With `returning`, those columns of the
 * rows written.
 */
async function insertRows(
  client: pg.PoolClient,
  table: string,
  cols: readonly string[],
  rows: readonly unknown[][],
  returning?: readonly string[],
): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  const per = Math.max(1, Math.floor(MAX_PARAMS / cols.length));
  for (let i = 0; i < rows.length; i += per) {
    const chunk = rows.slice(i, i + per);
    const params: unknown[] = [];
    const tuples = chunk.map((r) => {
      const at = params.length;
      params.push(...r);
      return `(${r.map((_, k) => `$${at + k + 1}`).join(", ")})`;
    });
    const res = await client.query<Record<string, unknown>>(
      `INSERT INTO ${table} (${cols.join(", ")}) VALUES ${tuples.join(", ")}` +
        (returning ? ` RETURNING ${returning.join(", ")}` : ""),
      params,
    );
    if (returning) out.push(...res.rows);
  }
  return out;
}
