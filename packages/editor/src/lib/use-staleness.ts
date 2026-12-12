import { useEffect, useState } from "react";

import type { Adapter } from "./adapter.js";

/** One proposal of the list «maybe outdated» (ADR 0080). */
export interface StalenessItem {
  new: { file: string; section_id: string; title: string };
  older: { file: string; section_id: string; title: string };
  at: string;
  /** The person created the new section. */
  mine: boolean;
  /** The person may confirm the older section, and so decide. */
  may_decide: boolean;
}

export interface Staleness {
  items: StalenessItem[];
  /** The relation «supersedes» for «Mark as superseded»; null: none. */
  rel: string | null;
  days: number;
}

const EMPTY: Staleness = { items: [], rel: null, days: 30 };

/**
 * The list «recently created and maybe outdated», for the start page's
 * line, its window and the hint at the older section. Asked again with the
 * lists (`reload`). Empty when the server refuses or does not know the tool
 * (an older server): then nothing is shown.
 */
export function useStaleness(adapter: Adapter, reload: number): Staleness {
  const [state, setState] = useState<Staleness>(EMPTY);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await adapter.callTool("list_staleness_proposals", {});
        if (cancelled) return;
        if (res.isError) return setState(EMPTY);
        const c = res.structuredContent ?? {};
        setState({
          items: (c["items"] as StalenessItem[] | undefined) ?? [],
          rel: (c["rel"] as string | null | undefined) ?? null,
          days: (c["days"] as number | undefined) ?? 30,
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
