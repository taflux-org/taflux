/**
 * The bundle `fachwissen` of the large demo: articles of the German
 * Wikipedia, written by one person in one commit
 * (docs/graveyard/entwurf/demo-ausbau.md#tfx-18da7e3).
 *
 * WHO writes the texts: `scripts/fachwissen-holen.mjs`, run once by a
 * person; the files lie in `packages/mcp-server/demo/fachwissen/` and are
 * committed. WHEN they are read: on every build of the large demo
 * (fixture-gross.ts); nothing is downloaded then. WHAT the generator does
 * with them: `writeArticles`, below.
 *
 * The texts are under CC BY-SA 4.0, not under the project's licence. That
 * is why every file must name its source and revision, and why LIZENZ.txt
 * must lie beside them: `readFachwissen` refuses a folder without it, so
 * the notice cannot get lost while the texts stay.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  addEdge,
  assertCreateInvariants,
  type BundleMap,
  bundleAddress,
  composeHeader,
  confirmSection,
  edgeClass,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
  getSection,
  importedSectionState,
  linkHref,
  listSections,
  type NoteState,
  normalizeIds,
  noteStateOf,
  nowIso,
  type ParsedDocument,
  parseDocument,
  planImport,
  randomSalt,
  replaceSectionBody,
  runCommitGate,
  serializeDocument,
  upsertSectionState,
  type Vocabulary,
  withHeader,
} from "@taflux/knowledge-store";
import { parse as parseYaml } from "yaml";

import { lastChangeActor } from "../attribution.js";
import { loadBundleMap } from "../bundle-registry.js";
import { isKnowledgeFile, readView } from "../operations/notes.js";
import { confirmingPerson } from "../operations/section-state.js";
import { generatedOfWrite, loadVocabulary, regenerateDerivedFiles, stampLastChange } from "../operations/write-path.js";
import { DemoContentError } from "./content.js";

/** One article as `fachwissen-holen.mjs` wrote it. */
export interface FachwissenArticle {
  /** Path in the bundle, e.g. `brandschutz/loeschanlage/sprinkleranlage.md`. */
  file: string;
  title: string;
  /** `https://de.wikipedia.org/wiki/…`: the document id of the import. */
  source: string;
  /** Wikipedia's revision id: the version of the import. */
  revision: string;
  /** Lead text and `## ` sections, without the frontmatter. */
  body: string;
  /**
   * Titles of other articles of the collection this one links to in
   * Wikipedia, at most four. Some become a link in the text, some edges
   * (`writeArticles`); a title not among the articles is left out.
   */
  links: string[];
}

/** The licence every article must name (CC BY-SA 4.0, see LIZENZ.txt). */
export const FACHWISSEN_LICENSE = "CC BY-SA 4.0";
/** The notice beside the articles. */
export const FACHWISSEN_NOTICE = "LIZENZ.txt";
/** Articles that get a line «Siehe auch» with a link to another one. */
export const FACHWISSEN_TEXT_LINKS = 100;
/** The next articles, which get up to four edges instead. */
export const FACHWISSEN_EDGE_ARTICLES = 100;
/** The relation of those edges, from the demo's vocabulary. */
export const FACHWISSEN_EDGE_TYPE = "betrifft";
/** The note on each of them: they are made, not chosen by a person. */
export const FACHWISSEN_EDGE_NOTE = "Für die Demo erzeugt, aus den Links der Wikipedia";

// The rule for new names (ADR 0063): the file becomes a note under this
// name, in folders named by the same rule.
const FILE_NAME = /^[a-z0-9](?:[a-z0-9_-]{0,54}[a-z0-9])?\.md$/;
const FOLDER_NAME = /^[a-z0-9](?:[a-z0-9_-]{0,58}[a-z0-9])?$/;
/** Folders below the bundle: `brandschutz/<sub>/<subsub>` at most. */
export const FACHWISSEN_MAX_FOLDERS = 3;
const SOURCE = /^https:\/\/de\.wikipedia\.org\/wiki\/\S+$/;

function fail(file: string, msg: string): never {
  throw new DemoContentError(`fachwissen/${file}: ${msg}`);
}

/**
 * Where the articles lie: `demo/fachwissen` in the package
 * `@taflux/mcp-server`, found upwards from this module like the text of the
 * large demo (content.ts, `grossContentDir`). `undefined` while nobody has
 * fetched them: the demo is then built without the bundle's notes.
 */
export function fachwissenContentDir(): string | undefined {
  let d = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    if (existsSync(join(d, "package.json")) && existsSync(join(d, "demo"))) {
      const candidate = join(d, "demo", "fachwissen");
      return existsSync(candidate) ? candidate : undefined;
    }
    const up = dirname(d);
    if (up === d) return undefined;
    d = up;
  }
}

