import {
  type Actor,
  applyFileDefaults,
  type FileDefaultsPatch,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
  type IndexPort,
  type NoteDefaults,
  normalizeIds,
  noteStateOf,
  SectionNotFoundError,
} from "@taflux/knowledge-store";
import { loadBundleMap } from "../bundle-registry.js";
import { isKnowledgeFile, parseForWrite } from "./notes.js";
import { withUniqueIds } from "./unique-ids.js";
import { finalizeWrite, loadVocabulary } from "./write-path.js";

export interface FileDefaultsResult {
  file: string;
  commit: string;
  /** The defaults as written; absent when none are left. */
  defaults?: NoteDefaults;
}

/**
 * `set_file_defaults`: sets or removes the file defaults (owner, review
 * interval, ceiling for machine care). The rules are the library's
 * (`applyFileDefaults`); a changed interval moves the due date of every
 * section without its own, and the header's `stale_after` with it — the
 * write path recomputes both in the same commit.
 */
export async function setFileDefaultsOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  _index: IndexPort | undefined,
  actor: Actor,
  args: { file: string; defaults: FileDefaultsPatch },
): Promise<FileDefaultsResult> {
  if (!isKnowledgeFile(args.file)) {
    throw new SectionNotFoundError(args.file, "", []);
  }
  const md = await fs.readFile(args.file);
  if (md === null) throw new SectionNotFoundError(args.file, "", []);
  const { doc } = await withUniqueIds(fs, (ids) => normalizeIds(parseForWrite(md, args.file), args.file, ids));
  const note = noteStateOf(doc);
  const next = applyFileDefaults(note, args.defaults, actor);
  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  const { commit } = await finalizeWrite(
    fs,
    git,
    author,
    vocab,
    args.file,
    doc,
    next,
    `taflux: set_file_defaults ${args.file}`,
    [],
    bundles,
    { actor, previous: note },
  );
  return {
    file: args.file,
    commit,
    ...(next.defaults ? { defaults: next.defaults } : {}),
  };
}
