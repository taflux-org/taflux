import { describe, it, expect } from "vitest";
import { Schema, type Node as PMNode } from "@milkdown/prose/model";
import { EditorState, TextSelection } from "@milkdown/prose/state";
import { history } from "@milkdown/prose/history";
import {
  toggleMarkCommand,
  toggleListCommand,
  toggleQuoteCommand,
  toolbarState,
  undoCommand,
  type Command,
} from "../src/lib/editor/commands.js";
import {
  HEADING_TRIGGER,
  headingGuardHandler,
  headingGuardRule,
} from "../src/lib/editor/headingGuard.js";

/**
 * The toolbar commands on a schema with the node and mark names of
 * Milkdown's commonmark + GFM presets (list_item carries GFM's `checked`).
 * Milkdown itself does not run in jsdom; the browser tests cover the wiring.
 */

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*" },
    heading: {
      group: "block",
      content: "inline*",
      attrs: { level: { default: 1 } },
    },
    blockquote: { group: "block", content: "block+" },
    bullet_list: { group: "block", content: "list_item+" },
    ordered_list: {
      group: "block",
      content: "list_item+",
      attrs: { order: { default: 1 } },
    },
    list_item: {
      content: "paragraph block*",
      attrs: { checked: { default: null } },
      defining: true,
    },
    text: { group: "inline" },
  },
  marks: {
    strong: {},
    emphasis: {},
    inlineCode: {},
    strike_through: {},
  },
});

const p = (text: string) =>
  schema.node("paragraph", null, text ? schema.text(text) : []);

function stateOf(doc: PMNode, from: number, to = from): EditorState {
  const state = EditorState.create({ doc, plugins: [history()] });
  return state.apply(
    state.tr.setSelection(TextSelection.create(state.doc, from, to)),
  );
}

function apply(state: EditorState, command: Command): EditorState {
  let next = state;
  const ok = command(state, (tr) => {
    next = state.apply(tr);
  });
  expect(ok).toBe(true);
  return next;
}

/** The document as a compact outline: node types and texts. */
function outline(node: PMNode): unknown {
  if (node.isText) return node.text;
  const kids: unknown[] = [];
  node.forEach((c) => kids.push(outline(c)));
  const attrs =
    node.type.name === "list_item" && node.attrs["checked"] !== null
      ? `[${node.attrs["checked"] ? "x" : " "}]`
      : node.type.name === "heading"
        ? `h${node.attrs["level"]}`
        : "";
  return { [node.type.name + attrs]: kids };
}

describe("marks", () => {
  it("toggles bold on a selection and reports it", () => {
    const doc = schema.node("doc", null, [p("hallo welt")]);
    let s = stateOf(doc, 1, 6);
    expect(toolbarState(s).strong).toBe(false);
    s = apply(s, toggleMarkCommand("strong"));
    expect(toolbarState(s).strong).toBe(true);
    expect(s.doc.rangeHasMark(1, 6, schema.marks["strong"]!)).toBe(true);
    s = apply(s, toggleMarkCommand("strong"));
    expect(toolbarState(s).strong).toBe(false);
  });
});

