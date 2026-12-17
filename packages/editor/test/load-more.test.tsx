import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { App } from "../src/App.js";
import type { Adapter } from "../src/lib/adapter.js";
import { searchBox } from "./helpers.js";

/**
 * The lists come from the server one page at a time (Teil C, Schritt 10,
 * Stufe 2; Entscheid 31: 100 rows, a button «Load more», the
 * total from the server; Entscheid 32: without a usable directory the list
 * says so and asks again).
 */

const TOTAL = 150;

function row(i: number) {
  const id = `sec-${(0xa00000 + i).toString(16)}`;
  return {
    file: `bundles/acme/n${String(i).padStart(3, "0")}.md`,
    noteTitle: `Notiz ${i}`,
    folder: "acme",
    id,
    title: `Abschnitt ${i}`,
    depth: 1,
    body: "Text.",
    state: {
      id,
      validity: "current",
      tier: "informational",
      classification: "internal",
      curation: "human_only",
    },
    derived: { trust: "confirmed" },
  };
}

function adapter(opts: { unavailableFirst?: number } = {}): {
  adapter: Adapter;
  finds: Record<string, unknown>[];
  calls: string[];
} {
  const finds: Record<string, unknown>[] = [];
  const calls: string[] = [];
  let refused = opts.unavailableFirst ?? 0;
  const ok = (structuredContent: Record<string, unknown>) => ({
    content: [],
    structuredContent,
  });
  return {
    finds,
    calls,
    adapter: {
      callTool: async (name, args) => {
        calls.push(name);
        switch (name) {
          case "find_sections": {
            finds.push(args);
            if (refused > 0) {
              refused--;
              return {
                isError: true,
                content: [],
                structuredContent: { error: { reason: "directory_unavailable" } },
              };
            }
            const offset = (args.offset as number | undefined) ?? 0;
            const limit = (args.limit as number | undefined) ?? 100;
            const all = Array.from({ length: TOTAL }, (_, i) => row(i));
            return ok({
              rows: all.slice(offset, offset + limit),
              total: TOTAL,
              offset,
              limit,
              precedence: {},
              indexed_commit: "c",
            });
          }
          case "list_notes":
            return ok({ notes: [] });
          case "directory_overview":
            return ok({
              notes: TOTAL,
              folders: [{ folder: "acme", notes: TOTAL }],
              kinds: [],
              unaddressed: [],
              recent: [],
              review: { waiting: 0, withheld_imports: 0, inbox: 0 },
            });
          case "list_review_queue":
            return ok({ items: [], withheld_imports: 0, inbox: [] });
          case "list_quarantine":
            return ok({ items: [] });
          default:
            return ok({});
        }
      },
    },
  };
}

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

async function openAll(a: Adapter): Promise<void> {
  render(<App adapter={a} initialLocale="en-US" />);
  fireEvent.click(await screen.findByRole("button", { name: /^All notes/ }));
  fireEvent.keyDown(searchBox(), { key: "Enter" });
}

describe("the list loads 100 rows at a time", () => {
  it("shows the first 100, says how many are left, and loads the rest on request", async () => {
    const made = adapter();
    await openAll(made.adapter);
    await waitFor(() => expect(document.querySelectorAll(".rrow").length).toBe(100));
    const more = screen.getByRole("button", { name: "Load more (50 left)" });
    fireEvent.click(more);
    await waitFor(() => expect(document.querySelectorAll(".rrow").length).toBe(TOTAL));
    // Everything shown: no button any more.
    expect(screen.queryByRole("button", { name: /^Load more/ })).toBeNull();
    // The second page was asked from where the first ended.
    expect(made.finds.some((f) => f.offset === 100 && f.view === "all")).toBe(true);
  });

  it("the count above the list is the server's total, not the rows loaded", async () => {
    const made = adapter();
    await openAll(made.adapter);
    fireEvent.change(searchBox(), { target: { value: "abschnitt" } });
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    expect(await screen.findByText(`${TOTAL} matches`)).toBeTruthy();
    expect(document.querySelectorAll(".rrow").length).toBe(100);
  });
});

describe("a directory not ready yet", () => {
  it("says so, asks again, and shows the list once it answers", async () => {
    const made = adapter({ unavailableFirst: 2 });
    render(<App adapter={made.adapter} initialLocale="en-US" />);
    fireEvent.click(await screen.findByRole("button", { name: /^All notes/ }));
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    expect(await screen.findByText(/The list is not ready yet/)).toBeTruthy();
    // Asked again by itself, after a pause, without any click.
    await waitFor(() => expect(document.querySelectorAll(".rrow").length).toBe(100), {
      timeout: 15_000,
    });
    expect(screen.queryByText(/The list is not ready yet/)).toBeNull();
  }, 20_000);
});

describe("the start reads no note (Stufe 5)", () => {
  it("lists from the server; neither list_notes nor read_note is asked, even with the list shown", async () => {
    // Until Stufe 5 the editor read every note at start (`list_notes`, then
    // `read_note` per file) and waited for it. Both halves: the list is
    // there, and no note was read to show it.
    const made = adapter();
    await openAll(made.adapter);
    await waitFor(() => expect(document.querySelectorAll(".rrow").length).toBe(100));
    expect(made.calls).toContain("find_sections");
    expect(made.calls).toContain("directory_overview");
    expect(made.calls).not.toContain("list_notes");
    expect(made.calls).not.toContain("read_note");
    // Nor the whole review list (Schritt 10): at 2000 notes it read every
    // file. The counts come with directory_overview.
    expect(made.calls).not.toContain("list_review_queue");
  });
});
