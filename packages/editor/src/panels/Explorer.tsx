import { Dialog } from "@ark-ui/react/dialog";
import {
  type CSSProperties,
  type JSX,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { type Adapter, errorText } from "../lib/adapter.js";
import { useAreaDisplay } from "../lib/area-display.js";
import { forgetBundleRights } from "../lib/bundle-rights.js";
import { folderOf, noteName } from "../lib/corpus.js";
import {
  type Favourite,
  favouriteId,
  loadFavourites,
  MAX_FAVOURITES,
  saveFavourites,
  toggled,
} from "../lib/favourites.js";
import {
  buildTree,
  dirOf,
  type FolderRow,
  isInboxFolder,
  type Move,
  movesInto,
  movesUnder,
  rankFolderPaths,
  reversed,
  type TreeNode,
  visibleRows,
  wordRanges,
} from "../lib/folder-tree.js";
import { useI18n } from "../lib/i18n.js";
import { Icon, type IconName } from "../lib/icons.js";
import { loadExplorerFolders, saveExplorerFolders } from "../lib/nav-store.js";
import { type ExplorerView, loadExplorerView, saveExplorerView } from "../lib/preferences.js";
import { MY_AREA } from "../lib/query.js";
import { ActionModal } from "../lib/ui/ActionModal.js";
import { FolderMark } from "../lib/ui/FolderMark.js";
import { FolderTreeView, type TreeLeaf } from "../lib/ui/FolderTreeView.js";
import { modalOpen } from "../lib/ui/modal-open.js";
import { NotePath, pathParts } from "../lib/ui/NotePath.js";
import { fetchNote } from "../lib/use-open-note.js";
import type { BundleNode } from "./BundleTable.js";
import { MovePreview, type NoteEntry, RenameFolderForm, SubfolderForm, TargetForm } from "./FolderForms.js";
import { FolderList } from "./FolderList.js";
import { type MoreItem, MoreMenu } from "./MoreMenu.js";

/**
 * The explorer (ADR 0101): every bundle, folder and note the person may
 * read, as one tree, in a navigation drawer over the page. One goes through
 * the folders or types a part of a name; a note opened closes the drawer.
 * Beside the list of a wide page it can stand docked instead (ADR 0107).
 *
 * It is also where maintainers change folders and move notes (ADR 0088:
 * within one bundle, previewed, undone in one step). Bundles and roles are
 * the admin's, in the settings; the explorer only leads there, and shows no
 * bundle the person may not read, not even to an admin.
 *
 * The inbox is no folder here (ADR 0093). A bundle says how many notes wait
 * in its inbox, and the search finds them, marked: otherwise nobody would
 * find the note they just wrote.
 */
export interface ExplorerProps {
  adapter: Adapter;
  /** Whose favourites are shown (lib/favourites.ts); absent without sign-in. */
  person?: string | undefined;
  /** A bundle or folder to show, by its path or as the lists name it. */
  at?: string | undefined;
  /** Another number asks for `at` again, or for the search where it is absent. */
  request?: number;
  /** A bundle or folder was found by name or chosen among the favourites. */
  onFound?: (path: string) => void;
  /** Beside the page instead of over it: opening something leaves it there. */
  docked?: boolean;
  /** Docks it or makes it a drawer again, at the folder it shows; absent where there is no room. */
  onPin?: (pinned: boolean, at?: string) => void;
  /** The note open on the page: shown, marked, with its sections; `section` is the one it is open at. */
  openNote?:
    | {
        file: string;
        name: string;
        section?: string;
        sections: readonly { id: string; title: string; depth: number }[];
      }
    | undefined;
  /** Readable notes per folder (`directory_overview`); undefined until read. */
  counts: readonly { folder: string; notes: number }[] | undefined;
  onClose: () => void;
  /** Opens a note, or one of its sections. The drawer is closed first. */
  onOpen: (file: string, sectionId?: string) => void;
  /** The search with this folder as its filter. */
  onSearchIn: (folder: string) => void;
  /** «New note» with this folder as its proposed place. */
  onNewNote: (folder: string) => void;
  onOpenInbox: () => void;
  onOpenRoles: () => void;
  /** After a change of folders: the page reads its lists again. */
  onMutated: () => void;
  onToast: (message: string, isError?: boolean) => void;
}

/** A note from `browse_notes`. */
interface Browsed {
  file: string;
  title: string;
  own_title: boolean;
  sections: number;
  inbox?: true;
}
interface FolderNotes {
  /** Those shown, then up to `SPARE` in reserve. */
  notes: Browsed[];
  shown: number;
  total: number;
  below: { notes: number; sections: number };
}

/** What stands below a folder besides its subfolders. */
interface Leaf extends TreeLeaf {
  folder: string;
  kind: "note" | "section" | "more" | "inbox";
  file?: string;
  section?: string;
  depth?: number;
  /** On the link: how many it brings. */
  brings?: number;
}

/** Notes shown per folder at first: enough to see what lies there, few enough to keep the folders together. */
const FIRST = 5;
/** Notes added by «Show 10 more». */
const MORE = 10;
/** So few are shown at once instead of a link, which would take as much room. */
const FEW = 2;
/** Asked for beyond those shown, so the few are at hand: they and the open note, which is shown already. */
const SPARE = FEW + 1;
/** Rows one sees below the row one is led to: what is in a folder, not only its name. */
const ROWS_BELOW = 6;
/** Hits shown per group of the search, as in every flat list of folders. */
const HITS = 25;
/** So a word typed fast asks the server once. */
const SEARCH_DELAY_MS = 120;
/** Starts the ids of leaves that are no note: no path starts so. */
const NOT_A_FILE = "\u0001";

type Panel =
  | { kind: "subfolder"; node: TreeNode }
  | { kind: "rename"; node: TreeNode }
  | { kind: "target"; title: string; bundle: string; exclude?: string; files: string[]; keepFrom?: string }
  | { kind: "preview"; title: string; moves: Move[]; fingerprints?: Record<string, string> };

const nameOf = (n: Browsed): string => noteName({ file: n.file, noteTitle: n.title, noteUntitled: !n.own_title });
const navOf = (path: string): string => folderOf(`${path}/x.md`);
/** The folder one is at, in the tree and in the list. */
const MARKED_ROW = ".ftv-row.shown, .ex-here [data-row]";
/** The common folder of all bundles, left out as in every folder tree. */
const COMMON = "bundles";

export function Explorer(props: ExplorerProps): JSX.Element {
  const { t } = useI18n();
  const content = useRef<HTMLDivElement>(null);
  if (props.docked) {
    return (
      <aside className="explorer docked" aria-label={t("ex.title")} data-testid="explorer">
        <ExplorerContent {...props} />
      </aside>
    );
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(d) => {
        if (!d.open) props.onClose();
      }}
      // In the search field Escape empties the text first; a second one
      // closes the drawer. The field empties itself.
      onEscapeKeyDown={(e) => {
        // From the symbols of a row it leads back to the row.
        const at = e.target as HTMLInputElement | null;
        if (at?.closest?.(".ex-search") && at.value.trim() !== "") e.preventDefault();
        else if (at?.closest?.(".ex-acts")) {
          e.preventDefault();
          backToRow(at);
        }
      }}
      // Opened at a folder the row gets the focus, so ↑ and ↓ go on from
      // there. The rows come a moment later: until then the drawer itself.
      initialFocusEl={() =>
        props.at === undefined
          ? (content.current?.querySelector<HTMLElement>(".ex-search input") ?? null)
          : (content.current?.querySelector<HTMLElement>(MARKED_ROW) ?? content.current)
      }
      // Closed, the drawer hands the focus back a moment later. When a window
      // is open again by then, the focus stays where it is.
      finalFocusEl={() => (modalOpen() ? (document.activeElement as HTMLElement | null) : null)}
    >
      {createPortal(
        <>
          <Dialog.Backdrop className="ex-scrim" />
          <Dialog.Positioner className="ex-pos">
            <Dialog.Content className="explorer" ref={content} aria-label={t("ex.title")} data-testid="explorer">
              <ExplorerContent {...props} />
            </Dialog.Content>
          </Dialog.Positioner>
        </>,
        document.body,
      )}
    </Dialog.Root>
  );
}

