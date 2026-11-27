import { useEffect, useState } from "react";

import type { Adapter } from "./adapter.js";

/**
 * How many links the person may decide (C5, decided 2026-11-26,
 * docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-88b88e0): for the start
 * page's line «Verknüpfungen zu bestätigen». Asked again with the lists
 * (`reload`). 0 when the server refuses or does not know the tool (an
 * older server): then the line is not shown, as for someone with nothing
 * to decide.
 */
export function useEdgeProposalCount(adapter: Adapter, reload: number): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await adapter.callTool("list_edge_proposals", { limit: 1 });
        if (cancelled) return;
        setCount(res.isError ? 0 : ((res.structuredContent?.["total"] as number | undefined) ?? 0));
      } catch {
        if (!cancelled) setCount(0);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [adapter, reload]);
  return count;
}
