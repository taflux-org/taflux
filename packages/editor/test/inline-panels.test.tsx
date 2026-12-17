import { describe, it, expect, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
  cleanup,
} from "@testing-library/react";
import { useState } from "react";
import { MoveNote } from "../src/panels/MoveNote.js";
import { NotePanel } from "../src/panels/NotePanel.js";
import { VocabularyPanel } from "../src/panels/VocabularyPanel.js";
import { useInlinePanel } from "../src/lib/ui/useInlinePanel.js";
import { fakeAdapter, setupUser } from "./helpers.js";

afterEach(() => cleanup());

/**
 * Phase 3b: the inline boxes stay inline (no overlay, same markup), but are
 * not announced as dialogs, and behave alike: focus goes in on open,
 * Escape cancels, focus comes back on close. The boxes of the note page («Move…», «Defaults…», heading, edges, new section) stand
 * in a modal window around that same box; the behaviour inside is the same.
 */

describe("an inline box is a named group, not a dialog", () => {
  // The boxes of the note page open in a modal window (ActionModal.tsx):
  // the box is the named group with its own behaviour, inside a modal
  // dialog of the same name. The boxes elsewhere (settings) stay inline.
  it("MoveNote's box: a named group inside a modal window of the same name", async () => {
    const { adapter } = fakeAdapter(() => ({ structuredContent: {} }));
    render(
      <MoveNote
        adapter={adapter}
        file="a.md"
        onMoved={() => {}}
        onToast={() => {}}
      />,
    );
    fireEvent.click(screen.getByText("Move…"));
    const dialog = await screen.findByRole("dialog", {
      name: "Move this note",
    });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(
      within(dialog).getByRole("group", { name: "Move this note" }),
    ).toBeTruthy();
  });
});

describe("focus in, Escape out, focus back", () => {
  it("MoveNote: the field gets focus; Escape closes; focus is back on «Move…»", async () => {
    const { adapter } = fakeAdapter(() => ({ structuredContent: {} }));
    render(
      <MoveNote
        adapter={adapter}
        file="a.md"
        onMoved={() => {}}
        onToast={() => {}}
      />,
    );
    const user = setupUser();
    await user.click(screen.getByText("Move…"));
    const field = await screen.findByLabelText("Destination folder");
    await waitFor(() => expect(document.activeElement).toBe(field));
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Move this note" }),
      ).toBeNull(),
    );
    // The box replaced the button; focus finds the button rendered anew.
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByText("Move…")),
    );
  });

  it("MoveNote: with the list open, Escape closes the list and keeps the box", async () => {
    const { adapter, calls } = fakeAdapter((name) =>
      name === "list_bundles"
        ? { structuredContent: { bundles: [], plain_folders: ["steuern"] } }
        : { structuredContent: {} },
    );
    render(
      <MoveNote
        adapter={adapter}
        file="a.md"
        onMoved={() => {}}
        onToast={() => {}}
      />,
    );
    const user = setupUser();
    await user.click(screen.getByText("Move…"));
    await waitFor(() =>
      expect(calls.some((c) => c.name === "list_bundles")).toBe(true),
    );
    await user.type(await screen.findByLabelText("Destination folder"), "st");
    await screen.findByRole("listbox");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    expect(screen.getByRole("group", { name: "Move this note" })).toBeTruthy();
  });

  it("MoveNote: Cancel also brings focus back", async () => {
    const { adapter } = fakeAdapter(() => ({ structuredContent: {} }));
    render(
      <MoveNote
        adapter={adapter}
        file="a.md"
        onMoved={() => {}}
        onToast={() => {}}
      />,
    );
    const user = setupUser();
    await user.click(screen.getByText("Move…"));
    await user.click(await screen.findByText("Cancel"));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByText("Move…")),
    );
  });

  it("deleting a section: the question starts on «Keep it», Escape keeps it", async () => {
    const SECTION = {
      id: "sec-aaa111",
      title: "Zusammenfassung",
      depth: 2,
      body: "Text.",
      state: {
        id: "sec-aaa111",
        validity: "current",
        curation: "human_only",
        classification: "internal",
      },
      derived: { trust: "unconfirmed", okf: "unverified", hash: "sha256:0" },
    };
    const { adapter, calls } = fakeAdapter(() => ({ structuredContent: {} }));
    render(
      <NotePanel
        adapter={adapter}
        note={{ file: "a.md", frontmatter: {}, sections: [SECTION] } as never}
        activeSectionId="sec-aaa111"
        onSectionFocus={() => {}}
        onMutated={() => {}}
        onToast={() => {}}
      />,
    );
    fireEvent.click(await screen.findByLabelText("More actions"));
    fireEvent.click(await screen.findByText("Delete section"));
    const question = screen.getByRole("group", {
      name: "Delete this section?",
    });
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByText("Keep it")),
    );
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(question.isConnected).toBe(false);
    expect(calls.some((c) => c.name === "delete_section")).toBe(false);
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByLabelText("More actions"),
      ),
    );
  });

  it("vocabulary rename: field focused, Escape closes, focus back on «rename…»", async () => {
    const { adapter } = fakeAdapter((name) =>
      name === "list_vocabulary"
        ? {
            structuredContent: {
              terms: [
                { kind: "type", term: "guideline", synonyms: [], usage: 1 },
              ],
            },
          }
        : { structuredContent: {} },
    );
    render(
      <VocabularyPanel
        adapter={adapter}
        onToast={() => {}}
        onMutated={() => {}}
      />,
    );
    const user = setupUser();
    const renameBtn = await screen.findByText("rename…");
    await user.click(renameBtn);
    const box = screen.getByRole("group", { name: "Rename the term" });
    await waitFor(() =>
      expect(box.contains(document.activeElement)).toBe(true),
    );
    expect(document.activeElement?.tagName).toBe("INPUT");
    await user.keyboard("{Escape}");
    expect(box.isConnected).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(renameBtn));
  });
});

