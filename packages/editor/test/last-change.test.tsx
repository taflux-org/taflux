import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { NotePanel } from "../src/panels/NotePanel.js";
import { fakeAdapter } from "./helpers.js";

/**
 * «Zuletzt geändert von» under the note (decided 2026-11-17): from git via
 * `read_note` with `last_change`, instead of a list of changes kept in the
 * file. The name is what git recorded under the setting `git_author`.
 */

afterEach(() => cleanup());

const NOTE = {
  file: "a/x.md",
  frontmatter: {},
  sections: [
    {
      id: "sec-aaa111",
      title: "Erster",
      depth: 2,
      body: "Text.",
      state: {
        id: "sec-aaa111",
        validity: "current",
        curation: "human_only",
        classification: "internal",
      },
      derived: { trust: "unconfirmed", okf: "unverified", hash: "sha256:0" },
    },
  ],
};

function show(lastChange: object | undefined) {
  const made = fakeAdapter((name) =>
    name === "read_note"
      ? {
          structuredContent: {
            file: "a/x.md",
            ...(lastChange ? { last_change: lastChange } : {}),
          },
        }
      : { structuredContent: {} },
  );
  render(
    <NotePanel
      adapter={made.adapter}
      note={NOTE as never}
      activeSectionId={null}
      onSectionFocus={() => {}}
      onMutated={() => {}}
      onToast={() => {}}
    />,
  );
  return made;
}

describe("who changed the note last", () => {
  it("asks git through read_note and names the author and the date", async () => {
    const { calls } = show({ by: "anna", at: "2026-11-17T14:03:00+01:00" });
    const line = await screen.findByTestId("last-change");
    expect(line.textContent).toMatch(/^Last changed on .+ by anna\.$/);
    expect(calls).toContainEqual({
      name: "read_note",
      args: { file: "a/x.md", last_change: true },
    });
  });

  it("says when an agent made the change", async () => {
    show({ by: "anna", at: "2026-11-17T14:03:00+01:00", actor: "agent" });
    expect((await screen.findByTestId("last-change")).textContent).toMatch(
      /by anna, through an agent\.$/,
    );
  });

  it("shows nothing without history", async () => {
    const { calls } = show(undefined);
    await new Promise((r) => setTimeout(r, 20));
    expect(calls.some((c) => c.name === "read_note")).toBe(true);
    expect(screen.queryByTestId("last-change")).toBeNull();
  });
});
