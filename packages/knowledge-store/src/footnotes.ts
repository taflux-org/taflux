import type { FootnoteDefinition, Parent, PhrasingContent, Root, RootContent } from "mdast";
import { visit } from "unist-util-visit";
import { markdownProcessor } from "./markdown.js";
import type { SourceEntry } from "./types.js";

/**
 * Footnotes per section (ADR 0100, docs/graveyard/entwurf/fussnoten-je-abschnitt.md#tfx-6f17b4e).
 *
 * A footnote `[^id]` cites the file's `sources` entry with that id. The
 * entry is authoritative; the definition `[^id]: …` in the section is
 * derived from it, so it travels with the section (search hit, cloud index,
 * export) and is part of the hash a confirmation covers: a changed source
 * takes the confirmation away without a rule of its own.
 */

/**
 * Whether an id can be the label of a footnote. GFM ends a label at
 * whitespace or a bracket, and a backslash or caret in it would be read as
 * something else; a source with such an id could never be cited.
 */
export function isFootnoteLabel(id: string): boolean {
  return /^[^\s[\]\\^]{1,64}$/u.test(id);
}

/**
 * Only `http:` and `https:` become a link (ADR 0100, point 1). Any other
 * resource, `taflux://` included, stays text: a link in a definition would
 * fall under the link rewriting of ADR 0098 and stop matching its canonical
 * form.
 */
function isWebAddress(resource: string): boolean {
  return /^https?:\/\//i.test(resource);
}

/** The definition of a source as a syntax tree (ADR 0100, point 1). */
function definitionNode(source: SourceEntry): FootnoteDefinition {
  const resource: PhrasingContent = isWebAddress(source.resource)
    ? { type: "link", url: source.resource, children: [{ type: "text", value: source.resource }] }
    : { type: "text", value: source.resource };
  const title = source.title?.trim();
  // A title equal to the resource is written once (docs/graveyard/entwurf/fussnoten-je-abschnitt.md#tfx-86b6f58,
  // point 2): the import gives a foreign footnote without an entry its
  // text as both.
  const children: PhrasingContent[] =
    title && title !== source.resource ? [{ type: "text", value: `${title}, ` }, resource] : [resource];
  return {
    type: "footnoteDefinition",
    identifier: source.id.toLowerCase(),
    label: source.id,
    children: [{ type: "paragraph", children }],
  };
}

/**
 * The canonical definition of a source: what the store's Markdown writer
 * writes for its syntax tree. Not a pattern written by hand, so the editor
 * (same writer options), the write path and the gate cannot disagree; a
 * bare URL, for instance, the writer puts in angle brackets.
 */
export function canonicalDefinition(source: SourceEntry): string {
  const root: Root = { type: "root", children: [definitionNode(source)] };
  return markdownProcessor().stringify(root).trimEnd();
}

/** A footnote definition found in a section's text. */
export interface FoundDefinition {
  label: string;
  /** The definition as the writer writes it. */
  text: string;
}

/** The footnotes of one section's text. */
export interface SectionFootnotes {
  /** Labels of the references, each once, in the order they first appear. */
  references: string[];
  /** Every definition, in order, duplicates included. */
  definitions: FoundDefinition[];
}

const CANDIDATE_RE = /\[\^([^\s[\]\\^]{1,64})\]/gu;

/**
 * Parses a section's text so that a reference counts even without a
 * definition in it. GFM reads `[^id]` as a reference only if the same text
 * defines `id`; otherwise it is plain text. The editor sends a section
 * without its definitions (it removes them after reading), and an agent
 * writes only `[^id]`; both mean a reference. So a placeholder definition
 * is appended for every label that looks like one, and taken out of the
 * result again. An escaped `\[^id]` and one in code stay text, as in GFM.
 */
function parseWithReferences(body: string): { root: Root; placeholders: Set<RootContent> } {
  const labels = new Set<string>();
  for (const m of body.matchAll(CANDIDATE_RE)) labels.add(m[1] as string);
  const text = body.replace(/\r\n/g, "\n").trimEnd();
  const tail = [...labels].map((l) => `[^${l}]: -`).join("\n\n");
  const root = markdownProcessor().parse(tail ? `${text}\n\n${tail}\n` : text);
  const start = text.length;
  const placeholders = new Set<RootContent>(
    root.children.filter(
      (n) =>
        n.type === "footnoteDefinition" &&
        typeof n.position?.start.offset === "number" &&
        n.position.start.offset >= start,
    ),
  );
  return { root, placeholders };
}

function labelOf(node: { label?: string | null | undefined; identifier: string }): string {
  return node.label ?? node.identifier;
}

function stringifyDefinition(node: FootnoteDefinition): string {
  return markdownProcessor()
    .stringify({ type: "root", children: [node] })
    .trimEnd();
}

/** References and definitions of a section's text. */
export function footnotesOf(body: string): SectionFootnotes {
  // Neither a reference nor a definition without `[^`: most sections, and
  // the gate reads every section of a file on every write.
  if (!body.includes("[^")) return { references: [], definitions: [] };
  const { root, placeholders } = parseWithReferences(body);
  const references: string[] = [];
  const definitions: FoundDefinition[] = [];
  visit(root, (node) => {
    if (node.type === "footnoteReference") {
      const label = labelOf(node);
      if (!references.includes(label)) references.push(label);
    } else if (node.type === "footnoteDefinition" && !placeholders.has(node)) {
      definitions.push({ label: labelOf(node), text: stringifyDefinition(node) });
    }
  });
  return { references, definitions };
}

