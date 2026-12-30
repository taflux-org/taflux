import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.js";
import type { Adapter } from "../src/lib/adapter.js";
import { rightsOf } from "../src/lib/bundle-rights.js";
import { overviewRows } from "../src/lib/folder-tree.js";
import { DEFAULT_SHORTCUTS, forgetShortcuts, shortcutProblem, shortcuts } from "../src/lib/shortcuts.js";
import { NotePath } from "../src/lib/ui/NotePath.js";
import { AccessButton } from "../src/panels/AccessButton.js";
import { SearchField } from "../src/panels/SearchField.js";
import { ShortcutSettings } from "../src/panels/ShortcutSettings.js";
import { fakeAdapter, setupUser } from "./helpers.js";
import { withFindSections } from "./support/reference-lists.js";

/**
 * What a note shows of its bundle and its access, and the keys that open the
 * explorer and the search (ADR 0101).
 */

afterEach(cleanup);
beforeEach(() => {
  window.localStorage.clear();
  forgetShortcuts();
});

const ROWS = [
  {
    path: "finanzen",
    readers: ["geschaeftsleitung", "administration"],
    maintainers: ["geschaeftsleitung"],
    confirmers: [],
    may_change: false,
    may_confirm: false,
  },
  { path: "projekte/alpha", readers: ["everyone"], maintainers: ["team"], confirmers: ["team"], may_change: true },
];
const plain = (list: readonly string[]): string => list.join(", ");

describe("who may read, change and confirm", () => {
  it("names the readers on the button, and every role with one's own rights in the popover", async () => {
    const roles = vi.fn();
    render(
      <AccessButton rights={rightsOf("finanzen/lohn.md", ROWS)} groups={plain} place={(p) => p} onOpenRoles={roles} />,
    );
    const button = screen.getByRole("button", { name: /^Read: geschaeftsleitung, \+1/ });
    fireEvent.click(button);
    const box = await screen.findByTestId("access");
    expect(box.textContent).toContain("Access through bundle finanzen");
    expect(box.textContent).toContain("geschaeftsleitung, administration");
    // A role nobody has is said, not left out.
    expect(box.textContent).toContain("nobody");
    expect(box.textContent).toContain("You may: read");
    expect(box.textContent).not.toContain("You may: read, change");
    fireEvent.click(within(box).getByRole("button", { name: "Bundles and roles…" }));
    expect(roles).toHaveBeenCalled();
  });

  it("says nothing while the bundle is unknown: a guess about access would be worse", () => {
    const { container } = render(<AccessButton rights={rightsOf("lose.md", ROWS)} groups={plain} place={(p) => p} />);
    expect(container.textContent).toBe("");
  });
});

describe("where a note lies", () => {
  it("tells bundle, folder in it and folder above it apart; each part leads there", () => {
    const show = vi.fn();
    render(
      <NotePath file="projekte/alpha/plan/a.md" bundle="projekte/alpha" place={(p) => p} onShow={show} withFile />,
    );
    const kinds = [...document.querySelectorAll(".fmark")].map((m) => m.className.replace("fmark ", ""));
    expect(kinds).toEqual(["container", "bundle", "folder"]);
    fireEvent.click(screen.getByRole("button", { name: "Show “plan” in the explorer" }));
    expect(show).toHaveBeenCalledWith("projekte/alpha/plan");
    expect(screen.getByText("a.md").closest("li")!.getAttribute("aria-current")).toBe("page");
  });

  it("names the own area, never its id (ADR 0078)", () => {
    const place = (p: string): string => p.replace("bereiche/x7f3", "My area");
    render(<NotePath file="bereiche/x7f3/idee/a.md" bundle="bereiche/x7f3" place={place} />);
    const text = document.querySelector(".npath")!.textContent;
    expect(text).toContain("My area");
    expect(text).toContain("idee");
    expect(document.body.innerHTML).not.toContain("x7f3");
  });
});

const key = (k: string, more: Partial<KeyboardEventInit> = {}) => ({ key: k, code: `Key${k.toUpperCase()}`, ...more });

