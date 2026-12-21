import { type FileSystemPort, type IdPolicy, listSections, randomSalt, WriteRuleError } from "@taflux/knowledge-store";
import { directoryOf } from "../directory.js";
import { isKnowledgeFile, readView } from "./notes.js";

/**
 * Section ids unique in the whole base (ADR 0099;
 * docs/graveyard/entwurf/okf-links.md#tfx-c48a0f2).
 *
 * The library mints an id against its own file only; it sees no other. The
 * editor opens a section by its id alone (`fileOfSection`), and an edge
 * names a section by bundle and id: an id that exists twice points an edge,
 * a link or the editor at the wrong section without anyone noticing. With
 * 4 hex digits two equal ids are certain in a base of some size. The commit
 * gate cannot check it either: it sees only the files of the commit.
 *
 * So every path that assigns ids runs its minting through `withUniqueIds`:
 * the pass mints, the index is asked once which of the candidates are taken
 * elsewhere, and the pass runs again with those reserved until none of its
 * candidates is taken. Writes run under the repository's write lock
 * (`write-lock.ts`), so no other write can take an id in between.
 */

/** Neither the database nor git can answer: the write is refused. */
export function lookupUnavailable(): WriteRuleError {
  return new WriteRuleError(
    "where a section id is used cannot be checked right now: neither the index nor git answers. " +
      "Nothing was written; try again later.",
    { reason: "section_lookup_unavailable" },
  );
}

/**
 * The files whose headings carry these section ids, without a database:
 * one `git grep` for the markers `{#sec-…}` over every file in git
 * (`findFixed`), no file parsed. A marker in a code block counts too; that
 * moves a new id one step further, and a link is checked in the one file
 * found. Fail-closed: a file system that cannot search, or a search that
 * fails, refuses (`lookupUnavailable`), as decided: the database, else git,
 * else an error (ADR 0099). Reading and parsing every file instead took
 * seconds per thousand notes.
 */
export async function filesWithIds(fs: FileSystemPort, ids: readonly string[]): Promise<Map<string, string[]>> {
  if (!fs.findFixed) throw lookupUnavailable();
  let found: Map<string, string[]>;
  try {
    found = await fs.findFixed(ids.map((id) => `{#${id}}`));
  } catch {
    throw lookupUnavailable();
  }
  const out = new Map<string, string[]>();
  for (const [marker, files] of found) {
    const knowledge = files.filter(isKnowledgeFile);
    if (knowledge.length > 0) out.set(marker.slice(2, -1), knowledge);
  }
  return out;
}

/**
 * Which of `candidates` are a section id anywhere in the base: the
 * directory's answer (corrected by the files changed since its marker), or,
 * without a usable directory, `filesWithIds`.
 */
export async function takenIds(fs: FileSystemPort, candidates: readonly string[]): Promise<Set<string>> {
  if (candidates.length === 0) return new Set();
  const idsOf = async (rel: string): Promise<string[]> => {
    const text = await fs.readFile(rel);
    return text === null ? [] : listSections(readView(text)).flatMap((s) => (s.id ? [s.id] : []));
  };
  const viaDirectory = await directoryOf(fs)?.takenIds?.(candidates, idsOf);
  if (viaDirectory) return viaDirectory;
  return new Set((await filesWithIds(fs, candidates)).keys());
}

/**
 * Runs `pass` (which mints with the policy it is given) until no id it may
 * mint is taken elsewhere. `pass` must be pure: it can run more than once.
 * A pass that mints nothing asks nothing. Usually one question: all
 * candidates of every drawn hash go into it (`idCandidates`), and the rerun
 * draws the same hashes (same salt) and skips what was reported taken.
 */
export async function withUniqueIds<T>(fs: FileSystemPort, pass: (ids: IdPolicy) => T): Promise<T> {
  const salt = randomSalt(16);
  const reserved = new Set<string>();
  const asked = new Set<string>();
  for (;;) {
    const policy: IdPolicy = { salt, reserved, drawn: [] };
    const out = pass(policy);
    const fresh = [...new Set(policy.drawn)].filter((id) => !asked.has(id));
    if (fresh.length === 0) return out;
    for (const id of fresh) asked.add(id);
    const taken = await takenIds(fs, fresh);
    if (taken.size === 0) return out;
    for (const id of taken) reserved.add(id);
  }
}
