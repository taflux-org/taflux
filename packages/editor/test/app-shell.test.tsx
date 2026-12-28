import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/App.js";
import type { Adapter } from "../src/lib/adapter.js";
import { loadListDetail } from "../src/lib/preferences.js";
import { Prose } from "../src/panels/Prose.js";
import { searchBox, setupUser } from "./helpers.js";
import { withFindSections } from "./support/reference-lists.js";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/**
 * The editor shell of «Konzept 18»: start page, views, search field and
 * settings. Each test names the rule it covers (editor-ux-konzept-18).
 */

interface Call {
  name: string;
  args: Record<string, unknown>;
}

const NOTES = [
  {
    file: "bundles/acme/finanzen/spesen.md",
    frontmatter: { title: "Spesenreglement" },
    sections: [
      {
        id: "sec-sp0001",
        title: "Spesenreglement",
        depth: 1,
        body: "Gilt für alle.",
        state: {
          validity: "current",
          curation: "human_only",
          classification: "internal",
          type: "policy",
        },
        derived: {
          trust: "confirmed",
          okf: "human-reviewed",
          hash: "sha256:0",
          last_reviewed: "2026-05-14",
        },
      },
      {
        id: "sec-sp0002",
        title: "Kilometerpauschale",
        depth: 2,
        body: "0,70 CHF je Kilometer.",
        state: {
          validity: "current",
          curation: "human_only",
          classification: "internal",
          type: "policy",
        },
        derived: { trust: "unconfirmed", okf: "unverified", hash: "sha256:0" },
      },
      {
        id: "sec-sp0003",
        title: "Bahnfahrten",
        depth: 2,
        body: "Halbtax 2. Klasse.",
        state: {
          validity: "superseded",
          curation: "human_only",
          classification: "internal",
          type: "policy",
        },
        derived: {
          trust: "confirmed",
          okf: "human-reviewed",
          hash: "sha256:0",
        },
      },
    ],
  },
  {
    file: "bundles/acme/steuern/finanzamt.md",
    frontmatter: { title: "Finanzamt" },
    sections: [
      {
        id: "sec-d1a95a",
        title: "Zusammenfassung",
        depth: 1,
        body: "Das Finanzamt erhebt Steuern.",
        state: {
          validity: "current",
          curation: "human_only",
          classification: "confidential",
          type: "guideline",
        },
        derived: {
          trust: "confirmed",
          okf: "human-reviewed",
          hash: "sha256:0",
        },
      },
    ],
  },
];

function appAdapter(): { adapter: Adapter; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    adapter: {
      callTool: async (name, args) => {
        calls.push({ name, args });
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
            return ok({ items: [], withheld_imports: 0, inbox: [] });
          case "list_quarantine":
            return ok({ items: [] });
          case "list_relations":
            return ok({ relations: [], pending: [] });
          default:
            return ok({});
        }
      },
    },
  };
}

async function startSearch(locale: "de-CH" | "en-US" = "en-US", view?: string) {
  const made = appAdapter();
  render(<App adapter={withFindSections(made.adapter)} initialLocale={locale} />);
  // Waits for the notes. The list comes from `find_sections`, answered
  // here by the reference (support/reference-lists.ts), which reads the
  // notes too: at least twice.
  await waitFor(() => expect(made.calls.filter((c) => c.name === "read_note").length).toBeGreaterThanOrEqual(2));
  if (view) fireEvent.click(screen.getByRole("button", { name: view }));
  fireEvent.keyDown(searchBox(), { key: "Enter" });
  return made;
}

