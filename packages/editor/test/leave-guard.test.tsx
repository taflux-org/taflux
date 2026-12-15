import { describe, it, expect, afterEach, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useEffect, useRef, type ReactNode, type JSX } from "react";
import {
  LeaveGuardProvider,
  useLeaveGuard,
  useLeaveGuardState,
  type DirtyWork,
  type LeaveGuard,
} from "../src/lib/leave-guard.js";
import { NotePanel } from "../src/panels/NotePanel.js";
import {
  MarkdownField,
  type MarkdownActions,
} from "../src/panels/MarkdownField.js";
import { fakeAdapter } from "./helpers.js";

afterEach(() => cleanup());

/**
 * Unsaved text is never dropped by moving on.
 *
 * What held before: every way out of the section in work unmounted its
 * editor and the text with it, without a question — most visibly after
 * «+ Section after», which opened the new section.
 *
 * Milkdown does not run in jsdom, so a section never becomes dirty here by
 * typing. The tests register the dirty state themselves, through the same
 * guard the panel uses, and check the rest from the outside: which ways out
 * ask, and what each answer does.
 */

/** Gives the test a handle on the guard, inside the same provider. */
function Harness(props: {
  children: ReactNode;
  onGuard: (g: LeaveGuard) => void;
}): JSX.Element {
  const guard = useLeaveGuardState();
  props.onGuard(guard);
  return (
    <LeaveGuardProvider value={guard}>{props.children}</LeaveGuardProvider>
  );
}

/** Registers dirty work while mounted, as the section in work does. */
function Dirty(props: { work: DirtyWork }): null {
  const { register } = useLeaveGuard();
  const work = useRef(props.work);
  useEffect(() => {
    register(work.current);
    return () => register(null);
  }, [register]);
  return null;
}

function fakeWork(sectionId: string, saves: boolean[] = [true]) {
  const calls = { save: 0, discard: 0, reveal: 0 };
  const work: DirtyWork = {
    sectionId,
    title: "Erster",
    reveal: () => {
      calls.reveal++;
    },
    save: async () => {
      const ok = saves[calls.save] ?? true;
      calls.save++;
      return ok;
    },
    discard: () => {
      calls.discard++;
    },
  };
  return { work, calls };
}

// ---- the guard itself -------------------------------------------------------

describe("the guard", () => {
  function setup(saves?: boolean[]) {
    let g!: LeaveGuard;
    const { work, calls } = fakeWork("sec-a", saves);
    const view = render(
      <Harness onGuard={(x) => (g = x)}>
        <Dirty work={work} />
      </Harness>,
    );
    return { guard: () => g, calls, view };
  }

  it("runs at once when nothing is unsaved", () => {
    let g!: LeaveGuard;
    render(<Harness onGuard={(x) => (g = x)}>{null}</Harness>);
    const go = vi.fn();
    act(() => g.guard(go));
    expect(go).toHaveBeenCalledTimes(1);
    expect(g.question).toBeNull();
  });

  it("asks when something is unsaved, and «keep editing» goes nowhere", async () => {
    const { guard, calls } = setup();
    const go = vi.fn();
    act(() => guard().guard(go));
    expect(guard().question).toEqual({
      sectionId: "sec-a",
      title: "Erster",
      busy: false,
    });
    act(() => guard().answer("cancel"));
    expect(go).not.toHaveBeenCalled();
    // «Keep editing» takes the person back to the text — once the modal is
    // closed, so its focus trap does not take the focus back.
    expect(calls.reveal).toBe(0);
    await waitFor(() =>
      expect(calls).toEqual({ save: 0, discard: 0, reveal: 1 }),
    );
    expect(guard().question).toBeNull();
  });

  it("discard drops the text, then goes", () => {
    const { guard, calls } = setup();
    const go = vi.fn();
    act(() => guard().guard(go));
    act(() => guard().answer("discard"));
    expect(calls.discard).toBe(1);
    expect(go).toHaveBeenCalledTimes(1);
    // Going on, not back: no scroll to the section being left.
    expect(calls.reveal).toBe(0);
  });

  it("save goes only after the save succeeded", async () => {
    const { guard, calls } = setup([true]);
    const go = vi.fn();
    act(() => guard().guard(go));
    act(() => guard().answer("save"));
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    expect(calls.save).toBe(1);
    expect(calls.reveal).toBe(0);
  });

  it("a failed save stays: the question closes, nothing happens", async () => {
    const { guard, calls } = setup([false]);
    const go = vi.fn();
    act(() => guard().guard(go));
    act(() => guard().answer("save"));
    await waitFor(() => expect(calls.save).toBe(1));
    await waitFor(() => expect(guard().question).toBeNull());
    expect(go).not.toHaveBeenCalled();
    // The reason is at the section: that is where the person is taken.
    expect(calls.reveal).toBe(1);
    // Still unsaved: the next way out asks again.
    act(() => guard().guard(go));
    expect(guard().question).not.toBeNull();
  });

  it("asks the browser before the tab closes, only while unsaved", () => {
    const { view } = setup();
    const unsaved = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unsaved);
    expect(unsaved.defaultPrevented).toBe(true);
    view.rerender(<Harness onGuard={() => {}}>{null}</Harness>);
    cleanup();
    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
  });
});

