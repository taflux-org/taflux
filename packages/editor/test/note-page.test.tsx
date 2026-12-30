import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/App.js";
import type { Adapter } from "../src/lib/adapter.js";
import { searchBox } from "./helpers.js";
import { withFindSections } from "./support/reference-lists.js";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/**
 * The note page (milestone 4d, step 3; entwurf-seitenmodell.md §4.1, §4.6):
 * the note alone, without the list beside it and without the search above
 * it, and a link back named after where one came from.
 */

// Trust is derived by the server since taflux-okf/1 and sent next to the
// state (it was `state.trust` before).
const derived = {
  trust: "unconfirmed",
  okf: "unverified",
  hash: "sha256:0",
};
const state = {
  validity: "current",
  curation: "human_only",
  classification: "internal",
  type: "policy",
};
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
        state,
        derived,
      },
      {
        id: "sec-aa0002",
        title: "Kilometerpauschale",
        depth: 2,
        body: "0,70 CHF.",
        state,
        derived,
      },
    ],
  },
  {
    file: "bundles/acme/personal/kuendigung.md",
    frontmatter: { title: "Kündigung Müller" },
    sections: [
      {
        id: "sec-bb0001",
        title: "Kündigung Müller",
        depth: 1,
        body: "Vertraulich.",
        state,
        derived,
      },
    ],
  },
];

