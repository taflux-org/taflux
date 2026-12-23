import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MoveNote } from "../src/panels/MoveNote.js";
import { fakeAdapter } from "./helpers.js";

/**
 * «Back into the inbox» (docs/graveyard/entwurf/ordnerbaum.md#tfx-4deff1f): a note
 * filed by mistake goes back into the inbox of its own bundle, for someone
 * else to file. `file_note` does it (a throwaway test against the real
 * server showed it takes `<bundle>/inbox`); the editor offers the way.
 */

afterEach(cleanup);

const BUNDLES = [
  { path: "brandschutz", readers: ["everyone"] },
  { path: "inbox", readers: ["verwaltung"], general_inbox: true },
];

function moveNote(file: string, waiting: string[] = []) {
  const toasts: string[] = [];
  const moved: string[] = [];
  const made = fakeAdapter((name) => {
    if (name === "list_bundles") return { structuredContent: { bundles: BUNDLES, plain_folders: [] } };
    if (name === "list_inbox") return { structuredContent: { inbox: waiting.map((f) => ({ file: f, title: f })) } };
    if (name === "file_note") return { structuredContent: { to: "brandschutz/inbox/x.md" } };
    return { structuredContent: {} };
  });
  render(
    <MoveNote adapter={made.adapter} file={file} onMoved={(to) => moved.push(to)} onToast={(m) => toasts.push(m)} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Move…" }));
  return { ...made, toasts, moved };
}

describe("back into the inbox", () => {
  it("puts a filed note into the inbox of its own bundle, and says so", async () => {
    const { calls, toasts, moved } = moveNote("brandschutz/x.md");
    fireEvent.click(await screen.findByRole("button", { name: "Back into the inbox" }));
    await waitFor(() => expect(moved).toEqual(["brandschutz/inbox/x.md"]));
    expect(calls.find((c) => c.name === "file_note")?.args).toEqual({
      from: "brandschutz/x.md",
      to: "brandschutz/inbox",
    });
    expect(toasts).toEqual(["Back in the inbox of “brandschutz”"]);
  });

  it("is not offered for a note that waits in an inbox, nor in the general inbox", async () => {
    const waiting = moveNote("brandschutz/inbox/y.md", ["brandschutz/inbox/y.md"]);
    await waitFor(() => expect(waiting.calls.some((c) => c.name === "list_inbox")).toBe(true));
    // The window is open and has read both lists; still no such button.
    await screen.findByRole("tree", { name: "Folders" });
    expect(screen.queryByRole("button", { name: "Back into the inbox" })).toBeNull();
    cleanup();

    const general = moveNote("inbox/z.md");
    await waitFor(() => expect(general.calls.some((c) => c.name === "list_inbox")).toBe(true));
    await screen.findByRole("tree", { name: "Folders" });
    expect(screen.queryByRole("button", { name: "Back into the inbox" })).toBeNull();
  });
});
