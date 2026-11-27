import { describe, it, expect, afterEach } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  CreateSection,
  type SectionAnchor,
} from "../src/panels/CreateSection.js";
import { NotePanel } from "../src/panels/NotePanel.js";
import userEvent from "@testing-library/user-event";
import { fakeAdapter, type RecordedCall } from "./helpers.js";

afterEach(() => cleanup());

/**
 * Adding a section: one dialog, reached from visible buttons, that writes
 * nothing until the text is saved.
 *
 * What held before: «New section after» sat behind «…», always created an h2
 * (a child behind an h1, a jump up behind an h3), had a plain textarea, sent
 * `classification: internal` unseen and offered a «Meant for» bundle that the
 * server ignores for an existing note.
 */

const ANCHOR: SectionAnchor = {
  id: "sec-aaa111",
  title: "Zusammenfassung",
  depth: 2,
  type: "principle",
  classification: "confidential",
};

const created = () => ({
  structuredContent: { section_id: "sec-new001", commit: "abc1234" },
});

function renderDialog(opts: {
  anchor?: SectionAnchor;
  placement?: "sibling" | "child";
  body?: string;
}) {
  const fake = fakeAdapter((name) =>
    name === "create_section" ? created() : { structuredContent: {} },
  );
  const toasts: string[] = [];
  const createdIds: string[] = [];
  render(
    <CreateSection
      adapter={fake.adapter}
      file="a.md"
      {...(opts.anchor ? { anchor: opts.anchor } : {})}
      placement={opts.placement ?? "sibling"}
      onClose={() => {}}
      onCreated={(id) => createdIds.push(id)}
      onToast={(m) => toasts.push(m)}
      readBody={() => opts.body ?? "Text."}
    />,
  );
  return { ...fake, toasts, createdIds };
}

const creates = (calls: RecordedCall[]) =>
  calls.filter((c) => c.name === "create_section");

