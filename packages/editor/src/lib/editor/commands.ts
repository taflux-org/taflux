import type { EditorState, Transaction } from "@milkdown/prose/state";
import { TextSelection } from "@milkdown/prose/state";
import type { MarkType, Node as PMNode, NodeType } from "@milkdown/prose/model";
import { toggleMark, wrapIn, lift } from "@milkdown/prose/commands";
import { wrapInList, liftListItem } from "@milkdown/prose/schema-list";
import { undo, redo, undoDepth, redoDepth } from "@milkdown/prose/history";
import {
  addColumnAfter,
  addColumnBefore,
  deleteColumn,
  deleteRow,
  deleteTable,
  isInTable,
  selectedRect,
} from "@milkdown/prose/tables";

/**
 * The editing commands behind the toolbar, as plain ProseMirror commands on
 * the schema Milkdown's commonmark + GFM presets build. Kept free of React and
 * of Milkdown's context so they can be reasoned about (and tested) on a bare
 * `EditorState`.
 *
 * Node and mark names are the preset's: `strong`, `emphasis`, `inlineCode`,
 * `strike_through`, `bullet_list`, `ordered_list`, `list_item` (with the GFM
 * `checked` attribute: `null` = ordinary item, `true`/`false` = task),
 * `blockquote`, `heading`, `paragraph`.
 */

export type Dispatch = (tr: Transaction) => void;
export type Command = (state: EditorState, dispatch?: Dispatch) => boolean;

export type MarkName = "strong" | "emphasis" | "inlineCode" | "strike_through";
export type ListKind = "bullet" | "ordered" | "task";

function markType(state: EditorState, name: MarkName): MarkType | undefined {
  return state.schema.marks[name];
}

function nodeType(state: EditorState, name: string): NodeType | undefined {
  return state.schema.nodes[name];
}

// ---- marks ------------------------------------------------------------------

export function isMarkActive(state: EditorState, name: MarkName): boolean {
  const type = markType(state, name);
  if (!type) return false;
  const { from, $from, to, empty } = state.selection;
  if (empty) return Boolean(type.isInSet(state.storedMarks ?? $from.marks()));
  return state.doc.rangeHasMark(from, to, type);
}

export function toggleMarkCommand(name: MarkName): Command {
  return (state, dispatch) => {
    const type = markType(state, name);
    return type ? toggleMark(type)(state, dispatch) : false;
  };
}

// ---- lists ------------------------------------------------------------------

/** The innermost list around the selection, with its position. */
function currentList(
  state: EditorState,
): { node: PMNode; pos: number; depth: number } | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (node.type.name === "bullet_list" || node.type.name === "ordered_list") {
      return { node, pos: $from.before(d), depth: d };
    }
  }
  return null;
}

function kindOf(list: PMNode): ListKind {
  if (list.type.name === "ordered_list") return "ordered";
  let task = false;
  list.forEach((item) => {
    if (item.attrs.checked != null) task = true;
  });
  return task ? "task" : "bullet";
}

export function activeList(state: EditorState): ListKind | null {
  const list = currentList(state);
  return list ? kindOf(list.node) : null;
}

/**
 * Sets `checked` on every item of the list at `pos` (null = not a task) and,
 * when given, the item's `listType`. Milkdown keeps the list kind on the
 * items too, and its sync plugin turns a bullet list whose first item says
 * «ordered» back into a numbered list; so a kind change sets both.
 */
function setItems(
  tr: Transaction,
  listPos: number,
  checked: boolean | null,
  listType?: "bullet" | "ordered",
): Transaction {
  const list = tr.doc.nodeAt(listPos);
  if (!list) return tr;
  let offset = listPos + 1;
  list.forEach((item) => {
    if (item.type.name === "list_item") {
      // A task keeps its tick when it stays a task.
      const next = checked === null ? null : (item.attrs.checked ?? checked);
      const attrs: Record<string, unknown> = { ...item.attrs, checked: next };
      if (listType && "listType" in item.attrs) {
        attrs.listType = listType;
        if (listType === "bullet" && "label" in item.attrs)
          attrs.label = "•";
      }
      tr.setNodeMarkup(offset, undefined, attrs);
    }
    offset += item.nodeSize;
  });
  return tr;
}

