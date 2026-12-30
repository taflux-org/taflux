import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { App } from "../src/App.js";
import type { Adapter } from "../src/lib/adapter.js";
import { saveListDetail } from "../src/lib/preferences.js";
import { searchBox } from "./helpers.js";

/**
 * The editor's mixed list (docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4,
 * §8.3c): the server sends the whole list with `compact` (the
 * first view) and `meaning_rows` (the rows that came by meaning only). The
 * list shows the first view in two blocks, «Word search» and «Search by
 * meaning», each under its own heading with how many rows it shows of how
 * many; «Show all» shows the rest, in the same two blocks.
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

// Server order: block 1 (w1, w2), block 2 (m1), then the rest: w3, m2.
const ROWS = [
  row("sec-aa0001", "Wort eins"),
  row("sec-aa0002", "Wort zwei"),
  row("sec-bb0001", "Bedeutung eins"),
  row("sec-aa0003", "Wort drei"),
  row("sec-bb0002", "Bedeutung zwei"),
];
const BY_MEANING = ["bundles/acme/sec-bb0001.md#sec-bb0001", "bundles/acme/sec-bb0002.md#sec-bb0002"];

function adapter(page: { rows: ReturnType<typeof row>[]; meaning: string[]; compact: number }): Adapter {
  const ok = (structuredContent: Record<string, unknown>) => ({ content: [], structuredContent });
  return {
    callTool: async (name, args) => {
      switch (name) {
        case "find_sections": {
          if (args.ranking !== "meaning") {
            return ok({ rows: [], total: 0, offset: 0, limit: 100, precedence: {}, indexed_commit: "c" });
          }
          return ok({
            rows: page.rows,
            total: page.rows.length,
            offset: 0,
            limit: 100,
            precedence: {},
            indexed_commit: "c",
            ranked_by_meaning: true,
            meaning_rows: page.meaning,
            compact: page.compact,
          });
        }
        case "directory_overview":
          return ok({
            notes: 5,
            folders: [{ folder: "acme", notes: 5 }],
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
});

async function search(a: Adapter, text: string): Promise<void> {
  render(<App adapter={a} initialLocale="en-US" />);
  fireEvent.click(await screen.findByRole("button", { name: /^All notes/ }));
  fireEvent.change(searchBox(), { target: { value: text } });
  fireEvent.keyDown(searchBox(), { key: "Enter" });
}

const titles = () => Array.from(document.querySelectorAll(".rrow h4")).map((h) => h.textContent);

describe("the mixed list", () => {
  it("shows the first view in two blocks, counts them apart, and shows the rest on request", async () => {
    await search(adapter({ rows: ROWS, meaning: BY_MEANING, compact: 3 }), "wort");
    await waitFor(() => expect(titles()).toEqual(["Wort eins", "Wort zwei", "Bedeutung eins"]));
    // Each block has its heading, with the rows shown of the rows there are.
    expect(screen.getByRole("heading", { name: "Word search · 2 of 3" })).toBeTruthy();
    const heading = screen.getByRole("heading", { name: "Search by meaning · 1 of 2" });
    const rowsAfter = Array.from(document.querySelectorAll(".rrow")).filter(
      (r) => heading.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(rowsAfter.map((r) => r.querySelector("h4")?.textContent)).toEqual(["Bedeutung eins"]);
    // Counted in the headings only. Each heading has the way to the other
    // block; «Show all» stands above and under the rows.
    expect(document.querySelector(".rcount")).toBeNull();
    expect(screen.getByRole("button", { name: "Search by meaning" }).closest(".rblock")?.id).toBe("rblock-words");
    expect(screen.getByRole("button", { name: "Word search" }).closest(".rblock")?.id).toBe("rblock-similar");
    const showAll = screen.getAllByRole("button", {
      name: "Show all (+1 word search · +1 search by meaning)",
    });
    expect(showAll).toHaveLength(2);
    // The rest: words stay with words, meaning with meaning.
    fireEvent.click(showAll[0]!);
    await waitFor(() =>
      expect(titles()).toEqual(["Wort eins", "Wort zwei", "Wort drei", "Bedeutung eins", "Bedeutung zwei"]),
    );
    expect(screen.queryByRole("button", { name: /^Show all/ })).toBeNull();
    expect(screen.getByRole("heading", { name: "Word search · 3" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Search by meaning · 2" })).toBeTruthy();
  });

  it("in L a match names the section it stands below, unless the note is called the same", async () => {
    saveListDetail("l");
    const rows = [
      { ...row("sec-aa0001", "Wort eins"), parent: "Oberhalb" },
      { ...row("sec-aa0002", "Wort zwei"), parent: "Notiz Wort zwei" },
      row("sec-aa0003", "Wort drei"),
    ];
    await search(adapter({ rows, meaning: [], compact: 3 }), "wort");
    await waitFor(() => expect(titles()).toHaveLength(3));
    const below = () => Array.from(document.querySelectorAll(".rparent")).map((e) => e.textContent);
    expect(below()).toEqual(["in Oberhalb"]);
    expect(document.querySelector(".rparent")?.closest(".rrow")?.id).toBe("row-sec-aa0001");
    fireEvent.click(screen.getByRole("radio", { name: /Normal/ }));
    await waitFor(() => expect(below()).toEqual([]));
  });

  it("nothing by words is no empty list when something came by meaning", async () => {
    const only = [row("sec-bb0001", "Bedeutung eins")];
    await search(adapter({ rows: only, meaning: [BY_MEANING[0]!], compact: 1 }), "urlaub");
    await waitFor(() => expect(titles()).toEqual(["Bedeutung eins"]));
    expect(screen.getByRole("heading", { name: "Search by meaning · 1" })).toBeTruthy();
    expect(document.querySelector(".empty-list")).toBeNull();
    expect(document.querySelector(".rcount")).toBeNull();
  });
});