/**
 * Reads the articles in file-name order. Fails loudly, with the file: an
 * article without source, revision or licence must not reach the demo, and
 * neither may articles without the notice beside them.
 */
export function readFachwissen(dir: string | undefined): FachwissenArticle[] {
  if (!dir || !existsSync(dir)) return [];
  const names: string[] = [];
  const walk = (d: string) => {
    for (const n of readdirSync(d).sort()) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (n.endsWith(".md")) names.push(relative(dir, p).split(sep).join("/"));
    }
  };
  walk(dir);
  names.sort();
  if (names.length === 0) return [];
  if (!existsSync(join(dir, FACHWISSEN_NOTICE))) {
    throw new DemoContentError(
      `fachwissen: ${names.length} articles without ${FACHWISSEN_NOTICE}; ` +
        `the licence (${FACHWISSEN_LICENSE}) asks for the notice beside them`,
    );
  }
  return names.map((file) => {
    const parts = file.split("/");
    const folders = parts.slice(0, -1);
    // biome-ignore lint/style/noNonNullAssertion: split always returns at least one part.
    if (!FILE_NAME.test(parts[parts.length - 1]!) || !folders.every((f) => FOLDER_NAME.test(f))) {
      fail(file, "a name breaks the rule for new names (ADR 0063)");
    }
    if (folders.length > FACHWISSEN_MAX_FOLDERS) {
      fail(file, `more than ${FACHWISSEN_MAX_FOLDERS} folders below the bundle`);
    }
    const text = readFileSync(join(dir, file), "utf8").replace(/\r\n/g, "\n");
    const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
    if (!m) fail(file, "the file starts with frontmatter (---)");
    // biome-ignore lint/style/noNonNullAssertion: group 1 of the frontmatter pattern is not optional, so a match always has it.
    const front = (parseYaml(m[1]!) ?? {}) as Record<string, unknown>;
    const title = typeof front.title === "string" ? front.title.trim() : "";
    const source = String(front.source ?? "");
    const revision = String(front.revision ?? "");
    if (!title) fail(file, "title is missing");
    if (!SOURCE.test(source)) fail(file, `source is not an article of de.wikipedia.org: "${source}"`);
    if (!/^\d+$/.test(revision)) fail(file, `revision is Wikipedia's revision id, not "${revision}"`);
    if (front.license !== FACHWISSEN_LICENSE) {
      fail(file, `license must be "${FACHWISSEN_LICENSE}"`);
    }
    const body = text.slice(m[0].length).trim();
    if (!body || /^\s{0,3}#/.test(body)) {
      fail(file, "the article starts with its lead text, without a heading");
    }
    const links = front.links ?? [];
    if (!Array.isArray(links) || !links.every((l) => typeof l === "string")) {
      fail(file, "links is a list of article titles");
    }
    return { file, title, source, revision, body: `${body}\n`, links: links as string[] };
  });
}

/**
 * The header composed and the commit gate run, as `finalizeWrite` does for
 * a write (operations/write-path.ts), without writing or committing.
 */
async function composeChecked(
  fs: FileSystemPort,
  vocab: Vocabulary,
  bundles: BundleMap,
  file: string,
  doc: ParsedDocument,
  note: NoteState,
  meta: { previous: NoteState | null; confirming?: boolean },
): Promise<{ doc: ParsedDocument; markdown: string }> {
  // As finalizeWrite (ADR 0095): kept when the text on disk is the same,
  // so the confirmation in step 3 does not move it past itself.
  const generated = await generatedOfWrite(fs, file, doc, { actor: "human" });
  const stamped = await stampLastChange(fs, file, doc, note);
  const finalDoc = withHeader(doc, composeHeader(doc, stamped, vocab, generated));
  const person = lastChangeActor();
  runCommitGate(file, finalDoc, vocab, {
    bundles,
    previous: meta.previous,
    authorship: {
      actor: "human",
      ...(meta.confirming ? { confirming: true } : {}),
      ...(person ? { person } : {}),
    },
  });
  return { doc: finalDoc, markdown: serializeDocument(finalDoc) };
}