/**
 * The list buttons behave like in word processors: pressing the kind the
 * list already has lifts the items out of it; pressing another kind turns the
 * whole list into that kind; outside a list, it wraps the paragraph(s).
 */
export function toggleListCommand(kind: ListKind): Command {
  return (state, dispatch) => {
    const bullet = nodeType(state, "bullet_list");
    const ordered = nodeType(state, "ordered_list");
    const item = nodeType(state, "list_item");
    if (!bullet || !ordered || !item) return false;
    const list = currentList(state);

    if (!list) {
      const target = kind === "ordered" ? ordered : bullet;
      if (kind !== "task") return wrapInList(target)(state, dispatch);
      // Wrap, then mark the new list's items as open tasks.
      let wrapped: Transaction | null = null;
      const ok = wrapInList(target)(state, (tr) => {
        wrapped = tr;
      });
      if (!ok || !wrapped) return false;
      if (dispatch) {
        const tr = wrapped as Transaction;
        const $pos = tr.doc.resolve(tr.mapping.map(state.selection.from));
        for (let d = $pos.depth; d > 0; d--) {
          if ($pos.node(d).type === bullet) {
            setItems(tr, $pos.before(d), false);
            break;
          }
        }
        dispatch(tr.scrollIntoView());
      }
      return true;
    }

    const current = kindOf(list.node);
    if (current === kind) return liftListItem(item)(state, dispatch);

    if (!dispatch) return true;
    const tr = state.tr;
    const type = kind === "ordered" ? ordered : bullet;
    if (list.node.type !== type) {
      const spread = list.node.attrs.spread;
      tr.setNodeMarkup(
        list.pos,
        type,
        spread === undefined ? undefined : { spread },
      );
    }
    setItems(
      tr,
      list.pos,
      kind === "task" ? false : null,
      kind === "ordered" ? "ordered" : "bullet",
    );
    dispatch(tr.scrollIntoView());
    return true;
  };
}

// ---- quote -----------------------------------------------------------------

export function isQuoteActive(state: EditorState): boolean {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name === "blockquote") return true;
  }
  return false;
}

export const toggleQuoteCommand: Command = (state, dispatch) => {
  const quote = nodeType(state, "blockquote");
  if (!quote) return false;
  return isQuoteActive(state)
    ? lift(state, dispatch)
    : wrapIn(quote)(state, dispatch);
};

// ---- history ---------------------------------------------------------------

export const undoCommand: Command = (state, dispatch) => undo(state, dispatch);
export const redoCommand: Command = (state, dispatch) => redo(state, dispatch);
export const canUndo = (state: EditorState): boolean => undoDepth(state) > 0;
export const canRedo = (state: EditorState): boolean => redoDepth(state) > 0;

// ---- no «new section from here» -------------------------------------------

// No command inserts a heading at the cursor: it would split the text at
// the cursor and ask a second question on save, so one wish («a new
// section») would go through two dialogs, and splitting and adding are
// different jobs. A section is added through the section dialog
// (`CreateSection`), and a typed heading is refused at the keystroke
// (`headingGuard.ts`).

// ---- tables ----------------------------------------------------------------

/**
 * GFM tables as Milkdown's GFM preset models them: `table` > first a
 * `table_header_row` of `table_header` cells, then `table_row`s of
 * `table_cell`s; each cell has an `alignment` attribute. The rules GFM
 * imposes are kept here: the header row stays first (no row above it, it
 * cannot be deleted) and alignment belongs to a whole column.
 */

export type Align = "left" | "center" | "right";

export interface TableState {
  /** The cursor is in a table. */
  inTable: boolean;
  /** The cursor is in the header row. */
  inHeader: boolean;
  /** Alignment of the column under the cursor. */
  align: Align | null;
  columns: number;
  bodyRows: number;
}

export const NO_TABLE: TableState = {
  inTable: false,
  inHeader: false,
  align: null,
  columns: 0,
  bodyRows: 0,
};

export function tableState(state: EditorState): TableState {
  if (!isInTable(state)) return NO_TABLE;
  const rect = selectedRect(state);
  const cell = rect.table.nodeAt(
    // biome-ignore lint/style/noNonNullAssertion: TableMap.map holds width × height cell positions, and the index is within them.
    rect.map.map[rect.top * rect.map.width + rect.left]!,
  );
  const align = cell?.attrs.alignment;
  return {
    inTable: true,
    inHeader: rect.top === 0,
    align:
      align === "left" || align === "center" || align === "right"
        ? align
        : null,
    columns: rect.map.width,
    bodyRows: rect.map.height - 1,
  };
}

