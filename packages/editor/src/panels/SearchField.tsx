import { Popover } from "@ark-ui/react/popover";
import { type JSX, type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { FOLDER_HITS_SHOWN, type FolderRow, rankFolderPaths } from "../lib/folder-tree.js";
import { useI18n } from "../lib/i18n.js";
import { Icon } from "../lib/icons.js";
import {
  AXIS_KEYS,
  AXIS_VALUES,
  type AxisKey,
  CONTEXT_IMPLIES,
  type Context,
  type FilterKey,
  getFilter,
  MY_AREA,
  normalizeKey,
  parseQuery,
  setFilter,
} from "../lib/query.js";
import { CATEGORIES, defaultCutoff } from "../lib/review.js";
import { pressed, shortcutLabel, shortcuts, useShortcuts } from "../lib/shortcuts.js";
import { FolderMark } from "../lib/ui/FolderMark.js";
import { FolderTreeView } from "../lib/ui/FolderTreeView.js";
import { MarkedPath } from "../lib/ui/MarkedPath.js";
import { SearchScope } from "./SearchScope.js";

/**
 * The search field and its panel.
 *
 * The query text is the whole state of a search: a click in the folder tree
 * writes `ordner:…`, a picker writes `achse:wert`, and typed filters are
 * reflected in the tree and the pickers.
 *
 * The focus in the field opens a short panel: recent searches and what is in
 * the view. The symbol at the start and the filter button add the pickers,
 * folder tree and axis selects (ADR 0105). Typing `achse:wert` suggests keys
 * and values and, once a word is typed, the best matches from the same set as
 * the result list. `?` alone shows the help.
 *
 * Escape clears the text first, then closes the panel, so no invisible text
 * keeps filtering.
 */

export interface PreviewItem {
  key: string;
  title: string;
  sub: string;
  right?: string;
}

export interface SearchFieldProps {
  q: string;
  setQ: (q: string) => void;
  ctx: Context;
  big: boolean;
  /** Enter without a highlighted suggestion, or «Search now». */
  onStart: () => void;
  /** The filtered result set, the same one the list shows. */
  preview: PreviewItem[];
  onPick: (key: string) => void;
  folders: FolderRow[];
  kinds: string[];
  recent: string[];
  /**
   * The views to offer at the top of the list while the field is empty, so
   * the keyboard can switch them: ⌘K → ↓ → Enter, from any page (idea A).
   * Absent: no views offered.
   */
  views?: ViewChoice[];
  /** Further commands for «/»: runs and settings. */
  actions?: CommandAction[];
  onPickView?: (ctx: Context) => void;
  /**
   * Raised by the host to open the panel with the focus in the field, e.g.
   * after ⌘K on a page that has no search field (the host brings the person
   * here first). Each new value opens it once; 0 or absent does nothing.
   */
  openRequest?: number;
  /** As `openRequest`, but opens the panel at its folder tree. */
  folderRequest?: number;
}

interface Suggestion {
  type: "key" | "pair";
  key: FilterKey;
  val?: string;
  /** The typed fragment, highlighted in the suggestion. */
  frag: string;
}

type PanelItem =
  | { kind: "sug"; s: Suggestion }
  | { kind: "res"; r: PreviewItem }
  | { kind: "view"; v: ViewChoice }
  | { kind: "recent"; text: string }
  | { kind: "action"; a: CommandAction };

/**
 * A command other than a view: a run to start (review, quarantine) or a
 * place in the settings. The host decides what `run` does; the field only
 * lists, filters and calls it.
 */
export interface CommandAction {
  id: string;
  group: "process" | "settings";
  label: string;
  /** What waits, for a run. */
  count?: number;
  /** More words that find it: the group's name, an English id. */
  keywords?: string;
  run: () => void;
}

/** A view (context) offered in the panel, with what waits in it. */
export interface ViewChoice {
  ctx: Context;
  /** Waiting entries (review, quarantine); absent for the plain views. */
  count?: number;
}

const MAX_SUGGESTIONS = 8;
const MAX_PREVIEW_ITEMS = 5;

/** Filter keys offered in a view. Quarantined sections have no state yet. */
function keysFor(ctx: Context): FilterKey[] {
  if (ctx === "quarantine") return ["arrived"];
  const base: FilterKey[] = [...AXIS_KEYS, "folder", "confirmed"];
  return ctx === "review" ? [...base, "reason"] : base;
}

/**
 * Where the pointer was at its last report, for the whole page. The browser
 * reports the pointer again after a change of layout, at the same place;
 * only a report at another place is a move of the person. Kept once for the
 * page, not per search field: the note page builds a new field, and a field
 * that started without a place took the first real move for none («command
 * mode: Enter's row is marked…» 20 of 20 red).
 */
let lastPointer: { x: number; y: number } | null = null;
let trackingPointer = false;
function trackPointer(): void {
  if (trackingPointer || typeof document === "undefined") return;
  trackingPointer = true;
  // Bubbling on the document: after a row's own handler, so the row compares
  // with the report before this one.
  document.addEventListener("mousemove", (e) => {
    lastPointer = { x: e.clientX, y: e.clientY };
  });
}

export function SearchField(props: SearchFieldProps): JSX.Element {
  trackPointer();
  const { q, setQ, ctx } = props;
  const { t, keyLabel, valueLabel } = useI18n();
  const keys = useShortcuts();
  const fmt = useMemo(() => ({ key: keyLabel, value: valueLabel }), [keyLabel, valueLabel]);
  const [open, setOpen] = useState(false);
  /**
   * The pickers, asked for by the symbol at the start of the field or by the
   * filter button: shown whatever word stands last in the text, until one
   * types again. The text itself stays as it is.
   */
  const [browsing, setBrowsing] = useState(false);
  /**
   * Index of the item chosen with ↑/↓, the one Enter runs; -1 means the input
   * itself. Only the keys set it (ADR 0043), not the mouse (onMouseEnter): a row
   * that appears under a resting pointer would be taken by Enter — «/rev»
   * + Enter would start the review run.
   */
  const [cur, setCur] = useState(-1);
  /** Index of the item the mouse points at; Enter never runs it. */
  const [hov, setHov] = useState(-1);
  /** The query saved while the help (`?`) is shown. */
  const [stash, setStash] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement | null>(null);
  const inp = useRef<HTMLInputElement | null>(null);
  const help = q.trim() === "?";

  const valuesOf = (k: FilterKey): readonly string[] => {
    if (k === "kind") return props.kinds;
    if (k === "folder") return props.folders.map((f) => f.path);
    if (k === "reason") return CATEGORIES;
    if (k === "confirmed" || k === "arrived") return [];
    return AXIS_VALUES[k as Exclude<AxisKey, "kind">];
  };

  /** A folder's kind, for its mark and its word in the suggestions. */
  const kindOf = (path: string): FolderRow["kind"] => props.folders.find((f) => f.path === path)?.kind ?? "folder";
  const isBundle = (path: string): boolean => kindOf(path) === "bundle";

  const updateFilter = (key: FilterKey, value: string): void => setQ(setFilter(q, key, value, fmt));

  useEffect(() => {
    if (!props.openRequest) return;
    setOpen(true);
    const timer = window.setTimeout(() => inp.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [props.openRequest]);

  useEffect(() => {
    if (!open) setBrowsing(false);
  }, [open]);

  /**
   * Opens the pickers and puts the focus where one asked to go: on the tree,
   * where the arrow keys and the first letters of a name work at once, or on
   * the first filter one can set.
   */
  function browse(to: "tree" | "filters"): void {
    setBrowsing(true);
    setOpen(true);
    window.setTimeout(to === "tree" ? focusTree : focusFilters, 0);
  }
  function focusFilters(): void {
    wrap.current?.querySelector<HTMLElement>(".metagrid :is(select, input):not(:disabled)")?.focus();
  }
  /** The symbol and the filter button: a second press closes the panel. */
  function toggleBrowse(to: "tree" | "filters"): void {
    if (open && browsing) setOpen(false);
    else browse(to);
  }
  function focusTree(): boolean {
    const row = wrap.current?.querySelector<HTMLElement>('.ptree [role="tree"] [tabindex="0"]');
    row?.focus();
    return Boolean(row);
  }
  // Compared with the last request seen, not with 0: a field built anew, on
  // the way back from a note, must not answer an old request.
  const seenFolderRequest = useRef(props.folderRequest);
  useEffect(() => {
    if (seenFolderRequest.current === props.folderRequest) return;
    seenFolderRequest.current = props.folderRequest;
    browse("tree");
  });

  // Close on outside click; toggle with ⌘K / Ctrl+K.
  useEffect(() => {
    const onMouseDown = (e: MouseEvent): void => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (pressed(e, shortcuts().search)) {
        e.preventDefault();
        // Still open while the focus is elsewhere, in the docked explorer say:
        // then the key brings it back instead of closing.
        const inside = wrap.current?.contains(document.activeElement) === true;
        setOpen((wasOpen) => {
          const open = !(wasOpen && inside);
          if (open) window.setTimeout(() => inp.current?.focus(), 0);
          return open;
        });
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  /**
   * A row under the mouse: pointed at only after a real move. It takes the
   * keys' choice away, so one row is marked at a time. The first report ever
   * only gives the place: it cannot tell a move from a report after layout.
   */
  function pointAt(i: number, e: React.MouseEvent): void {
    const last = lastPointer;
    if (!last || (last.x === e.clientX && last.y === e.clientY)) return;
    if (hov !== i) setHov(i);
    if (cur !== -1) setCur(-1);
  }

  /** The next focus leaves the panel closed. */
  const quietFocus = useRef(false);
  // On a view change the query applies to the new view: on the start page the
  // cursor moves to the end, ready to type. The panel stays closed there: it
  // would cover the views, which one may want to compare. Compared with the previous
  // view rather than a "first run" flag, because StrictMode runs effects twice
  // on mount.
  const prevCtx = useRef(ctx);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on a view change only; `props.big` is read as it is then.
  useEffect(() => {
    if (prevCtx.current === ctx) return;
    prevCtx.current = ctx;
    const el = inp.current;
    if (!el) return;
    if (document.activeElement === el) {
      setOpen(true);
    } else if (props.big) {
      quietFocus.current = true;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, [ctx]);

  /** The word being typed (the last one). */
  const token = help ? "" : (q.split(/\s+/).pop() ?? "");
  /**
   * Command mode: a field that starts with «/» holds a
   * command, not a search. Filters (`reviewed:open`) and ids (`sec-…`) never
   * start so, so nothing typed before can turn into a command by accident.
   */
  const command = q.startsWith("/");
  const cmdText = q.slice(1).trim().toLocaleLowerCase();
  const suggesting = !browsing && !command && (token.replace(/:.*/, "").length >= 1 || token.includes(":"));
  const tokenKey = token.includes(":") ? normalizeKey(token.slice(0, token.indexOf(":"))) : "";
  const folderMode = suggesting && tokenKey === "folder";
  /**
   * `ordner:` alone: the tree to choose from. With something typed after it:
   * the list of hits. Never both, so the hits have the whole width for their
   * paths and no folder stands twice (ADR 0103).
   */
  const folderTree = folderMode && token.endsWith(":");

  // biome-ignore lint/correctness/useExhaustiveDependencies: `props.kinds` and `props.folders` stand for `valuesOf`, which is a new function on every render.
  const { list: suggestions, moreFolders } = useMemo((): { list: Suggestion[]; moreFolders: number } => {
    if (!suggesting) return { list: [], moreFolders: 0 };
    let moreFolders = 0;
    const out: Suggestion[] = [];
    const keys = keysFor(ctx);
    const colon = token.indexOf(":");
    if (colon > 0) {
      // `key:frag` → values of that key.
      const k = normalizeKey(token.slice(0, colon)) as FilterKey;
      const frag = token.slice(colon + 1).toLowerCase();
      if (folderTree) return { list: [], moreFolders: 0 };
      if (keys.includes(k) && k === "folder") {
        // Every word anywhere in the path, a word at the start of a folder
        // name first, at most 25 (docs/graveyard/entwurf/ordnerbaum.md#tfx-6c6ead7).
        const ranked = rankFolderPaths(valuesOf(k), frag, (v) => valueLabel(k, v), FOLDER_HITS_SHOWN, isBundle);
        for (const h of ranked.hits) out.push({ type: "pair", key: k, val: h.item, frag });
        moreFolders = ranked.more;
      } else if (keys.includes(k)) {
        for (const v of valuesOf(k)) {
          const matches = valueLabel(k, v).toLowerCase().includes(frag) || v.toLowerCase().includes(frag);
          if (matches) out.push({ type: "pair", key: k, val: v, frag });
        }
      }
    } else {
      // A plain word → matching keys, then `key:value` pairs.
      const frag = token.toLowerCase();
      for (const k of keys) {
        if (keyLabel(k).includes(frag) || k.includes(frag)) {
          out.push({ type: "key", key: k, frag });
        }
      }
      for (const k of keys) {
        for (const v of valuesOf(k)) {
          const pair = `${keyLabel(k)}:${valueLabel(k, v)}`.toLowerCase();
          if (pair.includes(frag) && !keyLabel(k).includes(frag)) {
            out.push({ type: "pair", key: k, val: v, frag });
          }
        }
      }
    }
    return { list: out.slice(0, folderMode ? FOLDER_HITS_SHOWN : MAX_SUGGESTIONS), moreFolders };
  }, [token, suggesting, folderMode, folderTree, ctx, props.kinds, props.folders, keyLabel, valueLabel]);

  const words = q.split(/\s+/).filter((w) => w && !w.includes(":") && w !== "?");
  const results = suggesting && words.length ? props.preview.slice(0, MAX_PREVIEW_ITEMS) : [];
  const items: PanelItem[] = [
    ...suggestions.map((s) => ({ kind: "sug" as const, s })),
    ...results.map((r) => ({ kind: "res" as const, r })),
  ];

  /**
   * What the arrow keys move through. While a word is being typed: the
   * suggestions and matching results. Otherwise the full panel is open, and
   * its preview rows («In this context») are the list. As plain buttons outside
   * it they would be visible, but reachable only by many Tabs — with an
   * empty field, and whenever the text ended in a space («reviewed:open »).
   */
  // The views come first, and only with an empty field: once something is
  // typed, the list is about that text.
  /** True if a word of `label` (or `alias`) begins with what was typed. */
  const cmdMatches = (label: string, alias: string): boolean =>
    cmdText === "" ||
    `${label} ${alias}`
      .toLocaleLowerCase()
      .split(/\s+/)
      .some((w) => w.replace(/^[«„“"(]/, "").startsWith(cmdText));
  // In command mode: the views, then the recent searches; each only when its
  // name begins with what follows the «/» (`/prü`, `/qu`, `/zuletzt`).
  const commandItems: PanelItem[] = command
    ? [
        ...(props.views ?? [])
          .filter((v) => cmdMatches(t(`ctx.${v.ctx}` as "ctx.all"), v.ctx))
          .map((v) => ({ kind: "view" as const, v })),
        // Recent searches are not commands: they stay in the
        // plain panel, next to what is in this view.
        ...(props.actions ?? [])
          .filter((a) => cmdMatches(a.label, a.keywords ?? ""))
          .map((a) => ({ kind: "action" as const, a })),
      ]
    : [];
  // Recent searches beside what is in this view, so the arrow
  // keys reach them. The views moved to command mode («/»).
  const recentItems: PanelItem[] =
    !suggesting && !command && !help && !q.trim()
      ? props.recent.slice(0, 5).map((text) => ({ kind: "recent" as const, text }))
      : [];
  const browseItems: PanelItem[] =
    !suggesting && !command && !help
      ? [...recentItems, ...props.preview.slice(0, MAX_PREVIEW_ITEMS).map((r) => ({ kind: "res" as const, r }))]
      : [];
  const navItems = command ? commandItems : suggesting ? items : browseItems;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `token` and `q` are the trigger: new text sets the highlight back to none.
  useEffect(() => {
    setCur(-1);
    setHov(-1);
  }, [token, q]);
  /**
   * The row drawn as chosen. In command mode without a choice by the keys and
   * without the mouse on a row, Enter runs the first row: it is marked, so
   * one sees what Enter does. With the mouse on a row, Enter runs nothing.
   */
  const marked = cur >= 0 ? cur : command && hov < 0 && navItems.length ? 0 : -1;

  // ARIA combobox (phase 4): the input announces the suggestion list and the
  // highlighted entry. Only attributes; the keyboard logic above is unchanged
  // (focus stays in the input, arrows move `cur`, Enter applies it).
  const listId = useId();
  const sugHeadId = `${listId}-sug`;
  const resHeadId = `${listId}-res`;
  const viewHeadId = `${listId}-views`;
  const recentHeadId = `${listId}-recent`;
  const optionId = (i: number): string => `${listId}-opt-${i}`;
  const listOpen = open && !help && navItems.length > 0;

  // Keeps the highlighted row in view: the preview sits at the bottom of a
  // panel that can scroll.
  useEffect(() => {
    if (cur >= 0) {
      document.getElementById(`${listId}-opt-${cur}`)?.scrollIntoView?.({ block: "nearest" });
    }
  }, [cur, listId]);

  function focus(): void {
    inp.current?.focus();
  }

  function apply(item: PanelItem): void {
    if (item.kind === "action") {
      setQ("");
      setOpen(false);
      item.a.run();
      return;
    }
    if (item.kind === "recent") {
      setQ(`${item.text} `);
      inp.current?.focus();
      return;
    }
    if (item.kind === "view") {
      // The command is done: the field is empty again, and the panel stays
      // with it — the next thing is usually a search in the view just chosen.
      setQ("");
      props.onPickView?.(item.v.ctx);
      return;
    }
    if (item.kind === "res") {
      // The query stays, so the list keeps showing the same set.
      props.onPick(item.r.key);
      setOpen(false);
      return;
    }
    const { s } = item;
    const parts = q.split(/\s+/);
    parts.pop();
    const completion =
      s.type === "key"
        ? `${keyLabel(s.key)}:`
        : // biome-ignore lint/style/noNonNullAssertion: a suggestion of type "value" carries its val.
          `${keyLabel(s.key)}:${valueLabel(s.key, s.val!)} `;
    const prefix = parts.join(" ");
    const separator = parts.filter(Boolean).length ? " " : "";
    setQ(`${prefix}${separator}${completion}`);
    focus();
  }

  function openHelp(): void {
    setStash(q);
    setQ("?");
    setOpen(true);
    focus();
  }
  function closeHelp(): void {
    setQ(stash ?? "");
    setStash(null);
    focus();
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>): void {
    if (e.key === "Escape") {
      e.preventDefault();
      if (help) {
        closeHelp();
      } else if (q) {
        setQ("");
        setCur(-1);
      } else {
        setOpen(false);
      }
      return;
    }
    if (e.key === "Enter" && command) {
      // A command is never sent as a search: Enter runs the highlighted
      // command, or the first one; with none matching it does nothing.
      e.preventDefault();
      const it = marked >= 0 ? navItems[marked] : undefined;
      if (it) apply(it);
      return;
    }
    if (e.key === "Enter") {
      // Without a highlighted item, Enter starts the search.
      const item = cur >= 0 ? navItems[cur] : undefined;
      if (open && item) {
        e.preventDefault();
        apply(item);
      } else {
        setOpen(false);
        props.onStart();
      }
      return;
    }
    if (!open) return;
    // The keys go on from the row under the mouse, if any, else from the
    // marked row (in command mode without a choice: the first).
    const from = hov >= 0 ? hov : marked;
    if (e.key === "ArrowDown" && folderTree && navItems.length === 0) {
      e.preventDefault();
      focusTree();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setHov(-1);
      setCur(Math.min(from + 1, navItems.length - 1));
    } else if (e.key === "ArrowUp") {
      // Above the first item is the input itself (-1).
      e.preventDefault();
      setHov(-1);
      setCur(Math.max(from - 1, -1));
    }
  }

  const ctxLabel = t(`ctx.${ctx}` as "ctx.all");
  const folder = getFilter(q, "folder");
  /** A folder chosen in the tree: written, and Enter in the field searches. */
  const chooseFolder = (path: string): void => {
    updateFilter("folder", path);
    focus();
  };
  /** Escape in the pickers closes the panel; the text stays. */
  const onPickerKey = (e: React.KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    focus();
    setOpen(false);
  };
  const placed = ctx !== "quarantine" && ctx !== "mine";
  const pickersOpen = open && browsing && !help && !command;

  return (
    // The help (`?`) is an Ark popover: its button says it opens a dialog,
    // and Escape or a click outside close it even when focus is inside it.
    // It stays driven by the query: typing `?` opens it, focus stays in the
    // input, and the input's own Escape handling keeps priority.
    <Popover.Root
      open={open && help}
      onOpenChange={(d) => (d.open ? openHelp() : closeHelp())}
      autoFocus={false}
      lazyMount
      unmountOnExit
      onInteractOutside={(e) => {
        // The search field is part of the help, not outside of it.
        if (wrap.current?.contains(e.target as Node)) e.preventDefault();
      }}
      onEscapeKeyDown={(e) => {
        if (document.activeElement === inp.current) e.preventDefault();
      }}
    >
      {/* While the panel is open the page under it is dimmed, so a card it
          half covers looks covered, not cut off. A press on it is outside
          the field and closes the panel, as before. */}
      {open && <div className="sw-scrim" aria-hidden="true" data-testid="search-scrim" />}
      <div className={`sw${props.big ? " big" : ""}${open ? " open" : ""}`} ref={wrap}>
        <div className={`sbox${open ? " focus" : ""}`}>
          {/* The same width with or without a place to choose: the text
              stays where it is when a command or the help is typed. */}
          {placed && !command && !help ? (
            <SearchScope
              folders={props.folders}
              chosen={parseQuery(q).filters.folder ?? []}
              label={(path) => valueLabel("folder", path)}
              expanded={pickersOpen}
              onOpen={() => toggleBrowse("tree")}
            />
          ) : (
            <span className="scopeslot">
              <Icon name="search" size={15} />
            </span>
          )}
          <input
            ref={inp}
            value={q}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={listOpen}
            aria-controls={listOpen ? listId : undefined}
            aria-activedescendant={listOpen && marked >= 0 && navItems[marked] ? optionId(marked) : undefined}
            aria-label={t("search.placeholder", { view: ctxLabel })}
            placeholder={
              // The view stands right below the field and is not named twice.
              placed ? t("search.hintFolder", { folder: keyLabel("folder") }) : t("search.hint")
            }
            onChange={(e) => {
              setQ(e.target.value);
              setBrowsing(false);
              setOpen(true);
            }}
            onFocus={() => {
              if (quietFocus.current) quietFocus.current = false;
              else setOpen(true);
            }}
            // A click opens it too: the field may have the focus already.
            onClick={() => setOpen(true)}
            onKeyDown={onKey}
          />
          {q && (
            <button
              type="button"
              className="iconbtn"
              onClick={() => setQ("")}
              aria-label={t("search.clear")}
              title={t("search.clear")}
            >
              <Icon name="x" size={14} />
            </button>
          )}
          <span className="smode">
            <button
              type="button"
              className={`iconbtn${pickersOpen ? " on" : ""}`}
              title={t(ctx === "quarantine" ? "panel.narrow" : "panel.filters")}
              aria-label={t(ctx === "quarantine" ? "panel.narrow" : "panel.filters")}
              aria-expanded={pickersOpen}
              onClick={() => {
                // A command or the help in the field has no filters.
                if (help) closeHelp();
                else if (command) setQ("");
                toggleBrowse("filters");
              }}
            >
              <Icon name="sliders" size={15} />
            </button>
            <Popover.Trigger
              className={`iconbtn${help ? " on" : ""}`}
              title={t("panel.help")}
              aria-label={t("panel.help")}
            >
              <Icon name="help" size={15} />
            </Popover.Trigger>
          </span>
        </div>

        {/* Rendered in place and positioned by `.pop` as before, so no
          Popover.Positioner. */}
        <Popover.Content className="pop" aria-label={t("help.title")}>
          <div className="pbody">
            <div className="psec">{t("help.title")}</div>
            <p className="hintline first">{t("help.lead")}</p>
            <div className="psec">{t("help.axesHead")}</div>
            <dl className="helpgrid">
              {keysFor(ctx === "quarantine" ? "all" : ctx).map((k) => (
                <HelpRow key={k} term={keyLabel(k)}>
                  {k === "confirmed"
                    ? "2026-01-31"
                    : valuesOf(k)
                        .slice(0, 4)
                        .map((v) => valueLabel(k, v))
                        .join(" · ")}
                </HelpRow>
              ))}
              <HelpRow term={keyLabel("arrived")}>2026-09-01</HelpRow>
            </dl>
            <p className="hintline">{t("help.idEx")}</p>
            <p className="hintline">{t("help.viewNote")}</p>
            <p className="hintline">{t("help.listNote")}</p>
            <div className="runrow">
              <button type="button" className="btn btn-secondary" onClick={closeHelp}>
                {t("help.close")}
              </button>
            </div>
          </div>
        </Popover.Content>

        {open && !help && suggesting && (
          <div className="pop">
            {folderTree ? (
              <div className="pbody">
                <div className="psec">{t("panel.folders")}</div>
                <FolderTree
                  folders={props.folders}
                  folder={folder}
                  setFolder={chooseFolder}
                  onKey={onPickerKey}
                  // A letter goes on typing the name in the field.
                  onTypeKey={(key) => {
                    setQ(`${q}${key}`);
                    focus();
                  }}
                />
              </div>
            ) : (
              <div>
                {items.length > 0 && (
                  <div role="listbox" id={listId} aria-label={t("search.listLabel")}>
                    {suggestions.length > 0 && (
                      // biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader.
                      <div role="group" aria-labelledby={sugHeadId}>
                        <div className="sugsec" id={sugHeadId}>
                          {t("sug.filters")}
                        </div>
                        {items.map((it, i) =>
                          it.kind !== "sug" ? null : (
                            <button
                              type="button"
                              // biome-ignore lint/suspicious/noArrayIndexKey: the options are addressed by position (optionId(i), aria-activedescendant); the key follows the same position.
                              key={`s${i}`}
                              id={optionId(i)}
                              role="option"
                              aria-selected={marked === i}
                              className={`sug${marked === i ? " cur" : ""}${hov === i ? " hov" : ""}`}
                              onMouseMove={(e) => pointAt(i, e)}
                              onClick={() => apply(it)}
                            >
                              <span className={folderMode ? "k path" : "k"}>
                                {folderMode ? (
                                  <>
                                    <FolderMark kind={kindOf(it.s.val ?? "")} size={14} />
                                    <span>
                                      <MarkedPath
                                        path={valueLabel("folder", it.s.val ?? "")}
                                        typed={it.s.frag}
                                        quietParent
                                      />
                                    </span>
                                  </>
                                ) : it.s.type === "key" ? (
                                  <>
                                    {mark(keyLabel(it.s.key), it.s.frag)}
                                    <span className="colon">:</span>
                                  </>
                                ) : (
                                  <>
                                    {it.s.key === "folder" && <FolderMark kind={kindOf(it.s.val ?? "")} size={13} />}
                                    {keyLabel(it.s.key)}:
                                    {mark(
                                      // biome-ignore lint/style/noNonNullAssertion: a suggestion of type "value" carries its val.
                                      valueLabel(it.s.key, it.s.val!),
                                      it.s.frag,
                                    )}
                                  </>
                                )}
                              </span>
                              <span className="r">
                                {it.s.type === "key"
                                  ? t("sug.key")
                                  : it.s.key !== "folder"
                                    ? t("sug.value")
                                    : isBundle(it.s.val ?? "")
                                      ? t("sug.bundle")
                                      : t("sug.folder")}
                              </span>
                            </button>
                          ),
                        )}
                        {moreFolders > 0 && (
                          <div className="sugmore">{t("sug.moreFolders", { count: moreFolders })}</div>
                        )}
                      </div>
                    )}
                    {results.length > 0 && (
                      // biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader.
                      <div role="group" aria-labelledby={resHeadId}>
                        <div className="sugsec" id={resHeadId}>
                          {t("sug.best")} — {ctxLabel}
                        </div>
                        {items.map((it, i) =>
                          it.kind !== "res" ? null : (
                            <button
                              type="button"
                              // biome-ignore lint/suspicious/noArrayIndexKey: the options are addressed by position (optionId(i), aria-activedescendant); the key follows the same position.
                              key={`r${i}`}
                              id={optionId(i)}
                              role="option"
                              aria-selected={marked === i}
                              className={`sug${marked === i ? " cur" : ""}${hov === i ? " hov" : ""}`}
                              data-hit={it.r.key}
                              onMouseMove={(e) => pointAt(i, e)}
                              onClick={() => apply(it)}
                            >
                              <span>
                                <span className="t">{it.r.title}</span>
                                <span className="p"> {it.r.sub}</span>
                              </span>
                              {it.r.right && <span className="r">{it.r.right}</span>}
                            </button>
                          ),
                        )}
                      </div>
                    )}
                  </div>
                )}
                {!items.length && <div className="pbody muted">{t("sug.nothing", { input: token })}</div>}
              </div>
            )}
            <div className="pfoot">
              <span>{t("foot.select")}</span>
              <span>{t("foot.apply")}</span>
              <span>{t("foot.cmdk", { key: shortcutLabel(keys.search) })}</span>
              <span>{t("foot.hit")}</span>
            </div>
          </div>
        )}

        {open && !help && command && (
          <div className="pop">
            {/* The same inner spacing as the plain panel. */}
            <div className="pbody">
              {navItems.length === 0 ? (
                <p className="hintline first">{t("cmd.none")}</p>
              ) : (
                <div role="listbox" id={listId} aria-label={t("cmd.label")} className="cmdlist">
                  {navItems.some((it) => it.kind === "view") && (
                    // biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader.
                    <div role="group" aria-labelledby={viewHeadId}>
                      <div className="psec" id={viewHeadId}>
                        {t("panel.views")}
                      </div>
                      {navItems.map((it, i) =>
                        it.kind !== "view" ? null : (
                          <button
                            type="button"
                            key={`v-${it.v.ctx}`}
                            id={optionId(i)}
                            role="option"
                            aria-selected={marked === i}
                            aria-current={it.v.ctx === ctx ? "true" : undefined}
                            className={`prev viewrow${marked === i ? " cur" : ""}${hov === i ? " hov" : ""}${
                              it.v.ctx === ctx ? " shown" : ""
                            }`}
                            onMouseMove={(e) => pointAt(i, e)}
                            onClick={() => apply(it)}
                          >
                            <span className="t">{t(`ctx.${it.v.ctx}` as "ctx.all")}</span>
                            {it.v.count !== undefined && it.v.count > 0 && <span className="n">{it.v.count}</span>}
                            {it.v.ctx === ctx && <span className="p">{t("panel.viewShown")}</span>}
                          </button>
                        ),
                      )}
                    </div>
                  )}
                  {(["process", "settings"] as const).map((group) =>
                    navItems.some((it) => it.kind === "action" && it.a.group === group) ? (
                      // biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader.
                      <div key={group} role="group" aria-labelledby={`${listId}-${group}`}>
                        <div className="psec" id={`${listId}-${group}`}>
                          {group === "process" ? t("cmd.processes") : t("app.settings")}
                        </div>
                        {navItems.map((it, i) =>
                          it.kind !== "action" || it.a.group !== group ? null : (
                            <button
                              type="button"
                              key={it.a.id}
                              id={optionId(i)}
                              role="option"
                              aria-selected={marked === i}
                              className={`prev actionrow${marked === i ? " cur" : ""}${hov === i ? " hov" : ""}`}
                              onMouseMove={(e) => pointAt(i, e)}
                              onClick={() => apply(it)}
                            >
                              <span className="t">{it.a.label}</span>
                              {it.a.count !== undefined && it.a.count > 0 && <span className="n">{it.a.count}</span>}
                            </button>
                          ),
                        )}
                      </div>
                    ) : null,
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {open && !help && !suggesting && !command && (
          <div className="pop">
            <div className="pbody">
              {!browsing && (
                <div className="advnote">
                  <span>{t("panel.filterHint")}</span>
                  <button type="button" className="helprow" onClick={openHelp}>
                    <Icon name="help" size={13} />
                    {t("panel.help")}
                  </button>
                </div>
              )}
              <div className={browsing && ctx !== "quarantine" ? "pcols" : ""}>
                {browsing && ctx !== "quarantine" && (
                  <div>
                    <div className="psec">{t("panel.folders")}</div>
                    <FolderTree folders={props.folders} folder={folder} setFolder={chooseFolder} onKey={onPickerKey} />
                    <p className="hintline">{t("panel.folderHint")}</p>
                  </div>
                )}
                <div>
                  {browsing && ctx === "quarantine" && <QuarantinePickers q={q} updateFilter={updateFilter} />}
                  {browsing && ctx !== "quarantine" && (
                    <AxisPickers q={q} ctx={ctx} valuesOf={valuesOf} updateFilter={updateFilter} />
                  )}
                </div>
              </div>
              {/* From the pickers a visible way out; in the field Enter does it. */}
              {browsing && (
                <div className="runrow">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      setOpen(false);
                      props.onStart();
                    }}
                  >
                    {t("panel.run")}
                  </button>
                  <button type="button" className="helprow" onClick={openHelp}>
                    <Icon name="help" size={13} />
                    {t("panel.help")}
                  </button>
                </div>
              )}
              <hr className="psplit" />
              <p className="hintline first">{t("panel.cmdHint")}</p>
              {/* One list for the arrow keys: recent searches (empty field
                  only), then what is in this view. */}
              {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the name is set only together with the role `listbox` (both follow `browseItems`); Biome cannot follow the condition. */}
              <div
                role={browseItems.length > 0 ? "listbox" : undefined}
                id={browseItems.length > 0 ? listId : undefined}
                aria-label={browseItems.length > 0 ? t("search.listLabel") : undefined}
              >
                {recentItems.length > 0 && (
                  // biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader.
                  <div role="group" aria-labelledby={recentHeadId}>
                    <div className="psec" id={recentHeadId}>
                      {t("panel.recent")}
                    </div>
                    {browseItems.map((it, i) =>
                      it.kind !== "recent" ? null : (
                        <button
                          type="button"
                          key={`r-${it.text}`}
                          id={optionId(i)}
                          role="option"
                          aria-selected={marked === i}
                          className={`recent${marked === i ? " cur" : ""}${hov === i ? " hov" : ""}`}
                          onMouseMove={(e) => pointAt(i, e)}
                          onClick={() => apply(it)}
                        >
                          <Icon name="search" size={12} /> {it.text}
                        </button>
                      ),
                    )}
                  </div>
                )}
                {/* biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader. */}
                <div role="group" aria-labelledby={resHeadId}>
                  <div className="psec" id={resHeadId}>
                    {props.preview.length > MAX_PREVIEW_ITEMS
                      ? t("panel.inContextFirstN", {
                          n: MAX_PREVIEW_ITEMS,
                          total: props.preview.length,
                        })
                      : props.preview.length
                        ? t("panel.inContextN", { n: props.preview.length })
                        : t("panel.inContext")}
                  </div>
                  {props.preview.length === 0 && <p className="hintline first">{t("panel.inContextEmpty")}</p>}
                  {browseItems.map((it, i) =>
                    it.kind !== "res" ? null : (
                      <button
                        type="button"
                        key={it.r.key}
                        id={optionId(i)}
                        role="option"
                        aria-selected={marked === i}
                        className={`prev${marked === i ? " cur" : ""}${hov === i ? " hov" : ""}`}
                        data-hit={it.r.key}
                        onMouseMove={(e) => pointAt(i, e)}
                        onClick={() => apply(it)}
                      >
                        <span className="t">{it.r.title}</span>
                        <span className="p">{it.r.sub}</span>
                      </button>
                    ),
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </Popover.Root>
  );
}

/** Axis selects plus, in the review view, the cut-off date and the reason. */
function AxisPickers(props: {
  q: string;
  ctx: Context;
  valuesOf: (k: FilterKey) => readonly string[];
  updateFilter: (key: FilterKey, value: string) => void;
}): JSX.Element {
  const { q, ctx, valuesOf, updateFilter } = props;
  const { t, keyLabel, valueLabel } = useI18n();
  const implied = CONTEXT_IMPLIES[ctx];
  const ctxLabel = t(`ctx.${ctx}` as "ctx.all");
  return (
    <>
      <div className="psec">{t("panel.axes")}</div>
      <div className="metagrid">
        {AXIS_KEYS.map((k) => {
          // Values implied by the view are shown locked, not as query tokens.
          const impliedValue = implied[k];
          return (
            <div key={k} className={`mf${impliedValue ? " locked" : ""}`}>
              <label htmlFor={`f-${k}`}>{keyLabel(k)}</label>
              <select
                id={`f-${k}`}
                disabled={Boolean(impliedValue)}
                value={impliedValue ?? getFilter(q, k)}
                onChange={(e) => updateFilter(k, e.target.value)}
              >
                <option value="">{t("panel.any")}</option>
                {valuesOf(k).map((v) => (
                  <option key={v} value={v}>
                    {valueLabel(k, v)}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
        {ctx === "review" && (
          <>
            <div className="mf">
              <label htmlFor="f-confirmed">{t("panel.confirmedBefore")}</label>
              <input
                id="f-confirmed"
                type="date"
                value={getFilter(q, "confirmed") || defaultCutoff()}
                onChange={(e) => updateFilter("confirmed", e.target.value)}
              />
            </div>
            <div className="mf">
              <label htmlFor="f-reason">{t("panel.reason")}</label>
              <select
                id="f-reason"
                value={getFilter(q, "reason")}
                onChange={(e) => updateFilter("reason", e.target.value)}
              >
                <option value="">{t("panel.any")}</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c} title={t(`cat.hint.${c}` as "cat.hint.never")}>
                    {t(`cat.${c}` as "cat.never")}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
      </div>
      {Object.keys(implied).length > 0 && <p className="hintline">{t("panel.impliedNote", { view: ctxLabel })}</p>}
    </>
  );
}

function QuarantinePickers(props: { q: string; updateFilter: (key: FilterKey, value: string) => void }): JSX.Element {
  const { t } = useI18n();
  return (
    <>
      <div className="psec">{t("panel.narrow")}</div>
      <div className="metagrid">
        <div className="mf">
          <label htmlFor="f-arrived">{t("panel.arrivedSince")}</label>
          <input
            id="f-arrived"
            type="date"
            value={getFilter(props.q, "arrived")}
            onChange={(e) => props.updateFilter("arrived", e.target.value)}
          />
        </div>
      </div>
      <p className="hintline">{t("panel.quarNote")}</p>
    </>
  );
}

function HelpRow(props: { term: string; children: ReactNode }): JSX.Element {
  return (
    <>
      <dt>{props.term}</dt>
      <dd>{props.children}</dd>
    </>
  );
}

/** Highlights the first occurrence of `frag` in `text`. */
function mark(text: string, frag: string): ReactNode {
  if (!frag) return text;
  const i = text.toLowerCase().indexOf(frag.toLowerCase());
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <em>{text.slice(i, i + frag.length)}</em>
      {text.slice(i + frag.length)}
    </>
  );
}

/**
 * The folder tree of the search panel: in the pickers, and after `ordner:`
 * alone. «Everywhere», then the tree (FolderTreeView). Every count,
 * «everywhere» too, holds the readable notes below, an inbox's left out
 * (docs/graveyard/entwurf/ordnerbaum.md#tfx-5d6dabb).
 */
export function FolderTree(props: {
  folders: FolderRow[];
  folder: string;
  setFolder: (f: string) => void;
  /** A key on a row, before the tree acts on it. */
  onKey: (e: React.KeyboardEvent) => void;
  /** A letter typed in the tree goes to the field instead of jumping to a name. */
  onTypeKey?: (key: string) => void;
}): JSX.Element {
  const { t } = useI18n();
  const mine = t("ctx.mine");
  const rows = useMemo(
    () => props.folders.map((f) => (f.path === MY_AREA ? { ...f, label: mine } : f)),
    [props.folders, mine],
  );
  const total = rows.reduce((sum, r) => (r.depth === 0 ? sum + r.count : sum), 0);
  return (
    <div className="ptree">
      <button
        type="button"
        className={`fbtn${props.folder === "" ? " on" : ""}`}
        onClick={() => props.setFolder("")}
        onKeyDown={props.onKey}
      >
        <Icon name="folders" size={13} />
        {t("scope.all")}
        <span className="n">{total}</span>
      </button>
      <FolderTreeView
        rows={rows}
        label={t("panel.folders")}
        // "" is «everywhere» here, which is no row of the tree.
        {...(props.folder !== "" ? { selected: props.folder } : {})}
        onSelect={props.setFolder}
        onRowKey={(_row, e) => props.onKey(e)}
        {...(props.onTypeKey ? { onTypeKey: props.onTypeKey } : {})}
        meta={(r) => <span className="n">{r.count}</span>}
      />
    </div>
  );
}
