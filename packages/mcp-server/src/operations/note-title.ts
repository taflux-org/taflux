import {
  type Actor,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
  headerOf,
  type IndexPort,
  NoteTitleChangedError,
  normalizeIds,
  noteStateOf,
  noteTitleFor,
  SectionNotFoundError,
  withHeader,
} from "@taflux/knowledge-store";
import { loadBundleMap } from "../bundle-registry.js";
import { isKnowledgeFile, parseForWrite } from "./notes.js";
import { withUniqueIds } from "./unique-ids.js";
import { finalizeWrite, loadVocabulary } from "./write-path.js";

export interface NoteTitleResult {
  file: string;
  /** Absent when nothing changed. */
  commit?: string;
  /** The title as stored now; absent when the note has none. */
  title?: string;
  /** Why the given title was not stored. */
  dropped?: "same_as_heading";
}

/**
 * `set_note_title`: sets or removes the title of a
 * note — the OKF `title` in its header, the name of the whole document.
 * `""` removes it. The rules are the library's (`noteTitleFor`): one line,
 * at most 200 characters, and never the same as the note's first heading
 * (then nothing is stored and the caller is told).
 *
 * Both channels, like `set_heading`: renaming is a natural request to an
 * agent, and the title confirms nothing. No section changes, so no review
 * is reopened; the write path recomputes the derived header fields and
 * commits as for every write.
 */
export async function setNoteTitleOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  _index: IndexPort | undefined,
  actor: Actor,
  args: {
    file: string;
    title: string | null;
    /**
     * The stored title as the caller read it, null for none (ADR 0019):
     * if it changed since, nothing is written.
     */
    base_title?: string | null;
  },
): Promise<NoteTitleResult> {
  if (!isKnowledgeFile(args.file)) {
    throw new SectionNotFoundError(args.file, "", []);
  }
  const md = await fs.readFile(args.file);
  if (md === null) throw new SectionNotFoundError(args.file, "", []);
  const { doc } = await withUniqueIds(fs, (ids) => normalizeIds(parseForWrite(md, args.file), args.file, ids));
  const decided = noteTitleFor(args.title, doc.sections[0]?.title);
  const header = headerOf(doc);
  // «Changed in the meantime» (ADR 0019): compared trimmed, an empty title
  // as none, as the editor shows it.
  if (args.base_title !== undefined) {
    const norm = (v: string | null | undefined): string => (v ?? "").trim();
    if (norm(args.base_title) !== norm(header.title)) {
      throw new NoteTitleChangedError(args.file);
    }
  }
  if ((header.title ?? undefined) === decided.title) {
    return {
      file: args.file,
      ...(decided.title ? { title: decided.title } : {}),
      ...(decided.dropped ? { dropped: decided.dropped } : {}),
    };
  }
  const { title: _old, ...rest } = header;
  void _old;
  const next = withHeader(doc, decided.title ? { ...rest, title: decided.title } : rest);
  const note = noteStateOf(doc);
  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  const { commit } = await finalizeWrite(
    fs,
    git,
    author,
    vocab,
    args.file,
    next,
    note,
    `taflux: set_note_title ${args.file}`,
    [],
    bundles,
    { actor, previous: note },
  );
  return {
    file: args.file,
    commit,
    ...(decided.title ? { title: decided.title } : {}),
    ...(decided.dropped ? { dropped: decided.dropped } : {}),
  };
}
