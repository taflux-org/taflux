import { describe, it, expect, afterEach } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useEffect, useRef, type ReactNode, type JSX } from "react";
import {
  anchorAt,
  collapse,
  findAnchor,
  locateAnchor,
  rawIndex,
} from "../src/lib/editor/caretAnchor.js";
import {
  LeaveGuardProvider,
  useLeaveGuard,
  useLeaveGuardState,
} from "../src/lib/leave-guard.js";
import { NotePanel } from "../src/panels/NotePanel.js";
import { fakeAdapter } from "./helpers.js";

afterEach(() => cleanup());

// ---- the click as text --------------------------------------------------------

/**
 * A click in the reading view is carried into the editor as the text around
 * it, not as coordinates (the editor lays text out differently). Measured in
 * Chromium: 57 of 59 words found; by counting characters alone 39 of 59.
 */
describe("finding a click again by the text around it", () => {
  it("collapses whitespace and maps raw to collapsed positions", () => {
    const { text, map } = collapse("a\n\n b c");
    expect(text).toBe("a b c");
    expect(map[4]).toBe(2); // the "b" (raw: a, \n, \n, space, b)
    expect(rawIndex(map, 2)).toBe(4);
    expect(rawIndex(map, 1)).toBe(1); // the run of whitespace starts at 1
  });

  it("finds the context, and among duplicates the one nearest the click", () => {
    const text = "Wort und Wort und Wort";
    // A click before the third «Wort» (index 18), short context only.
    const anchor = { before: "und ", after: "Wort", offset: 18, clientY: 0 };
    expect(findAnchor(text, anchor)).toBe(18);
    // Same context, click counted near the second one.
    expect(findAnchor(text, { ...anchor, offset: 9 })).toBe(9);
  });

  it("shortens the context when the editor's text differs around the click", () => {
    // The reading view showed an image's alt text the editor does not have.
    const reading = "Vorher Bild alt nachher Text";
    const anchor = anchorAt(reading, reading.indexOf("nachher"), 0);
    const editor = "Vorher  nachher Text";
    expect(findAnchor(editor, anchor)).toBe(editor.indexOf("nachher"));
  });

  it("a soft line break and a space are the same", () => {
    const reading = collapse("Zeile eins\nZeile zwei").text;
    const anchor = anchorAt(reading, reading.indexOf("zwei"), 0);
    expect(findAnchor("Zeile eins Zeile zwei", anchor)).toBe(17);
  });

  it("not found at all: -1, and the DOM point falls back to the counted position", () => {
    const anchor = { before: "xyz", after: "qqq", offset: 3, clientY: 0 };
    expect(findAnchor("abcdef", anchor)).toBe(-1);
    const host = document.createElement("div");
    host.innerHTML = "<p>abc</p><p>def</p>";
    const at = locateAnchor(host, anchor);
    expect(at?.node.data).toBe("abc");
    expect(at?.offset).toBe(3);
  });

  it("locates the DOM point across text nodes", () => {
    const host = document.createElement("div");
    host.innerHTML = "<p>Erster <strong>fetter</strong> Absatz</p>";
    const text = collapse(host.textContent ?? "").text;
    const at = locateAnchor(host, anchorAt(text, text.indexOf("Absatz"), 0));
    expect(at?.node.data).toBe(" Absatz");
    expect(at?.offset).toBe(1);
  });
});

// ---- the floating button ---------------------------------------------------------

const section = (id: string, title: string, body: string) => ({
  id,
  title,
  depth: 2,
  body,
  state: {
    id: id,
    validity: "current",
    curation: "human_only",
    classification: "internal",
  },
  derived: { trust: "unconfirmed", okf: "unverified", hash: "sha256:0" },
});

const NOTE = {
  file: "a.md",
  frontmatter: {},
  sections: [
    section("sec-aaa111", "Erster", "Erster Text."),
    section(
      "sec-bbb222",
      "Zweiter",
      "Zweiter Text mit einem [Link](https://example.org) darin.",
    ),
  ],
};

