import { describe, it, expect, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { App } from "../src/App.js";
import { searchBox, setupUser } from "./helpers.js";
import type { Adapter } from "../src/lib/adapter.js";
import { withFindSections } from "./support/reference-lists.js";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/**
 * Milestone 4d, step 4 and what came before it:
 * - §10.2: a search sent with exactly one hit opens that note;
 * - §4.3: the match bar;
 * - the arrow keys reach the preview of the full search panel;
 * - ⌘K on a page without a search field leads to the search.
 */

// Trust is derived by the server since taflux-okf/1 and sent next to the
// state (it was `state.trust` before).
const derived = {
  trust: "confirmed",
  okf: "human-reviewed",
  hash: "sha256:0",
};
const state = {
  validity: "current",
  curation: "human_only",
  classification: "internal",
  type: "policy",
};
const SPESEN = "bundles/acme/finanzen/spesen.md";
const NOTES = [
  {
    file: SPESEN,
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
        body: "Eine Pauschale.",
        state,
        derived,
      },
      {
        id: "sec-aa0003",
        title: "Bahnfahrten",
        depth: 2,
        body: "Halbtax.",
        state,
        derived,
      },
      {
        id: "sec-aa0004",
        title: "Mahlzeiten",
        depth: 2,
        body: "Pauschale je Tag.",
        state,
        derived,
      },
    ],
  },
  {
    file: "bundles/acme/steuern/finanzamt.md",
    frontmatter: { title: "Finanzamt" },
    sections: [
      {
        id: "sec-bb0001",
        title: "Finanzamt",
        depth: 1,
        body: "Steuern.",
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
        return ok({ items: [], withheld_imports: 0, inbox: [] });
      case "list_quarantine":
        return ok({ items: [] });
      case "list_relations":
        return ok({ relations: [], pending: [] });
      default:
        return ok({});
    }
  },
};

