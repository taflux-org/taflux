import { describe, it, expect } from "vitest";
import { Schema } from "@milkdown/prose/model";
import { EditorState, TextSelection } from "@milkdown/prose/state";
import {
  linkAt,
  removeLinkCommand,
  setLinkHrefCommand,
  type Command,
} from "../src/lib/editor/commands.js";

/**
 * Links in the section text (2026-11-09): the editor showed a link as text
 * only, so it could be neither changed nor taken out. The commands behind
 * the link bar, on a schema with Milkdown's mark names.
 */
const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*" },
    text: { group: "inline" },
  },
  marks: {
    strong: {},
    link: { attrs: { href: {}, title: { default: null } }, inclusive: false },
  },
});

const link = (href: string) => schema.marks.link!.create({ href });
// «Siehe Bahnregel heute.» with «Bahnregel» linked; «regel» also bold.
const doc = schema.node("doc", null, [
  schema.node("paragraph", null, [
    schema.text("Siehe "),
    schema.text("Bahn", [link("bnd_f0a001:sec-85877d")]),
    schema.text("regel", [
      link("bnd_f0a001:sec-85877d"),
      schema.marks.strong!.create(),
    ]),
    schema.text(" heute."),
  ]),
]);

const at = (pos: number, to = pos): EditorState => {
  const s = EditorState.create({ doc });
  return s.apply(s.tr.setSelection(TextSelection.create(s.doc, pos, to)));
};
const apply = (state: EditorState, command: Command): EditorState => {
  let next = state;
  command(state, (tr) => {
    next = state.apply(tr);
  });
  return next;
};
const text = (s: EditorState) => s.doc.textContent;
const hrefs = (s: EditorState): string[] => {
  const out: string[] = [];
  s.doc.descendants((n) => {
    const m = n.marks.find((x) => x.type.name === "link");
    if (m) out.push(`${n.text}→${m.attrs["href"]}`);
  });
  return out;
};

describe("links in the text", () => {
  // Paragraph content starts at 1: «Siehe » is 1..7, «Bahnregel» 7..16.
  it("finds the whole link around the cursor, across a bold part", () => {
    expect(linkAt(at(9))).toEqual({
      from: 7,
      to: 16,
      href: "bnd_f0a001:sec-85877d",
    });
    // Right at the end of the link, too.
    expect(linkAt(at(16))?.from).toBe(7);
  });

  it("finds nothing outside a link", () => {
    expect(linkAt(at(3))).toBeNull();
    expect(linkAt(at(19))).toBeNull();
    // A selection reaching out of the link is not «in» it.
    expect(linkAt(at(5, 10))).toBeNull();
  });

  it("removing the link keeps the text and the bold", () => {
    const next = apply(at(9), removeLinkCommand);
    expect(text(next)).toBe("Siehe Bahnregel heute.");
    expect(hrefs(next)).toEqual([]);
    let bold = "";
    next.doc.descendants((n) => {
      if (n.marks.some((m) => m.type.name === "strong")) bold += n.text;
    });
    expect(bold).toBe("regel");
  });

  it("points the whole link at a new target; an empty one removes it", () => {
    const next = apply(at(9), setLinkHrefCommand("/reisen.md#sec-85877d"));
    expect(hrefs(next)).toEqual([
      "Bahn→/reisen.md#sec-85877d",
      "regel→/reisen.md#sec-85877d",
    ]);
    expect(hrefs(apply(at(9), setLinkHrefCommand("  ")))).toEqual([]);
  });
});
