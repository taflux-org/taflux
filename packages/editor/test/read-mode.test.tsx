import { describe, it, expect, afterEach, vi } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
  within,
  act,
} from "@testing-library/react";
import { TooltipLayer } from "../src/lib/ui/Tooltips.js";
import { Prose, SectionLinkContext } from "../src/panels/Prose.js";
import { App } from "../src/App.js";
import { ancestorsOf } from "../src/panels/NotePanel.js";
import { searchBox } from "./helpers.js";
import type { Adapter } from "../src/lib/adapter.js";
import { withFindSections } from "./support/reference-lists.js";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/**
 * Reading a note (decided 2026-11-09): a note opened from a list or a search
 * shows for reading, nothing in work. A section goes into work by its pen,
 * its heading or «Edit»; «Close» or Escape gives it back to reading. Below
 * the top level a section is indented with a guide line, and the section in
 * work names its place. Since 2026-11-11 a review opens for reading too, with
 * the entry as an open review block (it opened in work before).
 */

// Trust is derived by the server since taflux-okf/1 and sent next to the
// state (it was `state.trust` before).
const dv = (trust: string) => ({
  trust,
  okf: trust === "confirmed" ? "human-reviewed" : "unverified",
  hash: "sha256:0",
});
const st = (_trust: string) => ({
  validity: "current",
  curation: "human_only",
  classification: "internal",
  type: "policy",
});
const NOTE = {
  file: "bundles/acme/spesen.md",
  frontmatter: { title: "Spesen" },
  sections: [
    {
      id: "sec-aa0001",
      title: "Spesen",
      depth: 1,
      body: "Eins.",
      state: st("confirmed"),
      derived: dv("confirmed"),
    },
    {
      id: "sec-aa0002",
      title: "Reisen",
      depth: 2,
      body: "Pauschale.",
      state: st("confirmed"),
      derived: dv("confirmed"),
    },
    {
      id: "sec-aa0003",
      title: "Bahn",
      depth: 3,
      body: "Halbtax.",
      state: st("unconfirmed"),
      derived: dv("unconfirmed"),
    },
    {
      id: "sec-aa0004",
      title: "Essen",
      depth: 2,
      body: "Pauschale je Tag.",
      state: st("confirmed"),
      derived: dv("confirmed"),
    },
  ],
};

const adapter: Adapter = {
  callTool: async (name) => {
    const ok = (structuredContent: Record<string, unknown>) => ({
      content: [],
      structuredContent,
    });
    switch (name) {
      case "list_notes":
        return ok({ notes: [{ file: NOTE.file, title: "Spesen" }] });
      case "read_note":
        return ok(NOTE as never);
      case "list_review_queue":
        return ok({
          items: [
            {
              file: NOTE.file,
              section_id: "sec-aa0003",
              title: "Bahn",
              validity: "current",
              trust: "unconfirmed",
              reason: "never",
              reason_code: "never",
            },
          ],
          withheld_imports: 0,
          inbox: [],
        });
      case "list_quarantine":
        return ok({ items: [] });
      case "list_relations":
        return ok({ relations: [], pending: [] });
      default:
        return ok({});
    }
  },
};

async function openFrom(list: RegExp, title: string): Promise<void> {
  render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
  await screen.findByTestId("inbox-line");
  fireEvent.click(screen.getByRole("button", { name: list }));
  fireEvent.keyDown(searchBox(), { key: "Enter" });
  fireEvent.click(await screen.findByText(title, { selector: "h4" }));
  await screen.findByText("Spesen", { selector: "h1" });
}

const card = (id: string) =>
  document.querySelector<HTMLElement>(`#sec-card-${id}`)!;
const inWork = () => document.querySelector(".nsec.focus");

