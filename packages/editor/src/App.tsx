import { type JSX, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Adapter } from "./lib/adapter.js";
import { useAreaDisplay } from "./lib/area-display.js";
import { useMayChangeAnywhere, useMyArea, useRightsLookup } from "./lib/bundle-rights.js";
import { noteName, type Row } from "./lib/corpus.js";
import { I18nProvider, type Locale, makeI18n, useI18n } from "./lib/i18n.js";
import { LeaveGuardProvider, useLeaveGuardState } from "./lib/leave-guard.js";
import { useOpenOperationalNotices } from "./lib/operational-notices.js";
import {
  addRecentSearch,
  loadExplorerPinned,
  loadListDetail,
  loadLocale,
  loadRecentSearches,
  loadShowCanonical,
  saveExplorerPinned,
  saveListDetail,
  saveLocale,
  saveShowCanonical,
} from "./lib/preferences.js";
import {
  CONTEXTS,
  type Context,
  getFilter,
  listsWholeNotes,
  parseQuery,
  rewriteQuery,
  setFilter,
} from "./lib/query.js";
import { defaultCutoff } from "./lib/review.js";
import type { Route } from "./lib/route.js";
import { splitEntryKey } from "./lib/run.js";
import type { SignedInPerson } from "./lib/sign-in.js";
import { cancelScrollToSection, scrollToSection } from "./lib/ui/scroll-to-section.js";
import { TooltipLayer } from "./lib/ui/Tooltips.js";
import { useHeadHeight } from "./lib/ui/use-head-height.js";
import { useListColumn } from "./lib/ui/use-list-column.js";
import { useDockWidth, useWide } from "./lib/ui/use-wide.js";
import { useEditorData } from "./lib/use-editor-data.js";
import { fetchNote, useOpenNote } from "./lib/use-open-note.js";
import {
  backLinkOf,
  currentNav,
  type NavData,
  type NavSession,
  pageStateOf,
  snapshotOf,
  useRouteSync,
} from "./lib/use-route.js";
import { Explorer } from "./panels/Explorer.js";
import { HitBar } from "./panels/HitBar.js";
import { QuarantineDetail } from "./panels/QuarantinePanel.js";
import { quarantineKey, unaddressedKey } from "./panels/ResultList.js";
import { SearchField } from "./panels/SearchField.js";
import { SessionBar } from "./panels/SessionBar.js";
import { AppBar, BarActions, BrandButton, ExplorerButton } from "./shell/AppBar.js";
import { backLabel, backTitle } from "./shell/back-link.js";
import { commandActions } from "./shell/command-actions.js";
import {
  ForeignFileDetail,
  NoteDetail,
  NoteNotReadyDetail,
  PageBack,
  PendingDetail,
  UnknownSectionDetail,
} from "./shell/DetailPage.js";
import type { Jump, Selection } from "./shell/nav.js";
import { previewItems } from "./shell/preview.js";
import { RecallLine } from "./shell/RecallLine.js";
import { listWaitingOf, ResultsPage } from "./shell/ResultsPage.js";
import { StartPage } from "./shell/StartPage.js";
import { useForeignText } from "./shell/use-foreign-text.js";
import { useHitBar } from "./shell/use-hit-bar.js";
import { useListScroll } from "./shell/use-list-scroll.js";
import { useOverviewData } from "./shell/use-overview-data.js";
import { useDocumentTitle, usePageFocus } from "./shell/use-page-focus.js";
import { useResultLists } from "./shell/use-result-lists.js";
import { useRun } from "./shell/use-run.js";
import { useExplorer, useSearchShortcut, useToc } from "./shell/use-shortcuts.js";
import { useToast } from "./shell/use-toast.js";
import { useWindows } from "./shell/use-windows.js";
import { ViewBar } from "./shell/ViewBar.js";
import { type OpenFromWindow, ShellWindows } from "./shell/Windows.js";

/**
 * The editor shell.
 *
 * Search is the centre. Before the first search a start page shows the views,
 * one large search field and a line per waiting stack. After it, the results
 * page shows the view and the search field above the result list; a note,
 * a quarantine entry or an unaddressed file is a page of its own.
 *
 * The shell holds the state of the page, the loaded data and the query
 * string, and the ways between the pages; its parts are in `shell/` (ADR
 * 0094). Every mutation goes through the adapter's MCP tools (actor «human»
 * server-side); there is no editor-only write path.
 */
export interface AppProps {
  adapter: Adapter;
  /** The signed-in person; absent without sign-in (ADR 0011). */
  person?: SignedInPerson;
  /** Test seam; otherwise read from the browser. */
  initialLocale?: Locale;
}

