import type { JSX, ReactNode } from "react";
import { noteName, type Row } from "../lib/corpus.js";
import type { FolderRow } from "../lib/folder-tree.js";
import { useI18n } from "../lib/i18n.js";
import { type Context, MY_AREA } from "../lib/query.js";
import { shortcutLabel, useShortcuts } from "../lib/shortcuts.js";
import { FolderMark } from "../lib/ui/FolderMark.js";
import type { OverviewData } from "./use-overview-data.js";

/** A view with what waits in it, for the view buttons and the view menu. */
export interface ViewButton {
  c: Context;
  n: number | undefined;
}

/**
 * The start page: the views, one large search field and a line per waiting
 * stack.
 */
export function StartPage(props: {
  ctx: Context;
  views: ViewButton[];
  /** «My area» (ADR 0078): its path, offered once it exists. */
  myArea: string | null | undefined;
  searchField: ReactNode;
  counts: OverviewData;
  /** How a folder is shown: the own area as «My area» (ADR 0078). */
  place: (path: string) => string;
  quarantineCount: number;
  mayChangeAnywhere: boolean;
  onPickView: (c: Context) => void;
  onOpenMine: () => void;
  /** Opens a view's results: review or quarantine. */
  onOpenStack: (c: Context) => void;
  onOpenRecent: (row: Row) => void;
  /** The explorer, at a bundle or folder or as it was. */
  onShowFolder: (path?: string) => void;
  open: {
    edgeProposals: () => void;
    exceptionRequests: () => void;
    lapsedExceptions: () => void;
    inbox: () => void;
    suggestions: () => void;
    newNote: () => void;
  };
}): JSX.Element {
  const { t, formatDate } = useI18n();
  const { ctx, counts, open } = props;
  return (
    <main className="home">
      <div className="homeinner">
        <div className="homebrand">
          taflux<i>.</i>
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader. */}
        <div className="ctxpick" role="group" aria-label={t("home.lead")}>
          {props.views.map(({ c, n }) => (
            <button
              type="button"
              key={c}
              className={`ctxopt${ctx === c ? " on" : ""}`}
              aria-pressed={ctx === c}
              onClick={() => props.onPickView(c)}
            >
              <span className="lbl">{t(`ctx.${c}` as "ctx.all")}</span>
              {n !== undefined && n > 0 && <span className="n">{n}</span>}
            </button>
          ))}
          {typeof props.myArea === "string" && (
            <button
              type="button"
              className={`ctxopt ctxarea${ctx === "mine" ? " on" : ""}`}
              aria-pressed={ctx === "mine"}
              data-testid="my-area"
              onClick={props.onOpenMine}
            >
              <span className="lbl">{t("ctx.mine")}</span>
            </button>
          )}
        </div>
        <div className="homesearch">{props.searchField}</div>

        {/* One line per waiting stack: what waits, why, and a way in. */}
        <div className="stacks">
          {counts.pendingReview > 0 && (
            <StackLine
              head={
                <>
                  {counts.pendingReview} {t("ctx.review")}
                </>
              }
              why={t("home.reviewWhy")}
              action={t("home.startReview")}
              onAction={() => props.onOpenStack("review")}
            />
          )}
          {props.quarantineCount > 0 && (
            <StackLine
              head={
                <>
                  {props.quarantineCount} {t("ctx.quarantine")}
                </>
              }
              why={t("home.quarWhy")}
              action={t("home.startQuar")}
              onAction={() => props.onOpenStack("quarantine")}
            />
          )}
          {counts.foreignCount > 0 && (
            <StackLine
              head={t("un.home", { count: counts.foreignCount })}
              why={t("un.homeWhy")}
              action={t("un.homeOpen")}
              onAction={() => props.onOpenStack("quarantine")}
            />
          )}
          {/* Only with something to decide: the server lists only links the
              person may confirm. */}
          {counts.edgeProposals > 0 && (
            <StackLine
              testId="edge-proposals-line"
              head={t("ep.home", { count: counts.edgeProposals })}
              why={t("ep.homeWhy")}
              action={t("ep.homeOpen")}
              onAction={open.edgeProposals}
            />
          )}
          {/* ADR 0047: only with something there; the server counts only
              what the person may decide or must look at. */}
          {counts.exceptionCounts.toDecide > 0 && (
            <StackLine
              testId="exception-requests-line"
              head={t("exr.home", { count: counts.exceptionCounts.toDecide })}
              why={t("exr.homeWhy")}
              action={t("exr.homeOpen")}
              onAction={open.exceptionRequests}
            />
          )}
          {counts.exceptionCounts.lapsed > 0 && (
            <StackLine
              testId="lapsed-exceptions-line"
              head={t("lex.home", { count: counts.exceptionCounts.lapsed })}
              why={t("lex.homeWhy")}
              action={t("lex.homeOpen")}
              onAction={open.lapsedExceptions}
            />
          )}
          {/* Always shown, also at 0: an inbox that only appears when
              something is wrong grows unnoticed (concept A3). */}
          <StackLine
            quiet
            testId="inbox-line"
            head={t("home.inbox", { count: counts.inboxCount })}
            why={t("home.inboxWhy")}
            action={t("home.inboxOpen")}
            disabled={counts.inboxCount === 0}
            onAction={open.inbox}
          />
          {/* ADR 0085: only with something there, for whoever may decide. */}
          {counts.suggestions.items.length > 0 && (
            <StackLine
              quiet
              testId="suggestions-line"
              head={t("es.home", { count: counts.suggestions.items.length })}
              why={t("es.homeWhy")}
              action={t("es.homeOpen")}
              onAction={open.suggestions}
            />
          )}
          {/* Only for whoever may change somewhere (role maintainer,
              ADR 0014): a reader would find no bundle to choose. */}
          {props.mayChangeAnywhere && (
            <StackLine
              quiet
              testId="new-note-line"
              head={t("nn.title")}
              why={t("nn.why")}
              action={t("nn.open")}
              onAction={open.newNote}
            />
          )}
        </div>

        <BundleOverview folders={counts.folders} onShow={props.onShowFolder} />

        {counts.recentReviewed.length > 0 && (
          <>
            <div className="dsec">{t("dash.recent")}</div>
            {counts.recentReviewed.map((x) => (
              <button type="button" key={`${x.file}#${x.id}`} className="prev" onClick={() => props.onOpenRecent(x)}>
                <span className="t">{x.title}</span>
                <span className="p">
                  {noteName(x)} · {props.place(x.folder)} · {formatDate(x.derived.last_reviewed)}
                </span>
              </button>
            ))}
          </>
        )}
        {counts.overview === null && <p className="hintline">{t("app.loading")}</p>}
      </div>
    </main>
  );
}

