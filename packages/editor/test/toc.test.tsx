import { describe, it, expect, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
  within,
} from "@testing-library/react";
import { App } from "../src/App.js";
import { searchBox } from "./helpers.js";
import type { Adapter } from "../src/lib/adapter.js";
import { withFindSections } from "./support/reference-lists.js";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/**
 * §4.5, step 6: the table of contents of a note page.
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

/** Searches «pauschale» (two hits in the note) and opens «Reisen». */
async function openNote(): Promise<void> {
  render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
  await screen.findByTestId("inbox-line");
  fireEvent.click(screen.getByRole("button", { name: /^All notes/ }));
  fireEvent.change(searchBox(), { target: { value: "pauschale" } });
  fireEvent.keyDown(searchBox(), { key: "Enter" });
  fireEvent.click(await screen.findByText("Reisen", { selector: "h4" }));
  await waitFor(() => expect(window.location.hash).toBe("#/note/sec-aa0002"));
  // The address points at the note before its page stands: wait for the
  // outline button, or under load a test looks for it on the old page.
  await screen.findByRole("button", { name: /^Outline/ });
}

/** Takes «Reisen» into work with its pen: the note opens for reading. */
async function takeReisen(): Promise<void> {
  const card = document.querySelector("#sec-card-sec-aa0002")!;
  fireEvent.click(
    within(card as HTMLElement).getByRole("button", {
      name: "Take this section into work",
    }),
  );
  // In work only once the guard let it through: wait, so the outline opens
  // on the settled page.
  await waitFor(() =>
    expect(document.querySelector("#sec-card-sec-aa0002.focus")).not.toBeNull(),
  );
  // The pen puts the cursor into the text, a moment later.
  await waitFor(() =>
    expect(
      (document.activeElement as HTMLElement | null)?.isContentEditable ||
        document.activeElement?.getAttribute("contenteditable"),
    ).toBeTruthy(),
  );
}

const tocButton = () => screen.getByRole("button", { name: /^Outline/ });
const toc = () => screen.queryByRole("group", { name: "Outline of this note" });
const rows = () => [...document.querySelectorAll<HTMLButtonElement>(".tocrow")];

describe("§4.5: the table of contents", () => {
  it("is on the note page only", async () => {
    render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
    await screen.findByTestId("inbox-line");
    fireEvent.click(screen.getByRole("button", { name: /^All notes/ }));
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    await screen.findByText("Reisen", { selector: "h4" });
    expect(screen.queryByRole("button", { name: /^Outline/ })).toBeNull();
  });

  // An outline of one entry shows nothing the page does
  // not; there is no button then (and no column on a wide screen).
  it("is not offered for a note of one section", async () => {
    const one = { ...NOTE, sections: NOTE.sections.slice(1, 2) };
    const single: Adapter = {
      callTool: async (name, args) =>
        name === "read_note"
          ? { content: [], structuredContent: one as never }
          : adapter.callTool(name, args),
    };
    render(<App adapter={withFindSections(single)} initialLocale="en-US" />);
    await screen.findByTestId("inbox-line");
    fireEvent.click(screen.getByRole("button", { name: /^All notes/ }));
    fireEvent.change(searchBox(), { target: { value: "pauschale" } });
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    await waitFor(() => expect(document.querySelectorAll(".rlist .rrow h4")).toHaveLength(1));
    fireEvent.click(document.querySelector(".rlist .rrow h4")!);
    await waitFor(() =>
      expect(document.querySelector("#sec-card-sec-aa0002")).not.toBeNull(),
    );
    expect(screen.queryByRole("button", { name: /^Outline/ })).toBeNull();
    expect(document.querySelector(".toc-side")).toBeNull();
  });

  it("lists every heading, indented by level; the focus goes to the section in work", async () => {
    await openNote();
    await takeReisen();
    fireEvent.click(tocButton());
    expect(toc()).not.toBeNull();
    expect(tocButton().getAttribute("aria-expanded")).toBe("true");
    expect(rows().map((r) => r.querySelector(".t")!.textContent)).toEqual([
      "Spesen",
      "Reisen",
      "Bahn",
      "Essen",
    ]);
    const indent = rows().map((r) => parseInt(r.style.paddingLeft, 10));
    expect(indent[0]).toBeLessThan(indent[1]!);
    expect(indent[1]).toBeLessThan(indent[2]!);
    expect(indent[3]).toBe(indent[1]);
    await waitFor(() => expect(document.activeElement).toBe(rows()[1]));
  });

  it("in reading, marks no section in work; the focus goes to the first heading", async () => {
    // A note opened from a hit shows for reading.
    await openNote();
    fireEvent.click(tocButton());
    expect(document.querySelector('.tocrow[aria-current="true"]')).toBeNull();
    expect(rows()[1]!.textContent).not.toContain("in work");
    await waitFor(() => expect(document.activeElement).toBe(rows()[0]));
  });

  it("marks the section in work, an open review and the hits", async () => {
    await openNote();
    await takeReisen();
    fireEvent.click(tocButton());
    const [spesen, reisen, bahn, essen] = rows();
    expect(reisen!.getAttribute("aria-current")).toBe("true");
    expect(reisen!.textContent).toContain("in work");
    expect(bahn!.textContent).toContain("to review");
    expect(reisen!.textContent).toContain("match");
    expect(essen!.textContent).toContain("match");
    // Both halves: unmarked where nothing applies.
    expect(spesen!.querySelectorAll(".tag")).toHaveLength(0);
  });

  it("a click scrolls there and closes; nothing taken into work, no step for Back", async () => {
    await openNote();
    const length = window.history.length;
    await takeReisen();
    fireEvent.click(tocButton());
    fireEvent.click(rows()[3]!);
    expect(toc()).toBeNull();
    expect(document.querySelector("#sec-card-sec-aa0004")!.className).toContain(
      "hitflash",
    );
    expect(document.querySelector("#sec-card-sec-aa0002")!.className).toContain(
      "focus",
    );
    expect(window.location.hash).toBe("#/note/sec-aa0002");
    expect(window.history.length).toBe(length);
  });

  it("Escape closes it and gives the focus back to the button", async () => {
    await openNote();
    await takeReisen();
    tocButton().focus();
    fireEvent.click(tocButton());
    await waitFor(() => expect(document.activeElement).toBe(rows()[1]));
    fireEvent.keyDown(rows()[1]!, { key: "Escape" });
    expect(toc()).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(tocButton()));
  });

  it("a click beside it closes it", async () => {
    await openNote();
    fireEvent.click(tocButton());
    fireEvent.pointerDown(document.body);
    expect(toc()).toBeNull();
  });

  it("↓ moves through the list", async () => {
    await openNote();
    await takeReisen();
    fireEvent.click(tocButton());
    await waitFor(() => expect(document.activeElement).toBe(rows()[1]));
    fireEvent.keyDown(rows()[1]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(rows()[2]);
  });

  it("Alt+I opens and closes it, but not from a text field", async () => {
    await openNote();
    fireEvent.keyDown(document.body, { key: "i", code: "KeyI", altKey: true });
    expect(toc()).not.toBeNull();
    fireEvent.keyDown(document.body, { key: "ˆ", code: "KeyI", altKey: true });
    expect(toc()).toBeNull();
    const field = document.createElement("input");
    document.body.appendChild(field);
    field.focus();
    fireEvent.keyDown(field, { key: "i", code: "KeyI", altKey: true });
    expect(toc()).toBeNull();
    field.remove();
  });
});
