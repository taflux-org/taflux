import { Fragment, useEffect, useRef } from "react";

import type { QuarantineItem } from "../lib/adapter.js";
import {
  groupByNote,
  indentLevels,
  type PrecedenceBrief,
  type Row,
} from "../lib/corpus.js";
import { useI18n } from "../lib/i18n.js";
import type { Context } from "../lib/query.js";

/**
 * The result list: sections grouped by document, indented by visible
 * ancestors (`indentLevels`).
 *
 * - The group head names the document (title and folder) once.
 * - Each row has a title, one subline and at most one marker. The marker only
 *   appears when something is off: a contradiction, not current, or not
 *   confirmed, in that order.
 * - In the review view the subline is the review category (E-UX2).
 * - Under a row, one short line per kind of precedence: an exception, an
 *   open contradiction, a more precise rule, and how many more lie where the
 *   person may not read (decided 2026-11-18, built 2026-11-19). Whoever
 *   finds the general rule learns here that it is not the last word.
 */
export interface ResultListProps {
  ctx: Context;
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
   * The mixed list (docs/entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4):
   * `rows` are the hits by words; these come by meaning only and stand
   * under their own heading. Absent for any other list.
   */
  similar?: Row[];
  /** The mixed list shows its first view: a button shows the rest. */
  showAll?: { count: number; onShow: () => void };
  /** The server has not read the newest changes yet (§6 Frage 6). */
  behind?: boolean;
  /** Ranking by meaning could not run: the rows are the literal ones. */
  meaningUnavailable?: boolean;
  /**
   * The rows do not answer what the field holds now: `stale` while other
   * text is typed and not yet sent, `searching` while the answer to a
   * search sent is on its way. Both blur the list and take it out of reach;
   * `searching` also shows a spinner
   * (docs/entwurf/suche-nach-bedeutung-im-editor.md#tfx-341cf45).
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
      {props.tokens.length > 0 && (
        <div className="ctx">
          {props.tokens.map((tk) => (
            <span key={tk} className="tok">
              {tk}
              <button
                aria-label={t("list.removeFilter")}
                title={t("list.removeFilter")}
                onClick={() => props.onRemoveToken(tk)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      {props.ctx === "review" && props.withheld > 0 && (
        <div className="ctx note">
          {t("list.withheld", { count: props.withheld })}
        </div>
      )}
      {props.ctx === "quarantine" && props.receipt && (
        <div className="ctx note">
          {t("list.receipt")}{" "}
          <button className="linkish" onClick={props.onShowAllQuarantine}>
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
      <div className="rows">
        {props.ctx === "quarantine" ? (
          <QuarantineRows {...props} />
        ) : props.similar ? (
          <>
            {/* The mixed list: nothing by words is no empty list as long as
                something came by meaning. */}
            {(props.rows.length > 0 || props.similar.length === 0) && <SectionRows {...props} />}
            {props.similar.length > 0 && (
              <>
                <h3 className="rsimilar">{t("list.similarHeading")}</h3>
                <SectionRows {...props} rows={props.similar} />
              </>
            )}
            {props.showAll && (
              <button type="button" className="loadmore" onClick={props.showAll.onShow}>
                {t("list.showAll", { count: props.showAll.count })}
              </button>
            )}
          </>
        ) : (
          <SectionRows {...props} />
        )}
        {props.more && (
          <button
            type="button"
            className="loadmore"
            disabled={props.more.loading}
            onClick={props.more.onMore}
          >
            {props.more.loading
              ? t("list.loadingMore")
              : t("list.loadMore", { count: props.more.remaining })}
          </button>
        )}
      </div>
    </div>
  );
}

function QuarantineRows(props: ResultListProps): JSX.Element {
  const { t, formatDate } = useI18n();
  const unaddressed = props.unaddressed ?? [];
  const rowClass = (key: string): string =>
    `rrow${props.selected === key ? " on" : ""}`;
  const source = (x: QuarantineItem): string =>
    x.quarantined_by === "outside-write-path"
      ? t("quar.outsideBy")
      : `${t("mark.blindBy")} ${x.quarantined_by ?? t("quar.unknownSource")}`;

  return (
    <>
      {unaddressed.map((u) => (
        <button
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
          key={quarantineKey(x)}
          className={rowClass(quarantineKey(x))}
          onClick={() => props.onSelectQuarantine(quarantineKey(x))}
        >
          <span className="rowhead">
            {/* A proposal (Schritt 9): its own heading says nothing; the
                section it is for does. */}
            <h4>
              {x.proposal_for
                ? t("quar.proposalTitle", { target: x.proposal_for })
                : x.title}
            </h4>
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

function SectionRows(props: ResultListProps): JSX.Element {
  const { t, valueLabel } = useI18n();

  if (props.rows.length === 0) {
    return <div className="empty-list">{t("list.empty")}</div>;
  }

  /**
   * At most one marker, in order of importance: quarantine, contradiction,
   * validity, trust, exception.
   */
  const markerOf = (row: Row): { warn: boolean; text: string } | null => {
    // Blind-written and in no index: before anything else, it waits for a
    // person (found 2026-11-09: it showed as «open» like any other text).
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
        return (
          <div key={g.file} className="grpwrap">
            <button
              className="grp"
              onClick={() => props.onSelect(g.file, g.rows[0]!.id)}
              title={g.file}
            >
              {/* No title of its own: said, with the file's name beside
                  it to tell the note apart (2026-11-13). */}
              {g.untitled ? (
                <>
                  <b className="untitled">{t("note.untitled")}</b>
                  <span className="gp">
                    {g.folder}/{g.file.split("/").pop()}
                  </span>
                </>
              ) : (
                <>
                  <b>{g.title}</b>
                  <span className="gp">{g.folder}</span>
                </>
              )}
            </button>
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
                    id={`row-${row.id}`}
                    className={`rrow${levelClass}${selectedClass}`}
                    onClick={() => props.onSelect(row.file, row.id)}
                  >
                    <span className="rowhead">
                      <h4>{row.title}</h4>
                      {marker && (
                        <span className={`marker${marker.warn ? " flag" : ""}`}>
                          {marker.text}
                        </span>
                      )}
                    </span>
                    {subline && <span className="s">{subline}</span>}
                  </button>
                  {brief && (
                    // Beside the row, not inside it: the titles are buttons
                    // of their own, and a button may not hold another.
                    <PrecedenceNote
                      brief={brief}
                      levelClass={levelClass}
                      onSelect={props.onSelect}
                    />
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
        const first = line.others[0]!;
        const more = line.others.length - 1;
        return (
          <div key={line.kind} className="pl">
            {t(PRECEDENCE_LABEL[line.kind])}{" "}
            <button
              type="button"
              className="linkish"
              onClick={() => props.onSelect(first.file, first.id)}
            >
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
