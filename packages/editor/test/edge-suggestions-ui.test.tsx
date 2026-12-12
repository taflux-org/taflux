import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

import { EdgeSuggestionBox, EdgeSuggestionsWindow } from "../src/panels/EdgeSuggestions.js";
import { EdgeSuggestionSetting, ReviewCadence } from "../src/panels/SettingsModal.js";
import type { EdgeSuggestions } from "../src/lib/use-edge-suggestions.js";
import { fakeAdapter } from "./helpers.js";

/**
 * Edge suggestions by a language model (ADR 0085): «Accept» sets the edge
 * through set_relation, confirms it through settle_relation, then takes
 * the suggestion off the list; «Reject» only takes it off. A refused edge
 * leaves it.
 */

afterEach(cleanup);

const item = {
  from: { file: "team/neu.md", section_id: "sec-aaaaaa", title: "Neue Regel" },
  to: { file: "team/alt.md", section_id: "sec-bbbbbb", title: "Alte Regel" },
  rel: "ersetzt",
  note: "Die neue Regel ersetzt die alte.",
  at: "2026-12-12T08:00:00.000Z",
};
const suggestions: EdgeSuggestions = { items: [item], days: 30, counts: {} };

function show(fail?: string) {
  const made = fakeAdapter((name) =>
    name === fail
      ? { isError: true, structuredContent: { error: { reason: "suggestion_not_open" } } }
      : { structuredContent: {} },
  );
  const decided: number[] = [];
  render(
    <EdgeSuggestionsWindow
      adapter={made.adapter}
      open
      onClose={() => {}}
      suggestions={suggestions}
      onDecided={() => decided.push(1)}
      onOpen={() => {}}
    />,
  );
  // `list_bundles` is the reading of the own area's name (area-display.ts).
  const writes = () => made.calls.filter((c) => c.name !== "list_bundles");
  return { ...made, writes, decided };
}

describe("EdgeSuggestionsWindow", () => {
  it("shows type and reason; «Accept» sets the edge, confirms it, then takes it off the list", async () => {
    const s = show();
    expect(await screen.findByText(/Die neue Regel ersetzt die alte/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(s.decided).toHaveLength(1));
    expect(s.writes().map((c) => c.name)).toEqual([
      "set_relation",
      "settle_relation",
      "settle_edge_suggestion",
    ]);
    const edge = { file: "team/neu.md", section_id: "sec-aaaaaa", rel: "ersetzt", target: "team/alt.md#sec-bbbbbb" };
    expect(s.writes()[0]!.args).toEqual({ ...edge, note: item.note });
    expect(s.writes()[1]!.args).toEqual({ ...edge, decision: "confirm" });
    expect(s.writes()[2]!.args).toEqual({
      from_section_id: "sec-aaaaaa",
      to_section_id: "sec-bbbbbb",
      rel: "ersetzt",
      decision: "accept",
    });
  });

  it("«Reject» only takes it off the list", async () => {
    const s = show();
    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    await waitFor(() => expect(s.decided).toHaveLength(1));
    expect(s.writes().map((c) => c.name)).toEqual(["settle_edge_suggestion"]);
    expect(s.writes()[0]!.args).toMatchObject({ decision: "reject" });
  });

  it("a refused edge is said, and nothing is taken off the list", async () => {
    const s = show("set_relation");
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(s.writes().map((c) => c.name)).toEqual(["set_relation"]);
    expect(s.decided).toEqual([]);
  });
});

describe("EdgeSuggestionBox on the note", () => {
  it("decides there, the same way as the window", async () => {
    const made = fakeAdapter(() => ({ structuredContent: {} }));
    const decided: number[] = [];
    render(
      <EdgeSuggestionBox adapter={made.adapter} items={[item]} onDecided={() => decided.push(1)} onOpen={() => {}} />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    await waitFor(() => expect(decided).toHaveLength(1));
    expect(made.calls.filter((c) => c.name !== "list_bundles").map((c) => c.name)).toEqual([
      "settle_edge_suggestion",
    ]);
  });
});

describe("EdgeSuggestionSetting (ADR 0085)", () => {
  const off = {
    structuredContent: { configured: false, policy: null, relations: ["betrifft", "ersetzt"], bundles: ["team"] },
  };
  it("without a policy: an admin switches it on with every edge type; anyone else only reads", async () => {
    const made = fakeAdapter((name) =>
      name === "get_edge_suggestion_policy" ? off : { structuredContent: { counts: {}, days: 30, commit: "c" } },
    );
    render(<EdgeSuggestionSetting adapter={made.adapter} admin onToast={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Switch on" }));
    await waitFor(() =>
      expect(made.calls.filter((c) => c.name === "set_edge_suggestion_policy")).toHaveLength(1),
    );
    expect(made.calls.find((c) => c.name === "set_edge_suggestion_policy")!.args).toMatchObject({
      relations: ["betrifft", "ersetzt"],
      bundles: [],
    });
    cleanup();
    const other = fakeAdapter((name) => (name === "get_edge_suggestion_policy" ? off : { structuredContent: {} }));
    render(<EdgeSuggestionSetting adapter={other.adapter} admin={false} onToast={() => {}} />);
    expect(await screen.findByText(/without a policy nothing is suggested/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Switch on" })).toBeNull();
  });
});

describe("ReviewCadence (ADR 0081)", () => {
  const vocab = {
    structuredContent: {
      terms: [
        { kind: "type", term: "concept", default_review_interval: "12M", usage: 5 },
        { kind: "type", term: "guideline", default_review_interval: "6M", usage: 2 },
      ],
    },
  };

  it("an admin changes intervals: first the number that becomes overdue, then one save", async () => {
    const made = fakeAdapter((name, args) =>
      name === "set_review_intervals"
        ? { structuredContent: { overdue_now: args["dry_run"] ? 7 : 7, commit: args["dry_run"] ? null : "c" } }
        : vocab,
    );
    render(<ReviewCadence adapter={made.adapter} admin onToast={() => {}} />);
    const field = await screen.findByRole("textbox", { name: "Review interval for concept" });
    fireEvent.change(field, { target: { value: "9M" } });
    fireEvent.click(screen.getByRole("button", { name: "Save …" }));
    expect((await screen.findByTestId("interval-preview")).textContent).toContain("7 sections");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(made.calls.filter((c) => c.name === "set_review_intervals")).toHaveLength(2),
    );
    const [dry, real] = made.calls.filter((c) => c.name === "set_review_intervals");
    expect(dry!.args).toEqual({ changes: [{ type: "concept", interval: "9M" }], dry_run: true });
    expect(real!.args).toEqual({ changes: [{ type: "concept", interval: "9M" }] });
  });

  it("anyone else only reads them", async () => {
    const made = fakeAdapter(() => vocab);
    render(<ReviewCadence adapter={made.adapter} admin={false} />);
    expect(await screen.findByText("12M")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});
