import { Fragment, type JSX, useEffect, useRef, useState } from "react";

import type { QuarantineItem } from "../lib/adapter.js";
import type { Rights } from "../lib/bundle-rights.js";
import { groupByNote, indentLevels, noteName, type PrecedenceBrief, type Row } from "../lib/corpus.js";
import { useI18n } from "../lib/i18n.js";
import { Icon } from "../lib/icons.js";
import type { Context } from "../lib/query.js";
import { NotePath } from "../lib/ui/NotePath.js";
import { AccessButton } from "./AccessButton.js";

/**
 * The result list: sections grouped by document, indented by visible
 * ancestors (`indentLevels`).
 *
 * - The group head names the document once: its title (or file name), where
 *   it lies, and who may read it.
 * - Each row has a title, one subline and at most one marker. The marker only
 *   appears when something is off: a contradiction, not current, or not
 *   confirmed, in that order.
 * - In the review view the subline is the review category (E-UX2).
 * - Under a row, one short line per kind of precedence: an exception, an
 *   open contradiction, a more precise rule, and how many more lie where the
 *   person may not read. Whoever
 *   finds the general rule learns here that it is not the last word.
 */
/** Rows a block of the mixed list shows, and rows it has in all. */
export interface BlockCount {
  shown: number;
  total: number;
}

export interface ResultListProps {
  ctx: Context;
  /** How a folder or file is shown: the own area as «My area» (ADR 0078). */
  place?: (path: string) => string;
  /** How groups are named (`useAreaDisplay`). */
  groups?: (list: readonly string[]) => string;
  /** Bundle and roles of a file; null until the list of bundles is here. */
  rightsOf?: ((file: string) => Rights) | null;
  /** Shows a bundle or folder in the explorer. */
  onShowFolder?: (path: string) => void;
  onOpenRoles?: () => void;
  rows: Row[];
  quarantine: QuarantineItem[];
  /** `file#id` of the open row. */
  selected: string | null;
  onSelect: (file: string, sectionId: string) => void;
  onSelectQuarantine: (key: string) => void;
  /** Words typed: the subline then shows a text excerpt. */
  hasTerms: boolean;
  /** Active `key:value` tokens, each removable. */
  tokens: string[];
  onRemoveToken: (token: string) => void;
  withheld: number;
  /** Set when the view is scoped to one receipt token. */
  receipt: boolean;
  onShowAllQuarantine: () => void;
  /**
   * Quarantine view only: files with text written past taflux (no stored id).
   * Not quarantined yet, but waiting for the same decision.
   */
  unaddressed?: { file: string; title: string; count: number }[];
  /** Per section id: the lines on precedence (`precedenceBriefs`). */
  precedence?: Map<string, PrecedenceBrief>;
  /**
   * More rows than shown (Schritt 10, Entscheid 31: 100 per page): a button
   * under the list loads the next page. Absent when every row is shown.
   */
  more?: { remaining: number; loading: boolean; onMore: () => void };
  /**
   * The mixed list (docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4):
   * `rows` are the hits of the word search; these come from the search by
   * meaning only and stand under their own heading («Bedeutungssuche»).
   * Absent for any other list.
   */
  similar?: Row[];
  /**
   * The mixed list with both blocks: each gets a heading that stays on top
   * while its rows scroll by, with how many rows it shows of how many there
   * are («Wortsuche · 3 von 18»). Absent when only one kind came.
   */
  blocks?: { words: BlockCount; similar: BlockCount };
  /**
   * The mixed list shows its first view: a button shows the rest. It counts
   * the hidden hits by words and by meaning apart, so it reads as the button
   * for both blocks, not only for the one it stands under.
   */
  showAll?: { words: number; similar: number; onShow: () => void };
  /** The server has not read the newest changes yet (§6 Frage 6). */
  behind?: boolean;
  /** Ranking by meaning could not run: the rows are the literal ones. */
  meaningUnavailable?: boolean;
  /**
   * The search by meaning did not compare every section the filters let
   * through (ADR 0072): asks whether the sought is missing, with a button
   * that searches again comparing every one.
   */
  thorough?: { onSearch: () => void };
  /**
   * The rows do not answer what the field holds now: `stale` while other
   * text is typed and not yet sent, `searching` while the answer to a
   * search sent is on its way. Both blur the list and take it out of reach;
   * `searching` also shows a spinner
   * (docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-341cf45).
   */
  waiting?: "stale" | "searching";
}

export function unaddressedKey(file: string): string {
  return `unaddr:${file}`;
}

export function quarantineKey(q: QuarantineItem): string {
  return `${q.file}#${q.section_id}`;
}

