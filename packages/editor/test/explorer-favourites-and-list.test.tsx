import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadFavourites, MAX_FAVOURITES, saveFavourites, toggled } from "../src/lib/favourites.js";
import { Explorer } from "../src/panels/Explorer.js";
import { type FakeResult, fakeAdapter } from "./helpers.js";

/**
 * The explorer's favourites and its list view (ADR 0102).
 */

afterEach(cleanup);
beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

const bundle = (path: string, n: number) => ({
  path,
  bundle_id: `bnd_00000${n}`,
  readers: ["everyone"],
  readers_declared: true,
  maintainers: [],
  depth: 1,
  readable: true,
  may_change: true,
});
/** Notes by the id of their first section. */
const NOTES: Record<string, { file: string; title: string }> = {
  "sec-aa01": { file: "wissen/eins.md", title: "Eins" },
  "sec-aa02": { file: "wissen/a/zwei.md", title: "Zwei" },
};

function explorer(opts: { person?: string; bundles?: ReturnType<typeof bundle>[]; notes?: typeof NOTES } = {}) {
  const notes = opts.notes ?? NOTES;
  const made = fakeAdapter((name, args): FakeResult => {
    if (name === "list_bundles") {
      return {
        structuredContent: {
          bundles: opts.bundles ?? [bundle("wissen", 1), bundle("projekte/alpha", 2)],
          plain_folders: ["wissen/a", "projekte"],
        },
      };
    }
    if (name === "browse_notes") {
      const here = Object.values(notes)
        .filter((n) => n.file.slice(0, n.file.lastIndexOf("/")) === args.folder)
        .map((n) => ({ ...n, own_title: true, sections: 1 }));
      return { structuredContent: { notes: here, total: here.length, below: { notes: 1, sections: 1 } } };
    }
    if (name === "note_context") {
      const [id, n] = Object.entries(notes).find(([id, n]) => id === args.section_id || n.file === args.file) ?? [];
      if (!n) return { isError: true, text: "no such note" };
      return {
        structuredContent: {
          ...n,
          frontmatter: { title: n.title },
          sections: [{ id, title: "A", depth: 1, body: "" }],
        },
      };
    }
    return { structuredContent: {} };
  });
  const spies = {
    onClose: vi.fn(),
    onOpen: vi.fn(),
    onSearchIn: vi.fn(),
    onNewNote: vi.fn(),
    onOpenInbox: vi.fn(),
    onOpenRoles: vi.fn(),
    onMutated: vi.fn(),
    onToast: vi.fn(),
  };
  render(<Explorer adapter={made.adapter} person={opts.person} counts={[]} {...spies} />);
  return { ...made, ...spies };
}
const choose = async (row: string, item: string): Promise<void> => {
  fireEvent.click(await screen.findByRole("button", { name: `Actions for “${row}”` }));
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
};
const like = async (name: string): Promise<void> => {
  fireEvent.click(await screen.findByRole("button", { name: `Add “${name}” to favourites` }));
};
const openRow = async (name: string): Promise<void> => {
  fireEvent.click(await screen.findByRole("button", { name: `Open “${name}”` }));
};
const favourites = (): Promise<HTMLElement> => screen.findByRole("region", { name: "Favourites" });

