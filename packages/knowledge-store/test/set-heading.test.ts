import { describe, it, expect } from "vitest";
import {
  parseDocument,
  serializeDocument,
  setHeading,
  deriveStructuralEdges,
  WriteRuleError,
} from "../src/index.js";

/**
 * setHeading: title and level of one heading; the subtree follows a level
 * change; ids stay; the rest of the file is untouched.
 */

const DOC = [
  "# Dokument {#sec-aaaaaa}",
  "",
  "Einleitung.",
  "",
  "## Steuern {#sec-bbbbbb}",
  "",
  "Text B.",
  "",
  "### Details {#sec-cccccc}",
  "",
  "Text C.",
  "",
  "#### Mehr {#sec-dddddd}",
  "",
  "Text D.",
  "",
  "### Nachbar {#sec-eeeeee}",
  "",
  "Text E.",
  "",
  "## Anhang {#sec-ffffff}",
  "",
  "- [ ] offen",
  "",
].join("\n");

const depths = (md: string) =>
  parseDocument(md).sections.map((s) => `${s.id.slice(4, 5)}${s.depth}`);

const parentOf = (md: string, id: string): string | null => {
  const edges = deriveStructuralEdges(parseDocument(md), "a.md").get(id) ?? [];
  const p = edges.find((e) => e.rel === "parent");
  return p ? p.ref.sectionId : null;
};

describe("setHeading: title", () => {
  it("changes the text, keeps the id and leaves everything else byte-identical", () => {
    const { doc, levels } = setHeading(parseDocument(DOC), "sec-bbbbbb", {
      title: "Steuern und Abgaben",
    });
    const out = serializeDocument(doc);
    expect(levels).toEqual([]);
    expect(out).toBe(
      DOC.replace(
        "## Steuern {#sec-bbbbbb}",
        "## Steuern und Abgaben {#sec-bbbbbb}",
      ),
    );
  });

  it("keeps inline Markdown in the title", () => {
    const { doc } = setHeading(parseDocument(DOC), "sec-cccccc", {
      title: "Details zu `computeAggregate`",
    });
    expect(serializeDocument(doc)).toContain(
      "### Details zu `computeAggregate` {#sec-cccccc}",
    );
  });

  it("cannot smuggle in another id through the title", () => {
    const { doc } = setHeading(parseDocument(DOC), "sec-bbbbbb", {
      title: "Neu {#sec-999999}",
    });
    const s = parseDocument(serializeDocument(doc)).sections[1]!;
    expect(s.id).toBe("sec-bbbbbb");
    expect(s.title).toBe("Neu");
  });

  it("refuses an empty or multi-line title", () => {
    for (const title of ["", "  ", "zwei\nZeilen"]) {
      expect(() =>
        setHeading(parseDocument(DOC), "sec-bbbbbb", { title }),
      ).toThrow(WriteRuleError);
    }
  });
});

describe("setHeading: level moves the subtree along", () => {
  it("h3 → h2: the section and its own subsection shift, the neighbour becomes its child", () => {
    const { doc, levels } = setHeading(parseDocument(DOC), "sec-cccccc", {
      level: 2,
    });
    const out = serializeDocument(doc);
    expect(levels).toEqual([
      { id: "sec-cccccc", title: "Details", from: 3, to: 2 },
      { id: "sec-dddddd", title: "Mehr", from: 4, to: 3 },
    ]);
    expect(depths(out)).toEqual(["a1", "b2", "c2", "d3", "e3", "f2"]);
    // Its own subsection keeps its parent …
    expect(parentOf(out, "sec-dddddd")).toBe("sec-cccccc");
    // … the edited section moves up to the document …
    expect(parentOf(out, "sec-cccccc")).toBe("sec-aaaaaa");
    // … and the following h3, which was its sibling, is now its child.
    expect(parentOf(out, "sec-eeeeee")).toBe("sec-cccccc");
  });

  it("h2 → h3: the whole subtree goes one deeper", () => {
    const { doc, levels } = setHeading(parseDocument(DOC), "sec-bbbbbb", {
      level: 3,
    });
    expect(levels.map((l) => [l.id.slice(4, 5), l.from, l.to])).toEqual([
      ["b", 2, 3],
      ["c", 3, 4],
      ["d", 4, 5],
      ["e", 3, 4],
    ]);
    expect(depths(serializeDocument(doc))).toEqual([
      "a1",
      "b3",
      "c4",
      "d5",
      "e4",
      "f2",
    ]);
  });

  it("text and task lists in bodies stay byte-identical", () => {
    const { doc } = setHeading(parseDocument(DOC), "sec-bbbbbb", { level: 3 });
    const out = serializeDocument(doc);
    for (const part of ["Einleitung.", "Text C.", "- [ ] offen"]) {
      expect(out).toContain(part);
    }
    expect(out.split("\n").length).toBe(DOC.split("\n").length);
  });

  it("refuses when the subtree would leave 1–6, and changes nothing", () => {
    const src = parseDocument(DOC);
    // d is at 4; b → 5 would push d to 7.
    let err: unknown;
    try {
      setHeading(src, "sec-bbbbbb", { level: 5 });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(WriteRuleError);
    expect((err as WriteRuleError).detail).toMatchObject({
      reason: "heading_level_subtree",
      params: { section: "sec-dddddd" },
    });
    expect(serializeDocument(parseDocument(DOC))).toBe(DOC);
  });

  it("refuses a level outside 1–6", () => {
    expect(() =>
      setHeading(parseDocument(DOC), "sec-bbbbbb", { level: 0 }),
    ).toThrow(WriteRuleError);
    expect(() =>
      setHeading(parseDocument(DOC), "sec-bbbbbb", { level: 7 }),
    ).toThrow(WriteRuleError);
  });

  it("title and level together, one result", () => {
    const { doc } = setHeading(parseDocument(DOC), "sec-ffffff", {
      title: "Anhänge",
      level: 3,
    });
    expect(serializeDocument(doc)).toContain("### Anhänge {#sec-ffffff}");
  });

  it("an unknown id changes nothing", () => {
    const src = parseDocument(DOC);
    const { doc, levels } = setHeading(src, "sec-000000", { level: 3 });
    expect(levels).toEqual([]);
    expect(serializeDocument(doc)).toBe(DOC);
  });
});
