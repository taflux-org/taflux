import { useEffect, useState } from "react";

import { type Adapter, errorReason } from "./adapter.js";
import type { Row } from "./corpus.js";

/**
 * The counts and short lists of the start page and the search field, from
 * the server (Teil C, Schritt 10, Stufe 3): `directory_overview`.
 *
 * Until Stufe 3 the editor counted them over every note loaded at start:
 * the folder tree (now `overviewRows`), how many notes (`totalNotes`), the kinds
 * for the search field, the notes with text written outside taflux
 * (`unaddressedNotes`) and the three sections confirmed last. A test holds
 * the server's answer equal to those counts on the demo.
 *
 * As the lists: asked again after every reload and write (after the
 * person's own write it waits for it, `fresh`), and every five seconds
 * while the directory is not ready (Entscheid 32).
 */

export interface Overview {
  notes: number;
  folders: { folder: string; notes: number }[];
  /**
   * The readable bundles, as folders like `folders` (the tree marks them).
   * Absent from a server without the list: then no folder is marked.
   */
  bundles?: string[];
  kinds: string[];
  unaddressed: { file: string; title: string; count: number; outside_bundles?: true }[];
  recent: Row[];
  /**
   * The review counts of the start page (Schritt 10): sections waiting
   * (without held-back imports), imports held back, notes in an inbox.
   */
  review: { waiting: number; others?: number; withheld_imports: number; inbox: number };
}

const RETRY_MS = 5000;

export function useOverview(
  adapter: Adapter,
  opts: {
    reload: number;
    ownWrite: boolean;
    /** The review cut-off (ISO) for the counts. */
    since: string;
    onError: (message: string) => void;
  },
): Overview | null {
  const { reload, ownWrite, since, onError } = opts;
  const [overview, setOverview] = useState<Overview | null>(null);
  const [retry, setRetry] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ownWrite` and `onError` change with `reload` or not at all; `reload` and `retry` are the trigger.
  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    void (async () => {
      try {
        const res = await adapter.callTool("directory_overview", ownWrite ? { fresh: true, since } : { since });
        if (cancelled) return;
        if (res.isError) {
          if (errorReason(res) === "directory_unavailable") {
            timer = window.setTimeout(() => setRetry((n) => n + 1), RETRY_MS);
          } else {
            onError("could not read the overview");
          }
          return;
        }
        setOverview(res.structuredContent as unknown as Overview);
      } catch {
        if (!cancelled) onError("could not read the overview");
      }
    })();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
    // `ownWrite` and `onError` change with `reload` or not at all.
  }, [adapter, reload, retry, since]);
  return overview;
}
