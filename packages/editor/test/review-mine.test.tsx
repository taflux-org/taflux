import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/App.js";
import type { Adapter } from "../src/lib/adapter.js";

/**
 * «To review» shows what the person can settle and says how much waits for
 * others (ADR 0125): without that a short list reads as «all is checked».
 */

afterEach(async () => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.location.hash = "";
  await new Promise((resolve) => setTimeout(resolve, 100));
});

const row = (id: string, title: string) => ({
  file: "team/a.md",
  noteTitle: "Regeln",
  folder: "team",
  id,
  title,
  depth: 2,
  body: "Text.",
  state: { id, validity: "current", tier: "recommended", classification: "internal", curation: "human_only" },
  derived: { trust: "unconfirmed" },
  category: "never",
});

/** `mine` rows of hers, `others` for somebody else. */
function world(mine: number, others: number) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const all = [
    ...Array.from({ length: mine }, (_, i) => row(`sec-a0000${i}`, `Meins ${i}`)),
    ...Array.from({ length: others }, (_, i) => row(`sec-b0000${i}`, `Fremd ${i}`)),
  ];
  const adapter: Adapter = {
    callTool: async (name, args) => {
      calls.push({ name, args });
      const ok = (structuredContent: Record<string, unknown>) => ({ content: [], structuredContent });
      if (name === "directory_overview") {
        return ok({
          notes: 1,
          folders: [{ folder: "team", notes: 1 }],
          bundles: ["team"],
          kinds: [],
          unaddressed: [],
          recent: [],
          review: { waiting: mine, others, withheld_imports: 0, inbox: 0 },
        });
      }
      if (name === "find_sections") {
        const rows = args.view !== "review" || !args.mine ? all : all.slice(0, mine);
        return ok({
          rows,
          total: rows.length,
          ...(args.mine ? { others } : {}),
          offset: 0,
          limit: 100,
          precedence: {},
        });
      }
      if (name === "list_quarantine") return ok({ items: [] });
      return ok({});
    },
  };
  render(<App adapter={adapter} initialLocale="en-US" />);
  return calls;
}
const openReview = async (): Promise<void> => {
  window.location.hash = "#/list/review";
  await screen.findByTestId("review-whose");
};
const reviewAsked = (calls: { name: string; args: Record<string, unknown> }[]) =>
  calls.filter((c) => c.name === "find_sections" && c.args.view === "review").map((c) => c.args.mine === true);

describe("«To review» is one's own list (ADR 0125)", () => {
  it("counts and lists what she can settle, says how much waits for others, and shows it on request", async () => {
    const calls = world(2, 3);
    await openReview();
    expect(screen.getByTestId("review-whose").textContent).toBe(
      "Only what you can settle is listed here. 3 more sections wait for others. Show all",
    );
    expect(screen.queryByText("Fremd 0")).toBeNull();
    expect(screen.getByRole("button", { name: /^To review/ }).textContent).toContain("2");
    expect(reviewAsked(calls).every(Boolean)).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(await screen.findByText("Fremd 0")).toBeTruthy();
    expect(reviewAsked(calls).at(-1)).toBe(false);
    // The number beside the view stays hers.
    expect(screen.getByRole("button", { name: /^To review/ }).textContent).toContain("2");

    fireEvent.click(screen.getByRole("button", { name: "Show only mine" }));
    await waitFor(() => expect(screen.queryByText("Fremd 0")).toBeNull());
  });

  it("nothing of hers left: not «everything is confirmed», but how much waits for others", async () => {
    world(0, 1);
    await openReview();
    expect(await screen.findByText("Everything you can settle is done.")).toBeTruthy();
    expect(screen.queryByText("Everything that was waiting has been read and confirmed.")).toBeNull();
    expect(screen.getByTestId("review-whose").textContent).toContain("1 more section waits for someone else.");
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(await screen.findByText("Fremd 0")).toBeTruthy();
  });

  it("nothing waits for others: no line about it", async () => {
    world(2, 0);
    window.location.hash = "#/list/review";
    expect(await screen.findByText("Meins 0")).toBeTruthy();
    expect(screen.queryByTestId("review-whose")).toBeNull();
  });
});