/** Bundles shown on the start page; the rest is one click away. */
const HOME_BUNDLES = 12;

/**
 * What there is: the bundles with a readable note, by their path, each a way
 * into the explorer.
 * Whoever is here for the first time sees the subjects without a search.
 */
function BundleOverview(props: { folders: readonly FolderRow[]; onShow: (path?: string) => void }): JSX.Element | null {
  const { t } = useI18n();
  const key = useShortcuts().explorer;
  const bundles = props.folders.filter((f) => f.kind === "bundle");
  if (bundles.length === 0) return null;
  return (
    <section className="homebundles" aria-label={t("ex.home")} data-testid="home-bundles">
      <div className="dsec">
        {t("ex.home")}
        <button type="button" className="linkish" onClick={() => props.onShow()}>
          {t("ex.homeAll")} ({shortcutLabel(key)})
        </button>
      </div>
      <ul>
        {bundles.slice(0, HOME_BUNDLES).map((f) => (
          <li key={f.path}>
            <button type="button" onClick={() => props.onShow(f.path)}>
              <FolderMark kind={f.kind} size={15} />
              <span className="t">{f.path === MY_AREA ? t("ctx.mine") : f.path}</span>
              <span className="n">{f.count}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One line of the start page: what waits (bold), why, and a way in. */
function StackLine(props: {
  head: ReactNode;
  why: string;
  action: string;
  onAction: () => void;
  testId?: string;
  /** A way in rather than a stack to work off: drawn quieter (`.stackbar.quiet`). */
  quiet?: boolean;
  disabled?: boolean;
}): JSX.Element {
  return (
    <div className={props.quiet ? "stackbar quiet" : "stackbar"} data-testid={props.testId}>
      <span>
        <b>{props.head}</b> — {props.why}
      </span>
      <button type="button" disabled={props.disabled} onClick={props.onAction}>
        {props.action}
      </button>
    </div>
  );
}
