import type { JSX, ReactNode } from "react";
import { useI18n } from "../lib/i18n.js";
import type { Context } from "../lib/query.js";

/**
 * The empty state of the results page.
 *
 * An empty list has two causes: the stack is done, or the filter hides
 * everything. They are worded differently, so a filtered-out stack never reads
 * as "everything confirmed".
 *
 * Until milestone 4d this was also the overview beside the list when nothing
 * was open («Nothing opened yet. On the left is …», with the last reviewed
 * sections). The results page now has the whole width, nothing sits beside
 * it, and the last reviewed sections are on the start page; so only the
 * empty state is left.
 */
export function Blank(props: {
  ctx: Context;
  filtered: boolean;
  total: number;
  clear: () => void;
  goAll: () => void;
  /** «To review»: what waits for others (ResultsPage). */
  whose?: ReactNode;
  /**
   * «Gründlicher suchen» (ADR 0072): the search by meaning did not compare
   * every section the filters let through, or found nothing in them above
   * the bound. Offered here too: an empty list is where the sought is most
   * likely missing, and the list with its own offer is not shown.
   */
  thorough?: { onSearch: () => void };
}): JSX.Element {
  const { t } = useI18n();
  const ctxLabel = t(`ctx.${props.ctx}` as "ctx.all");

  let title: string;
  let sub: string;
  if (props.filtered) {
    title = t("blank.filtered", { view: ctxLabel });
    sub = t("blank.filteredSub", { count: props.total });
  } else {
    const [titleKey, subKey] = EMPTY_TEXT[props.ctx];
    title = t(titleKey);
    // «Everything is confirmed» would be wrong while others have work left.
    sub = props.whose ? t("blank.reviewMineSub") : t(subKey);
  }

  return (
    <div className="detail" data-testid="results-empty">
      <div className="blank">
        <h2>{title}</h2>
        <p>{sub}</p>
        {props.whose}
        {props.thorough && (
          <p className="thorough-q" role="status">
            {t("list.thoroughAsk")}
          </p>
        )}
        {(props.thorough || props.filtered || props.ctx !== "all") && (
          <div className="runrow">
            {/* The main button when offered: the person searched for
                something, and this is the way to it; removing the filter
                comes second. */}
            {props.thorough && (
              <button type="button" className="btn btn-primary" onClick={props.thorough.onSearch}>
                {t("list.thoroughSearch")}
              </button>
            )}
            {props.filtered && (
              <button type="button" className="btn btn-secondary" onClick={props.clear}>
                {t("blank.clear")}
              </button>
            )}
            {props.ctx !== "all" && (
              <button type="button" className="btn btn-secondary" onClick={props.goAll}>
                {t("list.searchAll")}
              </button>
            )}
          </div>
        )}
        <p className="hintline">
          {t("blank.hintA")}
          <kbd>⌘K</kbd>
          {t("blank.hintB")}
        </p>
      </div>
    </div>
  );
}

type EmptyTextKey =
  "blank.review" | "blank.reviewSub" | "blank.quar" | "blank.quarSub" | "blank.none" | "blank.noneSub";

const EMPTY_TEXT: Record<Context, [title: EmptyTextKey, sub: EmptyTextKey]> = {
  all: ["blank.none", "blank.noneSub"],
  current: ["blank.none", "blank.noneSub"],
  review: ["blank.review", "blank.reviewSub"],
  quarantine: ["blank.quar", "blank.quarSub"],
  mine: ["blank.none", "blank.noneSub"],
};