describe("favourites", () => {
  it("a bundle, a folder and a note are added at their rows, are there next time, and lead to their place", async () => {
    explorer();
    await like("wissen");
    await openRow("wissen");
    await like("a");
    await like("Eins");
    await waitFor(async () => expect(within(await favourites()).getAllByRole("listitem")).toHaveLength(3));
    cleanup();
    window.sessionStorage.clear();

    const x = explorer();
    const box = await favourites();
    await waitFor(() =>
      expect(
        within(box)
          .getAllByRole("listitem")
          .map((li) => li.querySelector(".t")!.textContent),
      ).toEqual(["wissen", "a", "Eins"]),
    );
    // A folder is shown at its place; a note opens.
    fireEvent.click(within(box).getByTitle("wissen/a"));
    expect(await screen.findByRole("button", { name: "Zwei" })).toBeTruthy();
    expect(x.onOpen).not.toHaveBeenCalled();
    fireEvent.click(within(box).getByTitle("wissen/eins.md"));
    expect(x.onOpen).toHaveBeenCalledWith("wissen/eins.md", undefined);
  });

  it("what is kept names no title and no file; a bundle renamed and a note moved are still found", async () => {
    explorer();
    await like("wissen");
    await openRow("wissen");
    await like("Eins");
    await waitFor(() => expect(loadFavourites(undefined)).toHaveLength(2));
    const kept = JSON.stringify({ ...window.localStorage });
    expect(kept).toContain("bnd_000001");
    expect(kept).not.toContain("wissen");
    expect(kept).not.toContain("ins");
    cleanup();

    explorer({
      bundles: [bundle("kenntnisse", 1)],
      notes: { "sec-aa01": { file: "kenntnisse/neu/eins.md", title: "Eins B" } },
    });
    const box = await favourites();
    expect(await within(box).findByTitle("kenntnisse/neu/eins.md")).toBeTruthy();
    expect(within(box).getByTitle("kenntnisse")).toBeTruthy();
  });

  it("one the person may no longer read is not shown and not named, but kept for when the right comes back", async () => {
    saveFavourites(undefined, [
      { kind: "bundle", bundle: "bnd_000009" },
      { kind: "folder", bundle: "bnd_000001", path: "weg" },
      { kind: "note", section: "sec-ffff" },
      { kind: "bundle", bundle: "bnd_000002" },
    ]);
    const { calls } = explorer();
    const box = await favourites();
    await waitFor(() => expect(calls.some((c) => c.name === "note_context")).toBe(true));
    expect(within(box).getAllByRole("listitem")).toHaveLength(1);
    fireEvent.click(within(box).getByRole("button", { name: "Remove “alpha” from favourites" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Favourites" })).toBeNull());
    expect(loadFavourites(undefined)).toHaveLength(3);
  });

  it("has the same symbols as in the tree, a note the heart alone; reached by Tab, as it is no tree", async () => {
    saveFavourites(undefined, [{ kind: "bundle", bundle: "bnd_000001" }]);
    const x = explorer();
    await openRow("wissen");
    await like("Eins");
    const box = await favourites();
    await waitFor(() => expect(within(box).getAllByRole("listitem")).toHaveLength(2));
    const symbols = (at: Element | null | undefined): (string | null)[] =>
      [...(at?.querySelectorAll(".ex-acts button") ?? [])].map((b) => b.getAttribute("aria-label"));
    const [first, second] = within(box).getAllByRole("listitem");
    const inTree = screen.getByRole("tree").querySelector('.ftv-row[title="wissen"]')?.closest(".ftv-line");
    expect(symbols(first)).toEqual(["Search in: wissen", "Remove “wissen” from favourites", "Actions for “wissen”"]);
    expect(symbols(first)).toEqual(symbols(inTree));
    expect(symbols(second)).toEqual(["Remove “Eins” from favourites"]);
    const search = within(box).getByRole("button", { name: "Search in: wissen" });
    expect(search.tabIndex).toBe(0);
    fireEvent.click(search);
    expect(x.onSearchIn).toHaveBeenCalledWith("wissen");
  });

  it("each person has their own on one browser", async () => {
    explorer({ person: "p1" });
    await like("wissen");
    await favourites();
    cleanup();
    explorer({ person: "p2" });
    await screen.findByText("wissen");
    expect(screen.queryByRole("region", { name: "Favourites" })).toBeNull();
  });

  it("the heart takes one out again; a full list refuses another and says so", async () => {
    explorer();
    await like("wissen");
    fireEvent.click(
      within(document.querySelector<HTMLElement>(".ex-tree")!).getByRole("button", {
        name: "Remove “wissen” from favourites",
      }),
    );
    await waitFor(() => expect(loadFavourites(undefined)).toEqual([]));
    cleanup();
    saveFavourites(
      undefined,
      Array.from({ length: MAX_FAVOURITES }, (_, i) => ({ kind: "bundle" as const, bundle: `b${i}` })),
    );
    const x = explorer();
    await like("wissen");
    expect(x.onToast).toHaveBeenCalledWith(expect.stringContaining(String(MAX_FAVOURITES)), true);
    expect(loadFavourites(undefined)).toHaveLength(MAX_FAVOURITES);
  });

  it("a stored value that is none is dropped", () => {
    window.localStorage.setItem(
      "taflux.favourites.",
      '[{"kind":"bundle","bundle":"b1"},{"kind":"note"},7,null,{"kind":"folder","bundle":"b1"}]',
    );
    expect(loadFavourites(undefined)).toEqual([{ kind: "bundle", bundle: "b1" }]);
    window.localStorage.setItem("taflux.favourites.", "{");
    expect(loadFavourites(undefined)).toEqual([]);
    expect(toggled([{ kind: "note", section: "s" }], { kind: "note", section: "s" })).toEqual([]);
  });
});

describe("the list view: one folder at a time", () => {
  const list = async (): Promise<void> => {
    fireEvent.click(await screen.findByRole("button", { name: "Show as a list, one folder at a time" }));
  };
  const shown = (): string[] =>
    [...document.querySelectorAll<HTMLElement>(".ex-list [data-row]")].map((b) => b.textContent ?? "");
  const press = (key: string): void => void fireEvent.keyDown(document.activeElement!, { key });

  it("goes into a folder and up again, opens a note, and is the view next time", async () => {
    const x = explorer();
    await list();
    await waitFor(() => expect(shown().map((s) => s.replace(/\d+$/, ""))).toEqual(["projekte", "wissen"]));
    fireEvent.click(screen.getByTitle("wissen"));
    await waitFor(() =>
      expect(shown().map((s) => s.replace(/\d+$/, ""))).toEqual(["All bundles", "wissen", "a", "Eins"]),
    );
    fireEvent.click(screen.getByTitle("wissen/a"));
    await screen.findByRole("button", { name: "Zwei" });
    fireEvent.click(screen.getByRole("button", { name: "wissen" }));
    fireEvent.click(await screen.findByRole("button", { name: "Eins" }));
    expect(x.onOpen).toHaveBeenCalledWith("wissen/eins.md", undefined);
    cleanup();
    explorer();
    await waitFor(() => expect(document.querySelector(".ex-list")).not.toBeNull());
    expect(screen.queryByRole("tree")).toBeNull();
  });

  it("by keyboard: ↓ from the search, → in, ← up to the row one came from; one stop for Tab", async () => {
    explorer();
    await list();
    await waitFor(() => expect(shown()).toHaveLength(2));
    const search = screen.getByRole("combobox", { name: "Find a bundle, folder or file" });
    search.focus();
    press("ArrowDown");
    press("ArrowDown");
    expect(document.activeElement!.getAttribute("title")).toBe("wissen");
    press("ArrowRight");
    // On the folder itself, whose symbols Tab reaches; the way up is above it.
    await waitFor(() => expect(document.activeElement!.getAttribute("aria-current")).toBe("location"));
    press("Tab");
    expect(document.activeElement!.getAttribute("aria-label")).toBe("Search in: wissen");
    press("Escape");
    expect(document.activeElement!.textContent).toBe("wissen");
    await screen.findByRole("button", { name: "Eins" });
    press("End");
    expect(document.activeElement!.textContent).toBe("Eins");
    expect(document.querySelectorAll('.ex-list [data-row][tabindex="0"]')).toHaveLength(1);
    press("ArrowLeft");
    await waitFor(() => expect(document.activeElement!.getAttribute("title")).toBe("wissen"));
    press("ContextMenu");
    expect(document.activeElement!.getAttribute("aria-label")).toBe("Search in: wissen");
  });

  it("notes are ticked here too", async () => {
    explorer();
    await list();
    await choose("wissen", "Select notes");
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select “Eins”" }));
    expect(await screen.findByText("1 note selected")).toBeTruthy();
  });
});