// ---- the ways out of the note panel -----------------------------------------

const section = (id: string, title: string, depth = 2) => ({
  id,
  title,
  depth,
  body: "Text.",
  state: {
    id: id,
    validity: "current",
    curation: "human_only",
    classification: "internal",
  },
  derived: { trust: "unconfirmed", okf: "unverified", hash: "sha256:0" },
});

const NOTE = {
  file: "a.md",
  frontmatter: {},
  sections: [section("sec-aaa111", "Erster"), section("sec-bbb222", "Zweiter")],
};

function renderDirtyNote(saves?: boolean[]) {
  const { adapter } = fakeAdapter(() => ({ structuredContent: {} }));
  const focused: string[] = [];
  const { work, calls } = fakeWork("sec-aaa111", saves);
  render(
    <Harness onGuard={() => {}}>
      <Dirty work={work} />
      <NotePanel
        adapter={adapter}
        note={NOTE as never}
        activeSectionId="sec-aaa111"
        onSectionFocus={(id) => focused.push(id)}
        onMutated={() => {}}
        onToast={() => {}}
      />
    </Harness>,
  );
  return { focused, calls };
}

/**
 * The question is a modal now. What held before: an inline box above the
 * section's actions that scrolled itself into view, so a click far below
 * threw the page back up to the section being left.
 */
const QUESTION = { name: "Unsaved changes in “Erster”" };
const question = () => screen.queryByRole("alertdialog", QUESTION);
/** Ark opens the dialog a tick later (presence); wait for it. */
const asked = () => screen.findByRole("alertdialog", QUESTION);

