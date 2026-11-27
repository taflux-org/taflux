import {
  TafluxError,
  readableBundlesFor,
  type BundleMap,
  type FileSystemPort,
  type Person,
  type Principal,
} from "@taflux/knowledge-store";

import { loadBundleMap } from "./bundle-registry.js";

/**
 * The reader circle at the tool boundary (decided 2026-11-17, variant A of
 * docs/graveyard/entwurf-meilenstein-5-v1.md §5, Schritt 3).
 *
 * Every tool declares in the capability table which of its inputs address
 * knowledge (`ReaderCircle.args`). Before the tool runs, each of them must
 * lie in a bundle the asker may read; otherwise the call is refused with
 * `bundle_not_readable` and the tool never sees it — nothing is read,
 * nothing is written.
 *
 * Since 2026-11-18 (ADR 0021) the decision is made by `authorize()`
 * (knowledge-store, policy.ts) and the inputs are placed in bundles by
 * policy-input.ts; this file keeps the refusal and the per-request view
 * that filters lists (`readerView`). Until then `unreadableInput` here
 * decided.
 *
 * Why in front of the tool and not inside it: some forty tools open files by
 * their path. A check inside each would be forgotten in the next one; this
 * one runs for every tool the table lists, and the table entry is required.
 *
 * Why "not readable" and not "not found": the threat model does not count
 * names and existence as a leak (docs/entwurf/meilenstein-5.md#tfx-f2b74b4), and "not found"
 * would send a person or an agent looking for a file that is there.
 *
 * A file outside every bundle has no reader circle, so the tools check
 * none for it and leave it to their own rules. Such a file is a finding of
 * the tree check (`tree_no_bundle`); a person has to see it to file it into
 * a bundle (list_notes names it, file_note moves it). The search does not
 * find it once the tree has bundles (`readableBundlesFor`). Whether only
 * people should read it is open (docs/uebergabe/todo.md §S).
 */

/** A per-request view: which files, folders and references the asker may read. */
export interface ReaderView {
  map: BundleMap;
  /**
   * The file's bundle is readable. A file in no bundle has no reader circle
   * and counts as readable here (see above).
   */
  mayReadFile(file: string): boolean;
  /** The bundle with this id is readable. */
  mayReadBundle(bundleId: string): boolean;
}

export async function readerView(
  fs: FileSystemPort,
  /** The signed-in person, or without sign-in the actor (`askerOf`). */
  who: Person | Principal,
): Promise<ReaderView> {
  const map = await loadBundleMap(fs);
  const readable = new Set(readableBundlesFor(map, who).ids);
  return {
    map,
    mayReadFile: (file) => {
      const bundle = map.bundleOf(file);
      return bundle === undefined || readable.has(bundle.bundle_id);
    },
    mayReadBundle: (bundleId) => readable.has(bundleId),
  };
}

export function notReadableError(path: string): TafluxError {
  return new TafluxError(
    "bundle_not_readable",
    `You may not read "${path}": it lies in no bundle whose reader circle ` +
      `includes you. Nothing was read or changed.`,
    { reason: "bundle_not_readable", params: { path } },
  );
}
