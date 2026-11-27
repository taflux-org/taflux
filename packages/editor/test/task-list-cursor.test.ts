import { describe, it, expect } from "vitest";
import { Schema } from "@milkdown/prose/model";
import { EditorState, type Transaction } from "@milkdown/prose/state";

import { toggleTaskAtCursor } from "../src/lib/editor/taskList.js";

/**
 * Mod-Enter ticks the task the person sees the cursor in (2026-11-27,
 * docs/uebergabe/todo.md). Before, it went by ProseMirror's own
 * selection, which after a click can still be the old one: a probe ticked
 * «first» after a click into «second» in 3 of 10 runs.
 *
 * Both sides in one place: the browser's cursor wins over a stale
 * selection, and without a cursor from the browser the editor's own
 * selection still decides; a cursor outside any task ticks nothing.
 */

// The shape of Milkdown's GFM list item, reduced to what the command reads.
const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "text*" },
    bullet_list: { group: "block", content: "list_item+" },
    list_item: { content: "paragraph block*", attrs: { checked: { default: null } } },
    text: {},
  },
});

const p = (t: string) => schema.node("paragraph", null, t ? [schema.text(t)] : []);
const task = (t: string) => schema.node("list_item", { checked: false }, [p(t)]);
// bullet_list at 0; «first» is text 3–8, «second» text 12–18, then «after».
const doc = schema.node("doc", null, [
  schema.node("bullet_list", null, [task("first"), task("second")]),
  p("after"),
]);
const END_OF_SECOND = 18;
const IN_AFTER = 22;

/** A state whose own selection is at the start, as after loading. */
const stale = () => EditorState.create({ doc, schema });

function run(domPos: number | null): { ticked: boolean[]; result: boolean; cursor: number } {
  const state = stale();
  let next = state;
  const result = toggleTaskAtCursor(state, domPos, (tr: Transaction) => {
    next = state.apply(tr);
  });
  const ticked: boolean[] = [];
  next.doc.descendants((n) => {
    if (n.type.name === "list_item") ticked.push(n.attrs["checked"] === true);
  });
  return { ticked, result, cursor: next.selection.from };
}

describe("Mod-Enter goes by the cursor the person sees", () => {
  it("ticks the task under the browser's cursor, not the stale selection", () => {
    expect(stale().selection.from).toBe(3); // in «first»
    const r = run(END_OF_SECOND);
    expect(r.result).toBe(true);
    expect(r.ticked).toEqual([false, true]);
    // The cursor stays where the person put it.
    expect(r.cursor).toBe(END_OF_SECOND);
  });

  it("without a cursor from the browser, the editor's own selection decides", () => {
    const r = run(null);
    expect(r.ticked).toEqual([true, false]);
  });

  it("a cursor outside every task ticks nothing, whatever the old selection says", () => {
    const r = run(IN_AFTER);
    expect(r.result).toBe(false);
    expect(r.ticked).toEqual([false, false]);
  });
});
