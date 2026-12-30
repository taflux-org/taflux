import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { InboxFiling } from "../src/panels/InboxFiling.js";
import { fakeAdapter } from "./helpers.js";

/**
 * «File» from the start page: the inbox in a window, one note at
 * a time, each destination with who reads it there.
 */

afterEach(cleanup);

const BUNDLES = [
  { path: "bundles/alpha", bundle_id: "bnd_a", readers: ["team"] },
  { path: "bundles/foundation", bundle_id: "bnd_f", readers: ["everyone"] },
  { path: "bundles/inbox", bundle_id: "bnd_i", readers: ["team"] },
  { path: "bundles/geheim", bundle_id: "bnd_g", readers: ["gl"] },
].map((b) => ({
  ...b,
  readers_declared: true,
  includes: [],
  notes: 1,
  notes_in_subtree: 1,
  depth: 0,
  // As the server says.
  readable: b.path !== "bundles/geheim",
  general_inbox: b.path === "bundles/inbox",
}));

function box(opts: { refuse?: boolean; inbox?: unknown[] } = {}) {
  const toasts: string[] = [];
  const filed: number[] = [];
  const closed: number[] = [];
  const opened: string[] = [];
  const made = fakeAdapter((name) => {
    if (name === "list_bundles") {
      return {
        structuredContent: {
          bundles: BUNDLES,
          plain_folders: ["bundles", "bundles/alpha/projekte", "bundles/alpha/inbox", "schema"],
        },
      };
    }
    if (name === "list_inbox") {
      return {
        structuredContent: {
          inbox: opts.inbox ?? [
            {
              file: "bundles/inbox/a.md",
              title: "Hinweis A",
              proposed_location: "bundles/alpha",
            },
            { file: "bundles/inbox/b.md", title: "Hinweis B" },
          ],
        },
      };
    }
    if (name === "file_note" && opts.refuse) {
      return { isError: true, text: "refused: referenced from elsewhere" };
    }
    return { structuredContent: {} };
  });
  render(
    <InboxFiling
      adapter={made.adapter}
      open
      onClose={() => closed.push(1)}
      onFiled={() => filed.push(1)}
      onOpenNote={(f) => opened.push(f)}
      onToast={(m) => toasts.push(m)}
      // Asked from the server (Schritt 10, Stufe 4): a promise.
      previewOf={async (file) =>
        file.endsWith("a.md") ? { title: "Hinweis A", heading: "Kosten", text: "Ohne Beleg." } : { title: null }
      }
    />,
  );
  return { ...made, toasts, filed, closed, opened };
}

/**
 * The destination field of the common picker
 * (docs/graveyard/entwurf/ordnerbaum.md#tfx-104a988).
 */
const where = (): HTMLInputElement => screen.getByRole("combobox", { name: "Where to?" }) as HTMLInputElement;
/** The row of a destination in the picker's tree. */
const row = (name: string): HTMLElement =>
  within(screen.getByRole("tree", { name: "Folders" }))
    .getByText(name)
    .closest(".ftv-row") as HTMLElement;
/** The paths the picker offers for a typed word (its list of hits). */
async function offered(word: string): Promise<string[]> {
  where().focus();
  fireEvent.change(where(), { target: { value: word } });
  const list = await screen.findByRole("listbox");
  return within(list)
    .queryAllByRole("option")
    .map((o) => o.getAttribute("data-value") ?? "");
}

