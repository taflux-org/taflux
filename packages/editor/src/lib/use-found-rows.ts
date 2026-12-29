import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { type Adapter, errorReason } from "./adapter.js";
import type { PrecedenceBrief, Row } from "./corpus.js";
import { loadSearchCacheMinutes } from "./preferences.js";
import { type Context, MY_AREA, type ParsedQuery } from "./query.js";
import { cachedSearch, clearSearchCache, keepSearch } from "./search-cache.js";

/**
 * The result list and the review list from the server (Teil C, Schritt 10,
 * Stufe 2): `find_sections`, one page of 100 rows at a time
 * (Entscheid 31), the total from the server.
 *
 * The server answers the query from its directory; a test holds its
 * answer equal to the reference in the browser (`rowsOf`, `reviewRows`,
 * `applyQuery`) on the demo (test/find-sections.integration.test.ts).
 *
 * - A new query starts again at the first page. An answer to an older
 *   query that arrives late is dropped, so typing fast never shows the
 *   rows of a word already changed.
 * - With `rank: "meaning"` and words (views all and current) the rows come
 *   ranked by meaning, in one answer; until it is there, `searching` says
 *   so and the previous rows stay. Such answers are kept for a while
 *   (search-cache.ts: where, how long, when dropped).
 * - «Load more» adds the next page.
 * - The directory not ready yet (`directory_unavailable`, Entscheid 32):
 *   the list says so and asks again every five seconds.
 * - After one of the person's own writes the next answer waits for that
 *   write (`fresh`, at most five seconds, §6 Frage 6), so the lists show
 *   it; `behind` says when the wait ran out.
 */

export const PAGE_SIZE = 100;
const RETRY_MS = 5000;

export interface FoundRows {
  /** null until the first answer. */
  rows: Row[] | null;
  /**
   * The rows answer the query as it stands now. While a new query is on
   * its way the previous rows stay shown (no flicker while typing), but
   * nothing may act on them as if they were its answer: «one hit opens
   * it» would open the hit of the previous query.
   */
  current: boolean;
  /** Rows matching, over all pages (from the server). */
  total: number;
  /** Rows of this view without any word or filter. */
  unfilteredTotal: number;
  /**
   * The review list with `mine`: how many more match and wait for someone
   * else (ADR 0125). 0 in every other list.
   */
  others: number;
  precedence: Map<string, PrecedenceBrief>;
  /** The directory has not read the newest changes yet. */
  behind: boolean;
  /** The directory is not ready; asked again shortly. */
  unavailable: boolean;
  /** The rows are ranked by meaning (with words, views all and current). */
  rankedByMeaning: boolean;
  /** Ranking by meaning was asked for and could not run: literal rows. */
  meaningUnavailable: boolean;
  /**
   * Ranked by meaning with filters, and the search by meaning did not
   * compare every section the filters let through (ADR 0072): the list asks
   * «Ist das Gesuchte nicht dabei?» and offers `searchThoroughly`.
   */
  meaningIncomplete: boolean;
  /**
   * Whether the list offers «Gründlicher suchen» (ADR 0072): the search by
   * meaning may be incomplete, or a search with filters found nothing to
   * show. Off once the query was searched thoroughly.
   */
  offerThorough: boolean;
  /** The same query again, comparing every section the filters let through. */
  searchThoroughly: () => void;
  /**
   * An answer ranked by meaning is on its way: the rows shown are still
   * those of the previous query.
   */
  searching: boolean;
  /**
   * The mixed list (docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4):
   * the rows that came by meaning only (`file#id`), and how many rows of
   * the list make its first view. `compact` is absent for any other list.
   */
  meaningRows: ReadonlySet<string>;
  compact?: number;
  loadingMore: boolean;
  loadMore: () => void;
}

interface Page {
  rows: Row[];
  total: number;
  others?: number;
  precedence: Record<string, PrecedenceBrief>;
  behind?: boolean;
  ranked_by_meaning?: boolean;
  meaning_unavailable?: boolean;
  meaning_incomplete?: boolean;
  meaning_rows?: string[];
  compact?: number;
}