describe("the section dialog", () => {
  it("names its fields with labels, has no text area and no «Meant for»", () => {
    renderDialog({ anchor: ANCHOR });
    // Labels, not placeholders: the type is prefilled and would be nameless.
    expect(screen.getByLabelText("Title")).toBeTruthy();
    expect((screen.getByLabelText("Type") as HTMLInputElement).value).toBe(
      "principle",
    );
    expect(document.querySelector(".create-section textarea")).toBeNull();
    expect(screen.queryByText(/Meant for/i)).toBeNull();
  });

  it("writes nothing on the form step; the text comes after", () => {
    const { calls } = renderDialog({ anchor: ANCHOR });
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Neu" },
    });
    fireEvent.click(screen.getByText("Continue to text"));
    expect(screen.getByText("New section — not saved yet")).toBeTruthy();
    expect(creates(calls)).toHaveLength(0);
  });

  it("a subsection: placement child, the anchor's level and type inherited, no bundle", async () => {
    const { calls, createdIds } = renderDialog({
      anchor: ANCHOR,
      placement: "child",
    });
    expect(screen.getByText("New subsection")).toBeTruthy();
    // The level is a preview; it is never sent.
    expect(
      screen.getByText("Subsection of “Zusammenfassung”, level 3"),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Confidentiality: confidential, taken from “Zusammenfassung”.",
      ),
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Details" },
    });
    fireEvent.click(screen.getByText("Continue to text"));
    fireEvent.click(screen.getByText("Create section"));
    await waitFor(() => expect(createdIds).toEqual(["sec-new001"]));
    const args = creates(calls)[0]!.args;
    expect(args).toMatchObject({
      file: "a.md",
      title: "Details",
      body: "Text.",
      type: "principle",
      classification: "confidential",
      after_section_id: "sec-aaa111",
      placement: "child",
    });
    expect(args).not.toHaveProperty("target_bundle");
    expect(args).not.toHaveProperty("depth");
  });

  it("an anchor without a classification passes on secret, as the store reads it", async () => {
    const { calls } = renderDialog({
      anchor: { id: "sec-bbb222", title: "Alt", depth: 1 },
    });
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Neu" },
    });
    fireEvent.click(screen.getByText("Continue to text"));
    fireEvent.click(screen.getByText("Create section"));
    await waitFor(() => expect(creates(calls)).toHaveLength(1));
    expect(creates(calls)[0]!.args["classification"]).toBe("secret");
    // A placeholder type is not inherited; without one it stays guideline.
    expect(creates(calls)[0]!.args["type"]).toBe("guideline");
  });

  it("an empty note: appended, internal, no anchor and no placement", async () => {
    const { calls } = renderDialog({});
    expect(screen.getByText("At the end of the note, level 2")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Erster" },
    });
    fireEvent.click(screen.getByText("Continue to text"));
    fireEvent.click(screen.getByText("Create section"));
    await waitFor(() => expect(creates(calls)).toHaveLength(1));
    const args = creates(calls)[0]!.args;
    expect(args["classification"]).toBe("internal");
    expect(args).not.toHaveProperty("after_section_id");
    expect(args).not.toHaveProperty("placement");
  });

  // Since 2026-11-13: a type the vocabulary does not know is caught before
  // the text. Before, it came up only at «Create section», as the vocabulary
  // question after the text was written.
  it("an unknown type is caught at «Continue to text», and can be changed or kept", async () => {
    const fake = fakeAdapter((name) =>
      name === "list_vocabulary"
        ? {
            structuredContent: {
              terms: [
                { kind: "type", term: "guideline", synonyms: ["richtlinie"] },
                { kind: "type", term: "policy" },
                { kind: "tag", term: "aaaa" },
              ],
            },
          }
        : { structuredContent: {} },
    );
    render(
      <CreateSection
        adapter={fake.adapter}
        file="a.md"
        anchor={ANCHOR}
        placement="sibling"
        onClose={() => {}}
        onCreated={() => {}}
        onToast={() => {}}
        readBody={() => "Text."}
      />,
    );
    await waitFor(() =>
      expect(fake.calls.some((c) => c.name === "list_vocabulary")).toBe(true),
    );
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Neu" },
    });
    const type = screen.getByLabelText("Type") as HTMLInputElement;
    const user = userEvent.setup();
    await user.clear(type);
    await user.type(type, "aaaa");
    fireEvent.click(screen.getByText("Continue to text"));
    // Still the form: the question, with a way back to the field.
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/“aaaa” is not in the vocabulary/);
    expect(document.querySelector(".cs-draft")).toBeNull();
    fireEvent.click(within(alert).getByText("Change type"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(type);
    // A synonym counts as known: on to the text.
    await user.clear(type);
    await user.type(type, "Richtlinie");
    await user.keyboard("{Escape}");
    fireEvent.click(screen.getByText("Continue to text"));
    expect(document.querySelector(".cs-draft")).not.toBeNull();
    // Nothing was written on the way.
    expect(creates(fake.calls)).toEqual([]);
  });

  it("«Continue anyway» keeps the unknown type for the text step", async () => {
    const fake = fakeAdapter((name) =>
      name === "list_vocabulary"
        ? { structuredContent: { terms: [{ kind: "type", term: "policy" }] } }
        : { structuredContent: {} },
    );
    render(
      <CreateSection
        adapter={fake.adapter}
        file="a.md"
        anchor={ANCHOR}
        placement="sibling"
        onClose={() => {}}
        onCreated={() => {}}
        onToast={() => {}}
        readBody={() => "Text."}
      />,
    );
    await waitFor(() =>
      expect(fake.calls.some((c) => c.name === "list_vocabulary")).toBe(true),
    );
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Neu" },
    });
    const user = userEvent.setup();
    const type = screen.getByLabelText("Type");
    await user.clear(type);
    await user.type(type, "aaaa");
    await user.keyboard("{Escape}");
    fireEvent.click(screen.getByText("Continue to text"));
    fireEvent.click(await screen.findByText("Continue anyway"));
    expect(document.querySelector(".cs-draft")?.textContent).toMatch(/aaaa/);
  });

  it("a title is needed before the text step", () => {
    const { calls, toasts } = renderDialog({ anchor: ANCHOR });
    fireEvent.click(screen.getByText("Continue to text"));
    expect(toasts).toEqual(["a new section needs a title"]);
    expect(screen.queryByText("New section — not saved yet")).toBeNull();
    expect(creates(calls)).toHaveLength(0);
  });

  it("refuses an empty text and a text with a heading, and says why", () => {
    for (const [body, said] of [
      ["   ", "a new section needs text"],
      ["Vorher\n\n## Noch einer\n\nText", /contains a heading/],
    ] as const) {
      const { calls } = renderDialog({ anchor: ANCHOR, body });
      fireEvent.change(screen.getByLabelText("Title"), {
        target: { value: "Neu" },
      });
      fireEvent.click(screen.getByText("Continue to text"));
      fireEvent.click(screen.getByText("Create section"));
      expect(screen.getByRole("alert").textContent).toMatch(said);
      expect(creates(calls)).toHaveLength(0);
      cleanup();
    }
  });

  it("goes back to title and type without losing them", () => {
    renderDialog({ anchor: ANCHOR });
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Neu" },
    });
    fireEvent.click(screen.getByText("Continue to text"));
    fireEvent.click(screen.getByText("Change title or type"));
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(
      "Neu",
    );
  });
});

// ---- in the note ------------------------------------------------------------

const section = (
  id: string,
  title: string,
  depth: number,
  extra: Record<string, unknown> = {},
) => ({
  id,
  title,
  depth,
  body: "Text.",
  state: {
    id: id,
    validity: "current",
    curation: "human_only",
    classification: "internal",
    ...extra,
  },
  derived: { trust: "unconfirmed", okf: "unverified", hash: "sha256:0" },
});