describe("the hook does not fight the person", () => {
  function Harness() {
    const [open, setOpen] = useState(false);
    const panel = useInlinePanel({ open, onClose: () => setOpen(false) });
    return (
      <div>
        <button type="button" onClick={() => setOpen(true)}>open</button>
        <input aria-label="elsewhere" />
        {open && (
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
          <div aria-label="box" {...panel}>
            <input aria-label="inside" />
            <button type="button" onClick={() => setOpen(false)}>done</button>
          </div>
        )}
      </div>
    );
  }

  it("does not pull focus back if the person moved it elsewhere", async () => {
    render(<Harness />);
    const user = setupUser();
    await user.click(screen.getByText("open"));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByLabelText("inside")),
    );
    // Focus moves on to another field; then the box closes from outside.
    await user.click(screen.getByLabelText("elsewhere"));
    fireEvent.click(screen.getByText("done"));
    expect(document.activeElement).toBe(screen.getByLabelText("elsewhere"));
  });

  // Like a modal window that keeps its content a moment after closing
  // (ActionModal, an Ark dialog): when the hook closes, focus is still
  // inside, so it is not lost yet; the content goes 30 ms later and focus
  // falls to the page; it must not stay there (useInlinePanel.ts,
  // holdReturnFocus).
  function Lingering() {
    const [open, setOpen] = useState(false);
    const [shown, setShown] = useState(false);
    const panel = useInlinePanel({ open, onClose: () => setOpen(false) });
    return (
      <div>
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            setShown(true);
          }}
        >
          open
        </button>
        <input aria-label="elsewhere" />
        {shown && (
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
          <div aria-label="box" {...panel}>
            <input aria-label="inside" />
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                window.setTimeout(() => setShown(false), 30);
              }}
            >
              done
            </button>
          </div>
        )}
      </div>
    );
  }

  it("focus that falls to the page shortly after closing comes back; focus put elsewhere stays", async () => {
    // The useful side: lost a moment after closing, it comes back.
    const first = render(<Lingering />);
    const user = setupUser();
    await user.click(screen.getByText("open"));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByLabelText("inside")),
    );
    screen.getByLabelText("inside").focus();
    fireEvent.click(screen.getByText("done"));
    await waitFor(() => expect(screen.queryByLabelText("box")).toBeNull());
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByText("open")),
    );
    first.unmount();

    // The protecting side: the person acts in the meantime, so the lost
    // focus is theirs and stays where it fell.
    render(<Lingering />);
    await user.click(screen.getByText("open"));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByLabelText("inside")),
    );
    fireEvent.click(screen.getByText("done"));
    fireEvent.keyDown(document.body, { key: "Shift" });
    await waitFor(() => expect(screen.queryByLabelText("box")).toBeNull());
    await new Promise((r) => setTimeout(r, 300));
    expect(document.activeElement).toBe(document.body);
  });

  it("has no focus trap: Tab leaves the box", async () => {
    render(<Harness />);
    const user = setupUser();
    await user.click(screen.getByText("open"));
    const box = screen.getByRole("group", { name: "box" });
    await waitFor(() =>
      expect(box.contains(document.activeElement)).toBe(true),
    );
    await user.tab();
    await user.tab();
    expect(box.contains(document.activeElement)).toBe(false);
  });
});