async function startOn(view: string): Promise<void> {
  render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
  await screen.findByTestId("inbox-line");
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${view}`) }));
}

async function send(q: string): Promise<void> {
  fireEvent.change(searchBox(), { target: { value: q } });
  fireEvent.keyDown(searchBox(), { key: "Enter" });
}

const hitBar = () =>
  screen.queryByRole("region", { name: "Matches in this note" });

describe("Enter searches, also with one hit", () => {
  it("one hit sent: the list shows it, the note stays shut", async () => {
    await startOn("All notes");
    await send("finanzamt");
    await waitFor(() => expect(window.location.hash).toBe("#/list/all"));
    // Both halves: the list shows the one hit, and nothing opens it.
    await screen.findByText("Finanzamt", { selector: "h4" });
    await new Promise((r) => setTimeout(r, 50));
    expect(window.location.hash).toBe("#/list/all");
  });

  it("a hit chosen in the search panel opens; Back shows the list of that text", async () => {
    await startOn("All notes");
    await send("");
    fireEvent.change(searchBox(), { target: { value: "finanzamt" } });
    const prev = await waitFor(() => {
      const b = Array.from(document.querySelectorAll<HTMLElement>("[data-hit]")).find(
        (el) => el.textContent?.includes("Finanzamt"),
      );
      expect(b).toBeTruthy();
      return b!;
    });
    fireEvent.click(prev);
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-bb0001"));
    window.history.back();
    await waitFor(() => expect(window.location.hash).toBe("#/list/all"));
    await waitFor(() => expect(document.querySelectorAll(".rlist .rrow")).toHaveLength(1));
    expect(document.querySelector(".rlist.waiting")).toBeNull();
  });

  it("typing alone opens nothing, even with one hit", async () => {
    await startOn("All notes");
    await send("");
    await waitFor(() => expect(window.location.hash).toBe("#/list/all"));
    fireEvent.change(searchBox(), { target: { value: "finanzamt" } });
    await screen.findByText("Finanzamt", { selector: "h4" });
    await new Promise((r) => setTimeout(r, 50));
    expect(window.location.hash).toBe("#/list/all");
  });

  it("two hits or more: the list stays", async () => {
    await startOn("All notes");
    await send("pauschale");
    await waitFor(() => expect(window.location.hash).toBe("#/list/all"));
    await screen.findByText("Mahlzeiten", { selector: "h4" });
    await new Promise((r) => setTimeout(r, 50));
    expect(window.location.hash).toBe("#/list/all");
  });
});

describe("§4.3: the match bar", () => {
  async function openKilometer(): Promise<void> {
    await startOn("All notes");
    await send("pauschale");
    fireEvent.click(
      await screen.findByText("Kilometerpauschale", { selector: "h4" }),
    );
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-aa0002"));
  }

  it("shows where one stands among the note's hits, with the search", async () => {
    await openKilometer();
    const bar = await screen.findByRole("region", {
      name: "Matches in this note",
    });
    expect(bar.textContent).toContain("Match 1 of 2 in this note");
    expect(bar.textContent).toContain("for “pauschale”");
    expect(
      screen.getByRole("button", { name: "Previous match" }),
    ).toHaveProperty("disabled", true);
  });

  it("↓ moves to the next hit: no new address, no step, nothing taken into work", async () => {
    await openKilometer();
    await screen.findByRole("region", { name: "Matches in this note" });
    const length = window.history.length;
    fireEvent.click(screen.getByRole("button", { name: "Next match" }));
    expect(hitBar()!.textContent).toContain("Match 2 of 2");
    expect(window.location.hash).toBe("#/note/sec-aa0002");
    expect(window.history.length).toBe(length);
    // Nothing is in work: a note opened from a hit shows for reading.
    expect(document.querySelector(".nsec.focus")).toBeNull();
    expect(
      document.querySelector("#sec-card-sec-aa0004")!.className,
    ).not.toContain("focus");
    expect(screen.getByRole("button", { name: "Next match" })).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("the hits come from the results page, in file order, and stay in the entry", async () => {
    await openKilometer();
    expect(window.history.state.hits).toEqual(["sec-aa0002", "sec-aa0004"]);
    // Taking another section keeps the bar: still the same visit.
    fireEvent.click(screen.getByRole("heading", { name: "Mahlzeiten" }));
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-aa0004"));
    expect(hitBar()).not.toBeNull();
    expect(hitBar()!.textContent).toContain("Match 2 of 2");
  });

  it("× closes it, without a step for Back", async () => {
    await openKilometer();
    await screen.findByRole("region", { name: "Matches in this note" });
    const length = window.history.length;
    fireEvent.click(
      screen.getByRole("button", { name: "Close the match bar" }),
    );
    expect(hitBar()).toBeNull();
    await waitFor(() => expect(window.history.state.hits).toBeUndefined());
    expect(window.history.length).toBe(length);
  });

  it("not without a search: every section would be a «hit»", async () => {
    await startOn("All notes");
    await send("");
    fireEvent.click(
      await screen.findByText("Kilometerpauschale", { selector: "h4" }),
    );
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-aa0002"));
    expect(hitBar()).toBeNull();
  });

  it("a reload keeps it: the hits are in the entry", async () => {
    await openKilometer();
    await screen.findByRole("region", { name: "Matches in this note" });
    cleanup();
    render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
    const bar = await screen.findByRole("region", {
      name: "Matches in this note",
    });
    expect(bar.textContent).toContain("Match 1 of 2");
  });
});

describe("the arrow keys reach the preview of the full panel", () => {
  it("with an empty field: ↓ reaches the preview; Enter opens it", async () => {
    // With an empty field the first ↓ reaches the first preview row (no
    // recent searches here). For a while (idea A) four views came first;
    // they moved to command mode («/»).
    await startOn("All notes");
    await send("");
    const user = setupUser();
    const box = searchBox();
    await user.click(box);
    await user.keyboard("{ArrowDown}");
    const id = box.getAttribute("aria-activedescendant");
    expect(id).toBeTruthy();
    const row = document.getElementById(id!)!;
    expect(row.getAttribute("aria-selected")).toBe("true");
    expect(row.className).not.toContain("viewrow");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/note\//));
  });

  it("with text ending in a space", async () => {
    await startOn("All notes");
    await send("");
    const user = setupUser();
    const box = searchBox();
    await user.click(box);
    await user.type(box, "pauschale ");
    await user.keyboard("{ArrowDown}");
    expect(box.getAttribute("aria-activedescendant")).toBeTruthy();
  });
});

describe("⌘K on a page without a search field", () => {
  it("goes to the results of the same view, with the search open; Back returns", async () => {
    await startOn("All notes");
    await send("pauschale");
    fireEvent.click(
      await screen.findByText("Kilometerpauschale", { selector: "h4" }),
    );
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-aa0002"));
    fireEvent.keyDown(document, { key: "k", metaKey: true });
    await waitFor(() => expect(window.location.hash).toBe("#/list/all"));
    await waitFor(() => expect(document.activeElement).toBe(searchBox()));
    expect(searchBox().value).toBe("pauschale");
    window.history.back();
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-aa0002"));
  });

  it("the request is spent: the next time the list shows, the panel stays shut", async () => {
    await startOn("All notes");
    await send("pauschale");
    fireEvent.click(
      await screen.findByText("Kilometerpauschale", { selector: "h4" }),
    );
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-aa0002"));
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    await waitFor(() => expect(window.location.hash).toBe("#/list/all"));
    fireEvent.keyDown(searchBox(), { key: "Escape" }); // clears the text
    fireEvent.keyDown(searchBox(), { key: "Escape" }); // closes the panel
    searchBox().blur();
    // The list still answers «pauschale»: only Enter changes it.
    fireEvent.click(await screen.findByText("Mahlzeiten", { selector: "h4" }));
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/note\//));
    window.history.back();
    await waitFor(() => expect(window.location.hash).toBe("#/list/all"));
    await new Promise((r) => setTimeout(r, 50));
    expect(document.activeElement).not.toBe(searchBox());
  });
});

describe("command mode: «/» in the search field", () => {
  // Replaces idea A (views at the top of every panel): the views moved here,
  // so the plain panel is short enough to show its preview.
  async function slash(
    text: string,
  ): Promise<ReturnType<typeof userEvent.setup>> {
    await startOn("All notes");
    await send("");
    const user = setupUser();
    await user.click(searchBox());
    await user.type(searchBox(), text);
    return user;
  }
  const viewNames = () =>
    [...document.querySelectorAll(".viewrow .t")].map((v) => v.textContent);

  it("«/» lists the four views, the one shown marked; the plain panel has none, only the hint", async () => {
    await startOn("All notes");
    await send("");
    const user = setupUser();
    await user.click(searchBox());
    // Both halves: no views without «/», and a hint that says where they are.
    expect(viewNames()).toEqual([]);
    expect(document.body.textContent).toContain(
      "Type / for views and commands",
    );
    await user.type(searchBox(), "/");
    expect(viewNames()).toEqual([
      "All notes",
      "Current notes",
      "To review",
      "Quarantine",
    ]);
    expect(
      document.querySelector(".viewrow")!.getAttribute("aria-current"),
    ).toBe("true");
  });

  it("«/rev» Enter switches to «To review», empties the field; Back returns", async () => {
    await slash("/rev");
    expect(viewNames()).toEqual(["To review"]);
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    await waitFor(() => expect(window.location.hash).toBe("#/list/review"));
    expect(searchBox().value).toBe("");
    window.history.back();
    await waitFor(() => expect(window.location.hash).toBe("#/list/all"));
  });

  it("a command that matches nothing does nothing, and is no recent search", async () => {
    await slash("/zz");
    expect(document.body.textContent).toContain("No command matches");
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    await new Promise((r) => setTimeout(r, 30));
    expect(window.location.hash).toBe("#/list/all");
    expect(window.sessionStorage.getItem("taflux.recent") ?? "").not.toContain(
      "/zz",
    );
  });

  it("the list does not filter by a command while it is typed", async () => {
    await slash("/qu");
    expect(document.querySelectorAll(".rrow").length).toBeGreaterThan(1);
  });

  it("recent searches are not commands: «/» does not list them", async () => {
    // They stay in the plain panel, next to what is in this view.
    window.sessionStorage.setItem(
      "taflux.recent",
      JSON.stringify(["pauschale"]),
    );
    await slash("/");
    expect(document.querySelectorAll('[role="listbox"] .recent')).toHaveLength(
      0,
    );
    expect(document.body.textContent).not.toContain("Recent searches");
  });

  it("the settings are commands: «/cad» Enter opens «Review cadence»", async () => {
    await slash("/cad");
    const names = [...document.querySelectorAll(".actionrow .t")].map(
      (n) => n.textContent,
    );
    expect(names).toEqual(["Review cadence"]);
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    const dialog = await screen.findByRole("dialog");
    expect(dialog.querySelector("h2")!.textContent).toBe("Review cadence");
    expect(searchBox().value).toBe("");
  });

  // Every category of the settings dialog; «Kantenvorschläge» is one of
  // its own (ADR 0087, point 11).
  it("all thirteen settings are found by «/settings»", async () => {
    await slash("/settings");
    expect(document.querySelectorAll(".actionrow")).toHaveLength(13);
  });

  it("from a note: ⌘K, «/qu», Enter — to quarantine without the mouse", async () => {
    await startOn("All notes");
    await send("pauschale");
    fireEvent.click(
      await screen.findByText("Kilometerpauschale", { selector: "h4" }),
    );
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-aa0002"));
    fireEvent.keyDown(document, { key: "k", metaKey: true });
    await waitFor(() => expect(document.activeElement).toBe(searchBox()));
    const user = setupUser();
    await user.clear(searchBox());
    await user.type(searchBox(), "/qu");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(window.location.hash).toBe("#/list/quarantine"));
  });
});

describe("§10.1: Alt+↑ / Alt+↓ move the match bar", () => {
  async function openKilometer(): Promise<void> {
    await startOn("All notes");
    await send("pauschale");
    fireEvent.click(
      await screen.findByText("Kilometerpauschale", { selector: "h4" }),
    );
    await screen.findByRole("region", { name: "Matches in this note" });
  }

  it("on the page: Alt+↓ goes to the next hit, Alt+↑ back", async () => {
    await openKilometer();
    fireEvent.keyDown(document.body, {
      key: "ArrowDown",
      code: "ArrowDown",
      altKey: true,
    });
    expect(hitBar()!.textContent).toContain("Match 2 of 2");
    fireEvent.keyDown(document.body, {
      key: "ArrowUp",
      code: "ArrowUp",
      altKey: true,
    });
    expect(hitBar()!.textContent).toContain("Match 1 of 2");
    // Still no step for Back and nothing taken into work.
    expect(window.location.hash).toBe("#/note/sec-aa0002");
  });

  it("not in a text field: there the keys are the field's", async () => {
    await openKilometer();
    const field = document.createElement("input");
    document.body.appendChild(field);
    field.focus();
    const event = new KeyboardEvent("keydown", {
      key: "ArrowDown",
      code: "ArrowDown",
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    field.dispatchEvent(event);
    // Both halves: the bar did not move, and the key was left to the field.
    expect(hitBar()!.textContent).toContain("Match 1 of 2");
    expect(event.defaultPrevented).toBe(false);
    field.remove();
  });

  it("not with other modifiers, and the buttons name the keys", async () => {
    await openKilometer();
    fireEvent.keyDown(document.body, {
      key: "ArrowDown",
      code: "ArrowDown",
      altKey: true,
      shiftKey: true,
    });
    expect(hitBar()!.textContent).toContain("Match 1 of 2");
    expect(
      screen
        .getByRole("button", { name: "Next match" })
        .getAttribute("aria-keyshortcuts"),
    ).toBe("Alt+ArrowDown");
  });
});

describe("recent searches in the panel's list", () => {
  it("come first, before the preview; Enter puts the search back", async () => {
    // Until command mode the four views stood before them.
    window.sessionStorage.setItem(
      "taflux.recent",
      JSON.stringify(["pauschale"]),
    );
    await startOn("All notes");
    await send("");
    const user = setupUser();
    await user.click(searchBox());
    // The preview rows come from the adapter a moment after the click: read
    // the order once the two rows this test checks are there.
    await waitFor(() =>
      expect(
        document.querySelectorAll('[role="listbox"] [role="option"]').length,
      ).toBeGreaterThanOrEqual(2),
    );
    const order = [
      ...document.querySelectorAll('[role="listbox"] [role="option"]'),
    ].map((o) => (o.className.includes("recent") ? "recent" : "preview"));
    expect(order[0]).toBe("recent");
    expect(order[1]).toBe("preview");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(searchBox().value).toBe("pauschale ");
  });

  // One mark at a time (docs/adr/0043-im-suchpanel-waehlt-nur-die-tastatur.md):
  // the mouse points, the keys choose and go on from where the mouse was.
  it("one mark only: a real mouse move points at a row, ↓ goes on from it", async () => {
    await startOn("All notes");
    await send("");
    const user = setupUser();
    await user.click(searchBox());
    // The preview rows come from the adapter a moment after the click: read
    // the rows once the three this test uses are there, or under load a
    // row is missing and the test fails before it checks anything.
    await waitFor(() =>
      expect(
        document.querySelectorAll('[role="listbox"] [role="option"]').length,
      ).toBeGreaterThanOrEqual(3),
    );
    const rows = [
      ...document.querySelectorAll('[role="listbox"] [role="option"]'),
    ];
    fireEvent.mouseMove(rows[1]!, { clientX: 10, clientY: 10 });
    fireEvent.mouseMove(rows[1]!, { clientX: 12, clientY: 11 });
    // Both halves: pointed at, and not chosen for Enter.
    expect(rows[1]!.className).toMatch(/\bhov\b/);
    expect(
      document.querySelectorAll('[role="option"][aria-selected="true"]'),
    ).toHaveLength(0);
    await user.keyboard("{ArrowDown}");
    expect(
      document.querySelectorAll('[role="option"][aria-selected="true"]'),
    ).toHaveLength(1);
    expect(rows[2]!.getAttribute("aria-selected")).toBe("true");
    expect(document.querySelectorAll('[role="option"].hov')).toHaveLength(0);
  });

  it("a report of the pointer at the same place points at nothing", async () => {
    await startOn("All notes");
    await send("");
    const user = setupUser();
    await user.click(searchBox());
    // The preview rows come from the adapter a moment after the click: read
    // the rows once the three this test uses are there, or under load a
    // row is missing and the test fails before it checks anything.
    await waitFor(() =>
      expect(
        document.querySelectorAll('[role="listbox"] [role="option"]').length,
      ).toBeGreaterThanOrEqual(3),
    );
    const rows = [
      ...document.querySelectorAll('[role="listbox"] [role="option"]'),
    ];
    await user.keyboard("{ArrowDown}");
    // The pointer rests at (10, 10); a row comes to lie under it, and the
    // browser reports the old place again, now over that row.
    fireEvent.mouseMove(document.body, { clientX: 10, clientY: 10 });
    fireEvent.mouseMove(rows[2]!, { clientX: 10, clientY: 10 });
    expect(rows[2]!.className).not.toMatch(/\bhov\b/);
    expect(rows[0]!.getAttribute("aria-selected")).toBe("true");
  });
});