const NOTE = {
  file: "a.md",
  frontmatter: {},
  sections: [
    section("sec-aaa111", "A", 2),
    section("sec-aaa222", "A1", 3),
    section("sec-bbb111", "B", 2),
  ],
};

function renderNote(opts: {
  active: string | null;
  note?: typeof NOTE;
  onSectionFocus?: (id: string) => void;
}) {
  const fake = fakeAdapter((name) =>
    name === "create_section" ? created() : { structuredContent: {} },
  );
  const view = render(
    <NotePanel
      adapter={fake.adapter}
      note={(opts.note ?? NOTE) as never}
      activeSectionId={opts.active}
      onSectionFocus={opts.onSectionFocus ?? (() => {})}
      onMutated={() => {}}
      onToast={() => {}}
    />,
  );
  return { ...fake, view };
}

describe("adding a section in the note", () => {
  it("is visible in the action bar, and no longer behind «…»", async () => {
    renderNote({ active: "sec-aaa111" });
    expect(screen.getByText("+ Section after")).toBeTruthy();
    expect(screen.getByText("+ Subsection")).toBeTruthy();
    fireEvent.click(await screen.findByLabelText("More actions"));
    await screen.findByText("Delete section");
    expect(screen.queryByText("New section after")).toBeNull();
  });

  it("offers no subsection below an h6", () => {
    renderNote({
      active: "sec-deep06",
      note: { ...NOTE, sections: [section("sec-deep06", "Tief", 6)] },
    });
    expect(screen.getByText("+ Section after")).toBeTruthy();
    expect(screen.queryByText("+ Subsection")).toBeNull();
  });

  // Until 2026-11-13: «opens the dialog where the section will land: behind
  // the anchor's subsections» — the box stood in the note, A1 (child of A)
  // before it and B after. Since then it is a modal window over the page
  // (at the user's request), so its place says nothing; the window says
  // where in words instead, and that is what is asserted.
  it("opens a modal window that says where the section will land", async () => {
    renderNote({ active: "sec-aaa111" });
    fireEvent.click(screen.getByText("+ Subsection"));
    const group = await screen.findByRole("group", { name: "New subsection" });
    const window_ = group.closest('[role="dialog"]');
    expect(window_?.getAttribute("aria-modal")).toBe("true");
    expect(within(group).getByText("Subsection of “A”, level 3")).toBeTruthy();
    // Not in the flow of the note any more.
    expect(document.querySelector(".dwrap")!.contains(group)).toBe(false);
  });

  it("«+ New section» at the end is a sibling of the last top-level section", () => {
    renderNote({ active: null });
    fireEvent.click(screen.getByText("+ New section"));
    expect(screen.getByText("After “B”, level 2")).toBeTruthy();
  });

  it("Escape on the form closes it and writes nothing", () => {
    const { calls } = renderNote({ active: "sec-aaa111" });
    fireEvent.click(screen.getByText("+ Section after"));
    const dialog = screen.getByRole("group", { name: "New section" });
    fireEvent.keyDown(within(dialog).getByLabelText("Title"), {
      key: "Escape",
    });
    expect(dialog.isConnected).toBe(false);
    expect(creates(calls)).toHaveLength(0);
  });
});

describe("the new section opens once the note holds it", () => {
  it("not before the reload brings it, then exactly once", async () => {
    const focused: string[] = [];
    const fake = fakeAdapter((name) =>
      name === "create_section" ? created() : { structuredContent: {} },
    );
    const props = {
      adapter: fake.adapter,
      activeSectionId: "sec-aaa111",
      onSectionFocus: (id: string) => focused.push(id),
      onMutated: () => {},
      onToast: () => {},
      readNewSectionBody: () => "Text.",
    };
    const view = render(<NotePanel {...props} note={NOTE as never} />);
    fireEvent.click(screen.getByText("+ Section after"));
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Neu" },
    });
    fireEvent.click(screen.getByText("Continue to text"));
    fireEvent.click(screen.getByText("Create section"));
    await waitFor(() => expect(creates(fake.calls)).toHaveLength(1));
    // Created, but the note in hand does not hold it yet: opening it now
    // would show «section not found» until the reload lands.
    expect(focused).toEqual([]);

    const reloaded = {
      ...NOTE,
      sections: [...NOTE.sections, section("sec-new001", "Neu", 2)],
    };
    view.rerender(<NotePanel {...props} note={reloaded as never} />);
    await waitFor(() => expect(focused).toEqual(["sec-new001"]));
    // And only once: another render does not open it again.
    view.rerender(<NotePanel {...props} note={reloaded as never} />);
    expect(focused).toEqual(["sec-new001"]);
  });
});
