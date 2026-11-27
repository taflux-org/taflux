import { describe, it, expect, afterEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  within,
  fireEvent,
} from "@testing-library/react";
import { Prose } from "../src/panels/Prose.js";

afterEach(() => cleanup());

/**
 * The resting view speaks the same GFM as the editor and the store. The
 * body below is the kind of text that showed up as pipes and brackets.
 */

const TODO = [
  "Mechanismen, die **wirkungslos** sind.",
  "",
  "- [ ] `network`-Spalte greift über einer leeren Menge.",
  "- [x] `assertProfileInvariants` ist erledigt.",
  "- gewöhnlicher Punkt",
].join("\n");

const TABLE = [
  "jede in ihre eigene sichere Richtung:",
  "",
  "| Stelle | Was zusammengelegt wird | Vorsichtig heisst hier |",
  "| --- | :---: | ---: |",
  "| `rollUpForExport` | die Abschnitte einer Datei | das **schwächste** Glied |",
  "| `computeAggregate` | Abschnitts-Zustände | `draft` |",
].join("\n");

describe("GFM in the resting view", () => {
  it("renders task items as checkboxes, display only", () => {
    render(<Prose text={TODO} />);
    const boxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
    expect(boxes).toHaveLength(2);
    expect(boxes.map((b) => b.checked)).toEqual([false, true]);
    // Ticking is an edit and happens in the editor, not here.
    expect(boxes.every((b) => b.getAttribute("aria-readonly") === "true")).toBe(
      true,
    );
    fireEvent.click(boxes[0]!);
    expect(boxes[0]!.checked).toBe(false);
    // No literal brackets left over.
    expect(document.body.textContent).not.toContain("[ ]");
    expect(document.body.textContent).not.toContain("[x]");
    expect(screen.getByText("network").tagName).toBe("CODE");
    // An ordinary item in the same list keeps no checkbox.
    const plain = screen.getByText("gewöhnlicher Punkt").closest("li")!;
    expect(within(plain).queryByRole("checkbox")).toBeNull();
  });

  it("renders a table with header, cells, inline marks and alignment", () => {
    render(<Prose text={TABLE} />);
    const table = screen.getByRole("table");
    const headers = within(table).getAllByRole("columnheader");
    expect(headers.map((h) => h.textContent)).toEqual([
      "Stelle",
      "Was zusammengelegt wird",
      "Vorsichtig heisst hier",
    ]);
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(within(table).getByText("rollUpForExport").tagName).toBe("CODE");
    expect(within(table).getByText("schwächste").tagName).toBe("STRONG");
    expect(headers[1]!.style.textAlign).toBe("center");
    expect(headers[2]!.style.textAlign).toBe("right");
    expect(document.body.textContent).not.toContain("| ---");
  });

  it("keeps the old basics: paragraphs, lists, code, emphasis", () => {
    render(
      <Prose
        text={
          "Absatz *kursiv* und _auch_.\n\n1. eins\n2. zwei\n\n```\nx = 1\n```"
        }
      />,
    );
    expect(screen.getByText("kursiv").tagName).toBe("EM");
    expect(screen.getByText("auch").tagName).toBe("EM");
    expect(document.querySelectorAll("ol > li")).toHaveLength(2);
    expect(document.querySelector("pre.prose-code")!.textContent).toBe("x = 1");
  });

  it("never loads an image, shows its alt text instead", () => {
    render(<Prose text={"![Diagramm](https://example.org/x.png)"} />);
    expect(document.querySelector("img")).toBeNull();
    expect(document.body.textContent).toContain("[Diagramm]");
  });

  it("keeps raw HTML as text, also as a block", () => {
    render(<Prose text={'<div onclick="x()">roh</div>'} />);
    expect(document.querySelector("div[onclick]")).toBeNull();
    expect(document.body.textContent).toContain('<div onclick="x()">roh</div>');
  });

  it("a script link keeps its label but is no link", () => {
    render(<Prose text={"[böse](javascript:alert(1))"} />);
    expect(document.querySelector("a")).toBeNull();
    expect(document.body.textContent).toContain("böse");
  });

  it("shows strikethrough and quotes", () => {
    render(<Prose text={"~~alt~~ neu\n\n> zitiert"} />);
    expect(screen.getByText("alt").tagName).toBe("DEL");
    expect(document.querySelector("blockquote")!.textContent).toBe("zitiert");
  });
});
