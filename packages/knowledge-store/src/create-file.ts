import type { NoteHeader } from "./header.js";
import { PROFILE, serializeHeader } from "./header.js";
import { WriteRuleError } from "./ports.js";

/**
 * The text of a new `.md` file: a complete `taflux-okf/1` header with no
 * sections (§7.5). One file, nothing beside it.
 *
 * The header goes through the canonical serialiser, so values such as
 * `Foo: Bar` are quoted correctly and the result passes the gate's round
 * trip as written.
 */
export function createFile(args: {
  type: string;
  title?: string;
  description?: string;
  tags?: string[];
  generated: { by: string; at: string };
  proposed_location?: string;
}): { markdown: string } {
  if (!args.type || args.type.trim() === "") {
    throw new WriteRuleError("a new file requires a non-empty `type`", {
      reason: "type_required",
    });
  }
  const header: NoteHeader = {
    type: args.type,
    ...(args.title ? { title: args.title } : {}),
    ...(args.description ? { description: args.description } : {}),
    ...(args.tags && args.tags.length > 0 ? { tags: args.tags } : {}),
    status: "draft",
    generated: args.generated,
    taflux: {
      profile: PROFILE,
      classification: "public",
      ...(args.proposed_location
        ? { proposed_location: args.proposed_location }
        : {}),
      sections: [],
    },
  };
  return { markdown: `---\n${serializeHeader(header)}---\n` };
}

/** Equal as titles: case and runs of white space do not count. */
export function sameTitle(a: string, b: string): boolean {
  const norm = (x: string): string =>
    x.trim().replace(/\s+/g, " ").toLocaleLowerCase();
  return norm(a) === norm(b);
}

/** At most this many characters; a title is a name, not a sentence. */
export const NOTE_TITLE_MAX = 200;

/**
 * The title a note gets for `wanted` (decided 2026-11-13).
 *
 * A note's title names the whole document; its first heading names its
 * first section. Where they were the same («Stand» above «Stand»), the page
 * said it twice — the server used to copy the first heading into the title
 * of every new file. Now a title equal to the first heading (case, spaces
 * and surrounding blanks aside) is not stored, on every path that sets one
 * (`create_section` for a new file, `set_note_title`, `import_note`); the
 * caller is told.
 *
 * `""`, whitespace or null mean «no title». A title is one line of at most
 * {@link NOTE_TITLE_MAX} characters, else a WriteRuleError.
 */
export function noteTitleFor(
  wanted: string | null | undefined,
  firstHeading: string | undefined,
): { title?: string; dropped?: "same_as_heading" } {
  const title = (wanted ?? "").trim();
  if (title === "") return {};
  if (/[\r\n]/.test(title) || title.length > NOTE_TITLE_MAX) {
    throw new WriteRuleError(
      `a note's title is one line of at most ${NOTE_TITLE_MAX} characters`,
      { reason: "note_title_invalid" },
    );
  }
  if (firstHeading !== undefined && sameTitle(title, firstHeading)) {
    return { dropped: "same_as_heading" };
  }
  return { title };
}
