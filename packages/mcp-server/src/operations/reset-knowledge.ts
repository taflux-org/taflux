import {
  RESET_CONFIRMATION,
  isSchemaPath,
  WriteRuleError,
  type FileSystemPort,
  type GitPort,
  type GitAuthor,
  type Actor,
} from "@taflux/knowledge-store";
import type { IndexPort } from "@taflux/knowledge-store";

export interface ResetResult {
  deleted: string[];
  kept: string[];
  commit?: string;
  index_cleared: boolean;
}

/**
 * `reset_knowledge`, for testing: deletes every note, its facts file and the index.
 *
 *  - Human-only and not offered to agents.
 *  - Requires the exact confirmation phrase.
 *  - Keeps `schema/**` unless `scope: "everything"`, since curated vocabulary
 *    is costly human work.
 *  - Commits the deletion, so git history still holds the content.
 */
export async function resetKnowledgeOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  actor: Actor,
  args: { confirm: string; scope?: "knowledge" | "everything" },
): Promise<ResetResult> {
  if (actor !== "human") {
    throw new WriteRuleError(`only a human may reset the knowledge base`,
      { reason: "reset_human_only" },
    );
  }
  if (args.confirm !== RESET_CONFIRMATION) {
    throw new WriteRuleError(
      `reset_knowledge requires confirm: "${RESET_CONFIRMATION}" exactly. ` +
        `Nothing was deleted.`,
      { reason: "reset_phrase_wrong", params: { phrase: RESET_CONFIRMATION } },
    );
  }
  if (!fs.deleteFile) {
    throw new WriteRuleError(
      `this file system cannot delete files, so reset_knowledge is unavailable`,
      { reason: "reset_cannot_delete" },
    );
  }

  const scope = args.scope ?? "knowledge";
  const all = await fs.listFiles(".");
  const deleted: string[] = [];
  const kept: string[] = [];

  for (const rel of all) {
    // Notes and their reserved facts files (§2.5). A stray `*.meta.yaml`
    // from before the OKF-native header is swept along: the gate refuses the
    // tree while one exists.
    const isKnowledge = /\.(md|facts\.yaml|meta\.yaml)$/i.test(rel);
    const reserved = isSchemaPath(rel);
    if (!isKnowledge) {
      kept.push(rel);
      continue;
    }
    if (reserved && scope !== "everything") {
      kept.push(rel);
      continue;
    }
    await fs.deleteFile(rel);
    deleted.push(rel);
  }

  let commit: string | undefined;
  if (deleted.length > 0) {
    commit = await git.commit(
      deleted,
      `taflux: reset ${scope} (${deleted.length} files)`,
      author,
    );
  }

  // The index is not emptied here: since 2026-11-20 no endpoint writes an
  // index. The index service reads the reset commit and removes the rows
  // of every deleted note (in this process before `commit` returned; over
  // HTTP about 2 s later). `index_cleared` keeps its meaning for callers:
  // the derived index follows the deletion.
  const indexCleared = index !== undefined;

  return {
    deleted,
    kept,
    index_cleared: indexCleared,
    ...(commit ? { commit } : {}),
  };
}