/**
 * Writes `articles` into `bundle` with ONE commit, in the name of the
 * signed-in person of the call (the generator's `as`). Returns the number
 * of commits (0 without articles).
 *
 * Why not the tools: through them each section would be a commit of its
 * own, and each confirmation searches every note for edges pointing at it
 * (docs/graveyard/entwurf/demo-ausbau.md#tfx-ae346ec, «Bauzeit»); with some 10 000
 * sections that is hours. So the same building blocks run here in memory,
 * per file:
 *
 *  1. the import (`planImport`, `importedSectionState`): source and
 *     revision of the article in the header, every section unconfirmed;
 *  2. the references, from the article's `links` resolved to articles of
 *     this commit, in path order: the first FACHWISSEN_TEXT_LINKS articles
 *     with one get a line «Siehe auch» with a link at the end of their
 *     first section; the next FACHWISSEN_EDGE_ARTICLES get up to four edges
 *     «betrifft» from their first section to the first section of each
 *     target, as proposals; then the commit gate as for a new file;
 *  3. the confirmation of every section (`confirmSection`) by the signed-in
 *     person, which also confirms the proposed edges, since their far ends
 *     are confirmed in the same commit (`settleEdgesOnReview`); then the
 *     commit gate as for a confirmation, against the state of step 2.
 *
 * What the tools check besides and this does not: the role of the person
 * (the caller checks it, generate.ts), four eyes and open contradictions.
 * None of them can apply: the notes are new, «betrifft» is no
 * contradiction, and the bundle has no four-eyes rule (checked below,
 * fail-closed).
 */
