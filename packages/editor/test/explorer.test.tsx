import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveExplorerFolders } from "../src/lib/nav-store.js";
import { Explorer, type ExplorerProps } from "../src/panels/Explorer.js";
import { type FakeResult, fakeAdapter, type RecordedCall } from "./helpers.js";

/**
 * The explorer (ADR 0101): the tree of bundles, folders and notes in a
 * drawer, its search by name, and changing folders within a bundle with a
 * preview before and «Undo» after (ADR 0088).
 */

afterEach(cleanup);
beforeEach(() => window.sessionStorage.clear());

const bundle = (path: string, id: number, more: Record<string, unknown> = {}) => ({
  path,
  bundle_id: `bnd_00000${id}`,
  readers: ["everyone"],
  readers_declared: true,
  maintainers: ["redaktion"],
  confirmers: ["redaktion"],
  depth: 1,
  readable: true,
  may_change: true,
  ...more,
});
const LISTING = {
  admin: false,
  bundles: [
    bundle("wissen", 1),
    bundle("projekte/alpha", 2, { may_change: false, readers: ["team-alpha", "leitung"] }),
    bundle("geheim/x", 3, { readable: false, may_change: false }),
  ],
  plain_folders: ["wissen/a", "wissen/inbox", "projekte", "geheim"],
};
const COUNTS = [
  { folder: "wissen", notes: 1 },
  { folder: "wissen/a", notes: 1 },
  { folder: "wissen/inbox", notes: 2 },
  { folder: "projekte/alpha", notes: 1 },
];
const note = (file: string, title: string, own_title = true) => ({ file, title, own_title, sections: 1 });
const NOTES: Record<string, ReturnType<typeof note>[]> = {
  wissen: [note("wissen/eins.md", "Eins"), note("wissen/ohne.md", "wissen/ohne.md", false)],
  "wissen/a": [note("wissen/a/zwei.md", "Zwei")],
  "projekte/alpha": [note("projekte/alpha/plan.md", "Plan")],
};