describe("reading a note", () => {
  it("opened from the list, nothing is in work", async () => {
    await openFrom(/^All notes/, "Reisen");
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-aa0002"));
    expect(inWork()).toBeNull();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });

  it("the pen takes a section into work, with its place in the note", async () => {
    await openFrom(/^All notes/, "Reisen");
    fireEvent.click(
      within(card("sec-aa0003")).getByRole("button", {
        name: "Take this section into work",
      }),
    );
    await waitFor(() =>
      expect(card("sec-aa0003").className).toContain("focus"),
    );
    const trail = screen.getByLabelText("Place in the note");
    expect(trail.textContent).toBe("Spesen › Reisen ›");
  });

  it("«Close» gives it back to reading", async () => {
    await openFrom(/^All notes/, "Reisen");
    fireEvent.click(
      within(card("sec-aa0002")).getByRole("button", {
        name: "Take this section into work",
      }),
    );
    await waitFor(() => expect(inWork()).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(inWork()).toBeNull());
  });

  it("Escape gives it back to reading", async () => {
    await openFrom(/^All notes/, "Reisen");
    fireEvent.click(
      within(card("sec-aa0004")).getByRole("button", {
        name: "Take this section into work",
      }),
    );
    await waitFor(() => expect(inWork()).not.toBeNull());
    fireEvent.keyDown(inWork()!, { key: "Escape" });
    await waitFor(() => expect(inWork()).toBeNull());
  });

  // Until 2026-11-11: «opened from the review list, the section is in work,
  // without «Close»». A review run now opens its entry for reading, as an
  // open review block, so the page reads the same from every list
  // (docs/uebergabe/2026-11-09.md#tfx-fb460ad); work is one click away, «Edit».
  it("opened from the review list, the section is read, as an open review block", async () => {
    await openFrom(/^To review/, "Bahn");
    await waitFor(() =>
      expect(card("sec-aa0003").className).toContain("rblock"),
    );
    expect(inWork()).toBeNull();
    expect(
      within(card("sec-aa0003")).getByRole("button", {
        name: "Confirm and continue",
      }),
    ).toBeTruthy();
    fireEvent.click(
      within(card("sec-aa0003")).getByRole("button", { name: "Edit" }),
    );
    await waitFor(() =>
      expect(card("sec-aa0003").className).toContain("focus"),
    );
    // In work from a run, «Close» gives it back to reading as anywhere.
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
  });

  // Until 2026-11-13: «below the top level, sections are indented with a
  // guide line» (decided 2026-11-09). Reverted at the user's request: the
  // lines read as one more frame beside the review block's stripe, and the
  // heading sizes already say the level. Asserted the other way round, so a
  // well-meant «show the hierarchy» does not bring it back unnoticed.
  it("sections are not indented by level and carry no guide line", async () => {
    await openFrom(/^All notes/, "Reisen");
    const wrap = (id: string) => card(id).closest(".sec-wrap")!;
    for (const id of ["sec-aa0001", "sec-aa0002", "sec-aa0003"]) {
      expect(wrap(id).className).toBe("sec-wrap");
      expect((wrap(id) as HTMLElement).style.getPropertyValue("--indent")).toBe(
        "",
      );
    }
    // The level still shows, by the heading's size class.
    expect(within(card("sec-aa0003")).getByRole("heading").className).toMatch(
      /lvl-3/,
    );
  });
});

describe("levels of a note", () => {
  const s = (depth: number, title = "x") => ({ depth, title });

  it("names the parents of a section, outermost first, without the title", () => {
    const secs = [s(1, "A"), s(2, "B"), s(3, "C"), s(4, "D"), s(2, "E")];
    expect(ancestorsOf(secs, 3)).toEqual(["B", "C"]);
    expect(ancestorsOf(secs, 1)).toEqual([]);
    expect(ancestorsOf(secs, 4)).toEqual([]);
  });
});

