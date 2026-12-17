import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { App } from "../src/App.js";
import type { Adapter } from "../src/lib/adapter.js";
import { searchBox } from "./helpers.js";

/**
 * «Gründlicher suchen» (ADR 0072): (ADR 0072): If the server reports that not all sections that
 * passed through the filters were compared during the search for meaning (`meaning_incomplete`),
 * the user is asked whether the item being searched for is missing. A new search is performed
 * by clicking the button «Gründlicher suchen» taking every single section into account (`thorough`).
 */

function row(id: string, title: string) {
  return {
    file: `bundles/acme/${id}.md`,
    noteTitle: `Notiz ${title}`,
    folder: "acme",
    id,
    title,
    depth: 1,
    body: "Text.",
    state: { id, validity: "current", tier: "informational", classification: "internal", curation: "human_only" },
    derived: { trust: "confirmed" },
  };
}

function adapter(calls: Record<string, unknown>[], opts: { emptyFirst?: boolean; flag?: boolean } = {}): Adapter {
  const ok = (structuredContent: Record<string, unknown>) => ({ content: [], structuredContent });
  return {
    callTool: async (name, args = {}) => {
      switch (name) {
        case "find_sections": {
          if (args.ranking !== "meaning") {
            return ok({ rows: [], total: 0, offset: 0, limit: 100, precedence: {}, indexed_commit: "c" });
          }
          calls.push(args);
          const thorough = args.thorough === true;
          const rows = thorough
            ? [row("sec-aa0001", "Treppe"), row("sec-aa0002", "Gesucht")]
            : opts.emptyFirst
              ? []
              : [row("sec-aa0001", "Treppe")];
          return ok({
            rows,
            total: rows.length,
            offset: 0,
            limit: 100,
            precedence: {},
            indexed_commit: "c",
            ranked_by_meaning: true,
            ...(thorough || opts.flag === false ? {} : { meaning_incomplete: true }),
          });
        }
        case "directory_overview":
          return ok({
            notes: 2,
            folders: [{ folder: "acme", notes: 2 }],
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
  };
}

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  window.localStorage.clear();
});

describe("«Gründlicher suchen»", () => {
  it("asks only after an incomplete answer, and searches again with thorough", async () => {
    const calls: Record<string, unknown>[] = [];
    render(<App adapter={adapter(calls)} initialLocale="en-US" />);
    fireEvent.click(await screen.findByRole("button", { name: /^All notes/ }));
    fireEvent.change(searchBox(), { target: { value: "Treppe" } });
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    await screen.findByText("Not what you were looking for?", { exact: false });
    expect(calls.at(-1)!.thorough).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Search more thoroughly" }));
    await waitFor(() => expect(calls.at(-1)!.thorough).toBe(true));
    expect((await screen.findAllByText("Gesucht")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Not what you were looking for?", { exact: false })).toBeNull();
  });

  it("asks also when the incomplete answer is empty, where the list gives way to the empty page", async () => {
    const calls: Record<string, unknown>[] = [];
    render(<App adapter={adapter(calls, { emptyFirst: true })} initialLocale="en-US" />);
    fireEvent.click(await screen.findByRole("button", { name: /^All notes/ }));
    fireEvent.change(searchBox(), { target: { value: "Treppe" } });
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    await screen.findByText("Not what you were looking for?", { exact: false });
    fireEvent.click(screen.getByRole("button", { name: "Search more thoroughly" }));
    await waitFor(() => expect(calls.at(-1)!.thorough).toBe(true));
    expect((await screen.findAllByText("Gesucht")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Not what you were looking for?", { exact: false })).toBeNull();
  });

  it("offers it on an empty list with a filter, also when the search compared every section", async () => {
    // Seen in the demo: «Grundwasserspiegel ordner:brandschutz» compared
    // every section of the folder and none was near enough to be shown.
    // Thoroughly, the nearest of the folder are shown all the same. Without
    // a filter an empty list offers nothing.
    const calls: Record<string, unknown>[] = [];
    render(<App adapter={adapter(calls, { emptyFirst: true, flag: false })} initialLocale="en-US" />);
    fireEvent.click(await screen.findByRole("button", { name: /^All notes/ }));
    fireEvent.change(searchBox(), { target: { value: "Treppe folder:acme" } });
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    await screen.findByText("Not what you were looking for?", { exact: false });
    fireEvent.click(screen.getByRole("button", { name: "Search more thoroughly" }));
    await waitFor(() => expect(calls.at(-1)!.thorough).toBe(true));
    expect((await screen.findAllByText("Gesucht")).length).toBeGreaterThan(0);
    cleanup();
    const plain: Record<string, unknown>[] = [];
    render(<App adapter={adapter(plain, { emptyFirst: true, flag: false })} initialLocale="en-US" />);
    fireEvent.click(await screen.findByRole("button", { name: /^All notes/ }));
    fireEvent.change(searchBox(), { target: { value: "Treppe" } });
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    await waitFor(() => expect(plain.length).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText("Not what you were looking for?", { exact: false })).toBeNull();
  });
});
