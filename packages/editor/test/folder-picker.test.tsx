import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { type FolderRow, overviewRows } from "../src/lib/folder-tree.js";
import { FolderPicker } from "../src/lib/ui/FolderPicker.js";

/**
 * Choosing a folder with the common picker (docs/graveyard/entwurf/ordnerbaum.md#tfx-104a988):
 * nothing typed shows the tree, something typed the hits; with the keyboard
 * as fast as «Move note» was (#tfx-5d6dabb). Ark acts a moment after a key
 * or click, so the checks wait (as in ark-panels.test.tsx).
 */

afterEach(cleanup);

const ROWS = overviewRows(
  [
    ...Array.from({ length: 30 }, (_, i) => ({ folder: `projekte/bau-${String(i).padStart(2, "0")}`, notes: 1 })),
    { folder: "fachwissen/bauingenieurwesen/geotechnik", notes: 1 },
    { folder: "normen", notes: 1 },
  ],
  ["projekte", "fachwissen", "normen"],
);

function Picker(props: { pickable?: (row: FolderRow) => boolean; picked: string[] }) {
  const [text, setText] = useState("");
  return (
    <FolderPicker
      rows={ROWS}
      label="Target"
      value={text}
      onValueChange={setText}
      onPick={(path) => {
        props.picked.push(path);
        setText(path);
      }}
      {...(props.pickable ? { pickable: props.pickable } : {})}
    />
  );
}

/** The field, by its role: the open list carries the same name. */
const field = (): HTMLInputElement => screen.getByRole("combobox", { name: "Target" }) as HTMLInputElement;

describe("the folder picker", () => {
  it("shows the tree while nothing is typed, and the hits once something is", async () => {
    render(<Picker picked={[]} />);
    expect(await screen.findByRole("tree", { name: "Folders" })).toBeTruthy();
    expect(screen.queryByRole("listbox")).toBeNull();
    field().focus();
    fireEvent.change(field(), { target: { value: "bau" } });
    const list = await screen.findByRole("listbox");
    expect(screen.queryByRole("tree", { name: "Folders" })).toBeNull();
    // At most 25 hits, a word at the start of a name first, alphabetical; the
    // rest counted. «bau» starts 32 names: «bauingenieurwesen» comes first.
    const options = within(list).getAllByRole("option");
    expect(options).toHaveLength(25);
    expect(options[0]?.textContent).toContain("fachwissen/bauingenieurwesen");
    expect(list.textContent).toContain("7 more folders — keep typing");
    // The focus stayed in the field.
    expect(document.activeElement).toBe(field());
  });

  it("a hit is chosen from the list, and a folder from the tree; the field then holds its path", async () => {
    const picked: string[] = [];
    render(<Picker picked={picked} />);
    const tree = await screen.findByRole("tree", { name: "Folders" });
    fireEvent.click(within(tree).getByText("normen"));
    await waitFor(() => expect(picked).toEqual(["normen"]));
    expect(field().value).toBe("normen");
    // Ark opens its list only for a field in focus.
    field().focus();
    fireEvent.change(field(), { target: { value: "geotech" } });
    const list = await screen.findByRole("listbox");
    // Found by its text: the typed word is marked in its own element.
    const hit = within(list)
      .getAllByRole("option")
      .find((o) => o.textContent?.includes("geotechnik"));
    fireEvent.click(hit as HTMLElement);
    await waitFor(() => expect(picked).toEqual(["normen", "fachwissen/bauingenieurwesen/geotechnik"]));
  });

  it("↓ in the empty field goes into the tree; a letter there goes back to the field", async () => {
    render(<Picker picked={[]} />);
    await screen.findByRole("tree", { name: "Folders" });
    field().focus();
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    const row = document.activeElement as HTMLElement;
    expect(row.closest('[role="tree"]')).not.toBeNull();
    fireEvent.keyDown(row, { key: "n" });
    await waitFor(() => expect(document.activeElement).toBe(field()));
    expect(field().value).toBe("n");
  });

  it("a row that may not be chosen is no hit, and a click on it in the tree chooses nothing", async () => {
    const picked: string[] = [];
    render(<Picker picked={picked} pickable={(r) => r.path !== "normen"} />);
    const tree = await screen.findByRole("tree", { name: "Folders" });
    fireEvent.click(within(tree).getByText("normen"));
    fireEvent.click(within(tree).getByText("projekte"));
    await waitFor(() => expect(picked).toEqual(["projekte"]));
    field().focus();
    fireEvent.change(field(), { target: { value: "n" } });
    const list = await screen.findByRole("listbox");
    expect(within(list).getAllByRole("option").length).toBeGreaterThan(0);
    expect(within(list).queryByRole("option", { name: /normen/ })).toBeNull();
    // Its exact path is a search too, not a choice: the list, not the tree.
    fireEvent.change(field(), { target: { value: "normen" } });
    await waitFor(() => expect(screen.queryByRole("tree", { name: "Folders" })).toBeNull());
    expect(picked).toEqual(["projekte"]);
  });
});