export function ResultList(props: ResultListProps): JSX.Element {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const rowsBox = useRef<HTMLDivElement>(null);
  // Where the reader is in the mixed list: the toolbar offers the way to the
  // other block only («↓ Bedeutungssuche» in the first, «↑ Wortsuche» in the
  // second); the counts stand in the block headings.
  const [inSimilar, setInSimilar] = useState(false);
  const blocks = props.ctx !== "quarantine" ? props.blocks : undefined;
  const onRowsScroll = (): void => {
    const rows = rowsBox.current;
    const similar = rows?.querySelector("#rblock-similar");
    // In the second block once its heading reaches the top of the list.
    const top = rows && similar ? similar.getBoundingClientRect().top - rows.getBoundingClientRect().top : Infinity;
    setInSimilar(top < 40);
  };
  useEffect(() => {
    if (!blocks) setInSimilar(false);
  }, [blocks]);
  /** A block the first view leaves out is shown first, then reached. */
  const jumpTo = (block: "words" | "similar"): void => {
    const go = (): boolean => {
      const el = rowsBox.current?.querySelector(`#rblock-${block}`);
      el?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      return Boolean(el);
    };
    if (!go() && props.showAll) {
      props.showAll.onShow();
      window.setTimeout(go, 0);
    }
  };
  const showAllLabel = props.showAll
    ? t("list.showAll", {
        parts: [
          ...(props.showAll.words > 0 ? [t("list.moreWords", { count: props.showAll.words })] : []),
          ...(props.showAll.similar > 0 ? [t("list.moreSimilar", { count: props.showAll.similar })] : []),
        ].join(" · "),
      })
    : "";
  // Blurred rows can be neither clicked nor reached by Tab nor read out:
  // `inert` on every part but the spinner (React 18 knows no `inert` prop).
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    for (const child of Array.from(el.children)) {
      if (child.classList.contains("searching")) continue;
      if (props.waiting) child.setAttribute("inert", "");
      else child.removeAttribute("inert");
    }
  });

  return (
    <div
      ref={box}
      className={`rlist${props.waiting ? " waiting" : ""}`}
      aria-busy={props.waiting === "searching" ? true : undefined}
    >
      {props.waiting === "searching" && (
        <div className="searching" role="status" data-testid="searching">
          <span className="spinner" aria-hidden="true" />
          {t("list.searchingMeaning")}
        </div>
      )}
      {(props.tokens.length > 0 || blocks || props.showAll) && (
        <div className="ctx rtools">
          {props.tokens.map((tk) => (
            <span key={tk} className="tok">
              {tk}
              <button
                type="button"
                aria-label={t("list.removeFilter")}
                title={t("list.removeFilter")}
                onClick={() => props.onRemoveToken(tk)}
              >
                ×
              </button>
            </span>
          ))}
          {(blocks || props.showAll) && (
            <span className="rnav">
              {blocks && (
                <button type="button" className="linkish" onClick={() => jumpTo(inSimilar ? "words" : "similar")}>
                  <span aria-hidden="true">{inSimilar ? "↑ " : "↓ "}</span>
                  {inSimilar ? t("list.wordsHeading") : t("list.similarHeading")}
                </button>
              )}
              {blocks && props.showAll && <span aria-hidden="true">·</span>}
              {props.showAll && (
                <button type="button" className="linkish" onClick={props.showAll.onShow}>
                  {showAllLabel}
                </button>
              )}
            </span>
          )}
        </div>
      )}
      {props.ctx === "review" && props.withheld > 0 && (
        <div className="ctx note">{t("list.withheld", { count: props.withheld })}</div>
      )}
      {props.ctx === "quarantine" && props.receipt && (
        <div className="ctx note">
          {t("list.receipt")}{" "}
          <button type="button" className="linkish" onClick={props.onShowAllQuarantine}>
            {t("list.receiptAll")}
          </button>
        </div>
      )}
      {props.behind && (
        <div className="ctx note" role="status">
          {t("list.behind")}
        </div>
      )}
      {props.meaningUnavailable && (
        <div className="ctx note" role="status">
          {t("list.meaningUnavailable")}
        </div>
      )}
      {props.thorough && (
        <div className="thorough-box" role="status">
          <span>{t("list.thoroughAsk")}</span>
          <button type="button" className="btn btn-primary" onClick={props.thorough.onSearch}>
            {t("list.thoroughSearch")}
          </button>
        </div>
      )}
      <div className="rows" ref={rowsBox} onScroll={blocks ? onRowsScroll : undefined}>
        {props.ctx === "quarantine" ? (
          <QuarantineRows {...props} />
        ) : props.similar ? (
          <>
            {/* The mixed list: nothing by words is no empty list as long as
                something came by meaning. The blocks are sections, so each
                heading sticks only while its own rows pass. */}
            {(props.rows.length > 0 || props.similar.length === 0) && (
              <section className="rblock" id="rblock-words">
                {blocks && <BlockHeading label={t("list.wordsHeading")} count={blocks.words} />}
                <SectionRows {...props} />
              </section>
            )}
            {props.similar.length > 0 && (
              <section className="rblock" id="rblock-similar">
                <BlockHeading
                  label={t("list.similarHeading")}
                  count={
                    blocks?.similar ?? {
                      shown: props.similar.length,
                      total: props.similar.length,
                    }
                  }
                />
                <SectionRows {...props} rows={props.similar} />
              </section>
            )}
            {props.showAll && (
              <button type="button" className="loadmore" onClick={props.showAll.onShow}>
                {showAllLabel}
              </button>
            )}
          </>
        ) : (
          <SectionRows {...props} />
        )}
        {props.more && (
          <button type="button" className="loadmore" disabled={props.more.loading} onClick={props.more.onMore}>
            {props.more.loading ? t("list.loadingMore") : t("list.loadMore", { count: props.more.remaining })}
          </button>
        )}
      </div>
    </div>
  );
}

