import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { type FileSystemPort, type GitAuthor, type GitPort, WriteRuleError } from "@taflux/knowledge-store";
import { BundleFileSystem } from "../fs-adapter.js";
import { SystemGit } from "../git-adapter.js";
import { isKnowledgeFile } from "../operations/notes.js";
import { isMetaPath } from "./meta-paths.js";

/**
 * The inbox repository of a filtering trust space (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-8e619be, Schritt 8): a git repository of its
 * own, holding only the files its endpoint created, every section in
 * quarantine. The endpoint writes there instead of into the main
 * repository; the editor backend takes each new file over from inside
 * (inbox/takeover.ts), and the index service then asks the endpoint to
 * remove it (inbox/remover.ts, route POST /inbox/remove).
 *
 * Why a repository of its own: to commit, a server needs `.git`, and that
 * holds the history of every file of the repository. A folder in the main
 * repository would not separate the endpoint from the closed knowledge.
 */
export interface InboxRepo {
  /** The folder (TAFLUX_INBOX_DIR). */
  root: string;
  /**
   * What the endpoint's writing tools see: metadata (vocabulary, trust
   * spaces, roles, manifests, schema/repo.md) read from `meta`, every
   * other path read and written in the inbox repository. Metadata is
   * never written here.
   */
  fs: FileSystemPort;
  /** Commits in the inbox repository only. */
  git: GitPort;
  /** The inbox repository itself, without the metadata. */
  own: BundleFileSystem;
}

/**
 * Creates the folder and `git init` when there is no repository yet.
 * Synchronous: the server registers its tools synchronously.
 */
export function openInboxRepo(root: string, meta: FileSystemPort): InboxRepo {
  if (!existsSync(root)) mkdirSync(root, { recursive: true });
  if (!existsSync(join(root, ".git"))) {
    execFileSync("git", ["init", "--quiet", root]);
  }
  const own = new BundleFileSystem(root);
  return {
    root,
    own,
    fs: new InboxFileSystem(meta, own),
    git: new SystemGit(own.rootPath),
  };
}

/** Metadata from `meta`, everything else from the inbox repository. */
export class InboxFileSystem implements FileSystemPort {
  constructor(
    private readonly meta: FileSystemPort,
    private readonly inbox: FileSystemPort,
  ) {}

  /** Notes live in the inbox repository only: it is searched there. */
  async findFixed(needles: readonly string[]): Promise<Map<string, string[]>> {
    if (!this.inbox.findFixed) throw new Error("the inbox repository cannot be searched");
    return this.inbox.findFixed(needles);
  }

  readFile(relPath: string): Promise<string | null> {
    return isMetaPath(relPath) ? this.meta.readFile(relPath) : this.inbox.readFile(relPath);
  }

  async writeFile(relPath: string, content: string): Promise<void> {
    if (isMetaPath(relPath)) {
      // Fail closed: the inbox repository holds notes only. A new
      // vocabulary term, say, is proposed, not written, from here.
      throw new WriteRuleError(
        `${relPath} is metadata of the knowledge base; an endpoint with an ` +
          `inbox repository writes notes only. Propose the change instead.`,
        { reason: "inbox_meta_write", params: { file: relPath } },
      );
    }
    await this.inbox.writeFile(relPath, content);
  }

  async deleteFile(relPath: string): Promise<void> {
    if (isMetaPath(relPath) || !this.inbox.deleteFile) {
      throw new WriteRuleError(`cannot delete ${relPath} here`, {
        reason: "inbox_meta_write",
        params: { file: relPath },
      });
    }
    await this.inbox.deleteFile(relPath);
  }

  /** The inbox repository's own files: a quota counts these. */
  listFiles(globOrDir: string): Promise<string[]> {
    return this.inbox.listFiles(globOrDir);
  }
}

/** Shape of a path the index service may ask to remove. */
export function isRemovablePath(path: string): boolean {
  return (
    typeof path === "string" &&
    path.length > 0 &&
    path.length <= 512 &&
    !path.startsWith("/") &&
    !path.split("/").some((p) => p === "" || p === "." || p === "..") &&
    isKnowledgeFile(path) &&
    !isMetaPath(path)
  );
}

/** A removal request that is malformed; answered 400, never shown to a person. */
export class InboxRequestError extends Error {}

export type RemoveOutcome = "removed" | "absent" | "changed";

/**
 * Removes a file the editor backend has taken into the main repository,
 * with a commit in the inbox repository naming the main repository's
 * commit (§2.5, step 2). Idempotent: a file that is already gone is
 * «absent», not an error, so the index service may ask again.
 */
export async function removeFromInbox(
  inbox: InboxRepo,
  path: string,
  /** The git blob id of the version that was taken over. */
  blob: string,
  mainCommit: string,
  author: GitAuthor,
): Promise<RemoveOutcome> {
  if (!isRemovablePath(path)) {
    throw new InboxRequestError(`not a file of the inbox: ${path}`);
  }
  if (!/^[0-9a-f]{7,64}$/.test(mainCommit)) {
    throw new InboxRequestError("main_commit must be a commit id");
  }
  if (!/^[0-9a-f]{40,64}$/.test(blob)) {
    throw new InboxRequestError("blob must be a git object id");
  }
  if ((await inbox.own.readFile(path)) === null) return "absent";
  // Only the version that was taken over. A file in the inbox is written
  // once (create_section refuses to add to it), so a different version is
  // unexpected; it stays, and the editor backend takes it over too.
  const current = execFileSync("git", ["-C", inbox.root, "hash-object", "--", path], { encoding: "utf8" }).trim();
  if (current !== blob) return "changed";
  await inbox.own.deleteFile(path);
  await inbox.git.commit(
    [path],
    `taflux: remove ${path}, taken into the main repository\n\n` + `Taflux-Main-Commit: ${mainCommit}`,
    author,
  );
  return "removed";
}
