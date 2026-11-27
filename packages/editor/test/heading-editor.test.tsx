import { describe, it, expect, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HeadingEditor } from "../src/panels/HeadingEditor.js";
import { fakeAdapter } from "./helpers.js";

afterEach(() => cleanup());

/**
 * Title and level of a heading via set_heading. A new level: preview first
 * (nothing written), then Apply. Only the title: Apply at once (since
 * 2026-11-13; before, every change took the preview). Only what changed is
 * sent.
 */

const PREVIEW = {
  preview: true,
  title: null,
  levels: [
    { section_id: "sec-b", title: "Details", from: 3, to: 2 },
    { section_id: "sec-c", title: "Mehr", from: 4, to: 3 },
  ],
  parents: [
    {
      section_id: "sec-b",
      title: "Details",
      from: { section_id: "sec-a", title: "Steuern" },
      to: null,
    },
    {
      section_id: "sec-d",
      title: "Nachbar",
      from: { section_id: "sec-a", title: "Steuern" },
      to: { section_id: "sec-b", title: "Details" },
    },
  ],
  reopens: ["sec-b"],
};

function setup(
  handler?: Parameters<typeof fakeAdapter>[0],
  extra: { confirmed?: boolean } = {},
) {
  const changed: string[] = [];
  const errors: string[] = [];
  const made = fakeAdapter(
    handler ??
      ((_n, args) =>
        args["confirm"]
          ? {
              structuredContent: {
                ...PREVIEW,
                preview: false,
                commit: "abc1234def",
              },
            }
          : { structuredContent: PREVIEW }),
  );
  render(
    <HeadingEditor
      adapter={made.adapter}
      file="a.md"
      sectionId="sec-b"
      title="Details"
      level={3}
      {...extra}
      onChanged={(c) => changed.push(c)}
      onError={(m) => errors.push(m)}
    />,
  );
  return { ...made, changed, errors, user: userEvent.setup() };
}

