import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SectionDerived, SectionState } from "../src/lib/adapter.js";
import { CurateTermConfirm } from "../src/lib/ui/CurateTermConfirm.js";
import { filterTerms, findTerm } from "../src/lib/ui/TermCombobox.js";
import { AxesPanel } from "../src/panels/AxesPanel.js";
import { fakeAdapter, type RecordedCall, setupUser } from "./helpers.js";

afterEach(() => cleanup());

/**
 * A fake adapter records every tool call, proving that each mutation is an MCP
 * tool call the agent could make too (E-editor-writes-through-mcp).
 */

const baseState: SectionState = {
  id: "sec-b1e8d4",
  classification: "internal",
  validity: "current",
  tier: "recommended",
  curation: "human_only",
};

// Trust is derived by the server since taflux-okf/1 and passed alongside the
// state; it was `trust: "unconfirmed"` in the state before.
const baseDerived: SectionDerived = {
  trust: "unconfirmed",
  okf: "unverified",
  hash: "sha256:0",
};

describe("AxesPanel writes through set_section_state (E-editor-writes-through-mcp)", () => {
  it("changing an axis calls set_section_state with the patch", async () => {
    const { adapter, calls } = fakeAdapter((_n, args) => ({
      structuredContent: {
        state: { ...baseState, tier: (args.patch as SectionState).tier },
      },
    }));
    render(
      <AxesPanel
        adapter={adapter}
        file="auth.md"
        state={baseState}
        derived={baseDerived}
        siblingIds={[{ id: "sec-a01f22", title: "Overview" }]}
        onChanged={() => {}}
        onError={() => {}}
      />,
    );
    fireEvent.change(screen.getByLabelText("Bindingness"), {
      target: { value: "binding" },
    });
    await waitFor(() => expect(calls.length).toBe(1));
    expect(calls[0]!.name).toBe("set_section_state");
    expect((calls[0]!.args.patch as SectionState).tier).toBe("binding");
    // With the value shown before the change (ADR 0019): if someone else
    // changed the tier since, the server writes nothing.
    expect(calls[0]!.args.base).toEqual({ tier: "recommended" });
  });

  // Where a rule holds is set at its bundle only (ADR 0049, point 2), no
  // choice «Holds» here; tested the other way round, so that bringing the
  // choice back is a visible change (docs/arbeitsweise.md#tfx-277dd97).
  it("offers no choice where the rule holds: that is set at the bundle", () => {
    const { adapter } = fakeAdapter(() => ({ structuredContent: {} }));
    render(
      <AxesPanel
        adapter={adapter}
        file="auth.md"
        state={{ ...baseState, scope: "local" }}
        derived={baseDerived}
        siblingIds={[]}
        onChanged={() => {}}
        onError={() => {}}
      />,
    );
    expect(screen.queryByLabelText("Holds")).toBeNull();
    expect(screen.queryByText("beyond this bundle")).toBeNull();
  });

  it("shows trust but never sets it: confirming lives in one place only", () => {
    // Confirming happens in the note card, which shows the pending edges first.
    const { adapter } = fakeAdapter(() => ({ structuredContent: {} }));
    render(
      <AxesPanel
        adapter={adapter}
        file="auth.md"
        state={baseState}
        derived={baseDerived}
        siblingIds={[]}
        onChanged={() => {}}
        onError={() => {}}
      />,
    );
    expect(screen.getByText("unconfirmed")).toBeTruthy();
    expect(screen.queryByText("Confirmed")).toBeNull();
  });

  it("surfaces a rejected change through onError (agent-only guard visible to user)", async () => {
    const onError = vi.fn();
    const { adapter } = fakeAdapter(() => ({
      isError: true,
      structuredContent: {
        error: { message: "lowering classification is human-only" },
      },
    }));
    render(
      <AxesPanel
        adapter={adapter}
        file="auth.md"
        state={baseState}
        derived={baseDerived}
        siblingIds={[]}
        onChanged={() => {}}
        onError={onError}
      />,
    );
    fireEvent.change(screen.getByLabelText("Classification"), {
      target: { value: "public" },
    });
    await waitFor(() => expect(onError).toHaveBeenCalledWith("lowering classification is human-only"));
  });
});

/**
 * The Kind field (Ark combobox pilot). What it must never do: take an
 * uncurated term over without a separate confirmation, or write on blur.
 */
