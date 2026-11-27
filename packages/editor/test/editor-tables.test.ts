import { describe, it, expect } from "vitest";
import { Schema, type Node as PMNode } from "@milkdown/prose/model";
import { EditorState, TextSelection } from "@milkdown/prose/state";
import { tableNodes } from "@milkdown/prose/tables";
import {
  insertTableCommand,
  addRowCommand,
  addColumnCommand,
  deleteRowCommand,
  deleteColumnCommand,
  deleteTableCommand,
  alignColumnCommand,
  tableState,
  type Command,
} from "../src/lib/editor/commands.js";

/**
 * Table commands on a schema shaped like Milkdown's GFM tables: the header
 * row is its own node type and comes first; cells hold a paragraph and an
 * `alignment`.
 */

const base = tableNodes({
  tableGroup: "block",
  cellContent: "paragraph",
  cellAttributes: { alignment: { default: "left" } },
});

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "text*" },
    text: {},
    table: { ...base.table, content: "table_header_row table_row+" },
    table_header_row: { ...base.table_row, content: "table_header*" },
    table_row: { ...base.table_row, content: "table_cell*" },
    table_header: base.table_header,
    table_cell: base.table_cell,
  },
});

const p = (t = "") => schema.node("paragraph", null, t ? schema.text(t) : []);

function run(state: EditorState, command: Command): EditorState {
  let next = state;
  const ok = command(state, (tr) => {
    next = state.apply(tr);
  });
  expect(ok).toBe(true);
  return next;
}

function refuses(state: EditorState, command: Command): void {
  expect(command(state)).toBe(false);
}

/** Rows as arrays of cell texts; the header row marked with `#`. */
function grid(doc: PMNode): string[][] {
  const out: string[][] = [];
  doc.descendants((node) => {
    if (
      node.type.name === "table_header_row" ||
      node.type.name === "table_row"
    ) {
      const row: string[] = [];
      node.forEach((cell) =>
        row.push(
          (node.type.name === "table_header_row" ? "#" : "") + cell.textContent,
        ),
      );
      out.push(row);
      return false;
    }
    return true;
  });
  return out;
}

/** A 2×2 table under a paragraph, cursor in the cell with text `at`. */
function tableWithCursor(at: string): EditorState {
  const cell = (type: string, t: string) => schema.node(type, null, p(t));
  const doc = schema.node("doc", null, [
    p("vorher"),
    schema.node("table", null, [
      schema.node("table_header_row", null, [
        cell("table_header", "A"),
        cell("table_header", "B"),
      ]),
      schema.node("table_row", null, [
        cell("table_cell", "a1"),
        cell("table_cell", "b1"),
      ]),
    ]),
  ]);
  const state = EditorState.create({ doc });
  let pos = -1;
  doc.descendants((node, at2) => {
    if (node.isText && node.text === at) pos = at2 + 1;
  });
  return state.apply(state.tr.setSelection(TextSelection.create(doc, pos)));
}

describe("inserting a table", () => {
  it("inserts header + two rows of three after the current block", () => {
    const doc = schema.node("doc", null, [p("text")]);
    const s0 = EditorState.create({ doc });
    const s = run(
      s0.apply(s0.tr.setSelection(TextSelection.create(doc, 3))),
      insertTableCommand(),
    );
    expect(grid(s.doc)).toEqual([
      ["#", "#", "#"],
      ["", "", ""],
      ["", "", ""],
    ]);
    expect(s.doc.firstChild!.textContent).toBe("text");
    expect(tableState(s).inHeader).toBe(true);
  });

  it("is not offered inside a table", () => {
    refuses(tableWithCursor("a1"), insertTableCommand());
  });
});

describe("rows keep the header first", () => {
  it("adds a body row above and below", () => {
    let s = run(tableWithCursor("a1"), addRowCommand("above"));
    expect(grid(s.doc)).toEqual([
      ["#A", "#B"],
      ["", ""],
      ["a1", "b1"],
    ]);
    s = run(tableWithCursor("a1"), addRowCommand("below"));
    expect(grid(s.doc)).toEqual([
      ["#A", "#B"],
      ["a1", "b1"],
      ["", ""],
    ]);
  });

  it("below the header adds the first body row; above it is refused", () => {
    const s = run(tableWithCursor("A"), addRowCommand("below"));
    expect(grid(s.doc)).toEqual([
      ["#A", "#B"],
      ["", ""],
      ["a1", "b1"],
    ]);
    refuses(tableWithCursor("A"), addRowCommand("above"));
  });

  it("deletes a body row, never the header", () => {
    const s = run(tableWithCursor("a1"), addRowCommand("below"));
    expect(grid(run(s, deleteRowCommand).doc).length).toBe(2);
    refuses(tableWithCursor("B"), deleteRowCommand);
  });
});

describe("columns", () => {
  it("adds left and right, deletes, but not the last one", () => {
    let s = run(tableWithCursor("b1"), addColumnCommand("right"));
    expect(grid(s.doc)).toEqual([
      ["#A", "#B", "#"],
      ["a1", "b1", ""],
    ]);
    s = run(tableWithCursor("a1"), addColumnCommand("left"));
    expect(grid(s.doc)[1]).toEqual(["", "a1", "b1"]);
    s = run(tableWithCursor("a1"), deleteColumnCommand);
    expect(grid(s.doc)).toEqual([["#B"], ["b1"]]);
    refuses(s, deleteColumnCommand);
  });

  it("aligns the whole column, header included (GFM aligns per column)", () => {
    const s = run(tableWithCursor("b1"), alignColumnCommand("center"));
    const aligns: string[] = [];
    s.doc.descendants((n) => {
      if (n.type.name === "table_header" || n.type.name === "table_cell") {
        aligns.push(String(n.attrs["alignment"]));
      }
      return true;
    });
    expect(aligns).toEqual(["left", "center", "left", "center"]);
    expect(tableState(s).align).toBe("center");
  });

  it("new rows take the column alignment", () => {
    let s = run(tableWithCursor("b1"), alignColumnCommand("right"));
    s = run(s, addRowCommand("below"));
    const last = s.doc.child(1).lastChild!;
    expect(last.child(1).attrs["alignment"]).toBe("right");
  });
});

describe("the table as a whole", () => {
  it("deletes the table and reports its shape", () => {
    const s0 = tableWithCursor("a1");
    expect(tableState(s0)).toMatchObject({
      inTable: true,
      inHeader: false,
      columns: 2,
      bodyRows: 1,
    });
    const s = run(s0, deleteTableCommand);
    expect(grid(s.doc)).toEqual([]);
    expect(tableState(s).inTable).toBe(false);
  });
});