export async function writeArticles(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  args: {
    bundle: string;
    articles: readonly FachwissenArticle[];
    /** Tests only: fewer than FACHWISSEN_TEXT_LINKS / FACHWISSEN_EDGE_ARTICLES. */
    textLinks?: number;
    edgeArticles?: number;
  },
): Promise<number> {
  const maxTextLinks = args.textLinks ?? FACHWISSEN_TEXT_LINKS;
  const maxEdgeArticles = args.edgeArticles ?? FACHWISSEN_EDGE_ARTICLES;
  if (args.articles.length === 0) return 0;
  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  const info = bundles.byPath(args.bundle);
  if (!info) throw new Error(`demo: bundle "${args.bundle}" does not exist`);
  // Four eyes would forbid the writer to confirm her own text; writing
  // past that rule would show confirmations no tool could have made.
  if (info.four_eyes) {
    throw new Error(`demo: "${args.bundle}" has the four-eyes rule; articles are written by one person`);
  }
  const by = await confirmingPerson();
  const articles = [...args.articles].sort((x, y) => (x.file < y.file ? -1 : x.file > y.file ? 1 : 0));

  // Step 1 for all articles first: the references need the ids of their
  // targets.
  const planned = new Map<
    string,
    { a: FachwissenArticle; file: string; doc: ParsedDocument; note: NoteState; firstId: string }
  >();
  const firstOf = new Map<string, { file: string; id: string }>();
  const idCount = new Map<string, number>();
  // Ids unique in the whole base (ADR 0099). This writes past the tools,
  // so it keeps out of the way itself: the ids already there, and those it
  // mints for the articles before.
  const reserved = new Set<string>();
  for (const rel of await fs.listFiles(".")) {
    if (!isKnowledgeFile(rel)) continue;
    const text = await fs.readFile(rel);
    if (text !== null) for (const s of listSections(readView(text))) if (s.id) reserved.add(s.id);
  }
  for (const a of articles) {
    const file = `${info.path}/${a.file}`;
    if ((await fs.readFile(file)) !== null) {
      throw new Error(`demo: ${file} exists already; articles never overwrite`);
    }
    const plan = planImport({
      // The article's title as the note's title: without it, planImport
      // would take the first heading, a section's.
      markdown: `---\ntitle: ${JSON.stringify(a.title)}\n---\n\n${a.body}`,
      vocabulary: vocab,
      type: "concept",
      documentId: a.source,
      revision: a.revision,
    });
    if (plan.usedFallbackType) {
      throw new Error(`demo: the vocabulary has no type "concept"`);
    }
    const { doc } = normalizeIds(parseDocument(plan.markdown), file, {
      // One draw per article, as before: the demo's ids come from one
      // deterministic stream, and a draw fewer would change every id after.
      salt: randomSalt(16),
      reserved,
      drawn: [],
    });
    for (const s of listSections(doc)) reserved.add(s.id);
    let note: NoteState = { sections: [], sources: [plan.provenance] };
    for (const s of listSections(doc)) {
      const state = importedSectionState({
        id: s.id,
        type: plan.type,
        classification: "public",
        tier: plan.tier ?? "informational",
        sourceId: plan.provenance.id,
      });
      assertCreateInvariants(state);
      note = upsertSectionState(note, state);
      idCount.set(s.id, (idCount.get(s.id) ?? 0) + 1);
    }
    // biome-ignore lint/style/noNonNullAssertion: the body is not empty and starts with lead text (checked when the articles are read), and planImport gives that text a section of its own.
    const firstId = listSections(doc)[0]!.id;
    planned.set(a.title, { a, file, doc, note, firstId });
    firstOf.set(a.title, { file, id: firstId });
  }

  // Step 2: the references. An edge names its target by bundle and
  // section id only (`taflux://bnd_…/sec-…`). The ids are unique (above);
  // a target whose id occurs twice among these articles would still be left
  // out, or the edge could point at the wrong one.
  const targetsOf = (a: FachwissenArticle) =>
    a.links
      .map((t) => firstOf.get(t))
      .filter((t): t is { file: string; id: string } => !!t && t.file !== `${info.path}/${a.file}`);
  const self = { path: info.path, bundle_id: info.bundle_id };
  let textLinks = 0;
  let edgeArticles = 0;
  for (const p of planned.values()) {
    const targets = targetsOf(p.a);
    const target = targets[0];
    if (target === undefined) continue;
    if (textLinks < maxTextLinks) {
      // biome-ignore lint/style/noNonNullAssertion: the targets come from p.a.links through firstOf.
      const title = p.a.links.find((l) => firstOf.get(l) === target)!;
      const href = linkHref({ file: target.file, sectionId: target.id }, p.file, { from: self, to: self });
      // biome-ignore lint/style/noNonNullAssertion: firstId is a section of p.doc (step 1).
      const body = getSection(p.doc, p.firstId)!.body.trimEnd();
      p.doc = replaceSectionBody(p.doc, p.firstId, `${body}\n\nSiehe auch: [${title}](${href})\n`);
      textLinks++;
    } else if (edgeArticles < maxEdgeArticles) {
      const unique = targets.filter((t) => idCount.get(t.id) === 1);
      if (unique.length === 0) continue;
      // biome-ignore lint/style/noNonNullAssertion: step 1 wrote a state for every section of p.doc.
      const state = p.note.sections.find((x) => x.id === p.firstId)!;
      let edges = state.edges;
      for (const t of unique) {
        edges = addEdge(
          edges,
          FACHWISSEN_EDGE_TYPE,
          bundleAddress(info.bundle_id, t.id),
          "proposed",
          FACHWISSEN_EDGE_NOTE,
        );
      }
      p.note = upsertSectionState(p.note, { ...state, edges });
      edgeArticles++;
    }
  }

  // Step 3, per file: the gate as a new file, then the confirmation.
  const confirmedIds = new Set(idCount.keys());
  const pending = new Map<string, string>();
  for (const p of planned.values()) {
    const imported = await composeChecked(fs, vocab, bundles, p.file, p.doc, p.note, {
      previous: null,
    });
    // On disk, not committed: the confirmation compares with it, as a
    // confirmation compares with the file before it (stampLastChange).
    await fs.writeFile(p.file, imported.markdown);

    const before = noteStateOf(imported.doc);
    let confirmed = before;
    for (const s of listSections(imported.doc)) {
      // biome-ignore lint/style/noNonNullAssertion: step 1 wrote a state for every section, and composeChecked writes them into the header that noteStateOf reads.
      const state = confirmed.sections.find((x) => x.id === s.id)!;
      confirmed = confirmSection(confirmed, s.id, "human", {
        by,
        at: nowIso(),
        // biome-ignore lint/style/noNonNullAssertion: s is one of the sections of imported.doc.
        body: getSection(imported.doc, s.id)!.body,
        seenClassification: state.classification,
        selfFile: p.file,
        // Every far end is a section of this commit, confirmed here too.
        isConfirmed: (ref) =>
          (ref.bundleId === undefined || ref.bundleId === info.bundle_id) && confirmedIds.has(ref.sectionId),
        // As confirm_section: only edges without a role settle on review
        // (ADR 0048, point 3); «betrifft» has none.
        settlesEdge: (e) => edgeClass(vocab, e.type) === 0,
      });
    }
    const final = await composeChecked(fs, vocab, bundles, p.file, imported.doc, confirmed, {
      previous: before,
      confirming: true,
    });
    pending.set(p.file, final.markdown);
  }
  const paths = [...pending.keys()];
  const derived = await regenerateDerivedFiles(fs, bundles, paths, pending, git);
  for (const [file, text] of pending) await fs.writeFile(file, text);
  for (const d of derived) await fs.writeFile(d.path, d.text);
  await git.commit(
    [...paths, ...derived.map((d) => d.path)],
    `taflux demo: ${paths.length} articles of the German Wikipedia into ${info.path} (${FACHWISSEN_LICENSE})`,
    author,
  );
  return 1;
}