function QuarantineRows(props: ResultListProps): JSX.Element {
  const { t, formatDate } = useI18n();
  const unaddressed = props.unaddressed ?? [];
  const rowClass = (key: string): string => `rrow${props.selected === key ? " on" : ""}`;
  const source = (x: QuarantineItem): string =>
    x.quarantined_by === "outside-write-path"
      ? t("quar.outsideBy")
      : `${t("mark.blindBy")} ${x.quarantined_by ?? t("quar.unknownSource")}`;

  return (
    <>
      {unaddressed.map((u) => (
        <button
          type="button"
          key={unaddressedKey(u.file)}
          className={rowClass(unaddressedKey(u.file))}
          onClick={() => props.onSelectQuarantine(unaddressedKey(u.file))}
        >
          <span className="rowhead">
            <h4>{u.title}</h4>
            <span className="marker flag">{t("un.mark")}</span>
          </span>
          <span className="s">
            {t("un.row", { count: u.count })} · {u.file}
          </span>
        </button>
      ))}
      {props.quarantine.length === 0 && unaddressed.length === 0 && (
        <div className="empty-list">{t("list.emptyQuar")}</div>
      )}
      {props.quarantine.map((x) => (
        <button
          type="button"
          key={quarantineKey(x)}
          className={rowClass(quarantineKey(x))}
          onClick={() => props.onSelectQuarantine(quarantineKey(x))}
        >
          <span className="rowhead">
            {/* A proposal (Schritt 9): its own heading says nothing; the
                section it is for does. */}
            <h4>{x.proposal_for ? t("quar.proposalTitle", { target: x.proposal_for }) : x.title}</h4>
            <span className="marker flag">{t("mark.noIndex")}</span>
          </span>
          <span className="s">
            {source(x)}
            {x.quarantined_at ? ` · ${formatDate(x.quarantined_at)}` : ""}
          </span>
        </button>
      ))}
    </>
  );
}

/** «Wortsuche · 3 von 18»; once every row shows, «Wortsuche · 18». */
function BlockHeading(props: { label: string; count: BlockCount }): JSX.Element {
  const { t } = useI18n();
  const { shown, total } = props.count;
  return (
    <h3 className="rblock-h">
      {props.label}
      <span className="rblock-n">
        {" · "}
        {shown < total ? t("list.blockShown", { shown, total }) : total}
      </span>
    </h3>
  );
}