describe("every way out of the section asks first", () => {
  it("another section: asks, «keep editing» stays", async () => {
    const { focused, calls } = renderDirtyNote();
    fireEvent.click(screen.getByText("Zweiter"));
    await asked();
    expect(focused).toEqual([]);
    fireEvent.click(screen.getByText("Keep editing"));
    await waitFor(() => expect(question()).toBeNull());
    expect(focused).toEqual([]);
    expect(calls).toEqual({ save: 0, discard: 0, reveal: 1 });
  });

  it("another section: «discard» drops the text and goes there", async () => {
    const { focused, calls } = renderDirtyNote();
    fireEvent.click(screen.getByText("Zweiter"));
    fireEvent.click(await screen.findByText("Discard"));
    expect(calls.discard).toBe(1);
    expect(focused).toEqual(["sec-bbb222"]);
  });

  it("«+ Section after»: the dialog opens only after the save succeeded", async () => {
    renderDirtyNote([true]);
    fireEvent.click(screen.getByText("+ Section after"));
    await asked();
    expect(screen.queryByRole("group", { name: "New section" })).toBeNull();
    fireEvent.click(screen.getByText("Save"));
    await screen.findByRole("group", { name: "New section" });
  });

  it("«+ Subsection» with a refused save: no dialog, the text stays", async () => {
    const { calls } = renderDirtyNote([false]);
    fireEvent.click(screen.getByText("+ Subsection"));
    fireEvent.click(await screen.findByText("Save"));
    await waitFor(() => expect(calls.save).toBe(1));
    await waitFor(() => expect(question()).toBeNull());
    expect(screen.queryByRole("group", { name: "New subsection" })).toBeNull();
    expect(calls.discard).toBe(0);
  });

  it("«+ New section» at the end and «Move…» ask too", async () => {
    renderDirtyNote();
    fireEvent.click(screen.getByText("+ New section"));
    await asked();
    fireEvent.click(screen.getByText("Keep editing"));
    fireEvent.click(screen.getByText("Move…"));
    await asked();
    expect(screen.queryByRole("group", { name: "Move this note" })).toBeNull();
  });

  it("Escape is «keep editing», and focus starts there", async () => {
    const { focused } = renderDirtyNote();
    fireEvent.click(screen.getByText("Zweiter"));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Keep editing" }),
      ),
    );
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(question()).toBeNull());
    expect(focused).toEqual([]);
  });

  it("is a modal over the page, not a box in the section", async () => {
    renderDirtyNote();
    fireEvent.click(screen.getByText("Zweiter"));
    const dialog = await asked();
    expect(dialog.closest(".nsec")).toBeNull();
    expect(dialog.closest(".scrim")).not.toBeNull();
  });

  it("nothing unsaved: no question, straight there", async () => {
    const { adapter } = fakeAdapter(() => ({ structuredContent: {} }));
    const focused: string[] = [];
    render(
      <NotePanel
        adapter={adapter}
        note={NOTE as never}
        activeSectionId="sec-aaa111"
        onSectionFocus={(id) => focused.push(id)}
        onMutated={() => {}}
        onToast={() => {}}
      />,
    );
    fireEvent.click(screen.getByText("Zweiter"));
    await waitFor(() => expect(question()).toBeNull());
    expect(focused).toEqual(["sec-bbb222"]);
  });
});

// ---- saving reports whether it stored the text --------------------------------

describe("save tells the guard whether the text is stored", () => {
  function field(body: string, isError = false) {
    const { adapter } = fakeAdapter((name) =>
      name === "write_section"
        ? isError
          ? { isError: true, structuredContent: { error: { message: "no" } } }
          : { structuredContent: { commit: "abc1234" } }
        : { structuredContent: {} },
    );
    let actions!: MarkdownActions;
    render(
      <MarkdownField
        adapter={adapter}
        file="a.md"
        sectionId="sec-aaa111"
        initialBody="Text."
        level={2}
        confirmed={false}
        onSaved={() => {}}
        onError={() => {}}
        readBody={() => body}
        renderActions={(a) => {
          actions = a;
          return null;
        }}
      />,
    );
    return () => actions;
  }

  it("true when stored", async () => {
    const actions = field("Neu.");
    await expect(actions().save()).resolves.toBe(true);
  });

  it("false when the server refuses", async () => {
    const actions = field("Neu.", true);
    await expect(actions().save()).resolves.toBe(false);
  });

  it("false when the body holds a heading, and the heading question is shown", async () => {
    const actions = field("Neu.\n\n## Noch einer\n\nText");
    let result: boolean | undefined;
    await act(async () => {
      result = await actions().save();
    });
    expect(result).toBe(false);
    expect(screen.getByText("This body contains a heading")).toBeTruthy();
  });
});