describe("the start page", () => {
  it("shows the inbox fill level permanently, also at zero (A3)", async () => {
    const { adapter } = appAdapter();
    render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
    const line = await screen.findByTestId("inbox-line");
    expect(line.textContent).toContain("0 notes in the inbox");
    // Nothing to file: the window would only say so.
    const open = within(line).getByRole("button", { name: "File" });
    expect((open as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows «Edges to confirm» only when the server lists some to decide (C5)", async () => {
    // docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-88b88e0: the server
    // lists only links the person may decide; at 0 (or an older server
    // without the tool) there is no line.
    const made = appAdapter();
    const adapter: Adapter = {
      callTool: async (name, args) =>
        name === "list_edge_proposals"
          ? { content: [], structuredContent: { items: [], total: 3, offset: 0 } }
          : made.adapter.callTool(name, args),
    };
    render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
    const line = await screen.findByTestId("edge-proposals-line");
    expect(line.textContent).toContain("3 edges to confirm");
    expect(within(line).getByRole("button", { name: "Decide" })).toBeTruthy();
    cleanup();
    render(<App adapter={withFindSections(appAdapter().adapter)} initialLocale="en-US" />);
    await screen.findByTestId("inbox-line");
    expect(screen.queryByTestId("edge-proposals-line")).toBeNull();
  });

  it("shows the two lines for exceptions only with something there, and counts without text (E3b)", async () => {
    // docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-79df9b7, Entscheide
    // 2, 3 and 16: the number to decide comes with count_only, so the
    // server sends no text and records nothing in the audit log.
    const made = appAdapter();
    const asked: Record<string, unknown>[] = [];
    const adapter: Adapter = {
      callTool: async (name, args) => {
        if (name === "list_exception_requests") {
          asked.push(args);
          return { content: [], structuredContent: { items: [], waiting: 2 } };
        }
        if (name === "list_lapsed_exceptions") {
          return { content: [], structuredContent: { items: [], total: 1, offset: 0 } };
        }
        return made.adapter.callTool(name, args);
      },
    };
    render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
    const decide = await screen.findByTestId("exception-requests-line");
    expect(decide.textContent).toContain("2 exceptions to approve");
    const lapsed = await screen.findByTestId("lapsed-exceptions-line");
    expect(lapsed.textContent).toContain("1 exception no longer applies");
    expect(asked.length).toBeGreaterThan(0);
    for (const a of asked) expect(a).toEqual({ count_only: true });
    cleanup();
    render(<App adapter={withFindSections(appAdapter().adapter)} initialLocale="en-US" />);
    await screen.findByTestId("inbox-line");
    expect(screen.queryByTestId("exception-requests-line")).toBeNull();
    expect(screen.queryByTestId("lapsed-exceptions-line")).toBeNull();
  });

  it("offers a stack only when something waits in it", async () => {
    const { adapter } = appAdapter();
    render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
    await screen.findByTestId("inbox-line");
    expect(screen.queryByRole("button", { name: "Review" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Release" })).toBeNull();
  });
});

describe("the list is grouped by document, and indented where it holds whole notes", () => {
  it("names each document once and indents a subsection below its parent", async () => {
    await startSearch("en-US", "All notes");
    await waitFor(() => expect(document.querySelectorAll(".rrow").length).toBe(4));
    expect(Array.from(document.querySelectorAll(".grp b")).map((b) => b.textContent)).toEqual([
      "Spesenreglement",
      "Finanzamt",
    ]);
    const km = screen.getByText("Kilometerpauschale", { selector: "h4" }).closest(".rrow")!;
    expect(km.className).toContain("lv1");
  });

  it("a filter that hides the parent leaves the child flush left", async () => {
    await startSearch("en-US", "All notes");
    const input = searchBox();
    fireEvent.change(input, { target: { value: "kilometer" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(document.querySelectorAll(".rrow").length).toBe(1));
    expect(document.querySelector(".rrow")!.className).not.toContain("lv");
  });

  it("a folder keeps the indent, any other filter takes it away from every row", async () => {
    // Seen on 2026-12-24: with its own parent left out by a word, a
    // subsection stood indented below another section and seemed to be its.
    await startSearch("en-US", "All notes");
    const search = async (value: string, rows: number): Promise<number> => {
      fireEvent.change(searchBox(), { target: { value } });
      fireEvent.keyDown(searchBox(), { key: "Enter" });
      await waitFor(() => expect(document.querySelectorAll(".rrow").length).toBe(rows));
      return document.querySelectorAll(".rrow.lv1, .rsec.lv1").length;
    };
    expect(await search("folder:acme/finanzen", 3)).toBe(4);
    expect(await search("classification:confidential", 1)).toBe(0);
    expect(await search("classification:internal", 3)).toBe(0);
  });
});

describe("a view carries its own condition", () => {
  it("'Current notes' shows only confirmed and current, with locked pickers and an empty field", async () => {
    await startSearch("en-US", "Current notes");
    await waitFor(() => expect(document.querySelectorAll(".rrow").length).toBe(2));
    // The condition is not a token in the text.
    expect(searchBox().value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Filters: folders and axes" }));
    const reviewed = (await screen.findByLabelText("reviewed")) as HTMLSelectElement;
    expect(reviewed.disabled).toBe(true);
    expect(reviewed.value).toBe("confirmed");
    expect((screen.getByLabelText("classification") as HTMLSelectElement).disabled).toBe(false);
  });

  it("a picker writes the filter into the text, in the interface language", async () => {
    await startSearch("de-CH", "Alle Notizen");
    fireEvent.click(screen.getByRole("button", { name: "Filter: Ordner und Achsen" }));
    fireEvent.change(await screen.findByLabelText("klassifizierung"), {
      target: { value: "confidential" },
    });
    expect(searchBox().value).toBe("klassifizierung:vertraulich ");
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    await waitFor(() => expect(document.querySelectorAll(".rrow").length).toBe(1));
  });
});

describe("how much the list shows: S, M, L (ADR 0105)", () => {
  const list = () => document.querySelector(".rlist")!;
  const choose = (name: RegExp) => fireEvent.click(screen.getByRole("radio", { name }));

  it("starts with M, shows the beginning of the text only in L, and remembers the choice", async () => {
    await startSearch("en-US", "All notes");
    fireEvent.change(searchBox(), { target: { value: "spesen" } });
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    await waitFor(() => expect(document.querySelectorAll(".rrow").length).toBeGreaterThan(0));
    expect((screen.getByRole("radio", { name: /^Normal/ }) as HTMLInputElement).checked).toBe(true);
    expect(list().classList.contains("dense")).toBe(true);
    expect(document.querySelector(".rrow .s")).toBeNull();
    choose(/^Detailed/);
    await waitFor(() => expect(document.querySelector(".rrow .s")).not.toBeNull());
    expect(list().classList.contains("dense")).toBe(false);
    expect(loadListDetail()).toBe("l");
    choose(/^Focused/);
    await waitFor(() => expect(list().classList.contains("bare")).toBe(true));
    // Out of sight for the eye only: the path stays for keyboard and screen reader.
    expect(document.querySelector(".grp .npath")).not.toBeNull();
    expect(document.querySelector(".rrow .s")).toBeNull();
  });

  it("L shows the beginning of the text without a word typed too", async () => {
    window.localStorage.setItem("taflux.listDetail", "l");
    await startSearch("en-US", "All notes");
    await waitFor(() => expect(document.querySelectorAll(".rrow").length).toBeGreaterThan(0));
    expect(document.querySelector(".rrow .s")?.textContent).toBeTruthy();
  });

  it("a value it does not know reads as M; the quarantine offers no choice", async () => {
    window.localStorage.setItem("taflux.listDetail", "xl");
    expect(loadListDetail()).toBe("m");
    await startSearch("en-US", "Quarantine");
    expect(screen.queryByRole("radio")).toBeNull();
  });
});

describe("the language switch", () => {
  it("rewrites the filters in the new language and keeps the words", async () => {
    await startSearch("en-US", "All notes");
    fireEvent.change(searchBox(), {
      target: { value: "spesen classification:internal" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Language" }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: /Deutsch/ }));
    await waitFor(() => expect(searchBox().value).toBe("spesen klassifizierung:intern "));
  });
});

describe("settings offer only what exists", () => {
  it("has no quarantine switch and no claim about semantic search (§5 B3, B4)", async () => {
    const { adapter } = appAdapter();
    render(<App adapter={withFindSections(adapter)} initialLocale="de-CH" />);
    fireEvent.click(await screen.findByRole("button", { name: "Einstellungen" }));
    const dialog = await screen.findByRole("dialog", { name: "Einstellungen" });
    expect(dialog.textContent).not.toMatch(/Quarantäne verwenden/);
    expect(dialog.textContent).not.toMatch(/Semantische Suche/);
  });

  it("«Bundles und Rollen» shows the roles and writes nothing by looking (bundle-roles.test.tsx has the rest)", async () => {
    // ADR 0014.
    const { adapter, calls } = appAdapter();
    render(<App adapter={withFindSections(adapter)} initialLocale="de-CH" />);
    fireEvent.click(await screen.findByRole("button", { name: "Einstellungen" }));
    // It is the first page of the settings.
    await screen.findByText(/admins in schema\/repo\.md/);
    // Its counts come from `directory_overview` (ADR 0093), which the
    // reference adapter answers by reading several lists: wait for them.
    for (let seen = -1; seen !== calls.length; ) {
      seen = calls.length;
      await new Promise((r) => setTimeout(r, 50));
    }
    // Read only: nothing written by looking.
    expect([...new Set(calls.map((c) => c.name))].filter((n) => !/^(list|get|read|find)_|^directory_/.test(n))).toEqual(
      [],
    );
  });
});

describe("resting sections are rendered without HTML", () => {
  it("renders Markdown as elements and refuses script links", () => {
    render(<Prose text={"**fett** und [ok](https://example.org) und [böse](javascript:alert(1)) <b>roh</b>"} />);
    expect(screen.getByText("fett").tagName).toBe("STRONG");
    const links = document.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute("href")).toBe("https://example.org");
    // Raw HTML is text, never markup.
    expect(document.querySelector("b")).toBeNull();
    expect(document.body.textContent).toContain("<b>roh</b>");
  });
});

/** Two animation frames, the time Ark takes to register a layer. */
const nextFrames = (): Promise<void> =>
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

/**
 * Phase 3 (Ark UI): the view menu, the settings dialog and the search help
 * are operable with the keyboard and behave the same way everywhere.
 */
describe("menus and dialogs behave like menus and dialogs", () => {
  it("the views stand as links: the current one is marked and leads nowhere, another one switches", async () => {
    await startSearch("en-US");
    const views = within(screen.getByRole("navigation", { name: "Switch view" }));
    const current = () => views.getAllByRole("button").filter((b) => b.getAttribute("aria-current") === "true");
    // Search starts in «To review» when something waits there.
    expect(current().map((b) => b.textContent)).toEqual([expect.stringMatching(/^To review/)]);
    fireEvent.click(current()[0]!);
    expect(current()[0]!.textContent).toMatch(/^To review/);
    const user = setupUser();
    views.getByRole("button", { name: "Current notes" }).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(current().map((b) => b.textContent)).toEqual(["Current notes"]));
  });

  it("the language menu does not close when the pointer merely leaves it", async () => {
    await startSearch("en-US");
    fireEvent.click(screen.getByRole("button", { name: "Language" }));
    const menu = await screen.findByRole("menu");
    fireEvent.mouseLeave(menu);
    fireEvent.pointerLeave(menu);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("Escape closes the language menu and gives focus back to its button", async () => {
    await startSearch("en-US");
    const user = setupUser();
    const trigger = screen.getByRole("button", { name: "Language" });
    await user.click(trigger);
    const menu = await screen.findByRole("menu");
    // Ark listens for Escape from the frame after opening on.
    await waitFor(() => expect(menu.contains(document.activeElement)).toBe(true));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("settings: focus starts in its search, Escape closes, focus returns", async () => {
    const { adapter } = appAdapter();
    render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
    const user = setupUser();
    const opener = await screen.findByRole("button", { name: "Settings" });
    await user.click(opener);
    const dialog = await screen.findByRole("dialog", { name: "Settings" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Search settings" })));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("settings: Tab stays inside the dialog", async () => {
    const { adapter } = appAdapter();
    render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
    const user = setupUser();
    await user.click(await screen.findByRole("button", { name: "Settings" }));
    const dialog = await screen.findByRole("dialog", { name: "Settings" });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    for (let i = 0; i < 40; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
  });

  it("settings: a click on the scrim closes, a click inside does not", async () => {
    const { adapter } = appAdapter();
    render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
    const user = setupUser();
    await user.click(await screen.findByRole("button", { name: "Settings" }));
    await screen.findByRole("dialog", { name: "Settings" });
    await user.click(screen.getByRole("heading", { level: 2 }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    // The scrim lets the pointer through (Ark's modal disables pointer events
    // outside the content), so a real click there lands on the page root,
    // which is what Ark counts as «outside».
    await user.pointer({
      keys: "[MouseLeft]",
      target: document.documentElement,
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("search help: the button says what it opens, Escape in the field closes it", async () => {
    await startSearch("en-US");
    const user = setupUser();
    const box = searchBox();
    await user.clear(box);
    await user.type(box, "spesen");
    const helpBtn = screen.getByRole("button", { name: "How to search" });
    expect(helpBtn.getAttribute("aria-haspopup")).toBe("dialog");
    await user.click(helpBtn);
    await screen.findByRole("dialog", { name: /search/i });
    expect(helpBtn.getAttribute("aria-expanded")).toBe("true");
    expect(box.value).toBe("?");
    // Clicking into the field keeps the help open.
    await user.click(box);
    expect(screen.getByRole("dialog", { name: /search/i })).toBeTruthy();
    // The field's own Escape closes it and brings the query back.
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(box.value).toBe("spesen");
  });

  it("search help: Escape closes it also while focus is inside it", async () => {
    await startSearch("en-US");
    const user = setupUser();
    const box = searchBox();
    await user.clear(box);
    await user.type(box, "?");
    const help = await screen.findByRole("dialog", { name: /search/i });
    // Ark starts listening for Escape and outside clicks a frame after
    // opening, so the opening click cannot close it again. Let it settle.
    await nextFrames();
    within(help).getByRole("button", { name: "Close" }).focus();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(box.value).toBe("");
  });
});

/**
 * Phase 4: the search field is an ARIA combobox. The attributes follow the
 * existing keyboard logic; the logic itself (Escape stages, `?`, ⌘K, Enter)
 * is unchanged and covered by the tests above.
 */
describe("the search field tells assistive tech what is highlighted", () => {
  it("combobox, listbox and options move along with the arrow keys", async () => {
    await startSearch("en-US");
    const user = setupUser();
    const box = searchBox();
    await user.clear(box);
    await user.type(box, "clas");

    // Waited for: on a busy computer the list comes a moment after the last key.
    const list = await screen.findByRole("listbox", { name: "Suggestions" });
    expect(box.getAttribute("aria-expanded")).toBe("true");
    expect(box.getAttribute("aria-controls")).toBe(list.id);
    expect(box.getAttribute("aria-autocomplete")).toBe("list");
    const options = within(list).getAllByRole("option");
    expect(options.length).toBeGreaterThan(0);
    // Nothing highlighted yet: the input itself is current.
    expect(box.hasAttribute("aria-activedescendant")).toBe(false);

    await user.keyboard("{ArrowDown}");
    expect(box.getAttribute("aria-activedescendant")).toBe(options[0]!.id);
    expect(options[0]!.getAttribute("aria-selected")).toBe("true");

    if (options.length > 1) {
      await user.keyboard("{ArrowDown}");
      expect(box.getAttribute("aria-activedescendant")).toBe(options[1]!.id);
      expect(options[0]!.getAttribute("aria-selected")).toBe("false");
      await user.keyboard("{ArrowUp}");
    }
    // Above the first entry is the input again.
    await user.keyboard("{ArrowUp}");
    expect(box.hasAttribute("aria-activedescendant")).toBe(false);

    // Enter on a highlighted entry still applies it (logic unchanged).
    await user.keyboard("{ArrowDown}{Enter}");
    expect(box.value).toMatch(/classification:/i);
  });

  it("the groups are named by their headings", async () => {
    await startSearch("en-US");
    const user = setupUser();
    const box = searchBox();
    await user.clear(box);
    await user.type(box, "clas");
    const list = await screen.findByRole("listbox");
    const groups = within(list).getAllByRole("group");
    for (const g of groups) {
      const head = document.getElementById(g.getAttribute("aria-labelledby")!);
      expect(head?.textContent).toBeTruthy();
    }
  });

  it("without suggestions the combobox is collapsed and points nowhere", async () => {
    await startSearch("en-US");
    const box = searchBox();
    expect(box.getAttribute("aria-expanded")).toBe("false");
    expect(box.hasAttribute("aria-controls")).toBe(false);
    expect(box.hasAttribute("aria-activedescendant")).toBe(false);
  });
});
