import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotePanel } from "../src/panels/NotePanel.js";
import { fakeAdapter } from "./helpers.js";

afterEach(() => cleanup());

/**
 * A superseded section names the one that takes its place, from the stored
 * state and not only from an edge: superseding by hand can go without one.
 */
const NOTE = {
  file: "a/x.md",
  frontmatter: {},
  sections: [
    {
      id: "sec-aaa111",
      title: "Length 2019",
      depth: 2,
      body: "Text.",
      state: {
        id: "sec-aaa111",
        validity: "superseded",
        superseded_by: "taflux://bnd_bbbbbb/sec-bbb222",
        curation: "human_only",
        classification: "internal",
      },
      derived: { trust: "unconfirmed", okf: "unverified", hash: "sha256:0" },
    },
  ],
};

function show(successors: Map<string, { file: string; id: string; title: string }>) {
  const onJump = vi.fn();
  render(
    <NotePanel
      adapter={fakeAdapter(() => ({ structuredContent: {} })).adapter}
      note={NOTE as never}
      activeSectionId={null}
      successors={successors}
      onJump={onJump}
      onSectionFocus={() => {}}
      onMutated={() => {}}
      onToast={() => {}}
    />,
  );
  return onJump;
}

describe("a superseded section without an edge", () => {
  it("names its successor and leads there", () => {
    const onJump = show(new Map([["sec-aaa111", { file: "b/y.md", id: "sec-bbb222", title: "Length 2026" }]]));
    expect(screen.getByTestId("superseded-tag").textContent).toBe("Superseded by Length 2026");
    fireEvent.click(screen.getByRole("button", { name: "Length 2026" }));
    expect(onJump).toHaveBeenCalledWith("b/y.md", "sec-bbb222");
  });

  it("says only that it is superseded when the server names none (not readable)", () => {
    show(new Map());
    expect(screen.getByTestId("superseded-tag").textContent).toBe("Superseded");
  });
});