const adapter: Adapter = {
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
        return ok(NOTES.find((n) => n.file === args.file)! as never);
      case "list_review_queue":
        return ok({
          items: [
            {
              file: NOTES[0]!.file,
              section_id: "sec-aa0002",
              title: "Kilometerpauschale",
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

async function openFromResults(view: string, q: string, hit: string): Promise<void> {
  render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
  await screen.findByTestId("inbox-line");
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${view}`) }));
  fireEvent.change(searchBox(), { target: { value: q } });
  fireEvent.keyDown(searchBox(), { key: "Enter" });
  fireEvent.click(await screen.findByText(hit, { selector: "h4" }));
  await waitFor(() => expect(window.location.hash).toMatch(/^#\/note\//));
  // The note page comes with the note (note_context), a moment after the
  // address; the note's review entries come with it too (Schritt 10).
  await screen.findByRole("navigation", { name: "Back" });
}

/**
 * A search with exactly one hit, sent with Enter, then its one row opened.
 * Enter alone does not open it
 * (docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-341cf45).
 */
async function searchOpensNote(view: string, q: string): Promise<void> {
  render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
  await screen.findByTestId("inbox-line");
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${view}`) }));
  fireEvent.change(searchBox(), { target: { value: q } });
  fireEvent.keyDown(searchBox(), { key: "Enter" });
  // Not while the search is on its way: the rows of the view before still
  // stand there then, out of reach for a person (`inert`), which jsdom does
  // not know.
  await waitFor(() => expect(document.querySelectorAll(".rlist:not(.waiting) .rrow h4")).toHaveLength(1));
  fireEvent.click(document.querySelector(".rlist .rrow h4")!);
  await waitFor(() => expect(window.location.hash).toMatch(/^#\/note\//));
  // The note page comes with the note (note_context), a moment after the
  // address; the note's review entries come with it too (Schritt 10).
  await screen.findByRole("navigation", { name: "Back" });
}

const backLink = () => screen.getByRole("navigation", { name: "Back" }).querySelector("button")!;

describe("the note page is the note alone (§4.6)", () => {
  it("no list beside it, no search and no view switch above it", async () => {
    await searchOpensNote("All notes", "kilo");
    await screen.findByText("Spesenreglement", { selector: "h1" });
    // Both halves: the note is there, and the list and search are not.
    expect(document.querySelector(".workbody.page .detail")).not.toBeNull();
    expect(document.querySelector(".rlist")).toBeNull();
    expect(document.querySelector('.sbox input[role="combobox"]')).toBeNull();
    expect(document.querySelector(".viewlinks")).toBeNull();
    // Nor the explorer's button: the path above the note leads there.
    expect(document.querySelector(".explorer-btn")).toBeNull();
    expect(document.querySelector(".notehead .npath")).not.toBeNull();
  });
});

describe("§4.1: the link back", () => {
  it("from a search: says «Results»; the search and its count are its tooltip", async () => {
    await searchOpensNote("All notes", "kilo");
    expect(backLink().textContent).toBe("← Results");
    expect(backLink().title).toBe("Results for “kilo” (1 match)");
  });

  it("from a list without search text: names the view", async () => {
    await openFromResults("To review", "", "Kilometerpauschale");
    expect(backLink().textContent).toBe("← To review");
  });

  it("does what the browser's Back does: the list with its text", async () => {
    await searchOpensNote("All notes", "kilo");
    fireEvent.click(backLink());
    await waitFor(() => expect(window.location.hash).toBe("#/list/all"));
    expect(searchBox().value).toBe("kilo");
  });

  // After a deep link the brand is the one way home.
  it("after a deep link: no link back; the brand goes to the start page", async () => {
    window.history.replaceState(null, "", "/#/note/sec-aa0002");
    render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
    await screen.findByText("Spesenreglement", { selector: "h1" });
    expect(document.querySelector(".notebar .backlink")).toBeNull();
    // B2: no app bar above a note; the brand stands where the
    // way back would be.
    expect(document.querySelector(".notehead .qbar")).toBeNull();
    fireEvent.click(document.querySelector<HTMLElement>(".notehead .nb-home .brand")!);
    await waitFor(() => expect(window.location.hash).toBe("#/"));
    expect(document.querySelector(".home")).not.toBeNull();
    // A step forward to the start page, not a step out of the editor: the
    // browser's Back returns to the note. (Not read off `history.length`: an
    // earlier test may have left forward entries, which a push cuts off.)
    window.history.back();
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-aa0002"));
  });
});

describe("the window title of a note page", () => {
  it("names the kind of page, never the note's title (deviation from §7, laid before the user)", async () => {
    await searchOpensNote("All notes", "kündigung");
    await screen.findByText("Kündigung Müller", { selector: "h1" });
    await waitFor(() => expect(document.title).toBe("Note — taflux"));
    expect(document.title).not.toContain("Müller");
  });
});

// A note without a title of its own says so — in its
// head and in the lists — instead of showing its file name as if it were a
// title.
describe("a note without a title of its own", () => {
  const UNTITLED = {
    ...NOTES[0]!,
    frontmatter: {},
  };
  const untitledAdapter: Adapter = {
    callTool: async (name, args) =>
      name === "read_note" && args.file === UNTITLED.file
        ? { content: [], structuredContent: UNTITLED as never }
        : name === "list_notes"
          ? {
              content: [],
              structuredContent: {
                notes: [{ file: UNTITLED.file, title: "Spesenreglement" }],
              },
            }
          : adapter.callTool(name, args),
  };

  it("its head says «untitled», with «File settings…» beside it", async () => {
    window.history.replaceState(null, "", "/#/note/sec-aa0002");
    render(<App adapter={withFindSections(untitledAdapter)} initialLocale="en-US" />);
    const h1 = await screen.findByText("untitled", { selector: "h1" });
    expect(h1.className).toMatch(/untitled/);
    expect(within(h1.parentElement!).getByRole("button", { name: "File settings…" })).toBeTruthy();
  });

  it("the list's group head names the file instead, once, with its folder beside it (ADR 0101)", async () => {
    window.history.replaceState(null, "", "/#/");
    render(<App adapter={withFindSections(untitledAdapter)} initialLocale="en-US" />);
    await screen.findByTestId("inbox-line");
    fireEvent.click(screen.getByRole("button", { name: /^All notes/ }));
    fireEvent.change(searchBox(), { target: { value: "" } });
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    const name = await screen.findByText("spesen.md", { selector: ".grp b" });
    const head = name.closest(".grp")!;
    expect(head.querySelector(".npath")!.textContent).toContain("finanzen");
    expect(head.textContent).not.toContain("Spesenreglement");
    expect(head.textContent).not.toContain("untitled");
  });
});

describe("a note changed outside taflux, not committed", () => {
  it("says so at the top; a committed note does not", async () => {
    // The server names it (`note_context` `uncommitted`) and refuses every
    // write to the file until the change is committed or discarded.
    const marked: Adapter = {
      callTool: async (name, args) => {
        const res = await withFindSections(adapter).callTool(name, args);
        if (name === "note_context" && args?.file === NOTES[0]!.file) {
          return { ...res, structuredContent: { ...res.structuredContent, uncommitted: true } };
        }
        return res;
      },
    };
    render(<App adapter={marked} initialLocale="en-US" />);
    await screen.findByTestId("inbox-line");
    fireEvent.click(screen.getByRole("button", { name: /^All notes/ }));
    fireEvent.change(searchBox(), { target: { value: "kilo" } });
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    fireEvent.click(await screen.findByText("Kilometerpauschale", { selector: "h4" }));
    await screen.findByText("Spesenreglement", { selector: "h1" });
    expect((await screen.findByTestId("uncommitted")).textContent).toMatch(/not committed/);
    cleanup();
    window.history.replaceState(null, "", "/");
    await searchOpensNote("All notes", "kilo");
    await screen.findByText("Spesenreglement", { selector: "h1" });
    expect(screen.queryByTestId("uncommitted")).toBeNull();
  });
});
