#!/usr/bin/env node
/**
 * Fetches articles of the German Wikipedia for the bundle `fachwissen` of
 * the large demo (docs/entwurf/demo-ausbau.md#tfx-18da7e3).
 *
 * WHO runs it: a person, once, on a machine that reaches de.wikipedia.org.
 * The result is committed. The demo build never downloads anything, so two
 * builds stay identical (test:demo checks that).
 *
 * WHAT it does: walks the categories below (and their subcategories, up to
 * --tiefe levels), fetches each article as plain text with its revision id,
 * and writes one file per article to packages/mcp-server/demo/fachwissen/,
 * until about --abschnitte sections are together. The folders follow the
 * categories: `brandschutz/<subcategory>/<its subcategory>/<article>.md`,
 * at most three levels with the default --tiefe 2. Each file names its
 * source, revision and licence (CC BY-SA 4.0); LIZENZ.txt beside them says
 * what the licence asks for. The texts are shortened (below) and otherwise
 * kept as Wikipedia has them; CC BY-SA 4.0 asks that changes be named, and
 * LIZENZ.txt and the demo's schema/repo.md name these.
 *
 *   node packages/mcp-server/scripts/fachwissen-holen.mjs [--abschnitte 10000] [--tiefe 2] [--verweise 200] [--ersetzen] [--test]
 *
 * --test: a short trial run with the first 3 categories and at most 50
 * articles (plus those their links bring in).
 *
 * File format (read by src/demo/fachwissen.ts): frontmatter, then the lead
 * text without heading, then one `## ` section per kept section. Sections
 * are flat: a subsection's heading is «Parent: Child». Sections with less
 * than MIN_SECTION_CHARS of text and the lists at the end of an article
 * (literature, links, references) are left out.
 */
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const API = "https://de.wikipedia.org/w/api.php";
// Wikimedia asks every client to name itself and a contact
// (https://meta.wikimedia.org/wiki/User-Agent_policy).
const USER_AGENT =
  "taflux-demo-fachwissen/1.0 (https://github.com/taflux-org/taflux-public)";
const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "demo", "fachwissen");

/** The categories, in this order: the first ones fill the demo first. */
const CATEGORIES = [
  "Kategorie:Brandschutz",
  "Kategorie:Bauphysik",
  "Kategorie:Anlagentyp (Gebäudetechnik)",
  "Kategorie:Lüftungstechnik",
  "Kategorie:Arbeitsschutz",
  "Kategorie:Baustoff",
  "Kategorie:Bauingenieurwesen",
];

/** Sections at the end of an article that list, rather than say, something. */
const SKIP_SECTIONS = new Set([
  "literatur",
  "weblinks",
  "einzelnachweise",
  "siehe auch",
  "anmerkungen",
  "quellen",
  "fußnoten",
  "belege",
  "weiterführende literatur",
  "filme",
  "rezeption",
]);

const MIN_SECTION_CHARS = 150;
const TEST_CATEGORIES = 3;
const TEST_FILES = 50;
/** Links kept per article: to other articles of this collection. */
const MAX_LINKS = 4;

