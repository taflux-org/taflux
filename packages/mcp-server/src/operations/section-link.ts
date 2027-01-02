/**
 * The address of a section in the editor, for the sources an agent names
 * (ADR 0135). Ready to use, so that no model has to put it together.
 *
 * It carries the section ID and nothing else, like every address of the
 * editor (`packages/editor/src/lib/route.ts`): no title, no path. Whoever
 * opens it signs in there, and the editor decides what she may read.
 */
export function sectionUrl(editorBaseUrl: string | undefined, sectionId: string): string | undefined {
  return editorBaseUrl ? `${editorBaseUrl.replace(/\/+$/, "")}/#/note/${sectionId}` : undefined;
}

/** `{ url }` to spread into an answer; nothing where the endpoint knows no editor. */
export function urlOf(editorBaseUrl: string | undefined, sectionId: string): { url?: string } {
  const url = sectionUrl(editorBaseUrl, sectionId);
  return url ? { url } : {};
}

/**
 * The title as a Markdown link, or just the title without an address. A
 * title is text anyone may write: its brackets are escaped, or it could end
 * the link early and lead somewhere else.
 */
export function linkedTitle(title: string, url: string | undefined): string {
  return url ? `[${title.replace(/[\\[\]]/g, "\\$&")}](${url})` : title;
}

/**
 * Stands at the end of an answer with links: small models follow that best
 * (ADR 0134). Shows how the link begins, because «address» alone is not enough:
 * the tools call file and section ID an address too, and Qwen linked to those.
 */
export function citeAsLink(url: string): string {
  return (
    "Name each source you used by its link, copied from above without a change: " +
    `[title](${url.replace(/sec-[0-9a-f]+$/, "sec-…")}). Never link to a file name.`
  );
}
