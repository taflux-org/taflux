import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { overviewRows } from "../src/lib/folder-tree.js";
import { FolderTreeView } from "../src/lib/ui/FolderTreeView.js";
import { SearchField } from "../src/panels/SearchField.js";

/**
 * The folder tree on Ark's tree view, and how the search panel uses it
 * (docs/entwurf/ordnerbaum.md#tfx-104a988). Ark answers a click or a new
 * value not at once, and an opened branch (a collapsible) drops `hidden`
 * only after it measured itself: each check waits, as the other Ark tests
 * do (ark-panels.test.tsx).
 */

afterEach(cleanup);

const ROWS = overviewRows(
  [
    { folder: "fachwissen/arbeitsschutz/arbeitsmedizin", notes: 2 },
    { folder: "fachwissen/bauingenieurwesen/geotechnik", notes: 3 },
    { folder: "brandschutz", notes: 4 },
  ],
  ["fachwissen", "brandschutz"],
);

/** In the page and not inside a closed branch. */
const visible = (text: string): boolean => {
  const el = screen.queryByText(text);
  return el !== null && el.closest("[hidden]") === null;
};

describe("the folder tree (FolderTreeView)", () => {
  it("is closed but for the way to the chosen folder", async () => {
    render(
      <FolderTreeView
        rows={ROWS}
        label="Folders"
        selected="fachwissen/arbeitsschutz/arbeitsmedizin"
        onSelect={() => {}}
      />,
    );
    expect(screen.getByRole("tree", { name: "Folders" })).toBeTruthy();
    await waitFor(() => expect(visible("arbeitsmedizin")).toBe(true));
    // The other branch stays closed.
    expect(visible("geotechnik")).toBe(false);
  });

  it("a click on the name chooses the folder without opening it; the chevron opens it without choosing", async () => {
    const onSelect = vi.fn();
    render(<FolderTreeView rows={ROWS} label="Folders" selected="" onSelect={onSelect} />);
    fireEvent.click(screen.getByText("fachwissen"));
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith("fachwissen"));
    expect(visible("arbeitsschutz")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Open “fachwissen”" }));
    await waitFor(() => expect(visible("arbeitsschutz")).toBe(true));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("shows a folder without choosing it: its way opens and its row is marked", async () => {
    const onSelect = vi.fn();
    render(
      <FolderTreeView
        rows={ROWS}
        label="Folders"
        selected=""
        reveal="fachwissen/bauingenieurwesen/geotechnik"
        onSelect={onSelect}
      />,
    );
    await waitFor(() => expect(visible("geotechnik")).toBe(true));
    expect(screen.getByText("geotechnik").closest(".ftv-row")?.classList.contains("shown")).toBe(true);
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe("folders in the search panel (docs/entwurf/ordnerbaum.md#tfx-104a988)", () => {
  // 30 folders with «bau» at the start of their name, and one with it inside.
  const folders = overviewRows(
    [
      ...Array.from({ length: 30 }, (_, i) => ({ folder: `projekte/bau-${String(i).padStart(2, "0")}`, notes: 1 })),
      { folder: "projekte/holzbau", notes: 1 },
    ],
    [],
  );

  function renderField(q: string) {
    const view = render(
      <SearchField
        q={q}
        setQ={() => {}}
        ctx="all"
        mode="simple"
        setMode={() => {}}
        big={false}
        onStart={() => {}}
        preview={[]}
        onPick={() => {}}
        folders={folders}
        kinds={[]}
        recent={[]}
      />,
    );
    const input = view.container.querySelector("input") as HTMLInputElement;
    fireEvent.focus(input);
    return input;
  }

  it("lists at most 25 hits, a word at the start of a name first, and says how many more there are", () => {
    renderField("folder:bau");
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(25);
    expect(options[0]?.textContent).toContain("projekte/bau-00");
    // «holzbau» has the word inside its name: behind the 30, so not among the 25.
    expect(options.some((o) => o.textContent?.includes("holzbau"))).toBe(false);
    expect(screen.getByText("6 more folders — keep typing")).toBeTruthy();
  });

  it("the tree beside the list shows where the marked hit lies, and chooses nothing", async () => {
    const input = renderField("folder:bau");
    const tree = screen.getByRole("tree", { name: "Folders" });
    const before = within(tree).queryByText("bau-00");
    expect(before === null || before.closest("[hidden]") !== null).toBe(true);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    await waitFor(() => expect(within(tree).getByText("bau-00").closest("[hidden]")).toBeNull());
    const row = within(tree).getByText("bau-00");
    expect(row.closest(".ftv-row")?.classList.contains("shown")).toBe(true);
    // The tree only shows it: the field is unchanged, nothing chosen.
    expect(input.value).toBe("folder:bau");
  });
});
