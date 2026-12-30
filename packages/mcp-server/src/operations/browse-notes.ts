import { INBOX_BUNDLE, readableBundlesFor, TafluxError } from "@taflux/knowledge-store";
import { foldName } from "@taflux/retrieval";

import { loadBundleMap } from "../bundle-registry.js";
import { type FindDeps, OWN_COMMIT_WAIT_MS } from "./find-sections.js";
import { isInboxFile } from "./inbox.js";

/**
 * `browse_notes`: the editor's explorer, one page at a time from the
 * directory. The other lists do not serve it: `find_sections` gives sections
 * and does not look at file names, `directory_overview` knows folders but no
 * note in them, and `list_notes` reads every file below a folder.
 *
 * People only. Refused like the other lists while the directory is not
 * usable; it never falls back to reading the files.
 */

/** Notes per page. */
export const BROWSE_PAGE_SIZE = 100;

export interface BrowsedNote {
  file: string;
  title: string;
  /** The title is the note's own, not its first heading or its path. */
  own_title: boolean;
  sections: number;
  /** It waits in an inbox, which no folder tree shows (ADR 0093). */
  inbox?: true;
}

export interface BrowseResult {
  notes: BrowsedNote[];
  total: number;
  offset: number;
  /** With `folder`: in it and below, without an inbox. */
  below?: { notes: number; sections: number };
  indexed_commit: string | null;
  behind?: true;
}

export async function browseNotesOp(
  deps: Pick<FindDeps, "fs" | "directory" | "who">,
  args: { folder?: string; words?: string[]; offset?: number; limit?: number; fresh?: boolean },
): Promise<BrowseResult> {
  const words = (args.words ?? []).flatMap((w) => foldName(w).split(/\s+/)).filter((w) => w !== "");
  if ((args.folder === undefined) === (words.length === 0)) {
    throw new TafluxError("browse_one_of", "Give exactly one of `folder` and `words` (at least one word).");
  }
  const lists = await deps.directory?.lists?.();
  if (!lists) {
    throw new TafluxError(
      "directory_unavailable",
      "The directory is not ready (no pass of the index service yet, or " +
        "its database is not reachable). Nothing was read; ask again later.",
      { reason: "directory_unavailable" },
    );
  }
  let behind = false;
  if (args.fresh && lists.head) behind = !(await lists.waitFor(lists.head, OWN_COMMIT_WAIT_MS));
  const marker = (await lists.store.indexedCommit()) ?? lists.marker;
  if (lists.head && marker !== lists.head) behind = true;
  const bundles = await loadBundleMap(deps.fs);
  const readable = [...readableBundlesFor(bundles, deps.who).ids, ""];
  const mayRead = new Set(readable);
  const offset = args.offset ?? 0;
  const found = await lists.store.browseNotes({
    readable,
    ...(args.folder !== undefined ? { folder: args.folder.replace(/^\/+|\/+$/g, "") } : { words }),
    inboxes: bundles
      .all()
      .filter((b) => mayRead.has(b.bundle_id))
      .map((b) => ({ bundle_id: b.bundle_id, prefix: `${b.path === "" ? "" : `${b.path}/`}${INBOX_BUNDLE}/` })),
    limit: Math.min(args.limit ?? BROWSE_PAGE_SIZE, BROWSE_PAGE_SIZE),
    offset,
  });
  return {
    notes: found.rows.map((r) => ({
      file: r.path,
      title: r.title,
      own_title: r.own_title,
      sections: r.sections,
      ...(isInboxFile(r.path, bundles) ? { inbox: true as const } : {}),
    })),
    total: found.total,
    offset,
    ...(found.below ? { below: found.below } : {}),
    indexed_commit: marker,
    ...(behind ? { behind: true as const } : {}),
  };
}