function explorer(
  over: Partial<ExplorerProps> = {},
  answer: (name: string, args: Record<string, unknown>) => FakeResult | undefined = () => undefined,
) {
  const made = fakeAdapter((name, args) => {
    const own = answer(name, args);
    if (own) return own;
    if (name === "list_bundles") return { structuredContent: LISTING };
    if (name === "browse_notes") {
      const all = args.words
        ? [{ ...note("wissen/inbox/baustellenkontrollen.md", "Rundgang"), inbox: true }]
        : (NOTES[String(args.folder)] ?? []);
      return {
        structuredContent: {
          notes: all,
          total: all.length,
          offset: 0,
          ...(args.folder ? { below: { notes: 3, sections: 7 } } : {}),
        },
      };
    }
    if (name === "list_notes") {
      return { structuredContent: { notes: Object.values(NOTES).flat() } };
    }
    if (name === "move_notes") {
      const moves = args.moves as { from: string; to: string }[];
      return {
        structuredContent: {
          dry_run: args.dry_run === true,
          moved: moves.map((m) => ({ ...m, fingerprint: `fp:${m.to}` })),
          rewritten: ["wissen/a/zwei.md"],
          reopened: [],
          emptied: [],
          problems: [],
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
  render(<Explorer adapter={made.adapter} counts={COUNTS} {...spies} {...over} />);
  return { ...made, ...spies };
}

const openRow = async (name: string): Promise<void> => {
  fireEvent.click(await screen.findByRole("button", { name: `Open “${name}”` }));
};
const menu = async (name: string): Promise<string[]> => {
  fireEvent.click(await screen.findByRole("button", { name: `Actions for “${name}”` }));
  return (await screen.findAllByRole("menuitem")).map((m) => m.textContent ?? "");
};
const field = (): HTMLInputElement => screen.getByRole("combobox", { name: "Find a bundle, folder or file" });

describe("the tree", () => {
  it("shows the readable bundles only, with their notes; a note opens and closes the drawer", async () => {
    const x = explorer();
    await openRow("wissen");
    fireEvent.click(await screen.findByRole("button", { name: "Eins" }));
    expect(x.onOpen).toHaveBeenCalledWith("wissen/eins.md", undefined);
    expect(x.onClose).toHaveBeenCalled();
    // An admin's listing names bundles they may not read, to manage them:
    // not here, nor the folder that holds nothing else.
    expect(screen.queryByText("geheim")).toBeNull();
    expect(screen.getByText("projekte")).toBeTruthy();
    // It never reads every file below a folder to show one.
    expect(x.calls.some((c) => c.name === "list_notes")).toBe(false);
  });

  it("a note without a title of its own has its file's name", async () => {
    explorer();
    await openRow("wissen");
    expect(await screen.findByRole("button", { name: "ohne.md" })).toBeTruthy();
  });

  it("the inbox is no folder, but its bundle says how many notes wait there (ADR 0093)", async () => {
    const x = explorer();
    await openRow("wissen");
    fireEvent.click(await screen.findByRole("button", { name: "2 notes in the inbox" }));
    expect(x.onOpenInbox).toHaveBeenCalled();
    expect(screen.queryByText("inbox")).toBeNull();
  });

  it("opens at the note on the page, with its sections; one of them leads there", async () => {
    const x = explorer({
      openNote: { file: "wissen/a/zwei.md", name: "Zwei", sections: [{ id: "sec-aa0001", title: "Ablauf", depth: 2 }] },
    });
    const here = await screen.findByRole("button", { name: "Zwei" });
    expect(here.getAttribute("aria-current")).toBe("page");
    fireEvent.click(screen.getByRole("button", { name: "Ablauf" }));
    expect(x.onOpen).toHaveBeenCalledWith("wissen/a/zwei.md", "sec-aa0001");
  });

  it("a folder above the marked one can be closed", async () => {
    explorer({ at: "wissen/a" });
    await screen.findByRole("button", { name: "Zwei" });
    fireEvent.click(screen.getByRole("button", { name: "Close “wissen”" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Zwei" })).toBeNull());
  });

  it("says below where the row lies, what is in it and who may do what there", async () => {
    explorer({ at: "projekte/alpha" });
    const info = await screen.findByRole("region", { name: "About the chosen folder" });
    await waitFor(() => expect(info.textContent).toContain("3 notes · 7 sections"));
    expect(info.textContent).toContain("team-alpha, leitung");
    expect(info.textContent).toContain("redaktion");
    // A part of the path leads to that folder.
    fireEvent.click(within(info).getByRole("button", { name: "Show “projekte” in the explorer" }));
    await waitFor(() => expect(info.textContent).not.toContain("team-alpha"));
  });

  it("folders first, then five notes, then ten more at a time; the open note is there from the start (ADR 0107, 0108)", async () => {
    const many = Array.from({ length: 21 }, (_, i) => note(`wissen/n${i}.md`, `N${i}`));
    const x = explorer({ openNote: { file: "wissen/n16.md", name: "N16", sections: [] } }, (name, args) => {
      if (name !== "browse_notes" || args.folder !== "wissen") return undefined;
      const from = Number(args.offset ?? 0);
      return { structuredContent: { notes: many.slice(from, from + Number(args.limit)), total: 21 } };
    });
    const rows = (): string[] =>
      [...document.querySelectorAll(".ftv-row .ftv-name, .ftv-row .ex-leaf")].map((e) => e.textContent ?? "");
    const more = await screen.findByRole("button", { name: "Show 10 more" });
    expect(rows()).toEqual([
      "projekte",
      "wissen",
      "a",
      "2 notes in the inbox",
      "N0",
      "N1",
      "N2",
      "N3",
      "N4",
      "N16",
      "Show 10 more",
    ]);
    fireEvent.click(more);
    fireEvent.click(await screen.findByRole("button", { name: "Show 5 more" }));
    expect(await screen.findByRole("button", { name: "N20" })).toBeTruthy();
    // Come in its turn, it is there once.
    expect(screen.getAllByRole("button", { name: "N16" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /^Show \d+ more$/ })).toBeNull();
    // The link is gone, the focus on the last note that came.
    expect(document.activeElement!.textContent).toContain("N20");
    expect(x.calls.filter((c) => c.name === "browse_notes").map((c) => [c.args.offset, c.args.limit])).toEqual([
      [undefined, 8],
      [5, 13],
      [15, 9],
    ]);
  });

  it.each([
    // total, the open note, the links pressed one after the other
    [5, null, []],
    [7, null, []],
    [8, null, ["Show 3 more"]],
    [8, 7, []],
    [8, 5, []],
    [9, 8, ["Show 3 more"]],
    [17, null, ["Show 12 more"]],
    [18, null, ["Show 10 more", "Show 3 more"]],
    [18, 9, ["Show 12 more"]],
  ])(
    "no link for one or two notes: they are shown at once; of %i, note %s open (ADR 0108)",
    async (total, open, links) => {
      const many = Array.from({ length: total }, (_, i) => note(`wissen/n${i}.md`, `N${i}`));
      const at = open === null ? {} : { openNote: { file: `wissen/n${open}.md`, name: `N${open}`, sections: [] } };
      saveExplorerFolders(["wissen"]);
      explorer(at, (name, args) => {
        if (name !== "browse_notes" || args.folder !== "wissen") return undefined;
        const from = Number(args.offset ?? 0);
        return { structuredContent: { notes: many.slice(from, from + Number(args.limit)), total } };
      });
      const link = (): HTMLElement | null => screen.queryByRole("button", { name: /^Show \d+ more$/ });
      await screen.findByRole("button", { name: "N4" });
      for (const text of links) fireEvent.click(await screen.findByRole("button", { name: text }));
      await waitFor(() => expect(link()).toBeNull());
      const names = [...document.querySelectorAll(".ex-leaf.note")].map((e) => e.textContent);
      expect(names).toEqual(many.map((_, i) => `N${i}`));
    },
  );
});

describe("the search by name", () => {
  it("has the focus from the start; finds a file by a part of its name, marked as waiting in the inbox", async () => {
    const x = explorer();
    await waitFor(() => expect(document.activeElement).toBe(field()));
    fireEvent.change(field(), { target: { value: "*Kontro*" } });
    const hit = await screen.findByRole("option");
    expect(hit.textContent).toContain("wissen/inbox/baustellenkontrollen.md");
    expect(hit.textContent).toContain("in the inbox");
    expect(hit.querySelector("mark")!.textContent).toBe("kontro");
    expect(x.calls.find((c) => c.name === "browse_notes")!.args.words).toEqual(["Kontro"]);
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(x.onOpen).toHaveBeenCalledWith("wissen/inbox/baustellenkontrollen.md", undefined);
  });

  it("bundles and folders come first; Enter on one shows it in the tree and empties the field", async () => {
    const x = explorer();
    await screen.findByText("projekte");
    fireEvent.change(field(), { target: { value: "alpha" } });
    await screen.findByRole("option", { name: /baustellenkontrollen/ });
    const options = screen.getAllByRole("option");
    expect(options[0]!.textContent).toContain("projekte/alpha");
    expect(options[0]!.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(field().value).toBe("");
    expect(await screen.findByRole("button", { name: "Plan" })).toBeTruthy();
    expect(x.onOpen).not.toHaveBeenCalled();
  });

  it("Enter leads to the row; Tab goes through its symbols, Shift+Tab and Escape back to it (ADR 0108)", async () => {
    const x = explorer();
    await screen.findByText("projekte");
    fireEvent.change(field(), { target: { value: "wissen" } });
    await screen.findByRole("option", { name: /baustellenkontrollen/ });
    fireEvent.keyDown(field(), { key: "Enter" });
    const now = (): string | null => document.activeElement!.getAttribute("aria-label");
    const press = (key: string, shiftKey = false): boolean =>
      fireEvent.keyDown(document.activeElement!, { key, shiftKey });
    await waitFor(() => expect(document.activeElement!.getAttribute("title")).toBe("wissen"));
    const row = document.activeElement;
    press("Tab");
    expect(now()).toBe("Search in: wissen");
    press("Tab");
    expect(now()).toBe("Add “wissen” to favourites");
    press("Tab");
    expect(now()).toBe("Actions for “wissen”");
    // After the last one Tab is the browser's again and leaves the tree.
    expect(press("Tab")).toBe(true);
    press("Tab", true);
    press("Tab", true);
    expect(now()).toBe("Search in: wissen");
    press("Tab", true);
    expect(document.activeElement).toBe(row);
    press("Tab");
    press("Escape");
    expect(document.activeElement).toBe(row);
    expect(x.onClose).not.toHaveBeenCalled();
  });

  it("↓ moves the mark; Escape empties the field and leaves the drawer open", async () => {
    const x = explorer();
    await screen.findByText("projekte");
    fireEvent.change(field(), { target: { value: "wissen" } });
    await screen.findByRole("option", { name: /baustellenkontrollen/ });
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[1]!.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(field().value).toBe("");
    expect(x.onClose).not.toHaveBeenCalled();
  });

  it("says so when nothing matches", async () => {
    explorer({}, (name) => (name === "browse_notes" ? { structuredContent: { notes: [], total: 0 } } : undefined));
    fireEvent.change(field(), { target: { value: "xyz" } });
    expect(await screen.findByText("No bundle, folder or file name matches “xyz”.")).toBeTruthy();
  });
});

describe("what one may do at a row", () => {
  it("a maintainer changes folders; who only reads searches and sees the roles", async () => {
    explorer();
    expect(await menu("wissen")).toEqual(["New note here…", "New subfolder…", "Select notes", "Bundles and roles…"]);
    cleanup();
    explorer();
    await openRow("wissen");
    // The menu is for changing a folder.
    expect(await menu("a")).toEqual([
      "New note here…",
      "New subfolder…",
      "Select notes",
      "Rename…",
      "Merge into…",
      "Dissolve",
    ]);
    cleanup();
    const x = explorer();
    await openRow("projekte");
    expect(await menu("alpha")).toEqual(["New note here…", "New subfolder…", "Select notes", "Bundles and roles…"]);
    // What a reader may not do is there and says why.
    const off = screen.getAllByRole<HTMLButtonElement>("menuitem").filter((m) => m.disabled);
    expect(off.map((m) => m.textContent)).toEqual(["New note here…", "New subfolder…", "Select notes"]);
    expect(off[0]!.title).toBe("You do not have permission for this. Who may change here: redaktion.");
    fireEvent.click(off[0]!);
    expect(x.onNewNote).not.toHaveBeenCalled();
    // Searching and the favourite are symbols beside the menu, at a bundle too.
    expect(screen.getByRole("button", { name: "Search in: alpha" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add “alpha” to favourites" })).toBeTruthy();
  });

  it("at a folder one may only read there are the two symbols and no menu; the key leads to them, Escape back", async () => {
    explorer({}, (name) =>
      name === "list_bundles"
        ? { structuredContent: { ...LISTING, bundles: [bundle("wissen", 1, { may_change: false })] } }
        : undefined,
    );
    await openRow("wissen");
    const search = await screen.findByRole("button", { name: "Search in: a" });
    const heart = screen.getByRole("button", { name: "Add “a” to favourites" });
    expect(screen.queryByRole("button", { name: "Actions for “a”" })).toBeNull();
    const row = search.closest(".ftv-line")!.querySelector<HTMLElement>(".ftv-row")!;
    row.focus();
    fireEvent.keyDown(row, { key: "F10", shiftKey: true });
    expect(document.activeElement).toBe(search);
    fireEvent.keyDown(search, { key: "ArrowRight" });
    expect(document.activeElement).toBe(heart);
    fireEvent.keyDown(heart, { key: "Escape" });
    expect(document.activeElement).toBe(row);
  });

  it("docked, opening a note and searching leave it there; × and the pin are said to the page (ADR 0107)", async () => {
    const onPin = vi.fn();
    const x = explorer({ docked: true, onPin, at: "wissen/a" });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Eins" }));
    fireEvent.click(screen.getByRole("button", { name: "Search in: a" }));
    expect(x.onOpen).toHaveBeenCalled();
    expect(x.onSearchIn).toHaveBeenCalledWith("wissen/a");
    expect(x.onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Undock the explorer" }));
    expect(onPin).toHaveBeenCalledWith(false, "wissen/a");
    fireEvent.click(screen.getByRole("button", { name: "Close the explorer" }));
    expect(x.onClose).toHaveBeenCalledOnce();
  });

  it("a bundle's row leads to its roles in the settings, for an admin too: one place (ADR 0102)", async () => {
    const x = explorer({}, (name) =>
      name === "list_bundles" ? { structuredContent: { ...LISTING, admin: true } } : undefined,
    );
    await menu("wissen");
    fireEvent.click(screen.getByRole("menuitem", { name: "Bundles and roles…" }));
    await waitFor(() => expect(x.onOpenRoles).toHaveBeenCalled());
  });

  it("«New note here…» and the magnifier name the folder", async () => {
    const x = explorer();
    await openRow("wissen");
    await menu("a");
    fireEvent.click(screen.getByRole("menuitem", { name: "New note here…" }));
    await waitFor(() => expect(x.onNewNote).toHaveBeenCalledWith("wissen/a"));
    fireEvent.click(screen.getByRole("button", { name: "Search in: a" }));
    await waitFor(() => expect(x.onSearchIn).toHaveBeenCalledWith("wissen/a"));
  });

  // A folder exists in git only with a file in it
  // (docs/graveyard/entwurf/ordner-verwalten.md#tfx-d21e197): a subfolder
  // comes about by moving notes into it or with a first note, never alone.
  it("a subfolder comes about only with a note: «Create» stays off until there is one, and nothing is written before", async () => {
    const { calls } = explorer();
    await menu("wissen");
    fireEvent.click(screen.getByRole("menuitem", { name: "New subfolder…" }));
    fireEvent.change(await screen.findByLabelText("Folder name"), { target: { value: "notes" } });
    // By moving: the notes directly in the folder, none chosen, no preview.
    expect(await screen.findByLabelText(/^Eins/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Zwei/)).toBeNull();
    expect((screen.getByRole("button", { name: "Preview" }) as HTMLButtonElement).disabled).toBe(true);
    // With a first note: not without its title and text.
    fireEvent.click(screen.getByLabelText("Create a first note in it"));
    const create = screen.getByRole("button", { name: "Create" }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Title of the note"), { target: { value: "Erste" } });
    expect(create.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("First text"), { target: { value: "Text." } });
    expect(create.disabled).toBe(false);
    const writes = ["create_section", "file_note", "move_notes", "create_bundle"];
    expect(calls.some((c) => writes.includes(c.name))).toBe(false);
  });
});

/**
 * Chooses the target of a move in the common picker's tree
 * (docs/graveyard/entwurf/ordnerbaum.md#tfx-104a988) and waits until «Preview» may go.
 */
async function chooseTarget(name: string): Promise<void> {
  const tree = await screen.findByRole("tree", { name: "Folders" });
  fireEvent.click(within(tree).getByText(name));
  await waitFor(() =>
    expect((screen.getByRole("button", { name: "Preview" }) as HTMLButtonElement).disabled).toBe(false),
  );
}
const moveCalls = (calls: RecordedCall[]) => calls.filter((c) => c.name === "move_notes");

describe("moving notes", () => {
  async function selectEins(): Promise<HTMLElement> {
    await menu("wissen");
    fireEvent.click(screen.getByRole("menuitem", { name: "Select notes" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select “Eins”" }));
    return screen.getByRole("region", { name: "Selected notes" });
  }

  it("no checkbox before «Select notes»; then a click ticks instead of opening", async () => {
    const x = explorer();
    await openRow("wissen");
    await screen.findByRole("button", { name: "Eins" });
    expect(screen.queryByRole("checkbox")).toBeNull();
    const bar = await selectEins();
    expect(bar.textContent).toContain("1 note selected");
    fireEvent.click(screen.getByRole("button", { name: "Eins" }));
    expect(bar.textContent).toContain("0 notes selected");
    expect(x.onOpen).not.toHaveBeenCalled();
    fireEvent.click(within(bar).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("«All in …» takes every note below, the inbox and other bundles left out", async () => {
    explorer({}, (name) =>
      name === "list_notes"
        ? { structuredContent: { notes: [...Object.values(NOTES).flat(), note("wissen/inbox/neu.md", "Neu")] } }
        : undefined,
    );
    const bar = await selectEins();
    fireEvent.click(within(bar).getByRole("button", { name: "All in “wissen”" }));
    await waitFor(() => expect(bar.textContent).toContain("3 notes selected"));
  });

  it("tick, choose a new folder, preview, move; then «Undo» moves back with the fingerprints", async () => {
    const { calls, onMutated } = explorer();
    const bar = await selectEins();
    fireEvent.click(within(bar).getByRole("button", { name: "Move to…" }));
    await chooseTarget("wissen");
    fireEvent.change(screen.getByLabelText("New folder inside the chosen one (optional)"), {
      target: { value: "neu" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));

    // The preview first: nothing is moved before «Move».
    const preview = await screen.findByTestId("move-preview");
    await waitFor(() => expect(preview.textContent).toContain("1 note moves to “wissen/neu”."));
    expect(preview.textContent).toContain("In 1 other note, links get the new address.");
    expect(moveCalls(calls).map((c) => c.args.dry_run)).toEqual([true]);
    fireEvent.click(within(preview).getByRole("button", { name: "Move" }));
    await waitFor(() => expect(moveCalls(calls)).toHaveLength(2));
    expect(moveCalls(calls)[1]!.args).toEqual({ moves: [{ from: "wissen/eins.md", to: "wissen/neu/eins.md" }] });
    await waitFor(() => expect(onMutated).toHaveBeenCalled());

    // The way back, bound to the notes as they were left.
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(moveCalls(calls)).toHaveLength(3));
    expect(moveCalls(calls)[2]!.args).toEqual({
      moves: [{ from: "wissen/neu/eins.md", to: "wissen/eins.md", base_fingerprint: "fp:wissen/neu/eins.md" }],
      dry_run: true,
    });
  });

  it("a refusal in the preview keeps «Move» off and says why", async () => {
    const { calls } = explorer({}, (name) =>
      name === "move_notes"
        ? {
            structuredContent: {
              dry_run: true,
              moved: [],
              rewritten: [],
              reopened: [],
              emptied: [],
              problems: [
                {
                  from: "wissen/eins.md",
                  to: "wissen/neu/eins.md",
                  reason: "file_target_exists",
                  params: { file: "wissen/neu/eins.md" },
                  message: "exists",
                },
              ],
            },
          }
        : undefined,
    );
    const bar = await selectEins();
    fireEvent.click(within(bar).getByRole("button", { name: "Move to…" }));
    await chooseTarget("wissen");
    fireEvent.change(screen.getByLabelText("New folder inside the chosen one (optional)"), {
      target: { value: "neu" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    const preview = await screen.findByTestId("move-preview");
    await waitFor(() => expect(preview.textContent).toContain('"wissen/neu/eins.md" already exists'));
    expect((within(preview).getByRole("button", { name: "Move" }) as HTMLButtonElement).disabled).toBe(true);
    expect(moveCalls(calls).every((c) => c.args.dry_run === true)).toBe(true);
  });

  it("renaming a folder moves everything below it", async () => {
    const { calls } = explorer();
    await openRow("wissen");
    await menu("a");
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename…" }));
    fireEvent.change(await screen.findByLabelText("New name"), { target: { value: "b" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    await screen.findByTestId("move-preview");
    await waitFor(() => expect(moveCalls(calls)).toHaveLength(1));
    expect(moveCalls(calls)[0]!.args.moves).toEqual([{ from: "wissen/a/zwei.md", to: "wissen/b/zwei.md" }]);
  });
});
