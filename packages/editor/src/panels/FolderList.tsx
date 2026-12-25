import { type JSX, type KeyboardEvent, type ReactNode, useLayoutEffect, useRef } from "react";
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
  /** A letter typed at a row, as in the tree. */
  onTypeKey: (key: string) => void;
}): JSX.Element {
  const { t } = useI18n();
  const { nodes, rows } = props;
  const list = useRef<HTMLUListElement>(null);
  const here = props.at === null ? undefined : nodes.get(props.at);
  const nameOf = (path: string): string => rows.find((r) => r.path === path)?.label ?? path;
  const hereRow = here && rows.find((r) => r.path === here.path);
  const inside = rows.filter((r) => (nodes.get(r.path)?.parent ?? null) === (here?.path ?? null));
  const leaves = here ? (props.leaves.get(here.path) ?? []) : [];
  /**
   * Where the focus goes once the next folder is drawn: a row's id, or the
   * first. Into a folder and out of it that is the folder itself.
   */
  const next = useRef<string | null>(null);
  /** The folder drawn last: another one starts at its top, with the way up in view. */
  const drawn = useRef<string | null | undefined>(undefined);

  const rowsShown = (): HTMLElement[] => [...(list.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])];
  const focusRow = (el: HTMLElement | undefined): void => {
    if (!el) return;
    for (const r of rowsShown()) r.tabIndex = r === el ? 0 : -1;
    el.focus();
  };
  // One row can be reached by Tab, whatever was loaded since. At once: the row
  // with the focus may be gone, and the dialog would lead to the search.
  useLayoutEffect(() => {
    if (drawn.current !== props.at) {
      drawn.current = props.at;
      const area = list.current?.closest(".ex-tree");
      if (area) area.scrollTop = 0;
    }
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
  /** From the open folder to the first entry in it, as → does in the tree. */
  const toFirst = (): void => focusRow(rowsShown()[2]);
  const onKeyDown = (id: string, into: (() => void) | null) => (e: KeyboardEvent<HTMLElement>) => {
    if (props.onRowKey(id, e)) return;
    const all = rowsShown();
    const i = all.indexOf(e.currentTarget);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) focusRow(all[Math.max(0, Math.min(to, all.length - 1))]);
    else if (e.key === "ArrowRight" && into) into();
    else if (e.key === "ArrowLeft" || e.key === "Backspace") up();
    else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) props.onTypeKey(e.key);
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
          {/* A row like the others, so the keyboard reaches its symbols. It is open already: Enter and → lead into it. */}
          <button
            type="button"
            className="ftv-row"
            data-row={here.path}
            aria-current="location"
            tabIndex={-1}
            onClick={toFirst}
            onKeyDown={onKeyDown(here.path, toFirst)}
          >
            <FolderMark kind={here.kind} size={13} />
            <span className="ftv-name">{nameOf(here.path)}</span>
          </button>
          {hereRow && <span className="ftv-actions">{props.actions(hereRow)}</span>}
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
            onClick={() => go(row.path, row.path)}
            onKeyDown={onKeyDown(row.path, () => go(row.path, row.path))}
          >
            <span className="ftv-chevron">
              <Icon name="chevRight" size={12} />
            </span>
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
