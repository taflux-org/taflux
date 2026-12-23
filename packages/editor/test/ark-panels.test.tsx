import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MoreMenu } from "../src/panels/MoreMenu.js";
import { MoveNote } from "../src/panels/MoveNote.js";
import { SettingsModal } from "../src/panels/SettingsModal.js";
import { VocabularyPanel } from "../src/panels/VocabularyPanel.js";
import { fakeAdapter, setupUser } from "./helpers.js";

afterEach(() => cleanup());

/**
 * Phase 2 and 3 of the Ark UI introduction: the remaining datalists become
 * TermCombobox, the «…» menu becomes an Ark menu, and the settings a real
 * modal whose Escape reaches an open list inside it first.
 */

describe("the «…» menu", () => {
  function menu() {
    const ran: string[] = [];
    render(
      <MoreMenu
        title="More actions"
        items={[
          { label: "Rename", run: () => ran.push("rename") },
          { label: "Duplicate", run: () => ran.push("duplicate") },
          { label: "Delete", run: () => ran.push("delete"), danger: true },
        ]}
      />,
    );
    return {
      ran,
      trigger: screen.getByRole("button", { name: "More actions" }),
    };
  }

  it("works with the keyboard alone", async () => {
    const { ran, trigger } = menu();
    const user = setupUser();
    trigger.focus();
    await user.keyboard("{Enter}");
    const list = await screen.findByRole("menu");
    // Ark moves focus into the menu a frame after it opens.
    await waitFor(() => expect(list.contains(document.activeElement)).toBe(true));
    await waitFor(() => expect(list.querySelector("[data-highlighted]")?.textContent).toBe("Rename"));
    await user.keyboard("{ArrowDown}");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(ran).toEqual(["duplicate"]));
    // Focus goes back to «…» here too (checked in Chromium). Not asserted:
    // user-event replays the rest of the Enter on the refocused button and
    // reopens the menu, which a browser does not do after preventDefault.
  });

  it("Escape closes it and gives focus back to «…»", async () => {
    const { ran, trigger } = menu();
    const user = setupUser();
    await user.click(trigger);
    const list = await screen.findByRole("menu");
    await waitFor(() => expect(list.contains(document.activeElement)).toBe(true));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(ran).toEqual([]);
  });

  it("a click outside closes it without running anything", async () => {
    const { ran, trigger } = menu();
    const user = setupUser();
    await user.click(trigger);
    const list = await screen.findByRole("menu");
    await waitFor(() => expect(list.contains(document.activeElement)).toBe(true));
    // Ark (zag interact-outside) installs its pointerdown listener only after
    // a frame *and* a further setTimeout(0) — later than focus moves into the
    // menu. A single click right after the focus check can land before the
    // listener exists and is then simply not seen (flaky, mostly under load,
    // e.g. in the Docker build). So the outside click is repeated until the
    // menu closes; a click on the body never runs an entry.
    await waitFor(async () => {
      await user.click(document.body);
      expect(screen.queryByRole("menu")).toBeNull();
    });
    expect(ran).toEqual([]);
  });

  it("a bare click runs exactly the clicked entry, whatever is highlighted", async () => {
    // Screen readers and scripts click without pointer events. Ark alone
    // would then act on the highlighted entry; the menu must not.
    const { ran, trigger } = menu();
    const user = setupUser();
    trigger.focus();
    await user.keyboard("{Enter}"); // highlights «Rename»
    await screen.findByRole("menu");
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await waitFor(() => expect(ran).toEqual(["delete"]));
  });

  it("marks destructive entries for the stylesheet", async () => {
    const { trigger } = menu();
    fireEvent.click(trigger);
    const del = await screen.findByRole("menuitem", { name: "Delete" });
    expect(del.hasAttribute("data-danger")).toBe(true);
    expect(del.classList.contains("danger")).toBe(true);
  });
});

