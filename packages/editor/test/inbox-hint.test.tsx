import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

import { NotePanel } from "../src/panels/NotePanel.js";
import { InboxFiling } from "../src/panels/InboxFiling.js";
import { fakeAdapter } from "./helpers.js";

/**
 * A note that waits in an inbox says so (2026-11-27, todo.md «Top 10
 * Hebel», Punkt 10). Before, a person who opened it by search saw only its
 * path; filing was on the start page. Everyone who reads the note sees the
 * hint; «File…» is offered to whoever may change it here and greyed out,
 * with the reason, for everyone else. Whether it waits is asked of the
 * server (list_inbox), not read off the path.
 *
 * The English label is «File this note…»; beside it stands «File
 * settings…» (`fd.open`, «File…» until 2026-11-30). The first draft had
 * «File…» twice (found by the first test below, 2026-11-27).
 */

afterEach(cleanup);

const section = (id: string, title: string) => ({
  id,
  title,
  depth: 2,
  body: "Text.",
  state: {
    id,
    type: "guideline",
    tier: "binding",
    validity: "current",
    curation: "human_only",
    classification: "internal",
  },
  derived: { trust: "unconfirmed", okf: "unverified", hash: "sha256:0" },
});

function show(opts: {
  file: string;
  inbox: { file: string; title: string; proposed_location?: string }[];
  bundles: { path: string; may_change?: boolean; maintainers?: string[]; general_inbox?: boolean }[];
  onFileInbox?: () => void;
}) {
  const fake = fakeAdapter((name) =>
    name === "list_inbox"
      ? { structuredContent: { inbox: opts.inbox } }
      : name === "list_bundles"
        ? { structuredContent: { bundles: opts.bundles, signed_in: true } }
        : { structuredContent: {} },
  );
  render(
    <NotePanel
      adapter={fake.adapter}
      note={{ file: opts.file, frontmatter: {}, sections: [section("sec-aaa111", "A")] } as never}
      activeSectionId={null}
      onSectionFocus={() => {}}
      onMutated={() => {}}
      onToast={() => {}}
      {...(opts.onFileInbox ? { onFileInbox: opts.onFileInbox } : {})}
    />,
  );
  return fake;
}

describe("a note in an inbox says that it waits to be filed", () => {
  it("names the bundle and the proposal; «File…» opens the window for whoever may change here", async () => {
    const pressed: number[] = [];
    show({
      file: "brandschutz/inbox/neu.md",
      inbox: [{ file: "brandschutz/inbox/neu.md", title: "Neu", proposed_location: "brandschutz/regeln" }],
      bundles: [{ path: "brandschutz", may_change: true }],
      onFileInbox: () => pressed.push(1),
    });
    const hint = await screen.findByTestId("inbox-note");
    // The bundle's name comes with the rights, which may arrive later.
    await waitFor(() =>
      expect(hint.textContent).toContain("This note waits in the inbox of “brandschutz” to be filed."),
    );
    expect(hint.textContent).toContain("Proposed: brandschutz/regeln.");
    const button = screen.getByRole("button", { name: "File this note…" }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    expect(pressed).toEqual([1]);
  });

  it("greys out «File…» with the reason for whoever may not change here; the hint stays", async () => {
    show({
      file: "inbox/neu.md",
      inbox: [{ file: "inbox/neu.md", title: "Neu" }],
      bundles: [{ path: "inbox", may_change: false, maintainers: ["admin"], general_inbox: true }],
      onFileInbox: () => {},
    });
    const hint = await screen.findByTestId("inbox-note");
    await waitFor(() =>
      expect(hint.textContent).toContain("This note waits in the general inbox to be filed."),
    );
    const button = screen.getByRole("button", { name: "File this note…" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.title).toBe("Only those who may change here may file it (admin).");
  });

  it("says nothing for a filed note, and asks nothing without «File…» from the host", async () => {
    const filed = show({
      file: "brandschutz/regeln/alt.md",
      inbox: [{ file: "brandschutz/inbox/neu.md", title: "Neu" }],
      bundles: [{ path: "brandschutz", may_change: true }],
      onFileInbox: () => {},
    });
    await waitFor(() => expect(filed.calls.some((c) => c.name === "list_inbox")).toBe(true));
    expect(screen.queryByTestId("inbox-note")).toBeNull();
    cleanup();
    const bare = show({
      file: "brandschutz/inbox/neu.md",
      inbox: [{ file: "brandschutz/inbox/neu.md", title: "Neu" }],
      bundles: [{ path: "brandschutz", may_change: true }],
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(bare.calls.some((c) => c.name === "list_inbox")).toBe(false);
    expect(screen.queryByTestId("inbox-note")).toBeNull();
  });
});

describe("the filing window can start at a given note", () => {
  it("shows that note first and says where it went", async () => {
    const filed: unknown[] = [];
    const fake = fakeAdapter((name, args) =>
      name === "list_bundles"
        ? {
            structuredContent: {
              bundles: [{ path: "alpha", bundle_id: "bnd_a", readers: ["team"], readable: true }],
              plain_folders: [],
            },
          }
        : name === "list_inbox"
          ? {
              structuredContent: {
                inbox: [
                  { file: "alpha/inbox/a.md", title: "Hinweis A" },
                  { file: "alpha/inbox/b.md", title: "Hinweis B", proposed_location: "alpha" },
                ],
              },
            }
          : name === "file_note"
            ? { structuredContent: { from: args["from"], to: "alpha/b.md" } }
            : { structuredContent: {} },
    );
    render(
      <InboxFiling
        adapter={fake.adapter}
        open
        startAt="alpha/inbox/b.md"
        onClose={() => {}}
        onFiled={(f) => filed.push(f)}
        onOpenNote={() => {}}
        onToast={() => {}}
      />,
    );
    expect(await screen.findByText("Hinweis B")).toBeTruthy();
    expect(screen.getByText("2 of 2")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "File into alpha" }));
    await waitFor(() => expect(filed).toEqual([{ from: "alpha/inbox/b.md", to: "alpha/b.md" }]));
  });
});
