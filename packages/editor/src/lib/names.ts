/**
 * Copy of the rule for new names from `@taflux/knowledge-store` (names.ts,
 * ADR 0063): a value import from there would pull node-only modules into
 * the browser bundle (as with `RESET_PHRASE`). A test runs both on the same
 * inputs, so neither can change alone.
 *
 * The editor checks before it sends, so a person sees the allowed name at
 * once; the server refuses anyway.
 */

export const NAME_MAX = 60;

const NAME_RE = /^[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?$/;

export function isAllowedName(name: string): boolean {
  return name.length <= NAME_MAX && NAME_RE.test(name);
}

export function isAllowedFileName(name: string): boolean {
  return name.endsWith(".md") && isAllowedName(name.slice(0, -3));
}

export function isReservedFileName(name: string): boolean {
  return name === "index.md" || name === "log.md";
}

export function suggestName(text: string): string {
  const base = text
    // German umlauts as German writes them without:
    // «Übersicht» is `uebersicht`; other accents are dropped below.
    .normalize("NFC")
    .replace(/[äÄ]/g, "ae")
    .replace(/[öÖ]/g, "oe")
    .replace(/[üÜ]/g, "ue")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9_]+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, NAME_MAX)
    .replace(/[-_]+$/g, "");
  return base || "notiz";
}

export function suggestFileName(text: string): string {
  const name = `${suggestName(text.replace(/\.md$/i, ""))}.md`;
  return isReservedFileName(name) ? name.replace(/\.md$/, "-note.md") : name;
}

/**
 * The first part of a folder path that would be a new folder outside the
 * rule, with an allowed name for it; null when there is none. `known` holds
 * the folders the person can see (bundles and plain folders): a part
 * outside the rule passes if its folder is among them, spelled exactly so.
 * A folder the person cannot see is left to the server.
 */
export function newFolderNameProblem(
  path: string,
  known: Iterable<string>,
): { name: string; suggestion: string } | null {
  const seen = new Set(known);
  const parts = path
    .replace(/\\/g, "/")
    .split("/")
    .filter((p) => p !== "");
  for (const [i, part] of parts.entries()) {
    if (isAllowedName(part)) continue;
    if (seen.has(parts.slice(0, i + 1).join("/"))) continue;
    return { name: part, suggestion: suggestName(part) };
  }
  return null;
}
