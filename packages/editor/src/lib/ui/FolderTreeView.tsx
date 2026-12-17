import { createTreeCollection, TreeView } from "@ark-ui/react/tree-view";
import { type JSX, type ReactNode, useEffect, useMemo, useState } from "react";
import type { FolderRow } from "../folder-tree.js";
import { useI18n } from "../i18n.js";
import { Icon } from "../icons.js";
import { FolderMark } from "./FolderMark.js";

/**
 * The folder tree, the same at every place that shows one
 * (docs/entwurf/ordnerbaum.md#tfx-104a988), on Ark's tree view: the arrow
 * keys move between rows (↑/↓) and open or close them (→/←), letters jump
 * to a name, Enter chooses. Only the row in focus is reached by Tab.
 *
 * A click on the name chooses the folder; only the chevron opens or closes
 * it (`expandOnClick` off). A folder with subfolders is a folder one may
 * filter by too, so choosing must not be bound to opening.
 *
 * It loads nothing: each place hands in its own rows
 * (docs/entwurf/ordnerbaum.md#tfx-a53d534), because the places show
 * different folders to different people on purpose.
 */

interface Node {
  id: string;
  name: string;
  /** Absent only at the invisible root. */
  row: FolderRow | null;
  children?: Node[];
}

export interface FolderTreeViewProps {
  /** The folders in tree order (a parent before its children), with depth. */
  rows: readonly FolderRow[];
  /** The tree's name for a screen reader. */
  label: string;
  /** The chosen folder; "" for none. Its path is open. */
  selected: string;
  onSelect: (path: string) => void;
  /**
   * A folder to show, not to choose: its path is opened and its row
   * marked. Beside the search it follows the row marked in the list.
   */
  reveal?: string;
  /** What a row shows on its right, such as the count. */
  meta?: (row: FolderRow) => ReactNode;
}

/**
 * The rows as Ark's nodes: each row under the nearest row before it with a
 * smaller depth. With each row's parent, read from the tree and not from
 * the path: «My area» stands as `@mine` under its folder.
 */
function toNodes(rows: readonly FolderRow[]): { root: Node; parentOf: Map<string, string> } {
  const root: Node = { id: "", name: "", row: null, children: [] };
  const parentOf = new Map<string, string>();
  const stack: { depth: number; node: Node }[] = [{ depth: -1, node: root }];
  for (const row of rows) {
    while (stack.length > 1 && (stack.at(-1)?.depth ?? -1) >= row.depth) stack.pop();
    const parent = stack.at(-1)?.node ?? root;
    const node: Node = { id: row.path, name: row.label ?? row.path.slice(row.path.lastIndexOf("/") + 1), row };
    parent.children = [...(parent.children ?? []), node];
    if (parent !== root) parentOf.set(row.path, parent.id);
    stack.push({ depth: row.depth, node });
  }
  return { root, parentOf };
}

/** The rows above `path` in the tree, the top one first. */
function ancestorsIn(path: string, parentOf: ReadonlyMap<string, string>): string[] {
  const out: string[] = [];
  for (let p = parentOf.get(path); p !== undefined; p = parentOf.get(p)) out.unshift(p);
  return out;
}

export function FolderTreeView(props: FolderTreeViewProps): JSX.Element {
  const { t } = useI18n();
  const { collection, parentOf } = useMemo(() => {
    const { root, parentOf } = toNodes(props.rows);
    const collection = createTreeCollection<Node>({
      nodeToValue: (n) => n.id,
      nodeToString: (n) => n.name,
      rootNode: root,
    });
    return { collection, parentOf };
  }, [props.rows]);

  // Closed but for the way to the chosen folder and to the one to show
  // (docs/entwurf/ordnerbaum.md#tfx-5d6dabb). What the person opened stays
  // open; a new choice only adds its way.
  const [expanded, setExpanded] = useState<string[]>([]);
  useEffect(() => {
    const way = [
      ...(props.selected ? ancestorsIn(props.selected, parentOf) : []),
      ...(props.reveal ? ancestorsIn(props.reveal, parentOf) : []),
    ];
    if (way.length === 0) return;
    setExpanded((open) => (way.every((p) => open.includes(p)) ? open : [...new Set([...open, ...way])]));
  }, [props.selected, props.reveal, parentOf]);

  const renderNode = (node: Node, indexPath: number[]): JSX.Element | null => {
    const row = node.row;
    if (!row) return null;
    const shown = props.reveal === node.id;
    const body = (
      <>
        <FolderMark kind={row.kind} size={13} />
        <span className="ftv-name">{node.name}</span>
        {props.meta && <span className="ftv-meta">{props.meta(row)}</span>}
      </>
    );
    return (
      <TreeView.NodeProvider key={node.id} node={node} indexPath={indexPath}>
        {node.children ? (
          <TreeView.Branch>
            <TreeView.BranchControl className={`ftv-row${shown ? " shown" : ""}`} title={node.id}>
              <TreeView.BranchTrigger
                className="ftv-chevron"
                aria-label={t(expanded.includes(node.id) ? "ft.collapse" : "ft.expand", { folder: node.name })}
              >
                <Icon name="chev" size={12} />
              </TreeView.BranchTrigger>
              <TreeView.BranchText className="ftv-text">{body}</TreeView.BranchText>
            </TreeView.BranchControl>
            <TreeView.BranchContent>
              {node.children.map((child, i) => renderNode(child, [...indexPath, i]))}
            </TreeView.BranchContent>
          </TreeView.Branch>
        ) : (
          <TreeView.Item className={`ftv-row${shown ? " shown" : ""}`} title={node.id}>
            <span className="ftv-chevron" aria-hidden="true" />
            <TreeView.ItemText className="ftv-text">{body}</TreeView.ItemText>
          </TreeView.Item>
        )}
      </TreeView.NodeProvider>
    );
  };

  return (
    <TreeView.Root
      className="ftv"
      collection={collection}
      selectionMode="single"
      expandOnClick={false}
      selectedValue={props.selected ? [props.selected] : []}
      onSelectionChange={(d) => {
        const chosen = d.selectedValue[0];
        if (chosen !== undefined) props.onSelect(chosen);
      }}
      expandedValue={expanded}
      onExpandedChange={(d) => setExpanded(d.expandedValue)}
    >
      <TreeView.Tree aria-label={props.label}>
        {(collection.rootNode.children ?? []).map((node, i) => renderNode(node, [i]))}
      </TreeView.Tree>
    </TreeView.Root>
  );
}
