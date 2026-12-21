import { useEffect, useState } from "react";

import type { Adapter } from "./adapter.js";

/** One suggestion of the language model (ADR 0085, ADR 0087). */
export interface EdgeSuggestionItem {
  /** The section that would own the edge. */
  from: { file: string; section_id: string; title: string };
  to: { file: string; section_id: string; title: string };
  rel: string;
  /** The role of `rel`, if any: «accept all» takes only those without. */
  role?: string;
  /** The bundle of the owning section: the list is grouped by it. */
  bundle: string;
  /** Why, in one line. */
  note: string;
  at: string;
  /**
   * The model named an exception or «both hold»: `rel` is the
   * contradiction, «Resolve…» opens with this outcome chosen.
   */
  resolve_as?: { rel: string; outcome: "exception" | "parallel" };
}

export interface EdgeSuggestions {
  items: EdgeSuggestionItem[];
  days: number;
  counts: Record<string, { accepted: number; rejected: number }>;
}

const EMPTY: EdgeSuggestions = { items: [], days: 30, counts: {} };

/**
 * The edge suggestions the person may decide, for the start page's line,
 * its window and the hint at the owning section. Asked again with the
 * lists (`reload`). Empty when the server refuses or does not know the
 * tool (an older server): then nothing is shown.
 */
export function useEdgeSuggestions(adapter: Adapter, reload: number): EdgeSuggestions {
  const [state, setState] = useState<EdgeSuggestions>(EMPTY);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `reload` is the trigger: the suggestions are asked again when the lists reload.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await adapter.callTool("list_edge_suggestions", {});
        if (cancelled) return;
        if (res.isError) return setState(EMPTY);
        const c = res.structuredContent ?? {};
        setState({
          items: (c.items as EdgeSuggestionItem[] | undefined) ?? [],
          days: (c.days as number | undefined) ?? 30,
          counts: (c.counts as EdgeSuggestions["counts"] | undefined) ?? {},
        });
      } catch {
        if (!cancelled) setState(EMPTY);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [adapter, reload]);
  return state;
}
