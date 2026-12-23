import { type JSX, type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";
import type { FolderRow, TreeNode } from "../lib/folder-tree.js";
import { useI18n } from "../lib/i18n.js";
import { Icon } from "../lib/icons.js";
import { FolderMark } from "../lib/ui/FolderMark.js";
import type { TreeLeaf } from "../lib/ui/FolderTreeView.js";

/**
 * What is in one folder: the way up, its subfolders, its notes. The
 * explorer's other view (ADR 0102), for whoever finds one level at a time
 * easier than a tree. The same rows, menus and notes as the tree.
 *
 * One stop for Tab; ↑ and ↓ move between the rows, Enter and → go into a
 * folder, ← and Backspace go up, as in a file manager.
 */
export function FolderList<L extends TreeLeaf>(props: {
  rows: readonly FolderRow[];
  nodes: ReadonlyMap<string, TreeNode>;
  /** The folder shown; null, or one that is gone, for the top. */
  at: string | null;
  leaves: ReadonlyMap<string, readonly L[]>;
  label: string;
  onGo: (path: string | null) => void;
  meta: (row: FolderRow) => ReactNode;
  actions: (row: FolderRow) => ReactNode;
  /** Its button is the row: it carries `data-row` and these keys. */
  renderLeaf: (leaf: L, onKeyDown: (e: KeyboardEvent<HTMLElement>) => void) => ReactNode;
  leafActions: (leaf: L) => ReactNode;
  /** True when the key is dealt with. */
  onRowKey: (id: string, e: KeyboardEvent<HTMLElement>) => boolean;
}): JSX.Element {
  const { t } = useI18n();
  const { nodes, rows } = props;
  const list = useRef<HTMLUListElement>(null);
  const here = props.at === null ? undefined : nodes.get(props.at);
  const nameOf = (path: string): string => rows.find((r) => r.path === path)?.label ?? path;
  const inside = rows.filter((r) => (nodes.get(r.path)?.parent ?? null) === (here?.path ?? null));
  const leaves = here ? (props.leaves.get(here.path) ?? []) : [];
  /** Where the focus goes once the next folder is drawn: a row's id, or the first. */
  const next = useRef<string | null>(null);

  const rowsShown = (): HTMLElement[] => [...(list.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])];
  const focusRow = (el: HTMLElement | undefined): void => {
    if (!el) return;
    for (const r of rowsShown()) r.tabIndex = r === el ? 0 : -1;
    el.focus();
  };
  // One row can be reached by Tab, whatever was loaded since.
  useEffect(() => {
    const all = rowsShown();
    if (next.current !== null) {
      const from = next.current;
      next.current = null;
      focusRow(all.find((r) => r.dataset.row === from) ?? all[0]);
    } else if (!all.some((r) => r.tabIndex === 0)) {
      if (all[0]) all[0].tabIndex = 0;
    }
  });

  const go = (path: string | null, from: string): void => {
    next.current = from;
    props.onGo(path);
  };
  const up = (): void => {
    if (here) go(here.parent, here.path);
  };
  const onKeyDown = (id: string, into: (() => void) | null) => (e: KeyboardEvent<HTMLElement>) => {
    if (props.onRowKey(id, e)) return;
    const all = rowsShown();
    const i = all.indexOf(e.currentTarget);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) focusRow(all[Math.max(0, Math.min(to, all.length - 1))]);
    else if (e.key === "ArrowRight" && into) into();
    else if (e.key === "ArrowLeft" || e.key === "Backspace") up();
    else return;
    e.preventDefault();
  };

  return (
    <ul className="ex-list" aria-label={here ? nameOf(here.path) : props.label} ref={list}>
      {here && (
        <li className="ftv-line">
          <button
            type="button"
            className="ftv-row ex-up"
            data-row=""
            tabIndex={-1}
            onClick={up}
            onKeyDown={onKeyDown("", null)}
          >
            <Icon name="chevLeft" size={13} />
            <span>{here.parent === null ? t("ex.listTop") : nameOf(here.parent)}</span>
          </button>
        </li>
      )}
      {here && (
        <li className="ftv-line ex-here">
          <FolderMark kind={here.kind} size={13} />
          <span className="ftv-name">{nameOf(here.path)}</span>
        </li>
      )}
      {inside.map((row) => (
        <li key={row.path} className="ftv-line">
          <button
            type="button"
            className="ftv-row"
            title={row.title ?? row.path}
            data-row={row.path}
            tabIndex={-1}
            onClick={() => go(row.path, "")}
            onKeyDown={onKeyDown(row.path, () => go(row.path, ""))}
          >
            <FolderMark kind={row.kind} size={13} />
            <span className="ftv-name">{nameOf(row.path)}</span>
            <span className="ftv-meta">{props.meta(row)}</span>
          </button>
          <span className="ftv-actions">{props.actions(row)}</span>
        </li>
      ))}
      {leaves.map((leaf) => (
        <li key={leaf.id} className="ftv-line">
          {props.renderLeaf(leaf, onKeyDown(leaf.id, null))}
          <span className="ftv-actions">{props.leafActions(leaf)}</span>
        </li>
      ))}
      {here && inside.length === 0 && props.leaves.has(here.path) && leaves.length === 0 && (
        <li className="hintline">{t("ex.listEmpty")}</li>
      )}
    </ul>
  );
}
