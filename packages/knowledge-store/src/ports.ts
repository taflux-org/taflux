import type { ErrorDetail } from "./reasons.js";
import type { GitAuthor } from "./types.js";

/**
 * Filesystem port. The library never imports `fs`; the server provides the
 * real implementation (confined to the bundle root), tests provide fakes.
 */
export interface FileSystemPort {
  /** Reads a bundle-relative file; null if it does not exist. */
  readFile(relPath: string): Promise<string | null>;
  writeFile(relPath: string, content: string): Promise<void>;
  /** Optional; without it, reset (the only deleting operation) is refused. */
  deleteFile?(relPath: string): Promise<void>;
  /** Bundle-relative files under a directory or matching a simple glob. */
  listFiles(globOrDir: string): Promise<string[]>;
  /**
   * Optional: the bundle-relative files with exactly this name, anywhere,
   * as `listFiles(".")` filtered by name would give them (sorted). Lets the
   * bundle manifests be found without listing every note (Schritt 10:
   * about 10 ms per call at 2000 notes). Without it, `listFiles` is used.
   */
  listNamed?(name: string): Promise<string[]>;
  /**
   * Optional: the names of the folders directly in a folder, spelled as on
   * disk ([] when it does not exist). Lets a new folder name be told from
   * an existing one without listing every file below (ADR 0063). Without
   * it, `listFiles` is used.
   */
  listDirs?(dir: string): Promise<string[]>;
  /**
   * Optional: which of `needles` occur in a file in git, and in which files
   * (each file once per needle, sorted). For section ids when no database
   * answers (ADR 0099): one search over every file, without parsing one.
   * Throws when it cannot search; without it, such a check is refused.
   */
  findFixed?(needles: readonly string[]): Promise<Map<string, string[]>>;
}

export interface GitPort {
  /** Stages the given paths and creates exactly one commit; returns the sha. */
  commit(paths: string[], message: string, author: GitAuthor): Promise<string>;
  /**
   * The current HEAD sha, or null without commits. Optional: without it an
   * agent rewrite records no `previous` pointer (the comparison view then has
   * no old text to show, which is the safe direction for a missing feature).
   */
  head?(): Promise<string | null>;
  /** A file's text at a commit, or null. Reads history; never writes. */
  show?(sha: string, path: string): Promise<string | null>;
  /**
   * Whether the file on disk is exactly what the last commit holds: no
   * change outside taflux that is not committed (`git status`). Read-only.
   * Optional; the four-eyes check refuses without it (ADR 0020), since it
   * then cannot tell a hand edit from a write through taflux.
   */
  isCommitted?(path: string): Promise<boolean>;
  /**
   * Who last changed a file and when, as git recorded it (the author, as
   * the setting `git_author` was at that commit). Null without history.
   * Reads history; never writes.
   */
  lastChange?(path: string): Promise<LastChange | null>;
  /**
   * Path and git blob hash (the hash of the content) of every file under
   * `prefix` at HEAD, from one `git ls-tree`. Reads no file and no history
   * beyond the tree. Optional: without it the generated files of a bundle
   * read the folder instead (docs/adr/0042-abgeleitete-dateien-aus-auszuegen.md).
   */
  blobsUnder?(prefix: string): Promise<{ path: string; blob: string }[]>;
}

/** The last commit that changed a file (`GitPort.lastChange`). */
export interface LastChange {
  /** The git author's name: a name, a pseudonym or a role (`git_author`). */
  by: string;
  /** ISO 8601 date of the change. */
  at: string;
  /** `human` or `agent` from the trailer `Taflux-Actor`, when there. */
  actor?: "human" | "agent";
}

export type { GitAuthor };

/**
 * Base class of typed errors; callers branch on `code`. `detail` names the
 * message itself where a caller needs more than the code (see `reasons.ts`).
 */
export class TafluxError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly detail?: ErrorDetail,
  ) {
    super(message);
    this.name = "TafluxError";
  }
}

/** A section id was addressed that does not exist in the file. */
export class SectionNotFoundError extends TafluxError {
  constructor(
    public readonly file: string,
    public readonly sectionId: string,
    public readonly knownIds: string[],
  ) {
    const known = knownIds.length ? knownIds.join(", ") : "(none)";
    super("section_not_found", `section "${sectionId}" not found in ${file}. Known ids: ${known}`, {
      reason: "section_not_found",
      params: { section: sectionId, file },
    });
    this.name = "SectionNotFoundError";
  }
}

/** A write-rule guard (§2.4) was violated. */
export class WriteRuleError extends TafluxError {
  constructor(message: string, detail?: ErrorDetail) {
    super("write_rule_violation", message, detail);
    this.name = "WriteRuleError";
  }
}