function ExplorerContent(props: ExplorerProps): JSX.Element {
  const { adapter, onToast, openNote } = props;
  const { t } = useI18n();
  const area = useAreaDisplay(adapter);
  const show = useMemo(
    () => ({ ...area, place: (path: string) => area.place(path).replace(/^bundles\//, "") }),
    [area],
  );
  const box = useRef<HTMLDivElement>(null);
  const tree = useRef<HTMLDivElement>(null);
  /** The drawer is done once something opens; beside the list it stays. */
  const leave = (): void => {
    if (!props.docked) props.onClose();
  };
  const [listing, setListing] = useState<{ bundles: BundleNode[]; plain: string[]; admin: boolean } | null>(null);
  const [open, setOpen] = useState<string[]>(loadExplorerFolders);
  const [marked, setMarked] = useState<string | null>(null);
  const [folders, setFolders] = useState<ReadonlyMap<string, FolderNotes>>(new Map());
  const [query, setQuery] = useState("");
  const [panel, setPanel] = useState<Panel | null>(null);
  /** Choosing notes to move: only then a click ticks a note instead of opening it. */
  const [selecting, setSelecting] = useState<{ bundle: string; at: string; files: ReadonlySet<string> } | null>(null);
  const [view, setView] = useState<ExplorerView>(loadExplorerView);
  const [favourites, setFavourites] = useState<Favourite[]>(() => loadFavourites(props.person));
  /** The notes among them, by the section they are kept by; null: none this person may read. */
  const [favouriteNotes, setFavouriteNotes] = useState<ReadonlyMap<string, Browsed | null>>(new Map());
  const [undo, setUndo] = useState<{ moves: Move[]; fingerprints: Record<string, string> } | null>(null);

  const loadTree = useCallback(async (): Promise<void> => {
    try {
      const res = await adapter.callTool("list_bundles", {});
      if (res.isError) return onToast(errorText(res), true);
      const sc = res.structuredContent ?? {};
      setListing({
        // An admin is told of bundles they may not read, to manage them in
        // the settings. Here one reads.
        bundles: ((sc.bundles as BundleNode[] | undefined) ?? []).filter((b) => b.readable !== false),
        plain: (sc.plain_folders as string[] | undefined) ?? [],
        admin: sc.admin === true,
      });
    } catch (e) {
      onToast(errorText(e), true);
    }
  }, [adapter, onToast]);
  useEffect(() => void loadTree(), [loadTree]);

  const nodes = useMemo((): ReadonlyMap<string, TreeNode> => {
    if (!listing) return new Map();
    const bare = buildTree(listing.bundles, listing.plain);
    const byNav = new Map([...bare.keys()].map((p) => [navOf(p), p]));
    const counts = new Map<string, number>();
    for (const f of props.counts ?? []) {
      const path = byNav.get(f.folder);
      if (path !== undefined && path !== "") counts.set(path, (counts.get(path) ?? 0) + f.notes);
    }
    const built = buildTree(listing.bundles, listing.plain, counts);
    // A folder above bundles none of which may be read leads nowhere.
    const leads = (n: TreeNode): boolean =>
      n.kind !== "container" ||
      (n.count ?? 0) > 0 ||
      n.children.some((c) => {
        const child = built.get(c);
        return child !== undefined && leads(child);
      });
    for (const n of [...built.values()]) if (!leads(n)) built.delete(n.path);
    for (const n of built.values()) n.children = n.children.filter((c) => built.has(c));
    if (built.get(COMMON)?.kind === "container") {
      built.delete(COMMON);
      for (const n of built.values()) {
        if (!n.path.startsWith(`${COMMON}/`)) continue;
        n.depth -= 1;
        if (n.parent === COMMON) n.parent = null;
      }
    }
    return built;
  }, [listing, props.counts]);

  const bundleOf = (path: string): BundleNode | undefined => {
    const n = nodes.get(path);
    return (n?.kind === "bundle" ? n.bundle : n?.owner) as BundleNode | undefined;
  };
  const mayChange = (path: string): boolean => bundleOf(path)?.may_change === true;
  const labelOf = (n: TreeNode): string => {
    if (n.path === "") return t("bt.root");
    return n.kind === "bundle" ? (show.place(n.path).split("/").pop() ?? n.name) : n.name;
  };
  /** Notes waiting in a bundle's inbox, from the counts the page has anyway. */
  const waitingIn = (bundle: string): number =>
    (props.counts ?? []).reduce((sum, f) => (f.folder === navOf(`${bundle}/inbox`) ? sum + f.notes : sum), 0);

  // ---- the notes of a folder ---
  const latest = useRef(folders);
  latest.current = folders;
  const loadFolder = useCallback(
    async (path: string, how: { more?: number; fresh?: boolean } = {}): Promise<void> => {
      const held = how.more === undefined ? undefined : latest.current.get(path);
      const have = held?.notes.slice(0, held.shown) ?? [];
      const step = how.more ?? FIRST;
      try {
        const res = await adapter.callTool("browse_notes", {
          folder: navOf(path),
          limit: step + SPARE,
          ...(have.length > 0 ? { offset: have.length } : {}),
          ...(how.fresh ? { fresh: true } : {}),
        });
        if (res.isError) return onToast(errorText(res), true);
        const sc = res.structuredContent as unknown as Partial<FolderNotes> | undefined;
        setFolders((m) =>
          new Map(m).set(path, {
            notes: [...have, ...(sc?.notes ?? [])],
            shown: have.length + step,
            total: sc?.total ?? 0,
            below: sc?.below ?? { notes: 0, sections: 0 },
          }),
        );
      } catch (e) {
        onToast(errorText(e), true);
      }
    },
    [adapter, onToast],
  );
  const asked = useRef(new Set<string>());
  // Every open folder and the marked one: asked once each, until a change
  // forgets the answers.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `folders` is the trigger after a change emptied it; `asked` keeps each folder to one question.
  useEffect(() => {
    if (nodes.size === 0) return;
    for (const p of new Set([...open, ...(marked !== null ? [marked] : [])])) {
      if (!nodes.has(p) || asked.current.has(p)) continue;
      asked.current.add(p);
      void loadFolder(p);
    }
  }, [open, marked, nodes, loadFolder, folders]);
  useEffect(() => saveExplorerFolders(open), [open]);

  // ---- favourites ---
  const setFavouritesTo = (list: Favourite[]): void => {
    setFavourites(list);
    saveFavourites(props.person, list);
  };
  const loadFavouriteNotes = useCallback(
    async (sections: readonly string[]): Promise<void> => {
      const found = await Promise.all(
        sections.map(async (section): Promise<[string, Browsed | null]> => {
          const got = await fetchNote(adapter, { section_id: section });
          return [
            section,
            got
              ? {
                  file: got.file,
                  title: got.note.title,
                  own_title: Boolean(got.note.frontmatter.title),
                  sections: got.note.sections.length,
                }
              : null,
          ];
        }),
      );
      setFavouriteNotes((m) => new Map([...m, ...found]));
    },
    [adapter],
  );
  // Asked once, when the explorer opens: a note may have been renamed,
  // moved or closed to this person since.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the favourites it opened with; one added later comes with its note.
  useEffect(() => {
    void loadFavouriteNotes(favourites.flatMap((f) => (f.kind === "note" ? [f.section] : [])));
  }, [loadFavouriteNotes]);
  const isFavourite = (f: Favourite | null): boolean =>
    f !== null && favourites.some((x) => favouriteId(x) === favouriteId(f));
  const toggle = (f: Favourite): void => {
    if (!isFavourite(f) && favourites.length >= MAX_FAVOURITES) {
      onToast(t("ex.favFull", { count: MAX_FAVOURITES }), true);
      return;
    }
    setFavouritesTo(toggled(favourites, f));
  };
  const favouriteOf = (n: TreeNode): Favourite | null => {
    const bundle = bundleOf(n.path);
    if (!bundle || n.kind === "container") return null;
    if (n.kind === "bundle") return { kind: "bundle", bundle: bundle.bundle_id };
    return {
      kind: "folder",
      bundle: bundle.bundle_id,
      path: bundle.path === "" ? n.path : n.path.slice(bundle.path.length + 1),
    };
  };
  const favouriteNote = (file: string): Favourite | null => {
    const hit = favourites.find((f) => f.kind === "note" && favouriteNotes.get(f.section)?.file === file);
    return hit ?? null;
  };
  /** A note is kept by its first section: the list of notes does not name it, the note does. */
  const toggleNote = async (file: string): Promise<void> => {
    const have = favouriteNote(file);
    if (have) return toggle(have);
    const section = (await fetchNote(adapter, { file }))?.note.sections[0]?.id;
    if (section === undefined) return onToast(t("ex.favFailed"), true);
    toggle({ kind: "note", section });
    await loadFavouriteNotes([section]);
  };
  const shownFavourites = favourites.flatMap((f): ShownFavourite[] => {
    if (f.kind === "note") {
      const note = favouriteNotes.get(f.section);
      return note
        ? [
            {
              favourite: f,
              kind: "note",
              at: note.file,
              label: nameOf(note),
              path: show.place(note.file),
              open: () => openFile(note.file),
            },
          ]
        : [];
    }
    const root = listing?.bundles.find((b) => b.bundle_id === f.bundle)?.path;
    if (root === undefined) return [];
    const path = f.kind === "bundle" ? root : root === "" ? f.path : `${root}/${f.path}`;
    const node = nodes.get(path);
    if (node?.kind !== f.kind) return [];
    return [
      {
        favourite: f,
        at: path,
        kind: node.kind,
        label: labelOf(node),
        path: show.place(path),
        open: () => find(path),
      },
    ];
  });

  // ---- where one is ---
  const wayTo = (path: string): string[] => {
    const way: string[] = [];
    for (let p: string | null = path; p !== null; p = nodes.get(p)?.parent ?? null) way.push(p);
    return way;
  };
  /** What to bring into view, until everything that moves it is loaded. */
  const goal = useRef<"folder" | "note" | null>(null);
  /** Whether the row gets the focus too, so the keyboard goes on from there. */
  const toFocus = useRef(false);
  const [, setAsked] = useState(0);
  const reveal = (path: string, to: "folder" | "note" = "folder"): void => {
    setOpen((o) => [...new Set([...o, ...wayTo(path)])]);
    setMarked(path);
    goal.current = to;
    // Also where nothing else changes: the row may be scrolled away.
    setAsked((n) => n + 1);
  };
  /** The same, and the keyboard goes on from the row (ADR 0108). */
  const goTo = (path: string): void => {
    toFocus.current = true;
    reveal(path);
  };
  /** Found by name or among the favourites: Back returns to it (ADR 0109). */
  const find = (path: string): void => {
    goTo(path);
    props.onFound?.(path);
  };
  // After every render: the notes of the open folders come one by one, and
  // each moves the rows below. Whoever scrolls or types is left alone.
  useEffect(() => {
    const to = goal.current;
    if (to === null) return;
    const settled = [...open, ...(marked !== null ? [marked] : [])].every((p) => !nodes.has(p) || folders.has(p));
    const frame = window.requestAnimationFrame(() => {
      if (tree.current && toFocus.current) toFocus.current = !(to === "note" ? focusOpen : focusMarked)(tree.current);
      if (tree.current && goal.current !== null) bringIntoView(tree.current, to);
      if (settled) {
        goal.current = null;
        toFocus.current = false;
      }
    });
    return () => window.cancelAnimationFrame(frame);
  });
  useEffect(() => {
    const el = box.current;
    const stop = (): void => {
      goal.current = null;
      toFocus.current = false;
    };
    const signs = ["wheel", "touchmove", "keydown", "pointerdown"] as const;
    // Before the row's own click, which may ask for another place.
    for (const s of signs) el?.addEventListener(s, stop, { capture: true, passive: true });
    return () => {
      for (const s of signs) el?.removeEventListener(s, stop, { capture: true });
    };
  }, []);
  const placed = useRef<number | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per request, when the tree is there: afterwards the person decides what is open and marked.
  useEffect(() => {
    const request = props.request ?? 0;
    if (placed.current === request || nodes.size === 0) return;
    const again = placed.current !== null;
    placed.current = request;
    // Asked for while it stands beside the list: the way in is its search.
    if (again && props.at === undefined) {
      box.current?.querySelector<HTMLElement>(".ex-search input")?.focus();
      return;
    }
    // What is typed before the tree is there stays; a later request ends a search.
    if (again) setQuery("");
    const wanted = props.at === MY_AREA ? listing?.bundles.find((b) => b.my_area)?.path : props.at;
    const at =
      wanted === undefined
        ? undefined
        : nodes.has(wanted)
          ? wanted
          : [...nodes.keys()].find((p) => p !== "" && navOf(p) === wanted);
    const here = openNote ? dirOf(openNote.file) : undefined;
    if (at !== undefined) goTo(at);
    else if (here !== undefined && nodes.has(here)) {
      // Once its row is drawn; what is typed until then stays in the search.
      toFocus.current = true;
      reveal(here, "note");
    }
  }, [nodes, props.request]);

  // ---- the tree ---
  const rows: FolderRow[] = visibleRows(new Map(nodes), {
    open: new Set(nodes.keys()),
    filter: "",
    showEmpty: true,
  }).map((n) => ({
    path: n.path,
    depth: n.depth,
    count: n.count ?? 0,
    kind: n.kind,
    label: labelOf(n),
    title: show.place(n.path),
  }));
  const leaves = new Map<string, Leaf[]>();
  for (const [folder, held] of folders) {
    const list: Leaf[] = [];
    const waiting = nodes.get(folder)?.kind === "bundle" ? waitingIn(folder) : 0;
    if (waiting > 0) {
      list.push({
        id: `${NOT_A_FILE}inbox:${folder}`,
        label: t("ex.inboxLine", { count: waiting }),
        folder,
        kind: "inbox",
      });
    }
    // The note open on the page is there even before its turn comes.
    const inTurn = held.notes.slice(0, held.shown);
    const ahead =
      openNote && dirOf(openNote.file) === folder && !inTurn.some((n) => n.file === openNote.file)
        ? [{ file: openNote.file, label: openNote.name }]
        : [];
    const rest = held.total - inTurn.length - ahead.length;
    const all = rest <= FEW;
    const extra = all && held.notes.some((n) => n.file === openNote?.file) ? [] : ahead;
    for (const n of [...(all ? held.notes : inTurn).map((x) => ({ file: x.file, label: nameOf(x) })), ...extra]) {
      list.push({ id: n.file, label: n.label, folder, kind: "note", file: n.file });
      if (n.file !== openNote?.file) continue;
      // The open note's sections are at hand: the one place that shows
      // bundle, folder, note and section together.
      for (const s of openNote.sections) {
        list.push({
          id: `${NOT_A_FILE}sec:${s.id}`,
          label: s.title,
          folder,
          kind: "section",
          file: n.file,
          section: s.id,
          depth: s.depth,
        });
      }
    }
    if (!all) {
      const last = rest <= MORE + FEW;
      list.push({
        id: `${NOT_A_FILE}more:${folder}`,
        label: t("ex.rest", { count: last ? rest : MORE }),
        folder,
        kind: "more",
        brings: last ? held.total - inTurn.length : MORE,
      });
    }
    leaves.set(folder, list);
  }

  const openFile = (file: string, section?: string): void => {
    leave();
    props.onOpen(file, section);
  };
  const tick = (file: string): void =>
    setSelecting((s) => {
      if (!s) return s;
      const files = new Set(s.files);
      if (!files.delete(file)) files.add(file);
      return { ...s, files };
    });
  const mayTick = (leaf: Leaf): boolean =>
    selecting !== null && leaf.kind === "note" && bundleOf(leaf.folder)?.path === selecting.bundle;
  const takeLeaf = (leaf: Leaf): void => {
    if (leaf.kind === "more") {
      grown.current = { folder: leaf.folder, had: folders.get(leaf.folder)?.shown ?? 0 };
      void loadFolder(leaf.folder, { more: leaf.brings ?? MORE });
    } else if (leaf.kind === "inbox") {
      leave();
      props.onOpenInbox();
    } else if (leaf.file === undefined) return;
    else if (selecting) {
      if (mayTick(leaf)) tick(leaf.file);
    } else openFile(leaf.file, leaf.section);
  };
  /** The folder «Show 10 more» was pressed in, and how many notes it had. */
  const grown = useRef<{ folder: string; had: number } | null>(null);
  // With the last notes the link itself is gone, and the focus with it. It
  // goes to the end of what came: the link again, or the last note. Before
  // anything else sees the link gone: the dialog would lead to the search.
  useLayoutEffect(() => {
    const at = grown.current;
    if (at === null || (folders.get(at.folder)?.shown ?? 0) <= at.had) return;
    grown.current = null;
    const last = leaves.get(at.folder)?.findLast((l) => l.kind === "more" || l.kind === "note");
    if (last && tree.current) focusLeaf(tree.current, last.id);
  });
  /** `onKeyDown`: in the list the button itself is the row; in the tree the row has the focus. */
  const renderLeaf = (leaf: Leaf, onKeyDown?: (e: React.KeyboardEvent<HTMLElement>) => void): JSX.Element => {
    const current = leaf.kind === "note" && leaf.file === openNote?.file;
    const at = leaf.kind === "section" && leaf.section === openNote?.section;
    const indent = leaf.kind === "section" ? { "--indent": `${14 + Math.max(0, (leaf.depth ?? 1) - 1) * 10}px` } : {};
    return (
      <span
        className={`ex-leaf ${leaf.kind === "more" ? "rest" : leaf.kind}${current ? " ex-current" : ""}${at ? " ex-at" : ""}`}
        style={indent as CSSProperties}
        data-leaf={leaf.id}
      >
        {mayTick(leaf) && (
          <input
            type="checkbox"
            tabIndex={-1}
            aria-label={t("ft.selectNote", { title: leaf.label })}
            checked={selecting?.files.has(leaf.file ?? "") ?? false}
            // The tree cancels the click it sees, and the browser would take
            // the tick back.
            onClick={(e) => e.stopPropagation()}
            onChange={() => tick(leaf.file ?? "")}
          />
        )}
        <button
          type="button"
          tabIndex={-1}
          {...(onKeyDown ? { "data-row": "", onKeyDown } : {})}
          title={leaf.kind === "note" ? show.place(leaf.file ?? "") : undefined}
          disabled={selecting !== null && leaf.kind === "note" && !mayTick(leaf)}
          {...(current ? { "aria-current": "page" as const } : {})}
          onClick={() => takeLeaf(leaf)}
        >
          {leaf.kind === "note" && <Icon name="note" size={13} />}
          {leaf.kind === "section" && <Icon name="section" size={12} />}
          <span>{leaf.label}</span>
        </button>
      </span>
    );
  };

  // ---- changing folders ---
  /** Every note under a folder, its inbox left out: read from the files, as the move will. */
  const notesUnder = async (path: string): Promise<NoteEntry[]> => {
    const res = await adapter.callTool("list_notes", path === "" ? {} : { prefix: path });
    if (res.isError) throw new Error(errorText(res));
    const all = (res.structuredContent?.notes as NoteEntry[] | undefined) ?? [];
    return all.filter(
      (n) => (path === "" || n.file.startsWith(`${path}/`)) && !isInboxFolder(dirOf(n.file), listing?.bundles ?? []),
    );
  };
  const [notesHere, setNotesHere] = useState<NoteEntry[]>([]);
  const withNotes = async (path: string, then: (files: string[]) => void): Promise<void> => {
    try {
      then((await notesUnder(path)).map((x) => x.file));
    } catch (e) {
      onToast(errorText(e), true);
    }
  };
  /** After a change: the tree, the open folders and the page's lists read again. */
  const refresh = async (): Promise<void> => {
    forgetBundleRights(adapter);
    setSelecting(null);
    props.onMutated();
    await loadTree();
    const shownNow = new Set([...open, ...(marked !== null ? [marked] : [])]);
    asked.current = shownNow;
    setFolders(new Map());
    for (const p of shownNow) void loadFolder(p, { fresh: true });
    void loadFavouriteNotes(favourites.flatMap((f) => (f.kind === "note" ? [f.section] : [])));
  };

  // Inside the own area the filter would write its id into the search
  // field (ADR 0078); the area itself has a name for it.
  const maySearch = (n: TreeNode): boolean =>
    n.path !== "" && !(bundleOf(n.path)?.my_area === true && n.kind === "folder");
  const searchHere = (n: TreeNode): void => {
    leave();
    props.onSearchIn(bundleOf(n.path)?.my_area ? MY_AREA : navOf(n.path));
  };
  /** What changes a bundle or folder; searching and the favourite are symbols beside it. */
  const menuFor = (n: TreeNode): MoreItem[] => {
    const items: MoreItem[] = [];
    const change = mayChange(n.path) && n.kind !== "container" && !bundleOf(n.path)?.general_inbox;
    // A bundle's menu is the same for everyone: what one may not do is there,
    // with the reason. At a folder the menu itself is only for who may change it.
    const bundle = n.kind === "bundle" ? bundleOf(n.path) : undefined;
    const off =
      bundle && !change
        ? {
            disabled: bundle.general_inbox
              ? t("ex.offInbox")
              : t("ex.offRole", {
                  groups: bundle.maintainers?.length ? show.groups(bundle.maintainers) : t("roles.nobody"),
                }),
          }
        : {};
    if (change || bundle) {
      items.push({
        label: t("ex.newNote"),
        ...off,
        run: () => {
          leave();
          props.onNewNote(n.path);
        },
      });
      items.push({
        label: t("ft.newSubfolder"),
        ...off,
        run: () => {
          setNotesHere([]);
          setPanel({ kind: "subfolder", node: n });
        },
      });
      items.push({
        label: t("ex.select"),
        ...off,
        run: () => {
          reveal(n.path);
          setSelecting({ bundle: bundleOf(n.path)?.path ?? n.path, at: n.path, files: new Set() });
        },
      });
    }
    if (change && n.kind === "folder") {
      items.push({ label: t("ft.rename"), run: () => setPanel({ kind: "rename", node: n }) });
      items.push({
        label: t("ft.merge"),
        run: () =>
          void withNotes(n.path, (files) =>
            setPanel({
              kind: "target",
              title: t("ft.mergeTitle", { folder: n.name }),
              bundle: bundleOf(n.path)?.path ?? "",
              exclude: n.path,
              files,
              keepFrom: n.path,
            }),
          ),
      });
      items.push({
        label: t("ft.dissolve"),
        run: () =>
          void withNotes(n.path, (files) =>
            setPanel({
              kind: "preview",
              title: t("ft.dissolveTitle", { folder: n.name }),
              moves: movesUnder(files, n.path, dirOf(n.path)),
            }),
          ),
      });
    }
    if (n.kind === "bundle") {
      items.push({
        label: t("ac.roles"),
        run: () => {
          leave();
          props.onOpenRoles();
        },
      });
    }
    return items;
  };
  /**
   * What one can do at a bundle or folder, the same in the tree, the list and
   * the favourites. `tabbable` among the favourites: they are no tree, which
   * Tab would leave.
   */
  const actionsAt = (path: string, tabbable = false): ReactNode => {
    const n = nodes.get(path);
    if (!n || selecting) return null;
    const name = labelOf(n);
    const items = menuFor(n);
    const favourite = favouriteOf(n);
    if (!maySearch(n) && !favourite && items.length === 0) return null;
    return (
      <span className="ex-acts">
        {maySearch(n) && (
          <RowAction
            icon="search"
            label={t("scope.label", { folder: name })}
            tabbable={tabbable}
            run={() => searchHere(n)}
          />
        )}
        {favourite && (
          <FavouriteAction name={name} on={isFavourite(favourite)} tabbable={tabbable} run={() => toggle(favourite)} />
        )}
        {items.length > 0 && (
          <MoreMenu
            items={items}
            title={t("ft.menu", { folder: name })}
            up={false}
            notTabbable={!tabbable}
            onTriggerKey={symbolKey}
          />
        )}
      </span>
    );
  };
  const noteActions = (file: string, name: string, tabbable = false): ReactNode => (
    <span className="ex-acts">
      <FavouriteAction
        name={name}
        on={favouriteNote(file) !== null}
        tabbable={tabbable}
        run={() => void toggleNote(file)}
      />
    </span>
  );
  const actions = (row: FolderRow): ReactNode => actionsAt(row.path);
  const leafActions = (leaf: Leaf): ReactNode =>
    leaf.kind !== "note" || leaf.file === undefined || selecting ? null : noteActions(leaf.file, leaf.label);
  /** Tab, the context-menu key or Shift+F10: leads to the symbols of the row in focus. */
  const menuKey = (e: React.KeyboardEvent<HTMLElement>): boolean => {
    const tab = e.key === "Tab" && !e.shiftKey;
    if (!tab && e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return false;
    const first = e.currentTarget.closest(".ftv-line")?.querySelector<HTMLElement>(".ex-acts button");
    if (!first) return false;
    first.focus();
    e.preventDefault();
    return true;
  };
  /** A letter typed at a row goes into the search, as in the other folder trees. */
  const typeKey = (key: string): void => {
    setQuery(key);
    box.current?.querySelector<HTMLElement>(".ex-search input")?.focus();
  };
  const choose = (v: ExplorerView): void => {
    setView(v);
    saveExplorerView(v);
    // One goes on where one was: at the open section, else at the folder.
    if (marked === null || !nodes.has(marked)) return;
    toFocus.current = true;
    reveal(marked, openNote && dirOf(openNote.file) === marked ? "note" : "folder");
  };

  const markedNode = marked === null ? undefined : nodes.get(marked);
  const searching = query.trim() !== "";
  return (
    <div className="ex-box" ref={box}>
      <div className="ex-head">
        <h2>{t("ex.title")}</h2>
        {(["tree", "list"] as const).map((v) => (
          <button
            key={v}
            type="button"
            className={`iconbtn${view === v ? " on" : ""}`}
            aria-pressed={view === v}
            aria-label={t(v === "tree" ? "ex.viewTree" : "ex.viewList")}
            title={t(v === "tree" ? "ex.viewTree" : "ex.viewList")}
            onClick={() => choose(v)}
          >
            <Icon name={v} size={16} />
          </button>
        ))}
        {props.onPin && (
          <button
            type="button"
            className={`iconbtn${props.docked ? " on" : ""}`}
            aria-pressed={props.docked === true}
            aria-label={t(props.docked ? "ex.unpin" : "ex.pin")}
            title={t(props.docked ? "ex.unpin" : "ex.pin")}
            onClick={() => props.onPin?.(!props.docked, marked ?? undefined)}
          >
            <Icon name="pin" size={16} />
          </button>
        )}
        <button
          type="button"
          className="iconbtn"
          aria-label={t("ex.close")}
          title={t("ex.close")}
          onClick={props.onClose}
        >
          <Icon name="x" />
        </button>
      </div>
      <ExplorerSearch
        adapter={adapter}
        nodes={nodes}
        place={show.place}
        query={query}
        setQuery={setQuery}
        onFolder={(path) => {
          setQuery("");
          find(path);
        }}
        onNote={(file) => openFile(file)}
      />
      {undo && (
        <div className="ft-undo" role="status">
          <span>{t("ft.moved", { count: undo.moves.length })}</span>
          <button
            type="button"
            className="btn-tiny"
            onClick={() =>
              setPanel({
                kind: "preview",
                title: t("ft.undoTitle"),
                moves: reversed(undo.moves),
                fingerprints: undo.fingerprints,
              })
            }
          >
            {t("ft.undo")}
          </button>
          <button
            type="button"
            className="btn-tiny"
            aria-label={t("ft.close")}
            title={t("ft.close")}
            onClick={() => setUndo(null)}
          >
            ✕
          </button>
        </div>
      )}
      {!searching && !selecting && shownFavourites.length > 0 && (
        <Favourites
          list={shownFavourites}
          actions={(f) => (f.kind === "note" ? noteActions(f.at, f.label, true) : actionsAt(f.at, true))}
          onKey={menuKey}
        />
      )}
      <div className="ex-tree" hidden={searching} ref={tree}>
        {view === "list" ? (
          <FolderList<Leaf>
            rows={rows}
            nodes={nodes}
            at={marked}
            leaves={leaves}
            label={t("ex.listTop")}
            onGo={(path) => setMarked(path)}
            meta={(r) => (props.counts ? <span className="n">{r.count}</span> : null)}
            actions={actions}
            renderLeaf={renderLeaf}
            leafActions={leafActions}
            onRowKey={(_, e) => menuKey(e)}
            onTypeKey={typeKey}
          />
        ) : (
          <FolderTreeView<Leaf>
            rows={rows}
            label={t("ex.tree")}
            expanded={open.filter((p) => nodes.has(p))}
            onExpandedChange={setOpen}
            {...(marked !== null ? { marked } : {})}
            onMark={setMarked}
            meta={(r) => (props.counts ? <span className="n">{r.count}</span> : null)}
            actions={actions}
            onRowKey={(_, e) => void menuKey(e)}
            onTypeKey={typeKey}
            withLeaves
            leaves={leaves}
            renderLeaf={(leaf) => renderLeaf(leaf)}
            leafActions={leafActions}
            onLeafKey={(leaf, e) => {
              if (leaf.kind === "note" && !selecting && menuKey(e)) return;
              if (e.key !== "Enter" && !(e.key === " " && selecting)) return;
              e.preventDefault();
              takeLeaf(leaf);
            }}
          />
        )}
      </div>

      {!searching && !selecting && markedNode && (
        <FolderInfo
          node={markedNode}
          bundle={bundleOf(markedNode.path)}
          below={folders.get(markedNode.path)?.below}
          show={show}
          onShow={reveal}
        />
      )}
      {!searching && selecting && (
        <section className="ex-foot ft-selection" aria-label={t("ft.selectionLabel")}>
          <span>{t("ft.selected", { count: selecting.files.size })}</span>
          <button
            type="button"
            className="btn-tiny"
            onClick={() =>
              void withNotes(selecting.at, (files) => setSelecting((s) => s && { ...s, files: new Set(files) }))
            }
          >
            {t("ex.selectAllIn", { folder: nodes.get(selecting.at)?.name || t("bt.root") })}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={selecting.files.size === 0}
            onClick={() =>
              setPanel({
                kind: "target",
                title: t("ft.moveTitle", { count: selecting.files.size }),
                bundle: selecting.bundle,
                files: [...selecting.files],
              })
            }
          >
            {t("ft.moveTo")}
          </button>
          <button type="button" className="btn" onClick={() => setSelecting(null)}>
            {t("ex.selectCancel")}
          </button>
        </section>
      )}

      <ActionModal
        open={panel !== null}
        onClose={() => setPanel(null)}
        label={panel && "title" in panel ? panel.title : t("ex.title")}
        wide
      >
        {panel?.kind === "subfolder" && (
          <SubfolderForm
            adapter={adapter}
            node={panel.node}
            notesHere={notesHere}
            loadNotesHere={() =>
              void notesUnder(panel.node.path)
                .then((all) => setNotesHere(all.filter((x) => dirOf(x.file) === panel.node.path)))
                .catch((e: unknown) => onToast(errorText(e), true))
            }
            onMove={(moves) => setPanel({ kind: "preview", title: t("ft.subfolderTitle"), moves })}
            onCreated={async (file) => {
              setPanel(null);
              await refresh();
              openFile(file);
            }}
            onClose={() => setPanel(null)}
          />
        )}
        {panel?.kind === "rename" && (
          <RenameFolderForm
            node={panel.node}
            onNext={(newPath) =>
              void withNotes(panel.node.path, (files) =>
                setPanel({
                  kind: "preview",
                  title: t("ft.renameTitle", { folder: panel.node.name }),
                  moves: movesUnder(files, panel.node.path, newPath),
                }),
              )
            }
            onClose={() => setPanel(null)}
          />
        )}
        {panel?.kind === "target" && (
          <TargetForm
            title={panel.title}
            folders={[...nodes.values()].filter(
              (n) =>
                bundleOf(n.path)?.path === panel.bundle &&
                n.kind !== "container" &&
                (panel.exclude === undefined || !(n.path === panel.exclude || n.path.startsWith(`${panel.exclude}/`))),
            )}
            onNext={(target) =>
              setPanel({
                kind: "preview",
                title: panel.title,
                moves:
                  panel.keepFrom !== undefined
                    ? movesUnder(panel.files, panel.keepFrom, target)
                    : movesInto(panel.files, target),
              })
            }
            onClose={() => setPanel(null)}
          />
        )}
        {panel?.kind === "preview" && (
          <MovePreview
            key={JSON.stringify(panel.moves)}
            adapter={adapter}
            title={panel.title}
            moves={panel.moves}
            {...(panel.fingerprints ? { fingerprints: panel.fingerprints } : {})}
            onDone={async (moved) => {
              setPanel(null);
              // The way back, valid while none of the notes changes.
              setUndo(
                panel.fingerprints
                  ? null
                  : {
                      moves: moved.map((m) => ({ from: m.from, to: m.to })),
                      fingerprints: Object.fromEntries(moved.map((m) => [m.to, m.fingerprint])),
                    },
              );
              onToast(t("ft.moved", { count: moved.length }));
              await refresh();
            }}
            onClose={() => setPanel(null)}
          />
        )}
      </ActionModal>
    </div>
  );
}

/** From the symbols of a row back to the row itself. */
function backToRow(from: Element): void {
  from.closest(".ftv-line")?.querySelector<HTMLElement>(".ftv-row, [data-row]")?.focus();
}

/**
 * The keys at the symbols of a row: Tab or → goes on, Shift+Tab or ← goes
 * back, from the first one and with Escape to the row. After the last one
 * Tab leaves the tree as usual. Tab stops by hand, since only the row in
 * focus may take part: with every symbol a stop of its own, Tab would go
 * through the whole tree.
 */
function symbolKey(e: React.KeyboardEvent<HTMLElement>): void {
  const all = [...(e.currentTarget.closest(".ex-acts")?.querySelectorAll<HTMLElement>("button") ?? [])];
  const i = all.indexOf(e.currentTarget);
  const forth = e.key === "ArrowRight" || (e.key === "Tab" && !e.shiftKey);
  const back = e.key === "ArrowLeft" || (e.key === "Tab" && e.shiftKey);
  if (forth && i < all.length - 1) all[i + 1]?.focus();
  else if (back && i > 0) all[i - 1]?.focus();
  else if (back || e.key === "Escape") backToRow(e.currentTarget);
  else return;
  e.preventDefault();
  e.stopPropagation();
}

/** The section the page is at, else its note. */
const openLeaf = (area: HTMLElement): HTMLElement | null =>
  area.querySelector<HTMLElement>(".ex-leaf.ex-at") ?? area.querySelector<HTMLElement>(".ex-leaf.ex-current");

/** The row of a note or section: in the tree around it, in the list its button. */
const rowOfLeaf = (leaf: HTMLElement | null | undefined): HTMLElement | null =>
  leaf?.closest<HTMLElement>(".ftv-row") ?? leaf?.querySelector<HTMLElement>("[data-row]") ?? null;

/** Puts the focus on the section or note the page shows; false while it is not drawn yet. */
function focusOpen(area: HTMLElement): boolean {
  const row = rowOfLeaf(openLeaf(area));
  if (!row) return false;
  focusRow(area, row);
  return true;
}

/** Puts the focus on the marked folder; false while it is not drawn yet. */
function focusMarked(area: HTMLElement): boolean {
  const row = area.querySelector<HTMLElement>(MARKED_ROW);
  if (!row) return false;
  focusRow(area, row);
  return true;
}

function focusRow(area: HTMLElement, row: HTMLElement): void {
  // In the list one row at a time can be reached by Tab.
  if (row.dataset.row !== undefined) for (const x of area.querySelectorAll<HTMLElement>("[data-row]")) x.tabIndex = -1;
  row.tabIndex = 0;
  row.focus({ preventScroll: true });
}

/** Puts the focus on a note or on «Show 10 more», and brings it into view. */
function focusLeaf(area: HTMLElement, id: string): void {
  const leaf = [...area.querySelectorAll<HTMLElement>("[data-leaf]")].find((x) => x.dataset.leaf === id);
  const row = rowOfLeaf(leaf);
  if (!row) return;
  focusRow(area, row);
  row.scrollIntoView?.({ block: "nearest" });
}

/** A symbol over the right end of a row, reached from the row (`symbolKey`). */
function RowAction(props: {
  icon: IconName;
  label: string;
  on?: boolean;
  tabbable: boolean;
  run: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      className={`iconbtn${props.on ? " fav" : ""}`}
      tabIndex={props.tabbable ? 0 : -1}
      aria-label={props.label}
      title={props.label}
      onClick={props.run}
      onKeyDown={symbolKey}
    >
      <Icon name={props.icon} size={15} />
    </button>
  );
}

function FavouriteAction(props: { name: string; on: boolean; tabbable: boolean; run: () => void }): JSX.Element {
  const { t } = useI18n();
  const label = t(props.on ? "ex.favRemoveNamed" : "ex.favAddNamed", { name: props.name });
  return <RowAction icon="heart" label={label} on={props.on} tabbable={props.tabbable} run={props.run} />;
}

/**
 * Scrolls the tree or list so far that the marked folder (or what is open)
 * is seen with some rows below it, and not at all where it is already.
 */
function bringIntoView(area: HTMLElement, to: "folder" | "note"): void {
  const list = area.querySelector(".ex-list") !== null;
  const rows = [...area.querySelectorAll<HTMLElement>(list ? ".ftv-line" : ".ftv-row")];
  const wanted = (sel: string): number => rows.findIndex((r) => r.matches(sel) || r.querySelector(sel) !== null);
  const leaf = to === "note" ? openLeaf(area) : null;
  const open = leaf === null ? -1 : rows.findIndex((r) => r.contains(leaf));
  const at = open >= 0 ? open : wanted(list ? ".ex-up" : ".shown");
  const row = rows[at]?.getBoundingClientRect();
  const last = rows[Math.min(at + ROWS_BELOW, rows.length - 1)]?.getBoundingClientRect();
  if (!row || !last) return;
  const box = area.getBoundingClientRect();
  // So far up that the row above is still seen.
  const most = row.top - row.height - box.top;
  if (row.top < box.top) area.scrollTop += most;
  else if (last.bottom > box.bottom) area.scrollTop += Math.max(0, Math.min(last.bottom - box.bottom, most));
}

interface ShownFavourite {
  favourite: Favourite;
  /** Its path in the tree, or its file; `path` is what one reads. */
  at: string;
  kind: "bundle" | "folder" | "container" | "note";
  label: string;
  path: string;
  open: () => void;
}

/** Above the tree or the list: what the person marked, in the order they did. */
function Favourites(props: {
  list: readonly ShownFavourite[];
  /** The same symbols as at its row in the tree. */
  actions: (f: ShownFavourite) => ReactNode;
  onKey: (e: React.KeyboardEvent<HTMLElement>) => boolean;
}): JSX.Element {
  const { t } = useI18n();
  return (
    <section className="ex-favs" aria-label={t("ex.favs")}>
      <div className="psec">{t("ex.favs")}</div>
      <ul>
        {props.list.map((f) => (
          <li key={favouriteId(f.favourite)} className="ftv-line">
            <button
              type="button"
              className="ex-fav"
              data-row=""
              title={f.path}
              onClick={f.open}
              onKeyDown={(e) => void props.onKey(e)}
            >
              {f.kind === "note" ? <Icon name="note" size={13} /> : <FolderMark kind={f.kind} size={13} />}
              <span className="t">{f.label}</span>
              {/* Two folders can have the same name. */}
              <span className="p">{dirOf(f.path)}</span>
            </button>
            {props.actions(f)}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Below the tree: where the marked row lies, what is in it, and who may do what there. */
function FolderInfo(props: {
  node: TreeNode;
  bundle: BundleNode | undefined;
  below: { notes: number; sections: number } | undefined;
  show: { place: (path: string) => string; groups: (list: readonly string[]) => string };
  onShow: (path: string) => void;
}): JSX.Element {
  const { t } = useI18n();
  const { node, bundle, below, show } = props;
  const role = (list: readonly string[] | undefined): string =>
    list && list.length > 0 ? show.groups(list) : t("roles.nobody");
  const parts = pathParts(`${node.path}/x`, bundle?.path, show.place);
  return (
    <section className="ex-foot" aria-label={t("ex.info")}>
      {parts.length > 0 && (
        <NotePath file={`${node.path}/x`} bundle={bundle?.path} place={show.place} onShow={props.onShow} />
      )}
      {below && (
        <p>
          {t("ex.countNotes", { count: below.notes })} · {t("ex.countSections", { count: below.sections })}
        </p>
      )}
      {bundle && (
        <dl>
          <dt>{t("ac.read")}</dt>
          <dd>{role(bundle.readers)}</dd>
          <dt>{t("ac.change")}</dt>
          <dd>{role(bundle.maintainers)}</dd>
          <dt>{t("ac.confirm")}</dt>
          <dd>{role(bundle.confirmers)}</dd>
        </dl>
      )}
    </section>
  );
}

type Hit = { kind: "folder"; node: TreeNode } | { kind: "note"; note: Browsed };

/**
 * The explorer's search: names of bundles, folders and files, a part is
 * enough. Folders come from the tree at once, notes from the server a moment
 * later, below them. The focus stays in the field; ↑/↓ move the mark, Enter
 * takes it. The first hit is marked from the start, so typing and Enter is
 * enough, and one sees what Enter does.
 */
function ExplorerSearch(props: {
  adapter: Adapter;
  nodes: ReadonlyMap<string, TreeNode>;
  place: (path: string) => string;
  query: string;
  setQuery: (q: string) => void;
  onFolder: (path: string) => void;
  onNote: (file: string) => void;
}): JSX.Element {
  const { t } = useI18n();
  const { adapter, query, place } = props;
  const [found, setFound] = useState<{ query: string; notes: Browsed[]; total: number } | null>(null);
  const [cur, setCur] = useState(0);
  const listId = useId();
  const q = query.trim();
  useEffect(() => {
    if (q === "") {
      setFound(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void adapter
        .callTool("browse_notes", {
          words: q.replace(/\*/g, " ").split(/\s+/).filter(Boolean).slice(0, 20),
          limit: HITS,
        })
        .then((res) => {
          if (cancelled) return;
          const sc = res.isError ? undefined : (res.structuredContent as { notes?: Browsed[]; total?: number });
          setFound({ query: q, notes: sc?.notes ?? [], total: sc?.total ?? 0 });
        })
        // Without the server's answer the folders still help.
        .catch(() => {
          if (!cancelled) setFound({ query: q, notes: [], total: 0 });
        });
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [adapter, q]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: other text is the trigger: the mark goes back to the first hit.
  useEffect(() => setCur(0), [q]);

  const ranked =
    q === ""
      ? { hits: [], more: 0 }
      : rankFolderPaths(
          [...props.nodes.values()].filter((n) => n.path !== ""),
          q,
          (n) => place(n.path),
          HITS,
          (n) => n.kind === "bundle",
        );
  const notes = q === "" ? [] : (found?.notes ?? []);
  const items: Hit[] = [
    ...ranked.hits.map((h) => ({ kind: "folder" as const, node: h.item })),
    ...notes.map((note) => ({ kind: "note" as const, note })),
  ];
  const at = Math.min(cur, items.length - 1);
  const take = (h: Hit | undefined): void => {
    if (h?.kind === "folder") props.onFolder(h.node.path);
    else if (h?.kind === "note") props.onNote(h.note.file);
  };
  const optionId = (i: number): string => `${listId}-${i}`;
  useEffect(() => {
    document.getElementById(`${listId}-${at}`)?.scrollIntoView?.({ block: "nearest" });
  }, [at, listId]);

  /** A text with every word of the search marked. */
  const shown = (text: string): ReactNode => {
    const parts: ReactNode[] = [];
    let from = 0;
    for (const [a, b] of wordRanges(text, q)) {
      parts.push(text.slice(from, a), <mark key={a}>{text.slice(a, b)}</mark>);
      from = b;
    }
    parts.push(text.slice(from));
    return parts;
  };
  const option = (i: number, h: Hit, inner: ReactNode): JSX.Element => (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the field holds the focus and the keys (aria-activedescendant); an option is never focused itself.
    <div
      key={h.kind === "folder" ? h.node.path : h.note.file}
      id={optionId(i)}
      role="option"
      tabIndex={-1}
      aria-selected={i === at}
      className={`ex-hit${i === at ? " cur" : ""}`}
      onClick={() => take(h)}
    >
      {inner}
    </div>
  );
  const settled = found?.query === q;
  return (
    <>
      <div className="ex-search">
        <Icon name="search" size={15} />
        <input
          type="text"
          role="combobox"
          aria-expanded={items.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          {...(items.length > 0 ? { "aria-activedescendant": optionId(at) } : {})}
          aria-label={t("ex.search")}
          placeholder={t("ex.search")}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => props.setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && q !== "") {
              e.preventDefault();
              props.setQuery("");
            } else if (e.key === "ArrowDown" && q === "") {
              // From the folder one is at, else from the top.
              const area = e.currentTarget.closest(".ex-box")?.querySelector<HTMLElement>(".ex-tree");
              const row =
                (area ? rowOfLeaf(openLeaf(area)) : null) ??
                area?.querySelector<HTMLElement>(MARKED_ROW) ??
                area?.querySelector<HTMLElement>('[role="tree"] [tabindex="0"], .ex-list [tabindex="0"]');
              if (!row) return;
              e.preventDefault();
              row.focus();
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setCur(Math.max(0, Math.min(at + (e.key === "ArrowDown" ? 1 : -1), items.length - 1)));
            } else if (e.key === "Enter" && q !== "") {
              e.preventDefault();
              take(items[at]);
            }
          }}
        />
      </div>
      {q !== "" && (
        <div className="ex-hits">
          <div role="listbox" id={listId} aria-label={t("ex.hits")}>
            {ranked.hits.length > 0 && (
              // biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader.
              <div role="group" aria-label={t("ex.folders")}>
                <div className="psec">{t("ex.folders")}</div>
                {items.map((h, i) =>
                  h.kind !== "folder"
                    ? null
                    : option(
                        i,
                        h,
                        <>
                          <FolderMark kind={h.node.kind} size={14} />
                          <span className="ex-hit-t">{shown(place(h.node.path))}</span>
                        </>,
                      ),
                )}
                {ranked.more > 0 && <div className="sugmore">{t("sug.moreFolders", { count: ranked.more })}</div>}
              </div>
            )}
            {notes.length > 0 && (
              // biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader.
              <div role="group" aria-label={t("ex.notes")}>
                <div className="psec">{t("ex.notes")}</div>
                {items.map((h, i) =>
                  h.kind !== "note"
                    ? null
                    : option(
                        i,
                        h,
                        <>
                          <Icon name="note" size={14} />
                          <span className="ex-hit-t">
                            {shown(place(h.note.file))}
                            {h.note.own_title && <span className="meta"> {shown(h.note.title)}</span>}
                          </span>
                          {h.note.inbox && <span className="marker">{t("ex.inInbox")}</span>}
                        </>,
                      ),
                )}
                {(found?.total ?? 0) > notes.length && (
                  <div className="sugmore">{t("ex.moreNotes", { count: (found?.total ?? 0) - notes.length })}</div>
                )}
              </div>
            )}
          </div>
          {items.length === 0 && settled && <p className="hintline">{t("ex.none", { query: q })}</p>}
        </div>
      )}
    </>
  );
}