export function useFoundRows(
  adapter: Adapter,
  opts: {
    view: Context;
    parsed: ParsedQuery;
    /** The review view's cut-off (`yyyy-mm-dd`). */
    cutoff: string;
    locale: string;
    /** Changes after every write and every reload: ask again. */
    reload: number;
    /** The last change of `reload` came from the person's own write. */
    ownWrite: boolean;
    /** Off in the quarantine view, which has its own list. */
    enabled: boolean;
    /**
     * `meaning`: with words, in the views all and current, the rows come
     * ranked by meaning, in one answer. `words`: literal, as typed (the
     * search panel).
     */
    rank: "meaning" | "words";
    /** The review view: only what the person can settle (ADR 0125). */
    mine: boolean;
    onError: (message: string) => void;
  },
): FoundRows {
  const { view, parsed, cutoff, locale, reload, ownWrite, enabled, rank, mine: onlyMine, onError } = opts;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [total, setTotal] = useState(0);
  const [unfilteredTotal, setUnfilteredTotal] = useState(0);
  const [others, setOthers] = useState(0);
  const [precedence, setPrecedence] = useState<Map<string, PrecedenceBrief>>(new Map());
  const [behind, setBehind] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [retry, setRetry] = useState(0);
  const [rankedByMeaning, setRankedByMeaning] = useState(false);
  const [meaningUnavailable, setMeaningUnavailable] = useState(false);
  const [meaningIncomplete, setMeaningIncomplete] = useState(false);
  const [emptyNarrowed, setEmptyNarrowed] = useState(false);
  const [meaningRows, setMeaningRows] = useState<ReadonlySet<string>>(new Set());
  const [compact, setCompact] = useState<number | undefined>(undefined);
  const [answered, setAnswered] = useState<string | null>(null);
  const seq = useRef(0);
  /** The `reload` the kept answers belong to (search-cache.ts). */
  const cachedAt = useRef(reload);

  const filters = JSON.stringify(parsed.filters);
  const words = JSON.stringify(parsed.terms);
  const reviewArgs = useMemo(
    () => (view === "review" ? { since: `${cutoff}T00:00:00Z`, ...(onlyMine ? { mine: true } : {}) } : {}),
    [view, cutoff, onlyMine],
  );
  const args = useCallback(
    (offset: number, extra: Record<string, unknown> = {}) => ({
      words: JSON.parse(words) as string[],
      filters: ownArea(view, JSON.parse(filters) as ParsedQuery["filters"]),
      // «My area» is «All notes» in the own area (ADR 0078).
      view: view === "mine" ? "all" : view,
      offset,
      limit: PAGE_SIZE,
      locale,
      ...reviewArgs,
      ...extra,
    }),
    [words, filters, view, locale, reviewArgs],
  );

  const byMeaning = rank === "meaning" && words !== "[]" && (view === "all" || view === "current" || view === "mine");
  const baseKey = JSON.stringify([view, words, filters, reviewArgs, cutoff, locale, byMeaning]);
  // «Gründlicher suchen» holds for the query it was asked for only: a new
  // word or filter searches the usual way again. Kept as the query it
  // belongs to, so no effect has to reset it (which would ask twice).
  const [thoroughFor, setThoroughFor] = useState<string | null>(null);
  const thorough = byMeaning && thoroughFor === baseKey;
  const queryKey = thorough ? `${baseKey}|thorough` : baseKey;
  const ask = useCallback(
    async (a: Record<string, unknown>): Promise<Page | "unavailable" | "failed"> => {
      try {
        const res = await adapter.callTool("find_sections", a);
        if (res.isError) {
          return errorReason(res) === "directory_unavailable" ? "unavailable" : "failed";
        }
        return res.structuredContent as unknown as Page;
      } catch {
        return "failed";
      }
    },
    [adapter],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: `ownWrite` and `onError` change with `reload` or not at all; `retry` is the trigger after an unavailable directory.
  useEffect(() => {
    if (!enabled) return;
    const mine = ++seq.current;
    let timer: number | undefined;
    if (cachedAt.current !== reload) {
      // A write or a reload: what was kept may be out of date.
      clearSearchCache(adapter);
      cachedAt.current = reload;
    }
    const maxAgeMs = loadSearchCacheMinutes() * 60_000;
    const show = (page: Page, bare: number): void => {
      setRows(page.rows);
      setAnswered(queryKey);
      setTotal(page.total);
      setOthers(page.others ?? 0);
      setPrecedence(new Map(Object.entries(page.precedence ?? {})));
      setBehind(page.behind === true);
      setUnfilteredTotal(bare);
      setRankedByMeaning(page.ranked_by_meaning === true);
      setMeaningUnavailable(byMeaning && page.meaning_unavailable === true);
      setMeaningIncomplete(byMeaning && page.meaning_incomplete === true);
      // A search with filters that shows nothing: the person may still want
      // the nearest sections in the filter, below the bound for hits by
      // meaning (ADR 0072).
      setEmptyNarrowed(byMeaning && filters !== "{}" && page.ranked_by_meaning === true && page.total === 0);
      setMeaningRows(new Set(page.meaning_rows ?? []));
      setCompact(page.compact);
    };
    const kept = byMeaning ? cachedSearch<{ page: Page; bare: number }>(adapter, queryKey, maxAgeMs) : undefined;
    if (kept) {
      show(kept.page, kept.bare);
      return;
    }
    void (async () => {
      const hasQuery = words !== "[]" || filters !== "{}";
      const extra: Record<string, unknown> = {
        ...(ownWrite ? { fresh: true } : {}),
        ...(byMeaning ? { ranking: "meaning" } : {}),
        ...(thorough ? { thorough: true } : {}),
      };
      const [page, bare] = await Promise.all([
        ask(args(0, extra)),
        hasQuery ? ask({ view, limit: 1, locale, ...reviewArgs }) : null,
      ]);
      if (mine !== seq.current) return;
      if (page === "unavailable") {
        setUnavailable(true);
        timer = window.setTimeout(() => setRetry((n) => n + 1), RETRY_MS);
        return;
      }
      setUnavailable(false);
      if (page === "failed") {
        setRows([]);
        setAnswered(queryKey);
        setTotal(0);
        setOthers(0);
        setRankedByMeaning(false);
        setMeaningUnavailable(false);
        setMeaningIncomplete(false);
        setEmptyNarrowed(false);
        setMeaningRows(new Set());
        setCompact(undefined);
        onError("could not read the list");
        return;
      }
      const bareTotal = bare && typeof bare === "object" ? bare.total : page.total;
      show(page, bareTotal);
      // Only a ranked answer is kept: a literal one is quick to ask again,
      // and one that fell back to literal rows should be tried again.
      if (byMeaning && page.ranked_by_meaning) {
        keepSearch(adapter, queryKey, { page, bare: bareTotal }, maxAgeMs);
      }
    })();
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
    };
    // `parsed` is read through `args` (`words` and `filters` stand for it,
    // as text, so a new object with the same content asks nothing new).
    // `ownWrite` and `onError` change with `reload` or not at all.
  }, [
    enabled,
    adapter,
    args,
    ask,
    reload,
    retry,
    words,
    filters,
    view,
    locale,
    reviewArgs,
    queryKey,
    byMeaning,
    thorough,
  ]);

  const loadMore = useCallback(() => {
    if (!rows || rows.length >= total || loadingMore) return;
    const mine = seq.current;
    setLoadingMore(true);
    void (async () => {
      const page = await ask(
        args(rows.length, {
          ...(rankedByMeaning ? { ranking: "meaning" } : {}),
          ...(thorough ? { thorough: true } : {}),
        }),
      );
      if (mine !== seq.current) return;
      setLoadingMore(false);
      if (typeof page !== "object") {
        onError("could not read the list");
        return;
      }
      setRows((prev) => [...(prev ?? []), ...page.rows]);
      setTotal(page.total);
      const meaning = page.meaning_rows;
      if (meaning?.length) {
        setMeaningRows((prev) => new Set([...prev, ...meaning]));
      }
      setPrecedence((prev) => {
        const next = new Map(prev);
        for (const [k, v] of Object.entries(page.precedence ?? {})) next.set(k, v);
        return next;
      });
    })();
  }, [rows, total, loadingMore, ask, args, onError, rankedByMeaning, thorough]);

  const searchThoroughly = useCallback(() => setThoroughFor(baseKey), [baseKey]);

  return {
    rows,
    current: answered === queryKey,
    total,
    unfilteredTotal,
    others,
    precedence,
    behind,
    unavailable,
    rankedByMeaning,
    meaningUnavailable,
    meaningIncomplete: meaningIncomplete && !thorough,
    offerThorough: (meaningIncomplete || emptyNarrowed) && !thorough,
    searchThoroughly,
    searching: enabled && byMeaning && answered !== queryKey,
    meaningRows,
    ...(compact !== undefined ? { compact } : {}),
    loadingMore,
    loadMore,
  };
}

/** In «My area», the folder filter `@mine` the server resolves (ADR 0078). */
function ownArea(view: Context, filters: ParsedQuery["filters"]): ParsedQuery["filters"] {
  if (view !== "mine") return filters;
  return { ...filters, folder: [MY_AREA] };
}