describe("the move destination is a combobox", () => {
  const TREE = {
    bundles: [{ path: "bundles/acme", readers: ["team-a", "team-b"] }],
    plain_folders: ["steuern", "steuern/2025"],
  };

  function moveNote() {
    const made = fakeAdapter((name) =>
      name === "list_bundles" ? { structuredContent: TREE } : { structuredContent: { to: "x" } },
    );
    render(<MoveNote adapter={made.adapter} file="finanzamt.md" onMoved={() => {}} onToast={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Move…" }));
    return made;
  }

  it("shows where each destination leads, in the tree and in the list of hits, in every browser", async () => {
    const { calls } = moveNote();
    await waitFor(() => expect(calls.some((c) => c.name === "list_bundles")).toBe(true));
    // Nothing typed: the destinations as a tree (docs/graveyard/entwurf/ordnerbaum.md#tfx-104a988).
    const tree = await screen.findByRole("tree", { name: "Folders" });
    fireEvent.click(within(tree).getByRole("button", { name: "Open “bundles”" }));
    const row = (await within(tree).findByText("acme")).closest(".ftv-row") as HTMLElement;
    expect(row.textContent).toMatch(/team-a, team-b/);
    // Typed: the hits as a list. «bundles» only holds «bundles/acme» in the
    // tree; list_bundles does not name it, so it is no destination.
    const user = setupUser();
    await user.type(screen.getByLabelText("Destination folder"), "s");
    const list = await screen.findByRole("listbox");
    // Found by its text: the typed «s» is marked in its own element, and the
    // name the test library works out from that reads «bundle s /acme».
    const options = within(list).getAllByRole("option");
    const bundle = options.find((o) => o.textContent?.includes("bundles/acme"));
    expect(bundle?.textContent).toMatch(/team-a, team-b/);
    expect(options.length).toBe(3);
  });

  it("filters by the folder search rule, and a pick fills the field", async () => {
    const { calls } = moveNote();
    await waitFor(() => expect(calls.some((c) => c.name === "list_bundles")).toBe(true));
    const user = setupUser();
    const field = screen.getByLabelText("Destination folder") as HTMLInputElement;
    await user.type(field, "2025");
    const list = await screen.findByRole("listbox");
    const options = within(list).getAllByRole("option");
    expect(options.length).toBe(1);
    await user.click(options[0]!);
    expect(field.value).toBe("steuern/2025");
    expect(calls.some((c) => c.name === "file_note")).toBe(false);
  });

  it("a new folder is still just typed, without a curate step", async () => {
    const { calls } = moveNote();
    const user = setupUser();
    await user.type(await screen.findByLabelText("Destination folder"), "neu/ordner");
    expect(screen.queryByText(/not a curated/)).toBeNull();
    fireEvent.click(screen.getByText("Move"));
    await waitFor(() =>
      expect(calls.find((c) => c.name === "file_note")?.args).toEqual({
        from: "finanzamt.md",
        to: "neu/ordner",
      }),
    );
  });
});

describe("the merge target is a combobox of existing terms", () => {
  const VOCAB = {
    terms: [
      { kind: "type", term: "guideline", synonyms: ["richtlinie"], usage: 4 },
      { kind: "type", term: "principle", synonyms: [], usage: 0 },
      { kind: "type", term: "policy", synonyms: [], usage: 2 },
      { kind: "relation", term: "see_also", synonyms: [], usage: 7 },
    ],
  };

  function vocab() {
    const made = fakeAdapter((name) =>
      name === "list_vocabulary" ? { structuredContent: VOCAB } : { structuredContent: { preview: true, sites: [] } },
    );
    render(<VocabularyPanel adapter={made.adapter} onToast={() => {}} onMutated={() => {}} />);
    return made;
  }

  async function openMerge(from: string): Promise<HTMLInputElement> {
    const name = await screen.findByText(from, { selector: "strong" });
    const row = name.closest(".vocab-row") as HTMLElement;
    fireEvent.click(within(row).getByText("merge into…"));
    return screen.getByLabelText("Merge into") as HTMLInputElement;
  }

  it("offers only other terms of the same kind", async () => {
    vocab();
    const field = await openMerge("guideline");
    const user = setupUser();
    await user.click(field);
    const list = await screen.findByRole("listbox");
    const names = within(list)
      .getAllByRole("option")
      .map((o) => o.textContent);
    expect(names).toEqual(["principle", "policy"]);
  });

  it("an unknown target is flagged and cannot be previewed", async () => {
    const { calls } = vocab();
    const field = await openMerge("guideline");
    const user = setupUser();
    await user.type(field, "nonsense");
    expect(screen.getByText('"nonsense" is not an existing term of this kind')).toBeTruthy();
    expect((screen.getByText("Show what changes") as HTMLButtonElement).disabled).toBe(true);
    await user.keyboard("{Escape}{Enter}");
    expect(calls.some((c) => c.name === "merge_vocabulary_terms")).toBe(false);
  });

  it("resolves case and synonyms like the server, and sends the term", async () => {
    const { calls } = vocab();
    const field = await openMerge("principle");
    const user = setupUser();
    await user.type(field, "Richtlinie");
    expect(screen.queryByText(/is not an existing term/)).toBeNull();
    fireEvent.click(screen.getByText("Show what changes"));
    await waitFor(() =>
      expect(calls.find((c) => c.name === "merge_vocabulary_terms")?.args).toMatchObject({
        kind: "type",
        from: "principle",
        into: "guideline",
      }),
    );
  });
});

describe("the settings are a modal that stacks with what is inside", () => {
  it("Escape closes the list first, then the box, then the modal", async () => {
    let closed = 0;
    const { adapter } = fakeAdapter((name) =>
      name === "list_vocabulary"
        ? {
            structuredContent: {
              terms: [
                { kind: "type", term: "guideline", synonyms: [], usage: 1 },
                { kind: "type", term: "principle", synonyms: [], usage: 0 },
              ],
            },
          }
        : { structuredContent: {} },
    );
    render(
      <SettingsModal
        adapter={adapter}
        initial="kinds"
        close={() => closed++}
        locale="en-US"
        setLocale={() => {}}
        showCanonical={false}
        setShowCanonical={() => {}}
        onToast={() => {}}
        onChanged={() => {}}
        onOpenNote={() => {}}
        reloadKey={0}
      />,
    );
    const user = setupUser();
    await screen.findByText("guideline");
    const mergeButton = screen.getAllByText("merge into…")[0]!;
    mergeButton.focus();
    fireEvent.click(mergeButton);
    const field = screen.getByLabelText("Merge into") as HTMLInputElement;
    await user.click(field);
    await user.type(field, "p");
    expect(field.getAttribute("aria-expanded")).toBe("true");

    await user.keyboard("{Escape}");
    // The list closes after the key event, not within it, and setupUser
    // waits for no timer after a key: wait for it here.
    await waitFor(() => expect(field.getAttribute("aria-expanded")).toBe("false"));
    expect(closed).toBe(0);

    // Second Escape: the inline merge box (not the modal) closes, and
    // focus goes back to the button that opened it.
    await user.keyboard("{Escape}");
    expect(screen.queryByLabelText("Merge into")).toBeNull();
    expect(closed).toBe(0);
    await waitFor(() => expect(document.activeElement).toBe(mergeButton));

    // Third Escape: now the modal.
    await user.keyboard("{Escape}");
    await waitFor(() => expect(closed).toBe(1));
  });
});
