import { createTreeCollection, TreeView } from "@ark-ui/react/tree-view";
import { type JSX, type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { FolderRow } from "../folder-tree.js";
import { useI18n } from "../i18n.js";
import { Icon } from "../icons.js";
import { FolderMark } from "./FolderMark.js";

/**
 * The folder tree, the same at every place that shows one
 * (docs/graveyard/entwurf/ordnerbaum.md#tfx-104a988), on Ark's tree view: the arrow
 * keys move between rows (↑/↓) and open or close them (→/←), letters jump
 * to a name, Enter chooses. Only the row in focus is reached by Tab.
 *
 * With `onSelect`, a click on the name chooses the folder and only the
 * chevron opens or closes it (`expandOnClick` off): a folder with
 * subfolders is a folder one may filter by too, so choosing must not be
 * bound to opening. Without it nothing is chosen and a click on the name
 * opens or closes.
 *
 * A closed branch is not in the page (`lazyMount`, `unmountOnExit`): with
 * a thousand folders only the open ones are drawn.
 *
 * It loads nothing: each place hands in its own rows and leaves
 * (docs/graveyard/entwurf/ordnerbaum.md#tfx-a53d534), because the places show
 * different folders to different people on purpose.
 */

/** A leaf below a folder, such as a note. Its id must not be a folder's path. */
export interface TreeLeaf {
  id: string;
  /** For jumping to it by its first letters. */
  label: string;
}

interface Node<L extends TreeLeaf> {
  id: string;
  name: string;
  /** Absent at the invisible root and at a leaf. */
  row: FolderRow | null;
  leaf: L | null;
  /** A folder that may hold leaves is a branch even before they are loaded. */
  branch: boolean;
  children: Node<L>[];
}

/** Ark's root; no folder path can be it (a path has no NUL). */
const ROOT = "\u0000";
/**
 * The value of the row whose path is "" (the bundle at the root of an old
 * repository): Ark drops an empty value when it selects, so that row could
 * not be chosen. Paths go in and out of this component; only Ark sees this.
 */
const ROOT_ROW = "\u0002";
const toId = (path: string): string => (path === "" ? ROOT_ROW : path);
const toPath = (id: string): string => (id === ROOT_ROW ? "" : id);

export interface FolderTreeViewProps<L extends TreeLeaf = TreeLeaf> {
  /** The folders in tree order (a parent before its children), with depth. */
  rows: readonly FolderRow[];
  /** The tree's name for a screen reader. */
  label: string;
  /** The chosen folder, absent for none ("" is the root bundle's row). Its way is open. */
  selected?: string;
  /** Without it no folder is chosen, and a click on the name opens or closes. */
  onSelect?: (path: string) => void;
  /**
   * A folder to show, not to choose: its path is opened and its row
   * marked. Beside the search it follows the row marked in the list.
   */
  reveal?: string;
  /**
   * The row one is at (a click or the arrow keys), marked like `reveal` but
   * without opening its way: closing a folder above it must stay possible.
   */
  marked?: string;
  onMark?: (path: string) => void;
  /** The open folders, when the place decides them; else the tree keeps them. */
  expanded?: readonly string[];
  onExpandedChange?: (paths: string[]) => void;
  /** What a row shows as its name (a highlight); its label or last part by default. */
  name?: (row: FolderRow) => ReactNode;
  /** What a row shows on its right, such as the count. */
  meta?: (row: FolderRow) => ReactNode;
  /**
   * Controls at the end of a row, such as the «…» menu. They stand beside
   * the row, not in it: a click or key there would otherwise choose, open
   * or move in the tree.
   */
  actions?: (row: FolderRow) => ReactNode;
  /** A key on a row, before the tree acts on it (it does not when the default is prevented). */
  onRowKey?: (row: FolderRow, e: KeyboardEvent<HTMLElement>) => void;
  /** Every folder but one outside all bundles may hold leaves. */
  withLeaves?: boolean;
  /** The leaves loaded below each folder, shown before its subfolders. */
  leaves?: ReadonlyMap<string, readonly L[]>;
  renderLeaf?: (leaf: L) => ReactNode;
  /** Controls at the end of a leaf, beside it for the same reason as `actions`. */
  leafActions?: (leaf: L) => ReactNode;
  /** A key on a leaf, before the tree acts on it. */
  onLeafKey?: (leaf: L, e: KeyboardEvent<HTMLElement>) => void;
  /**
   * A letter typed in the tree goes to the field above it instead of
   * jumping to a name (FolderPicker, docs/graveyard/entwurf/ordnerbaum.md#tfx-104a988):
   * whoever types wants to search.
   */
  onTypeKey?: (key: string) => void;
}

const nameOf = (row: FolderRow): string => row.label ?? row.path.slice(row.path.lastIndexOf("/") + 1);

/**
 * The rows as Ark's nodes: each row under the nearest row before it with a
 * smaller depth, its leaves first. With each row's parent, read from the
 * tree and not from the path: «My area» stands as `@mine` under its folder.
 */
function toNodes<L extends TreeLeaf>(
  rows: readonly FolderRow[],
  withLeaves: boolean,
  leaves: ReadonlyMap<string, readonly L[]> | undefined,
): { root: Node<L>; parentOf: Map<string, string> } {
  const root: Node<L> = { id: ROOT, name: "", row: null, leaf: null, branch: true, children: [] };
  const parentOf = new Map<string, string>();
  const stack: { depth: number; node: Node<L> }[] = [{ depth: -1, node: root }];
  for (const row of rows) {
    while (stack.length > 1 && (stack.at(-1)?.depth ?? -1) >= row.depth) stack.pop();
    const parent = stack.at(-1)?.node ?? root;
    const own = (leaves?.get(row.path) ?? []).map(
      (leaf): Node<L> => ({ id: leaf.id, name: leaf.label, row: null, leaf, branch: false, children: [] }),
    );
    const node: Node<L> = {
      id: toId(row.path),
      name: nameOf(row),
      row,
      leaf: null,
      branch: withLeaves && row.kind !== "container",
      children: own,
    };
    parent.children.push(node);
    parent.branch = true;
    if (parent !== root) parentOf.set(node.id, parent.id);
    stack.push({ depth: row.depth, node });
  }
  return { root, parentOf };
}

/** The rows above a row in the tree, the top one first (Ark's values). */
function ancestorsIn(id: string, parentOf: ReadonlyMap<string, string>): string[] {
  const out: string[] = [];
  for (let p = parentOf.get(id); p !== undefined; p = parentOf.get(p)) out.unshift(p);
  return out;
}

export function FolderTreeView<L extends TreeLeaf = TreeLeaf>(props: FolderTreeViewProps<L>): JSX.Element {
  const { t } = useI18n();
  const withLeaves = props.withLeaves === true;
  const { collection, parentOf } = useMemo(() => {
    const { root, parentOf } = toNodes(props.rows, withLeaves, props.leaves);
    const collection = createTreeCollection<Node<L>>({
      nodeToValue: (n) => n.id,
      nodeToString: (n) => n.name,
      nodeToChildren: (n) => n.children,
      // A folder whose leaves are not loaded yet is still a branch.
      nodeToChildrenCount: (n) => (n.branch ? n.children.length : undefined),
      rootNode: root,
    });
    return { collection, parentOf };
  }, [props.rows, withLeaves, props.leaves]);

  // Closed but for the way to the chosen folder and to the one to show
  // (docs/graveyard/entwurf/ordnerbaum.md#tfx-5d6dabb). What the person opened stays
  // open; a new choice only adds its way.
  const [own, setOwn] = useState<string[]>([]);
  // Ark's values: paths, but "" as ROOT_ROW.
  const expanded = (props.expanded ?? own).map(toId);
  const report = props.onExpandedChange ?? setOwn;
  const setExpanded = (ids: string[]): void => report(ids.map(toPath));
  const latest = useRef(expanded);
  latest.current = expanded;
  useEffect(() => {
    const way = [
      ...(props.selected !== undefined ? ancestorsIn(toId(props.selected), parentOf) : []),
      ...(props.reveal !== undefined ? ancestorsIn(toId(props.reveal), parentOf) : []),
    ];
    const open = latest.current;
    if (way.every((p) => open.includes(p))) return;
    report([...new Set([...open, ...way])].map(toPath));
  }, [props.selected, props.reveal, parentOf, report]);

  const line = (el: JSX.Element, actions: ReactNode): JSX.Element =>
    actions ? (
      <div className="ftv-line">
        {el}
        <span className="ftv-actions">{actions}</span>
      </div>
    ) : (
      el
    );
  const renderNode = (node: Node<L>, indexPath: number[]): JSX.Element | null => {
    if (node.leaf) {
      const leaf = node.leaf;
      return (
        <TreeView.NodeProvider key={node.id} node={node} indexPath={indexPath}>
          {line(
            <TreeView.Item className="ftv-row ftv-leaf" onKeyDown={(e) => props.onLeafKey?.(leaf, e)}>
              <span className="ftv-chevron" aria-hidden="true" />
              {props.renderLeaf ? props.renderLeaf(leaf) : <TreeView.ItemText>{leaf.label}</TreeView.ItemText>}
            </TreeView.Item>,
            props.leafActions?.(leaf),
          )}
        </TreeView.NodeProvider>
      );
    }
    const row = node.row;
    if (!row) return null;
    const shown = [props.reveal, props.marked].some((p) => p !== undefined && toId(p) === node.id);
    const mark = props.onMark
      ? { onClick: () => props.onMark?.(row.path), onFocus: () => props.onMark?.(row.path) }
      : {};
    const title = row.title ?? row.path;
    const body = (
      <>
        <FolderMark kind={row.kind} size={13} />
        <span className="ftv-name">{props.name ? props.name(row) : node.name}</span>
        {props.meta && <span className="ftv-meta">{props.meta(row)}</span>}
      </>
    );
    const actions = props.actions?.(row);
    const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => props.onRowKey?.(row, e);
    return (
      <TreeView.NodeProvider key={node.id} node={node} indexPath={indexPath}>
        {node.branch ? (
          <TreeView.Branch>
            {line(
              <TreeView.BranchControl
                className={`ftv-row${shown ? " shown" : ""}`}
                title={title}
                {...mark}
                onKeyDown={onKeyDown}
              >
                <TreeView.BranchTrigger
                  className="ftv-chevron"
                  aria-label={t(expanded.includes(node.id) ? "ft.collapse" : "ft.expand", { folder: node.name })}
                >
                  <Icon name="chev" size={12} />
                </TreeView.BranchTrigger>
                <TreeView.BranchText className="ftv-text">{body}</TreeView.BranchText>
              </TreeView.BranchControl>,
              actions,
            )}
            <TreeView.BranchContent>
              {node.children.map((child, i) => renderNode(child, [...indexPath, i]))}
            </TreeView.BranchContent>
          </TreeView.Branch>
        ) : (
          line(
            <TreeView.Item className={`ftv-row${shown ? " shown" : ""}`} title={title} {...mark} onKeyDown={onKeyDown}>
              <span className="ftv-chevron" aria-hidden="true" />
              <TreeView.ItemText className="ftv-text">{body}</TreeView.ItemText>
            </TreeView.Item>,
            actions,
          )
        )}
      </TreeView.NodeProvider>
    );
  };

  const choose = props.onSelect;
  return (
    <TreeView.Root
      className="ftv"
      collection={collection}
      selectionMode="single"
      lazyMount
      unmountOnExit
      expandOnClick={choose === undefined}
      typeahead={props.onTypeKey === undefined}
      selectedValue={props.selected !== undefined && choose ? [toId(props.selected)] : []}
      onSelectionChange={(d) => {
        const chosen = d.selectedValue[0];
        if (choose && chosen !== undefined && !isLeaf(collection, chosen)) {
          choose(toPath(chosen));
        }
      }}
      expandedValue={expanded}
      onExpandedChange={(d) => setExpanded(d.expandedValue)}
    >
      <TreeView.Tree
        aria-label={props.label}
        onKeyDown={(e) => {
          const typed = props.onTypeKey;
          if (!typed || e.key.length !== 1 || e.key === " " || e.ctrlKey || e.metaKey || e.altKey) return;
          e.preventDefault();
          typed(e.key);
        }}
      >
        {collection.rootNode.children.map((node, i) => renderNode(node, [i]))}
      </TreeView.Tree>
    </TreeView.Root>
  );
}

/** Whether a value names a leaf, not a folder: leaves are never chosen as folders. */
function isLeaf<L extends TreeLeaf>(
  collection: { findNode: (v: string) => Node<L> | undefined },
  value: string,
): boolean {
  return collection.findNode(value)?.leaf != null;
}
