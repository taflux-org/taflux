import { createHash } from "node:crypto";
import type { Heading, Root, RootContent, Text, Yaml } from "mdast";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { type Processor, unified } from "unified";
import { parse as parseYaml } from "yaml";
import { STATE_KEY } from "./header-keys.js";
import { type IdPolicy, isSectionId, minterFor } from "./ids.js";
import {
  HeadingInBodyError,
  SectionNotFoundError,
  SplitPointError,
  UnaddressedSectionsError,
  WriteRuleError,
} from "./ports.js";
import type { ParsedDocument, Section } from "./types.js";

/**
 * remark-stringify options for a byte-identical round trip of unedited
 * documents (§4.4), verified on the fixture corpus. Re-run the P-round-trip
 * tests after any change:
 *   bullet '-'                  unordered list markers as authored
 *   emphasis '_' / strong '*'   as in the authored corpus
 *   fence '`' / fences true     always fenced code, never indented
 *   rule '-'                    thematic breaks as ---
 *   listItemIndent 'one'        one space after the marker
 *   setext false                keep ATX headings
 *   resourceLink false / tightDefinitions true   no link reformatting
 */
export const STRINGIFY_OPTIONS = {
  bullet: "-",
  emphasis: "_",
  strong: "*",
  fence: "`",
  fences: true,
  rule: "-",
  listItemIndent: "one",
  setext: false,
  tightDefinitions: true,
  resourceLink: false,
} as const;

export type MdProcessor = Processor<Root, undefined, undefined, Root, string>;

/**
 * The store's Markdown processor: parser and writer with the options above.
 * Exported so footnote definitions are written by this one writer
 * (`footnotes.ts`, ADR 0100).
 */
export function markdownProcessor(): MdProcessor {
  return processor();
}

function processor(): MdProcessor {
  return unified()
    .use(remarkParse)
    .use(remarkFrontmatter, ["yaml"])
    .use(remarkGfm)
    .use(remarkStringify, STRINGIFY_OPTIONS) as unknown as MdProcessor;
}

