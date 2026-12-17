import { type JSX, useCallback, useEffect, useId, useMemo, useState } from "react";
import { type Adapter, errorText, type ToolResult } from "../lib/adapter.js";
import { useAreaDisplay } from "../lib/area-display.js";
import { forgetBundleRights, useIsAdmin } from "../lib/bundle-rights.js";
import { folderOf } from "../lib/corpus.js";
import {
  buildTree,
  dirOf,
  type FolderRow,
  isInboxFolder,
  type Move,
  matchFolderPath,
  movesInto,
  movesUnder,
  reversed,
  type TreeNode,
  visibleRows,
  wordRanges,
} from "../lib/folder-tree.js";
import { type I18n, useI18n } from "../lib/i18n.js";
import { newFolderNameProblem } from "../lib/names.js";
import { FolderPicker } from "../lib/ui/FolderPicker.js";
import { FolderTreeView, type TreeLeaf } from "../lib/ui/FolderTreeView.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";
import { type BundleCheckShown, BundleMaintenance } from "./BundleMaintenance.js";
import { type MoreItem, MoreMenu } from "./MoreMenu.js";
import { fileNameFor } from "./NewNote.js";

/**
 * «Settings → Bundles»: managing folders and bundles
 * (docs/graveyard/entwurf/ordner-verwalten.md, ADR 0088).
 *
 * **Bundles and ordinary folders look different.** A folder with
 * `.taflux.yaml` is a bundle and a permission boundary; a folder without one
 * is navigation only. Blurring them would invite a bundle per folder, and
 * every bundle is a repository candidate.
 *
 * One menu «…» per row instead of buttons, showing only what the person may
 * do there: inside a bundle its maintainers move notes, which is also how a
 * folder is created, renamed, merged or dissolved (`move_notes`); the admin
 * creates, renames and deletes bundles. Every move is previewed first and
 * can be undone. The inbox is not here: the start page is its way.
 */

export interface BundleNode {
  path: string;
  bundle_id: string;
  readers: string[];
  readers_declared: boolean;
  /** Absent for a bundle the person may not read (an admin sees it). */
  notes?: number;
  notes_in_subtree?: number;
  depth: number;
  /** The signed-in person may read it (from the server). */
  readable?: boolean;
  /** The person may change notes here (maintainer, ADR 0014). */
  may_change?: boolean;
  /** The general inbox: no target for a new note, no filing destination. */
  general_inbox?: boolean;
  /** The last check of the bundle (ADR 0064); admins only, absent if never. */
  check?: BundleCheckShown;
}

export interface InboxEntry {
  file: string;
  title: string;
  proposed_location?: string;
}

/** One structured tree-shape finding of `list_bundles` (`reasons.ts`). */
export interface TreeFinding {
  reason: string;
  params?: Record<string, string | number>;
  message: string;
}

export interface BundleTreeProps {
  adapter: Adapter;
  /** Opens a note (a note of an open folder, a first note just made). */
  onOpen: (file: string) => void;
  onMutated: () => void;
  onToast: (message: string, isError?: boolean) => void;
  /** «Roles…»: the category «Roles per bundle». */
  onOpenRoles?: () => void;
  reloadKey: number;
}

interface NoteEntry {
  file: string;
  title: string;
}

/** A note below its folder in the tree, or «next page» (`more`). */
interface NoteLeaf extends TreeLeaf {
  folder: string;
  file?: string;
  more?: boolean;
}

/** Starts the id of «next page»: no note's path starts so. */
const MORE = "\u0001more:";

const PAGE = 50;

/** What the form above the tree shows. One at a time. */
type Panel =
  | { kind: "newBundle"; parent: string }
  | { kind: "subfolder"; node: TreeNode }
  | { kind: "rename"; node: TreeNode }
  | { kind: "target"; title: string; bundle: string; exclude?: string; files: string[]; keepFrom?: string }
  | { kind: "preview"; title: string; moves: Move[]; fingerprints?: Record<string, string> }
  | { kind: "renameBundle"; node: TreeNode }
  | { kind: "deleteBundle"; node: TreeNode }
  | { kind: "maintain"; path: string };