/** A new table: a header row and `rows - 1` body rows of `cols` columns. */
export function insertTableCommand(rows = 3, cols = 3): Command {
  return (state, dispatch) => {
    const n = state.schema.nodes;
    const table = n.table;
    const headRow = n.table_header_row;
    const head = n.table_header;
    const row = n.table_row;
    const cell = n.table_cell;
    if (!table || !headRow || !head || !row || !cell) return false;
    if (isInTable(state)) return false;
    if (!dispatch) return true;
    // No alignment (`| --- |`), not Milkdown's default «left» (`| :-- |`).
    const plain = { alignment: null };
    const header = headRow.create(
      null,
      // biome-ignore lint/style/noNonNullAssertion: createAndFill fails only if the content cannot be filled; a cell with a plain paragraph always can.
      Array.from({ length: cols }, () => head.createAndFill(plain)!),
    );
    const body = Array.from({ length: Math.max(1, rows - 1) }, () =>
      row.create(
        null,
        // biome-ignore lint/style/noNonNullAssertion: createAndFill fails only if the content cannot be filled; a cell with a plain paragraph always can.
        Array.from({ length: cols }, () => cell.createAndFill(plain)!),
      ),
    );
    const node = table.create(null, [header, ...body]);
    const { $from } = state.selection;
    // After the block the cursor is in (top level), so no text is split.
    const at = $from.depth >= 1 ? $from.after(1) : state.doc.content.size;
    const tr = state.tr.insert(at, node);
    // Cursor into the first header cell.
    tr.setSelection(TextSelection.near(tr.doc.resolve(at + 3)));
    dispatch(tr.scrollIntoView());
    return true;
  };
}

/** A body row above or below the cursor's row, with the columns' alignment. */
export function addRowCommand(where: "above" | "below"): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) return false;
    const rect = selectedRect(state);
    // Nothing goes above the header row.
    if (where === "above" && rect.top === 0) return false;
    const row = state.schema.nodes.table_row;
    const cell = state.schema.nodes.table_cell;
    if (!row || !cell) return false;
    if (!dispatch) return true;
    const index = where === "above" ? rect.top : rect.bottom;
    let pos = rect.tableStart;
    for (let i = 0; i < index; i++) pos += rect.table.child(i).nodeSize;
    const cells = Array.from({ length: rect.map.width }, (_, col) => {
      // biome-ignore lint/style/noNonNullAssertion: TableMap.map holds width × height cell positions, and the index is within them.
      const head = rect.table.nodeAt(rect.map.map[col]!);
      // biome-ignore lint/style/noNonNullAssertion: createAndFill fails only if the content cannot be filled; a cell with a plain paragraph always can.
      return cell.createAndFill({
        alignment: head?.attrs.alignment ?? null,
      })!;
    });
    dispatch(state.tr.insert(pos, row.create(null, cells)).scrollIntoView());
    return true;
  };
}

export function addColumnCommand(where: "left" | "right"): Command {
  return (state, dispatch) =>
    isInTable(state)
      ? (where === "left" ? addColumnBefore : addColumnAfter)(state, dispatch)
      : false;
}

/** Deletes the cursor's body row; the header row stays. */
export const deleteRowCommand: Command = (state, dispatch) => {
  if (!isInTable(state)) return false;
  const rect = selectedRect(state);
  if (rect.top === 0) return false;
  return deleteRow(state, dispatch);
};

/** Deletes the cursor's column, unless it is the only one. */
export const deleteColumnCommand: Command = (state, dispatch) => {
  if (!isInTable(state)) return false;
  if (selectedRect(state).map.width <= 1) return false;
  return deleteColumn(state, dispatch);
};

export const deleteTableCommand: Command = (state, dispatch) =>
  isInTable(state) ? deleteTable(state, dispatch) : false;

