/**
 * The rule for names taflux creates (ADR 0063): a new file or folder name
 * is made of `a-z`, `0-9`, `-` and `_`, starts and ends with a letter or
 * digit, and is at most 60 characters long; a file name ends in `.md`.
 * Names that already exist stay usable, whatever they look like.
 *
 * Without the rule a name could be in another Unicode form than NFC, or
 * differ from an existing one only in upper and lower case. On macOS
 * `Foo.md` and `foo.md` are one file, and git then commits through
 * `git commit` again instead of taflux's own commit (ADR 0062), for every
 * write below such a folder. A leading `_` is excluded because `_views/`
 * is a generated folder (gate.ts); a leading `-` because git and other
 * programs read it as an option.
 *
 * The editor keeps a copy of these functions (packages/editor/src/lib/names.ts):
 * a value import from here would pull node-only modules into the browser
 * bundle. A test there runs both on the same inputs.
 */

/** The longest name, without `.md`; the editor cut its names here before. */
export const NAME_MAX = 60;

const NAME_RE = /^[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?$/;

/** Whether one folder name, or a file name without `.md`, follows the rule. */
export function isAllowedName(name: string): boolean {
  return name.length <= NAME_MAX && NAME_RE.test(name);
}

/** Whether a file name (no folder) follows the rule, `.md` included. */
export function isAllowedFileName(name: string): boolean {
  return name.endsWith(".md") && isAllowedName(name.slice(0, -3));
}

/**
 * Whether a file name is reserved by OKF (`index.md`, `log.md`): taflux
 * generates the one and lists neither as a note (`isKnowledgeFile`), so a
 * note under such a name would be in no list and no search.
 */
export function isReservedFileName(name: string): boolean {
  return name === "index.md" || name === "log.md";
}

/**
 * A name that follows the rule, made from any text (a title, a name that
 * does not follow it): `ä ö ü` as `ae oe ue`, other accents dropped, `ß` as `ss`, everything else
 * outside the rule becomes `-`. «notiz» when nothing is left.
 */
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

/**
 * A file name that follows the rule and is not reserved; a trailing `.md`
 * (any case) is kept as `.md`.
 */
export function suggestFileName(text: string): string {
  const name = `${suggestName(text.replace(/\.md$/i, ""))}.md`;
  return isReservedFileName(name) ? name.replace(/\.md$/, "-note.md") : name;
}