describe("the explorer's and the search's keys", () => {
  function app() {
    const { adapter } = fakeAdapter((name) =>
      name === "list_bundles" ? { structuredContent: { bundles: [], plain_folders: [] } } : { structuredContent: {} },
    );
    render(<App adapter={withFindSections(adapter as Adapter)} initialLocale="en-US" />);
  }

  it("Ctrl+E opens the explorer and closes it; not from a section's text, where it is «code»", async () => {
    app();
    await screen.findByTestId("inbox-line");
    const editor = document.createElement("div");
    editor.setAttribute("contenteditable", "true");
    document.body.append(editor);
    const inText = fireEvent.keyDown(editor, key("e", { ctrlKey: true }));
    // Left to the text editor: not taken, and no drawer.
    expect(inText).toBe(true);
    expect(screen.queryByTestId("explorer")).toBeNull();
    editor.remove();

    expect(fireEvent.keyDown(document.body, key("e", { ctrlKey: true }))).toBe(false);
    await screen.findByTestId("explorer");
    fireEvent.keyDown(document.body, key("e", { ctrlKey: true }));
    await waitFor(() => expect(screen.queryByTestId("explorer")).toBeNull());
  });

  it("a key set in the settings holds at once, the old one no more; «Reset» brings it back", async () => {
    render(<ShortcutSettings />);
    const field = screen.getByLabelText("Open and close the explorer") as HTMLInputElement;
    expect(field.value).toBe("Ctrl+E");
    fireEvent.keyDown(field, key("ø", { code: "KeyO", altKey: true }));
    expect(field.value).toBe("Alt+O");
    expect(shortcuts().explorer).toEqual({ mod: false, alt: true, shift: false, key: "o" });
    // Kept for the next visit.
    forgetShortcuts();
    expect(shortcuts().explorer.key).toBe("o");
    cleanup();
    app();
    await screen.findByTestId("inbox-line");
    fireEvent.keyDown(document.body, key("e", { ctrlKey: true }));
    expect(screen.queryByTestId("explorer")).toBeNull();
    fireEvent.keyDown(document.body, key("o", { altKey: true }));
    await screen.findByTestId("explorer");
    cleanup();
    render(<ShortcutSettings />);
    fireEvent.click(screen.getAllByRole("button", { name: "Reset" })[0]!);
    expect(shortcuts().explorer).toEqual(DEFAULT_SHORTCUTS.explorer);
  });

  it("refuses a key that cannot work, says why and keeps the old one", () => {
    render(<ShortcutSettings />);
    const field = screen.getByLabelText("Open and close the search") as HTMLInputElement;
    fireEvent.keyDown(field, key("x"));
    expect(screen.getByRole("alert").textContent).toContain("Ctrl or Alt");
    fireEvent.keyDown(field, key("w", { ctrlKey: true }));
    expect(screen.getByRole("alert").textContent).toBe("The browser keeps Ctrl+W for itself.");
    fireEvent.keyDown(field, key("e", { ctrlKey: true }));
    expect(screen.getByRole("alert").textContent).toContain("Ctrl+E already does something else");
    expect(field.value).toBe("Ctrl+K");
    const s = (k: string, o = {}) => ({ mod: true, alt: false, shift: false, key: k, ...o });
    expect(shortcutProblem("explorer", s("b"))).toBe("taken");
    expect(shortcutProblem("explorer", s("i", { mod: false, alt: true }))).toBe("taken");
    expect(shortcutProblem("explorer", s("o"))).toBeNull();
  });

  it("an unreadable stored value counts as none", () => {
    window.localStorage.setItem("taflux.shortcuts", '{"explorer":{"key":"e"},"search":7}');
    forgetShortcuts();
    expect(shortcuts()).toEqual(DEFAULT_SHORTCUTS);
  });
});

describe("folders offered in the search field", () => {
  const folders = overviewRows(
    [
      { folder: "alpha/lueftung", notes: 1 },
      { folder: "kunden/lueftung", notes: 1 },
    ],
    ["alpha", "kunden/lueftung"],
  );
  function suggest(q: string): string[] {
    render(
      <SearchField
        q={q}
        setQ={() => {}}
        ctx="all"
        big={false}
        onStart={() => {}}
        preview={[]}
        onPick={() => {}}
        folders={folders}
        kinds={[]}
        recent={[]}
      />,
    );
    fireEvent.focus(document.querySelector("input")!);
    return screen.getAllByRole("option").map((o) => (o.textContent ?? "").replace(/\s+/g, " "));
  }

  it("say whether they are a bundle or a folder, bundles first; «ü» finds «ue»", () => {
    const shown = suggest("folder:lüft");
    expect(shown).toHaveLength(2);
    // By the alphabet the folder in «alpha» would come first.
    expect(shown[0]).toMatch(/kunden\/lueftung.*Bundle$/);
    expect(shown[1]).toMatch(/alpha\/lueftung.*Folder$/);
  });

  it("«bundle:» is the same filter by another name", () => {
    expect(suggest("bundle:kund")[0]).toMatch(/kunden/);
  });
});

