import { describe, it, expect, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";

import { InboxFiling } from "../src/panels/InboxFiling.js";
import { fakeAdapter } from "./helpers.js";

/**
 * «File» from the start page (2026-11-14): the inbox in a window, one note at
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
  // As the server says since 2026-11-17.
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
          plain_folders: [
            "bundles",
            "bundles/alpha/projekte",
            "bundles/alpha/inbox",
            "schema",
          ],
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
      // Asked from the server since Schritt 10 (Stufe 4): a promise.
      previewOf={async (file) =>
        file.endsWith("a.md")
          ? { title: "Hinweis A", heading: "Kosten", text: "Ohne Beleg." }
          : { title: null }
      }
    />,
  );
  return { ...made, toasts, filed, closed, opened };
}

describe("filing the inbox in a window", () => {
  it("shows the note and preselects its proposal, every place with its readers", async () => {
    box();
    expect(await screen.findByText("Hinweis A")).toBeTruthy();
    // The preview is asked for when the note is shown (a promise since
    // Schritt 10, Stufe 4): waited for, not looked at at once.
    expect(await screen.findByText("Ohne Beleg.")).toBeTruthy();
    expect(screen.getByText("1 of 2")).toBeTruthy();
    const alpha = screen.getByRole("radio", {
      name: /^bundles\/alpha proposed/,
    });
    expect((alpha as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText("proposed")).toBeTruthy();
    // Who reads it there, and that the circle changes.
    const foundation = screen
      .getByRole("radio", { name: /bundles\/foundation/ })
      .closest("label")!;
    expect(foundation.textContent).toContain("readable by everyone");
    expect(foundation.textContent).toContain("different readers");
    // Not offered: where it waits, and folders outside every bundle.
    expect(screen.queryByRole("radio", { name: /bundles\/inbox/ })).toBeNull();
    expect(screen.queryByRole("radio", { name: /schema/ })).toBeNull();
    // A folder inside a bundle, with that bundle's readers.
    expect(
      screen.getByRole("radio", { name: /bundles\/alpha\/projekte/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "File into bundles/alpha" }),
    ).toBeTruthy();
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
    const alpha = await screen.findByRole("radio", {
      name: /^bundles\/alpha proposed/,
    });
    expect((alpha as HTMLInputElement).checked).toBe(true);
    expect(
      screen.queryByRole("radio", { name: /bundles\/alpha\/inbox/ }),
    ).toBeNull();
    expect(screen.queryByRole("radio", { name: /bundles\/geheim/ })).toBeNull();
    expect(screen.queryByRole("radio", { name: /bundles\/inbox/ })).toBeNull();
  });

  it("files in one click, then shows the next note, and closes after the last", async () => {
    const { calls, filed, closed, toasts } = box();
    fireEvent.click(
      await screen.findByRole("button", { name: "File into bundles/alpha" }),
    );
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
    fireEvent.click(screen.getByRole("radio", { name: /bundles\/foundation/ }));
    fireEvent.click(
      screen.getByRole("button", { name: "File into bundles/foundation" }),
    );
    await waitFor(() => expect(closed).toHaveLength(1));
  });

  it("takes a folder that does not exist yet", async () => {
    const { calls } = box();
    fireEvent.change(await screen.findByLabelText("Other destination folder"), {
      target: { value: "/bundles/alpha/neu/" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "File into bundles/alpha/neu" }),
    );
    await waitFor(() =>
      expect(calls.find((c) => c.name === "file_note")!.args).toEqual({
        from: "bundles/inbox/a.md",
        to: "bundles/alpha/neu",
      }),
    );
  });

  it("says a refusal in the window and keeps the note", async () => {
    const { filed } = box({ refuse: true });
    fireEvent.click(
      await screen.findByRole("button", { name: "File into bundles/alpha" }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "referenced",
    );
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
    expect(
      await screen.findByText("The inbox is empty — everything is filed."),
    ).toBeTruthy();
  });
});