/**
 * A write met a file with sections that have no stored id, i.e. text written
 * outside taflux (see `addressableView` in markdown.ts). The dedicated code lets
 * callers offer `adopt_unaddressed_sections`.
 */
export class UnaddressedSectionsError extends TafluxError {
  constructor(
    public readonly file: string,
    public readonly titles: string[],
  ) {
    const quotedTitles = titles.map((t) => `"${t}"`).join(", ");
    super(
      "unaddressed_sections",
      `${file} contains ${titles.length} section(s) without a stored id ` +
        `(${quotedTitles}): text that was written outside ` +
        `taflux, by hand or by a merge. Writing this file now would assign ids to ` +
        `that text on the side and let it in unreviewed, so nothing is written. ` +
        `A human takes it in with adopt_unaddressed_sections (it lands in ` +
        `quarantine), or removes it from the file.`,
      {
        reason: "unaddressed_sections",
        params: { file, count: titles.length },
      },
    );
    this.name = "UnaddressedSectionsError";
  }
}

/** Referential integrity failure, e.g. superseded_by pointing at nothing. */
export class ReferenceError_ extends TafluxError {
  constructor(message: string, detail?: ErrorDetail) {
    super("reference_error", message, detail);
    this.name = "ReferenceError";
  }
}

/**
 * A section body contains a markdown heading, which would start a second,
 * id-less section that the next write silently promotes, duplicating text.
 * The caller must use `promote_heading` or remove the heading.
 */
export class HeadingInBodyError extends TafluxError {
  constructor(
    public readonly file: string,
    public readonly sectionId: string,
    public readonly headings: { level: number; title: string }[],
  ) {
    const headingList = headings.map((h) => `${"#".repeat(h.level)} ${h.title}`).join("; ");
    super(
      "heading_in_body",
      `the body of "${sectionId}" in ${file} contains ${headings.length} markdown ` +
        `heading(s) (${headingList}). A section body may not contain headings: each heading is ` +
        `its own note. Use promote_heading to turn it into one, or remove the heading.`,
      {
        reason: "heading_in_body",
        params: {
          section: sectionId,
          file,
          count: headings.length,
          headings: headingList,
        },
      },
    );
    this.name = "HeadingInBodyError";
  }
}

/**
 * A save carried the text its writer started from (`base_body`), and the
 * stored section no longer matches it: someone else saved in between.
 * Without this refusal the later save silently replaced the earlier one
 * (lost update between people, ADR 0019); the write lock (ADR 0006) only
 * puts the two saves one after the other.
 */
export class SectionChangedError extends TafluxError {
  constructor(
    public readonly file: string,
    public readonly sectionId: string,
    /** What the writer sent to say what it had read (ADR 0132). */
    sent: "base_body" | "checksum" = "base_body",
  ) {
    super(
      "section_changed",
      sent === "checksum"
        ? `the checksum does not fit section "${sectionId}" in ${file}, so ` +
            `nothing was written: the section was changed after you read it, ` +
            `or the checksum was not copied exactly. Read it again with ` +
            `read_sections, take the other change into account, and send the ` +
            `new checksum. If you get the old text once more, wait a few ` +
            `seconds: a text just saved takes a moment to arrive there.`
        : `section "${sectionId}" in ${file} was changed by someone else after ` +
            `you read it, so nothing was written: saving would have overwritten ` +
            `that change. Read the section again, take the other change into ` +
            `account, and save with the new text as base_body.`,
      { reason: "section_changed", params: { section: sectionId, file } },
    );
    this.name = "SectionChangedError";
  }
}

/**
 * As `SectionChangedError`, for a whole note that is moved or superseded
 * (`file_note`, `supersede_note`): the person decided where it goes from
 * the content she saw; someone changed it since.
 */
export class NoteChangedError extends TafluxError {
  constructor(public readonly file: string) {
    super(
      "note_changed",
      `${file} was changed by someone else after you read it, so it was ` +
        `not moved. Read it again and decide from the new content.`,
      { reason: "note_changed", params: { file } },
    );
    this.name = "NoteChangedError";
  }
}

/** As `SectionChangedError`, for a note's own title (`set_note_title`). */
export class NoteTitleChangedError extends TafluxError {
  constructor(public readonly file: string) {
    super(
      "note_title_changed",
      `the title of ${file} was changed by someone else after you read it, ` +
        `so nothing was written. Read the note again and set the title with ` +
        `the new one as base_title.`,
      { reason: "note_title_changed", params: { file } },
    );
    this.name = "NoteTitleChangedError";
  }
}

/** The split marker for split_section was not found in the section body. */
export class SplitPointError extends TafluxError {
  constructor(
    public readonly sectionId: string,
    public readonly at: string,
  ) {
    super("split_point_not_found", `split point ${JSON.stringify(at)} was not found in section "${sectionId}"`);
    this.name = "SplitPointError";
  }
}
