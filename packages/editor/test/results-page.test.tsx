import { describe, it, expect, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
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
 * The results page (milestone 4d, step 2; entwurf-seitenmodell.md §5, §7):
 * the list alone over the whole width, its empty states, its window title and
 * the focus when one arrives there.
 */

// Trust is derived by the server since taflux-okf/1 and sent next to the
// state (it was `state.trust` before).
const derived = (trust: string) => ({
  trust,
  okf: trust === "confirmed" ? "human-reviewed" : "unverified",
  hash: "sha256:0",
});
const state = (_trust: string) => ({
  validity: "current",
  curation: "human_only",
  classification: "internal",
  type: "policy",
});

const NOTES = [
  {
    file: "bundles/acme/finanzen/spesen.md",
    frontmatter: { title: "Spesenreglement" },
    sections: [
      {
        id: "sec-aa0001",
        title: "Spesenreglement",
        depth: 1,
        body: "Gilt für alle.",
        state: state("confirmed"),
        derived: derived("confirmed"),
      },
      {
        id: "sec-aa0002",
        title: "Kilometerpauschale",
        depth: 2,
        body: "0,70 CHF.",
        state: state("unconfirmed"),
        derived: derived("unconfirmed"),
      },
    ],
  },
];

/** `review`: what waits for review; empty means the stack is done. */
function adapterWith(
  review: { file: string; section_id: string; title: string }[],
): Adapter {
  return {
    callTool: async (name, args) => {
      const ok = (structuredContent: Record<string, unknown>) => ({
        content: [],
        structuredContent,
      });
      switch (name) {
        case "list_notes":
          return ok({
            notes: NOTES.map((n) => ({
              file: n.file,
              title: n.frontmatter.title,
            })),
          });
        case "read_note":
          return ok(NOTES.find((n) => n.file === args["file"])! as never);
        case "list_review_queue":
          return ok({
            items: review.map((r) => ({
              ...r,
              validity: "current",
              trust: "unconfirmed",
              reason: "never",
              reason_code: "never",
            })),
            withheld_imports: 0,
            inbox: [],
          });
        case "list_quarantine":
          return ok({ items: [] });
        default:
          return ok({});
      }
    },
  };
}

const WAITING = [
  {
    file: NOTES[0]!.file,
    section_id: "sec-aa0002",
    title: "Kilometerpauschale",
  },
];

async function toResults(
  adapter: Adapter,
  view: string,
  q = "",
): Promise<void> {
  render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
  await screen.findByTestId("inbox-line");
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${view}`) }));
  if (q) fireEvent.change(searchBox(), { target: { value: q } });
  fireEvent.keyDown(searchBox(), { key: "Enter" });
  await waitFor(() => expect(window.location.hash).toMatch(/^#\/list\//));
}

describe("the results page is the list alone", () => {
  it("over the whole width: no detail pane beside it", async () => {
    await toResults(adapterWith(WAITING), "All notes");
    await waitFor(() =>
      expect(document.querySelectorAll(".rrow").length).toBe(2),
    );
    expect(document.querySelector(".workbody.results")).not.toBeNull();
    // Both halves: the list is there, and nothing sits beside it.
    expect(document.querySelector(".workbody .detail")).toBeNull();
  });

  it("a hit leaves it: the note opens on a page of its own", async () => {
    await toResults(adapterWith(WAITING), "All notes");
    fireEvent.click(
      await screen.findByText("Kilometerpauschale", { selector: "h4" }),
    );
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-aa0002"));
    expect(document.querySelector(".workbody.results")).toBeNull();
  });
});

describe("its empty states tell the two causes apart", () => {
  it("a done stack reads as done, with a way to all notes; no empty list", async () => {
    await toResults(adapterWith([]), "To review");
    const empty = await screen.findByTestId("results-empty");
    expect(empty.textContent).toContain("Nothing left in the review stack.");
    expect(
      screen.getByRole("button", { name: "Search all notes" }),
    ).toBeTruthy();
    expect(document.querySelector(".rlist")).toBeNull();
  });

  it("a narrowing that hides everything says so, and clearing it brings the list back", async () => {
    await toResults(adapterWith(WAITING), "All notes", "zzzzzz");
    const empty = await screen.findByTestId("results-empty");
    expect(empty.textContent).toContain("No section in “All notes” matches");
    // Not worded as a done stack.
    expect(empty.textContent).not.toContain("Nothing left");
    fireEvent.click(
      screen.getByRole("button", { name: "Clear the narrowing" }),
    );
    await waitFor(() =>
      expect(document.querySelectorAll(".rrow").length).toBe(2),
    );
    expect(screen.queryByTestId("results-empty")).toBeNull();
  });

  it("«Search all notes» is a step Back returns from", async () => {
    await toResults(adapterWith([]), "To review");
    const before = window.history.length;
    fireEvent.click(
      await screen.findByRole("button", { name: "Search all notes" }),
    );
    await waitFor(() => expect(window.location.hash).toBe("#/list/all"));
    expect(window.history.length).toBe(before + 1);
  });
});

describe("§7: window title and focus", () => {
  it("the title names the page and the view, never the search text", async () => {
    await toResults(adapterWith(WAITING), "All notes", "kündigung");
    await waitFor(() =>
      expect(document.title).toBe("All notes — Results — taflux"),
    );
    expect(document.title.toLowerCase()).not.toContain("kündigung");
  });

  it("arriving on the results page puts the focus on its heading", async () => {
    await toResults(adapterWith(WAITING), "All notes");
    const heading = await screen.findByRole("heading", {
      name: "Results in “All notes”",
    });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it("typing on the results page keeps the focus in the search field", async () => {
    await toResults(adapterWith(WAITING), "All notes");
    await waitFor(() => expect(document.querySelectorAll(".rrow").length).toBeGreaterThan(1));
    const before = document.querySelectorAll(".rrow").length;
    searchBox().focus();
    fireEvent.change(searchBox(), { target: { value: "kilo" } });
    // The panel shows the hit; the list stays as it was, blurred
    // (docs/entwurf/suche-nach-bedeutung-im-editor.md#tfx-341cf45).
    await waitFor(() => expect(document.querySelectorAll("[data-hit]").length).toBe(1));
    expect(document.querySelector(".rlist.waiting")).not.toBeNull();
    expect(document.querySelectorAll(".rrow").length).toBe(before);
    expect(document.activeElement).toBe(searchBox());
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    await waitFor(() => expect(document.querySelectorAll(".rrow").length).toBe(1));
    expect(document.querySelector(".rlist.waiting")).toBeNull();
  });

  it("the start page has the plain title", async () => {
    render(<App adapter={withFindSections(adapterWith([]))} initialLocale="en-US" />);
    await screen.findByTestId("inbox-line");
    expect(document.title).toBe("taflux");
  });
});