/** The token of a receipt URL (`/editor/quarantine/<token>`), if any. */
function receiptTokenFromUrl(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const token = window.location.pathname.match(/\/editor\/quarantine\/([^/?#]+)/)?.[1];
  return token === undefined ? undefined : decodeURIComponent(token);
}

export function App(props: AppProps): JSX.Element {
  const [locale, setLocaleState] = useState<Locale>(() => props.initialLocale ?? loadLocale() ?? "de-CH");
  const [showCanonical, setShowCanonicalState] = useState(loadShowCanonical);

  // Lets screen readers and hyphenation treat German labels as German.
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  return (
    <I18nProvider locale={locale} showCanonical={showCanonical}>
      <Shell
        adapter={props.adapter}
        {...(props.person ? { person: props.person } : {})}
        locale={locale}
        setLocale={(l) => {
          setLocaleState(l);
          saveLocale(l);
        }}
        showCanonical={showCanonical}
        setShowCanonical={(value) => {
          setShowCanonicalState(value);
          saveShowCanonical(value);
        }}
      />
    </I18nProvider>
  );
}

function Shell(props: {
  adapter: Adapter;
  person?: SignedInPerson;
  locale: Locale;
  setLocale: (l: Locale) => void;
  showCanonical: boolean;
  setShowCanonical: (value: boolean) => void;
}): JSX.Element {
  const { adapter } = props;
  const { t, keyLabel, valueLabel } = useI18n();

  // A receipt URL skips the start page and opens quarantine on its one
  // section. Read once at mount, like the address of the page: a hash and
  // its history entry restore the page after a reload or Back; no hash on a
  // receipt URL keeps the receipt's way.
  const [initial] = useState(() => {
    const receipt = receiptTokenFromUrl();
    const nav = currentNav();
    const bareReceipt = receipt !== undefined && window.location.hash.replace(/^#\/?/, "") === "";
    const page = bareReceipt
      ? pageStateOf({ page: "list", ctx: "quarantine" }, nav.state, "quarantine")
      : // A malformed hash opens the start page, not a guess at what it meant.
        pageStateOf(nav.route ?? { page: "start" }, nav.state, "review");
    return { receipt, page, typed: nav.state?.typed };
  });
  const [token, setToken] = useState(initial.receipt);
  const [started, setStarted] = useState(initial.page.started);
  const [ctx, setCtx] = useState<Context>(initial.page.ctx);
  /** What the search field holds, as typed. */
  const [q, setTyped] = useState(initial.typed ?? initial.page.q);
  /**
   * The text the result list answers: set by Enter («Search now»), and by
   * every change of the text that is not typing (Back, a removed filter, a
   * cleared search). Typing alone leaves the list as it is
   * (docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-341cf45).
   */
  const [listQ, setListQ] = useState(initial.page.q);
  const setQ = useCallback((text: string): void => {
    setTyped(text);
    setListQ(text);
  }, []);
  const [sel, setSel] = useState<Selection>(initial.page.sel);
  /** For `jump`, which is stable and must not ask about where it already is. */
  const selRef = useRef(sel);
  selRef.current = sel;
  /**
   * Whether the selected section is in work (editor, axes, relations) or
   * only scrolled to. A note opened from a list or a search is read first,
   * with no section in work; the pen, the heading or «Edit» take a section
   * into work, Escape or «Close» hand it back. A review run opens its
   * entries for reading too: the entry stands open as a review block with
   * «Confirm and continue»; work only by «Edit».
   */
  const [editing, setEditing] = useState(false);
  const wide = useWide();
  // Every way that changes the section in work goes through `guard` (see
  // lib/leave-guard.tsx). The note panel guards its own ways out with it.
  const leave = useLeaveGuardState();
  const { guard } = leave;
  const [selQ, setSelQ] = useState<string | null>(initial.page.selQ);
  /** The hit sections of the open note, from the results page. */
  const [hits, setHits] = useState<string[] | null>(initial.page.hits);
  /** The run (review or quarantine) the open entry belongs to. */
  const [session, setSession] = useState<NavSession | null>(initial.page.session);
  const w = useWindows();
  const mayChangeAnywhere = useMayChangeAnywhere(props.adapter);
  /**
   * «My area» (ADR 0078): its path, null without one yet. Offered beside the
   * views once it exists; it is made in «New note».
   */
  const myArea = useMyArea(props.adapter);
  const areaShow = useAreaDisplay(props.adapter);
  /** Bundle and roles of a file, for the head of each note in the list. */
  const rightsLookup = useRightsLookup(props.adapter);
  const openOperationalNotices = useOpenOperationalNotices(props.adapter);
  const [recallOff, setRecallOff] = useState(false);
  const { toast, showToast, showError } = useToast();
  const [recent, setRecent] = useState(loadRecentSearches);

  // The reviewer's cut-off, sent to the server as `since`: for the counts
  // (directory_overview), the open note's waiting sections (note_context)
  // and a review run's check (find_sections with `sections`).
  const reviewSince = `${getFilter(listQ, "confirmed") || defaultCutoff()}T00:00:00Z`;
  const { quarantine, fullReloadCount, reloadAll, afterMutation, listReload, listAfterOwnWrite } = useEditorData(
    adapter,
    {
      receiptToken: token,
      onError: showError,
    },
  );

  /**
   * The note in view, from the server (`note_context`). The stored file is
   * a hint: by it when it still holds a note, else by the section id (a
   * deep link, a note moved since the entry was written).
   */
  const openNote = useOpenNote(
    adapter,
    ctx === "quarantine" || !sel ? null : { file: sel.file ?? "", id: sel.id },
    listReload,
    reviewSince,
  );
  const shownOpen =
    openNote.status === "ok"
      ? openNote.open
      : openNote.status === "loading" &&
          openNote.previous &&
          sel &&
          (openNote.previous.file === sel.file ||
            (!sel.file && openNote.previous.note.sections.some((x) => x.id === sel.id)))
        ? openNote.previous
        : null;
  const note = shownOpen?.note ?? null;
  const noteFile = sel ? (shownOpen?.file ?? (sel.file || undefined)) : undefined;
  // The titles of the notes opened in this tab, for the link back («←
  // Previous note “…”»): it names a note seen before.
  const seenTitles = useRef(new Map<string, string>());
  if (shownOpen) seenTitles.current.set(shownOpen.file, shownOpen.note.title);
  const noteFileRef = useRef(noteFile);
  noteFileRef.current = noteFile;
  /** A note address whose section no readable note holds. */
  const unknownSection = sel !== null && openNote.status === "missing" && ctx !== "quarantine";

  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  // Back, Forward or a typed address: take over what the entry holds. The
  // leave question has already been asked, by the hook, before this runs.
  /** The bundle or folder last found in the explorer, as long as it is open (ADR 0109). */
  const [foundFolder, setFoundFolder] = useState<string | undefined>(undefined);
  const showEntryFolder = useRef<(at: string | undefined) => void>(() => {});
  const applyEntry = useCallback(
    (route: Route, data: NavData | null) => {
      const next = pageStateOf(route, data, ctxRef.current);
      setStarted(next.started);
      setCtx(next.ctx);
      setQ(next.q);
      setSel(next.sel);
      setSelQ(next.selQ);
      setHits(next.hits);
      setSession(next.session);
      showEntryFolder.current(data?.found);
      if (next.sel) scrollToSection(next.sel.id);
      else cancelScrollToSection();
    },
    [setQ],
  );
  // On the start page the text as typed. After that the text the list
  // answers: typing the next search must not change the search of this entry.
  const snapshot = snapshotOf({ started, ctx, q: started ? listQ : q, sel, selQ, hits, session }, noteFile);
  if (started && q !== listQ) snapshot.data.typed = q;
  /** Which page is shown; the layout follows it. */
  const page = snapshot.route.page;
  const [listDetail, setListDetail] = useState(loadListDetail);
  // Beside the list in every step (ADR 0107, 0119). A note has its own page.
  const [explorerPinned, setExplorerPinned] = useState(loadExplorerPinned);
  const mayDock = useDockWidth() && started && page === "list";
  const docked = mayDock && explorerPinned;
  const explorer = useExplorer(docked);
  if (foundFolder !== undefined && explorer.open) snapshot.data.found = foundFolder;
  // Closed, it has no place any more.
  useEffect(() => {
    if (!explorer.open) setFoundFolder(undefined);
  }, [explorer.open]);
  showEntryFolder.current = (at) => {
    if (at !== undefined) explorer.show(at);
    // Opened after this entry by finding a folder: before that it was closed.
    else if (foundFolder !== undefined && !docked) explorer.close();
    setFoundFolder(at);
  };
  const pinExplorer = (pinned: boolean): void => {
    setExplorerPinned(pinned);
    saveExplorerPinned(pinned);
  };
  const { intend, entryKey, from } = useRouteSync({
    snapshot,
    apply: applyEntry,
    leave,
  });
  // Opened at the address of a section (a link, a reload): there too. A run
  // brings its entry into view itself (see `jump`).
  useEffect(() => {
    const { sel: at, session: run } = initial.page;
    if (at && run?.kind !== "review") scrollToSection(at.id);
  }, [initial]);
  const pageHeading = usePageFocus(page, page === "note" ? `note:${noteFile ?? ""}` : page, ctx);
  useDocumentTitle(page, ctx);

  // A receipt names one section: open it directly.
  useEffect(() => {
    const only = quarantine.length === 1 ? quarantine[0] : undefined;
    if (token && only) {
      intend("settle");
      setSelQ(quarantineKey(only));
    }
  }, [token, quarantine, intend]);

  // A field starting with «/» holds a command (SearchField), not a search:
  // the list does not filter by it, and it is not kept as a recent search.
  const parsed = useMemo(() => parseQuery(q.startsWith("/") ? "" : q), [q]);
  const listParsed = useMemo(() => parseQuery(listQ.startsWith("/") ? "" : listQ), [listQ]);
  /**
   * «To review» shows what this person can settle (ADR 0125); «Show all»
   * adds what waits for others. Kept while the view stays, a note opened
   * from it included; the next visit starts with her own again.
   */
  const [reviewAll, setReviewAll] = useState(false);
  useEffect(() => {
    if (ctx !== "review") setReviewAll(false);
  }, [ctx]);
  const lists = useResultLists(adapter, {
    ctx,
    q,
    listQ,
    parsed,
    listParsed,
    locale: props.locale,
    listReload,
    listAfterOwnWrite,
    quarantine,
    reviewAll,
    onError: showError,
  });
  const { found, rows, similarRows, typedRows, qrows, typedQrows } = lists;
  const counts = useOverviewData(adapter, {
    listReload,
    listAfterOwnWrite,
    reviewSince,
    myArea,
    onError: showError,
  });
  const { pendingReview, foreignFiles, foreignCount } = counts;
  const foreignRows = foreignFiles
    .filter((f) => {
      const haystack = `${f.title} ${f.file}`.toLowerCase();
      return listParsed.terms.every((word) => haystack.includes(word));
    })
    .map((f) => ({ file: f.file, title: f.title, count: f.count }));

  const jump = useCallback<Jump>(
    (file, id, intent, hitList, nextSession, stay) => {
      const current = selRef.current;
      const currentFile = noteFileRef.current;
      const here = current?.id === id && currentFile === file;
      // Taking into work is an act of its own; everything else opens to
      // read, a step of a review run too.
      const toEdit = intent === "focus-section" || intent === "create-section";
      // A run's entry is brought wholly into view by the note panel, which
      // knows how tall its review block is (`runSectionId`); centring it
      // here as well would scroll twice, in two directions.
      const runStep = intent === "review-step" || nextSession?.kind === "review";
      if (here) {
        if (toEdit) setEditing(true);
        if (!runStep) scrollToSection(id, stay);
      } else
        guard(() => {
          intend(intent, currentFile === file);
          if (intent !== "settle") setEditing(toEdit);
          setSelQ(null);
          setSel({ file, id });
          // Within the note the bar stays; any other way in has no hits.
          if (hitList !== undefined) setHits(hitList);
          else if (intent !== "focus-section" && intent !== "create-section" && intent !== "settle") {
            setHits(null);
          }
          // A review step stays in its run; within the note too.
          if (nextSession !== undefined) setSession(nextSession);
          else if (
            intent !== "focus-section" &&
            intent !== "create-section" &&
            intent !== "settle" &&
            intent !== "review-step"
          ) {
            setSession(null);
          }
          if (runStep) cancelScrollToSection();
          else scrollToSection(id, stay);
        });
    },
    [guard, intend],
  );

  /**
   * A run starts where its list is opened: the entries in their order now
   * (lib/run.ts).
   */
  const reviewSession = (list: Row[] = rows): NavSession | null =>
    ctx === "review" && list.length > 0
      ? { kind: "review", items: list.map((r) => `${r.file}#${r.id}`), mine: [] }
      : null;
  const quarantineSession = (list = qrows): NavSession | null =>
    list.length > 0 ? { kind: "quarantine", items: list.map(quarantineKey), mine: [] } : null;

  /**
   * The hits of one note on the results page, in list order — or null when
   * there is no bar to show: no search text (every section would be a
   * «hit»), one hit only, or a view with its own bar (review, quarantine).
   */
  const hitsFor = (
    file: string,
    list: { text: string; rows: Row[] } = { text: listQ, rows: [...rows, ...similarRows] },
  ): string[] | null => {
    if (!list.text.trim() || ctx === "review" || ctx === "quarantine") return null;
    const mine = list.rows.filter((r) => r.file === file);
    if (new Set(mine.map((r) => r.id)).size < 2) return null;
    // In list order: literal lists come in file order, then document order.
    return mine.map((r) => r.id);
  };

  /**
   * A hit chosen in the search panel. The panel answers the text typed, so
   * the list takes that text over: Back from the note leads to its list.
   */
  const pick = (key: string): void => {
    // On the results page the text is another search, and so a step of its
    // own before the note: written at once, or both would become one.
    if (page === "list" && q.trim() !== listQ.trim()) {
      flushSync(() => {
        intend("refine");
        setListQ(q);
      });
    } else setListQ(q);
    if (ctx === "quarantine") {
      intend("open-entry");
      setStarted(true);
      setSelQ(key);
      setSession(key.startsWith("unaddr:") ? null : quarantineSession(typedQrows));
      return;
    }
    setStarted(true);
    const { file, id } = splitEntryKey(key);
    jump(file, id, "open-hit", hitsFor(file, { text: q, rows: typedRows }), reviewSession(typedRows));
  };

  // Switching views clears the selection, so the overview is shown instead of
  // a document nobody asked for.
  const goCtx = (c: Context): void =>
    guard(() => {
      intend("switch-context");
      setCtx(c);
      setSel(null);
      setSelQ(null);
    });

  /**
   * «My area» (ADR 0078): a view of its own, «All notes» in the own area,
   * opened with its notes listed at once. Its folder is not written into
   * the field: it carries the identity provider's id.
   */
  const openMine = (): void =>
    guard(() => {
      intend("open-results");
      setCtx("mine");
      setSel(null);
      setSelQ(null);
      setQ("");
      setStarted(true);
    });

  /** Another search on the results page: a step Back returns from (ADR 0109). */
  const searchAgain = (text: string): void => {
    if (text.trim() !== listQ.trim()) intend("refine");
    setQ(text);
  };

  // Enter always searches, even with one hit; a hit opens by choosing it in
  // the search panel (↓ then Enter) or in the list
  // (docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-341cf45).
  const start = (): void => {
    if (page === "list") searchAgain(q);
    else {
      intend("open-results");
      setStarted(true);
      setListQ(q);
    }
    const search = q.trim();
    if (search && search !== "?" && !search.startsWith("/")) {
      setRecent(addRecentSearch(recent, search));
    }
  };

  const switchLocale = (l: Locale): void => {
    const target = makeI18n(l, props.showCanonical);
    setQ(rewriteQuery(q, { key: target.keyLabel, value: target.valueLabel }));
    props.setLocale(l);
  };

  const run = useRun(adapter, {
    page,
    ctx,
    sel,
    noteFile,
    selQ,
    session,
    rows,
    quarantine,
    reviewSince,
    reviewAll,
    listParsed,
    locale: props.locale,
    listReload,
    listAfterOwnWrite,
    t,
    guard,
    intend,
    jump,
    set: {
      started: setStarted,
      ctx: setCtx,
      q: setQ,
      sel: setSel,
      selQ: setSelQ,
      hits: setHits,
      session: setSession,
    },
  });

  const foreignSel =
    ctx === "quarantine" && selQ?.startsWith("unaddr:")
      ? foreignFiles.find((f) => unaddressedKey(f.file) === selQ)
      : undefined;
  const foreignText = useForeignText(adapter, foreignSel?.file, listReload);
  const qItem = ctx === "quarantine" ? qrows.find((x) => quarantineKey(x) === selQ) : undefined;

  /** The count of the list: all matches on the server, not the rows loaded. */
  const listCount = ctx === "quarantine" ? qrows.length : found.total;
  const listWaiting = listWaitingOf(ctx, found.searching, q, listQ);
  /**
   * The place said above the list. Two folders apply together and stay two
   * removable filters; the quarantine and «My area» have no place to choose.
   */
  const listFolders = listParsed.filters.folder ?? [];
  const listFolder =
    ctx === "quarantine" || ctx === "mine" || listFolders.length > 1 ? undefined : (listFolders[0] ?? "");
  const listEmpty =
    ctx === "quarantine"
      ? qrows.length === 0 && foreignRows.length === 0
      : rows.length === 0 && similarRows.length === 0;
  /** The list has its first answer (quarantine: its own list, at once). */
  const listReady = ctx === "quarantine" ? true : found.rows !== null;
  // Not when the list carries a note of its own that would be lost: a
  // receipt, or imports withheld from review.
  const showEmpty =
    listEmpty &&
    listReady &&
    listWaiting !== "searching" &&
    !token &&
    !(ctx === "review" && counts.withheldImports > 0);
  useListScroll({
    started,
    entryKey,
    listLength: ctx === "quarantine" ? qrows.length : rows.length + similarRows.length,
    page,
  });

  /**
   * The link back. It does what the browser's Back button does, leave
   * question included (the hook asks at `popstate`). Without an origin (a
   * deep link) there is no step back inside the editor, so it goes to the
   * start page instead of leaving the app.
   */
  const back = backLinkOf(from);
  const backText = backLabel(back, t);
  const backWhere = backTitle(back, { q: listQ, ctx, count: listCount }, (f) => seenTitles.current.get(f), t);
  const goHome = (): void =>
    guard(() => {
      intend("home");
      setStarted(false);
      setSel(null);
      setSelQ(null);
      setQ("");
    });
  const goBack = (): void => {
    if (from) window.history.back();
    else goHome();
  };

  const showHitBar = page === "note" && hits !== null && hits.length > 1 && note !== null;
  const { hitIndex, goHit } = useHitBar({ shown: showHitBar, hits, openedId: sel?.id, noteFile });
  const [tocOpen, setTocOpen] = useToc(page, noteFile);
  /** The sticky group of a note page (variant E). */
  const noteHead = useRef<HTMLDivElement>(null);
  /** Each new number opens the search panel at its folder tree. */
  const [folderRequest, setFolderRequest] = useState(0);
  const searchRequest = useSearchShortcut(page, (requestSearch) =>
    guard(() => {
      intend("open-results");
      setSel(null);
      setSelQ(null);
      requestSearch();
    }),
  );

  const pendingCount = (c: Context): number | undefined => {
    if (c === "review") return pendingReview;
    if (c === "quarantine") return quarantine.length + foreignCount;
    return undefined;
  };
  const views = CONTEXTS.map((c) => ({ c, n: pendingCount(c) }));

  const searchField = (
    <SearchField
      actions={commandActions({
        pendingReview,
        quarantineCount: quarantine.length,
        startReviewRun: run.startReviewRun,
        startQuarantineRun: run.startQuarantineRun,
        openSettings: w.setSettings,
        openExplorer: () => explorer.show(),
        t,
      })}
      openRequest={searchRequest}
      // The views in the panel. Chosen there, a view is what the view switch
      // does — on the start page it changes the view in place, on the
      // results page it is a step Back returns from.
      views={views.map(({ c, n }) => (n === undefined ? { ctx: c } : { ctx: c, count: n }))}
      onPickView={(c) => goCtx(c)}
      q={q}
      setQ={setTyped}
      ctx={ctx}
      big={!started}
      onStart={start}
      preview={previewItems(ctx, typedQrows, typedRows, { t, valueLabel }, areaShow.place)}
      onPick={pick}
      folderRequest={folderRequest}
      folders={counts.folders}
      kinds={counts.kinds}
      recent={recent}
    />
  );

  const removeToken = (tokenToRemove: string): void => {
    const remaining = q
      .split(/\s+/)
      .filter((word) => word && word !== tokenToRemove)
      .join(" ");
    searchAgain(`${remaining} `.trimStart());
  };

  /**
   * Variant E: on a note page the link back, the file, the run or match bar
   * and the outline button form one group at the top of the note's
   * scrolling area, with the app's buttons and without the app bar.
   * Quarantine and file pages keep the plain layout. The head's height goes
   * to CSS.
   */
  const noteHeadInside = page === "note" && note !== null && !unknownSection;
  useHeadHeight(noteHead, noteHeadInside, noteFile);
  useListColumn(started && page === "list");

  const openFromWindow: OpenFromWindow = (file, id, close) =>
    guard(() => {
      close?.();
      setStarted(true);
      goCtx("all");
      if (id) {
        jump(file, id, "open-hit");
        return;
      }
      void fetchNote(adapter, { file }).then((n) => {
        const target = n?.note.sections[0]?.id;
        if (target) jump(file, target, "open-hit");
        else reloadAll();
      });
    });

  const showFolder = (path: string): void => explorer.show(path);
  /** From the explorer: the search in a folder, listed at once. */
  const searchIn = (folder: string): void =>
    guard(() => {
      intend(page === "list" && ctx === "all" ? "refine" : "open-results");
      setCtx("all");
      setSel(null);
      setSelQ(null);
      setQ(setFilter("", "folder", folder, { key: keyLabel, value: valueLabel }));
      setStarted(true);
    });
  const openRoles = (): void => w.setSettings("bundles");

  const brandButton = <BrandButton onHome={goHome} />;
  const explorerButton = <ExplorerButton onOpen={() => explorer.show()} />;
  const barActions = (
    <BarActions
      locale={props.locale}
      setLocale={switchLocale}
      person={props.person}
      openNotices={openOperationalNotices}
      settingsOpen={w.settings !== null}
      openSettings={w.setSettings}
    />
  );
  const sessionBar =
    session && run.sessionPos >= 0 ? (
      <SessionBar
        compact={noteHeadInside}
        kind={session.kind}
        position={run.sessionPos + 1}
        total={session.items.length}
        canPrev={run.canStep(-1)}
        canNext={run.canStep(1)}
        onPrev={() => run.step(-1)}
        onNext={() => run.step(1)}
      />
    ) : null;
  const hitBar =
    showHitBar && hits ? (
      <HitBar
        compact={noteHeadInside}
        position={hitIndex + 1}
        total={hits.length}
        onPrev={() => goHit(hitIndex - 1)}
        onNext={() => goHit(hitIndex + 1)}
      />
    ) : null;

  const detail = foreignSel ? (
    <ForeignFileDetail
      key={unaddressedKey(foreignSel.file)}
      adapter={adapter}
      item={foreignSel}
      sections={foreignText?.file === foreignSel.file ? foreignText.sections : []}
      onToast={showToast}
      onAdopted={() => {
        intend("settle");
        setSelQ(null);
        afterMutation(foreignSel.file);
      }}
    />
  ) : ctx === "quarantine" && qItem ? (
    <QuarantineDetail
      key={quarantineKey(qItem)}
      adapter={adapter}
      item={qItem}
      onToast={showToast}
      onDone={() => {
        afterMutation(qItem.file);
        if (session?.kind === "quarantine" && run.sessionPos >= 0) {
          run.finishEntry(session, quarantineKey(qItem));
          return;
        }
        intend("settle");
        setSelQ(null);
      }}
    />
  ) : ctx !== "quarantine" && shownOpen && sel ? (
    <NoteDetail
      adapter={adapter}
      open={shownOpen}
      sectionId={sel.id}
      editing={editing}
      reviewing={ctx === "review"}
      wide={wide}
      tocOpen={tocOpen}
      setTocOpen={setTocOpen}
      unsavedSectionId={leave.unsavedSectionId}
      hits={hits}
      suggestions={counts.suggestions}
      noteHead={noteHead}
      head={{
        ...(back.kind !== "start" ? { back: { label: backText, title: backWhere, onBack: goBack } } : {}),
        home: brandButton,
        run: sessionBar ?? hitBar ?? undefined,
        actions: barActions,
      }}
      jump={jump}
      guard={guard}
      setEditing={setEditing}
      reloadAll={reloadAll}
      afterMutation={afterMutation}
      onToast={showToast}
      onConfirmed={(id) => run.onConfirmed(shownOpen.note.file, id)}
      onShowFolder={showFolder}
      onOpenRoles={openRoles}
      onFileInbox={() => {
        w.setFilingStart(shownOpen.note.file);
        w.setFiling(true);
      }}
      onMoved={(to, ids) => {
        reloadAll();
        intend("settle");
        // Superseded: the section has a new id in the new note.
        setSel({ file: to, id: ids?.[sel.id] ?? sel.id });
      }}
    />
  ) : unknownSection ? (
    <UnknownSectionDetail
      onToSearch={() => {
        // Replace, not push: Back should not lead to a dead address.
        intend("settle");
        setSel(null);
        setCtx("all");
      }}
    />
  ) : openNote.status === "unavailable" && ctx !== "quarantine" ? (
    <NoteNotReadyDetail />
  ) : (
    // The note is still loading, or the entry was dealt with elsewhere. The
    // way on is the link back; the results page itself never comes here.
    <PendingDetail loading={openNote.status === "loading"} />
  );

  return (
    <div className={`app${docked ? " with-explorer" : ""}`}>
      <TooltipLayer />
      {!noteHeadInside && (
        <AppBar
          // Not above a single note or entry, nor while it loads: its path
          // leads into the explorer, and the key does (NoteBar).
          explorer={started && page !== "list" ? null : explorerButton}
          brand={started ? brandButton : null}
          search={started && page === "list" ? <div className="qbar2">{searchField}</div> : null}
          actions={barActions}
        />
      )}
      {started && page === "list" && (
        <ViewBar
          ctx={ctx}
          views={views}
          myArea={myArea}
          onPickView={goCtx}
          detail={listDetail}
          onDetail={(d) => {
            setListDetail(d);
            saveListDetail(d);
          }}
        />
      )}

      {!started ? (
        <StartPage
          ctx={ctx}
          views={views}
          myArea={myArea}
          searchField={searchField}
          counts={counts}
          place={areaShow.place}
          quarantineCount={quarantine.length}
          mayChangeAnywhere={mayChangeAnywhere}
          onPickView={goCtx}
          onOpenMine={openMine}
          onOpenStack={(c) => {
            goCtx(c);
            setStarted(true);
          }}
          onOpenRecent={(x) => openFromWindow(x.file, x.id)}
          onShowFolder={explorer.show}
          open={{
            edgeProposals: () => w.setDeciding(true),
            exceptionRequests: () => w.setApproving(true),
            lapsedExceptions: () => w.setLapsedOpen(true),
            inbox: () => w.setFiling(true),
            suggestions: () => w.setSuggestOpen(true),
            newNote: () => w.setNewNote(true),
          }}
        />
      ) : page === "list" ? (
        <ResultsPage
          ctx={ctx}
          detail={listDetail}
          listQ={listQ}
          lists={lists}
          listWaiting={listWaiting}
          showEmpty={showEmpty}
          listCount={listCount}
          unfilteredTotal={ctx === "quarantine" ? quarantine.length : found.unfilteredTotal}
          pageHeading={pageHeading}
          endNote={run.endNote}
          dismissEndNote={run.dismissEndNote}
          place={areaShow.place}
          groups={areaShow.groups}
          rightsOf={rightsLookup}
          onShowFolder={showFolder}
          onOpenRoles={openRoles}
          wholeNotes={listsWholeNotes(listParsed, ctx)}
          tokens={listQ
            .split(/\s+/)
            .filter((word) => word.indexOf(":") > 0 && !(listFolder && getFilter(word, "folder") === listFolder))}
          folder={listFolder}
          folders={counts.folders}
          // From the text the list answers, not from what stands half typed.
          onFolder={(path) => searchAgain(setFilter(listQ, "folder", path, { key: keyLabel, value: valueLabel }))}
          onChooseFolder={() => setFolderRequest((n) => n + 1)}
          onRemoveToken={removeToken}
          withheldImports={counts.withheldImports}
          reviewAll={reviewAll}
          onReviewAll={setReviewAll}
          receipt={Boolean(token)}
          unaddressed={token ? [] : foreignRows}
          onSelect={(file, id) => jump(file, id, "open-hit", hitsFor(file), reviewSession())}
          onSelectQuarantine={(key) => {
            intend("open-entry");
            setSelQ(key);
            // Unaddressed files ask for another act (adopt): not in the run.
            setSession(key.startsWith("unaddr:") ? null : quarantineSession());
          }}
          onShowAllQuarantine={() => {
            intend("settle");
            setToken(undefined);
            setSelQ(null);
          }}
          onClear={() => searchAgain("")}
          onGoAll={() => goCtx("all")}
        />
      ) : (
        // A note, a quarantine entry, an unaddressed file: the page alone.
        // No list beside it and no search above it; the way back is the
        // link, or the browser's Back.
        <div className="workbody page">
          {!noteHeadInside && (
            <PageBack
              title={backWhere}
              label={backText}
              onBack={goBack}
              {...(token && page === "quarantine"
                ? {
                    onAllQuarantine: () => {
                      intend("switch-context");
                      setToken(undefined);
                      setSelQ(null);
                    },
                  }
                : {})}
            />
          )}
          {!noteHeadInside && sessionBar}
          {!noteHeadInside && hitBar}
          {/* The note panel guards its ways out with the app's guard. */}
          <LeaveGuardProvider value={leave}>{detail}</LeaveGuardProvider>
        </div>
      )}

      {/* A dismissible reminder instead of a permanent header badge. */}
      {started && ctx !== "review" && pendingReview > 0 && !recallOff && (
        <RecallLine
          count={pendingReview}
          onOpen={() => {
            goCtx("review");
            setRecallOff(true);
          }}
          onDismiss={() => setRecallOff(true)}
        />
      )}
      {toast && (
        <div className={`statusline${toast.isError ? " err" : ""}`} role="status">
          {toast.message}
        </div>
      )}

      {explorer.open && (
        <Explorer
          adapter={adapter}
          person={props.person?.id}
          at={explorer.at}
          request={explorer.request}
          docked={docked}
          {...(mayDock
            ? {
                onPin: (pinned: boolean, at?: string) => {
                  pinExplorer(pinned);
                  explorer.show(at);
                },
              }
            : {})}
          openNote={
            page === "note" && note !== null && noteFile
              ? {
                  file: noteFile,
                  name: noteName({
                    file: noteFile,
                    noteTitle: note.title,
                    noteUntitled: !note.frontmatter.title,
                  }),
                  ...(sel ? { section: sel.id } : {}),
                  sections: note.sections.map((x) => ({ id: x.id, title: x.title, depth: x.depth })),
                }
              : undefined
          }
          counts={counts.overview?.folders}
          onClose={() => {
            // Closed beside the list it would be back at once.
            if (docked) pinExplorer(false);
            explorer.close();
          }}
          onOpen={(file, id) => {
            // A section of the note shown: a way within the page.
            if (id && page === "note" && file === noteFile) jump(file, id, "open-hit", hits, session);
            else openFromWindow(file, id);
          }}
          onSearchIn={searchIn}
          onFound={(path) => {
            if (path !== foundFolder) intend("find-folder");
            setFoundFolder(path);
          }}
          onNewNote={(folder) => {
            w.setNewNoteAt(folder);
            w.setNewNote(true);
          }}
          onOpenInbox={() => w.setFiling(true)}
          onOpenRoles={openRoles}
          onMutated={reloadAll}
          onToast={showToast}
        />
      )}
      <ShellWindows
        adapter={adapter}
        w={w}
        openFromWindow={openFromWindow}
        reloadAll={reloadAll}
        onToast={showToast}
        suggestions={counts.suggestions}
        onFiled={(filed) => {
          reloadAll();
          // The open note was filed: follow it to its new place, as after
          // «Move…»; the section ids stay.
          if (filed && sel && filed.from === sel.file) {
            intend("settle");
            setSel({ file: filed.to, id: sel.id });
          }
        }}
        person={props.person}
        locale={props.locale}
        setLocale={switchLocale}
        showCanonical={props.showCanonical}
        setShowCanonical={props.setShowCanonical}
        fullReloadCount={fullReloadCount}
      />
    </div>
  );
}