function renderNote(wrap?: (children: ReactNode) => ReactNode) {
  const { adapter } = fakeAdapter(() => ({ structuredContent: {} }));
  const focused: string[] = [];
  const panel = (
    <NotePanel
      adapter={adapter}
      note={NOTE as never}
      activeSectionId="sec-aaa111"
      onSectionFocus={(id) => focused.push(id)}
      onMutated={() => {}}
      onToast={() => {}}
    />
  );
  render(<>{wrap ? wrap(panel) : panel}</>);
  return { focused };
}

const restingText = () => screen.getByText(/Zweiter Text mit einem/);
const floatButton = () => screen.queryByRole("button", { name: "Edit" });

describe("a click in a resting text shows «Edit», nothing more", () => {
  it("shows the button and does not take the section", () => {
    const { focused } = renderNote();
    fireEvent.click(restingText());
    expect(floatButton()).not.toBeNull();
    expect(focused).toEqual([]);
  });

  it("the button takes the section", () => {
    const { focused } = renderNote();
    fireEvent.click(restingText());
    fireEvent.click(floatButton()!);
    expect(focused).toEqual(["sec-bbb222"]);
    expect(floatButton()).toBeNull();
  });

  it("leaves links alone", () => {
    renderNote();
    fireEvent.click(screen.getByRole("link", { name: "Link" }));
    expect(floatButton()).toBeNull();
  });

  it("a double click selects a word, it does not offer editing", () => {
    renderNote();
    fireEvent.click(restingText(), { detail: 1 });
    fireEvent.click(restingText(), { detail: 2 });
    expect(floatButton()).toBeNull();
  });

  it("a drag is selecting, not a click", () => {
    renderNote();
    fireEvent.mouseDown(restingText(), { clientX: 10, clientY: 10 });
    fireEvent.click(restingText(), { clientX: 40, clientY: 10 });
    expect(floatButton()).toBeNull();
  });

  it("does not appear while text is selected", () => {
    renderNote();
    const range = document.createRange();
    range.selectNodeContents(restingText());
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    fireEvent.click(restingText());
    expect(floatButton()).toBeNull();
    document.getSelection()!.removeAllRanges();
  });

  it("goes on Escape and on a press elsewhere", () => {
    renderNote();
    fireEvent.click(restingText());
    fireEvent.keyDown(document, { key: "Escape" });
    expect(floatButton()).toBeNull();

    fireEvent.click(restingText());
    fireEvent.pointerDown(document.body);
    expect(floatButton()).toBeNull();
  });

  it("the heading and the pen still take the section directly", () => {
    const { focused } = renderNote();
    fireEvent.click(screen.getByText("Zweiter"));
    expect(focused).toEqual(["sec-bbb222"]);
  });
});

/** Registers unsaved text for the section in work, as SectionWork does. */
function Dirty(): null {
  const { register } = useLeaveGuard();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    register({
      sectionId: "sec-aaa111",
      title: "Erster",
      save: async () => true,
      discard: () => {},
      reveal: () => {},
    });
  }, [register]);
  return null;
}

function WithGuard(props: { children: ReactNode }): JSX.Element {
  const guard = useLeaveGuardState();
  return (
    <LeaveGuardProvider value={guard}>
      <Dirty />
      {props.children}
    </LeaveGuardProvider>
  );
}

describe("«Edit» goes through the leave guard", () => {
  it("with unsaved text elsewhere it asks first", async () => {
    const { focused } = renderNote((panel) => <WithGuard>{panel}</WithGuard>);
    fireEvent.click(restingText());
    await act(async () => {
      fireEvent.click(floatButton()!);
    });
    await screen.findByRole("alertdialog", {
      name: "Unsaved changes in “Erster”",
    });
    expect(focused).toEqual([]);
    fireEvent.click(screen.getByText("Discard"));
    await waitFor(() => expect(focused).toEqual(["sec-bbb222"]));
  });
});
