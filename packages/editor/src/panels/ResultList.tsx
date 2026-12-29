import { type JSX, type ReactNode, useEffect, useRef } from "react";

import type { QuarantineItem } from "../lib/adapter.js";
import type { Rights } from "../lib/bundle-rights.js";
import { groupByNote, indentLevels, noteName, type PrecedenceBrief, type Row } from "../lib/corpus.js";
import { useI18n } from "../lib/i18n.js";
import { Icon } from "../lib/icons.js";
import type { ListDetail } from "../lib/preferences.js";
import type { Context } from "../lib/query.js";
import { NotePath } from "../lib/ui/NotePath.js";
import { useHeadHeight } from "../lib/ui/use-head-height.js";
import { AccessButton } from "./AccessButton.js";

/**
 * The result list: sections grouped by document. They are indented below
 * their parent (`indentLevels`) only where every section of a note is listed:
 * with a parent left out, one would seem to belong to the row above it.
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
  /** Every section of each note is listed, in the note's order (`listsWholeNotes`). */
  wholeNotes: boolean;
  /** Active `key:value` tokens, each removable. */
  tokens: string[];
  onRemoveToken: (token: string) => void;
  /** «To review»: whose tasks these are (ResultsPage). */
  whose?: ReactNode;
  withheld: number;
  /** Set when the view is scoped to one receipt token. */
  receipt: boolean;
  onShowAllQuarantine: () => void;
  /**
   * Quarantine view only: files with text written outside taflux (no stored id).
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
  /** How much each row shows (ADR 0105); M if absent. */
  detail?: ListDetail;
  /** Stands first in the row at the top of the list, and stays legible while the list waits. */
  head?: ReactNode;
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
  const headLine = useRef<HTMLDivElement>(null);
  const blocks = props.ctx !== "quarantine" ? props.blocks : undefined;
  const detail = props.ctx === "quarantine" ? "l" : (props.detail ?? "m");
  const hasHead = Boolean(props.head || props.tokens.length > 0 || props.showAll);
  /**
   * Above the heading of a search the line stays in view with it: were it to
   * scroll, the heading would first move up and then stop. Its height varies
   * (a long path wraps), so the heading is told where to stop.
   */
  const headStays = hasHead && props.ctx !== "quarantine" && Boolean(blocks || props.similar?.length);
  useHeadHeight(headLine, headStays);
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
    // Of the row at the top of the list only the place searched stays in reach.
    for (const child of el.querySelectorAll(".rows > :not(.rhead), .rhead > :not(.rplace)")) {
      if (props.waiting) child.setAttribute("inert", "");
      else child.removeAttribute("inert");
    }
  });

  return (
    <div
      ref={box}
      className={`rlist${detail === "l" ? "" : " dense"}${detail === "s" ? " bare" : ""}${props.waiting ? " waiting" : ""}`}
      aria-busy={props.waiting === "searching" ? true : undefined}
    >
      {props.waiting === "searching" && (
        <div className="searching" role="status" data-testid="searching">
          <span className="spinner" aria-hidden="true" />
          {t("list.searchingMeaning")}
        </div>
      )}
      <div className="rows" ref={rowsBox}>
        {/* What is said of the list as a whole is part of it and scrolls
            along, except this line above the headings of the two searches. */}
        {hasHead && (
          <div className={`ctx rhead${headStays ? " stays" : ""}`} ref={headLine}>
            {props.head}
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
            {props.showAll && (
              <button type="button" className="linkish rnav" onClick={props.showAll.onShow}>
                {showAllLabel}
              </button>
            )}
          </div>
        )}
        {props.whose}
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
        {props.ctx === "quarantine" ? (
          <QuarantineRows {...props} />
        ) : props.similar ? (
          <>
            {/* The mixed list: nothing by words is no empty list as long as
                something came by meaning. The blocks are sections, so each
                heading sticks only while its own rows pass. */}
            {(props.rows.length > 0 || props.similar.length === 0) && (
              <section className="rblock" id="rblock-words">
                {blocks && (
                  <BlockHeading
                    label={t("list.wordsHeading")}
                    count={blocks.words}
                    jump={{ label: t("list.similarHeading"), arrow: "↓", onJump: () => jumpTo("similar") }}
                  />
                )}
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
                  {...(blocks
                    ? { jump: { label: t("list.wordsHeading"), arrow: "↑", onJump: () => jumpTo("words") } }
                    : {})}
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

/**
 * «Wortsuche · 3 von 18»; once every row shows, «Wortsuche · 18». It stays in
 * view while its rows pass, and with it the way to the other block.
 */
function BlockHeading(props: {
  label: string;
  count: BlockCount;
  jump?: { label: string; arrow: string; onJump: () => void };
}): JSX.Element {
  const { t } = useI18n();
  const { jump } = props;
  const { shown, total } = props.count;
  return (
    <div className="rblock-h">
      <h3>
        {props.label}
        <span className="rblock-n">
          {" · "}
          {shown < total ? t("list.blockShown", { shown, total }) : total}
        </span>
      </h3>
      {jump && (
        <button type="button" className="linkish" onClick={jump.onJump}>
          <span aria-hidden="true">{jump.arrow} </span>
          {jump.label}
        </button>
      )}
    </div>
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
   * validity, trust, exception. In S and M a contradiction is left to the
   * words behind the title, which name the other side (`contradictionSaid`).
   */
  const markerOf = (row: Row, contradictionSaid: boolean): { warn: boolean; text: string } | null => {
    // Blind-written and in no index: before anything else, it waits for a
    // person (it showed as «open» like any other text).
    if (row.state.quarantine) return { warn: true, text: t("ctx.quarantine") };
    // Worked out over the whole corpus (`rowsOf`): the edge is stored only
    // at its owner, and either end is contradicted.
    if (row.contradicted && !contradictionSaid) return { warn: true, text: t("mark.contra") };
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

  const dense = (props.detail ?? "m") !== "l";
  /** Why a section is up for review: never left out, the view is about it. */
  const reasonOf = (row: Row, contradictionSaid = false): string =>
    props.ctx === "review" && row.category && !(contradictionSaid && row.category === "contradiction")
      ? t(`cat.${row.category}` as "cat.never")
      : "";
  /** In L the beginning of the text, whatever was searched for (ADR 0105); the reason of a review goes first. */
  const sublineOf = (row: Row): string => (dense ? "" : reasonOf(row) || excerpt(row.body));

  return (
    <>
      {groupByNote(props.rows).map((g) => {
        const levels = props.wholeNotes ? indentLevels(g.rows) : [];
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
              const subline = sublineOf(row);
              const key = `${row.file}#${row.id}`;
              const levelClass = levels[i] ? ` lv${levels[i]}` : "";
              const selectedClass = props.selected === key ? " on" : "";
              const brief = props.precedence?.get(row.id);
              // One contradiction, said once: with the other side named, not
              // as reason, marker and line side by side.
              const said = dense && Boolean(brief?.lines.some((l) => l.kind === "contradicts"));
              const marker = markerOf(row, said);
              const reason = dense ? reasonOf(row, said) : "";
              // Where the list is not indented, L names the section above
              // it, unless the head of the note says the same.
              const parent = dense || props.wholeNotes || row.parent === name ? undefined : row.parent;
              return (
                // Title and lines are one section: one background when pointed
                // at, and a click beside the words opens it.
                <div key={key} className={`rsec${levelClass}${brief ? " told" : ""}`}>
                  <button
                    type="button"
                    id={`row-${row.id}`}
                    className={`rrow${levelClass}${selectedClass}`}
                    onClick={() => props.onSelect(row.file, row.id)}
                  >
                    <span className="rowhead">
                      <h4>{row.title}</h4>
                      {parent && (
                        <span className="rparent" title={parent}>
                          {t("list.below", { title: parent })}
                        </span>
                      )}
                      {reason && <span className="marker">{reason}</span>}
                      {marker && <span className={`marker${marker.warn ? " flag" : ""}`}>{marker.text}</span>}
                    </span>
                    {subline && <span className="s">{subline}</span>}
                  </button>
                  {brief && (
                    // Beside the row, not inside it: the titles are buttons
                    // of their own, and a button may not hold another.
                    <PrecedenceNote brief={brief} levelClass={levelClass} onSelect={props.onSelect} />
                  )}
                </div>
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
          <div key={line.kind} className={`pl${line.kind === "contradicts" ? " flag" : ""}`}>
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