describe("the Kind field commits only on purpose", () => {
  const typed: SectionState = { ...baseState, type: "unknown_type" };
  const KNOWN = ["guideline", "test", "testcase"];

  function setup(opts: { knownTypes?: string[]; onNotice?: (m: string) => void } = {}) {
    const made = fakeAdapter(() => ({ structuredContent: {} }));
    const user = setupUser();
    const props = {
      adapter: made.adapter,
      file: "a.md",
      derived: baseDerived,
      siblingIds: [],
      knownTypes: opts.knownTypes ?? KNOWN,
      onChanged: () => {},
      onError: () => {},
      ...(opts.onNotice ? { onNotice: opts.onNotice } : {}),
    };
    const view = render(<AxesPanel {...props} state={typed} />);
    const field = screen.getByLabelText("Kind") as HTMLInputElement;
    return { ...made, user, field, view, props };
  }

  async function typeInto(
    user: ReturnType<typeof userEvent.setup>,
    field: HTMLInputElement,
    text: string,
  ): Promise<void> {
    await user.clear(field);
    await user.type(field, text);
  }

  // React opens the list in two steps, each put off to the next free moment.
  // The pause Testing Library makes after typing can end before them on a
  // busy computer, so a test waits for the list. A browser always takes its
  // turn between two keys.
  const list = () => screen.findByRole("listbox");

  const written = (calls: RecordedCall[]) => calls.filter((c) => c.name === "set_section_state");
  const confirmBox = () => screen.queryByRole("group", { name: "Unknown type" });

  it("picking a curated entry writes it", async () => {
    const { user, field, calls } = setup();
    await typeInto(user, field, "guid");
    await user.click(await screen.findByRole("option", { name: "guideline" }));
    await waitFor(() => expect(written(calls).length).toBe(1));
    expect(written(calls)[0]!.args).toMatchObject({
      patch: { type: "guideline" },
    });
  });

  it("Enter on an uncurated term writes nothing and opens the confirmation", async () => {
    const { user, field, calls } = setup();
    await typeInto(user, field, "aaa");
    await user.keyboard("{Enter}");
    expect(confirmBox()).toBeTruthy();
    expect(calls.length).toBe(0);
  });

  it("blur on a curated term writes nothing and keeps the draft as unsaved", async () => {
    const { user, field, calls } = setup();
    await typeInto(user, field, "guideline");
    await user.click(document.body);
    expect(field.value).toBe("guideline");
    expect(field.hasAttribute("data-dirty")).toBe(true);
    expect(screen.getByText("Set")).toBeTruthy();
    expect(calls.length).toBe(0);
  });

  it("blur on an uncurated term writes nothing, asks nothing, and flags it", async () => {
    const { user, field, calls } = setup();
    await typeInto(user, field, "aaa");
    await user.click(document.body);
    expect(field.value).toBe("aaa");
    expect(confirmBox()).toBeNull();
    expect(screen.getByText("not curated")).toBeTruthy();
    expect(field.getAttribute("aria-describedby")).toBe(screen.getByText("not curated").id);
    expect(calls.length).toBe(0);
  });

  it("matches regardless of case and writes the curated spelling", async () => {
    const { user, field, calls } = setup();
    await typeInto(user, field, "Guideline");
    // Not flagged: it is a curated term, only spelled differently.
    expect(screen.queryByText("not curated")).toBeNull();
    await user.keyboard("{Escape}"); // close the list, keep the text
    await user.keyboard("{Enter}");
    await waitFor(() => expect(written(calls).length).toBe(1));
    expect(written(calls)[0]!.args).toMatchObject({
      patch: { type: "guideline" },
    });
    expect(confirmBox()).toBeNull();
  });

  it("keeps longer terms that start with the typed text in view", async () => {
    const { user, field } = setup();
    await typeInto(user, field, "test");
    const names = within(await list())
      .getAllByRole("option")
      .map((o) => o.textContent);
    expect(names).toEqual(["test", "testcase"]);
  });

  it("the hint entry only opens the confirmation", async () => {
    const { user, field, calls } = setup();
    await typeInto(user, field, "aaa");
    await user.click(await screen.findByRole("option", { name: /"aaa" is not a curated type/ }));
    expect(confirmBox()).toBeTruthy();
    expect(field.value).toBe("aaa");
    expect(calls.length).toBe(0);
  });

  it("confirming curates first, then writes", async () => {
    const { user, field, calls } = setup();
    await typeInto(user, field, "aaa");
    await user.click(screen.getByText("Set"));
    await user.click(screen.getByText('Curate "aaa" and use it'));
    await waitFor(() => expect(written(calls).length).toBe(1));
    expect(calls.map((c) => c.name)).toEqual(["add_vocabulary_term", "set_section_state"]);
    expect(calls[0]!.args).toEqual({ kind: "type", term: "aaa" });
  });

  it("the confirmation starts on Cancel, and Cancel returns to the field", async () => {
    const { user, field, calls } = setup();
    await typeInto(user, field, "aaa");
    await user.click(screen.getByText("Set"));
    expect(document.activeElement).toBe(screen.getByText("Cancel"));
    // The combobox (Ark/Zag) gives focus back to the field one frame
    // (~20 ms) after its list closes — `setFinalFocus`, scheduled through
    // `raf`. The box must hold «Cancel» through that window, or keyboard
    // and screen-reader users end up in the field while the question is
    // open. The wait is
    // real time on purpose: the restore is a timer, and this assertion
    // must run after it fired.
    await new Promise((r) => setTimeout(r, 60));
    expect(document.activeElement).toBe(screen.getByText("Cancel"));
    // The list is out of the way while the decision is pending.
    expect(field.getAttribute("aria-expanded")).toBe("false");
    await user.click(screen.getByText("Cancel"));
    expect(confirmBox()).toBeNull();
    expect(document.activeElement).toBe(field);
    // Nothing happened: the draft is still there to be corrected.
    expect(field.value).toBe("aaa");
    expect(calls.length).toBe(0);
  });

  it("Escape inside the confirmation cancels it", async () => {
    const { user, field, calls } = setup();
    await typeInto(user, field, "aaa");
    await user.click(screen.getByText("Set"));
    await user.keyboard("{Escape}");
    expect(confirmBox()).toBeNull();
    expect(document.activeElement).toBe(field);
    expect(calls.length).toBe(0);
  });

  it("Escape closes the list first and resets the draft second", async () => {
    const { user, field } = setup();
    await typeInto(user, field, "gui");
    await waitFor(() => expect(field.getAttribute("aria-expanded")).toBe("true"));
    await user.keyboard("{Escape}");
    // The list closes after the key event, not within it, and setupUser
    // waits for no timer after a key: wait for it here.
    await waitFor(() => expect(field.getAttribute("aria-expanded")).toBe("false"));
    expect(field.value).toBe("gui");
    await user.keyboard("{Escape}");
    expect(field.value).toBe("unknown_type");
    expect(screen.queryByText("Set")).toBeNull();
  });

  it("arrow keys move the highlight, announced via aria-activedescendant", async () => {
    const { user, field, calls } = setup();
    await typeInto(user, field, "t");
    await list();
    await user.keyboard("{ArrowDown}");
    const first = screen.getByRole("option", { name: "test" });
    await waitFor(() => expect(field.getAttribute("aria-activedescendant")).toBe(first.id));
    expect(first.hasAttribute("data-highlighted")).toBe(true);
    await user.keyboard("{ArrowDown}");
    const second = screen.getByRole("option", { name: "testcase" });
    await waitFor(() => expect(field.getAttribute("aria-activedescendant")).toBe(second.id));
    await user.keyboard("{Enter}");
    await waitFor(() => expect(written(calls).length).toBe(1));
    expect(written(calls)[0]!.args).toMatchObject({
      patch: { type: "testcase" },
    });
  });

  it("the list is named by the field label", async () => {
    const { user, field } = setup();
    await typeInto(user, field, "g");
    expect(await screen.findByRole("listbox", { name: "Kind" })).toBeTruthy();
  });

  it("an unsaved draft is dropped on switching section, with a notice", async () => {
    const notices: string[] = [];
    const { user, field, view, props, calls } = setup({
      onNotice: (m) => notices.push(m),
    });
    await typeInto(user, field, "aaa");
    view.rerender(<AxesPanel {...props} state={{ ...typed, id: "sec-other", type: "guideline" }} />);
    expect(notices).toEqual(['Unsaved change to "Kind" discarded']);
    expect((screen.getByRole("combobox", { name: "Kind" }) as HTMLInputElement).value).toBe("guideline");
    expect(calls.length).toBe(0);
  });

  it("closing the section with an unsaved draft says so too", async () => {
    const notices: string[] = [];
    const { user, field, view } = setup({ onNotice: (m) => notices.push(m) });
    await typeInto(user, field, "aaa");
    view.unmount();
    expect(notices.length).toBe(1);
  });

  it("no notice without a draft, nor after the draft was written", async () => {
    const notices: string[] = [];
    const { user, field, view, calls } = setup({
      onNotice: (m) => notices.push(m),
    });
    await typeInto(user, field, "guideline");
    await user.keyboard("{Escape}{Enter}");
    await waitFor(() => expect(written(calls).length).toBe(1));
    // The new state has not arrived yet; the draft is still not "unsaved".
    view.unmount();
    expect(notices).toEqual([]);
  });

  it("the confirmation lists similar curated terms before curating, when given", () => {
    const used: string[] = [];
    render(
      <CurateTermConfirm
        term="aaa"
        noneCurated={false}
        busy={false}
        similar={[{ term: "guideline", note: "used 12×" }]}
        onCurate={() => {}}
        onUseExisting={(t) => used.push(t)}
        onCancel={() => {}}
      />,
    );
    const useBtn = screen.getByText('Use "guideline" instead');
    const curateBtn = screen.getByText('Curate "aaa" and use it');
    // Listed before the curate button, as an equal choice.
    expect(useBtn.compareDocumentPosition(curateBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(useBtn);
    expect(used).toEqual(["guideline"]);
  });
});

describe("term matching", () => {
  it("filters by substring, ignoring case, prefix matches first", () => {
    expect(filterTerms(["contest", "test", "Testcase", "other"], "TEST")).toEqual(["test", "Testcase", "contest"]);
    expect(filterTerms(["a", "b"], "  ")).toEqual(["a", "b"]);
  });

  it("finds the curated spelling, ignoring case and surrounding space", () => {
    expect(findTerm(["guideline"], "  Guideline ")).toBe("guideline");
    expect(findTerm(["guideline"], "guide")).toBeUndefined();
    expect(findTerm(["guideline"], "")).toBeUndefined();
  });
});
