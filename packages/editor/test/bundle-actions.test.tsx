import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { BundleActions, suggestPath } from "../src/panels/BundleActions.js";
import { fakeAdapter } from "./helpers.js";

afterEach(() => cleanup());

/** A File whose text() jsdom will actually resolve. */
function markdownFile(name: string, text: string): File {
  const file = new File([text], name, { type: "text/markdown" });
  Object.defineProperty(file, "text", { value: async () => text });
  return file;
}

const SOURCE = "---\ntitle: Onboarding\ntype: guideline\n---\n\n## Day one\n\nText.\n";

describe("the import form", () => {
  function renderActions(
    handler: Parameters<typeof fakeAdapter>[0] = () => ({
      structuredContent: { sections: [{}, {}] },
    }),
  ): ReturnType<typeof fakeAdapter> {
    const made = fakeAdapter(handler);
    render(<BundleActions adapter={made.adapter} onChanged={() => {}} onToast={() => {}} />);
    fireEvent.click(screen.getByText("Import"));
    return made;
  }

  it("suggests a bundle path from the filename, which stays editable", async () => {
    expect(suggestPath("Onboarding Guide.md")).toBe("internal/imported/onboarding-guide.md");
    // «Ü» as «ue» (ADR 0063), not dropped (`bersicht.md`).
    expect(suggestPath("Übersicht!.md")).toBe("internal/imported/uebersicht.md");

    renderActions();
    fireEvent.change(screen.getByLabelText("Markdown file"), {
      target: { files: [markdownFile("Onboarding Guide.md", SOURCE)] },
    });
    await waitFor(() =>
      expect((screen.getByPlaceholderText(/File name/) as HTMLInputElement).value).toBe(
        "internal/imported/onboarding-guide.md",
      ),
    );
  });

  it("sends the file's text through import_note with the chosen classification", async () => {
    const { calls } = renderActions();
    fireEvent.change(screen.getByLabelText("Markdown file"), {
      target: { files: [markdownFile("onboarding.md", SOURCE)] },
    });
    await waitFor(() => expect((screen.getByPlaceholderText(/File name/) as HTMLInputElement).value).not.toBe(""));
    fireEvent.change(screen.getByLabelText("Classification"), {
      target: { value: "confidential" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));

    await waitFor(() => expect(calls.filter((c) => c.name !== "list_bundles")).toHaveLength(1));
    const imported = calls.find((c) => c.name === "import_note")!;
    expect(imported.args).toMatchObject({
      file: "internal/imported/onboarding.md",
      markdown: SOURCE,
      classification: "confidential",
      // Imports land in the inbox with their destination attached; a human
      // files them. "inbox" here means "no onward destination yet".
      target_bundle: "inbox",
    });
    // Paths often contain personal names, and the history is never rewritten.
    expect(imported.args.source_filename).toBeUndefined();
    expect(imported.args.revision).toBe("onboarding");
    // No type was typed, so none is sent: the file's own frontmatter decides.
    expect(imported.args.type).toBeUndefined();
  });

  async function importFile(result: Record<string, unknown>, name = "onboarding.md", path?: string) {
    const made = renderActions((tool) => ({ structuredContent: tool === "import_note" ? result : {} }));
    fireEvent.change(screen.getByLabelText("Markdown file"), { target: { files: [markdownFile(name, SOURCE)] } });
    const field = screen.getByPlaceholderText(/File name/) as HTMLInputElement;
    await waitFor(() => expect(field.value).not.toBe(""));
    if (path) fireEvent.change(field, { target: { value: path } });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    return made;
  }
  const DONE = { file: "internal/inbox/onboarding.md", type: "guideline", sections: [{}] };

  it("says what was left out, and keeps it on the screen until it is closed", async () => {
    await importFile({
      ...DONE,
      type: "unknown_type",
      review_flag: { reason: "unknown_type" },
      dropped_tags: ["foo", "bar"],
      dropped_fields: ["status", "x-doc-code"],
      dropped_sources: ["#2"],
    });
    const report = await screen.findByText(/^Not everything from the file was taken over/);
    const text = report.parentElement!.textContent!;
    for (const part of ["unknown_type", "foo, bar", "status, x-doc-code", "#2", DONE.file]) {
      expect(text).toContain(part);
    }
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText(/^Not everything/)).toBeNull();
  });

  it("shows no such list when everything arrived", async () => {
    await importFile(DONE);
    await screen.findByText("Rebuild index");
    expect(screen.queryByText(/^Not everything/)).toBeNull();
  });

  it("a reserved name gets another suggestion, and typed anyway it is not sent", async () => {
    expect(suggestPath("log.md")).toBe("internal/imported/log-note.md");
    const { calls } = await importFile(DONE, "log.md", "log.md");
    await waitFor(() => expect(calls.some((c) => c.name === "list_bundles")).toBe(true));
    expect(calls.some((c) => c.name === "import_note")).toBe(false);
  });

  it("does not call the tool without a file", async () => {
    const { calls } = renderActions();
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(calls.filter((c) => c.name !== "list_bundles")).toHaveLength(0));
  });
});