/** Aligns the whole column under the cursor (GFM aligns per column). */
export function alignColumnCommand(align: Align): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) return false;
    if (!dispatch) return true;
    const rect = selectedRect(state);
    const tr = state.tr;
    const seen = new Set<number>();
    for (let r = 0; r < rect.map.height; r++) {
      for (let c = rect.left; c < rect.right; c++) {
        // biome-ignore lint/style/noNonNullAssertion: TableMap.map holds width × height cell positions, and the index is within them.
        const rel = rect.map.map[r * rect.map.width + c]!;
        if (seen.has(rel)) continue;
        seen.add(rel);
        const pos = rect.tableStart + rel;
        const node = tr.doc.nodeAt(pos);
        if (node) {
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, alignment: align });
        }
      }
    }
    dispatch(tr);
    return true;
  };
}

// ---- state for the toolbar ----------------------------------------------------

// ---- links ------------------------------------------------------------------

/** The link around the cursor: where it starts and ends, and its target. */
export interface LinkAt {
  from: number;
  to: number;
  href: string;
}

/**
 * The link the cursor is in (or the selection lies in), as one range. The
 * editor shows links as text only, so without this a link could be neither
 * changed nor taken out.
 */
export function linkAt(state: EditorState): LinkAt | null {
  const type = state.schema.marks.link;
  if (!type) return null;
  const { $from, from, to } = state.selection;
  // At the end of a link the cursor is outside its text: look left too.
  const parent = $from.parent;
  const at = $from.parentOffset;
  let index = -1;
  let start = 0;
  for (let i = 0, pos = 0; i < parent.childCount; i++) {
    const child = parent.child(i);
    const end = pos + child.nodeSize;
    if (at >= pos && at <= end && type.isInSet(child.marks)) {
      index = i;
      start = pos;
      if (at < end) break;
    }
    pos = end;
  }
  if (index < 0) return null;
  // biome-ignore lint/style/noNonNullAssertion: index was set only for a child whose marks include the type (loop above).
  const mark = type.isInSet(parent.child(index).marks)!;
  // Grow over neighbours carrying the same link (a bold word in a link).
  let first = index;
  let last = index;
  let lo = start;
  while (first > 0 && mark.isInSet(parent.child(first - 1).marks)) {
    first--;
    lo -= parent.child(first).nodeSize;
  }
  let hi = start + parent.child(index).nodeSize;
  while (
    last < parent.childCount - 1 &&
    mark.isInSet(parent.child(last + 1).marks)
  ) {
    last++;
    hi += parent.child(last).nodeSize;
  }
  const base = $from.start();
  const range = { from: base + lo, to: base + hi };
  if (from < range.from || to > range.to) return null;
  return { ...range, href: String(mark.attrs.href ?? "") };
}

/** Takes the link off; the text stays. */
export const removeLinkCommand: Command = (state, dispatch) => {
  const link = linkAt(state);
  const type = state.schema.marks.link;
  if (!link || !type) return false;
  dispatch?.(state.tr.removeMark(link.from, link.to, type));
  return true;
};

/** Points the link at another target; an empty one takes it off. */
export function setLinkHrefCommand(href: string): Command {
  return (state, dispatch) => {
    const link = linkAt(state);
    const type = state.schema.marks.link;
    if (!link || !type) return false;
    const target = href.trim();
    if (target === "") return removeLinkCommand(state, dispatch);
    const old = type.isInSet(state.doc.resolve(link.from + 1).marks());
    const tr = state.tr.removeMark(link.from, link.to, type);
    tr.addMark(
      link.from,
      link.to,
      type.create({ ...(old?.attrs ?? {}), href: target }),
    );
    dispatch?.(tr);
    return true;
  };
}

export interface ToolbarState {
  strong: boolean;
  emphasis: boolean;
  strike: boolean;
  code: boolean;
  list: ListKind | null;
  quote: boolean;
  canUndo: boolean;
  canRedo: boolean;
  table: TableState;
  /** The link the cursor is in, if any. */
  link: LinkAt | null;
}

export function toolbarState(state: EditorState): ToolbarState {
  return {
    strong: isMarkActive(state, "strong"),
    emphasis: isMarkActive(state, "emphasis"),
    strike: isMarkActive(state, "strike_through"),
    code: isMarkActive(state, "inlineCode"),
    list: activeList(state),
    quote: isQuoteActive(state),
    canUndo: canUndo(state),
    canRedo: canRedo(state),
    table: tableState(state),
    link: linkAt(state),
  };
}
