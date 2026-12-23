import { Dialog } from "@ark-ui/react/dialog";
import { type JSX, type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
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
import { Icon } from "../lib/icons.js";
import { loadExplorerFolders, saveExplorerFolders } from "../lib/nav-store.js";
import { type ExplorerView, loadExplorerView, saveExplorerView } from "../lib/preferences.js";
import { MY_AREA } from "../lib/query.js";
import { ActionModal } from "../lib/ui/ActionModal.js";
import { FolderMark } from "../lib/ui/FolderMark.js";
import { FolderTreeView, type TreeLeaf } from "../lib/ui/FolderTreeView.js";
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
  /** The note open on the page: shown, marked, with its sections. */
  openNote?: { file: string; sections: readonly { id: string; title: string; depth: number }[] } | undefined;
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
  notes: Browsed[];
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
}

/** Notes shown per folder at a time. */
const PAGE = 50;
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
/** The common folder of all bundles, left out as in every folder tree. */
const COMMON = "bundles";

export function Explorer(props: ExplorerProps): JSX.Element {
  const { t } = useI18n();
  const content = useRef<HTMLDivElement>(null);
  return (
    <Dialog.Root
      open
      onOpenChange={(d) => {
        if (!d.open) props.onClose();
      }}
      // In the search field Escape empties the text first; a second one
      // closes the drawer. The field empties itself.
      onEscapeKeyDown={(e) => {
        const at = e.target as HTMLInputElement | null;
        if (at?.closest?.(".ex-search") && at.value.trim() !== "") e.preventDefault();
      }}
      initialFocusEl={() => content.current?.querySelector<HTMLElement>(".ex-search input") ?? null}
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
  const [listing, setListing] = useState<{ bundles: BundleNode[]; plain: string[]; admin: boolean } | null>(null);
  const [open, setOpen] = useState<string[]>(loadExplorerFolders);
  const [marked, setMarked] = useState<string | null>(null);
  const [folders, setFolders] = useState<ReadonlyMap<string, FolderNotes>>(new Map());
  const [query, setQuery] = useState("");
  const [menuOpen, setMenuOpen] = useState<string | null>(null);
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
    async (path: string, how: { more?: boolean; fresh?: boolean } = {}): Promise<void> => {
      const have = how.more ? (latest.current.get(path)?.notes ?? []) : [];
      try {
        const res = await adapter.callTool("browse_notes", {
          folder: navOf(path),
          limit: PAGE,
          ...(have.length > 0 ? { offset: have.length } : {}),
          ...(how.fresh ? { fresh: true } : {}),
        });
        if (res.isError) return onToast(errorText(res), true);
        const sc = res.structuredContent as unknown as Partial<FolderNotes> | undefined;
        setFolders((m) =>
          new Map(m).set(path, {
            notes: [...have, ...(sc?.notes ?? [])],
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
    return [{ favourite: f, kind: node.kind, label: labelOf(node), path: show.place(path), open: () => reveal(path) }];
  });

  // ---- where one is ---
  const wayTo = (path: string): string[] => {
    const way: string[] = [];
    for (let p: string | null = path; p !== null; p = nodes.get(p)?.parent ?? null) way.push(p);
    return way;
  };
  const reveal = (path: string): void => {
    setOpen((o) => [...new Set([...o, ...wayTo(path)])]);
    setMarked(path);
    window.setTimeout(() => {
      box.current?.querySelector(".ftv-row.shown, .ex-current")?.scrollIntoView?.({ block: "nearest" });
    }, 60);
  };
  const placed = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the tree is there: afterwards the person decides what is open and marked.
  useEffect(() => {
    if (placed.current || nodes.size === 0) return;
    placed.current = true;
    const wanted = props.at === MY_AREA ? listing?.bundles.find((b) => b.my_area)?.path : props.at;
    const at =
      wanted === undefined
        ? undefined
        : nodes.has(wanted)
          ? wanted
          : [...nodes.keys()].find((p) => p !== "" && navOf(p) === wanted);
    const here = openNote ? dirOf(openNote.file) : undefined;
    if (at !== undefined) reveal(at);
    else if (here !== undefined && nodes.has(here)) reveal(here);
  }, [nodes]);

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
    for (const n of held.notes) {
      list.push({ id: n.file, label: nameOf(n), folder, kind: "note", file: n.file });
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
    const rest = held.total - held.notes.length;
    if (rest > 0) {
      list.push({
        id: `${NOT_A_FILE}more:${folder}`,
        label: t("ft.nextPage", { count: Math.min(PAGE, rest) }),
        folder,
        kind: "more",
      });
    }
    leaves.set(folder, list);
  }

  const openFile = (file: string, section?: string): void => {
    props.onClose();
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
    if (leaf.kind === "more") void loadFolder(leaf.folder, { more: true });
    else if (leaf.kind === "inbox") {
      props.onClose();
      props.onOpenInbox();
    } else if (leaf.file === undefined) return;
    else if (selecting) {
      if (mayTick(leaf)) tick(leaf.file);
    } else openFile(leaf.file, leaf.section);
  };
  /** `onKeyDown`: in the list the button itself is the row; in the tree the row has the focus. */
  const renderLeaf = (leaf: Leaf, onKeyDown?: (e: React.KeyboardEvent<HTMLElement>) => void): JSX.Element => {
    const current = leaf.kind === "note" && leaf.file === openNote?.file;
    const indent = leaf.kind === "section" ? { paddingLeft: `${14 + Math.max(0, (leaf.depth ?? 1) - 1) * 10}px` } : {};
    return (
      <span className={`ex-leaf ${leaf.kind}${current ? " ex-current" : ""}`} style={indent}>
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

  const menuFor = (n: TreeNode): MoreItem[] => {
    const items: MoreItem[] = [];
    const change = mayChange(n.path) && n.kind !== "container" && !bundleOf(n.path)?.general_inbox;
    // Inside the own area the filter would write its id into the search
    // field (ADR 0078); the area itself has a name for it.
    const inOwnArea = bundleOf(n.path)?.my_area === true && n.kind === "folder";
    if (n.path !== "" && !inOwnArea) {
      items.push({
        label: t("ex.searchHere"),
        run: () => {
          props.onClose();
          props.onSearchIn(bundleOf(n.path)?.my_area ? MY_AREA : navOf(n.path));
        },
      });
    }
    const favourite = favouriteOf(n);
    if (favourite) {
      items.push({ label: t(isFavourite(favourite) ? "ex.favRemove" : "ex.favAdd"), run: () => toggle(favourite) });
    }
    if (change) {
      items.push({
        label: t("ex.newNote"),
        run: () => {
          props.onClose();
          props.onNewNote(n.path);
        },
      });
      items.push({
        label: t("ft.newSubfolder"),
        run: () => {
          setNotesHere([]);
          setPanel({ kind: "subfolder", node: n });
        },
      });
      items.push({
        label: t("ex.select"),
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
          props.onClose();
          props.onOpenRoles();
        },
      });
    }
    return items;
  };
  const actions = (row: FolderRow): ReactNode => {
    const n = nodes.get(row.path);
    const items = n && !selecting ? menuFor(n) : [];
    if (items.length === 0) return null;
    return (
      <span className="ft-menu">
        <MoreMenu
          items={items}
          title={t("ft.menu", { folder: row.label ?? row.path })}
          up={false}
          notTabbable
          open={menuOpen === row.path}
          onOpenChange={(o) => setMenuOpen(o ? row.path : null)}
        />
      </span>
    );
  };

  const leafActions = (leaf: Leaf): ReactNode => {
    const { file } = leaf;
    if (leaf.kind !== "note" || file === undefined || selecting) return null;
    return (
      <span className="ft-menu">
        <MoreMenu
          items={[
            {
              label: t(favouriteNote(file) ? "ex.favRemove" : "ex.favAdd"),
              run: () => void toggleNote(file),
            },
          ]}
          title={t("ft.menu", { folder: leaf.label })}
          up={false}
          notTabbable
          open={menuOpen === leaf.id}
          onOpenChange={(o) => setMenuOpen(o ? leaf.id : null)}
        />
      </span>
    );
  };
  /** The context-menu key, or Shift+F10: opens the «…» of the row in focus. */
  const menuKey = (id: string, e: React.KeyboardEvent<HTMLElement>): boolean => {
    if (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return false;
    const n = nodes.get(id);
    if (n && menuFor(n).length === 0) return false;
    e.preventDefault();
    setMenuOpen(id);
    return true;
  };
  const choose = (v: ExplorerView): void => {
    setView(v);
    saveExplorerView(v);
    // Back in the tree one sees where one was in the list.
    if (v === "tree" && marked !== null && nodes.has(marked)) reveal(marked);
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
          reveal(path);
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
        <Favourites list={shownFavourites} onRemove={(f) => toggle(f)} />
      )}
      <div className="ex-tree" hidden={searching}>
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
            onRowKey={menuKey}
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
            onRowKey={(row, e) => void menuKey(row.path, e)}
            withLeaves
            leaves={leaves}
            renderLeaf={(leaf) => renderLeaf(leaf)}
            leafActions={leafActions}
            onLeafKey={(leaf, e) => {
              if (leaf.kind === "note" && !selecting && menuKey(leaf.id, e)) return;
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

interface ShownFavourite {
  favourite: Favourite;
  kind: "bundle" | "folder" | "container" | "note";
  label: string;
  path: string;
  open: () => void;
}

/** Above the tree or the list: what the person marked, in the order they did. */
function Favourites(props: { list: readonly ShownFavourite[]; onRemove: (f: Favourite) => void }): JSX.Element {
  const { t } = useI18n();
  return (
    <section className="ex-favs" aria-label={t("ex.favs")}>
      <div className="psec">{t("ex.favs")}</div>
      <ul>
        {props.list.map((f) => (
          <li key={favouriteId(f.favourite)}>
            <button type="button" className="ex-fav" title={f.path} onClick={f.open}>
              {f.kind === "note" ? <Icon name="note" size={13} /> : <FolderMark kind={f.kind} size={13} />}
              <span className="t">{f.label}</span>
              {/* Two folders can have the same name. */}
              <span className="p">{dirOf(f.path)}</span>
            </button>
            <button
              type="button"
              className="iconbtn"
              aria-label={t("ex.favRemoveNamed", { name: f.label })}
              title={t("ex.favRemove")}
              onClick={() => props.onRemove(f.favourite)}
            >
              <Icon name="star" size={14} />
            </button>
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
              const row = e.currentTarget
                .closest(".ex-box")
                ?.querySelector<HTMLElement>('.ex-tree [role="tree"] [tabindex="0"], .ex-tree .ex-list [tabindex="0"]');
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