describe("rebuilding the index and the help behind it", () => {
  it("calls rebuild_index and reports what came back", async () => {
    const { adapter, calls } = fakeAdapter(() => ({
      structuredContent: { files: 4, sections: 11, edges: 20 },
    }));
    render(<BundleActions adapter={adapter} onChanged={() => {}} onToast={() => {}} />);
    fireEvent.click(screen.getByText("Rebuild index"));
    await waitFor(() => expect(calls.filter((c) => c.name !== "list_bundles")).toHaveLength(1));
    const call = calls.find((c) => c.name !== "list_bundles")!;
    expect(call.name).toBe("rebuild_index");
    expect(call.args).toEqual({});
  });

  it("shows the revert recipe on demand, and nothing before that", async () => {
    const { adapter, calls } = fakeAdapter(() => ({ structuredContent: {} }));
    render(<BundleActions adapter={adapter} onChanged={() => {}} onToast={() => {}} />);
    expect(screen.queryByText(/git revert/)).toBeNull();
    fireEvent.click(
      screen.getByRole("button", {
        name: "How to go back to an earlier state",
      }),
    );
    expect(screen.getByText(/git revert --no-commit HEAD~2\.\.HEAD/)).toBeTruthy();
    // Help is help: it explains, it does not act.
    expect(calls.filter((c) => c.name !== "list_bundles")).toHaveLength(0);
  });
});

describe("the reset form", () => {
  function renderReset(
    handler: Parameters<typeof fakeAdapter>[0] = () => ({
      structuredContent: { deleted: ["a.md", "a.meta.yaml"] },
    }),
  ): ReturnType<typeof fakeAdapter> {
    const made = fakeAdapter(handler);
    render(<BundleActions adapter={made.adapter} onChanged={() => {}} onToast={() => {}} />);
    fireEvent.click(screen.getByText("Reset"));
    return made;
  }

  it("keeps the button locked until the phrase is typed exactly", () => {
    renderReset();
    const button = screen.getByRole("button", { name: "Delete everything" });
    expect((button as HTMLButtonElement).disabled).toBe(true);

    const input = screen.getByLabelText("Confirmation phrase");
    fireEvent.change(input, { target: { value: "delete all knowledge" } });
    expect((button as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(input, { target: { value: "DELETE ALL KNOWLEDGE" } });
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it("sends the phrase, and keeps the vocabulary unless asked otherwise", async () => {
    const { calls } = renderReset();
    fireEvent.change(screen.getByLabelText("Confirmation phrase"), {
      target: { value: "DELETE ALL KNOWLEDGE" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Delete everything" }));

    await waitFor(() => expect(calls.filter((c) => c.name !== "list_bundles")).toHaveLength(1));
    const call = calls.find((c) => c.name !== "list_bundles")!;
    expect(call.name).toBe("reset_knowledge");
    expect(call.args).toEqual({ confirm: "DELETE ALL KNOWLEDGE" });
  });

  it("passes the wider scope only when the box is ticked", async () => {
    const { calls } = renderReset();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.change(screen.getByLabelText("Confirmation phrase"), {
      target: { value: "DELETE ALL KNOWLEDGE" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Delete everything" }));

    await waitFor(() => expect(calls.filter((c) => c.name !== "list_bundles")).toHaveLength(1));
    expect(calls.find((c) => c.name === "reset_knowledge")!.args.scope).toBe("everything");
  });

  it("cancelling deletes nothing", async () => {
    const { calls } = renderReset();
    fireEvent.click(screen.getByText("Cancel"));
    await waitFor(() => expect(screen.getByText("Reset")).toBeTruthy());
    expect(calls.filter((c) => c.name !== "list_bundles")).toHaveLength(0);
  });
});

describe("checking consistency (a round over every bundle, ADR 0064)", () => {
  // The button starts a round (ADR 0064) and says so at once; the
  // results appear per bundle (bundle-maintenance.test.tsx). Both sides:
  // started, and switched off in the index service.
  it("calls check_consistency and says that the round has started", async () => {
    const toasts: [string, boolean | undefined][] = [];
    const { adapter, calls } = fakeAdapter(() => ({
      structuredContent: { started: true, bundles: 12 },
    }));
    render(<BundleActions adapter={adapter} onChanged={() => {}} onToast={(m, e) => toasts.push([m, e])} />);
    fireEvent.click(screen.getByText("Check consistency"));
    await waitFor(() => expect(toasts).toHaveLength(1));
    expect(calls.filter((c) => c.name !== "list_bundles").map((c) => c.name)).toEqual(["check_consistency"]);
    expect(toasts[0]![0]).toBe(
      "The check of 12 bundles has started, one after another. The results appear beside each bundle.",
    );
    expect(toasts[0]![1]).toBe(false);
  });

  it("says when the rolling check is switched off and nothing started", async () => {
    const toasts: [string, boolean | undefined][] = [];
    const { adapter } = fakeAdapter(() => ({
      structuredContent: { started: false, bundles: 12 },
    }));
    render(<BundleActions adapter={adapter} onChanged={() => {}} onToast={(m, e) => toasts.push([m, e])} />);
    fireEvent.click(screen.getByText("Check consistency"));
    await waitFor(() => expect(toasts).toHaveLength(1));
    expect(toasts[0]![0]).toMatch(/switched off/);
    expect(toasts[0]![1]).toBe(true);
  });
});
