import type { JSX, RefObject } from "react";
import type { Rights } from "../lib/bundle-rights.js";
import type { FolderRow } from "../lib/folder-tree.js";
import { useI18n } from "../lib/i18n.js";
import { Icon } from "../lib/icons.js";
import type { ListDetail } from "../lib/preferences.js";
import type { Context } from "../lib/query.js";
import { Blank } from "../panels/Blank.js";
import { ResultList } from "../panels/ResultList.js";
import { ResultPlace } from "./ResultPlace.js";
import type { ResultLists } from "./use-result-lists.js";

/** The list does not answer the field: see `listWaitingOf`. */
export type ListWaiting = "stale" | "searching" | undefined;

/**
 * Whether the list answers the field: other text typed and not sent
 * (`stale`), or the answer to the text sent still on its way (`searching`).
 * An empty field, a command and the help leave the list as it was, sharp.
 */
export function listWaitingOf(ctx: Context, searching: boolean, q: string, listQ: string): ListWaiting {
  const typed = q.trim();
  if (ctx !== "quarantine" && searching) return "searching";
  return typed !== "" && typed !== "?" && !typed.startsWith("/") && typed !== listQ.trim() ? "stale" : undefined;
}

/**
 * The results page: the whole page is the list. Nothing is open beside it,
 * so no row is marked as the open one. Instead of an empty list it shows
 * its empty state, where the two causes (stack done, or the narrowing hides
 * everything) are worded apart.
 */
