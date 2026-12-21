import { type JSX, type ReactNode, type Ref, useCallback, useRef } from "react";
import { type FolderRow, matchFolderPath, rankFolderPaths } from "../folder-tree.js";
import { useI18n } from "../i18n.js";
import { FolderMark } from "./FolderMark.js";
import { FolderTreeView } from "./FolderTreeView.js";
import { TermCombobox } from "./TermCombobox.js";

/**
 * Choosing a folder, the same at every place that asks for one
 * (docs/graveyard/entwurf/ordnerbaum.md#tfx-104a988). A field, and below it:
 *
 * - with nothing typed, or the path of a folder: the tree, closed but for
 *   the way to that folder. ↓ in the field goes into the tree; a letter in
 *   the tree goes back to the field.
 * - with something else typed: the hits as a flat list, by the folder
 *   search rule (#tfx-6c6ead7), at most 25. The focus stays in the field;
 *   ↑/↓ mark a hit, Enter chooses it. Fast as «Move note» was, which is
 *   the condition the user set for this (#tfx-5d6dabb).
 *
 * It chooses only folders that exist. Where a place lets one type a new
 * folder, it reads the field's text itself (`onEnter`, the field's value);
 * how a new folder comes about stays each place's own (#tfx-ccbf1fb).
 */
export interface FolderPickerProps {
  /** The folders on offer, in tree order with depth. */
  rows: readonly FolderRow[];
  /** The text in the field. */
  value: string;
  onValueChange: (text: string) => void;
  /** An existing folder chosen, in the tree or the list. */
  onPick: (path: string) => void;
  /** Enter on text with no hit marked. */
  onEnter?: (text: string) => void;
  /** The field's name. */
  label: string;
  placeholder?: string;
  /**
   * Which rows may be chosen; all by default. The others stand in the tree
   * to hold their subfolders, and are no hit in the list.
   */
  pickable?: (row: FolderRow) => boolean;
  /** What a row shows beside its path: readers, count. */
  meta?: (row: FolderRow) => ReactNode;
  /** Shown in the list when nothing matches. */
  emptyText?: ReactNode;
  inputRef?: Ref<HTMLInputElement>;
}

export function FolderPicker(props: FolderPickerProps): JSX.Element {
  const { t } = useI18n();
  const wrap = useRef<HTMLDivElement | null>(null);
  const field = useRef<HTMLInputElement | null>(null);
  const { rows, pickable } = props;
  const text = props.value.trim();
  // Chosen is only a folder that may be chosen: the path of a row that only
  // holds others («bundles») is a search like any other text.
  const chosen = rows.find((r) => r.path === text && (!pickable || pickable(r)));
  const treeMode = text === "" || chosen !== undefined;

  const filter = useCallback(
    (items: readonly FolderRow[], typed: string) => {
      const offered = pickable ? items.filter(pickable) : items;
      const { hits, more } = rankFolderPaths(offered, typed, (r) => r.path);
      return { items: hits.map((h) => h.item), more };
    },
    [pickable],
  );

  /** The path with every typed word marked. */
  const shown = (row: FolderRow): JSX.Element => {
    const ranges = matchFolderPath(row.path, text)?.ranges ?? [];
    const parts: (JSX.Element | string)[] = [];
    let at = 0;
    for (const [from, to] of ranges) {
      parts.push(row.path.slice(at, from), <mark key={from}>{row.path.slice(from, to)}</mark>);
      at = to;
    }
    parts.push(row.path.slice(at));
    return (
      <span className="fp-hit" title={row.path}>
        <FolderMark kind={row.kind} size={13} />
        {/* Cut at the front when too long, so the folder's own name stays
            (docs/graveyard/entwurf/ordnerbaum.md#tfx-104a988); the full path is the title. */}
        <span className="fp-path">
          <bdi>{parts}</bdi>
        </span>
      </span>
    );
  };

  const setInput = (el: HTMLInputElement | null): void => {
    field.current = el;
    const r = props.inputRef;
    if (typeof r === "function") r(el);
    else if (r) (r as { current: HTMLInputElement | null }).current = el;
  };

  return (
    <div className="folder-picker" ref={wrap}>
      <TermCombobox<FolderRow>
        ariaLabel={props.label}
        items={rows}
        itemToValue={(r) => r.path}
        value={props.value}
        onValueChange={props.onValueChange}
        onSelect={(r) => props.onPick(r.path)}
        {...(props.onEnter ? { onEnter: props.onEnter } : {})}
        filter={filter}
        moreText={(count) => t("sug.moreFolders", { count })}
        renderValue={shown}
        {...(props.meta ? { renderItem: (r: FolderRow) => <span className="fp-meta">{props.meta?.(r)}</span> } : {})}
        listHidden={treeMode}
        {...(props.emptyText !== undefined ? { emptyText: props.emptyText } : {})}
        {...(props.placeholder !== undefined ? { placeholder: props.placeholder } : {})}
        className="search-box"
        inputRef={setInput}
        onInputKeyDown={(e) => {
          // ↓ in the field, while the tree is shown, goes into the tree: to
          // the row the tree has in focus, the chosen one or the first.
          if (!treeMode || e.key !== "ArrowDown") return;
          const row = wrap.current?.querySelector<HTMLElement>('[role="tree"] [tabindex="0"]');
          if (!row) return;
          e.preventDefault();
          row.focus();
        }}
      />
      {treeMode && (
        <FolderTreeView
          rows={rows}
          label={t("panel.folders")}
          {...(chosen ? { selected: chosen.path } : {})}
          onSelect={(path) => {
            const row = rows.find((r) => r.path === path);
            if (row && (!pickable || pickable(row))) props.onPick(path);
          }}
          {...(props.meta ? { meta: props.meta } : {})}
          onTypeKey={(key) => {
            props.onValueChange(`${props.value}${key}`);
            field.current?.focus();
          }}
        />
      )}
    </div>
  );
}
