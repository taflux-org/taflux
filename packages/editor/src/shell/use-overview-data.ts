import { useMemo } from "react";
import type { Adapter } from "../lib/adapter.js";
import { overviewRows } from "../lib/folder-tree.js";
import { MY_AREA } from "../lib/query.js";
import { useEdgeProposalCount } from "../lib/use-edge-proposal-count.js";
import { useEdgeSuggestions } from "../lib/use-edge-suggestions.js";
import { useExceptionCounts } from "../lib/use-exception-counts.js";
import { useOverview } from "../lib/use-overview.js";

/**
 * What the start page counts and the search field offers, from the server:
 * the folder tree, the kinds, the waiting stacks, the notes with text
 * written outside taflux and the sections confirmed last.
 */
export function useOverviewData(
  adapter: Adapter,
  opts: {
    listReload: number;
    listAfterOwnWrite: boolean;
    reviewSince: string;
    /** The path of «My area»; null without one, undefined until known (ADR 0078). */
    myArea: string | null | undefined;
    onError: (message: string) => void;
  },
) {
  const { listReload, listAfterOwnWrite, reviewSince, myArea, onError } = opts;
  const overview = useOverview(adapter, {
    reload: listReload,
    ownWrite: listAfterOwnWrite,
    since: reviewSince,
    onError,
  });
  // The own area's folder carries the IdP's id (ADR 0078): offered as
  // `@mine`, the folders inside it not at all.
  const folders = useMemo(
    () =>
      overviewRows(overview?.folders ?? [], overview?.bundles ?? []).flatMap((f) =>
        typeof myArea !== "string"
          ? [f]
          : f.path === myArea
            ? [{ ...f, path: MY_AREA }]
            : f.path.startsWith(`${myArea}/`)
              ? []
              : [f],
      ),
    [overview, myArea],
  );
  const edgeProposals = useEdgeProposalCount(adapter, listReload);
  const suggestions = useEdgeSuggestions(adapter, listReload);
  const exceptionCounts = useExceptionCounts(adapter, listReload);
  // Text written outside taflux needs the same human decision as quarantine, so
  // it is counted and listed there.
  const foreignFiles = overview?.unaddressed ?? [];
  return {
    overview,
    folders,
    kinds: overview?.kinds ?? [],
    /** What this person can settle (ADR 0125). */
    pendingReview: overview?.review.waiting ?? 0,
    withheldImports: overview?.review.withheld_imports ?? 0,
    inboxCount: overview?.review.inbox ?? 0,
    edgeProposals,
    suggestions,
    exceptionCounts,
    foreignFiles,
    foreignCount: foreignFiles.reduce((n, f) => n + f.count, 0),
    /** The three sections confirmed last (start page). */
    recentReviewed: overview?.recent ?? [],
  };
}

export type OverviewData = ReturnType<typeof useOverviewData>;