/** Trailing id marker of a heading, e.g. "Timeout {#sec-b1e8d4}"; captures the id. */
const MARKER_RE = /\s*\{#(sec-[0-9a-f]{4,})\}\s*$/;

/** Internal AST wrapper carried on ParsedDocument._ast. */
interface Ast {
  root: Root;
  /** The original source, for slicing bodies losslessly. */
  source: string;
}

/** The id from a heading's `{#id}` marker, or "". */
function readHeadingMarker(h: Heading): string {
  const last = h.children[h.children.length - 1];
  if (last?.type !== "text") return "";
  return MARKER_RE.exec(last.value)?.[1] ?? "";
}

/** The visible heading text, without the `{#id}` marker. */
function headingTitle(h: Heading): string {
  const rendered = h.children.map((c) => ("value" in c && typeof c.value === "string" ? c.value : "")).join("");
  return rendered.replace(MARKER_RE, "").trim() || renderHeadingRich(h);
}

/** Title of a heading with rich inline content (links, code), without the marker. */
function renderHeadingRich(h: Heading): string {
  const clone: Heading = { ...h, children: [...h.children] };
  const last = clone.children[clone.children.length - 1];
  if (last && last.type === "text") {
    const stripped = last.value.replace(MARKER_RE, "");
    clone.children[clone.children.length - 1] = { ...last, value: stripped };
  }
  const frag: Root = { type: "root", children: [clone] };
  return processor()
    .stringify(frag)
    .replace(/^#+\s*/, "")
    .trimEnd();
}

/** Sets (or, with "", clears) a heading's `{#id}` marker in place. */
function writeHeadingMarker(h: Heading, id: string): void {
  const last = h.children[h.children.length - 1];
  const base = last && last.type === "text" ? last.value.replace(MARKER_RE, "") : "";
  if (last && last.type === "text") {
    (last as Text).value = id ? `${base} {#${id}}` : base;
  } else if (id) {
    h.children.push({ type: "text", value: ` {#${id}}` } satisfies Text);
  }
}

/** Byte range [start, end) of a node, from its position info. */
function nodeRange(node: RootContent): [number, number] | null {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (typeof start !== "number" || typeof end !== "number") return null;
  return [start, end];
}

/** The top-level child nodes of one section (see `computeSpans`). */
interface Span {
  headingIndex: number;
  /** Child index of the heading. */
  startIdx: number;
  /** Exclusive child index where the section ends. */
  endIdx: number;
}

/**
 * The index after a heading's last subheading and its text. Unlike a span,
 * this includes the subsections, which is where "insert after this section"
 * belongs.
 */
function subtreeEnd(root: Root, headingIndex: number): number {
  const children = root.children;
  const head = children[headingIndex];
  const depth = head && head.type === "heading" ? head.depth : 1;
  let j = headingIndex + 1;
  for (; j < children.length; j++) {
    const n = children[j];
    if (n && n.type === "heading" && n.depth <= depth) break;
  }
  return j;
}

/**
 * Splits the top-level nodes into sections. A section spans its heading and
 * the text up to the next heading of any depth, so it never contains its
 * subsections; parent/child is an explicit edge in the meta file. Otherwise
 * writing a parent would copy its children's text into it.
 */
function computeSpans(root: Root): Span[] {
  const children = root.children;
  const spans: Span[] = [];
  for (let i = 0; i < children.length; i++) {
    const node = children[i];
    if (node && node.type === "heading") {
      let j = i + 1;
      for (; j < children.length; j++) {
        const n = children[j];
        if (n && n.type === "heading") break;
      }
      spans.push({ headingIndex: i, startIdx: i, endIdx: j });
    }
  }
  return spans;
}

/** The body of a span (everything after the heading), sliced from the source. */
function extractBody(ast: Ast, span: Span): string {
  const children = ast.root.children;
  const bodyNodes: RootContent[] = [];
  for (let k = span.startIdx + 1; k < span.endIdx; k++) {
    const n = children[k];
    if (n) bodyNodes.push(n);
  }
  const firstNode = bodyNodes[0];
  const lastNode = bodyNodes.at(-1);
  if (!firstNode || !lastNode) return "";
  const first = nodeRange(firstNode);
  const last = nodeRange(lastNode);
  if (first && last) {
    return ast.source.slice(first[0], last[1]);
  }
  // Without positions, stringify the nodes instead.
  const frag: Root = { type: "root", children: bodyNodes };
  return processor().stringify(frag).trimEnd();
}

/**
 * Parses markdown into frontmatter and sections. Each heading's `{#sec-…}`
 * marker becomes the section id; headings without one get id "" (see
 * `normalizeIds`).
 */
export function parseDocument(markdown: string): ParsedDocument {
  const root = processor().parse(markdown);

  let frontmatter: Record<string, unknown> = {};
  const yamlNode = root.children.find((c): c is Yaml => c.type === "yaml");
  if (yamlNode) {
    const parsed = parseYaml(yamlNode.value) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      frontmatter = parsed as Record<string, unknown>;
    }
  }

  const ast: Ast = { root, source: markdown };
  const spans = computeSpans(root);
  const sections: Section[] = spans.map((span) => {
    const h = root.children[span.headingIndex] as Heading;
    return {
      id: readHeadingMarker(h),
      title: headingTitle(h),
      depth: h.depth,
      body: extractBody(ast, span),
    };
  });

  return { frontmatter, sections, _ast: ast };
}

/**
 * Assigns ids to sections without one (§4.3). Existing ids never change
 * (P-id-immutable). Returns the new ids so the write can persist them.
 * With `policy`, the ids it reports taken elsewhere are skipped as well
 * (unique in the whole base, ADR 0099).
 */
export function normalizeIds(
  doc: ParsedDocument,
  relPath: string,
  policy?: IdPolicy,
): { doc: ParsedDocument; assigned: string[] } {
  const ast = doc._ast as Ast;
  const spans = computeSpans(ast.root);
  const taken = new Set<string>(policy?.reserved);
  for (const s of doc.sections) if (s.id) taken.add(s.id);

  const minter = minterFor(relPath, policy);
  const assigned: string[] = [];
  const newSections = doc.sections.map((s) => ({ ...s }));
  // The markers go on copies of the headings, not on the caller's nodes
  // (as for replaceSectionBody). Positions stay, so bodies are
  // still sliced from the unchanged `source`.
  const children = [...ast.root.children];

  spans.forEach((span, idx) => {
    // biome-ignore lint/style/noNonNullAssertion: spans and the sections come from the same headings of one source, one entry each, in order; idx is a valid section index here.
    const section = newSections[idx]!;
    if (section.id) return;
    const id = minter.mint(taken);
    taken.add(id);
    assigned.push(id);
    section.id = id;
    const original = children[span.headingIndex] as Heading;
    const h: Heading = {
      ...original,
      children: original.children.map((c) => ({ ...c })),
    };
    writeHeadingMarker(h, id);
    children[span.headingIndex] = h;
  });

  const fresh: Ast = { root: { ...ast.root, children }, source: ast.source };
  return { doc: { ...doc, sections: newSections, _ast: fresh }, assigned };
}

/**
 * Serialises the (possibly mutated) AST. An unedited document comes out
 * byte-identical (§4.4), apart from newly assigned `{#id}` markers.
 */
export function serializeDocument(doc: ParsedDocument): string {
  const ast = doc._ast as Ast;
  return processor().stringify(ast.root);
}

export function listSections(doc: ParsedDocument): Section[] {
  return doc.sections.map((s) => ({ ...s }));
}

/**
 * The document with only the sections that have a stored id: reading never
 * invents ids.
 *
 * The write path always assigns ids, so a section without one was added past
 * it (by hand or by a merge) and no write rule has checked it. Minting ids on
 * read would produce random ids that exist nowhere and hand unchecked text to
 * agents. Such sections are reported separately (`unaddressedSections`) to
 * humans and can be taken in via `adopt_unaddressed_sections`, which puts them
 * into quarantine.
 *
 * A hand-typed id marker still passes; this catches accidents, not someone
 * with write access to the repository.
 */
export function addressableView(doc: ParsedDocument): ParsedDocument {
  return { ...doc, sections: doc.sections.filter((s) => s.id !== "") };
}

/** Sections without a stored id, i.e. added past the write path. */
export function unaddressedSections(doc: ParsedDocument): Section[] {
  return doc.sections.filter((s) => s.id === "").map((s) => ({ ...s }));
}

/**
 * Refuses a write to a file with id-less sections, which `normalizeIds` would
 * otherwise silently turn into ordinary sections.
 */
export function assertAllAddressed(doc: ParsedDocument, file: string): void {
  const missing = unaddressedSections(doc);
  if (missing.length > 0) {
    const titles = missing.map((s) => s.title);
    throw new UnaddressedSectionsError(file, titles);
  }
}

export function getSection(doc: ParsedDocument, id: string): Section | undefined {
  const s = doc.sections.find((sec) => sec.id === id);
  return s ? { ...s } : undefined;
}

export function sectionExists(doc: ParsedDocument, id: string): boolean {
  return doc.sections.some((sec) => sec.id === id);
}

/**
 * Replaces the body under a heading; the heading and its id stay untouched
 * (P-id-stability).
 *
 * The editing functions here (this one, insertSection, setHeading,
 * removeSection, normalizeIds) never write into the caller's tree: they
 * build the new child list on a copy of the root. Changing `doc._ast` in
 * place would leave the document handed in saying one thing in its tree
 * and another in its `sections`: exporting one read note to OKF first for
 * cloud, then for local, would drop the secret section from the local
 * export too, and say nothing.
 */
export function replaceSectionBody(doc: ParsedDocument, id: string, newBody: string): ParsedDocument {
  const ast = doc._ast as Ast;
  const spans = computeSpans(ast.root);
  const idx = doc.sections.findIndex((s) => s.id === id);
  if (idx < 0) return doc;
  // biome-ignore lint/style/noNonNullAssertion: spans and the sections come from the same headings of one source, one entry each, in order; idx is a valid section index here.
  const span = spans[idx]!;

  const bodyNodes = processor().parse(newBody).children;
  const headingAndBefore = ast.root.children.slice(0, span.startIdx + 1);
  const after = ast.root.children.slice(span.endIdx);
  const root: Root = {
    ...ast.root,
    children: [...headingAndBefore, ...bodyNodes, ...after],
  };

  // Re-parse so positions and `source` match again for later slicing.
  const reserialized = processor().stringify(root);
  const fresh: Ast = { root: processor().parse(reserialized), source: reserialized };

  const newSections = doc.sections.map((s) => ({ ...s }));
  // biome-ignore lint/style/noNonNullAssertion: spans and the sections come from the same headings of one source, one entry each, in order; idx is a valid section index here.
  newSections[idx] = { ...newSections[idx]!, body: reslicedBody(fresh, idx) };
  return { ...doc, sections: newSections, _ast: fresh };
}

/**
 * Whether two section bodies are the same text once both are written the way
 * taflux writes Markdown (`STRINGIFY_OPTIONS`), ignoring line endings and
 * surrounding blank lines.
 *
 * Used by the "changed in the meantime" check (ADR 0019). A raw comparison
 * would be wrong in one everyday case: any write to a hand-written file
 * re-serializes all of it, so `* item` in another section becomes `- item`
 * although nobody touched that section. A person editing that section, who
 * meanwhile only changed an axis elsewhere in the file, would then be told
 * that someone else changed their text. Comparing the canonical forms keeps
 * that quiet and still catches every change in wording.
 */
export function sameSectionText(a: string, b: string): boolean {
  return canonicalBody(a) === canonicalBody(b);
}

/**
 * The fingerprint of a section's content for `last_change` (ADR 0020,
 * four-eyes principle): title, text and classification — the three things
 * whose change makes a person the author of what a confirmer vouches for.
 * The text is taken in its canonical form (see `sameSectionText`), so a
 * re-serialization of the file does not count as a change of content.
 */
export function sectionFingerprint(title: string, body: string, classification: string): string {
  return (
    "sha256:" +
    createHash("sha256")
      .update(JSON.stringify([title.trim(), canonicalBody(body), classification]))
      .digest("hex")
  );
}

/**
 * The fingerprint of a whole note as a reader sees it: its own title and
 * every addressed section (id and `sectionFingerprint`, with the
 * classification from the header). Used by the «changed in the meantime»
 * check for moving and superseding a note (ADR 0019): `read_note` returns
 * it, the move sends it back.
 */
export function noteFingerprint(markdown: string): string {
  const doc = parseDocument(markdown);
  const fm = doc.frontmatter as Record<string, unknown>;
  const taflux = fm[STATE_KEY] as { sections?: unknown } | undefined;
  const listed = taflux?.sections;
  const states = Array.isArray(listed) ? (listed as { id?: unknown; classification?: unknown }[]) : [];
  const classificationOf = (id: string): string => {
    const st = states.find((x) => x?.id === id);
    return typeof st?.classification === "string" ? st.classification : "";
  };
  const parts = doc.sections
    .filter((s) => s.id !== "")
    .map((s) => [s.id, sectionFingerprint(s.title, s.body, classificationOf(s.id))]);
  const title = typeof fm.title === "string" ? fm.title.trim() : "";
  return (
    "sha256:" +
    createHash("sha256")
      .update(JSON.stringify([title, parts]))
      .digest("hex")
  );
}

export function canonicalBody(body: string): string {
  const p = processor();
  return p.stringify(p.parse(body.replace(/\r\n/g, "\n"))).trim();
}

/** One section's body after an AST rebuild. */
function reslicedBody(ast: Ast, sectionIdx: number): string {
  const spans = computeSpans(ast.root);
  const span = spans[sectionIdx];
  return span ? extractBody(ast, span) : "";
}

/**
 * Inserts a new section with a fresh id after `afterId` (and its subsections),
 * or at the end of the file.
 */
export function insertSection(
  doc: ParsedDocument,
  args: { title: string; body: string; afterId?: string; depth?: number },
  /** See `normalizeIds`. */
  policy?: IdPolicy,
): { doc: ParsedDocument; id: string } {
  const ast = doc._ast as Ast;
  const depth = clampDepth(args.depth ?? 2);

  const taken = new Set<string>(policy?.reserved);
  for (const s of doc.sections) if (s.id) taken.add(s.id);
  const id = minterFor("insert", policy).mint(taken);

  const headingText = `${"#".repeat(depth)} ${args.title} {#${id}}`;
  const fragment = args.body.trim() ? `${headingText}\n\n${args.body.trim()}\n` : `${headingText}\n`;
  const fragRoot = processor().parse(fragment);

  let insertAt = ast.root.children.length;
  if (args.afterId) {
    const spans = computeSpans(ast.root);
    const idx = doc.sections.findIndex((s) => s.id === args.afterId);
    // After the subsections too; otherwise they would be re-parented.
    // biome-ignore lint/style/noNonNullAssertion: spans and the sections come from the same headings of one source, one entry each, in order; idx is a valid section index here.
    if (idx >= 0) insertAt = subtreeEnd(ast.root, spans[idx]!.headingIndex);
  }

  const root: Root = {
    ...ast.root,
    children: [...ast.root.children.slice(0, insertAt), ...fragRoot.children, ...ast.root.children.slice(insertAt)],
  };

  const reserialized = processor().stringify(root);
  const rebuilt = parseDocument(reserialized);
  return { doc: rebuilt, id };
}

/** One heading whose level changes through `setHeading`. */
export interface HeadingLevelChange {
  id: string;
  title: string;
  from: number;
  to: number;
}

/**
 * Changes the title and/or level of a section's heading (§ set_heading).
 *
 * - The `{#id}` marker stays, so every edge and `superseded_by` stays valid.
 * - A new level moves the section's subtree along: every heading after it
 *   that is deeper than it (up to the next heading at its old level or
 *   shallower) shifts by the same amount, like indenting in an outline. The
 *   subsections keep their parent; only the edited section's place changes.
 * - Levels must stay within 1–6 for the whole subtree; otherwise nothing
 *   changes and a WriteRuleError names the section that would fall out.
 * - The title is one line of inline Markdown (code, links, emphasis).
 *
 * The rest of the document is serialised unchanged (§4.4).
 */
export function setHeading(
  doc: ParsedDocument,
  id: string,
  change: { title?: string; level?: number },
): { doc: ParsedDocument; levels: HeadingLevelChange[] } {
  const ast = doc._ast as Ast;
  const spans = computeSpans(ast.root);
  const idx = doc.sections.findIndex((s) => s.id === id);
  if (idx < 0) return { doc, levels: [] };
  // biome-ignore lint/style/noNonNullAssertion: spans and the sections come from the same headings of one source, one entry each, in order; idx is a valid section index here.
  const headingIndex = spans[idx]!.headingIndex;
  // Copies: the levels and the title change on these, not on the caller's
  // nodes (see replaceSectionBody).
  const children = [...ast.root.children];
  const copyHeading = (i: number): Heading => {
    const h = { ...(children[i] as Heading) };
    h.children = [...h.children];
    children[i] = h;
    return h;
  };
  const heading = copyHeading(headingIndex);

  const levels: HeadingLevelChange[] = [];
  if (change.level !== undefined && change.level !== heading.depth) {
    if (!Number.isInteger(change.level) || change.level < 1 || change.level > 6) {
      throw new WriteRuleError(`set_heading: level ${String(change.level)} is not a heading level (1–6).`, {
        reason: "heading_level_range",
        params: { level: String(change.level) },
      });
    }
    const delta = change.level - heading.depth;
    const end = subtreeEnd(ast.root, headingIndex);
    const moving: { node: Heading; section: number }[] = [];
    let sectionIdx = idx;
    for (let i = headingIndex; i < end; i++) {
      const n = children[i];
      if (n && n.type === "heading") {
        moving.push({ node: i === headingIndex ? heading : copyHeading(i), section: sectionIdx });
        sectionIdx++;
      }
    }
    for (const m of moving) {
      const to = m.node.depth + delta;
      if (to < 1 || to > 6) {
        // biome-ignore lint/style/noNonNullAssertion: m.section counts up from idx over the moving headings, each of them a section of doc.
        const s = doc.sections[m.section]!;
        throw new WriteRuleError(
          `set_heading: moving ${id} to level ${change.level} would put its ` +
            `subsection "${s.title}" (${s.id || "no id"}) at level ${to}; ` +
            `Markdown has levels 1–6 only.`,
          {
            reason: "heading_level_subtree",
            params: { section: s.id, title: s.title, level: String(to) },
          },
        );
      }
    }
    for (const m of moving) {
      // biome-ignore lint/style/noNonNullAssertion: m.section counts up from idx over the moving headings, each of them a section of doc.
      const s = doc.sections[m.section]!;
      const from = m.node.depth;
      m.node.depth = (from + delta) as Heading["depth"];
      levels.push({ id: s.id, title: s.title, from, to: from + delta });
    }
  }

  if (change.title !== undefined) {
    const title = change.title.trim();
    if (title === "" || /[\r\n]/.test(title)) {
      throw new WriteRuleError(`set_heading: a title is one non-empty line.`, {
        reason: "heading_title_invalid",
      });
    }
    // Parse as a heading so inline Markdown (code, links) is kept, and so a
    // title that looks like a marker cannot smuggle in another id.
    const parsed = processor().parse(`# ${title.replace(MARKER_RE, "")}`).children[0];
    if (parsed?.type !== "heading" || parsed.children.length === 0) {
      throw new WriteRuleError(`set_heading: "${title}" is not a usable title.`, {
        reason: "heading_title_invalid",
      });
    }
    heading.children = parsed.children;
    writeHeadingMarker(heading, id);
  }

  const reserialized = processor().stringify({ ...ast.root, children });
  return { doc: parseDocument(reserialized), levels };
}

function clampDepth(d: number): number {
  return Math.min(6, Math.max(1, Math.floor(d)));
}

/**
 * Removes a section's heading and body (§2.5); its subsections stay (see
 * `computeSpans`). No-op for an unknown id.
 */
export function removeSection(doc: ParsedDocument, id: string): ParsedDocument {
  const ast = doc._ast as Ast;
  const spans = computeSpans(ast.root);
  const idx = doc.sections.findIndex((s) => s.id === id);
  if (idx < 0) return doc;
  // biome-ignore lint/style/noNonNullAssertion: spans and the sections come from the same headings of one source, one entry each, in order; idx is a valid section index here.
  const span = spans[idx]!;

  const before = ast.root.children.slice(0, span.startIdx);
  const after = ast.root.children.slice(span.endIdx);

  const reserialized = processor().stringify({
    ...ast.root,
    children: [...before, ...after],
  });
  return parseDocument(reserialized);
}

/**
 * Splits a section body after the first occurrence of `at` (§7.5). The marker
 * stays with the first part, which keeps the original id, so existing
 * `superseded_by` references remain valid. The second part becomes a new
 * section right after it. No text is lost (O-split-lossless).
 */
export function splitSectionBody(
  doc: ParsedDocument,
  id: string,
  args: { at: string; newTitle: string },
  /** See `normalizeIds`. */
  policy?: IdPolicy,
): {
  doc: ParsedDocument;
  newId: string;
  firstBody: string;
  secondBody: string;
} {
  const section = doc.sections.find((s) => s.id === id);
  if (!section) {
    throw new SectionNotFoundError(
      "<split>",
      id,
      doc.sections.map((s) => s.id),
    );
  }
  const body = section.body;
  const cut = body.indexOf(args.at);
  if (cut < 0) {
    throw new SplitPointError(id, args.at);
  }
  const boundary = cut + args.at.length;
  const firstBody = body.slice(0, boundary).replace(/\s+$/, "");
  const secondBody = body.slice(boundary).replace(/^\s+/, "").replace(/\s+$/, "");

  const next = replaceSectionBody(doc, id, firstBody);
  const inserted = insertSection(
    next,
    {
      title: args.newTitle,
      body: secondBody,
      afterId: id,
      depth: section.depth,
    },
    policy,
  );

  return {
    doc: inserted.doc,
    newId: inserted.id,
    firstBody,
    secondBody,
  };
}

export interface BodyHeading {
  level: number;
  title: string;
  /** Character offsets of the heading in the body. */
  start: number;
  end: number;
}

/**
 * Headings inside a section body, ATX (`## Title`) and setext
 * (`Title\n---`); either would become a phantom section on the next write.
 */
export function findHeadingsInBody(body: string): BodyHeading[] {
  if (!body.trim()) return [];
  const root = processor().parse(body);
  const out: BodyHeading[] = [];
  for (const node of root.children) {
    if (node.type !== "heading") continue;
    const range = nodeRange(node);
    out.push({
      level: node.depth,
      title: headingTitle(node),
      start: range ? range[0] : 0,
      end: range ? range[1] : 0,
    });
  }
  return out;
}

/** Throws `HeadingInBodyError` if the body contains a heading. */
export function assertNoHeadingInBody(file: string, sectionId: string, body: string): void {
  const headings = findHeadingsInBody(body);
  if (headings.length > 0) {
    throw new HeadingInBodyError(
      file,
      sectionId,
      headings.map((h) => ({ level: h.level, title: h.title })),
    );
  }
}

export interface PromotedSection {
  id: string;
  title: string;
  depth: number;
}

/**
 * Turns every heading in a section body into its own section, in one
 * operation: the body is truncated at the first heading and the new sections
 * follow in document order, so no text is duplicated.
 *
 * Placement follows the typed level: deeper than the parent becomes a child;
 * equal or shallower becomes a sibling at the parent's level.
 *
 * The parent keeps its id, so references to it stay valid.
 */
export function promoteHeadings(
  doc: ParsedDocument,
  id: string,
  body: string,
  /** See `normalizeIds`. */
  policy?: IdPolicy,
): { doc: ParsedDocument; promoted: PromotedSection[] } {
  const section = doc.sections.find((s) => s.id === id);
  if (!section) {
    throw new SectionNotFoundError(
      "<promote>",
      id,
      doc.sections.map((s) => s.id),
    );
  }
  const headings = findHeadingsInBody(body);
  const firstHeading = headings[0];
  if (!firstHeading) {
    return { doc: replaceSectionBody(doc, id, body), promoted: [] };
  }

  const parentDepth = section.depth;
  const keep = body.slice(0, firstHeading.start).replace(/\s+$/, "");

  // Each heading with the text up to the next one.
  const parts = headings.map((h, i) => {
    const nextStart = headings[i + 1]?.start ?? body.length;
    const text = body.slice(h.end, nextStart).replace(/^\s+/, "").replace(/\s+$/, "");
    return { level: h.level, title: h.title, text };
  });

  let next = replaceSectionBody(doc, id, keep);
  const promoted: PromotedSection[] = [];
  let afterId = id;
  for (const part of parts) {
    const depth = part.level > parentDepth ? Math.min(6, parentDepth + 1) : parentDepth;
    const inserted = insertSection(
      next,
      {
        title: part.title,
        body: part.text,
        afterId,
        depth,
      },
      policy,
    );
    next = inserted.doc;
    promoted.push({ id: inserted.id, title: part.title, depth });
    afterId = inserted.id;
  }

  return { doc: next, promoted };
}

export { isSectionId };