/** What `withCanonicalDefinitions` changed, by label. */
export interface DefinitionChanges {
  /** A reference had no definition; taflux wrote it. */
  inserted: string[];
  /** A definition differed from its source; taflux wrote the canonical one. */
  replaced: string[];
  /** A definition without a reference in the section (or a second one). */
  removed: string[];
}

/** Whether `withCanonicalDefinitions` changed anything. */
export function definitionsChanged(c: DefinitionChanges): boolean {
  return c.inserted.length + c.replaced.length + c.removed.length > 0;
}

/**
 * The section's text with exactly the canonical definitions of its
 * references, after its last block, in the order of first reference
 * (ADR 0100, point 5). Definitions without a reference go
 * (docs/graveyard/entwurf/fussnoten-je-abschnitt.md#tfx-86b6f58, point 4).
 *
 * `unknown` lists referenced labels with no entry in `sources`; the caller
 * refuses those. A text without any footnote comes back unchanged.
 */
export function withCanonicalDefinitions(
  body: string,
  sources: readonly SourceEntry[],
): { body: string; changes: DefinitionChanges; references: string[]; unknown: string[] } {
  const changes: DefinitionChanges = { inserted: [], replaced: [], removed: [] };
  const found = footnotesOf(body);
  if (found.references.length === 0 && found.definitions.length === 0) {
    return { body, changes, references: [], unknown: [] };
  }
  const byId = new Map(sources.map((s) => [s.id, s] as const));
  const unknown = found.references.filter((l) => !byId.has(l));
  const seen = new Set<string>();
  for (const d of found.definitions) {
    const source = byId.get(d.label);
    if (!found.references.includes(d.label) || seen.has(d.label)) {
      changes.removed.push(d.label);
    } else if (source && d.text !== canonicalDefinition(source)) {
      changes.replaced.push(d.label);
    }
    seen.add(d.label);
  }
  for (const l of found.references) {
    if (byId.has(l) && !seen.has(l)) changes.inserted.push(l);
  }
  if (!definitionsChanged(changes) && unknown.length === 0) {
    return { body, changes, references: found.references, unknown };
  }

  const { root, placeholders } = parseWithReferences(body);
  // Every definition goes, also one nested in a list or quote; the
  // canonical ones are appended at the top level.
  const drop = (parent: Parent): void => {
    parent.children = (parent.children as RootContent[]).filter(
      (n) => n.type !== "footnoteDefinition" && !placeholders.has(n),
    ) as Parent["children"];
    for (const c of parent.children) if ("children" in c) drop(c as Parent);
  };
  drop(root);
  for (const l of found.references) {
    const source = byId.get(l);
    if (source) root.children.push(definitionNode(source));
  }
  const text = markdownProcessor().stringify(root).trimEnd();
  return { body: text, changes, references: found.references, unknown };
}

/**
 * The text with references renamed (`from` → `to`) and every definition of a
 * renamed label taken out; `withCanonicalDefinitions` writes the new ones.
 * For a blind write whose source id is taken in the file
 * (docs/graveyard/entwurf/fussnoten-je-abschnitt.md#tfx-86b6f58, point 11).
 */
export function withRenamedReferences(body: string, renames: ReadonlyMap<string, string>): string {
  if (renames.size === 0) return body;
  const { root, placeholders } = parseWithReferences(body);
  let touched = false;
  const walk = (parent: Parent): void => {
    parent.children = (parent.children as RootContent[]).filter((n) => {
      if (placeholders.has(n)) return false;
      if (n.type === "footnoteDefinition" && renames.has(labelOf(n))) {
        touched = true;
        return false;
      }
      return true;
    }) as Parent["children"];
    for (const c of parent.children as RootContent[]) {
      if (c.type === "footnoteReference") {
        const to = renames.get(labelOf(c));
        if (to !== undefined) {
          c.label = to;
          c.identifier = to.toLowerCase();
          touched = true;
        }
      } else if ("children" in c) walk(c as Parent);
    }
  };
  walk(root);
  return touched ? markdownProcessor().stringify(root).trimEnd() : body;
}

/** One way a section's footnotes break the rules of ADR 0100, point 4. */
export interface FootnoteFinding {
  label: string;
  detail: string;
}

/**
 * The gate's check of one section (ADR 0100, point 4). Refused, not
 * repaired: the write path writes the canonical form, so a finding here
 * means a text that came past it.
 */
export function footnoteFindings(
  body: string,
  lineSources: readonly string[] | undefined,
  sources: readonly SourceEntry[],
): FootnoteFinding[] {
  const found = footnotesOf(body);
  const out: FootnoteFinding[] = [];
  const byId = new Map(sources.map((s) => [s.id, s] as const));
  const line = new Set(lineSources ?? []);
  for (const l of found.references) {
    const source = byId.get(l);
    if (!source) {
      out.push({
        label: l,
        detail: `[^${l}] names no sources entry of the file (the label must equal its id exactly)`,
      });
      continue;
    }
    if (!line.has(l)) out.push({ label: l, detail: `[^${l}] is not in the section's sources line` });
    const defs = found.definitions.filter((d) => d.label === l);
    if (defs.length === 0) {
      out.push({ label: l, detail: `[^${l}] has no definition in the same section` });
    } else if (defs.length > 1) {
      out.push({ label: l, detail: `[^${l}] is defined ${defs.length} times in the section` });
    } else if (defs[0]?.text !== canonicalDefinition(source)) {
      out.push({ label: l, detail: `the definition of [^${l}] is not the one taflux writes from its sources entry` });
    }
  }
  for (const d of found.definitions) {
    if (!found.references.includes(d.label)) {
      out.push({ label: d.label, detail: `[^${d.label}] is defined but not referenced in the same section` });
    }
  }
  return out;
}
