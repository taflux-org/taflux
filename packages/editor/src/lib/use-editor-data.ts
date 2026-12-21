import { useCallback, useEffect, useState } from "react";
import type { Adapter, QuarantineItem } from "./adapter.js";
import { loadQuarantine } from "./corpus.js";

export interface EditorData {
  quarantine: QuarantineItem[];
  /** Increments on every full reload; lets dependent views refetch. */
  fullReloadCount: number;
  reloadAll: () => void;
  /** Re-reads quarantine and the lists; the open note follows. */
  afterMutation: (file?: string) => void;
  /**
   * Changes on every reload, full or after a write: the lists from the
   * server ask again (Schritt 10).
   */
  listReload: number;
  /** The last change of `listReload` came from the person's own write. */
  listAfterOwnWrite: boolean;
}

/**
 * Loads quarantine through the adapter, and counts the reloads the lists
 * and the open note follow.
 *
 * It loads neither the whole review list nor every note (Schritt 10; at
 * 2000 notes 5 s, every file read). The start page's counts come from
 * `directory_overview`, the open note and its waiting sections from
 * `note_context`, the lists from `find_sections`; a review run asks which
 * of its entries still wait (`find_sections` with `sections`); the inbox
 * window loads its own list. So the start does not wait for the whole
 * base.
 */
export function useEditorData(
  adapter: Adapter,
  options: {
    /** Receipt token that limits quarantine to one section. */
    receiptToken: string | undefined;
    onError: (message: string) => void;
  },
): EditorData {
  const { receiptToken, onError } = options;
  const [quarantine, setQuarantine] = useState<QuarantineItem[]>([]);
  const [fullReloadCount, setFullReloadCount] = useState(0);
  const [lightReloadCount, setLightReloadCount] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the two reload counters are the trigger: the quarantine is read again after each reload.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const items = await loadQuarantine(adapter, receiptToken);
        if (!cancelled) setQuarantine(items);
      } catch {
        if (!cancelled) onError("could not read quarantine");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [adapter, receiptToken, fullReloadCount, lightReloadCount, onError]);

  const [listAfterOwnWrite, setListAfterOwnWrite] = useState(false);
  // The changed note is read again by the open note itself (`note_context`
  // follows `listReload`); `file` is kept for the callers' sake.
  const afterMutation = useCallback((_file?: string) => {
    setListAfterOwnWrite(true);
    setLightReloadCount((n) => n + 1);
  }, []);

  const reloadAll = useCallback(() => {
    setListAfterOwnWrite(false);
    setFullReloadCount((n) => n + 1);
  }, []);

  return {
    quarantine,
    fullReloadCount,
    reloadAll,
    afterMutation,
    listReload: fullReloadCount + lightReloadCount,
    listAfterOwnWrite,
  };
}
