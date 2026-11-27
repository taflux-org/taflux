import { Plugin, PluginKey, TextSelection } from "@milkdown/prose/state";
import type { EditorState, Transaction } from "@milkdown/prose/state";
import type { Node as PMNode } from "@milkdown/prose/model";
import type {
  EditorView,
  NodeView,
  ViewMutationRecord,
} from "@milkdown/prose/view";

/**
 * Clickable checkboxes for GFM task items in the editor.
 *
 * Milkdown's GFM preset already parses and writes `- [ ]` / `- [x]` (the
 * `checked` attribute of `list_item`), but draws no box. This plugin gives
 * list items a node view: an ordinary item stays a plain `<li>`, a task item
 * gets a real checkbox next to its content. Ticking it is an ordinary edit:
 * one undo step, and the section becomes dirty like after typing.
 *
 * Keyboard: Mod-Enter inside a task item ticks or unticks it. (Tables use
 * Mod-Enter to leave the table; a task item never sits in a table cell, so
 * the two do not meet, and outside a task item the key is passed on.)
 */

export const taskListKey = new PluginKey("taflux-task-list");

/** The innermost task item around the selection, with its position. */
function taskAt(state: EditorState): { node: PMNode; pos: number } | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (node.type.name === "list_item") {
      return node.attrs["checked"] == null
        ? null
        : { node, pos: $from.before(d) };
    }
  }
  return null;
}

function toggleAt(state: EditorState, pos: number): Transaction | null {
  const node = state.doc.nodeAt(pos);
  if (
    !node ||
    node.type.name !== "list_item" ||
    node.attrs["checked"] == null
  ) {
    return null;
  }
  return state.tr.setNodeMarkup(pos, undefined, {
    ...node.attrs,
    checked: !node.attrs["checked"],
  });
}

/**
 * Mod-Enter by the cursor the person sees (fixed 2026-11-27). ProseMirror
 * keeps its own selection and takes the browser's cursor over only when the
 * browser reports `selectionchange`, which Chrome does a little after a
 * click. A key pressed in between was decided by the old selection: after a
 * click into «second», Mod-Enter ticked «first» (shown by a probe, 3 of 10
 * runs, todo.md, section AB). So the cursor in the DOM decides when it is
 * collapsed and inside text; `domPos` is its document position, or null
 * when there is none. Without it, the editor's own selection decides, as
 * before.
 */
export function toggleTaskAtCursor(
  state: EditorState,
  domPos: number | null,
  dispatch?: (tr: Transaction) => void,
): boolean {
  let decided = state;
  if (
    domPos !== null &&
    state.selection.empty &&
    domPos !== state.selection.from &&
    domPos >= 0 &&
    domPos <= state.doc.content.size &&
    state.doc.resolve(domPos).parent.inlineContent
  ) {
    // Same document, other selection: the transaction built on it applies
    // to the view's state and leaves the cursor where the person put it.
    decided = state.apply(
      state.tr.setSelection(TextSelection.create(state.doc, domPos)),
    );
  }
  return toggleTaskCommand(decided, dispatch);
}

/** The browser's cursor as a document position, if it is collapsed in the editor. */
function domCursorPos(view: EditorView): number | null {
  const sel = view.dom.ownerDocument.getSelection();
  const node = sel?.anchorNode;
  if (!sel || !node || !sel.isCollapsed || !view.dom.contains(node)) return null;
  try {
    return view.posAtDOM(node, sel.anchorOffset);
  } catch {
    return null;
  }
}

/** Mod-Enter in a task item: tick or untick it. */
export function toggleTaskCommand(
  state: EditorState,
  dispatch?: (tr: Transaction) => void,
): boolean {
  const task = taskAt(state);
  if (!task) return false;
  const tr = toggleAt(state, task.pos);
  if (!tr) return false;
  dispatch?.(tr);
  return true;
}

function setItemAttrs(li: HTMLElement, node: PMNode): void {
  const a = node.attrs;
  li.dataset["label"] = String(a["label"] ?? "");
  li.dataset["listType"] = String(a["listType"] ?? "bullet");
  li.dataset["spread"] = String(a["spread"] ?? true);
  if (a["checked"] == null) {
    delete li.dataset["itemType"];
    delete li.dataset["checked"];
  } else {
    li.dataset["itemType"] = "task";
    li.dataset["checked"] = String(a["checked"]);
  }
}

class ListItemView implements NodeView {
  dom: HTMLLIElement;
  contentDOM: HTMLElement;
  private box: HTMLInputElement | null = null;
  private boxWrap: HTMLElement | null = null;
  private isTask: boolean;

  constructor(
    private node: PMNode,
    private view: EditorView,
    private getPos: () => number | undefined,
    label: string,
  ) {
    this.dom = document.createElement("li");
    this.isTask = node.attrs["checked"] != null;
    setItemAttrs(this.dom, node);
    if (!this.isTask) {
      this.contentDOM = this.dom;
      return;
    }
    this.dom.classList.add("task-item");
    const wrap = document.createElement("span");
    wrap.className = "task-box";
    wrap.contentEditable = "false";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = Boolean(node.attrs["checked"]);
    box.setAttribute("aria-label", label);
    // Keep the cursor where it is; the click itself toggles.
    box.addEventListener("mousedown", (e) => e.preventDefault());
    // No preventDefault on click: the browser would undo the tick after the
    // handler, over the state the document already took over.
    box.addEventListener("click", () => {
      const pos = this.getPos();
      if (pos === undefined) return;
      const tr = toggleAt(this.view.state, pos);
      if (tr) this.view.dispatch(tr);
    });
    wrap.appendChild(box);
    const content = document.createElement("div");
    content.className = "task-content";
    this.dom.append(wrap, content);
    this.box = box;
    this.boxWrap = wrap;
    this.contentDOM = content;
  }

  update(node: PMNode): boolean {
    if (node.type !== this.node.type) return false;
    // Turning into or out of a task needs a different DOM: rebuild.
    if ((node.attrs["checked"] != null) !== this.isTask) return false;
    this.node = node;
    setItemAttrs(this.dom, node);
    if (this.box) this.box.checked = Boolean(node.attrs["checked"]);
    return true;
  }

  stopEvent(event: Event): boolean {
    return Boolean(
      this.boxWrap &&
      event.target instanceof Node &&
      this.boxWrap.contains(event.target),
    );
  }

  ignoreMutation(m: ViewMutationRecord): boolean {
    if (m.type === "selection") return false;
    // Our own attribute changes and anything inside the checkbox.
    if (m.target === this.dom && m.type === "attributes") return true;
    return Boolean(this.boxWrap && this.boxWrap.contains(m.target));
  }
}

export function taskListPlugin(label: () => string): Plugin {
  return new Plugin({
    key: taskListKey,
    props: {
      nodeViews: {
        list_item: (node, view, getPos) =>
          new ListItemView(node, view, getPos, label()),
      },
      handleKeyDown(view, event) {
        const mod = event.metaKey || event.ctrlKey;
        if (!mod || event.key !== "Enter" || event.shiftKey || event.altKey) {
          return false;
        }
        return toggleTaskAtCursor(view.state, domCursorPos(view), view.dispatch);
      },
    },
  });
}
