import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from "react";
import { LeaveGuardProvider, useLeaveGuardState } from "./lib/leave-guard.js";
import { Menu } from "@ark-ui/react/menu";
import type { Adapter, NoteView, UnaddressedSection } from "./lib/adapter.js";
import { useOpenOperationalNotices } from "./lib/operational-notices.js";
import {
  corpusNoteOf,
  folderTree,
  reviewRows,
  hasOwnTitle,
  type EdgeBrief,
  type MentionBrief,
  type Row,
} from "./lib/corpus.js";
import type { TargetCandidate } from "./lib/edges.js";
import {
  I18nProvider,
  makeI18n,
  SWITCH_ORDER,
  LOCALE_NAMES,
  useI18n,
  type Locale,
} from "./lib/i18n.js";
import { Icon } from "./lib/icons.js";
import {
  addRecentSearch,
  loadLocale,
  loadRecentSearches,
  loadShowCanonical,
  saveLocale,
  saveShowCanonical,
} from "./lib/preferences.js";
import {
  CONTEXTS,
  getFilter,
  parseQuery,
  rewriteQuery,
  wordHits,
  MY_AREA,
  type Context,
  type ParsedQuery,
} from "./lib/query.js";
import { defaultCutoff } from "./lib/review.js";
import { loadNavRecord, saveNavRecord } from "./lib/nav-store.js";
import type { NavIntent, Route } from "./lib/route.js";
import {
  backLinkOf,
  currentNav,
  pageStateOf,
  snapshotOf,
  useRouteSync,
  type NavData,
  type NavSession,
} from "./lib/use-route.js";
import { useEditorData } from "./lib/use-editor-data.js";
import { PAGE_SIZE, useFoundRows } from "./lib/use-found-rows.js";
import { useOverview } from "./lib/use-overview.js";
import { useEdgeProposalCount } from "./lib/use-edge-proposal-count.js";
import { useExceptionCounts } from "./lib/use-exception-counts.js";
import { fetchNote, useOpenNote } from "./lib/use-open-note.js";
import { Blank } from "./panels/Blank.js";
import { NotePanel } from "./panels/NotePanel.js";
import { HitBar } from "./panels/HitBar.js";
import { SessionBar } from "./panels/SessionBar.js";
import { TooltipLayer } from "./lib/ui/Tooltips.js";
import { SectionLinkContext } from "./panels/Prose.js";
import { TocOverlay, TocSide } from "./panels/TocOverlay.js";
import { NoteBar } from "./panels/NoteBar.js";
import { jumpIntoView } from "./lib/ui/use-quick-return.js";
import { useHeadHeight } from "./lib/ui/use-head-height.js";
import { flashSection } from "./lib/ui/flash.js";
import { QuarantineDetail } from "./panels/QuarantinePanel.js";
import {
  ResultList,
  quarantineKey,
  unaddressedKey,
} from "./panels/ResultList.js";
import { UnaddressedPanel } from "./panels/UnaddressedPanel.js";
import {
  SearchField,
  type CommandAction,
  type PreviewItem,
} from "./panels/SearchField.js";
import {
  SETTINGS_CATEGORIES,
  SettingsModal,
  type SettingsCategory,
} from "./panels/SettingsModal.js";
import type { SignedInPerson } from "./lib/sign-in.js";
import { InboxFiling } from "./panels/InboxFiling.js";
import { EdgeProposals } from "./panels/EdgeProposals.js";
import { EdgeSuggestionsWindow } from "./panels/EdgeSuggestions.js";
import { useEdgeSuggestions } from "./lib/use-edge-suggestions.js";
import { ExceptionRequests } from "./panels/ExceptionRequests.js";
import { LapsedExceptions } from "./panels/LapsedExceptions.js";
import { NewNote } from "./panels/NewNote.js";
import { useMayChangeAnywhere, useMyArea } from "./lib/bundle-rights.js";
import { useAreaDisplay } from "./lib/area-display.js";

/**
 * The editor shell (editor-ux-konzept-18).
 *
 * Search is the centre. Before the first search a start page shows the views,
 * one large search field and a line per waiting stack. After it, the working
 * view shows the view switch and the search field above the result list.
 *
 * The shell holds navigation, the loaded data and the query string. Every
 * mutation goes through the adapter's MCP tools (actor "human" server-side);
 * there is no editor-only write path.
 */
export interface AppProps {
  adapter: Adapter;
  /** The signed-in person; absent without sign-in (ADR 0011). */
  person?: SignedInPerson;
  /** Test seam; otherwise read from the browser. */
  initialLocale?: Locale;
}

interface Toast {
  message: string;
  isError: boolean;
}

const TOAST_DURATION_MS = 3200;
const EMPTY_BRIEFS: Map<string, EdgeBrief[]> = new Map();
const EMPTY_MENTIONS: Map<string, MentionBrief[]> = new Map();
const EMPTY_IDS: Set<string> = new Set();

/** The token of a receipt URL (`/editor/quarantine/<token>`), if any. */
function receiptTokenFromUrl(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const match = window.location.pathname.match(
    /\/editor\/quarantine\/([^/?#]+)/,
  );
  // biome-ignore lint/style/noNonNullAssertion: group 1 of the pattern is not optional, so a match has it.
  return match ? decodeURIComponent(match[1]!) : undefined;
}

/**
 * Brings a section card and its list row into view, after rendering, and
 * marks the card briefly (flash.ts) — the same mark as the outline and the
 * match bar, so a hit opened from the results is found the same way.
 */
function scrollTo(id: string): void {
  window.setTimeout(() => {
    // A jump: it does not bring a hidden app bar back (variant E).
    jumpIntoView(document.getElementById(`sec-card-${id}`), {
      behavior: "smooth",
      block: "center",
    });
    flashSection(id);
    document
      .getElementById(`row-${id}`)
      ?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  }, 80);
}

/**
 * Wide enough for the outline as a column beside the note (≥ 1400 px). Below
 * that, the button beside the path opens it.
 */
function useWide(): boolean {
  const query = "(min-width: 1400px)";
  const get = (): boolean =>
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(query).matches;
  const [wide, setWide] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const m = window.matchMedia(query);
    const on = (): void => setWide(m.matches);
    m.addEventListener?.("change", on);
    return () => m.removeEventListener?.("change", on);
  }, []);
  return wide;
}

/**
 * True where a key belongs to what has the focus: text fields, selects and
 * editable text. Page shortcuts stay out of those.
 */
function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== "function") return false;
  if (el.isContentEditable) return true;
  return (
    el.closest('input, textarea, select, [contenteditable="true"]') !== null
  );
}