describe("filing the inbox in a window", () => {
  it("shows the note and preselects its proposal, every place with its readers", async () => {
    box();
    expect(await screen.findByText("Hinweis A")).toBeTruthy();
    // The preview is asked for when the note is shown (a promise since
    // Schritt 10, Stufe 4): waited for, not looked at at once.
    expect(await screen.findByText("Ohne Beleg.")).toBeTruthy();
    expect(screen.getByText("1 of 2")).toBeTruthy();
    // Preselected: the field holds the proposal, and its row is chosen and marked.
    expect(where().value).toBe("bundles/alpha");
    await waitFor(() => expect(row("alpha").hasAttribute("data-selected")).toBe(true));
    expect(row("alpha").textContent).toContain("proposed");
    // Who reads it there, and that the reader groups change.
    expect(row("foundation").textContent).toContain("readable by everyone");
    expect(row("foundation").textContent).toContain("different readers");
    expect(screen.getByRole("button", { name: "File into bundles/alpha" })).toBeTruthy();
    // Not offered: where it waits, and folders outside every bundle; a
    // folder inside a bundle is.
    const paths = await offered("s");
    expect(paths).toContain("bundles/alpha/projekte");
    expect(paths).not.toContain("bundles/inbox");
    expect(paths).not.toContain("schema");
    expect(paths).not.toContain("bundles");
  });

  it("a note in its bundle's own inbox: that bundle is offered, its inbox folder and unreadable bundles are not", async () => {
    box({
      inbox: [
        {
          file: "bundles/alpha/inbox/c.md",
          title: "Hinweis A",
          proposed_location: "bundles/alpha",
        },
      ],
    });
    await waitFor(() => expect(where().value).toBe("bundles/alpha"));
    const paths = await offered("bundles");
    expect(paths).toContain("bundles/alpha");
    expect(paths).not.toContain("bundles/alpha/inbox");
    expect(paths).not.toContain("bundles/geheim");
    expect(paths).not.toContain("bundles/inbox");
  });

  it("files in one click, then shows the next note, and closes after the last", async () => {
    const { calls, filed, closed, toasts } = box();
    fireEvent.click(await screen.findByRole("button", { name: "File into bundles/alpha" }));
    await screen.findByText("untitled");
    expect(calls.find((c) => c.name === "file_note")!.args).toEqual({
      from: "bundles/inbox/a.md",
      to: "bundles/alpha",
    });
    expect(filed).toHaveLength(1);
    expect(toasts).toContain("Filed into bundles/alpha");
    // No proposal: nothing chosen, nothing to press.
    const none = screen.getByRole("button", { name: "Choose a destination" });
    expect((none as HTMLButtonElement).disabled).toBe(true);
    where().focus();
    fireEvent.change(where(), { target: { value: "foundation" } });
    fireEvent.click(within(await screen.findByRole("listbox")).getByRole("option"));
    fireEvent.click(await screen.findByRole("button", { name: "File into bundles/foundation" }));
    await waitFor(() => expect(closed).toHaveLength(1));
  });

  it("takes a folder that does not exist yet", async () => {
    const { calls } = box();
    fireEvent.change(await screen.findByLabelText("Other destination folder"), {
      target: { value: "/bundles/alpha/neu/" },
    });
    fireEvent.click(screen.getByRole("button", { name: "File into bundles/alpha/neu" }));
    await waitFor(() =>
      expect(calls.find((c) => c.name === "file_note")!.args).toEqual({
        from: "bundles/inbox/a.md",
        to: "bundles/alpha/neu",
      }),
    );
  });

  it("says a refusal in the window and keeps the note", async () => {
    const { filed } = box({ refuse: true });
    fireEvent.click(await screen.findByRole("button", { name: "File into bundles/alpha" }));
    expect((await screen.findByRole("alert")).textContent).toContain("referenced");
    expect(filed).toHaveLength(0);
    expect(screen.getByText("Hinweis A")).toBeTruthy();
  });

  it("skips a note, and «View» opens it", async () => {
    const { opened } = box();
    fireEvent.click(await screen.findByRole("button", { name: "Skip" }));
    expect(await screen.findByText("2 of 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "View" }));
    expect(opened).toEqual(["bundles/inbox/b.md"]);
  });

  it("says when nothing waits", async () => {
    box({ inbox: [] });
    expect(await screen.findByText("The inbox is empty — everything is filed.")).toBeTruthy();
  });
});
