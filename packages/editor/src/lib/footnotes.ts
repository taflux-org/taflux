/**
 * Footnotes in the editor (ADR 0100, docs/graveyard/entwurf/fussnoten-je-abschnitt.md,
 * section «Editor»).
 *
 * A person never types a definition `[^id]: …`: taflux writes it from the
 * note's `sources` entry. The editor shows the reference `[^id]` as an atom
 * in the text and the sources as a list under the section; it removes the
 * definitions from its document after reading the text.
 */

/** One `sources` entry of the note, as the editor needs it. */
export interface NoteSource {
  id: string;
  title?: string;
  resource: string;
  /** `x-taflux-source.imported_with`: came with an imported document. */
  importedWith?: string;
}

/** The note's sources from its header (`read_note` echoes the frontmatter). */
export function noteSources(frontmatter: Record<string, unknown>): NoteSource[] {
  const list = Array.isArray(frontmatter.sources) ? frontmatter.sources : [];
  const out: NoteSource[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== "string" || typeof r.resource !== "string") continue;
    const own = r["x-taflux-source"];
    const importedWith = own && typeof own === "object" ? (own as Record<string, unknown>).imported_with : undefined;
    out.push({
      id: r.id,
      resource: r.resource,
      ...(typeof r.title === "string" && r.title.trim() ? { title: r.title } : {}),
      ...(typeof importedWith === "string" ? { importedWith } : {}),
    });
  }
  return out;
}

/** Title and resource on one line, for a tooltip or a list. */
export function sourceLabel(s: NoteSource): string {
  return s.title && s.title !== s.resource ? `${s.title} — ${s.resource}` : s.resource;
}

/** Whether a resource is a web address the editor may link to. */
export function isWebAddress(resource: string): boolean {
  return /^https?:\/\//i.test(resource);
}

/** The same pattern as the store's (`footnotes.ts`): what GFM reads as a label. */
const REFERENCE_RE = /\[\^([^\s[\]\\^]{1,64})\]/gu;

/** Labels of the references in a section text, each once, in order. */
export function referencesIn(markdown: string): string[] {
  const out: string[] = [];
  for (const m of markdown.matchAll(REFERENCE_RE)) {
    const label = m[1] as string;
    if (!out.includes(label)) out.push(label);
  }
  return out;
}

/**
 * The text with a placeholder definition for every label that looks like a
 * reference. GFM reads `[^id]` as a reference only if the same text defines
 * `id`; a text saved without definitions (or a reference whose definition
 * was taken out) would otherwise come back as plain text and be saved as
 * `\[^id]`. The editor removes every definition right after reading.
 */
export function withPlaceholderDefinitions(markdown: string): string {
  const labels = referencesIn(markdown);
  if (labels.length === 0) return markdown;
  return `${markdown.trimEnd()}\n\n${labels.map((l) => `[^${l}]: -`).join("\n\n")}\n`;
}

/**
 * A new source id from its title: lower case letters, digits and hyphens,
 * at most 32 characters, free among `taken` (a `-2`, `-3` … where not).
 * Footnote labels ignore case, so `taken` is compared that way.
 */
export function mintSourceId(title: string, taken: readonly string[]): string {
  const base =
    title
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32)
      .replace(/-+$/g, "") || "quelle";
  const lower = new Set(taken.map((t) => t.toLowerCase()));
  if (!lower.has(base)) return base;
  for (let n = 2; ; n++) {
    const id = `${base}-${n}`;
    if (!lower.has(id)) return id;
  }
}

/** Ids of the sections whose text cites `id` by a footnote. */
export function citingSections(sections: readonly { id: string; body: string }[], id: string): string[] {
  return sections.filter((s) => referencesIn(s.body).includes(id)).map((s) => s.id);
}