export function BundleTree(props: BundleTreeProps): JSX.Element {
  const { adapter, onToast } = props;
  const { t, tx } = useI18n();
  const show = useAreaDisplay(adapter);
  const [bundles, setBundles] = useState<BundleNode[]>([]);
  const [plainFolders, setPlainFolders] = useState<string[]>([]);
  const [treeWarnings, setTreeWarnings] = useState<string[]>([]);
  const [treeFindings, setTreeFindings] = useState<TreeFinding[] | null>(null);
  const [treeChecked, setTreeChecked] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  /** The rows the person opened while a filter stands; before that, its hits' ways. */
  const [filterOpen, setFilterOpen] = useState<{ filter: string; open: string[] } | null>(null);
  /** The row whose «…» menu the context-menu key opened. */
  const [menuOpen, setMenuOpen] = useState<string | null>(null);
  /**
   * Readable notes per folder from `directory_overview`, as the search
   * panel counts them (docs/graveyard/entwurf/ordnerbaum.md#tfx-5d6dabb). Null until
   * read, or when the directory is not ready: then no row shows a count.
   */
  const [overview, setOverview] = useState<{ folder: string; notes: number }[] | null>(null);
  const [filter, setFilter] = useState("");
  const [showEmpty, setShowEmpty] = useState(true);
  const [notes, setNotes] = useState<Map<string, NoteEntry[]>>(new Map());
  const [pages, setPages] = useState<Map<string, number>>(new Map());
  const [selection, setSelection] = useState<{ bundle: string; files: Set<string>; all?: string } | null>(null);
  const [otherBundle, setOtherBundle] = useState<{ bundle: string; file: string } | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [undo, setUndo] = useState<{ moves: Move[]; fingerprints: Record<string, string> } | null>(null);
  // Creating, renaming and deleting a bundle is the admin's (ADR 0014).
  const isAdmin = useIsAdmin(adapter);
  const admin = isAdmin !== false;

  const load = useCallback(async () => {
    try {
      const tree = await adapter.callTool("list_bundles", {});
      if (!tree.isError) {
        const listed = tree.structuredContent ?? {};
        setBundles((listed.bundles as BundleNode[] | undefined) ?? []);
        setPlainFolders((listed.plain_folders as string[] | undefined) ?? []);
        setTreeWarnings((listed.warnings as string[] | undefined) ?? []);
        setTreeFindings((listed.findings as TreeFinding[] | undefined) ?? null);
        setTreeChecked(true);
      }
    } catch (e) {
      onToast(errorText(e), true);
    }
  }, [adapter, onToast]);

  /** The counts; after the person's own write it waits for that commit (`fresh`). */
  const loadCounts = useCallback(
    async (fresh: boolean) => {
      try {
        const res = await adapter.callTool("directory_overview", fresh ? { fresh: true } : {});
        const folders = res.isError ? undefined : res.structuredContent?.folders;
        setOverview(Array.isArray(folders) ? (folders as { folder: string; notes: number }[]) : null);
      } catch {
        // Without the directory the tree still works, without counts.
        setOverview(null);
      }
    },
    [adapter],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: `props.reloadKey` is the trigger: the host changes it to have the tree read again.
  useEffect(() => {
    void load();
    void loadCounts(false);
  }, [load, loadCounts, props.reloadKey]);

  const nodes = useMemo(() => {
    // The directory names folders as the search does (`folderOf`: without
    // a leading `bundles/`); the tree by their paths.
    const counts = new Map<string, number>();
    if (overview) {
      const byFolder = new Map([...buildTree(bundles, plainFolders).keys()].map((p) => [folderOf(`${p}/x.md`), p]));
      for (const f of overview) {
        const path = byFolder.get(f.folder);
        if (path !== undefined && path !== "") counts.set(path, (counts.get(path) ?? 0) + f.notes);
      }
    }
    return buildTree(bundles, plainFolders, overview ? counts : undefined);
  }, [bundles, plainFolders, overview]);
  /** Every row in tree order, empty bundles left out unless asked for. */
  const allRows = visibleRows(nodes, { open: new Set(nodes.keys()), filter: "", showEmpty });
  /**
   * The search rule over the path as shown (docs/graveyard/entwurf/ordnerbaum.md#tfx-6c6ead7):
   * the hits and the rows above them. Open is the way to the topmost hit
   * of each branch; a hit below another stays closed under it, so a word
   * that stands in a whole branch does not open all of it.
   */
  const shownPath = (n: TreeNode): string => (n.path === "" ? "" : show.place(n.path));
  const q = filter.trim();
  const hits = new Set(q === "" ? [] : allRows.filter((n) => matchFolderPath(shownPath(n), q)).map((n) => n.path));
  const keep = new Set<string>();
  for (const h of hits) {
    for (let p: string | null = h; p !== null; p = nodes.get(p)?.parent ?? null) keep.add(p);
  }
  const rows = q === "" ? allRows : allRows.filter((n) => keep.has(n.path));
  const autoOpen = [...keep].filter((p) => !hits.has(p));
  const expanded = q === "" ? [...open] : filterOpen?.filter === q ? filterOpen.open : autoOpen;
  const bundleOfNode = (n: TreeNode): BundleNode | undefined =>
    (n.kind === "bundle" ? n.bundle : n.owner) as BundleNode | undefined;
  const mayChange = (n: TreeNode): boolean => bundleOfNode(n)?.may_change === true;

  /** Every note under a folder, its inbox left out; read when needed. */
  const notesUnder = async (path: string): Promise<NoteEntry[]> => {
    const res = await adapter.callTool("list_notes", path === "" ? {} : { prefix: path });
    if (res.isError) throw new Error(errorText(res));
    const all = (res.structuredContent?.notes as NoteEntry[] | undefined) ?? [];
    return all.filter((n) => (path === "" || n.file.startsWith(`${path}/`)) && !isInboxFolder(dirOf(n.file), bundles));
  };
  const loadNotes = async (path: string): Promise<void> => {
    try {
      const under = await notesUnder(path);
      setNotes((m) =>
        new Map(m).set(
          path,
          under.filter((n) => dirOf(n.file) === path),
        ),
      );
    } catch (e) {
      onToast(errorText(e), true);
    }
  };
  /** Opened or closed by the person: a newly opened folder reads its notes. */
  const onExpandedChange = (paths: string[]): void => {
    for (const p of paths) {
      if (!expanded.includes(p) && nodes.get(p)?.kind !== "container" && !notes.has(p)) void loadNotes(p);
    }
    if (q === "") setOpen(new Set(paths));
    else setFilterOpen({ filter: q, open: paths });
  };

  /** After a write: the tree, the counts and the open folders read again. */
  const refresh = async (): Promise<void> => {
    forgetBundleRights(adapter);
    setNotes(new Map());
    props.onMutated();
    await load();
    void loadCounts(true);
    for (const p of open) if (nodes.get(p)?.kind !== "container") void loadNotes(p);
  };

  const tick = (file: string, bundle: string): void => {
    if (selection && selection.bundle !== bundle && selection.files.size > 0) {
      setOtherBundle({ bundle, file });
      return;
    }
    const files = new Set(selection?.bundle === bundle ? selection.files : []);
    if (files.has(file)) files.delete(file);
    else files.add(file);
    setSelection(files.size > 0 ? { bundle, files } : null);
  };
  const selectAll = async (n: TreeNode): Promise<void> => {
    try {
      const under = await notesUnder(n.path);
      setSelection(
        under.length > 0
          ? // biome-ignore lint/style/noNonNullAssertion: notes lie under this node, and every knowledge file lies in exactly one bundle.
            { bundle: bundleOfNode(n)!.path, files: new Set(under.map((x) => x.file)), all: n.name || n.path }
          : null,
      );
      if (under.length === 0) onToast(t("ft.noNotes"));
    } catch (e) {
      onToast(errorText(e), true);
    }
  };

  const menuFor = (n: TreeNode): MoreItem[] => {
    const items: MoreItem[] = [];
    const maint = mayChange(n);
    if (n.kind === "container") {
      if (admin) {
        items.push({ label: t("ft.newBundleHere"), run: () => setPanel({ kind: "newBundle", parent: n.path }) });
        items.push({ label: t("ft.rename"), run: () => setPanel({ kind: "renameBundle", node: n }) });
      }
      return items;
    }
    if (maint && !n.bundle?.general_inbox) {
      items.push({ label: t("ft.newSubfolder"), run: () => setPanel({ kind: "subfolder", node: n }) });
      items.push({ label: t("ft.selectNotes"), run: () => void selectAll(n) });
    }
    if (n.kind === "folder" && maint) {
      items.push({ label: t("ft.rename"), run: () => setPanel({ kind: "rename", node: n }) });
      items.push({
        label: t("ft.merge"),
        run: () =>
          void (async () => {
            const files = (await notesUnder(n.path)).map((x) => x.file);
            setPanel({
              kind: "target",
              title: t("ft.mergeTitle", { folder: n.name }),
              // biome-ignore lint/style/noNonNullAssertion: offered for kind "folder" only, and a folder node always carries its owner (folder-tree.ts).
              bundle: n.owner!.path,
              exclude: n.path,
              files,
              keepFrom: n.path,
            });
          })(),
      });
      items.push({
        label: t("ft.dissolve"),
        run: () =>
          void (async () => {
            const files = (await notesUnder(n.path)).map((x) => x.file);
            setPanel({
              kind: "preview",
              title: t("ft.dissolveTitle", { folder: n.name }),
              moves: movesUnder(files, n.path, dirOf(n.path)),
            });
          })(),
      });
    }
    if (n.kind === "bundle" && admin) {
      if (n.path !== "" && !n.bundle?.general_inbox) {
        items.push({ label: t("ft.rename"), run: () => setPanel({ kind: "renameBundle", node: n }) });
      }
      const holds = n.bundle?.notes_in_subtree;
      items.push({
        label: t("ft.delete"),
        danger: true,
        run: () => setPanel({ kind: "deleteBundle", node: n }),
        ...(holds !== undefined && holds > 0 ? { disabled: t("ft.deleteNotEmpty") } : {}),
        ...(n.bundle?.general_inbox ? { disabled: t("ft.deleteInbox") } : {}),
      });
      items.push({ label: t("bm.open"), run: () => setPanel({ kind: "maintain", path: n.path }) });
      if (props.onOpenRoles) items.push({ label: t("ft.roles"), run: props.onOpenRoles });
    }
    return items;
  };

  /** The name a row shows: «My area» for the own area, the root by its word. */
  const labelOf = (n: TreeNode): string =>
    n.path === "" ? t("bt.root") : n.kind === "bundle" ? (show.place(n.path).split("/").pop() ?? n.name) : n.name;
  const folderRows: FolderRow[] = rows.map((n) => ({
    path: n.path,
    depth: n.depth,
    count: n.count ?? 0,
    kind: n.kind,
    label: labelOf(n),
  }));
  /** The name with every word of the filter marked. */
  const nameShown = (row: FolderRow): JSX.Element | string => {
    const name = row.label ?? row.path;
    const ranges = wordRanges(name, q);
    if (ranges.length === 0) return name;
    const parts: (JSX.Element | string)[] = [];
    let at = 0;
    for (const [from, to] of ranges) {
      parts.push(name.slice(at, from), <mark key={from}>{name.slice(from, to)}</mark>);
      at = to;
    }
    parts.push(name.slice(at));
    return <>{parts}</>;
  };
  /** Count and readers; no count where the person may not read (an admin sees the bundle, not what is in it). */
  const meta = (row: FolderRow): JSX.Element | null => {
    const n = nodes.get(row.path);
    if (!n) return null;
    const b = n.kind === "bundle" ? (n.bundle as BundleNode) : undefined;
    const readable = (b ?? (n.owner as BundleNode | undefined))?.readable !== false;
    return (
      <>
        {!readable ? (
          <span className="ns-count none" title={t("bt.notReadable")}>
            —
          </span>
        ) : (
          overview && <span className="ns-count">{row.count}</span>
        )}
        {b && (
          <span className="ns-readers" title={b.readers_declared ? t("bt.declaredHere") : t("bt.inherited")}>
            {show.readers(b.readers)}
            {b.readers_declared ? "" : t("bt.inheritedMark")}
          </span>
        )}
      </>
    );
  };
  const actions = (row: FolderRow): JSX.Element | null => {
    const n = nodes.get(row.path);
    const items = n ? menuFor(n) : [];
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
  /**
   * The context-menu key (or Shift+F10) on a row opens its «…» menu
   * (docs/graveyard/entwurf/ordnerbaum.md#tfx-5d6dabb).
   */
  const onRowKey = (row: FolderRow, e: React.KeyboardEvent<HTMLElement>): void => {
    if (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return;
    const n = nodes.get(row.path);
    if (!n || menuFor(n).length === 0) return;
    e.preventDefault();
    setMenuOpen(row.path);
  };

  /** The notes of the open folders as leaves, a page at a time, and «next» as a leaf of its own. */
  const leaves = new Map<string, NoteLeaf[]>();
  for (const [path, list] of notes) {
    const page = pages.get(path) ?? 1;
    const own: NoteLeaf[] = list
      .slice(0, page * PAGE)
      .map((x) => ({ id: x.file, label: x.title, file: x.file, folder: path }));
    const rest = list.length - page * PAGE;
    if (rest > 0) {
      own.push({
        id: `${MORE}${path}`,
        label: t("ft.nextPage", { count: Math.min(PAGE, rest) }),
        folder: path,
        more: true,
      });
    }
    leaves.set(path, own);
  }
  const nextPage = (folder: string): void => setPages((m) => new Map(m).set(folder, (m.get(folder) ?? 1) + 1));
  const ownerOfFolder = (folder: string): BundleNode | undefined => {
    const n = nodes.get(folder);
    return n ? bundleOfNode(n) : undefined;
  };
  const mayTick = (folder: string): boolean => {
    const n = nodes.get(folder);
    const owner = ownerOfFolder(folder);
    return n !== undefined && owner !== undefined && mayChange(n) && !owner.general_inbox;
  };
  const renderLeaf = (leaf: NoteLeaf): JSX.Element => {
    if (leaf.more) {
      return (
        <button type="button" className="btn-tiny ft-more" tabIndex={-1} onClick={() => nextPage(leaf.folder)}>
          {leaf.label}
        </button>
      );
    }
    const file = leaf.file ?? "";
    const owner = ownerOfFolder(leaf.folder);
    return (
      <span className="ft-note">
        {owner && mayTick(leaf.folder) && (
          <input
            type="checkbox"
            tabIndex={-1}
            aria-label={t("ft.selectNote", { title: leaf.label })}
            checked={selection?.files.has(file) ?? false}
            onChange={() => tick(file, owner.path)}
          />
        )}
        <button type="button" className="linkish" tabIndex={-1} onClick={() => props.onOpen(file)}>
          {leaf.label}
        </button>
        <span className="meta"> {file.split("/").pop()}</span>
      </span>
    );
  };
  /** On a note: Space ticks it, Enter opens it; on «next»: either shows the next page. */
  const onLeafKey = (leaf: NoteLeaf, e: React.KeyboardEvent<HTMLElement>): void => {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    if (leaf.more) {
      nextPage(leaf.folder);
      return;
    }
    const owner = ownerOfFolder(leaf.folder);
    if (e.key === "Enter") props.onOpen(leaf.file ?? "");
    else if (owner && mayTick(leaf.folder)) tick(leaf.file ?? "", owner.path);
  };

  const selected = selection?.files.size ?? 0;

  return (
    <div className="bundle-tree">
      <div className="eyebrow">{t("bt.bundles")}</div>
      {treeChecked && <TreeWarnings warnings={treeWarnings} findings={treeFindings} />}
      {/* An empty tree needs its own way in. The repository root is a
          container and never becomes a bundle itself. */}
      {treeChecked && bundles.length === 0 && (
        <div className="rel-item meta">
          <p>{t("bt.noBundles")}</p>
          <p>{tx("bt.noBundlesWhere", { path: { code: "bundles/" } })}</p>
          <button
            className="btn-primary"
            disabled={!admin}
            {...(admin ? {} : { title: t("set.adminOnly") })}
            onClick={() => setPanel({ kind: "newBundle", parent: "" })}
          >
            {t("bt.firstBundle")}
          </button>
        </div>
      )}
      {bundles.length > 0 && (
        <div className="ft-bar">
          <input
            className="search-box"
            type="search"
            placeholder={t("ft.filter")}
            aria-label={t("ft.filter")}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <label className="policy-check">
            <input type="checkbox" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} />
            {t("ft.showEmpty")}
          </label>
          <button
            type="button"
            className="btn-tiny"
            disabled={!admin}
            {...(admin ? {} : { title: t("set.adminOnly") })}
            onClick={() => setPanel({ kind: "newBundle", parent: "" })}
          >
            {t("ft.newBundle")}
          </button>
        </div>
      )}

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

      {otherBundle && (
        <div className="ft-question" role="alertdialog" aria-label={t("ft.otherBundleAsk")}>
          <span>{t("ft.otherBundleAsk")}</span>
          <button
            type="button"
            className="btn-tiny"
            onClick={() => {
              setSelection({ bundle: otherBundle.bundle, files: new Set([otherBundle.file]) });
              setOtherBundle(null);
            }}
          >
            {t("ft.otherBundleYes")}
          </button>
          <button type="button" className="btn-tiny" data-safe="" onClick={() => setOtherBundle(null)}>
            {t("ft.otherBundleNo")}
          </button>
        </div>
      )}

      {panel?.kind === "newBundle" && (
        <NewBundleDialog
          adapter={adapter}
          parent={panel.parent}
          onClose={() => setPanel(null)}
          onDone={async (message) => {
            onToast(message);
            setPanel(null);
            await refresh();
          }}
          onToast={onToast}
        />
      )}
      {panel?.kind === "subfolder" && (
        <SubfolderForm
          adapter={adapter}
          node={panel.node}
          notesHere={notes.get(panel.node.path) ?? []}
          loadNotesHere={() => void loadNotes(panel.node.path)}
          onMove={(moves) => setPanel({ kind: "preview", title: t("ft.subfolderTitle"), moves })}
          onCreated={async (file) => {
            setPanel(null);
            await refresh();
            props.onOpen(file);
          }}
          onClose={() => setPanel(null)}
        />
      )}
      {panel?.kind === "rename" && (
        <RenameFolderForm
          node={panel.node}
          onNext={async (newPath) => {
            try {
              const files = (await notesUnder(panel.node.path)).map((x) => x.file);
              setPanel({
                kind: "preview",
                title: t("ft.renameTitle", { folder: panel.node.name }),
                moves: movesUnder(files, panel.node.path, newPath),
              });
            } catch (e) {
              onToast(errorText(e), true);
            }
          }}
          onClose={() => setPanel(null)}
        />
      )}
      {panel?.kind === "target" && (
        <TargetForm
          title={panel.title}
          folders={[...nodes.values()].filter(
            (n) =>
              (n.kind === "bundle" ? n.path : n.owner?.path) === panel.bundle &&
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
            setSelection(null);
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
      {panel?.kind === "renameBundle" && (
        <RenameBundleForm
          adapter={adapter}
          node={panel.node}
          onDone={async () => {
            setPanel(null);
            setOpen(new Set());
            await refresh();
          }}
          onClose={() => setPanel(null)}
        />
      )}
      {panel?.kind === "deleteBundle" && (
        <DeleteBundleForm
          adapter={adapter}
          node={panel.node}
          onDone={async () => {
            setPanel(null);
            await refresh();
          }}
          onClose={() => setPanel(null)}
        />
      )}
      {panel?.kind === "maintain" && (
        <BundleMaintenance
          adapter={adapter}
          path={panel.path}
          check={bundles.find((b) => b.path === panel.path)?.check}
          onClose={() => setPanel(null)}
          onDone={load}
          onToast={onToast}
        />
      )}

      {/* An ARIA tree (Ark): ↑/↓ move between rows, →/← open and close,
          Tab leaves the tree. On a note Space ticks and Enter opens; the
          context-menu key opens a row's «…» menu
          (docs/graveyard/entwurf/ordnerbaum.md#tfx-5d6dabb). */}
      <div className="ft-tree">
        <FolderTreeView<NoteLeaf>
          rows={folderRows}
          label={t("bt.bundles")}
          expanded={expanded}
          onExpandedChange={onExpandedChange}
          name={nameShown}
          meta={meta}
          actions={actions}
          onRowKey={onRowKey}
          withLeaves
          leaves={leaves}
          renderLeaf={renderLeaf}
          onLeafKey={onLeafKey}
        />
      </div>
      {rows.some((r) => r.kind !== "bundle") && <div className="rel-item meta folder-note">{t("bt.foldersNote")}</div>}

      {selection && selected > 0 && (
        <section className="ft-selection" aria-label={t("ft.selectionLabel")}>
          <span>
            {selection.all
              ? t("ft.selectedAll", { count: selected, folder: selection.all })
              : t("ft.selected", { count: selected })}
          </span>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() =>
              setPanel({
                kind: "target",
                title: t("ft.moveTitle", { count: selected }),
                bundle: selection.bundle,
                files: [...selection.files],
              })
            }
          >
            {t("ft.moveTo")}
          </button>
          <button type="button" className="btn" onClick={() => setSelection(null)}>
            {t("ft.clearSelection")}
          </button>
        </section>
      )}
    </div>
  );
}

/** The server's refusal in the interface language. */
function refusalOf(
  i18n: I18n,
  p: { reason: string; params?: Record<string, string | number>; message: string },
): string {
  const res: ToolResult = {
    content: [],
    isError: true,
    structuredContent: { error: { reason: p.reason, params: p.params ?? {}, message: p.message } },
  };
  return i18n.serverMessage(res, p.message);
}

/**
 * A new subfolder: by moving notes of this folder into it, or with a first
 * note. «Create» stays greyed out until one of the two is chosen: a folder
 * without a file cannot exist in git
 * (docs/graveyard/entwurf/ordner-verwalten.md#tfx-d21e197).
 */
function SubfolderForm(props: {
  adapter: Adapter;
  node: TreeNode;
  notesHere: NoteEntry[];
  loadNotesHere: () => void;
  onMove: (moves: Move[]) => void;
  onCreated: (file: string) => Promise<void>;
  onClose: () => void;
}): JSX.Element {
  const i18n = useI18n();
  const { t, serverMessage } = i18n;
  const [name, setName] = useState("");
  const [way, setWay] = useState<"move" | "note">("move");
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const titleId = useId();
  const panel = useInlinePanel({ open: true, onClose: props.onClose });
  // Once, when the form opens: the notes this folder holds directly.
  const { loadNotesHere } = props;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the form opens: a new `loadNotesHere` from the host must not load the notes again.
  useEffect(() => {
    loadNotesHere();
  }, []);
  const problem = name.trim() ? newFolderNameProblem(name.trim(), []) : null;
  const target = props.node.path ? `${props.node.path}/${name.trim()}` : name.trim();
  const ready =
    name.trim() !== "" && !problem && (way === "move" ? chosen.size > 0 : title.trim() !== "" && body.trim() !== "");

  const createNote = async (): Promise<void> => {
    setBusy(true);
    setRefusal(null);
    try {
      // A new note waits in its bundle's inbox (ADR 0013); the same person
      // files it into the new folder at once, which brings the folder about.
      const made = await props.adapter.callTool("create_section", {
        file: fileNameFor(title.trim()),
        target_bundle: target,
        note_title: title.trim(),
        title: title.trim(),
        body: body.trim(),
        classification: "internal",
      });
      if (made.isError) {
        setRefusal(serverMessage(made, t("ft.failed")));
        return;
      }
      const file = String(made.structuredContent?.file);
      const filed = await props.adapter.callTool("file_note", { from: file, to: target });
      if (filed.isError) {
        setRefusal(serverMessage(filed, t("ft.failed")));
        return;
      }
      await props.onCreated(String(filed.structuredContent?.to ?? file));
    } catch (e) {
      setRefusal(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
    <div className="dialog" aria-labelledby={titleId} {...panel}>
      <div className="dialog-title" id={titleId}>
        {t("ft.subfolderIn", { folder: props.node.name || props.node.path })}
      </div>
      <input
        className="search-box"
        aria-label={t("bt.folderNameLabel")}
        placeholder={t("bt.folderNamePh")}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      {problem && <div className="meta warn">{t("srv.folder_name_invalid", problem)}</div>}
      <fieldset className="folder-kind">
        <legend>{t("ft.subfolderHow")}</legend>
        <label>
          <input type="radio" name={`${titleId}-way`} checked={way === "move"} onChange={() => setWay("move")} />
          <span>{t("ft.subfolderMove")}</span>
        </label>
        <label>
          <input type="radio" name={`${titleId}-way`} checked={way === "note"} onChange={() => setWay("note")} />
          <span>{t("ft.subfolderNote")}</span>
        </label>
      </fieldset>
      {way === "move" && (
        <div className="ft-choose">
          {props.notesHere.length === 0 && <div className="meta">{t("ft.noNotesHere")}</div>}
          {props.notesHere.map((x) => (
            <label key={x.file} className="ft-note">
              <input
                type="checkbox"
                checked={chosen.has(x.file)}
                onChange={() => {
                  const next = new Set(chosen);
                  if (next.has(x.file)) next.delete(x.file);
                  else next.add(x.file);
                  setChosen(next);
                }}
              />
              {x.title} <span className="meta">{x.file.split("/").pop()}</span>
            </label>
          ))}
        </div>
      )}
      {way === "note" && (
        <>
          <input
            className="search-box"
            aria-label={t("ft.noteTitle")}
            placeholder={t("ft.noteTitle")}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <textarea
            aria-label={t("ft.noteBody")}
            placeholder={t("ft.noteBody")}
            rows={3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </>
      )}
      {refusal && (
        <div className="meta warn" role="alert">
          {refusal}
        </div>
      )}
      <div className="dialog-actions">
        <button
          type="button"
          className="btn-primary"
          disabled={!ready || busy}
          onClick={() => (way === "move" ? props.onMove(movesInto([...chosen], target)) : void createNote())}
        >
          {way === "move" ? t("ft.preview") : t("bt.create")}
        </button>
        <button type="button" className="btn-tiny" data-safe="" onClick={props.onClose} disabled={busy}>
          {t("bt.cancel")}
        </button>
      </div>
    </div>
  );
}

/** A folder inside a bundle gets a new name: its notes move, subfolders kept. */
function RenameFolderForm(props: {
  node: TreeNode;
  onNext: (newPath: string) => void;
  onClose: () => void;
}): JSX.Element {
  const { t } = useI18n();
  const [name, setName] = useState(props.node.name);
  const titleId = useId();
  const panel = useInlinePanel({ open: true, onClose: props.onClose });
  const problem = name.trim() ? newFolderNameProblem(name.trim(), []) : null;
  const parent = dirOf(props.node.path);
  const next = parent ? `${parent}/${name.trim()}` : name.trim();
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
    <div className="dialog" aria-labelledby={titleId} {...panel}>
      <div className="dialog-title" id={titleId}>
        {t("ft.renameTitle", { folder: props.node.name })}
      </div>
      <input
        className="search-box"
        aria-label={t("ft.newName")}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      {problem && <div className="meta warn">{t("srv.folder_name_invalid", problem)}</div>}
      <div className="dialog-actions">
        <button
          type="button"
          className="btn-primary"
          disabled={!name.trim() || problem !== null || next === props.node.path}
          onClick={() => props.onNext(next)}
        >
          {t("ft.preview")}
        </button>
        <button type="button" className="btn-tiny" data-safe="" onClick={props.onClose}>
          {t("bt.cancel")}
        </button>
      </div>
    </div>
  );
}

/**
 * The target of a move: a folder of the same bundle, with a filter, and a
 * new folder inside the chosen one. Only this bundle: moving into another
 * changes who may read a note, one note at a time («Move…» on the note).
 */
function TargetForm(props: {
  title: string;
  folders: TreeNode[];
  onNext: (target: string) => void;
  onClose: () => void;
}): JSX.Element {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [fresh, setFresh] = useState("");
  const titleId = useId();
  const panel = useInlinePanel({ open: true, onClose: props.onClose });
  // The folders of this bundle as a tree, chosen with the common picker
  // (docs/graveyard/entwurf/ordnerbaum.md#tfx-104a988).
  const rows = useMemo(
    (): FolderRow[] =>
      [...props.folders]
        .sort((a, b) => a.path.localeCompare(b.path))
        .map((n) => ({ path: n.path, depth: n.depth, count: n.count ?? 0, kind: n.kind })),
    [props.folders],
  );
  const problem = fresh.trim() ? newFolderNameProblem(fresh.trim(), []) : null;
  const target = chosen === null ? null : fresh.trim() ? (chosen ? `${chosen}/${fresh.trim()}` : fresh.trim()) : chosen;
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
    <div className="dialog" aria-labelledby={titleId} {...panel}>
      <div className="dialog-title" id={titleId}>
        {props.title}
      </div>
      <FolderPicker
        label={t("ft.target")}
        placeholder={t("ft.filter")}
        rows={rows}
        value={text}
        onValueChange={(v) => {
          setText(v);
          // Typing again: the folder chosen before is no longer the choice.
          setChosen(rows.some((r) => r.path === v.trim()) ? v.trim() : null);
        }}
        onPick={(path) => {
          setText(path);
          setChosen(path);
        }}
      />
      <input
        className="search-box"
        aria-label={t("ft.newFolderInChosen")}
        placeholder={t("ft.newFolderInChosen")}
        value={fresh}
        onChange={(e) => setFresh(e.target.value)}
      />
      {problem && <div className="meta warn">{t("srv.folder_name_invalid", problem)}</div>}
      <div className="dialog-actions">
        <button
          type="button"
          className="btn-primary"
          disabled={target === null || problem !== null}
          onClick={() => target !== null && props.onNext(target)}
        >
          {t("ft.preview")}
        </button>
        <button type="button" className="btn-tiny" data-safe="" onClick={props.onClose}>
          {t("bt.cancel")}
        </button>
      </div>
    </div>
  );
}

interface PreviewResult {
  moved: { from: string; to: string; fingerprint: string }[];
  rewritten: string[];
  reopened: string[];
  emptied: string[];
  problems: { from: string; to: string; reason: string; params?: Record<string, string | number>; message: string }[];
}

/**
 * Before every move, also of one note: what it would do, in sentences, from
 * the server's preview (`dry_run`). Only «Move» writes; with a problem it
 * stays greyed out (docs/graveyard/entwurf/ordner-verwalten.md#tfx-840cf4b).
 */
function MovePreview(props: {
  adapter: Adapter;
  title: string;
  moves: Move[];
  /** For «undo»: the notes as they were left; a change since refuses. */
  fingerprints?: Record<string, string>;
  onDone: (moved: PreviewResult["moved"]) => Promise<void>;
  onClose: () => void;
}): JSX.Element {
  const i18n = useI18n();
  const { t, serverMessage } = i18n;
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const titleId = useId();
  const panel = useInlinePanel({ open: true, onClose: props.onClose });
  const { adapter, moves, fingerprints } = props;
  const args = useMemo(
    () =>
      moves.map((m) => ({
        ...m,
        ...(fingerprints?.[m.from] ? { base_fingerprint: fingerprints[m.from] } : {}),
      })),
    [moves, fingerprints],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked again only for other moves (`args`): a change of language must not repeat the dry run.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await adapter.callTool("move_notes", { moves: args, dry_run: true });
        if (cancelled) return;
        if (res.isError) setRefusal(serverMessage(res, t("ft.failed")));
        else setPreview(res.structuredContent as unknown as PreviewResult);
      } catch (e) {
        if (!cancelled) setRefusal(errorText(e));
      }
    })();
    return () => {
      cancelled = true;
    };
    // Asked again only for other notes; the texts follow the language.
  }, [adapter, args]);

  const move = async (): Promise<void> => {
    setBusy(true);
    setRefusal(null);
    try {
      const res = await adapter.callTool("move_notes", { moves: args });
      if (res.isError) {
        setRefusal(serverMessage(res, t("ft.failed")));
        return;
      }
      await props.onDone((res.structuredContent as unknown as PreviewResult).moved);
    } catch (e) {
      setRefusal(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const targets = [...new Set(moves.map((m) => dirOf(m.to)))];
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
    <div className="dialog" aria-labelledby={titleId} {...panel} data-testid="move-preview">
      <div className="dialog-title" id={titleId}>
        {props.title}
      </div>
      {!preview && !refusal && <div className="meta">…</div>}
      {preview && (
        <ul className="ft-preview">
          <li>
            {targets.length === 1
              ? // biome-ignore lint/style/noNonNullAssertion: inside `targets.length === 1`.
                t("ft.previewMoves", { count: moves.length, target: targets[0]! })
              : t("ft.previewMovesMany", { count: moves.length })}
          </li>
          {preview.rewritten.length > 0 && <li>{t("ft.previewRewritten", { count: preview.rewritten.length })}</li>}
          {preview.reopened.length > 0 && (
            <li>
              <details>
                <summary>{t("ft.previewReopened", { count: preview.reopened.length })}</summary>
                <ul>
                  {preview.reopened.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </details>
            </li>
          )}
          {preview.emptied.map((f) => (
            <li key={f}>{t("ft.previewEmptied", { folder: f })}</li>
          ))}
          {preview.problems.map((p) => (
            <li key={`${p.from}|${p.reason}`} className="warn">
              {refusalOf(i18n, p)}
            </li>
          ))}
        </ul>
      )}
      {refusal && (
        <div className="meta warn" role="alert">
          {refusal}
        </div>
      )}
      <div className="dialog-actions">
        <button
          type="button"
          className="btn-primary"
          disabled={busy || !preview || preview.problems.length > 0}
          onClick={() => void move()}
        >
          {t("ft.move")}
        </button>
        <button type="button" className="btn-tiny" data-safe="" onClick={props.onClose} disabled={busy}>
          {t("bt.cancel")}
        </button>
      </div>
    </div>
  );
}

/** A bundle, or a folder of bundles, gets a new path (admin); preview first. */
function RenameBundleForm(props: {
  adapter: Adapter;
  node: TreeNode;
  onDone: () => Promise<void>;
  onClose: () => void;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  const [to, setTo] = useState(props.node.path);
  const [preview, setPreview] = useState<{ bundles: { from: string; to: string }[]; inbox_notes: string[] } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const titleId = useId();
  const panel = useInlinePanel({ open: true, onClose: props.onClose });
  const call = async (dryRun: boolean): Promise<void> => {
    setBusy(true);
    setRefusal(null);
    try {
      const res = await props.adapter.callTool("rename_bundle_folder", {
        from: props.node.path,
        to: to.trim(),
        ...(dryRun ? { dry_run: true } : {}),
      });
      if (res.isError) {
        setRefusal(serverMessage(res, t("ft.failed")));
        return;
      }
      if (dryRun) setPreview(res.structuredContent as never);
      else await props.onDone();
    } catch (e) {
      setRefusal(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
    <div className="dialog" aria-labelledby={titleId} {...panel}>
      <div className="dialog-title" id={titleId}>
        {t("ft.renameBundleTitle", { folder: props.node.path })}
      </div>
      <input
        className="search-box"
        aria-label={t("ft.newPath")}
        value={to}
        onChange={(e) => {
          setTo(e.target.value);
          setPreview(null);
        }}
      />
      <div className="meta">{t("ft.renameBundleHint")}</div>
      {preview && (
        <ul className="ft-preview">
          {preview.bundles.map((b) => (
            <li key={b.from}>{t("ft.previewBundle", { from: b.from, to: b.to })}</li>
          ))}
          {preview.inbox_notes.length > 0 && <li>{t("ft.previewInbox", { count: preview.inbox_notes.length })}</li>}
        </ul>
      )}
      {refusal && (
        <div className="meta warn" role="alert">
          {refusal}
        </div>
      )}
      <div className="dialog-actions">
        {preview ? (
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void call(false)}>
            {t("ft.renameDo")}
          </button>
        ) : (
          <button
            type="button"
            className="btn-primary"
            disabled={busy || !to.trim() || to.trim() === props.node.path}
            onClick={() => void call(true)}
          >
            {t("ft.preview")}
          </button>
        )}
        <button type="button" className="btn-tiny" data-safe="" onClick={props.onClose} disabled={busy}>
          {t("bt.cancel")}
        </button>
      </div>
    </div>
  );
}

/** Deleting an empty bundle (admin); the history stays in git. */
function DeleteBundleForm(props: {
  adapter: Adapter;
  node: TreeNode;
  onDone: () => Promise<void>;
  onClose: () => void;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const panel = useInlinePanel({ open: true, onClose: props.onClose });
  const remove = async (): Promise<void> => {
    setBusy(true);
    setRefusal(null);
    try {
      // biome-ignore lint/style/noNonNullAssertion: delete is offered for kind "bundle" only, and a bundle node always carries its bundle (folder-tree.ts).
      const res = await props.adapter.callTool("delete_bundle", { bundle_id: props.node.bundle!.bundle_id });
      if (res.isError) {
        setRefusal(serverMessage(res, t("ft.failed")));
        return;
      }
      await props.onDone();
    } catch (e) {
      setRefusal(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
    <div className="dialog" aria-label={t("ft.deleteAsk", { folder: props.node.path })} {...panel}>
      <div className="dialog-title">{t("ft.deleteAsk", { folder: props.node.path })}</div>
      {refusal && (
        <div className="meta warn" role="alert">
          {refusal}
        </div>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void remove()}>
          {t("ft.delete")}
        </button>
        <button type="button" className="btn-tiny" data-safe="" onClick={props.onClose} disabled={busy}>
          {t("bt.cancel")}
        </button>
      </div>
    </div>
  );
}

/**
 * The result of the server's tree-shape check, shown even when clean so that
 * "no problems" is distinguishable from "not checked" (todo point 3). Problems
 * are refused on write; here they are only reported, so an older repository
 * can still be opened and fixed.
 */
function TreeWarnings(props: {
  warnings: string[];
  /** Absent from servers older than this editor: then the English sentences. */
  findings: TreeFinding[] | null;
}): JSX.Element {
  const i18n = useI18n();
  const { t } = i18n;
  const warnings = props.findings ? props.findings.map((f) => treeFindingText(f, i18n)) : props.warnings;
  if (warnings.length === 0) {
    return (
      <div className="tree-warnings clean" role="status">
        <span className="tree-warnings-mark">✓</span> {t("bt.treeClean")}
      </div>
    );
  }
  return (
    <div className="tree-warnings" role="alert">
      <div className="tree-warnings-head">{t("bt.treeWarnings", { count: warnings.length })}</div>
      <ul>
        {warnings.map((w, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: shown only, never reordered under kept state; the rows hold no state, so the position is their identity.
          <li key={i}>{w}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A tree-shape finding in the interface language. Paths arrive raw, where ""
 * is the repository root; the root is named here, in the reader's language.
 */
function treeFindingText(f: TreeFinding, i18n: I18n): string {
  const { t } = i18n;
  const path = (p: string | number | undefined): string => (p === "" ? t("srv.repoRoot") : String(p ?? ""));
  const p = f.params ?? {};
  switch (f.reason) {
    case "tree_nested":
      return t("srv.tree_nested", {
        path: path(p.path),
        outer: path(p.outer),
      });
    case "tree_no_bundle":
      return t("srv.tree_no_bundle", { file: String(p.file) });
    case "tree_several_bundles":
      return t("srv.tree_several_bundles", {
        file: String(p.file),
        count: p.count ?? "",
        owners: String(p.owners ?? "")
          .split("\n")
          .map(path)
          .join(", "),
      });
    case "tree_root_manifest":
      return t("srv.tree_root_manifest", {
        manifest: String(p.manifest),
        dir: String(p.dir),
      });
    default:
      return f.message;
  }
}

/**
 * Whether a policy of edge suggestions exists (ADR 0087): asked once when
 * the form opens. False while asking and when the server refuses: then the
 * switch is not shown, and the bundle takes part as without it.
 */
function useSuggestionPolicyExists(adapter: Adapter): boolean {
  const [exists, setExists] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await adapter.callTool("get_edge_suggestion_policy", {});
        if (!cancelled && !res.isError) setExists(res.structuredContent?.configured === true);
      } catch {
        // No switch.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [adapter]);
  return exists;
}

/**
 * Dialog for a new bundle (the admin's). It speaks of who reads and who
 * changes, which a curator can answer, never of a manifest. A folder inside
 * a bundle has its own way: by moving notes into it or with a first note
 * (docs/graveyard/entwurf/ordner-verwalten.md#tfx-276bf87).
 */
function NewBundleDialog(props: {
  adapter: Adapter;
  parent: string;
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
  onToast: (message: string, isError?: boolean) => void;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  const [name, setName] = useState("");
  const [readers, setReaders] = useState("");
  // Required since ADR 0014: without a group that may change it, the new
  // bundle would be locked from the start, and the server refuses it
  // (without the field «Create» always fails).
  const [maintainers, setMaintainers] = useState("");
  const [busy, setBusy] = useState(false);
  // ADR 0087: whether the new bundle takes part in edge suggestions by a
  // language model. Shown only when a policy exists (`withPolicy`): without
  // one nothing is suggested anyway. Off puts the bundle into «excluded»
  // in the same commit as the bundle.
  const [suggest, setSuggest] = useState(true);
  const withPolicy = useSuggestionPolicyExists(props.adapter);
  const list = (text: string): string[] =>
    text
      .split(",")
      .map((g) => g.trim())
      .filter(Boolean);

  const fullPath = props.parent ? `${props.parent}/${name}` : name;

  const submit = async (): Promise<void> => {
    if (!name.trim()) return;
    // The name typed here is a new folder: it follows the rule for new
    // names (ADR 0063).
    const problem = newFolderNameProblem(name.trim(), []);
    if (problem) {
      props.onToast(t("srv.folder_name_invalid", problem), true);
      return;
    }
    setBusy(true);
    try {
      const args: Record<string, unknown> = {
        path: fullPath,
        maintainers: list(maintainers),
      };
      const groups = list(readers);
      if (groups.length) args.readers = groups;
      if (withPolicy && !suggest) args.edge_suggestions = false;
      const res = await props.adapter.callTool("create_bundle", args);
      if (res.isError) {
        props.onToast(serverMessage(res, t("bt.bundleFailed")), true);
        return;
      }
      await props.onDone(t("bt.bundleCreated", { path: fullPath }));
    } finally {
      setBusy(false);
    }
  };

  const titleId = useId();
  const panel = useInlinePanel({ open: true, onClose: props.onClose });

  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
    <div className="dialog" aria-labelledby={titleId} {...panel}>
      <div className="dialog-title" id={titleId}>
        {props.parent ? t("bt.newBundleIn", { parent: props.parent }) : t("bt.newBundle")}
      </div>
      <input
        className="search-box"
        placeholder={t("bt.folderNamePh")}
        value={name}
        onChange={(e) => setName(e.target.value)}
        aria-label={t("bt.folderNameLabel")}
      />
      <input
        className="search-box"
        placeholder={t("bt.readersPh")}
        value={readers}
        onChange={(e) => setReaders(e.target.value)}
        aria-label={t("bt.readersLabel")}
      />
      <div className="meta">{t("bt.narrowsOnly")}</div>
      <input
        className="search-box"
        placeholder={t("bt.maintainersPh")}
        value={maintainers}
        onChange={(e) => setMaintainers(e.target.value)}
        aria-label={t("roles.th.maintainers")}
      />
      {withPolicy && (
        <label className="policy-check">
          <input type="checkbox" checked={suggest} onChange={(e) => setSuggest(e.target.checked)} />
          {t("bt.edgeSuggestions")}
        </label>
      )}
      {withPolicy && !suggest && <div className="meta">{t("bt.edgeSuggestionsOff")}</div>}

      <div className="dialog-actions">
        <button
          type="button"
          className="btn-primary"
          onClick={() => void submit()}
          disabled={busy || !name.trim() || list(maintainers).length === 0}
        >
          {t("bt.create")}
        </button>
        <button type="button" className="btn-tiny" data-safe="" onClick={props.onClose} disabled={busy}>
          {t("bt.cancel")}
        </button>
      </div>
    </div>
  );
}