export function ResultsPage(props: {
  ctx: Context;
  detail: ListDetail;
  listQ: string;
  lists: ResultLists;
  listWaiting: ListWaiting;
  showEmpty: boolean;
  /** The count of the list: all matches on the server, not the rows loaded. */
  listCount: number;
  unfilteredTotal: number;
  pageHeading: RefObject<HTMLHeadingElement | null>;
  endNote: string | null;
  dismissEndNote: () => void;
  place: (path: string) => string;
  groups: (list: readonly string[]) => string;
  rightsOf: ((file: string) => Rights) | null;
  onShowFolder: (path: string) => void;
  onOpenRoles: () => void;
  /** Every section of each note is listed (`listsWholeNotes`). */
  wholeNotes: boolean;
  /** The folder the list was searched in, "" for everywhere; undefined: not said. */
  folder: string | undefined;
  folders: readonly FolderRow[];
  onFolder: (path: string) => void;
  onChooseFolder: () => void;
  /** The filters in the field (`key:value`), each removable, but the folder said above. */
  tokens: string[];
  onRemoveToken: (token: string) => void;
  withheldImports: number;
  /** «To review» also shows what only others can settle (ADR 0125). */
  reviewAll: boolean;
  onReviewAll: (all: boolean) => void;
  /** A receipt URL shows its one section. */
  receipt: boolean;
  unaddressed: { file: string; title: string; count: number }[];
  onSelect: (file: string, id: string) => void;
  onSelectQuarantine: (key: string) => void;
  onShowAllQuarantine: () => void;
  onClear: () => void;
  onGoAll: () => void;
}): JSX.Element {
  const { t } = useI18n();
  const { ctx, listQ, lists, listWaiting } = props;
  const { found, allRows, rows, similarRows, mixed, showAllMixed, hiddenMixed } = lists;
  const listed = ctx !== "quarantine";
  // The mixed list counts its two blocks apart, in their headings
  // («Wortsuche · 3 von 18»). The list comes whole (at most 100 rows, one
  // page).
  const similarCount = mixed ? found.meaningRows.size : 0;
  const wordsCount = props.listCount - similarCount;
  const thorough = found.offerThorough && !listWaiting ? { thorough: { onSearch: found.searchThoroughly } } : {};

  // Said above the list, not beside the field: there its width came and went
  // with the text and moved the field. The mixed list with hits by meaning
  // counts in its block headings, not here.
  const count = !props.showEmpty && similarCount === 0 ? props.listCount : undefined;
  // Nothing found everywhere: there is no wider place to offer.
  const folder = props.showEmpty && props.folder === "" ? undefined : props.folder;
  const head =
    listQ.trim() && (count !== undefined || folder !== undefined) ? (
      <ResultPlace
        count={count}
        folder={folder}
        folders={props.folders}
        place={props.place}
        onFolder={props.onFolder}
        onShow={props.onShowFolder}
        onChoose={props.onChooseFolder}
      />
    ) : null;
  const whose =
    ctx === "review" && !listWaiting && (props.reviewAll || found.others > 0) ? (
      <ReviewWhose all={props.reviewAll} others={found.others} onAll={props.onReviewAll} />
    ) : null;
  /** The rows are there; the line above them then stands in the list itself. */
  const resultList = !listed || found.rows !== null;

  const list =
    listed && found.unavailable && found.rows === null ? (
      // The directory is not ready yet (Entscheid 32): said, and asked
      // again shortly by the list itself.
      <div className="rlist">
        <div className="empty-list" role="status">
          {t("srv.directory_unavailable")}
        </div>
      </div>
    ) : resultList ? (
      <ResultList
        ctx={ctx}
        detail={props.detail}
        {...(head ? { head } : {})}
        place={props.place}
        groups={props.groups}
        rightsOf={props.rightsOf}
        onShowFolder={props.onShowFolder}
        onOpenRoles={props.onOpenRoles}
        rows={rows}
        quarantine={lists.qrows}
        selected={null}
        onSelect={props.onSelect}
        onSelectQuarantine={props.onSelectQuarantine}
        wholeNotes={props.wholeNotes}
        tokens={props.tokens}
        onRemoveToken={props.onRemoveToken}
        withheld={props.withheldImports}
        {...(whose ? { whose } : {})}
        receipt={props.receipt}
        unaddressed={props.unaddressed}
        {...(found.precedence ? { precedence: found.precedence } : {})}
        {...(mixed
          ? {
              similar: similarRows,
              ...(similarCount > 0 && wordsCount > 0
                ? {
                    blocks: {
                      words: { shown: rows.length, total: wordsCount },
                      similar: { shown: similarRows.length, total: similarCount },
                    },
                  }
                : {}),
              ...(!showAllMixed && found.compact !== undefined && allRows.length > found.compact
                ? { showAll: { ...hiddenMixed, onShow: () => lists.setShowAllMixed(true) } }
                : {}),
            }
          : {})}
        {...(listed && allRows.length < found.total && (!mixed || showAllMixed)
          ? {
              more: {
                remaining: found.total - allRows.length,
                loading: found.loadingMore,
                onMore: found.loadMore,
              },
            }
          : {})}
        behind={listed && found.behind}
        meaningUnavailable={listed && found.meaningUnavailable}
        {...(listed ? thorough : {})}
        {...(listWaiting ? { waiting: listWaiting } : {})}
        onShowAllQuarantine={props.onShowAllQuarantine}
      />
    ) : (
      <div className="rlist">
        <div className="empty-list">{t("app.loading")}</div>
      </div>
    );

  return (
    <div className="workbody results">
      {props.endNote && (
        <p className="endnote" role="status" data-testid="run-end">
          {props.endNote}
          <button
            type="button"
            className="iconbtn"
            aria-label={t("session.dismiss")}
            title={t("session.dismiss")}
            onClick={props.dismissEndNote}
          >
            <Icon name="x" size={12} />
          </button>
        </p>
      )}
      {head && !(resultList && !props.showEmpty) && <div className="rhead">{head}</div>}
      <h1 className="sr-only" tabIndex={-1} ref={props.pageHeading}>
        {t("results.heading", { view: t(`ctx.${ctx}` as "ctx.all") })}
      </h1>
      {props.showEmpty ? (
        <Blank
          ctx={ctx}
          filtered={Boolean(listQ.trim())}
          total={props.unfilteredTotal}
          clear={props.onClear}
          goAll={props.onGoAll}
          {...(whose ? { whose } : {})}
          {...thorough}
        />
      ) : (
        list
      )}
    </div>
  );
}

/**
 * Whose tasks the review list holds, and the way to the others (ADR 0125):
 * without the number a short list would read as «everything is checked».
 */
function ReviewWhose(props: { all: boolean; others: number; onAll: (all: boolean) => void }): JSX.Element {
  const { t } = useI18n();
  return (
    <div className="ctx note" role="status" data-testid="review-whose">
      {props.all ? t("list.reviewAll") : t("list.reviewMine", { count: props.others })}{" "}
      <button type="button" className="linkish" onClick={() => props.onAll(!props.all)}>
        {t(props.all ? "list.reviewShowMine" : "list.reviewShowAll")}
      </button>
    </div>
  );
}
