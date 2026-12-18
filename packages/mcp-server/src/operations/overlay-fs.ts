import { type FileSystemPort, type GitAuthor, type GitPort, WriteRuleError } from "@taflux/knowledge-store";

import { directoryOf, registerDirectory } from "../directory.js";
import { commitOrRollback, snapshotPaths } from "./write-path.js";

/**
 * A change of many files, worked out before anything is written: reads see
 * the changes made so far, writes and deletes stay in memory (`changes`).
 * `move_notes` runs every move in here first, so a preview (`dry_run`)
 * writes nothing at all, and a refused move leaves the working tree as it
 * was: all or nothing (ADR 0026), without restoring files afterwards.
 *
 * The directory of the base stays registered: it names files by their
 * committed paths, which the caller maps where a file moved
 * (`retargetIncoming`, `moved`).
 */
export class OverlayFs implements FileSystemPort {
  /** Path → new text, or null for a deleted file. */
  readonly changes = new Map<string, string | null>();

  constructor(private readonly base: FileSystemPort) {
    const dir = directoryOf(base);
    if (dir) registerDirectory(this, dir);
  }

  async readFile(relPath: string): Promise<string | null> {
    if (this.changes.has(relPath)) return this.changes.get(relPath) ?? null;
    return this.base.readFile(relPath);
  }

  async writeFile(relPath: string, content: string): Promise<void> {
    this.changes.set(relPath, content);
  }

  async deleteFile(relPath: string): Promise<void> {
    this.changes.set(relPath, null);
  }

  async listFiles(globOrDir: string): Promise<string[]> {
    const listed = new Set(await this.base.listFiles(globOrDir));
    const match = matcher(globOrDir);
    for (const [p, text] of this.changes) {
      if (text === null) listed.delete(p);
      else if (match(p)) listed.add(p);
    }
    return [...listed].sort();
  }

  /** The base's matches, corrected by the files changed or deleted here. */
  async findFixed(needles: readonly string[]): Promise<Map<string, string[]>> {
    if (!this.base.findFixed) throw new Error("the file system below cannot be searched");
    const base = await this.base.findFixed(needles);
    const found = new Map<string, string[]>();
    for (const n of needles) {
      const files = new Set((base.get(n) ?? []).filter((p) => !this.changes.has(p)));
      for (const [p, text] of this.changes) if (text?.includes(n)) files.add(p);
      if (files.size > 0) found.set(n, [...files].sort());
    }
    return found;
  }

  async listNamed(name: string): Promise<string[]> {
    const listed = new Set(
      this.base.listNamed
        ? await this.base.listNamed(name)
        : (await this.base.listFiles(".")).filter((p) => p.split("/").pop() === name),
    );
    for (const [p, text] of this.changes) {
      if (p.split("/").pop() !== name) continue;
      if (text === null) listed.delete(p);
      else listed.add(p);
    }
    return [...listed].sort();
  }

  async listDirs(dir: string): Promise<string[]> {
    const prefix = dir === "" || dir === "." ? "" : `${dir.replace(/\/+$/, "")}/`;
    const names = new Set<string>();
    if (this.base.listDirs) {
      for (const n of await this.base.listDirs(dir)) names.add(n);
    } else {
      for (const p of await this.base.listFiles(dir === "" ? "." : dir)) {
        const rest = p.slice(prefix.length);
        const slash = rest.indexOf("/");
        if (slash > 0) names.add(rest.slice(0, slash));
      }
    }
    for (const [p, text] of this.changes) {
      if (text === null || !p.startsWith(prefix)) continue;
      const rest = p.slice(prefix.length);
      const slash = rest.indexOf("/");
      if (slash > 0) names.add(rest.slice(0, slash));
    }
    return [...names].sort();
  }
}

/** Whether a path lies under a directory, or matches a simple glob. */
function matcher(globOrDir: string): (p: string) => boolean {
  if (globOrDir === "" || globOrDir === ".") return () => true;
  if (!globOrDir.includes("*")) {
    const dir = globOrDir.replace(/\/+$/, "");
    return (p) => p === dir || p.startsWith(`${dir}/`);
  }
  const re = new RegExp(
    "^" +
      globOrDir
        .split("**")
        .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*"))
        .join(".*") +
      "$",
  );
  return (p) => re.test(p);
}

/**
 * The overlay's changes written to `fs`, then one commit with every path.
 * If the commit fails, the files are restored as they were
 * (`commitOrRollback`).
 */
export async function writeOverlay(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  overlay: OverlayFs,
  message: string,
): Promise<string> {
  if (!fs.deleteFile && [...overlay.changes.values()].some((t) => t === null)) {
    throw new WriteRuleError("this file system cannot delete, so nothing was moved", {
      reason: "inbox_cannot_delete",
    });
  }
  const paths = [...overlay.changes.keys()];
  const snap = await snapshotPaths(fs, paths);
  for (const [p, text] of overlay.changes) if (text !== null) await fs.writeFile(p, text);
  // biome-ignore lint/style/noNonNullAssertion: writeOverlay threw at its start when there is a deletion and fs cannot delete.
  for (const [p, text] of overlay.changes) if (text === null) await fs.deleteFile!(p);
  return commitOrRollback(fs, git, paths, message, author, snap);
}
