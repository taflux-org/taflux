import {
  type FileSystemPort,
  footnotesOf,
  listSections,
  type NoteState,
  noteStateOf,
  type ParsedDocument,
  parseDocument,
  SectionNotFoundError,
  STATE_KEY,
  WriteRuleError,
} from "@taflux/knowledge-store";

/**
 * For an agent, a section in quarantine does not exist (ADR 0128).
 *
 * Text in quarantine was written by a source nobody vouches for and may hold
 * hidden instructions. The search index never holds it; the tools that open a
 * file by its path did hand it out, and `delete_section` removed it before a
 * person had seen it.
 *
 * Two halves:
 *  - `assertOutsideQuarantine`, before every tool an agent calls (tools.ts):
 *    a section named in the input is answered like an id that does not exist;
 *  - `withoutQuarantine`, where a tool builds its answer from a whole note.
 *
 * People are not affected: the editor lists these sections and decides.
 */

/** The inputs that name a section of the note in `file`. */
export const SECTION_INPUTS = ["section_id", "after_section_id"] as const;

/** The parsed note as an agent sees it. `empty`: every section waits in quarantine. */
export function withoutQuarantine(doc: ParsedDocument): { doc: ParsedDocument; hidden: Set<string>; empty: boolean } {
  const hidden = quarantinedIn(noteStateOf(doc));
  if (hidden.size === 0) return { doc, hidden, empty: false };
  const sections = doc.sections.filter((s) => !hidden.has(s.id));
  return { doc: { ...doc, sections }, hidden, empty: !sections.some((s) => s.id !== "") };
}

function quarantinedIn(note: NoteState): Set<string> {
  return new Set(note.sections.filter((s) => s.quarantine !== undefined).map((s) => s.id));
}

/**
 * The header of a note for an agent: without the lines of the hidden
 * sections, and without the sources only they name (a title of a source is
 * text from the same unknown writer).
 */
export function headerWithoutQuarantine(
  full: ParsedDocument,
  hidden: ReadonlySet<string>,
): ParsedDocument["frontmatter"] {
  if (hidden.size === 0) return full.frontmatter;
  const note = noteStateOf(full);
  const namedBy = (inHidden: boolean): Set<string> => {
    const ids = new Set<string>();
    for (const s of note.sections) {
      if (hidden.has(s.id) === inHidden) for (const id of s.sources ?? []) ids.add(id);
    }
    for (const s of listSections(full)) {
      if (hidden.has(s.id) === inHidden) for (const id of footnotesOf(s.body).references) ids.add(id);
    }
    return ids;
  };
  const visible = namedBy(false);
  const gone = new Set([...namedBy(true)].filter((id) => !visible.has(id)));
  const idOf = (x: unknown): unknown => (x as { id?: unknown } | null)?.id;
  const keep = (list: unknown, drop: ReadonlySet<string>): unknown =>
    Array.isArray(list) ? list.filter((x) => !drop.has(String(idOf(x)))) : list;
  const out: Record<string, unknown> = { ...full.frontmatter };
  if (out.sources !== undefined) out.sources = keep(out.sources, gone);
  const state = out[STATE_KEY];
  if (state !== null && typeof state === "object") {
    out[STATE_KEY] = { ...state, sections: keep((state as Record<string, unknown>).sections, hidden) };
  }
  return out;
}

/**
 * Refuses a call of an agent that names a section in quarantine, with the
 * error and the list of ids it would get for an id that does not exist.
 * Fail closed: a note whose header cannot be read throws here, and the call
 * is refused.
 */
export async function assertOutsideQuarantine(
  fs: Pick<FileSystemPort, "readFile">,
  tool: string,
  args: Record<string, unknown>,
): Promise<void> {
  const file = args.file;
  if (typeof file !== "string" || file === "") return;
  // A path that cannot be read (outside the repository, not a file) is
  // refused by the tool itself, in its own words.
  const md = await fs.readFile(file).catch(() => null);
  if (md === null) return;
  const seen = withoutQuarantine(parseDocument(md));
  if (seen.hidden.size === 0) return;
  const known = seen.doc.sections.flatMap((s) => (s.id ? [s.id] : []));
  for (const name of SECTION_INPUTS) {
    const id = args[name];
    if (typeof id === "string" && !known.includes(id)) throw new SectionNotFoundError(file, id, known);
  }
  if (!seen.empty) return;
  // The name is taken, so this one refusal has to say that a note waits.
  if (tool === "create_section") {
    throw new WriteRuleError(`${file} is already waiting for a person to review it; put the section in a new note.`, {
      reason: "inbox_note_exists",
      params: { file },
    });
  }
  // read_note says «note not found» itself, as for a file that is missing.
  if (tool !== "read_note") throw new SectionNotFoundError(file, "", []);
}