describe("waiting sections in the reading view (2026-11-09)", () => {
  // Until 2026-11-11: «a section waiting for review has «Review» beside its
  // pen; it takes it into work» — three steps to «Confirm» (Review, scroll
  // down, Confirm). Now the waiting section stands open as a review block
  // with «Confirm» right there; «Review» is gone (decided 2026-11-09).
  it("a waiting section is an open review block with «Confirm» and «Edit»; no «Review» beside the pen", async () => {
    await openFrom(/^All notes/, "Reisen");
    // «Bahn» waits for review, «Reisen» does not.
    expect(card("sec-aa0003").className).toContain("rblock");
    expect(card("sec-aa0002").className).not.toContain("rblock");
    expect(screen.queryByRole("button", { name: "Review" })).toBeNull();
    expect(
      within(card("sec-aa0002")).queryByRole("button", { name: "Confirm" }),
    ).toBeNull();
    const confirm = within(card("sec-aa0003")).getByRole("button", {
      name: "Confirm",
    });
    await waitFor(() => expect(confirm).toHaveProperty("disabled", false));
    expect(inWork()).toBeNull();
  });

  it("the outline marks a waiting section with an icon, and says what it means below", async () => {
    await openFrom(/^All notes/, "Reisen");
    fireEvent.click(screen.getByRole("button", { name: /^Outline/ }));
    const rows = [...document.querySelectorAll<HTMLElement>(".tocrow")];
    const bahn = rows.find((r) => r.textContent?.includes("Bahn"))!;
    expect(bahn.querySelector(".mark.warn svg")).not.toBeNull();
    expect(bahn.querySelector(".mark.warn")!.getAttribute("data-tip")).toBe(
      "waits for your review",
    );
    expect(document.querySelector(".toc-legend")!.textContent).toContain(
      "waits for your review",
    );
  });
});

describe("tooltips", () => {
  it("show after 500 ms, not before, and go on leaving", async () => {
    vi.useFakeTimers();
    try {
      render(
        <>
          <TooltipLayer />
          <button data-tip="Take this section into work">pen</button>
          <span>beside</span>
        </>,
      );
      fireEvent.pointerOver(screen.getByText("pen"));
      act(() => vi.advanceTimersByTime(450));
      expect(document.querySelector(".tip")).toBeNull();
      act(() => vi.advanceTimersByTime(60));
      expect(document.querySelector(".tip")!.textContent).toBe(
        "Take this section into work",
      );
      fireEvent.pointerOver(screen.getByText("beside"));
      expect(document.querySelector(".tip")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("tooltips from `title` (2026-11-09: all of them)", () => {
  it("take a title over on hover, keep the name, and wait 500 ms", () => {
    vi.useFakeTimers();
    try {
      render(
        <>
          <TooltipLayer />
          <button title="Close the hint">×</button>
          <button title="Bold">
            <svg />
          </button>
        </>,
      );
      const close = screen.getByText("×");
      fireEvent.pointerOver(close);
      // The browser's own tooltip has nothing left to show.
      expect(close.hasAttribute("title")).toBe(false);
      expect(document.querySelector(".tip")).toBeNull();
      act(() => vi.advanceTimersByTime(510));
      expect(document.querySelector(".tip")!.textContent).toBe(
        "Close the hint",
      );
      // A button named only by its title keeps that name.
      const bold = document.querySelectorAll("button")[1]!;
      fireEvent.pointerOver(bold);
      expect(bold.getAttribute("aria-label")).toBe("Bold");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("links to sections in a text being read", () => {
  it("show that section instead of opening a page", () => {
    const go = vi.fn();
    render(
      <SectionLinkContext.Provider value={go}>
        <Prose text="Siehe [Bahnregel](/reisen.md#sec-7eab5e), [alt](bnd_f0a001:sec-85877d) und [Web](https://example.com)." />
      </SectionLinkContext.Provider>,
    );
    fireEvent.click(screen.getByText("Bahnregel"));
    fireEvent.click(screen.getByText("alt"));
    expect(go.mock.calls).toEqual([["sec-7eab5e"], ["sec-85877d"]]);
    // A web link stays one, in a new tab.
    expect(screen.getByText("Web").getAttribute("target")).toBe("_blank");
  });
});
