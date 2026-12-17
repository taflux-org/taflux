import { useEffect, useState } from "react";

import type { Adapter } from "./adapter.js";

/**
 * The two numbers of the start page for exceptions across bundles
 * (ADR 0047; E3b,
 * docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-79df9b7, Entscheide 2,
 * 3 and 16):
 *
 *  - `toDecide`: requests on rules where the person may confirm, asked for
 *    or lapsed («Ausnahmen zu genehmigen»). Asked with `count_only`: the
 *    server sends no text and records nothing in the audit log, since
 *    nobody has seen anything yet.
 *  - `lapsed`: the project's exceptions that no longer hold («Ausnahmen
 *    gelten nicht mehr»).
 *
 * Asked again with the lists (`reload`). 0 when the server refuses or does
 * not know the tool (an older server): then the line is not shown.
 */
export function useExceptionCounts(adapter: Adapter, reload: number): { toDecide: number; lapsed: number } {
  const [toDecide, setToDecide] = useState(0);
  const [lapsed, setLapsed] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `reload` is the trigger: the counts are asked again when the lists reload.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await adapter.callTool("list_exception_requests", { count_only: true });
        if (!cancelled) {
          setToDecide(res.isError ? 0 : ((res.structuredContent?.waiting as number | undefined) ?? 0));
        }
      } catch {
        if (!cancelled) setToDecide(0);
      }
      try {
        const res = await adapter.callTool("list_lapsed_exceptions", { limit: 1 });
        if (!cancelled) {
          setLapsed(res.isError ? 0 : ((res.structuredContent?.total as number | undefined) ?? 0));
        }
      } catch {
        if (!cancelled) setLapsed(0);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [adapter, reload]);
  return { toDecide, lapsed };
}