function SectionRows(props: ResultListProps): JSX.Element {
  const { t, valueLabel } = useI18n();
  const place = props.place ?? ((p: string) => p);

  if (props.rows.length === 0) {
    return <div className="empty-list">{t("list.empty")}</div>;
  }

  /**
   * At most one marker, in order of importance: quarantine, contradiction,
   * validity, trust, exception.
   */
  const markerOf = (row: Row): { warn: boolean; text: string } | null => {
    // Blind-written and in no index: before anything else, it waits for a
    // person (it showed as «open» like any other text).
    if (row.state.quarantine) return { warn: true, text: t("ctx.quarantine") };
    // Worked out over the whole corpus (`rowsOf`): the edge is stored only
    // at its owner, and either end is contradicted.
    if (row.contradicted) return { warn: true, text: t("mark.contra") };
    if (row.state.validity !== "current") {
      return { warn: false, text: valueLabel("validity", row.state.validity) };
    }
    if (props.ctx !== "review" && row.derived.trust !== "confirmed") {
      return { warn: false, text: valueLabel("reviewed", row.derived.trust) };
    }
    // Last and calm: a decided exception is information, not a problem.
    if (row.exception) return { warn: false, text: t("mark.exception") };
    return null;
  };

  const sublineOf = (row: Row): string => {
    if (props.ctx === "review" && row.category) {
      return t(`cat.${row.category}` as "cat.never");
    }
    return props.hasTerms ? excerpt(row.body) : "";
  };

  return (
    <>
      {groupByNote(props.rows).map((g) => {
        const levels = indentLevels(g.rows);
        const rights = props.rightsOf?.(g.file) ?? null;
        const name = noteName({ file: g.file, noteTitle: g.title, ...(g.untitled ? { noteUntitled: true } : {}) });
        return (
          <div key={g.file} className="grpwrap">
            {/* Buttons side by side, not one around the line: a button may not
                hold another, and the parts of the path are ways of their own. */}
            <div className="grp">
              <button
                type="button"
                className="grp-t"
                // biome-ignore lint/style/noNonNullAssertion: a group is made for a file with at least one row.
                onClick={() => props.onSelect(g.file, g.rows[0]!.id)}
                title={place(g.file)}
              >
                <Icon name="note" size={13} />
                {/* Without a title of its own the file's name, as in a file
                    manager: it claims no title and tells the notes apart. */}
                <b className={g.untitled ? "file" : undefined}>{name}</b>
              </button>
              <NotePath file={g.file} bundle={rights?.bundle} place={place} onShow={props.onShowFolder} />
              <AccessButton
                rights={rights}
                groups={props.groups ?? ((list) => list.join(", "))}
                place={place}
                onOpenRoles={props.onOpenRoles}
              />
            </div>
            {g.rows.map((row, i) => {
              const marker = markerOf(row);
              const subline = sublineOf(row);
              const key = `${row.file}#${row.id}`;
              const levelClass = levels[i] ? ` lv${levels[i]}` : "";
              const selectedClass = props.selected === key ? " on" : "";
              const brief = props.precedence?.get(row.id);
              return (
                <Fragment key={key}>
                  <button
                    type="button"
                    id={`row-${row.id}`}
                    className={`rrow${levelClass}${selectedClass}`}
                    onClick={() => props.onSelect(row.file, row.id)}
                  >
                    <span className="rowhead">
                      <h4>{row.title}</h4>
                      {marker && <span className={`marker${marker.warn ? " flag" : ""}`}>{marker.text}</span>}
                    </span>
                    {subline && <span className="s">{subline}</span>}
                  </button>
                  {brief && (
                    // Beside the row, not inside it: the titles are buttons
                    // of their own, and a button may not hold another.
                    <PrecedenceNote brief={brief} levelClass={levelClass} onSelect={props.onSelect} />
                  )}
                </Fragment>
              );
            })}
          </div>
        );
      })}
    </>
  );
}

const PRECEDENCE_LABEL = {
  has_exception: "prec.hasException",
  contradicts: "prec.contradicts",
  contradicted_locally: "prec.contradictedLocally",
  exception_to: "prec.exceptionTo",
  exception_requested: "prec.exceptionRequested",
  exception_lapsed: "prec.exceptionLapsed",
  exception_rejected: "prec.exceptionRejected",
  refined_by: "prec.refinedBy",
  refines: "prec.refines",
  parallel: "prec.parallel",
} as const;

/**
 * The lines under a row: at most one per kind, the first other side by
 * title (a click opens it), the rest as «+n more». Edges to sections the
 * person may not read are not named here (ADR 0037): the open note says so.
 */
function PrecedenceNote(props: {
  brief: PrecedenceBrief;
  levelClass: string;
  onSelect: (file: string, sectionId: string) => void;
}): JSX.Element {
  const { t } = useI18n();
  return (
    <div className={`prec${props.levelClass}`}>
      {props.brief.lines.map((line) => {
        // biome-ignore lint/style/noNonNullAssertion: a precedence line is made for at least one other section.
        const first = line.others[0]!;
        const more = line.others.length - 1;
        return (
          <div key={line.kind} className="pl">
            {t(PRECEDENCE_LABEL[line.kind])}{" "}
            <button type="button" className="linkish" onClick={() => props.onSelect(first.file, first.id)}>
              {first.title}
            </button>
            {first.proposed ? ` (${t("sec.edgeProposed")})` : ""}
            {line.kind === "has_exception" ? ` ${t("prec.wins")}` : ""}
            {more > 0 ? ` ${t("sec.edgesMore", { n: more })}` : ""}
          </div>
        );
      })}
    </div>
  );
}

/** A one-line excerpt without Markdown punctuation. */
function excerpt(body: string): string {
  return body
    .replace(/[*_`#>[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
