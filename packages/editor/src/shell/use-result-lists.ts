import { useCallback, useEffect, useMemo, useState } from "react";
import type { Adapter, QuarantineItem } from "../lib/adapter.js";
import type { Row } from "../lib/corpus.js";
import type { Locale } from "../lib/i18n.js";
import { type Context, getFilter, type ParsedQuery, wordHits } from "../lib/query.js";
import { defaultCutoff } from "../lib/review.js";
import { type FoundRows, useFoundRows } from "../lib/use-found-rows.js";

/**
 * The lists of the results page and of the search panel, from the server,
 * one page at a time.
 *
 * The list answers the text sent (`listQ`), ranked by meaning; the search
 * panel shows the literal hits of the text typed (`q`), at every key stroke
 * (docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-d8e30c2).
 * Quarantine is filtered here, from the list loaded with the editor.
 */
export function useResultLists(
  adapter: Adapter,
  opts: {
    ctx: Context;
    q: string;
    listQ: string;
    parsed: ParsedQuery;
    listParsed: ParsedQuery;
    locale: Locale;
    listReload: number;
    listAfterOwnWrite: boolean;
    quarantine: QuarantineItem[];
    /** «To review»: also what only others can settle (ADR 0125). */
    reviewAll: boolean;
    onError: (message: string) => void;
  },
) {
  const { ctx, q, listQ, parsed, listParsed, locale, listReload, listAfterOwnWrite, quarantine, reviewAll, onError } =
    opts;
  const found: FoundRows = useFoundRows(adapter, {
    view: ctx,
    parsed: listParsed,
    cutoff: getFilter(listQ, "confirmed") || defaultCutoff(),
    locale,
    reload: listReload,
    ownWrite: listAfterOwnWrite,
    enabled: ctx !== "quarantine",
    rank: "meaning",
    mine: !reviewAll,
    onError,
  });
  const typedFound = useFoundRows(adapter, {
    view: ctx,
    parsed,
    cutoff: getFilter(q, "confirmed") || defaultCutoff(),
    locale,
    reload: listReload,
    ownWrite: listAfterOwnWrite,
    enabled: ctx !== "quarantine",
    rank: "words",
    mine: !reviewAll,
    onError,
  });
  const typedRows: Row[] = useMemo(() => typedFound.rows ?? [], [typedFound.rows]);
  const allRows: Row[] = useMemo(() => found.rows ?? [], [found.rows]);
  // The mixed list (docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4):
  // the first view, then on request all; hits by words, then by meaning.
  // A new answer shows its first view again.
  const [showAllMixed, setShowAllMixed] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new answer of the list is the trigger (`found.rows` to or from null, `found.compact`, `listQ`): it shows its first view again.
  useEffect(() => setShowAllMixed(false), [found.rows === null, found.compact, listQ]);
  const mixed = found.compact !== undefined && ctx !== "quarantine";
  const { rows, similarRows } = useMemo(() => {
    if (!mixed) return { rows: allRows, similarRows: [] as Row[] };
    const shown = showAllMixed ? allRows : allRows.slice(0, found.compact);
    const byMeaning = (r: Row): boolean => found.meaningRows.has(`${r.file}#${r.id}`);
    return { rows: shown.filter((r) => !byMeaning(r)), similarRows: shown.filter(byMeaning) };
  }, [allRows, mixed, showAllMixed, found.compact, found.meaningRows]);
  /** What «Show all» adds, by words and by meaning (the list comes whole). */
  const hiddenMixed = useMemo(() => {
    const hidden = mixed ? allRows.slice(found.compact) : [];
    const similar = hidden.filter((r) => found.meaningRows.has(`${r.file}#${r.id}`)).length;
    return { words: hidden.length - similar, similar };
  }, [allRows, mixed, found.compact, found.meaningRows]);
  const quarantineOf = useCallback(
    (query: ParsedQuery) => {
      let list = quarantine;
      const since = query.filters.arrived?.[0];
      if (since) {
        list = list.filter((x) => (x.quarantined_at ?? "") >= since);
      }
      if (query.terms.length) {
        list = list.filter((x) => {
          const matchable = { id: x.section_id, title: x.title, body: x.body };
          return query.terms.every((w) => wordHits(matchable, w));
        });
      }
      return list;
    },
    [quarantine],
  );
  const qrows = useMemo(() => quarantineOf(listParsed), [quarantineOf, listParsed]);
  const typedQrows = useMemo(() => quarantineOf(parsed), [quarantineOf, parsed]);
  return {
    found,
    allRows,
    rows,
    similarRows,
    typedRows,
    mixed,
    showAllMixed,
    setShowAllMixed,
    hiddenMixed,
    qrows,
    typedQrows,
  };
}

export type ResultLists = ReturnType<typeof useResultLists>;