describe("lists behave like in a word processor", () => {
  const plain = () => schema.node("doc", null, [p("eins")]);

  it("wraps a paragraph in a bulleted list, and lifts it out again", () => {
    let s = apply(stateOf(plain(), 2), toggleListCommand("bullet"));
    expect(toolbarState(s).list).toBe("bullet");
    expect(outline(s.doc)).toEqual({
      doc: [{ bullet_list: [{ list_item: [{ paragraph: ["eins"] }] }] }],
    });
    s = apply(s, toggleListCommand("bullet"));
    expect(toolbarState(s).list).toBeNull();
    expect(outline(s.doc)).toEqual({ doc: [{ paragraph: ["eins"] }] });
  });

  it("a checklist is a bulleted list whose items are open tasks", () => {
    const s = apply(stateOf(plain(), 2), toggleListCommand("task"));
    expect(toolbarState(s).list).toBe("task");
    expect(outline(s.doc)).toEqual({
      doc: [{ bullet_list: [{ "list_item[ ]": [{ paragraph: ["eins"] }] }] }],
    });
  });

  it("switches the kind of the whole list, keeping ticks of tasks", () => {
    const doc = schema.node("doc", null, [
      schema.node("bullet_list", null, [
        schema.node("list_item", { checked: true }, [p("erledigt")]),
        schema.node("list_item", { checked: false }, [p("offen")]),
      ]),
    ]);
    let s = stateOf(doc, 4);
    expect(toolbarState(s).list).toBe("task");
    s = apply(s, toggleListCommand("ordered"));
    expect(toolbarState(s).list).toBe("ordered");
    expect(outline(s.doc)).toEqual({
      doc: [
        {
          ordered_list: [
            { list_item: [{ paragraph: ["erledigt"] }] },
            { list_item: [{ paragraph: ["offen"] }] },
          ],
        },
      ],
    });
    s = apply(s, toggleListCommand("task"));
    expect(toolbarState(s).list).toBe("task");
  });

  it("undo takes a list change back as one step", () => {
    let s = apply(stateOf(plain(), 2), toggleListCommand("ordered"));
    expect(toolbarState(s).canUndo).toBe(true);
    s = apply(s, undoCommand);
    expect(outline(s.doc)).toEqual({ doc: [{ paragraph: ["eins"] }] });
  });
});

describe("quote", () => {
  it("wraps and unwraps", () => {
    let s = apply(
      stateOf(schema.node("doc", null, [p("zitat")]), 2),
      toggleQuoteCommand,
    );
    expect(toolbarState(s).quote).toBe(true);
    s = apply(s, toggleQuoteCommand);
    expect(toolbarState(s).quote).toBe(false);
    expect(outline(s.doc)).toEqual({ doc: [{ paragraph: ["zitat"] }] });
  });
});

/**
 * A typed heading is refused at the keystroke.
 *
 * What held before: «a new section from here» (`insertSectionCommand`)
 * inserted a heading at the cursor and split the paragraph there; saving then
 * asked whether to promote it. That command is gone — adding a section goes
 * through the section dialog — and these three cases now hold the opposite
 * decision: a heading cannot be made by typing at all. The statement that
 * survives from the old tests is «a heading in a body is a section boundary»;
 * it lives on in the save-time heading check (MarkdownField) and in these.
 *
 * The rule is tested through its handler and options, without a view: input
 * rules run from a view's text input, which jsdom cannot drive for
 * ProseMirror. The wiring into Milkdown (and the removal of Milkdown's own
 * heading rule) is covered by typecheck and the browser, not here.
 */
describe("a typed heading is refused", () => {
  it("`#` to `######` plus a space: refused, the level reported, the text left as typed", () => {
    const doc = schema.node("doc", null, [p("")]);
    const state = stateOf(doc, 1);
    for (let level = 1; level <= 6; level++) {
      const typed = `${"#".repeat(level)} `;
      const match = HEADING_TRIGGER.exec(typed);
      expect(match, typed).not.toBeNull();
      const reported: number[] = [];
      const result = headingGuardHandler((l) => reported.push(l))(
        state,
        match!,
      );
      // Both halves: no transaction (the typed text stays as it is) and the
      // hint is triggered with the level that was refused.
      expect(result).toBeNull();
      expect(reported).toEqual([level]);
    }
  });

  it("only at the start of a line, and seven hashes are no heading", () => {
    for (const typed of ["####### ", "a # ", "#foo ", "#"]) {
      expect(HEADING_TRIGGER.exec(typed), typed).toBeNull();
    }
  });

  it("does not fire in code: neither in code blocks nor in inline code", () => {
    const rule = headingGuardRule(() => undefined);
    expect(rule.inCode).toBe(false);
    // InputRule's default for inline code is `true`; without the explicit
    // option the hint would appear while typing `# ` inside backticks.
    expect(rule.inCodeMark).toBe(false);
  });
});

describe("the editor writes Markdown like the store", () => {
  it("uses the store's remark-stringify options", async () => {
    const { STRINGIFY_OPTIONS } = await import("@taflux/knowledge-store");
    const { EDITOR_STRINGIFY_OPTIONS } =
      await import("../src/lib/editor/markdownStyle.js");
    expect(EDITOR_STRINGIFY_OPTIONS).toEqual(STRINGIFY_OPTIONS);
  });
});