export function App(props: AppProps): JSX.Element {
  const [locale, setLocaleState] = useState<Locale>(
    () => props.initialLocale ?? loadLocale() ?? "de-CH",
  );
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
  const { t, valueLabel, formatDate } = useI18n();

  // A receipt URL skips the start page and opens quarantine on its one
  // section. Read once at mount, like the address of the page (§3 of
  // entwurf-seitenmodell.md): a hash and its history entry restore the page
  // after a reload or Back; no hash on a receipt URL keeps the receipt's way.
  const [initial] = useState(() => {
    const receipt = receiptTokenFromUrl();
    const nav = currentNav();
    const bareReceipt =
      receipt !== undefined && window.location.hash.replace(/^#\/?/, "") === "";
    const page = bareReceipt
      ? pageStateOf(
          { page: "list", ctx: "quarantine" },
          nav.state,
          "quarantine",
        )
      : // A malformed hash opens the start page, not a guess at what it meant.
        pageStateOf(nav.route ?? { page: "start" }, nav.state, "review");
    return { receipt, page };
  });
  const [token, setToken] = useState(initial.receipt);
  const [started, setStarted] = useState(initial.page.started);
  const [ctx, setCtx] = useState<Context>(initial.page.ctx);
  /** What the search field holds, as typed. */
  const [q, setTyped] = useState(initial.page.q);
  /**
   * The text the result list answers: set by Enter («Search now»), and by
   * every change of the text that is not typing (Back, a removed filter, a
   * cleared search). Typing alone leaves the list as it is
   * (docs/entwurf/suche-nach-bedeutung-im-editor.md#tfx-341cf45).
   */
  const [listQ, setListQ] = useState(initial.page.q);
  const setQ = useCallback((text: string): void => {
    setTyped(text);
    setListQ(text);
  }, []);
  const [mode, setMode] = useState<"simple" | "advanced">(initial.page.mode);
  /**
   * The note in view. `file` is missing after a deep link until the server
   * says which note holds the section (`noteFile` below).
   */
  const [sel, setSel] = useState<{ file?: string; id: string } | null>(
    initial.page.sel,
  );
  /** For `jump`, which is stable and must not ask about where it already is. */
  const selRef = useRef(sel);
  selRef.current = sel;
  /**
   * Whether the selected section is in work (editor, axes, relations) or
   * only scrolled to. A note opened from a list or a search is read first
   * («immer ist ein Abschnitt zum Bearbeiten geöffnet»);
   * the pen, the heading or «Edit» take a section into work, Escape or
   * «Close» hand it back. A review run opens its entries for reading too:
   * the entry stands open as a review
   * block with «Confirm and continue»; work only by «Edit».
   */
  const [editing, setEditing] = useState(false);
  const wide = useWide();
  // Every way that changes the section in work goes through `guard` (see
  // lib/leave-guard.tsx). The note panel guards its own ways out with it.
  const leave = useLeaveGuardState();
  const { guard } = leave;
  const [selQ, setSelQ] = useState<string | null>(initial.page.selQ);
  /** §4.3: the hit sections of the open note, from the results page. */
  const [hits, setHits] = useState<string[] | null>(initial.page.hits);
  /** §4.4: the review or quarantine session the open entry belongs to. */
  const [session, setSession] = useState<NavSession | null>(
    initial.page.session,
  );
  const [settings, setSettings] = useState<SettingsCategory | null>(null);
  /** «Einordnen»: the inbox window (InboxFiling.tsx). */
  const [filing, setFiling] = useState(false);
  /** The note «File…» was pressed in; the filing window starts there. */
  const [filingStart, setFilingStart] = useState<string | undefined>(undefined);
  /** «Kanten zu bestätigen»: its window (EdgeProposals.tsx, C5). */
  const [deciding, setDeciding] = useState(false);
  /** «Kantenvorschläge»: its window (EdgeSuggestions.tsx, ADR 0085). */
  const [suggestOpen, setSuggestOpen] = useState(false);
  /** «Ausnahmen zu genehmigen» and «… gelten nicht mehr»: their windows (E3b). */
  const [approving, setApproving] = useState(false);
  const [lapsedOpen, setLapsedOpen] = useState(false);
  /** «Neue Notiz»: the window that asks for the bundle first (NewNote.tsx). */
  const [newNote, setNewNote] = useState(false);
  const mayChangeAnywhere = useMayChangeAnywhere(props.adapter);
  /**
   * «My area» (ADR 0078): its path, null without one yet. Offered beside the
   * views once it exists; it is made in «New note».
   */
  const myArea = useMyArea(props.adapter);
  const areaShow = useAreaDisplay(props.adapter);
  const openOperationalNotices = useOpenOperationalNotices(props.adapter);
  const [recallOff, setRecallOff] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [recent, setRecent] = useState(loadRecentSearches);

  const showToast = useCallback((message: string, isError = false) => {
    setToast({ message, isError });
    window.setTimeout(() => setToast(null), TOAST_DURATION_MS);
  }, []);
  const showError = useCallback(
    (message: string) => showToast(message, true),
    [showToast],
  );

  // The reviewer's cut-off, sent to the server as `since`: for the counts
  // (directory_overview), the open note's waiting sections (note_context)
  // and a review run's check (find_sections with `sections`).
  const reviewSince = `${getFilter(listQ, "confirmed") || defaultCutoff()}T00:00:00Z`;
  const {
    quarantine,
    fullReloadCount,
    reloadAll,
    afterMutation,
    listReload,
    listAfterOwnWrite,
  } = useEditorData(adapter, {
    receiptToken: token,
    onError: showError,
  });

  /**
   * The note in view, from the server (`note_context`, Schritt 10, Stufe 4).
   * The stored file is a hint: by it when it still holds a note, else by
   * the section id (a deep link, a note moved since the entry was written).
   * Until Stufe 4 both were looked up in the notes loaded at start.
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
  const noteFile = sel ? (shownOpen?.file ?? (sel.file || undefined)) : undefined;
  // The titles of the notes opened in this tab, for the link back («←
  // Previous note “…”»). Until Stufe 4 every title was in hand from the
  // notes loaded at start; now the link back names a note seen before.
  const seenTitles = useRef(new Map<string, string>());
  if (shownOpen) seenTitles.current.set(shownOpen.file, shownOpen.note.title);
  const noteFileRef = useRef(noteFile);
  noteFileRef.current = noteFile;
  /** A note address whose section no readable note holds (§2.1). */
  const unknownSection =
    sel !== null && openNote.status === "missing" && ctx !== "quarantine";

  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  // Back, Forward or a typed address: take over what the entry holds. The
  // leave question has already been asked, by the hook, before this runs.
  const applyEntry = useCallback((route: Route, data: NavData | null) => {
    const next = pageStateOf(route, data, ctxRef.current);
    setStarted(next.started);
    setCtx(next.ctx);
    setQ(next.q);
    setMode(next.mode);
    setSel(next.sel);
    setSelQ(next.selQ);
    setHits(next.hits);
    setSession(next.session);
    if (next.sel) scrollTo(next.sel.id);
  }, [setQ]);
  const snapshot = snapshotOf(
    { started, ctx, q, mode, sel, selQ, hits, session },
    noteFile,
  );
  /** Which page is shown; the layout follows it (entwurf-seitenmodell.md §2). */
  const page = snapshot.route.page;
  const { intend, entryKey, from } = useRouteSync({
    snapshot,
    apply: applyEntry,
    leave,
  });

  // §7: a change of page moves the focus to the new page's main heading, so
  // a screen reader announces where one landed instead of staying on a
  // control that is gone. Only on a change of page: refining a search, or
  // the first render, must not take the focus from the search field.
  //
  // Another note is another page too (a relation followed); another section
  // of the same note is not. The heading of a note or an entry lives in its
  // panel, which knows nothing of pages (§6), so it is found in the page.
  const pageHeading = useRef<HTMLHeadingElement>(null);
  const pageId = page === "note" ? `note:${noteFile ?? ""}` : page;
  const shownPage = useRef(pageId);
  useEffect(() => {
    if (shownPage.current === pageId) return;
    shownPage.current = pageId;
    if (page === "list") {
      pageHeading.current?.focus();
      return;
    }
    if (page === "start") return;
    // A review run's entry takes the focus itself, on its own heading
    // (§6.7: «hat den Fokus»): the note panel does that,
    // and the title focused here as well would take it away again.
    if (page === "note" && ctxRef.current === "review") return;
    const timer = window.setTimeout(() => {
      // A note page's heading sits in its sticky group (variant E; small, after the path); a quarantine entry's in its own
      // head.
      const h1 = document.querySelector<HTMLElement>(
        ".workbody.page .notehead h1, .workbody.page .dhead h1",
      );
      if (!h1) return;
      h1.tabIndex = -1;
      // The section in view is scrolled to separately; the heading is sticky.
      h1.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [page, pageId]);

  // §7 names the window title, e.g. «aaa — Ergebnisse — taflux». It carries
  // no search text: browsers keep the title of every history entry in their
  // own history (Chromium's «History» database holds the
  // title of a hash entry), synced and kept past the session — exactly what
  // §2.1 keeps search text away from. A deviation from §7 as written; the
  // context alone is no secret.
  const ctxTitle = t(`ctx.${ctx}` as "ctx.all");
  //
  // The same holds for a note's title: it names the content («Kündigung
  // Müller» can be a note as well as a search), so a note page is titled
  // «Note — taflux». Also a deviation from §7, laid before the user.
  useEffect(() => {
    document.title =
      page === "list"
        ? t("title.results", { view: ctxTitle })
        : page === "note"
          ? t("title.page", { page: t("page.note") })
          : page === "quarantine" || page === "unaddressed"
            ? t("title.page", { page: t("ctx.quarantine") })
            : "taflux";
  }, [page, ctxTitle, t]);

  // A receipt names one section: open it directly.
  useEffect(() => {
    if (token && quarantine.length === 1) {
      intend("settle");
      // biome-ignore lint/style/noNonNullAssertion: inside `quarantine.length === 1`.
      setSelQ(quarantineKey(quarantine[0]!));
    }
  }, [token, quarantine, intend]);

  // A field starting with «/» holds a command (SearchField), not a search:
  // the list does not filter by it, and it is not kept as a recent search.
  const parsed = useMemo(() => parseQuery(q.startsWith("/") ? "" : q), [q]);
  const listParsed = useMemo(
    () => parseQuery(listQ.startsWith("/") ? "" : listQ),
    [listQ],
  );
  // The result list and the review list come from the server, one page at
  // a time (Schritt 10, Stufe 2).
  //
  // The list answers the text sent, ranked by meaning; the search panel
  // shows the literal hits of the text typed, at every key stroke
  // (docs/entwurf/suche-nach-bedeutung-im-editor.md#tfx-d8e30c2).
  const found = useFoundRows(adapter, {
    view: ctx,
    parsed: listParsed,
    cutoff: getFilter(listQ, "confirmed") || defaultCutoff(),
    locale: props.locale,
    reload: listReload,
    ownWrite: listAfterOwnWrite,
    enabled: ctx !== "quarantine",
    rank: "meaning",
    onError: showError,
  });
  const typedFound = useFoundRows(adapter, {
    view: ctx,
    parsed,
    cutoff: getFilter(q, "confirmed") || defaultCutoff(),
    locale: props.locale,
    reload: listReload,
    ownWrite: listAfterOwnWrite,
    enabled: ctx !== "quarantine",
    rank: "words",
    onError: showError,
  });
  const typedRows: Row[] = useMemo(() => typedFound.rows ?? [], [typedFound.rows]);
  const allRows: Row[] = useMemo(() => found.rows ?? [], [found.rows]);
  // The mixed list (docs/entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4):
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
  // The lines on precedence under each hit, from the server.
  const precedence = found.precedence;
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

  // The folder tree, the number of notes, the kinds and the notes with
  // text written past taflux: from the server (Schritt 10, Stufe 3).
  const overview = useOverview(adapter, {
    reload: listReload,
    ownWrite: listAfterOwnWrite,
    since: reviewSince,
    onError: showError,
  });
  // The own area's folder carries the IdP's id (ADR 0078): offered as
  // `@mine`, the folders inside it not at all.
  const folders = useMemo(
    () =>
      folderTree(overview?.folders ?? []).flatMap((f) =>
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
  const kinds = overview?.kinds ?? [];

  // From the server (Schritt 10).
  const pendingReview = overview?.review.waiting ?? 0;
  const withheldImports = overview?.review.withheld_imports ?? 0;
  const inboxCount = overview?.review.inbox ?? 0;
  const edgeProposals = useEdgeProposalCount(adapter, listReload);
  const suggestions = useEdgeSuggestions(adapter, listReload);

  const exceptionCounts = useExceptionCounts(adapter, listReload);
  // Text written past taflux needs the same human decision as quarantine, so
  // it is counted and listed there.
  const foreignFiles = overview?.unaddressed ?? [];
  const foreignCount = foreignFiles.reduce((n, f) => n + f.count, 0);
  const foreignRows = foreignFiles
    .filter((f) => {
      const haystack = `${f.title} ${f.file}`.toLowerCase();
      return listParsed.terms.every((w) => haystack.includes(w));
    })
    .map((f) => ({ file: f.file, title: f.title, count: f.count }));
  const tokens = listQ.split(/\s+/).filter((w) => w.indexOf(":") > 0);
  const hasTerms = listParsed.terms.length > 0;

  const preview: PreviewItem[] =
    ctx === "quarantine"
      ? typedQrows.map((x) => ({
          key: quarantineKey(x),
          title: x.title,
          sub: `${t("mark.blindBy")} ${x.quarantined_by ?? t("quar.unknownSource")}`,
          right: t("mark.noIndex"),
        }))
      : typedRows.map((r) => ({
          key: `${r.file}#${r.id}`,
          title: r.title,
          // The own area by name, never its id (ADR 0078); an untitled
          // note's title is its path.
          sub: `${areaShow.place(r.noteTitle)} · ${areaShow.place(r.folder)}#${r.id}`,
          // A quarantined section is in no index and waits for a person: say
          // so here too, not «open · current».
          right: r.state.quarantine
            ? `${t("ctx.quarantine")} · ${t("mark.noIndex")}`
            : `${valueLabel("reviewed", r.derived.trust)} · ${valueLabel("validity", r.state.validity)}`,
        }));

  /**
   * Opens a section. `intent` says which kind of move it is, and with it
   * whether Back returns here (route.ts `historyMode`).
   */
  const jump = useCallback(
    (
      file: string,
      id: string,
      intent: NavIntent,
      /** §4.3: the note's hits, when opened from the results page. */
      hitList?: string[] | null,
      /** §4.4: the review session, when opened from the review list. */
      nextSession?: NavSession | null,
    ) => {
      const current = selRef.current;
      const currentFile = noteFileRef.current;
      const here = current?.id === id && currentFile === file;
      // Taking into work is an act of its own; everything else opens to
      // read, a step of a review run too.
      const toEdit = intent === "focus-section" || intent === "create-section";
      // A run's entry is brought wholly into view by the note panel, which
      // knows how tall its review block is (`runSectionId`); centring it
      // here as well would scroll twice, in two directions.
      const runStep =
        intent === "review-step" || nextSession?.kind === "review";
      if (here) {
        if (toEdit) setEditing(true);
        if (!runStep) scrollTo(id);
      } else
        guard(() => {
          intend(intent, currentFile === file);
          if (intent !== "settle") setEditing(toEdit);
          setSelQ(null);
          setSel({ file, id });
          // Within the note the bar stays; any other way in has no hits.
          if (hitList !== undefined) setHits(hitList);
          else if (
            intent !== "focus-section" &&
            intent !== "create-section" &&
            intent !== "settle"
          ) {
            setHits(null);
          }
          // A review step stays in its session; within the note too.
          if (nextSession !== undefined) setSession(nextSession);
          else if (
            intent !== "focus-section" &&
            intent !== "create-section" &&
            intent !== "settle" &&
            intent !== "review-step"
          ) {
            setSession(null);
          }
          if (!runStep) scrollTo(id);
        });
    },
    [guard, intend],
  );

  /**
   * §4.4: a session starts where its list is opened: the entries in their
   * order now. Later changes to the list (a new entry, one confirmed in
   * another window) do not reorder it; they are skipped and counted.
   */
  const reviewSession = (from: Row[] = rows): NavSession | null =>
    ctx === "review" && from.length > 0
      ? {
          kind: "review",
          items: from.map((r) => `${r.file}#${r.id}`),
          mine: [],
        }
      : null;
  const quarantineSession = (): NavSession | null =>
    qrows.length > 0
      ? { kind: "quarantine", items: qrows.map(quarantineKey), mine: [] }
      : null;

  /**
   * The hits of one note on the results page, in file order — or null when
   * there is no bar to show: no search text (every section would be a
   * «hit»), one hit only, or a view with its own bar (review, quarantine;
   * step 5).
   */
  const hitsFor = (
    file: string,
    from: { text: string; rows: Row[] } = { text: listQ, rows: [...rows, ...similarRows] },
  ): string[] | null => {
    if (!from.text.trim() || ctx === "review" || ctx === "quarantine") return null;
    const mine = from.rows.filter((r) => r.file === file);
    if (new Set(mine.map((r) => r.id)).size < 2) return null;
    // In list order: literal lists come in file order, then document order.
    return mine.map((r) => r.id);
  };

  /**
   * A hit chosen in the search panel. The panel answers the text typed, so
   * the list takes that text over: Back from the note leads to its list.
   */
  const pick = (key: string): void => {
    setListQ(q);
    if (ctx === "quarantine") {
      intend("open-entry");
      setStarted(true);
      setSelQ(key);
      setSession(
        key.startsWith("unaddr:")
          ? null
          : typedQrows.length > 0
            ? { kind: "quarantine", items: typedQrows.map(quarantineKey), mine: [] }
            : null,
      );
      return;
    }
    setStarted(true);
    const i = key.lastIndexOf("#");
    const file = key.slice(0, i);
    jump(
      file,
      key.slice(i + 1),
      "open-hit",
      hitsFor(file, { text: q, rows: typedRows }),
      reviewSession(typedRows),
    );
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

  const start = (): void => {
    intend("open-results");
    setStarted(true);
    setListQ(q);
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

  /**
   * After a confirmation in the review view, opens (but does not confirm) the
   * next section. It is taken from the current order, which still contains the
   * confirmed row.
   */
  // ---- §4.4: review and quarantine runs ----------------------------------
  // What still waits now. A run's entries are checked against it: one that
  // left the list without the person (confirmed in another window, by an
  // agent) is skipped by ← → and counted apart at the end. The run asks the server for its own entries after every reload
  // (`find_sections` with `sections`), not the whole list; an entry not
  // asked about yet came from the list just now and counts as waiting.
  const [runCheck, setRunCheck] = useState<{
    asked: ReadonlySet<string>;
    still: ReadonlySet<string>;
  } | null>(null);
  const runItems = session?.kind === "review" ? session.items : null;
  const runItemsKey = runItems ? `${runItems.length}:${runItems[0] ?? ""}` : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked again after every reload (`listReload`) and when the run grows (`runItemsKey`); `runItems` and `listAfterOwnWrite` are read as they are then.
  useEffect(() => {
    if (!runItems) {
      setRunCheck(null);
      return;
    }
    let cancelled = false;
    const keys = [...runItems];
    void (async () => {
      const still = new Set<string>();
      for (let i = 0; i < keys.length; i += PAGE_SIZE) {
        const chunk = keys.slice(i, i + PAGE_SIZE).map((k) => {
          const j = k.lastIndexOf("#");
          return { file: k.slice(0, j), section_id: k.slice(j + 1) };
        });
        try {
          const res = await adapter.callTool("find_sections", {
            view: "review",
            since: reviewSince,
            sections: chunk,
            limit: PAGE_SIZE,
            ...(listAfterOwnWrite ? { fresh: true } : {}),
          });
          // Not answered: the last check stays (no entry looks gone).
          if (res.isError) return;
          const rows = (res.structuredContent?.rows ?? []) as { file: string; id: string }[];
          for (const r of rows) still.add(`${r.file}#${r.id}`);
        } catch {
          return;
        }
      }
      if (!cancelled) setRunCheck({ asked: new Set(keys), still });
    })();
    return () => {
      cancelled = true;
    };
    // Asked again after every reload, and when the run grows.
  }, [adapter, listReload, runItemsKey, reviewSince]);
  const reviewWaits = (key: string): boolean =>
    !runCheck?.asked.has(key) || runCheck.still.has(key);
  const quarantineOpen = useMemo(
    () => new Set(quarantine.map(quarantineKey)),
    [quarantine],
  );
  const sessionKey =
    session?.kind === "review" && page === "note" && sel && noteFile
      ? `${noteFile}#${sel.id}`
      : session?.kind === "quarantine" && page === "quarantine"
        ? selQ
        : null;
  const sessionPos =
    session && sessionKey ? session.items.indexOf(sessionKey) : -1;
  const waits = (s: NavSession, key: string): boolean =>
    !s.mine.includes(key) &&
    (s.kind === "review" ? reviewWaits(key) : quarantineOpen.has(key));
  /**
   * Where ← → may stop: what still waits, and — in review — what the person
   * confirmed in this run (shown, without «Confirm»). A
   * quarantine entry dealt with is gone, so there is nothing to show.
   */
  const reachable = (s: NavSession, key: string): boolean =>
    waits(s, key) || (s.kind === "review" && s.mine.includes(key));
  const stepTarget = (dir: 1 | -1): string | null => {
    if (!session || sessionPos < 0) return null;
    for (
      let i = sessionPos + dir;
      i >= 0 && i < session.items.length;
      i += dir
    ) {
      // biome-ignore lint/style/noNonNullAssertion: the loop keeps i within 0 and session.items.length - 1.
      if (reachable(session, session.items[i]!)) return session.items[i]!;
    }
    return null;
  };
  const openInRun = (s: NavSession, key: string): void => {
    if (s.kind === "review") {
      const i = key.lastIndexOf("#");
      jump(key.slice(0, i), key.slice(i + 1), "review-step", null, s);
    } else {
      intend("review-step");
      setSelQ(key);
      setSession(s);
    }
  };
  /** The closing message, counted apart. */
  const [endNote, setEndNote] = useState<string | null>(null);
  useEffect(() => {
    if (page !== "list") setEndNote(null);
  }, [page]);
  const endRun = (s: NavSession): void => {
    const done = s.mine.length;
    const elsewhere = s.items.filter(
      (k) => !s.mine.includes(k) && !waits(s, k),
    ).length;
    const skipped = s.items.length - done - elsewhere;
    const review = s.kind === "review";
    setEndNote(
      done === s.items.length
        ? t(review ? "session.reviewAll" : "session.doneAll", { count: done })
        : [
            t(review ? "session.reviewed" : "session.done", { count: done }),
            ...(skipped > 0 ? [t("session.skipped", { count: skipped })] : []),
            ...(elsewhere > 0
              ? [
                  t(
                    review
                      ? "session.reviewElsewhere"
                      : "session.doneElsewhere",
                    {
                      count: elsewhere,
                    },
                  ),
                ]
              : []),
          ].join(", "),
    );
    // Back to the list of the run; a replace, like every step of it.
    intend("review-step");
    setSession(null);
    setSel(null);
    setSelQ(null);
  };
  /**
   * An entry confirmed (review) or released/discarded (quarantine): on to the
   * next one that still waits, further on in the run. Entries left behind by
   * → stay behind; at the end of the run, the list and the message.
   */
  const finishEntry = (s: NavSession, key: string): void => {
    const next: NavSession = s.mine.includes(key)
      ? s
      : { ...s, mine: [...s.mine, key] };
    const from = s.items.indexOf(key);
    const ahead = next.items.slice(from + 1).find((k) => waits(next, k));
    if (ahead) openInRun(next, ahead);
    else endRun(next);
  };

  // A review run holds the entries of the list loaded when it started (100
  // a page, Entscheid 31). On reaching the last of them it asks the server
  // for the next ones of the same list and goes on.
  // From the first page again, not from an offset: entries confirmed in
  // the run have left the list, so an offset would skip as many.
  const extendingRun = useRef<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `reviewPage` reads the query of this render; a run keeps its list.
  useEffect(() => {
    if (session?.kind !== "review" || sessionPos < 0) return;
    if (sessionPos < session.items.length - 1) return;
    const mark = `${session.items.length}:${session.items[0] ?? ""}`;
    if (extendingRun.current === mark) return;
    extendingRun.current = mark;
    const held = session.items.length;
    const have = new Set(session.items);
    void (async () => {
      for (let offset = 0; ; offset += PAGE_SIZE) {
        const page = await reviewPage(offset, true);
        const fresh = page.map((r) => `${r.file}#${r.id}`).filter((k) => !have.has(k));
        if (fresh.length > 0) {
          setSession((s) =>
            s && s.kind === "review" && s.items.length === held
              ? { ...s, items: [...s.items, ...fresh] }
              : s,
          );
          return;
        }
        if (page.length < PAGE_SIZE) return;
      }
    })();
    // `reviewPage` reads the query of this render; a run keeps its list.
  }, [session, sessionPos]);

  // The list just reloaded, and the entry shown has left it without the
  // person: dealt with elsewhere (another window, an agent). It is skipped,
  // as §4.4 says, and counted apart at the end. Only a fresh list counts:
  // the empty one the app starts with would make every entry look gone.
  const firstRunCheck = useRef(runCheck);
  const firstQuarantine = useRef(quarantine);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs only when a list arrives (`runCheck`, `quarantine`); the run itself is read from this render.
  useEffect(() => {
    if (!session || sessionPos < 0 || !sessionKey) return;
    const fresh =
      session.kind === "review"
        ? runCheck !== null && runCheck !== firstRunCheck.current
        : quarantine !== firstQuarantine.current;
    if (!fresh) return;
    if (session.mine.includes(sessionKey) || waits(session, sessionKey)) return;
    const ahead = session.items
      .slice(sessionPos + 1)
      .find((k) => waits(session, k));
    if (ahead) openInRun(session, ahead);
    else endRun(session);
    // Runs when a list arrives; the rest is read from this render.
  }, [runCheck, quarantine]);

  const onConfirmed = (file: string, id: string): void => {
    if (ctx !== "review") return;
    if (session?.kind === "review" && sessionPos >= 0) {
      finishEntry(session, `${file}#${id}`);
      return;
    }
    const i = rows.findIndex((r) => r.file === file && r.id === id);
    const next = i >= 0 ? (rows[i + 1] ?? rows[i - 1] ?? null) : null;
    if (next) jump(next.file, next.id, "review-step");
    else {
      intend("review-step");
      setSel(null);
    }
  };

  const note: (NoteView & { title: string }) | null = shownOpen?.note ?? null;
  // Edges in both directions, links from other notes, contradictions: what
  // other notes store about this one, from the server with the note.
  const briefs = shownOpen?.edges ?? EMPTY_BRIEFS;
  const mentions = shownOpen?.mentions ?? EMPTY_MENTIONS;
  const contradicted = shownOpen?.contradicted ?? EMPTY_IDS;
  /**
   * The waiting sections of the open note with their queue row, in every
   * view: the reading view labels them by category and counts them at the
   * top.
   */
  // The note's queue rows, joined with the note itself; whether a
  // contradiction touches a section comes from the server with the note.
  const noteRows = useMemo(() => {
    if (!note) return undefined;
    // From the server with the note (`note_context` `review`, Schritt 10).
    const items = shownOpen?.file === note.file ? shownOpen.review : [];
    const out: Record<string, Row> = {};
    for (const r of reviewRows(items, { notes: [corpusNoteOf(note)] }, contradicted)) {
      out[r.id] = r;
    }
    return out;
  }, [note, shownOpen, contradicted]);
  const waitingRowsForNote = noteRows;
  const reviewByIdForNote = ctx === "review" ? noteRows : undefined;

  // The sections a new edge can point at, found as the person types (the
  // edge form): asked from the server since Stufe 4, by the same rule the
  // form used over every note loaded at start (`findTargets`).
  const searchTargets = useCallback(
    async (query: string, self: { file: string; id: string }): Promise<TargetCandidate[]> => {
      const words = query.split(/\s+/).filter(Boolean);
      if (words.length === 0) return [];
      const res = await adapter.callTool("find_sections", {
        target_words: words,
        except: { file: self.file, section_id: self.id },
        limit: 8,
      });
      if (res.isError) return [];
      const rows = (res.structuredContent?.rows ?? []) as Row[];
      return rows.map((r) => ({
        file: r.file,
        id: r.id,
        title: r.title,
        noteTitle: r.noteTitle,
        folder: r.folder,
      }));
    },
    [adapter],
  );

  // The three sections confirmed last (start page), from the server.
  const recentReviewed = overview?.recent ?? [];

  const qItem =
    ctx === "quarantine"
      ? qrows.find((x) => quarantineKey(x) === selQ)
      : undefined;
  const listEmpty =
    ctx === "quarantine"
      ? qrows.length === 0 && foreignRows.length === 0
      : rows.length === 0 && similarRows.length === 0;
  const unfilteredTotal =
    ctx === "quarantine" ? quarantine.length : found.unfilteredTotal;
  /** The count of the list: all matches on the server, not the rows loaded. */
  const listCount = ctx === "quarantine" ? qrows.length : found.total;
  // The mixed list counts its two blocks apart, in their headings
  // («Wortsuche · 3 von 18»). The list comes whole (at most 100 rows, one
  // page).
  const similarCount = mixed ? found.meaningRows.size : 0;
  const wordsCount = listCount - similarCount;

  const foreignSel =
    ctx === "quarantine" && selQ?.startsWith("unaddr:")
      ? foreignFiles.find((f) => unaddressedKey(f.file) === selQ)
      : undefined;
  // Its text written past taflux, read when it is opened (`read_note`
  // gives it to a person); until Stufe 3 from the notes loaded at start.
  const [foreignText, setForeignText] = useState<{
    file: string;
    sections: UnaddressedSection[];
  } | null>(null);
  const foreignFile = foreignSel?.file;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `listReload` is the trigger: the text is read again with every reload of the list.
  useEffect(() => {
    if (!foreignFile) return;
    let cancelled = false;
    void (async () => {
      const res = await adapter.callTool("read_note", { file: foreignFile });
      if (cancelled || res.isError) return;
      const view = res.structuredContent as { unaddressed?: UnaddressedSection[] } | undefined;
      setForeignText({ file: foreignFile, sections: view?.unaddressed ?? [] });
    })();
    return () => {
      cancelled = true;
    };
  }, [adapter, foreignFile, listReload]);

  // The outline of the open note, for the button and the side column.
  const tocSections = (note?.sections ?? []).map((x) => ({
    id: x.id,
    title: x.title,
    depth: x.depth,
  }));
  const tocReview = new Set(
    (note?.sections ?? [])
      .filter((x) => noteRows?.[x.id] !== undefined)
      .map((x) => x.id),
  );

  // A link to a section in a text being read: show that section, wherever
  // it lives.
  const followLink = (sectionId: string): void => {
    if (note?.sections.some((x) => x.id === sectionId)) {
      jump(note.file, sectionId, "follow-edge");
      return;
    }
    // Another note: the server says which (a link carries no file when it
    // points into another bundle).
    void fetchNote(adapter, { section_id: sectionId }).then((found) => {
      if (found) jump(found.file, sectionId, "follow-edge");
      else showToast(t("nav.unknownSection"), true);
    });
  };

  const renderDetail = (): JSX.Element => {
    if (foreignSel) {
      return (
        <div className="detail" key={unaddressedKey(foreignSel.file)}>
          <div className="dhead">
            <div>
              <h1>{foreignSel.title}</h1>
              <div className="p">{foreignSel.file}</div>
            </div>
          </div>
          <div className="dwrap">
            <UnaddressedPanel
              adapter={adapter}
              file={foreignSel.file}
              sections={
                foreignText?.file === foreignSel.file ? foreignText.sections : []
              }
              outsideBundles={foreignSel.outside_bundles ?? false}
              onToast={showToast}
              onAdopted={() => {
                intend("settle");
                setSelQ(null);
                afterMutation(foreignSel.file);
              }}
            />
          </div>
        </div>
      );
    }
    if (ctx === "quarantine" && qItem) {
      return (
        <QuarantineDetail
          key={quarantineKey(qItem)}
          adapter={adapter}
          item={qItem}
          onToast={showToast}
          onDone={() => {
            afterMutation(qItem.file);
            if (session?.kind === "quarantine" && sessionPos >= 0) {
              finishEntry(session, quarantineKey(qItem));
              return;
            }
            intend("settle");
            setSelQ(null);
          }}
        />
      );
    }
    if (ctx !== "quarantine" && note && sel) {
      // The outline button: at the right end of the head's row, where the
      // run's buttons are (before beside the path, where it was
      // not looked for). An outline of one entry shows nothing the page
      // does not already: neither button nor column then.
      const tocButton =
        tocSections.length > 1 ? (
          <TocOverlay
            sections={tocSections}
            open={tocOpen}
            onOpenChange={setTocOpen}
            onPick={showSection}
            activeId={editing ? sel.id : null}
            unsavedId={tocOpen ? leave.unsavedSectionId() : null}
            reviewIds={tocReview}
            contraIds={contradicted}
            hitIds={new Set(hits ?? [])}
          />
        ) : undefined;
      return (
        <SectionLinkContext.Provider value={followLink}>
          <NotePanel
            key={note.file}
            adapter={adapter}
            note={note}
            noteTitle={note.title}
            activeSectionId={editing ? sel.id : null}
            tocSide={
              wide && tocSections.length > 1 ? (
                <TocSide
                  sections={tocSections}
                  onPick={showSection}
                  activeId={editing ? sel.id : null}
                  unsavedId={null}
                  reviewIds={tocReview}
                  contraIds={contradicted}
                  hitIds={new Set(hits ?? [])}
                />
              ) : undefined
            }
            // In a run too, since its entries open for reading.
            onStopEditing={() => guard(() => setEditing(false))}
            onFinishEditing={() => setEditing(false)}
            waitingIds={tocReview}
            suggestions={suggestions}
            onSuggestionDecided={reloadAll}
            {...(waitingRowsForNote ? { waitingRows: waitingRowsForNote } : {})}
            contradictedIds={contradicted}
            mentions={mentions}
            runSectionId={ctx === "review" ? sel.id : null}
            edgeBriefs={briefs}
            searchTargets={searchTargets}
            // Variant E: the sticky group at the top of the note's scrolling
            // area — app bar, then the one line that stays.
            // The file's lines (path, title, outline, «Move…»)
            // join the group, in the row of the link back, so the outline
            // is in reach wherever one is.
            stickyHead={(fileLine) => (
              // B2: one row, no app bar above it. At its start
              // the way back, or the brand when there is none (a direct
              // link); its buttons at the end.
              <div className="notehead" ref={noteHead}>
                <NoteBar
                  {...(back.kind !== "start"
                    ? { backLabel, onBack: goBack }
                    : { home: brandButton })}
                  backNavLabel={t("back.nav")}
                  run={sessionBar ?? hitBar ?? undefined}
                  file={fileLine}
                  actions={barActions}
                  {...(tocButton && !(wide && tocSections.length > 1)
                    ? { toc: tocButton }
                    : {})}
                  side={wide && tocSections.length > 1}
                />
              </div>
            )}
            onSectionFocus={(id) => jump(note.file, id, "focus-section")}
            onJump={(file, id) => jump(file, id, "follow-edge")}
            onMutated={() => afterMutation(note.file)}
            onToast={showToast}
            reviewing={ctx === "review"}
            outsideBundles={shownOpen?.outsideBundles ?? false}
            uncommitted={shownOpen?.uncommitted ?? false}
            {...(reviewByIdForNote ? { reviewRows: reviewByIdForNote } : {})}
            onConfirmed={(id) => onConfirmed(note.file, id)}
            onFileInbox={() => {
              setFilingStart(note.file);
              setFiling(true);
            }}
            onMoved={(to, ids) => {
              reloadAll();
              intend("settle");
              // Superseded: the section has a new id in the new note.
              setSel({ file: to, id: ids?.[sel.id] ?? sel.id });
            }}
          />
        </SectionLinkContext.Provider>
      );
    }
    if (unknownSection) {
      return (
        <div className="detail">
          <div className="empty" data-testid="unknown-section">
            <p>{t("nav.unknownSection")}</p>
            <button
              type="button"
              className="linkish"
              onClick={() => {
                // Replace, not push: Back should not lead to a dead address.
                intend("settle");
                setSel(null);
                setCtx("all");
              }}
            >
              {t("nav.toSearch")}
            </button>
          </div>
        </div>
      );
    }
    // An entry or a note that is not (yet) there: the note is still
    // loading, or the entry was dealt with elsewhere. The list beside it is
    // the way on; the results page itself never comes here.
    return (
      <div className="detail">
        {openNote.status === "loading" && (
          <p className="hintline">{t("app.loading")}</p>
        )}
      </div>
    );
  };

  /**
   * The results page shows its empty state instead of an empty list: the two
   * causes (stack done, or the narrowing hides everything) are worded apart
   * there. Not when the list carries a note of its own that would be lost: a
   * receipt, or imports withheld from review.
   */
  /** The list has its first answer (quarantine: its own list, at once). */
  const listReady = ctx === "quarantine" ? true : found.rows !== null;
  /**
   * The list does not answer the field: other text typed and not sent
   * (`stale`), or the answer to the text sent still on its way
   * (`searching`). An empty field, a command and the help leave the list as
   * it was, sharp.
   */
  const typedText = q.trim();
  const listWaiting: "stale" | "searching" | undefined =
    ctx !== "quarantine" && found.searching
      ? "searching"
      : typedText !== "" &&
          typedText !== "?" &&
          !typedText.startsWith("/") &&
          typedText !== listQ.trim()
        ? "stale"
        : undefined;
  const showEmpty =
    listEmpty &&
    listReady &&
    listWaiting !== "searching" &&
    !token &&
    !(ctx === "review" && withheldImports > 0);

  // The list's scroll position per history entry: for Back from a note (the
  // list is rebuilt) and for a reload of the tab (§3.3). Restored once each
  // time the list appears: afterwards the person's own scrolling counts.
  const restoredFor = useRef<string | null>(null);
  const listLength = ctx === "quarantine" ? qrows.length : rows.length + similarRows.length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `page` is the trigger: see the comment at the list of dependencies.
  useEffect(() => {
    if (!started || !entryKey) return;
    const el = document.querySelector<HTMLElement>(".workbody .rlist .rows");
    // No list on this page (a note since step 3): the list shown next is a
    // new one and starts at the top, so it needs restoring even for an entry
    // restored before. Without this, Back from a note left the list at 0.
    if (!el) {
      restoredFor.current = null;
      return;
    }
    if (restoredFor.current !== entryKey && listLength > 0) {
      const saved = loadNavRecord(entryKey).listScroll;
      if (saved !== undefined) el.scrollTop = saved;
      restoredFor.current = entryKey;
    }
    let frame = 0;
    const onScroll = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        saveNavRecord(entryKey, { listScroll: el.scrollTop }),
      );
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
    // `page` too: whether the list is shown follows it, and `entryKey` can
    // change one render earlier. Without it, the effect ran once with no list
    // (still the note page), and when the list came it did not run again:
    // the list started at 0, and the note's row brought into view
    // («nearest») left it at the row's edge instead of where one left
    // (5 to 11 of 20 runs).
  }, [started, entryKey, listLength, page]);

  /**
   * §4.1: the link back, named after where one came from. It does what the
   * browser's Back button does, leave question included (the hook asks at
   * `popstate`). Without an origin (a deep link) there is no step back inside
   * the editor, so it goes to the start page instead of leaving the app.
   */
  const back = backLinkOf(from);
  const backLabel = ((): string => {
    if (back.kind === "start") return t("back.start");
    if (back.kind === "note") {
      const title = back.file ? seenTitles.current.get(back.file) : undefined;
      return title ? t("back.note", { title }) : t("back.notePlain");
    }
    if (!back.q.trim()) return t(`ctx.${back.ctx}` as "ctx.all");
    // The count only where it is the count of that search: the list the
    // person left, with the same text and view.
    return back.q === listQ && back.ctx === ctx
      ? t("back.results", { q: back.q, count: listCount })
      : t("back.resultsPlain", { q: back.q });
  })();
  const goBack = (): void => {
    if (from) {
      window.history.back();
      return;
    }
    guard(() => {
      intend("home");
      setStarted(false);
      setSel(null);
      setSelQ(null);
      setQ("");
    });
  };

  // Enter always searches, even with one hit; a hit opens by choosing it in
  // the search panel (↓ then Enter) or in the list
  // (docs/entwurf/suche-nach-bedeutung-im-editor.md#tfx-341cf45).

  /**
   * §4.3: which hit the bar stands on. It starts at the section opened and
   * moves with ↑ / ↓; it is not the section in work, since the bar does not
   * take sections into work. Not kept in the entry: after a reload the bar
   * starts again at the section in the address.
   */
  const [hitAt, setHitAt] = useState<string | null>(null);
  const hitKey = hits?.join() ?? "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new set of hits or another note is the trigger: the bar starts again at the section opened.
  useEffect(() => setHitAt(null), [hitKey, noteFile]);
  const showHitBar =
    page === "note" && hits !== null && hits.length > 1 && note !== null;
  const hitIndex = ((): number => {
    if (!hits) return 0;
    const at = hits.indexOf(hitAt ?? sel?.id ?? "");
    return Math.max(at, 0);
  })();
  /**
   * Brings a section into view and marks it briefly, so the eye finds where
   * the page moved to. Takes nothing into work. Shared by the match bar and
   * the table of contents.
   */
  const showSection = (id: string): void => {
    const card = document.getElementById(`sec-card-${id}`);
    jumpIntoView(card, { behavior: "smooth", block: "center" });
    flashSection(id);
  };
  const goHit = (index: number): void => {
    const id = hits?.[index];
    if (!id) return;
    setHitAt(id);
    showSection(id);
  };

  // §4.5: the table of contents. Alt+I opens and closes it (`e.code`, since
  // Option+I is a dead key on a Mac), not in a
  // text field or the editor — Escape leaves the text first.
  const [tocOpen, setTocOpen] = useState(false);
  /** The sticky group of a note page (variant E). */
  const noteHead = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another page or note is the trigger: it closes the table of contents.
  useEffect(() => setTocOpen(false), [page, noteFile]);
  useEffect(() => {
    if (page !== "note") return;
    const onKey = (e: KeyboardEvent): void => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.code !== "KeyI" || isTyping(e.target)) return;
      e.preventDefault();
      setTocOpen((o) => !o);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [page]);

  // §10.1: Alt+↑ / Alt+↓ move the match bar. Not where
  // the keys mean something else: in a text field, a select (Alt+↓ opens it)
  // or the editor (Option+↑/↓ moves by paragraph on a Mac). Read off
  // `e.code`, not `e.key`: with Option held, a Mac keyboard reports other
  // characters for some keys.
  const goHitRef = useRef(goHit);
  goHitRef.current = goHit;
  const hitIndexRef = useRef(hitIndex);
  hitIndexRef.current = hitIndex;
  useEffect(() => {
    if (!showHitBar) return;
    const onKey = (e: KeyboardEvent): void => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.code !== "ArrowUp" && e.code !== "ArrowDown") return;
      if (isTyping(e.target)) return;
      e.preventDefault();
      goHitRef.current(hitIndexRef.current + (e.code === "ArrowUp" ? -1 : 1));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [showHitBar]);

  // ⌘K / Ctrl+K on a page without a search field (a note, a quarantine
  // entry, an unaddressed file): to the results page of the same view, with
  // the search open. The search field handles ⌘K itself where it exists, so
  // this listens only where it does not; one key, one meaning: «search».
  const [searchRequest, setSearchRequest] = useState(0);
  const onDetailPage = page !== "list" && page !== "start";
  useEffect(() => {
    if (!onDetailPage) return;
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "k") return;
      e.preventDefault();
      guard(() => {
        intend("open-results");
        setSel(null);
        setSelQ(null);
        setSearchRequest((n) => n + 1);
      });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onDetailPage, guard, intend]);
  // Spent once the results page shows it: otherwise every later search field
  // (after Back, say) would mount with the request and open by itself.
  useEffect(() => {
    if (page === "list" && searchRequest !== 0) {
      const timer = window.setTimeout(() => setSearchRequest(0), 0);
      return () => window.clearTimeout(timer);
    }
  }, [page, searchRequest]);

  const pendingCount = (c: Context): number | undefined => {
    if (c === "review") return pendingReview;
    if (c === "quarantine") return quarantine.length + foreignCount;
    return undefined;
  };

  /**
   * One page of the review stack as it stands, without words or filters:
   * for a run started from the command mode, and for a run that has come
   * to the end of what it holds (Schritt 10).
   */
  const reviewPage = async (offset: number, withQuery = false): Promise<Row[]> => {
    const res = await adapter.callTool("find_sections", {
      ...(withQuery ? { words: listParsed.terms, filters: listParsed.filters } : {}),
      view: "review",
      since: `${getFilter(listQ, "confirmed") || defaultCutoff()}T00:00:00Z`,
      locale: props.locale,
      offset,
      limit: PAGE_SIZE,
    });
    if (res.isError) return [];
    return (res.structuredContent?.rows ?? []) as Row[];
  };

  /**
   * Runs started from the command mode («/»): the first waiting
   * entry, opened as the start of a run over the whole stack — what «Review
   * stack waiting — Open» leads to, one step further. Only when something
   * waits.
   */
  const startReviewRun = async (): Promise<void> => {
    // The stack's first page from the server (Stufe 4); the run loads more
    // when it gets to the end of what it has.
    const stack = await reviewPage(0);
    const first = stack[0];
    if (!first) return;
    guard(() => {
      intend("open-hit");
      setStarted(true);
      setCtx("review");
      setQ("");
      setSelQ(null);
      setHits(null);
      setSel({ file: first.file, id: first.id });
      setSession({
        kind: "review",
        items: stack.map((r) => `${r.file}#${r.id}`),
        mine: [],
      });
      scrollTo(first.id);
    });
  };
  const startQuarantineRun = (): void => {
    const first = quarantine[0];
    if (!first) return;
    guard(() => {
      intend("open-entry");
      setStarted(true);
      setCtx("quarantine");
      setQ("");
      setSel(null);
      setSelQ(quarantineKey(first));
      setSession({
        kind: "quarantine",
        items: quarantine.map(quarantineKey),
        mine: [],
      });
    });
  };
  const commandActions: CommandAction[] = [
    ...(pendingReview > 0
      ? [
          {
            id: "run-review",
            group: "process" as const,
            label: t("proc.review"),
            count: pendingReview,
            keywords: `${t("ctx.review")} review`,
            run: startReviewRun,
          },
        ]
      : []),
    ...(quarantine.length > 0
      ? [
          {
            id: "run-quarantine",
            group: "process" as const,
            label: t("proc.quarantine"),
            count: quarantine.length,
            keywords: `${t("ctx.quarantine")} quarantine`,
            run: startQuarantineRun,
          },
        ]
      : []),
    // What hides in the settings, findable by its name.
    ...SETTINGS_CATEGORIES.map((c) => ({
      id: `set-${c}`,
      group: "settings" as const,
      label: t(`set.${c}` as "set.profile"),
      keywords: `${t("app.settings")} settings ${c}`,
      run: () => setSettings(c),
    })),
  ];

  const searchField = (
    <SearchField
      actions={commandActions}
      openRequest={searchRequest}
      // Idea A: the views in the panel. Chosen there, a view is what the
      // view switch does — on the start page it changes the view in place,
      // on the results page it is a step Back returns from.
      views={CONTEXTS.map((c) => {
        const n = pendingCount(c);
        return n === undefined ? { ctx: c } : { ctx: c, count: n };
      })}
      onPickView={(c) => goCtx(c)}
      q={q}
      setQ={setTyped}
      ctx={ctx}
      mode={mode}
      setMode={setMode}
      big={!started}
      onStart={start}
      preview={preview}
      onPick={pick}
      folders={folders}
      totalNotes={overview?.notes ?? 0}
      kinds={kinds}
      recent={recent}
    />
  );

  const ctxButtons = CONTEXTS.map((c) => ({ c, n: pendingCount(c) }));

  const removeToken = (tokenToRemove: string): void => {
    const remaining = q
      .split(/\s+/)
      .filter((w) => w && w !== tokenToRemove)
      .join(" ");
    setQ(`${remaining} `.trimStart());
  };

  // The list: the whole results page. Nothing is open beside it any more
  // (milestone 4d), so no row is marked as the open one.
  const resultList =
    ctx !== "quarantine" && found.unavailable && found.rows === null ? (
      // The directory is not ready yet (Entscheid 32): said, and asked
      // again shortly by the list itself.
      <div className="rlist">
        <div className="empty-list" role="status">
          {t("srv.directory_unavailable")}
        </div>
      </div>
    ) : listReady || ctx === "quarantine" ? (
      <ResultList
        ctx={ctx}
        place={areaShow.place}
        rows={rows}
        quarantine={qrows}
        selected={null}
        onSelect={(file, id) =>
          jump(file, id, "open-hit", hitsFor(file), reviewSession())
        }
        onSelectQuarantine={(key) => {
          intend("open-entry");
          setSelQ(key);
          // Unaddressed files ask for another act (adopt): not in the run.
          setSession(key.startsWith("unaddr:") ? null : quarantineSession());
        }}
        hasTerms={hasTerms}
        tokens={tokens}
        onRemoveToken={removeToken}
        withheld={withheldImports}
        receipt={Boolean(token)}
        unaddressed={token ? [] : foreignRows}
        {...(precedence ? { precedence } : {})}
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
              // biome-ignore lint/style/noNonNullAssertion: inside `mixed`, which holds only if found.compact is set.
              ...(!showAllMixed && allRows.length > found.compact!
                ? {
                    showAll: {
                      ...hiddenMixed,
                      onShow: () => setShowAllMixed(true),
                    },
                  }
                : {}),
            }
          : {})}
        {...(ctx !== "quarantine" &&
        allRows.length < found.total &&
        (!mixed || showAllMixed)
          ? {
              more: {
                remaining: found.total - allRows.length,
                loading: found.loadingMore,
                onMore: found.loadMore,
              },
            }
          : {})}
        behind={ctx !== "quarantine" && found.behind}
        meaningUnavailable={ctx !== "quarantine" && found.meaningUnavailable}
        {...(ctx !== "quarantine" && found.offerThorough && !listWaiting
          ? { thorough: { onSearch: found.searchThoroughly } }
          : {})}
        {...(listWaiting ? { waiting: listWaiting } : {})}
        onShowAllQuarantine={() => {
          intend("settle");
          setToken(undefined);
          setSelQ(null);
        }}
      />
    ) : (
      <div className="rlist">
        <div className="empty-list">{t("app.loading")}</div>
      </div>
    );

  /**
   * Variant E: on a note page the app bar, the link
   * back, the file, the run or match bar and the outline button form one
   * group at the top of the note's scrolling area. Quarantine and file pages
   * keep the plain layout.
   *
   * The whole group stays.
   * Its 48 px are not worth that. The head's height goes to CSS instead.
   */
  const noteHeadInside = page === "note" && note !== null && !unknownSection;
  useHeadHeight(noteHead, noteHeadInside, noteFile);
  useListColumnUnderView(started && page === "list");
  /**
   * The results page's view and search: in the app bar's own row, between
   * the brand and the buttons. View and search text define the result
   * together, so they sit side by side.
   */
  const listSearch =
    started && page === "list" ? (
      <div className="qbar2">
        <div className="viewcell">
          {/* Ark menu: keyboard-operable, closes on Escape or a click
                  outside, not on the pointer merely leaving it. */}
          <Menu.Root
            lazyMount
            unmountOnExit
            positioning={{ placement: "bottom-start", gutter: 4 }}
          >
            <Menu.Trigger className="viewbtn" title={t("app.viewPick")}>
              {t(`ctx.${ctx}` as "ctx.all")}
              <Icon name="chevDown" size={12} />
            </Menu.Trigger>
            <Menu.Positioner>
              <Menu.Content className="viewmenu">
                <Menu.RadioItemGroup
                  value={ctx}
                  onValueChange={(d) => goCtx(d.value as Context)}
                >
                  {ctxButtons.map(({ c, n }) => (
                    <Menu.RadioItem key={c} value={c} asChild>
                      <button type="button" className={ctx === c ? "on" : ""}>
                        {t(`ctx.${c}` as "ctx.all")}
                        {n !== undefined && <span className="n">{n}</span>}
                      </button>
                    </Menu.RadioItem>
                  ))}
                  {(typeof myArea === "string" || ctx === "mine") && (
                    <>
                      <Menu.Separator className="viewmenu-sep" />
                      <Menu.RadioItem value="mine" asChild>
                        <button
                          type="button"
                          data-testid="my-area"
                          className={ctx === "mine" ? "on" : ""}
                        >
                          {t("ctx.mine")}
                        </button>
                      </Menu.RadioItem>
                    </>
                  )}
                </Menu.RadioItemGroup>
              </Menu.Content>
            </Menu.Positioner>
          </Menu.Root>
        </div>
        <div className="searchcell">{searchField}</div>
      </div>
    ) : null;
  // The brand (the way home) and the bar's buttons, apart: the app bar puts
  // them at its ends; a note page puts them into its one head row (B2), where
  // the brand stands only if there is no way back.
  const brandButton = (
    <button
      type="button"
      className="brand"
      title={t("app.home")}
      onClick={() =>
        guard(() => {
          intend("home");
          setStarted(false);
          setSel(null);
          setSelQ(null);
          setQ("");
        })
      }
    >
      taflux<i>.</i>
    </button>
  );
  const barActions = (
    <div className="qact">
      <button
        type="button"
        className={`iconbtn${settings ? " on" : ""}`}
        title={t("app.settings")}
        aria-label={t("app.settings")}
        // The button's name replaces its content for a screen reader, so the
        // count is read as its description; without, it is not read at all.
        {...(openOperationalNotices !== undefined && openOperationalNotices > 0
          ? { "aria-describedby": "app-opnotice-count" }
          : {})}
        onClick={() => setSettings("bundles")}
      >
        <Icon name="gear" />
        {/* Open operational notices, admins only (ADR 0065). */}
        {openOperationalNotices !== undefined && openOperationalNotices > 0 && (
          <span className="opnotice-count">
            <span aria-hidden="true">{openOperationalNotices}</span>
            <span className="sr-only" id="app-opnotice-count">
              {t("ops.openCount", { count: openOperationalNotices })}
            </span>
          </span>
        )}
      </button>
      {/* A menu, so reaching a language does not mean clicking through the
          others. The trigger is «DE», without a caret: the bar's buttons
          have none, and a two-letter code under a pointer reads as a choice.
          Each language is named in itself. */}
      <Menu.Root
        lazyMount
        unmountOnExit
        positioning={{ placement: "bottom-end", gutter: 6 }}
      >
        <Menu.Trigger
          className="iconbtn lang"
          title={t("app.language")}
          aria-label={t("app.language")}
        >
          {props.locale.slice(0, 2).toUpperCase()}
        </Menu.Trigger>
        <Menu.Positioner>
          <Menu.Content className="viewmenu langmenu">
            <Menu.RadioItemGroup
              value={props.locale}
              onValueChange={(d) => switchLocale(d.value as Locale)}
            >
              {SWITCH_ORDER.map((l) => (
                <Menu.RadioItem key={l} value={l} asChild>
                  <button
                    type="button"
                    lang={l}
                    className={props.locale === l ? "on" : ""}
                  >
                    {LOCALE_NAMES[l]}
                    <span className="n">{l.slice(0, 2).toUpperCase()}</span>
                  </button>
                </Menu.RadioItem>
              ))}
            </Menu.RadioItemGroup>
          </Menu.Content>
        </Menu.Positioner>
      </Menu.Root>
      {/* Opens the settings: who is signed in, with which groups. */}
      <button
        type="button"
        className="avatar"
        title={
          props.person
            ? `${t("app.account")}: ${props.person.name}`
            : t("app.account")
        }
        aria-label={
          props.person
            ? `${t("app.account")}: ${props.person.name}`
            : t("app.account")
        }
        onClick={() => setSettings("profile")}
      >
        <Icon name="person" size={16} />
      </button>
    </div>
  );
  const appBar = (
    <header className={listSearch ? "qbar with-search" : "qbar"}>
      {started && brandButton}
      {listSearch}
      {barActions}
    </header>
  );
  const sessionBar =
    session && sessionPos >= 0 ? (
      <SessionBar
        compact={noteHeadInside}
        kind={session.kind}
        position={sessionPos + 1}
        total={session.items.length}
        canPrev={stepTarget(-1) !== null}
        canNext={stepTarget(1) !== null}
        onPrev={() => {
          const k = stepTarget(-1);
          if (k) openInRun(session, k);
        }}
        onNext={() => {
          const k = stepTarget(1);
          if (k) openInRun(session, k);
        }}
      />
    ) : null;
  const hitBar = showHitBar ? (
    <HitBar
      compact={noteHeadInside}
      position={hitIndex + 1}
      // biome-ignore lint/style/noNonNullAssertion: the hit bar is built only under showHitBar, which requires hits !== null.
      total={hits!.length}
      query={listQ.trim()}
      onPrev={() => goHit(hitIndex - 1)}
      onNext={() => goHit(hitIndex + 1)}
      // Closing changes the entry, it adds no step (replace).
      onClose={() => setHits(null)}
    />
  ) : null;

  return (
    <div className="app">
      <TooltipLayer />
      {!noteHeadInside && appBar}

      {!started ? (
        <main className="home">
          <div className="homeinner">
            <div className="homebrand">
              taflux<i>.</i>
            </div>
            {/* biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader. */}
            <div className="ctxpick" role="group" aria-label={t("home.lead")}>
              {ctxButtons.map(({ c, n }) => (
                <button
                  type="button"
                  key={c}
                  className={`ctxopt${ctx === c ? " on" : ""}`}
                  aria-pressed={ctx === c}
                  onClick={() => goCtx(c)}
                >
                  <span className="lbl">{t(`ctx.${c}` as "ctx.all")}</span>
                  {n !== undefined && n > 0 && <span className="n">{n}</span>}
                </button>
              ))}
              {typeof myArea === "string" && (
                <button
                  type="button"
                  className={`ctxopt ctxarea${ctx === "mine" ? " on" : ""}`}
                  aria-pressed={ctx === "mine"}
                  data-testid="my-area"
                  onClick={openMine}
                >
                  <span className="lbl">{t("ctx.mine")}</span>
                </button>
              )}
            </div>
            <div className="homesearch">{searchField}</div>

            {/* One line per waiting stack: what waits, why, and a way in. */}
            <div className="stacks">
              {pendingReview > 0 && (
                <div className="stackbar">
                  <span>
                    <b>
                      {pendingReview} {t("ctx.review")}
                    </b>{" "}
                    — {t("home.reviewWhy")}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      goCtx("review");
                      setStarted(true);
                    }}
                  >
                    {t("home.startReview")}
                  </button>
                </div>
              )}
              {quarantine.length > 0 && (
                <div className="stackbar">
                  <span>
                    <b>
                      {quarantine.length} {t("ctx.quarantine")}
                    </b>{" "}
                    — {t("home.quarWhy")}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      goCtx("quarantine");
                      setStarted(true);
                    }}
                  >
                    {t("home.startQuar")}
                  </button>
                </div>
              )}
              {foreignCount > 0 && (
                <div className="stackbar">
                  <span>
                    <b>{t("un.home", { count: foreignCount })}</b> —{" "}
                    {t("un.homeWhy")}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      goCtx("quarantine");
                      setStarted(true);
                    }}
                  >
                    {t("un.homeOpen")}
                  </button>
                </div>
              )}
              {/* Only with something to decide: the server lists only links
                  the person may confirm (C5). */}
              {edgeProposals > 0 && (
                <div className="stackbar" data-testid="edge-proposals-line">
                  <span>
                    <b>{t("ep.home", { count: edgeProposals })}</b> —{" "}
                    {t("ep.homeWhy")}
                  </span>
                  <button type="button" onClick={() => setDeciding(true)}>
                    {t("ep.homeOpen")}
                  </button>
                </div>
              )}
              {/* ADR 0047 (E3b, Entscheide 2 and 3): only with something
                  there; the server counts only what the person may decide
                  or must look at. */}
              {exceptionCounts.toDecide > 0 && (
                <div className="stackbar" data-testid="exception-requests-line">
                  <span>
                    <b>{t("exr.home", { count: exceptionCounts.toDecide })}</b> —{" "}
                    {t("exr.homeWhy")}
                  </span>
                  <button type="button" onClick={() => setApproving(true)}>{t("exr.homeOpen")}</button>
                </div>
              )}
              {exceptionCounts.lapsed > 0 && (
                <div className="stackbar" data-testid="lapsed-exceptions-line">
                  <span>
                    <b>{t("lex.home", { count: exceptionCounts.lapsed })}</b> —{" "}
                    {t("lex.homeWhy")}
                  </span>
                  <button type="button" onClick={() => setLapsedOpen(true)}>{t("lex.homeOpen")}</button>
                </div>
              )}
              {/* Always shown, also at 0: an inbox that only appears when
                  something is wrong grows unnoticed (concept A3). */}
              <div className="stackbar quiet" data-testid="inbox-line">
                <span>
                  <b>{t("home.inbox", { count: inboxCount })}</b> —{" "}
                  {t("home.inboxWhy")}
                </span>
                <button
                  type="button"
                  disabled={inboxCount === 0}
                  onClick={() => setFiling(true)}
                >
                  {t("home.inboxOpen")}
                </button>
              </div>
              {/* ADR 0085: only with something there, for whoever may
                  decide. */}
              {suggestions.items.length > 0 && (
                <div className="stackbar quiet" data-testid="suggestions-line">
                  <span>
                    <b>{t("es.home", { count: suggestions.items.length })}</b> —{" "}
                    {t("es.homeWhy")}
                  </span>
                  <button type="button" onClick={() => setSuggestOpen(true)}>{t("es.homeOpen")}</button>
                </div>
              )}
              {/* Only for whoever may change somewhere (role maintainer,
                  ADR 0014): a reader would find no bundle to choose. */}
              {mayChangeAnywhere && (
                <div className="stackbar quiet" data-testid="new-note-line">
                  <span>
                    <b>{t("nn.title")}</b> — {t("nn.why")}
                  </span>
                  <button type="button" onClick={() => setNewNote(true)}>
                    {t("nn.open")}
                  </button>
                </div>
              )}
            </div>

            {recentReviewed.length > 0 && (
              <>
                <div className="dsec">{t("dash.recent")}</div>
                {recentReviewed.map((x) => (
                  <button
                    type="button"
                    key={`${x.file}#${x.id}`}
                    className="prev"
                    onClick={() =>
                      guard(() => {
                        setStarted(true);
                        goCtx("all");
                        jump(x.file, x.id, "open-hit");
                      })
                    }
                  >
                    <span className="t">{x.title}</span>
                    <span className="p">
                      {x.noteTitle} · {x.folder} ·{" "}
                      {formatDate(x.derived.last_reviewed)}
                    </span>
                  </button>
                ))}
              </>
            )}
            {overview === null && (
              <p className="hintline">{t("app.loading")}</p>
            )}
          </div>
        </main>
      ) : (
        page === "list" ? (
            <div className="workbody results">
              {endNote && (
                <p className="endnote" role="status" data-testid="run-end">
                  {endNote}
                  <button
                    type="button"
                    className="iconbtn"
                    aria-label={t("session.dismiss")}
                    title={t("session.dismiss")}
                    onClick={() => setEndNote(null)}
                  >
                    <Icon name="x" size={12} />
                  </button>
                </p>
              )}
              {/* Above the list, not beside the field: there its width came and
                  went with the text and moved the field. */}
              {/* The mixed list with hits by meaning counts in its block
                  headings («Wortsuche · 3 von 18»), not here. */}
              {listQ.trim() && !showEmpty && similarCount === 0 && (
                <p className="rcount" aria-live="polite">
                  {t("list.count", { count: listCount })}
                </p>
              )}
              <h1 className="sr-only" tabIndex={-1} ref={pageHeading}>
                {t("results.heading", { view: t(`ctx.${ctx}` as "ctx.all") })}
              </h1>
              {showEmpty ? (
                <Blank
                  ctx={ctx}
                  filtered={Boolean(listQ.trim())}
                  total={unfilteredTotal}
                  clear={() => setQ("")}
                  goAll={() => goCtx("all")}
                  {...(found.offerThorough && !listWaiting
                    ? { thorough: { onSearch: found.searchThoroughly } }
                    : {})}
                />
              ) : (
                resultList
              )}
            </div>
          ) : (
            // A note, a quarantine entry, an unaddressed file: the page alone.
            // No list beside it and no search above it (§4.6); the way back
            // is the link, or the browser's Back.
            <div className="workbody page">
              {!noteHeadInside && (
                <nav className="pageback" aria-label={t("back.nav")}>
                  <button type="button" className="linkish backlink" onClick={goBack}>
                    <span aria-hidden="true">← </span>
                    {backLabel}
                  </button>
                  {/* A receipt shows its one section. The way to the rest of
                    quarantine sat in the list; the list is not beside the
                    entry any more, so the way comes here. */}
                  {token && page === "quarantine" && (
                    <span className="pageback-note">
                      {t("list.receipt")}{" "}
                      <button
                        type="button"
                        className="linkish"
                        onClick={() => {
                          intend("switch-context");
                          setToken(undefined);
                          setSelQ(null);
                        }}
                      >
                        {t("list.receiptAll")}
                      </button>
                    </span>
                  )}
                </nav>
              )}
              {!noteHeadInside && sessionBar}
              {!noteHeadInside && hitBar}
              {/* The note panel guards its ways out with the app's guard. */}
              <LeaveGuardProvider value={leave}>
                {renderDetail()}
              </LeaveGuardProvider>
            </div>
          )
      )}

      {/* A dismissible reminder instead of a permanent header badge. */}
      {started && ctx !== "review" && pendingReview > 0 && !recallOff && (
        <div className="recall" role="status">
          <span>
            {t("toast.recall")} — <b>{pendingReview}</b>
          </span>
          <button
            type="button"
            className="linkish"
            onClick={() => {
              goCtx("review");
              setRecallOff(true);
            }}
          >
            {t("toast.open")}
          </button>
          <button
            type="button"
            className="iconbtn"
            aria-label={t("toast.dismiss")}
            onClick={() => setRecallOff(true)}
          >
            <Icon name="x" size={13} />
          </button>
        </div>
      )}

      {toast && (
        <div
          className={`statusline${toast.isError ? " err" : ""}`}
          role="status"
        >
          {toast.message}
        </div>
      )}

      <NewNote
        adapter={adapter}
        open={newNote}
        onClose={() => setNewNote(false)}
        onToast={showToast}
        onCreated={(file, id) =>
          guard(() => {
            setNewNote(false);
            reloadAll();
            setStarted(true);
            goCtx("all");
            jump(file, id, "open-hit");
          })
        }
      />
      <ExceptionRequests
        adapter={adapter}
        open={approving}
        onClose={() => setApproving(false)}
        onDecided={reloadAll}
      />
      <LapsedExceptions
        adapter={adapter}
        open={lapsedOpen}
        onClose={() => setLapsedOpen(false)}
        onOpen={(file, id) =>
          guard(() => {
            setLapsedOpen(false);
            setStarted(true);
            goCtx("all");
            jump(file, id, "open-hit");
          })
        }
      />
      <EdgeSuggestionsWindow
        adapter={adapter}
        open={suggestOpen}
        onClose={() => setSuggestOpen(false)}
        suggestions={suggestions}
        onDecided={reloadAll}
        onOpen={(file, id) =>
          guard(() => {
            setSuggestOpen(false);
            setStarted(true);
            goCtx("all");
            jump(file, id, "open-hit");
          })
        }
      />
      <EdgeProposals
        adapter={adapter}
        open={deciding}
        onClose={() => setDeciding(false)}
        onDecided={reloadAll}
        onOpen={(file, id) =>
          guard(() => {
            setDeciding(false);
            setStarted(true);
            goCtx("all");
            jump(file, id, "open-hit");
          })
        }
      />
      <InboxFiling
        adapter={adapter}
        open={filing}
        onClose={() => {
          setFiling(false);
          setFilingStart(undefined);
        }}
        {...(filingStart ? { startAt: filingStart } : {})}
        onFiled={(filed) => {
          reloadAll();
          // The open note was filed: follow it to its new place, as after
          // «Move…»; the section ids stay.
          if (filed && sel && filed.from === sel.file) {
            intend("settle");
            setSel({ file: filed.to, id: sel.id });
          }
        }}
        onToast={showToast}
        previewOf={async (file) => {
          const note = (await fetchNote(adapter, { file }))?.note;
          const first = note?.sections[0];
          if (!note || !first) return undefined;
          return {
            title: hasOwnTitle(note.frontmatter) ? note.title : null,
            heading: first.title,
            text: first.body
              .replace(/[#>*_`]+/g, "")
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, 320),
          };
        }}
        onOpenNote={(file) =>
          guard(() => {
            setFiling(false);
            setStarted(true);
            goCtx("all");
            void fetchNote(adapter, { file }).then((n) => {
              const target = n?.note.sections[0]?.id;
              if (target) jump(file, target, "open-hit");
              else reloadAll();
            });
          })
        }
      />
      {settings && (
        <SettingsModal
          adapter={adapter}
          {...(props.person ? { person: props.person } : {})}
          initial={settings}
          close={() => setSettings(null)}
          locale={props.locale}
          setLocale={switchLocale}
          showCanonical={props.showCanonical}
          setShowCanonical={props.setShowCanonical}
          onToast={showToast}
          onChanged={reloadAll}
          reloadKey={fullReloadCount}
          onOpenNote={(file, id) =>
            guard(() => {
              setSettings(null);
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
            })
          }
        />
      )}
    </div>
  );
}

/**
 * The results page's column starts where the view («Alle Notizen») starts,
 * at any width: the bar is set from the left, so a centred column met it at
 * one width only. The text of the rows lines up with the button's edge
 * (13 px inside the column, as the rows' own padding). Without it, as in
 * tests, the column stays centred (styles.css, `--list-x`).
 */
function useListColumnUnderView(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    const root = document.documentElement.style;
    const set = (): void => {
      const btn = document.querySelector<HTMLElement>(".qbar2 .viewbtn");
      if (!btn) return;
      const x = Math.max(16, Math.round(btn.getBoundingClientRect().left) - 13);
      root.setProperty("--list-x", `${x}px`);
      // Inside the scrolling list, whose own padding is 16 px.
      root.setProperty("--list-x-in", `${x - 16}px`);
    };
    set();
    window.addEventListener("resize", set);
    // The brand's width changes once its font has loaded.
    if ("fonts" in document) void document.fonts.ready.then(set);
    return () => {
      window.removeEventListener("resize", set);
      root.removeProperty("--list-x");
      root.removeProperty("--list-x-in");
    };
  }, [on]);
}