function args() {
  const a = process.argv.slice(2);
  const num = (name, dflt) => {
    const i = a.indexOf(name);
    if (i < 0) return dflt;
    const n = Number(a[i + 1]);
    if (!Number.isInteger(n) || n < 1) {
      console.error(`${name} braucht eine ganze Zahl ≥ 1`);
      process.exit(2);
    }
    return n;
  };
  const test = a.includes("--test");
  return {
    target: num("--abschnitte", 10000),
    depth: num("--tiefe", 2),
    replace: a.includes("--ersetzen"),
    // A short trial run: the first TEST_CATEGORIES categories, at most
    // TEST_FILES articles (plus the ones their links bring in).
    categories: test ? CATEGORIES.slice(0, TEST_CATEGORIES) : CATEGORIES,
    maxFiles: test ? TEST_FILES : Infinity,
    follow: num("--verweise", 200),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** One API call; waits and retries when the servers ask for it (maxlag, 429). */
async function api(params) {
  const url = `${API}?${new URLSearchParams({
    format: "json",
    formatversion: "2",
    maxlag: "5",
    ...params,
  })}`;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
    const retryAfter = Number(res.headers.get("retry-after") ?? "5");
    if (res.status === 429 || res.status >= 500) {
      if (attempt >= 5) throw new Error(`${res.status} von ${url}`);
      await sleep(retryAfter * 1000);
      continue;
    }
    const body = await res.json();
    if (body.error?.code === "maxlag") {
      if (attempt >= 5) throw new Error(`maxlag von ${url}`);
      await sleep(retryAfter * 1000);
      continue;
    }
    if (body.error) throw new Error(`${body.error.code}: ${body.error.info}`);
    return body;
  }
}

/** Members of a category: articles (namespace 0) or subcategories (14). */
async function members(category, namespace) {
  const out = [];
  let cont = {};
  for (;;) {
    const body = await api({
      action: "query",
      list: "categorymembers",
      cmtitle: category,
      cmnamespace: String(namespace),
      cmlimit: "500",
      ...cont,
    });
    out.push(...(body.query?.categorymembers ?? []).map((m) => m.title));
    if (!body.continue) return out;
    cont = { cmcontinue: body.continue.cmcontinue };
  }
}

/** The folder name of a category: «Kategorie:Brandschutz» → `brandschutz`. */
function folderOf(category) {
  return slugOf(category.replace(/^Kategorie:/, ""), new Set());
}

/**
 * Article titles with their folder, breadth first: each category's articles
 * before its subcategories'. The folder follows the categories: a
 * category of the list above is a folder directly in the bundle, its
 * subcategory a folder in it, and so on (at most 1 + depth levels). An
 * article or category reached twice stays where it was found first.
 */
async function* titles(depth, categories) {
  const seenCats = new Set();
  const seenPages = new Set();
  let level = categories.map((cat) => ({ cat, dir: [folderOf(cat)] }));
  for (let d = 0; d <= depth && level.length; d++) {
    const next = [];
    for (const { cat, dir } of level) {
      if (seenCats.has(cat)) continue;
      seenCats.add(cat);
      const pages = await members(cat, 0);
      if (d === 0 && pages.length === 0) {
        console.warn(`Warnung: ${cat} ist leer oder existiert nicht.`);
      }
      for (const title of pages) {
        if (seenPages.has(title) || title.startsWith("Liste ")) continue;
        seenPages.add(title);
        yield { title, dir };
      }
      if (d < depth) {
        for (const sub of await members(cat, 14)) {
          next.push({ cat: sub, dir: [...dir, folderOf(sub)] });
        }
      }
    }
    level = next;
  }
}

/**
 * The article as plain text, with its revision id and the titles it links
 * to (the first batch of up to 500 is enough here); undefined when missing.
 */
async function article(title) {
  const body = await api({
    action: "query",
    prop: "extracts|revisions|links",
    explaintext: "1",
    exsectionformat: "wiki",
    rvprop: "ids",
    plnamespace: "0",
    pllimit: "max",
    redirects: "1",
    titles: title,
  });
  const page = body.query?.pages?.[0];
  if (!page || page.missing || !page.extract) return undefined;
  return {
    title: page.title,
    text: page.extract,
    revision: String(page.revisions?.[0]?.revid ?? ""),
    links: (page.links ?? []).map((l) => l.title),
  };
}

/**
 * Up to MAX_LINKS titles the article links to that belong to this
 * collection's categories: those in the article's own folder first, then
 * the others, each in Wikipedia's order. The demo turns some of them into
 * links in the text and some into edges (src/demo/fachwissen.ts).
 */
function linksOf(a, dir, catalog) {
  const own = dir.join("/");
  const inCollection = a.links.filter((t) => t !== a.title && catalog.has(t));
  const same = inCollection.filter((t) => catalog.get(t).join("/") === own);
  const other = inCollection.filter((t) => catalog.get(t).join("/") !== own);
  return [...same, ...other].slice(0, MAX_LINKS);
}

/** Removes what plain text keeps of formulas; they read as noise. */
function clean(text) {
  return text
    .replace(/\{\\displaystyle[^}]*\}/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A line that Markdown would read as a heading or a comment is escaped. */
function escapeLine(line) {
  if (/^\s{0,3}#/.test(line)) return line.replace("#", "\\#");
  if (line.trim().startsWith("<!--")) return line.replace("<", "&lt;");
  return line;
}

/**
 * Lead text and flat sections. A heading of level 3 or deeper becomes
 * «Parent: Child», so «Geschichte» under two parents stays two names.
 */
function sectionsOf(text) {
  const lines = text.split("\n");
  const lead = [];
  const sections = [];
  const path = [];
  let cur;
  let skipping = 0;
  for (const line of lines) {
    const h = /^(={2,6})\s*(.+?)\s*\1\s*$/.exec(line);
    if (!h) {
      if (skipping) continue;
      (cur ? cur.lines : lead).push(escapeLine(line));
      continue;
    }
    const level = h[1].length;
    const title = h[2];
    if (skipping && level > skipping) continue;
    skipping = 0;
    if (SKIP_SECTIONS.has(title.toLowerCase())) {
      skipping = level;
      cur = undefined;
      continue;
    }
    path.length = level - 2;
    path.push(title);
    cur = { title: path.join(": "), lines: [] };
    sections.push(cur);
  }
  return {
    lead: clean(lead.join("\n")),
    sections: sections
      .map((s) => ({ title: s.title, body: clean(s.lines.join("\n")) }))
      .filter((s) => s.body.length >= MIN_SECTION_CHARS),
  };
}

/** A file name after the rule for new names (ADR 0063). */
function slugOf(title, taken) {
  const base =
    title
      .toLowerCase()
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/ß/g, "ss")
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 50)
      .replace(/-+$/, "") || "artikel";
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  taken.add(slug);
  return slug;
}

function fileText(a, parts, retrieved, links) {
  const page = a.title.replace(/ /g, "_");
  const front = [
    "---",
    `title: ${JSON.stringify(a.title)}`,
    `source: https://de.wikipedia.org/wiki/${encodeURIComponent(page)}`,
    `revision: "${a.revision}"`,
    `history: https://de.wikipedia.org/w/index.php?title=${encodeURIComponent(page)}&action=history`,
    `retrieved: ${retrieved}`,
    "license: CC BY-SA 4.0",
    ...(links.length ? [`links: ${JSON.stringify(links)}`] : []),
    "---",
    "",
  ];
  const body = [parts.lead, ""];
  for (const s of parts.sections) body.push(`## ${s.title}`, "", s.body, "");
  return `${front.join("\n")}${body.join("\n").trimEnd()}\n`;
}

const LICENCE = (retrieved, count) => `Texte aus der deutschsprachigen Wikipedia
==========================================

Die ${count === undefined ? "" : `${count} `}Dateien *.md in diesem Ordner und seinen Unterordnern sind Artikel der
deutschsprachigen Wikipedia (https://de.wikipedia.org), abgerufen am
${retrieved} mit packages/mcp-server/scripts/fachwissen-holen.mjs.

Lizenz: Creative Commons Namensnennung – Weitergabe unter gleichen
Bedingungen 4.0 International (CC BY-SA 4.0),
https://creativecommons.org/licenses/by-sa/4.0/deed.de

Was die Lizenz verlangt, und wo es steht:

- Titel, Quelle und Version: oben in jeder Datei (title, source, revision).
- Die Autorinnen und Autoren: in der Versionsgeschichte des Artikels
  (history, oben in jeder Datei).
- Verweise: «links» oben in einer Datei nennt bis zu ${MAX_LINKS} andere
  Artikel dieser Sammlung, auf die der Artikel in der Wikipedia verlinkt.
  Die Demo macht daraus bei einigen Artikeln eine Zeile «Siehe auch» mit
  einem Link am Ende des ersten Abschnitts, bei anderen eine Kante
  «betrifft»; das ist die einzige Ergänzung am Text.
- Änderungen: Die Texte sind gekürzt, sonst unverändert. Weggelassen sind
  Formeln, die Listen am Ende eines Artikels (Literatur, Weblinks,
  Einzelnachweise und ähnliche) und Abschnitte mit weniger als
  ${MIN_SECTION_CHARS} Zeichen Text. Die Überschriften von
  Unterabschnitten sind mit der Überschrift darüber zusammengezogen
  («Geschichte: Mittelalter»).

Diese Texte stehen nicht unter der Lizenz des Projekts (Apache 2.0),
sondern unter CC BY-SA 4.0. Die Demo «Ingenieurbüro» (grosse Grösse)
schreibt sie in das Bundle «fachwissen»; dort nennt jede Notiz Quelle und
Version ihres Artikels, und schema/repo.md der Demo nennt die Lizenz.
`;

async function main() {
  const { target, depth, replace, categories, maxFiles, follow } = args();
  await mkdir(OUT, { recursive: true });
  const existing = await readdir(OUT);
  if (existing.length && !replace) {
    console.error(
      `${OUT} ist nicht leer. Lösch den Ordner vorher (rm -r), oder ` +
        `überschreib mit --ersetzen; Dateien, die nicht mehr vorkommen, ` +
        `bleiben dann liegen.`,
    );
    process.exit(2);
  }
  const retrieved = new Date().toISOString().slice(0, 10);
  // The notice first: whoever reads the folder while articles are still
  // arriving (the demo, its tests) finds it beside every article.
  await writeFile(join(OUT, "LIZENZ.txt"), LICENCE(retrieved), "utf8");
  // Every title of the categories first, with its folder: a link counts
  // only when its target belongs to the collection, and a target fetched
  // for a link goes into its own category's folder.
  const catalog = new Map();
  for await (const { title, dir } of titles(depth, categories)) catalog.set(title, dir);
  console.log(`${catalog.size} Artikel in ${categories.length} Kategorien und ihren Unterkategorien`);

  const taken = new Set();
  const fetched = new Set();
  const written = [];
  let sections = 0;
  let files = 0;
  /** Fetches and writes one article; its links are kept, not followed. */
  const fetchOne = async (title, dir) => {
    fetched.add(title);
    const a = await article(title);
    if (!a) return;
    const parts = sectionsOf(a.text);
    // The lead becomes a section of its own (planImport wraps it under the
    // title). Without a lead the article is left out: its first section
    // would stand without the definition the article starts with.
    if (!parts.lead) return;
    fetched.add(a.title);
    const links = linksOf(a, dir, catalog);
    await mkdir(join(OUT, ...dir), { recursive: true });
    await writeFile(
      join(OUT, ...dir, `${slugOf(a.title, taken)}.md`),
      fileText(a, parts, retrieved, links),
      "utf8",
    );
    written.push(links);
    files++;
    sections += 1 + parts.sections.length;
    if (files % 50 === 0) console.log(`${files} Artikel, ${sections} Abschnitte …`);
  };
  for (const [title, dir] of catalog) {
    if (sections >= target || files >= maxFiles) break;
    await fetchOne(title, dir);
  }
  // The links of the first --verweise articles are followed: a target not
  // fetched yet is fetched now, so these links lead somewhere in the demo.
  // Its own links are kept but not followed.
  for (const title of written.slice(0, follow).flat()) {
    if (!fetched.has(title)) await fetchOne(title, catalog.get(title));
  }
  await writeFile(join(OUT, "LIZENZ.txt"), LICENCE(retrieved, files), "utf8");
  console.log(`Fertig: ${files} Artikel, ${sections} Abschnitte in ${OUT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
