import { describe, it, expect, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";

import { FileDefaults } from "../src/panels/FileDefaults.js";
import { fakeAdapter } from "./helpers.js";

/**
 * The defaults of a file in the editor (new 2026-11-09; before, nothing
 * could set them). Owner, review interval and ceiling for machine care, for
 * sections without their own value.
 */

afterEach(cleanup);

function box(defaults?: Record<string, string>) {
  const saved: number[] = [];
  const toasts: string[] = [];
  const made = fakeAdapter(() => ({ structuredContent: {} }));
  render(
    <FileDefaults
      adapter={made.adapter}
      file="bundles/a/x.md"
      {...(defaults ? { defaults: defaults as never } : {})}
      onSaved={() => saved.push(1)}
      onToast={(m) => toasts.push(m)}
    />,
  );
  return { ...made, saved, toasts };
}

describe("file defaults in the editor", () => {
  // Until 2026-11-13: «shows what is set next to the button, without
  // opening». In the note's head the unlabelled «team-platform» read as a
  // stray word; it is in the window only, with its label.
  it("shows nothing of what is set beside the button", () => {
    box({ owner: "team-platform", review_interval: "6M" });
    expect(screen.queryByText(/team-platform/)).toBeNull();
    expect(screen.queryByText(/review every 6M/)).toBeNull();
  });

  it("sends only what changed, and an emptied field as null", async () => {
    const { calls, saved } = box({
      owner: "team-platform",
      review_interval: "6M",
    });
    fireEvent.click(screen.getByText("File settings…"));
    // A modal window since 2026-11-13: it is there one render later.
    fireEvent.change(await screen.findByLabelText("Review interval"), {
      target: { value: "3M" },
    });
    fireEvent.change(screen.getByLabelText("Owner"), { target: { value: "" } });
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(calls.find((c) => c.name === "set_file_defaults")!.args).toEqual({
      file: "bundles/a/x.md",
      defaults: { owner: null, review_interval: "3M" },
    });
  });

  it("writes nothing when nothing changed", async () => {
    const { calls } = box({ owner: "team-platform" });
    fireEvent.click(screen.getByText("File settings…"));
    fireEvent.click(await screen.findByText("Save"));
    await waitFor(() => expect(screen.getByText("File settings…")).toBeTruthy());
    expect(calls.some((c) => c.name === "set_file_defaults")).toBe(false);
  });

  it("offers the ceiling for maintenance by machines, with «none»", async () => {
    box();
    fireEvent.click(screen.getByText("File settings…"));
    const select = (await screen.findByLabelText(
      // «Maintenance» as on the axis (glossar-de-en.md, I-8).
      "Most maintenance by machines allowed",
    )) as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual([
      "",
      "human_only",
      "human_on_doubt",
      "ai_curated",
    ]);
  });
});

// Since 2026-11-13 the window («File settings…», before «File…» and
// «Defaults…») holds the note's
// own title too, set through set_note_title.
describe("the note's title in the «File settings…» window", () => {
  function titled(
    noteTitle: string | undefined,
    reply: Record<string, unknown> = {},
  ) {
    const saved: number[] = [];
    const toasts: string[] = [];
    const made = fakeAdapter(() => ({ structuredContent: reply }));
    render(
      <FileDefaults
        adapter={made.adapter}
        file="bundles/a/x.md"
        {...(noteTitle ? { noteTitle } : {})}
        onSaved={() => saved.push(1)}
        onToast={(m) => toasts.push(m)}
      />,
    );
    return { ...made, saved, toasts };
  }

  it("shows the stored title, and sends only it when only it changed", async () => {
    const { calls, saved } = titled("Projekt Nordlicht");
    fireEvent.click(screen.getByText("File settings…"));
    const field = (await screen.findByLabelText(
      "Title of the note",
    )) as HTMLInputElement;
    expect(field.value).toBe("Projekt Nordlicht");
    fireEvent.change(field, { target: { value: "  Nordlicht  " } });
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() => expect(saved).toEqual([1]));
    expect(calls).toEqual([
      {
        name: "set_note_title",
        // Since 2026-11-18 also the title as it was when the window opened
        // (ADR 0019): not a change, the base the server checks against.
        args: {
          file: "bundles/a/x.md",
          title: "Nordlicht",
          base_title: "Projekt Nordlicht",
        },
      },
    ]);
  });

  it("an emptied title is sent as empty text: the note becomes untitled", async () => {
    const { calls } = titled("Projekt Nordlicht");
    fireEvent.click(screen.getByText("File settings…"));
    fireEvent.change(await screen.findByLabelText("Title of the note"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() =>
      expect(calls).toEqual([
        {
          name: "set_note_title",
          args: {
            file: "bundles/a/x.md",
            title: "",
            base_title: "Projekt Nordlicht",
          },
        },
      ]),
    );
  });

  it("says so when the server did not store a title equal to the first heading", async () => {
    const { toasts } = titled(undefined, { dropped: "same_as_heading" });
    fireEvent.click(screen.getByText("File settings…"));
    fireEvent.change(await screen.findByLabelText("Title of the note"), {
      target: { value: "Stand" },
    });
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() =>
      expect(toasts).toEqual([
        "Not stored: the title equals the first heading. The note stays untitled.",
      ]),
    );
  });

  it("an unchanged title sends nothing", async () => {
    const { calls } = titled("Projekt Nordlicht");
    fireEvent.click(screen.getByText("File settings…"));
    await screen.findByLabelText("Title of the note");
    fireEvent.click(screen.getByText("Save"));
    expect(calls).toEqual([]);
  });
});