describe("where the search looks: the symbol in the search field (ADR 0103)", () => {
  const folders = overviewRows(
    [
      { folder: "alpha/plan", notes: 1 },
      { folder: "beta", notes: 1 },
    ],
    ["alpha", "beta"],
  );
  function field(start: string, ctx: "all" | "quarantine" = "all") {
    const search = vi.fn();
    function Host() {
      const [q, setQ] = useState(start);
      return (
        <SearchField
          q={q}
          setQ={setQ}
          ctx={ctx}
          big={false}
          onStart={() => search(q)}
          preview={[]}
          onPick={() => {}}
          folders={folders}
          kinds={[]}
          recent={[]}
        />
      );
    }
    render(<Host />);
    return search;
  }
  const input = () => document.querySelector(".sbox input") as HTMLInputElement;
  const symbol = () => screen.getByRole("button", { name: /^Search in/ });
  const icon = () => symbol().getAttribute("data-scope-icon");

  it("shows everywhere, a bundle, a folder and a name half typed, and never the name itself", () => {
    for (const [text, shown, name] of [
      ["frist", "folders", "Search in: everywhere"],
      ["folder:beta", "bundle", "Search in: beta"],
      ["folder:alpha/plan", "folder", "Search in: alpha/plan"],
      ["folder:bet", "folderPart", "Search in: bet (not in the folder list)"],
      // Both apply, so both are named.
      ["folder:beta folder:alpha", "folders", "Search in: beta, alpha"],
    ] as const) {
      field(text);
      expect(icon()).toBe(shown);
      expect(symbol().getAttribute("aria-label")).toBe(name);
      expect(symbol().textContent).toBe("");
      cleanup();
    }
  });

  it("opens the panel at the tree; a folder chosen there is written, and only Enter searches", async () => {
    const search = field("frist folder:be");
    fireEvent.click(symbol());
    // The text stands as it was, half typed, and the pickers are shown.
    expect(input().value).toBe("frist folder:be");
    expect(symbol().getAttribute("aria-expanded")).toBe("true");
    const tree = await screen.findByRole("tree", { name: "Folders" });
    expect(screen.getByLabelText("bindingness")).toBeTruthy();
    await waitFor(() => expect(tree.contains(document.activeElement)).toBe(true));
    await setupUser().click(within(tree).getByText("beta"));
    await waitFor(() => expect(input().value).toBe("frist folder:beta "));
    expect(search).not.toHaveBeenCalled();
    // The panel stays, for a further filter; the focus is back in the field.
    expect(screen.getByRole("tree", { name: "Folders" })).toBeTruthy();
    expect(document.activeElement).toBe(input());
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(search).toHaveBeenCalledWith("frist folder:beta ");
    expect(screen.queryByRole("tree")).toBeNull();
  });

  it("«everywhere» in the tree takes the filter out; a second click on the symbol closes the panel", async () => {
    field("frist folder:beta ");
    fireEvent.click(symbol());
    fireEvent.click(await screen.findByRole("button", { name: /^everywhere/ }));
    expect(input().value.trim()).toBe("frist");
    fireEvent.click(symbol());
    expect(screen.queryByRole("tree")).toBeNull();
  });

  it("the field alone opens a short panel; the filter button adds the pickers, on the first filter", async () => {
    field("frist ");
    act(() => input().focus());
    expect(document.querySelector(".pop")).not.toBeNull();
    expect(screen.queryByRole("tree")).toBeNull();
    expect(screen.queryByLabelText("bindingness")).toBeNull();
    const filters = screen.getByRole("button", { name: "Filters: folders and axes" });
    fireEvent.click(filters);
    expect(filters.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("tree", { name: "Folders" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.tagName).toBe("SELECT"));
    fireEvent.change(screen.getByLabelText("bindingness"), { target: { value: "binding" } });
    expect(input().value).toBe("frist bindingness:binding ");
    // Still there for the next filter; typing goes back to the short panel.
    expect(screen.getByLabelText("bindingness")).toBeTruthy();
    fireEvent.change(input(), { target: { value: "frist " } });
    expect(screen.queryByLabelText("bindingness")).toBeNull();
    fireEvent.click(filters);
    fireEvent.click(filters);
    expect(document.querySelector(".pop")).toBeNull();
  });

  it("Escape in the tree closes the panel and keeps the text", async () => {
    field("folder:beta ");
    fireEvent.click(symbol());
    const tree = await screen.findByRole("tree", { name: "Folders" });
    await waitFor(() => expect(tree.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("tree")).toBeNull());
    expect(input().value).toBe("folder:beta ");
    expect(document.activeElement).toBe(input());
  });

  it("the quarantine and a command have no folder to choose, and keep the symbol's place", () => {
    for (const [text, ctx] of [
      ["frist", "quarantine"],
      ["/rev", "all"],
    ] as const) {
      field(text, ctx);
      expect(screen.queryByRole("button", { name: /^Search in/ })).toBeNull();
      expect(document.querySelector(".scopeslot")).not.toBeNull();
      cleanup();
    }
  });
});
