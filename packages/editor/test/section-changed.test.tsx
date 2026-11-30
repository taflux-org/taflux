import { describe, it, expect, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import {
  MarkdownField,
  type MarkdownActions,
} from "../src/panels/MarkdownField.js";
import { fakeAdapter, type RecordedCall } from "./helpers.js";

afterEach(() => cleanup());

/**
 * «Changed in the meantime» in the editor (ADR 0019, 2026-11-18).
 *
 * Every save sends the stored text the editing started from (`base_body`).
 * The server refuses when someone else saved the section in between
 * (`section_changed`); the field then shows both versions instead of a
 * toast. Before, the later save silently replaced the earlier one.
 *
 * The text comes from the `readBody` test seam (jsdom has no Milkdown), so
 * the field never counts as dirty here: what changes while text is unsaved
 * is covered by the base rule's two halves below, and in the browser test.
 */

const writes = (calls: RecordedCall[]) =>
  calls.filter((c) => c.name === "write_section");

function field(opts: {
  body: () => string;
  handler: (args: Record<string, unknown>) => {
    isError?: boolean;
    structuredContent?: Record<string, unknown>;
  };
}) {
  const fake = fakeAdapter((name, args) =>
    name === "write_section" ? opts.handler(args) : { structuredContent: {} },
  );
  const errors: string[] = [];
  let stale = 0;
  let actions!: MarkdownActions;
  const ui = (initialBody: string) => (
    <MarkdownField
      adapter={fake.adapter}
      file="a.md"
      sectionId="sec-aaa111"
      initialBody={initialBody}
      level={2}
      confirmed={false}
      onSaved={() => {}}
      onError={(m) => errors.push(m)}
      onStale={() => (stale += 1)}
      readBody={opts.body}
      renderActions={(a) => {
        actions = a;
        return null;
      }}
    />
  );
  const view = render(ui("Text."));
  return {
    calls: fake.calls,
    errors,
    stale: () => stale,
    actions: () => actions,
    reload: (initialBody: string) => view.rerender(ui(initialBody)),
  };
}

const changedError = {
  isError: true,
  structuredContent: {
    error: {
      code: "section_changed",
      message: "changed",
      reason: "section_changed",
      params: { section: "sec-aaa111", file: "a.md" },
    },
  },
};

describe("the base a save sends", () => {
  it("is the stored text the editing started from", async () => {
    const f = field({
      body: () => "Neu.",
      handler: () => ({ structuredContent: { commit: "c1", body: "Neu." } }),
    });
    await act(async () => {
      await f.actions().save();
    });
    expect(writes(f.calls)[0]!.args).toMatchObject({
      body: "Neu.",
      base_body: "Text.",
    });
  });

  it("after an own save it is the text the server wrote, also while the host has not reloaded yet", async () => {
    // Without this, the person's own save would come back as someone
    // else's change on the next save: the prop still says "Text.".
    let next = "Neu.";
    const f = field({
      body: () => next,
      handler: (args) => ({
        structuredContent: { commit: "c", body: String(args["body"]) },
      }),
    });
    await act(async () => {
      await f.actions().save();
    });
    next = "Neuer.";
    await act(async () => {
      await f.actions().save();
    });
    expect(writes(f.calls)[1]!.args["base_body"]).toBe("Neu.");
    // The other half: once the host reloads, the stored text is the base.
    f.reload("Neuer.");
    next = "Am neusten.";
    await act(async () => {
      await f.actions().save();
    });
    expect(writes(f.calls)[2]!.args["base_body"]).toBe("Neuer.");
  });
});

describe("when someone else saved in between", () => {
  it("nothing is reported as an error; the host reloads and both versions are shown", async () => {
    const f = field({ body: () => "Meins.", handler: () => changedError });
    let saved: boolean | undefined;
    await act(async () => {
      saved = await f.actions().save();
    });
    expect(saved).toBe(false);
    expect(f.errors).toEqual([]);
    expect(f.stale()).toBe(1);
    f.reload("Fremd.");
    expect(
      screen.getByText("Someone else changed this section in the meantime"),
    ).toBeTruthy();
    expect(screen.getByTestId("changed-stored").textContent).toBe("Fremd.");
    expect(screen.getByTestId("changed-mine").textContent).toBe("Meins.");
  });

  it("«Save my version» saves over the text just shown, and only that one", async () => {
    let refuse = true;
    const f = field({
      body: () => "Meins.",
      handler: () =>
        refuse
          ? changedError
          : { structuredContent: { commit: "c", body: "Meins." } },
    });
    await act(async () => {
      await f.actions().save();
    });
    f.reload("Fremd.");
    refuse = false;
    await act(async () => {
      fireEvent.click(screen.getByText("Save my version"));
    });
    expect(writes(f.calls)[1]!.args).toMatchObject({
      body: "Meins.",
      base_body: "Fremd.",
    });
    expect(
      screen.queryByText("Someone else changed this section in the meantime"),
    ).toBeNull();
  });

  it("an error other than section_changed is still a plain error", async () => {
    const f = field({
      body: () => "Meins.",
      handler: () => ({
        isError: true,
        structuredContent: { error: { message: "no" } },
      }),
    });
    await act(async () => {
      await f.actions().save();
    });
    expect(f.errors).toHaveLength(1);
    expect(f.stale()).toBe(0);
    expect(
      screen.queryByText("Someone else changed this section in the meantime"),
    ).toBeNull();
  });
});

describe("turning a heading in the text into a section (promote_heading)", () => {
  it("sends the base too, and a refusal shows both versions", async () => {
    const fake = fakeAdapter((name) =>
      name === "promote_heading" ? changedError : { structuredContent: {} },
    );
    let stale = 0;
    let actions!: MarkdownActions;
    render(
      <MarkdownField
        adapter={fake.adapter}
        file="a.md"
        sectionId="sec-aaa111"
        initialBody="Text."
        level={2}
        confirmed={false}
        onSaved={() => {}}
        onError={() => {}}
        onStale={() => (stale += 1)}
        readBody={() => "Text.\n\n### Neu\n\nMehr."}
        renderActions={(a) => {
          actions = a;
          return null;
        }}
      />,
    );
    await act(async () => {
      await actions.save();
    });
    // The heading question first; then «Create as new section».
    await act(async () => {
      fireEvent.click(screen.getByText("Create as new section"));
    });
    const promote = fake.calls.find((c) => c.name === "promote_heading")!;
    expect(promote.args["base_body"]).toBe("Text.");
    expect(stale).toBe(1);
    expect(
      screen.getByText("Someone else changed this section in the meantime"),
    ).toBeTruthy();
  });
});