describe("the heading editor", () => {
  it("opens as a named group with the title focused", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Edit heading" }));
    expect(screen.getByRole("group", { name: "Edit heading" })).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByLabelText("Title")),
    );
    expect((screen.getByLabelText("Level") as HTMLSelectElement).value).toBe(
      "3",
    );
  });

  it("shows what changes before writing, then applies with confirm", async () => {
    const { user, calls, changed } = setup();
    await user.click(screen.getByRole("button", { name: "Edit heading" }));
    // Nothing changed yet: «Apply», disabled; the preview only for a level.
    expect((screen.getByText("Apply") as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.queryByText("Show what changes")).toBeNull();
    await user.selectOptions(screen.getByLabelText("Level"), "2");
    await user.click(screen.getByText("Show what changes"));

    await screen.findByText('"Details": h3 → h2');
    expect(screen.getByText('"Mehr": h4 → h3')).toBeTruthy();
    expect(
      screen.getByText('"Details": under "Steuern" → under the top level'),
    ).toBeTruthy();
    expect(
      screen.getByText('"Nachbar": under "Steuern" → under "Details"'),
    ).toBeTruthy();
    expect(
      screen.getByText(/confirmed; the change reopens it for review/),
    ).toBeTruthy();
    // The preview wrote nothing and sent only the level as a change. Since
    // 2026-11-18 (ADR 0019) every call also carries the heading as it was
    // when the dialog opened (`base_title`, `base_level`): that is not a
    // change, it lets the server refuse if someone else changed it since.
    expect(calls).toEqual([
      {
        name: "set_heading",
        args: {
          file: "a.md",
          section_id: "sec-b",
          base_title: "Details",
          base_level: 3,
          level: 2,
        },
      },
    ]);

    await user.click(screen.getByText("Apply"));
    await waitFor(() => expect(changed).toEqual(["abc1234def"]));
    expect(calls[1]!.args).toEqual({
      file: "a.md",
      section_id: "sec-b",
      base_title: "Details",
      base_level: 3,
      level: 2,
      confirm: true,
    });
    // Closed; focus is back on the pen.
    // A modal window since 2026-11-13: it leaves one render later.
    await waitFor(() =>
      expect(screen.queryByRole("group", { name: "Edit heading" })).toBeNull(),
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Edit heading" }),
      ),
    );
  });

  it("editing after the preview voids it", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Edit heading" }));
    await user.selectOptions(screen.getByLabelText("Level"), "2");
    await user.click(screen.getByText("Show what changes"));
    await screen.findByText("Apply");
    await user.type(screen.getByLabelText("Title"), "!");
    expect(screen.queryByText("Apply")).toBeNull();
    expect(screen.getByText("Show what changes")).toBeTruthy();
  });

  // Until 2026-11-13 a new title went through the preview too (Enter showed
  // it, a second step applied). Now it is applied at once.
  it("only the title changed: applied at once, with only the title sent", async () => {
    const { user, calls, changed } = setup();
    await user.click(screen.getByRole("button", { name: "Edit heading" }));
    const field = screen.getByLabelText("Title");
    await user.clear(field);
    await user.type(field, "Einzelheiten{Enter}");
    await waitFor(() => expect(changed).toEqual(["abc1234def"]));
    expect(calls).toEqual([
      {
        name: "set_heading",
        args: {
          file: "a.md",
          section_id: "sec-b",
          // The base, not a change (ADR 0019, see above).
          base_title: "Details",
          base_level: 3,
          title: "Einzelheiten",
          confirm: true,
        },
      },
    ]);
  });

  it("only the title: a confirmed section says beforehand that it reopens", async () => {
    const { user } = setup(undefined, { confirmed: true });
    await user.click(screen.getByRole("button", { name: "Edit heading" }));
    expect(screen.queryByText(/the change reopens it for review/)).toBeNull();
    await user.type(screen.getByLabelText("Title"), " neu");
    expect(
      screen.getByText(/confirmed; the change reopens it for review/),
    ).toBeTruthy();
    expect((screen.getByText("Apply") as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it("an empty title can be neither applied nor previewed", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Edit heading" }));
    await user.clear(screen.getByLabelText("Title"));
    expect((screen.getByText("Apply") as HTMLButtonElement).disabled).toBe(
      true,
    );
    await user.selectOptions(screen.getByLabelText("Level"), "2");
    expect(
      (screen.getByText("Show what changes") as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("shows the server's refusal in the interface language", async () => {
    const { user, errors } = setup(() => ({
      isError: true,
      structuredContent: {
        error: {
          code: "write_rule_violation",
          message: "english text",
          reason: "heading_level_subtree",
          params: { section: "sec-z", title: "Tief", level: 7 },
        },
      },
    }));
    await user.click(screen.getByRole("button", { name: "Edit heading" }));
    await user.selectOptions(screen.getByLabelText("Level"), "6");
    await user.click(screen.getByText("Show what changes"));
    await waitFor(() => expect(errors.length).toBe(1));
    expect(errors[0]).toBe(
      'This would put the subsection "Tief" (sec-z) at level 7; levels run from 1 to 6.',
    );
  });

  it("Escape cancels without writing", async () => {
    const { user, calls } = setup();
    await user.click(screen.getByRole("button", { name: "Edit heading" }));
    // Escape where the person is: in the title field, once the window is up.
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByLabelText("Title")),
    );
    await user.keyboard("{Escape}");
    // A modal window since 2026-11-13: it leaves one render later.
    await waitFor(() =>
      expect(screen.queryByRole("group", { name: "Edit heading" })).toBeNull(),
    );
    expect(calls).toEqual([]);
  });

  it("someone else changed the heading meanwhile: the message, the dialog closes, the note reloads", async () => {
    // ADR 0019: the server refuses with section_changed; the dialog must not
    // stay open on a base that is gone.
    let stale = 0;
    const errors: string[] = [];
    const made = fakeAdapter(() => ({
      isError: true,
      structuredContent: {
        error: {
          code: "section_changed",
          message: "changed",
          reason: "section_changed",
          params: { section: "sec-b", file: "a.md" },
        },
      },
    }));
    render(
      <HeadingEditor
        adapter={made.adapter}
        file="a.md"
        sectionId="sec-b"
        title="Details"
        level={3}
        onChanged={() => {}}
        onError={(m) => errors.push(m)}
        onStale={() => (stale += 1)}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Edit heading" }));
    const field = screen.getByLabelText("Title");
    await user.clear(field);
    await user.type(field, "Einzelheiten{Enter}");
    await waitFor(() => expect(stale).toBe(1));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/Someone else saved this section/);
    await waitFor(() =>
      expect(screen.queryByRole("group", { name: "Edit heading" })).toBeNull(),
    );
  });
});
