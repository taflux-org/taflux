import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";

import { EdgeSuggestionBox, EdgeSuggestionsWindow } from "../src/panels/EdgeSuggestions.js";
import { EdgesToDecide } from "../src/panels/EdgesToDecide.js";
import { EdgeSuggestionSetting, ReviewCadence, SettingsModal } from "../src/panels/SettingsModal.js";
import type { EdgeSuggestionItem, EdgeSuggestions } from "../src/lib/use-edge-suggestions.js";
import { fakeAdapter, type FakeResult } from "./helpers.js";

/**
 * Edge suggestions by a language model (ADR 0085, ADR 0087): «Accept» sets
 * the edge through set_relation, confirms it through settle_relation, then
 * takes the suggestion off the list; «Reject» only takes it off. A refused
 * edge leaves it. The list is grouped by the owning bundle; «accept all»
 * takes only edges without a role, in one call; a contradiction the model
 * advised an outcome for is resolved, not accepted.
 */

afterEach(cleanup);

const item: EdgeSuggestionItem = {
  from: { file: "team/neu.md", section_id: "sec-aaaaaa", title: "Neue Regel" },
  to: { file: "team/alt.md", section_id: "sec-bbbbbb", title: "Alte Regel" },
  rel: "ersetzt",
  role: "supersedes",
  bundle: "team",
  note: "Die neue Regel ersetzt die alte.",
  at: "2026-12-12T08:00:00.000Z",
};
const plain = (id: string, bundle: string, rel = "betrifft"): EdgeSuggestionItem => ({
  from: { file: `${bundle}/a.md`, section_id: "sec-aaaaaa", title: "A" },
  to: { file: `${bundle}/b.md`, section_id: id, title: `B ${id}` },
  rel,
  ...(rel === "betrifft" ? { role: "related" } : {}),
  bundle,
  note: "Gehört zusammen.",
  at: "2026-12-12T08:00:00.000Z",
});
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

describe("the window: groups, «accept all», a withdrawn suggestion, «Resolve…» (ADR 0087)", () => {
  function render2(
    items: EdgeSuggestionItem[],
    answer: (name: string) => FakeResult = () => ({ structuredContent: {} }),
  ) {
    const made = fakeAdapter((name) => answer(name));
    const decided: number[] = [];
    render(
      <EdgeSuggestionsWindow
        adapter={made.adapter}
        open
        onClose={() => {}}
        suggestions={{ items, days: 30, counts: {} }}
        onDecided={() => decided.push(1)}
        onOpen={() => {}}
      />,
    );
    const writes = () => made.calls.filter((c) => c.name !== "list_bundles");
    return { ...made, writes, decided };
  }

  it("groups by the owning bundle; «accept all» sends only the ones without a role, in one call", async () => {
    const s = render2([plain("sec-000001", "team"), plain("sec-000002", "team"), item, plain("sec-000003", "bau")]);
    expect(await screen.findAllByTestId("suggestion-group")).toHaveLength(2);
    // «ersetzt» says which text holds: decided alone, not counted.
    fireEvent.click(screen.getByRole("button", { name: "Accept all 2 without a role" }));
    await waitFor(() => expect(s.decided).toHaveLength(1));
    expect(s.writes().map((c) => c.name)).toEqual(["accept_edge_suggestions"]);
    expect(s.writes()[0]!.args).toEqual({
      suggestions: [
        { from_section_id: "sec-aaaaaa", to_section_id: "sec-000001", rel: "betrifft" },
        { from_section_id: "sec-aaaaaa", to_section_id: "sec-000002", rel: "betrifft" },
      ],
    });
  });

  it("all or nothing: refused, the failing line is marked and nothing is taken off", async () => {
    const s = render2([plain("sec-000001", "team"), plain("sec-000002", "team")], (name) =>
      name === "accept_edge_suggestions"
        ? {
            isError: true,
            structuredContent: {
              error: { reason: "suggestion_accept_failed", params: { count: "1" } },
              failed: [
                {
                  from_section_id: "sec-aaaaaa",
                  to_section_id: "sec-000002",
                  rel: "betrifft",
                  reason: "suggestion_not_open",
                  message: "not open",
                },
              ],
            },
          }
        : { structuredContent: {} },
    );
    fireEvent.click(await screen.findByRole("button", { name: "Accept all 2 without a role" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(document.querySelectorAll(".ep-item.failed")).toHaveLength(1);
    expect(s.decided).toEqual([]);
  });

  it("a suggestion taken back for a better one says so, and the list is asked again", async () => {
    const s = render2([plain("sec-000001", "team")], (name) =>
      name === "settle_edge_suggestion"
        ? { isError: true, structuredContent: { error: { reason: "suggestion_withdrawn" } } }
        : { structuredContent: {} },
    );
    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    expect((await screen.findByRole("alert")).textContent).toContain("This suggestion is no longer open.");
    expect(s.decided).toHaveLength(1);
  });

  it("an exception the model saw: shown as such, «Resolve…» instead of «Accept»; the contradiction is set only on «Resolve»", async () => {
    const exception: EdgeSuggestionItem = {
      ...plain("sec-000009", "team", "widerspricht"),
      role: "contradiction",
      resolve_as: { rel: "ausnahme_von", outcome: "exception" },
    };
    const s = render2([exception]);
    expect(await screen.findByText("ausnahme_von")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Accept all/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Resolve…" }));
    // The form stands in the line: in a window over the window, the two
    // focus traps handed the focus back and forth without end.
    const form = within(screen.getByTestId("edge-suggestion")).getByRole("group", {
      name: "Resolve the contradiction",
    });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    // Opening the form writes nothing: cancelled, no contradiction is left.
    expect(s.writes()).toEqual([]);
    // The outcome the model advised is chosen.
    const chosen = form.querySelector<HTMLInputElement>('input[type="radio"]:checked');
    expect(chosen?.value).toBe("exception_this");
    fireEvent.click(screen.getByRole("button", { name: /^Resolve$/ }));
    await waitFor(() => expect(s.decided).toHaveLength(1));
    expect(s.writes().map((c) => c.name)).toEqual([
      "set_relation",
      "resolve_contradiction",
      "settle_edge_suggestion",
    ]);
    expect(s.writes()[0]!.args).toMatchObject({ rel: "widerspricht", target: "team/b.md#sec-000009" });
    expect(s.writes()[1]!.args).toMatchObject({ outcome: "exception", winner: "this" });
  });

  it("in the line the focus goes to the chosen outcome, and back to «Resolve…» on «Cancel»", async () => {
    render2([
      {
        ...plain("sec-000009", "team", "widerspricht"),
        role: "contradiction",
        resolve_as: { rel: "anders_geregelt_in", outcome: "parallel" },
      },
    ]);
    fireEvent.click(await screen.findByRole("button", { name: "Resolve…" }));
    await waitFor(() => expect((document.activeElement as HTMLInputElement).value).toBe("parallel"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Resolve…" })));
  });

  // ADR 0087, point 3.
  it("«the edge was wrong» on a suggestion writes nothing and rejects it, like ✕", async () => {
    const exception: EdgeSuggestionItem = {
      ...plain("sec-000009", "team", "widerspricht"),
      role: "contradiction",
      resolve_as: { rel: "ausnahme_von", outcome: "exception" },
    };
    const s = render2([exception]);
    fireEvent.click(await screen.findByRole("button", { name: "Resolve…" }));
    within(screen.getByTestId("edge-suggestion")).getByRole("group", { name: "Resolve the contradiction" });
    fireEvent.click(screen.getByRole("radio", { name: "No contradiction, the edge was wrong" }));
    fireEvent.click(screen.getByRole("button", { name: /^Resolve$/ }));
    await waitFor(() => expect(s.decided).toHaveLength(1));
    expect(s.writes().map((c) => c.name)).toEqual(["settle_edge_suggestion"]);
    expect(s.writes()[0]!.args).toEqual({
      from_section_id: "sec-aaaaaa",
      to_section_id: "sec-000009",
      rel: "widerspricht",
      decision: "reject",
    });
  });
});

describe("the edges to decide when confirming a section (ADR 0087)", () => {
  const pendingEdge = (rel: string, role?: "contradiction" | "refinement" | "related") => ({
    rel,
    target: `team/b.md#sec-${rel.padEnd(6, "0").slice(0, 6)}`,
    file: "team/b.md",
    section_id: `sec-${rel.padEnd(6, "0").slice(0, 6)}`,
    origin: "stored" as const,
    state: "proposed" as const,
    ...(role ? { role } : {}),
    title: `Ziel ${rel}`,
    dangling: false,
  });

  it("an edge without a role is confirmed with the section; one with a role is decided at once; a contradiction is resolved", async () => {
    const made = fakeAdapter(() => ({ structuredContent: {} }));
    const changed: number[] = [];
    render(
      <EdgesToDecide
        adapter={made.adapter}
        file="team/a.md"
        sectionId="sec-aaaaaa"
        sectionTitle="A"
        pending={[pendingEdge("betrifft", "related"), pendingEdge("verfeinert", "refinement"), pendingEdge("widerspricht", "contradiction")]}
        suggestions={[plain("sec-000001", "team", "beruht_auf")]}
        mayConfirm
        onChanged={() => changed.push(1)}
        onOpen={() => {}}
      />,
    );
    // Without buttons: it goes with the section (ADR 0048, point 3).
    expect(screen.getByText("confirmed with the section")).toBeTruthy();
    // One «Confirm edge» for «verfeinert», one for the suggestion.
    expect(screen.getAllByRole("button", { name: "Confirm edge" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Resolve…" })).toHaveLength(1);
    fireEvent.click(screen.getAllByRole("button", { name: "Confirm edge" })[0]!);
    await waitFor(() => expect(changed).toHaveLength(1));
    expect(made.calls.find((c) => c.name === "settle_relation")!.args).toMatchObject({
      rel: "verfeinert",
      decision: "confirm",
    });
    // ✕ rejects, and the rejection is kept: settle_relation, never delete_relation.
    fireEvent.click(screen.getAllByRole("button", { name: "Reject" })[0]!);
    await waitFor(() => expect(changed).toHaveLength(2));
    expect(made.calls.filter((c) => c.name === "settle_relation").map((c) => c.args["decision"])).toEqual([
      "confirm",
      "reject",
    ]);
    expect(made.calls.some((c) => c.name === "delete_relation")).toBe(false);
  });

  it("«the edge was wrong» on a suggestion here too: nothing set, the suggestion rejected", async () => {
    const made = fakeAdapter(() => ({ structuredContent: {} }));
    const changed: number[] = [];
    render(
      <EdgesToDecide
        adapter={made.adapter}
        file="team/a.md"
        sectionId="sec-aaaaaa"
        sectionTitle="A"
        pending={[]}
        suggestions={[
          {
            ...plain("sec-000009", "team", "widerspricht"),
            role: "contradiction",
            resolve_as: { rel: "anders_geregelt_in", outcome: "parallel" },
          },
        ]}
        mayConfirm
        onChanged={() => changed.push(1)}
        onOpen={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Resolve…" }));
    await screen.findByRole("group", { name: "Resolve the contradiction" });
    fireEvent.click(screen.getByRole("radio", { name: "No contradiction, the edge was wrong" }));
    fireEvent.click(screen.getByRole("button", { name: /^Resolve$/ }));
    await waitFor(() => expect(changed).toHaveLength(1));
    const writes = made.calls.filter((c) => c.name !== "list_bundles");
    expect(writes.map((c) => c.name)).toEqual(["settle_edge_suggestion"]);
    expect(writes[0]!.args).toMatchObject({ to_section_id: "sec-000009", decision: "reject" });
  });

  it("without the role confirmer the buttons are greyed out", () => {
    const made = fakeAdapter(() => ({ structuredContent: {} }));
    render(
      <EdgesToDecide
        adapter={made.adapter}
        file="team/a.md"
        sectionId="sec-aaaaaa"
        sectionTitle="A"
        pending={[pendingEdge("verfeinert", "refinement")]}
        suggestions={[]}
        mayConfirm={false}
        onChanged={() => {}}
        onOpen={() => {}}
      />,
    );
    expect((screen.getByRole("button", { name: "Confirm edge" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("EdgeSuggestionSetting (ADR 0085, ADR 0087)", () => {
  const BUNDLES = [
    { bundle_id: "bnd_000001", path: "personal" },
    { bundle_id: "bnd_000002", path: "vorlagen" },
  ];
  const off = { structuredContent: { configured: false, policy: null, bundles: BUNDLES } };
  const on = {
    structuredContent: {
      configured: true,
      policy: {
        list_days: 30,
        quiet_minutes: 5,
        candidates: 5,
        across_bundles: true,
        max_per_run_per_bundle: 20,
        max_open_per_section: 5,
        visible_to_groups: [],
        my_areas: true,
        excluded_bundles: [],
        within_bundle_only: [],
        instructions: "",
      },
      bundles: BUNDLES,
    },
  };

  it("without a policy: an admin switches it on with the defaults; anyone else only reads", async () => {
    const made = fakeAdapter((name) =>
      name === "get_edge_suggestion_policy" ? off : { structuredContent: { counts: {}, days: 30, commit: "c" } },
    );
    render(<EdgeSuggestionSetting adapter={made.adapter} admin onToast={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Switch on" }));
    await waitFor(() =>
      expect(made.calls.filter((c) => c.name === "set_edge_suggestion_policy")).toHaveLength(1),
    );
    expect(made.calls.find((c) => c.name === "set_edge_suggestion_policy")!.args).toMatchObject({
      across_bundles: true,
      my_areas: true,
      excluded_bundles: [],
      within_bundle_only: [],
    });
    cleanup();
    const other = fakeAdapter((name) => (name === "get_edge_suggestion_policy" ? off : { structuredContent: {} }));
    render(<EdgeSuggestionSetting adapter={other.adapter} admin={false} onToast={() => {}} />);
    expect(await screen.findByText(/without a policy nothing is suggested/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Switch on" })).toBeNull();
  });

  // The form has no «Save» of its own: the bar of the dialog saves it.
  function inSettings(made: ReturnType<typeof fakeAdapter>): { closed: () => number } {
    let closed = 0;
    render(
      <SettingsModal
        adapter={made.adapter}
        initial="edge_suggestions"
        close={() => closed++}
        locale="en-US"
        onFileInbox={() => {}}
        setLocale={() => {}}
        showCanonical={false}
        setShowCanonical={() => {}}
        onToast={() => {}}
        onChanged={() => {}}
        onOpenNote={() => {}}
        reloadKey={0}
      />,
    );
    return { closed: () => closed };
  }

  it("the lists: «+» offers only bundles in no list; «−» takes one out; saved by id", async () => {
    const made = fakeAdapter((name) =>
      name === "get_edge_suggestion_policy" ? on : { structuredContent: { counts: {}, days: 30, commit: "c" } },
    );
    inSettings(made);
    fireEvent.click(await screen.findByRole("button", { name: "Add a bundle to “Excluded entirely”" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Add a bundle to “Excluded entirely”" }), {
      target: { value: "bnd_000001" },
    });
    // In one list, it is no longer offered for the other.
    fireEvent.click(screen.getByRole("button", { name: "Add a bundle to “Only within their own bundle”" }));
    const other = screen.getByRole("combobox", { name: "Add a bundle to “Only within their own bundle”" });
    expect([...other.querySelectorAll("option")].map((o) => o.textContent)).toEqual([
      "Choose a bundle…",
      "vorlagen",
    ]);
    fireEvent.change(other, { target: { value: "bnd_000002" } });
    fireEvent.click(screen.getByRole("button", { name: "Remove vorlagen from the list" }));
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(made.calls.filter((c) => c.name === "set_edge_suggestion_policy")).toHaveLength(1),
    );
    expect(made.calls.find((c) => c.name === "set_edge_suggestion_policy")!.args).toMatchObject({
      excluded_bundles: [{ bundle_id: "bnd_000001", path: "personal" }],
      within_bundle_only: [],
    });
  });

  it("unsaved changes are not lost: a click beside, Escape, ✕ and another category ask first", async () => {
    let closed = 0;
    const made = fakeAdapter((name) =>
      name === "get_edge_suggestion_policy" ? on : { structuredContent: { counts: {}, days: 30 } },
    );
    render(
      <SettingsModal
        adapter={made.adapter}
        initial="edge_suggestions"
        close={() => closed++}
        locale="en-US"
        onFileInbox={() => {}}
        setLocale={() => {}}
        showCanonical={false}
        setShowCanonical={() => {}}
        onToast={() => {}}
        onChanged={() => {}}
        onOpenNote={() => {}}
        reloadKey={0}
      />,
    );
    const days = (await screen.findByLabelText("Days a suggestion stays listed")) as HTMLInputElement;
    // Nothing changed yet: no bar, and ✕ closes at once.
    expect(screen.queryByText("Not saved")).toBeNull();
    fireEvent.change(days, { target: { value: "14" } });
    expect(screen.getByText("Not saved")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByText("Discard changes?")).toBeTruthy();
    expect(closed).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect((screen.getByLabelText("Days a suggestion stays listed") as HTMLInputElement).value).toBe("14");
    // Another category asks too.
    fireEvent.click(screen.getByRole("button", { name: "Review cadence" }));
    expect(screen.getByText("Discard changes?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    // «Save changes» in the bar saves the policy.
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(made.calls.filter((c) => c.name === "set_edge_suggestion_policy")).toHaveLength(1),
    );
    expect(made.calls.find((c) => c.name === "set_edge_suggestion_policy")!.args).toMatchObject({ list_days: 14 });
    // After «Discard» the dialog closes.
    fireEvent.change(screen.getByLabelText("Days a suggestion stays listed"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(closed).toBe(1);
  });

  it("the question also offers «Save changes», with the focus: saved, it goes on; refused, it stays", async () => {
    let refuse = true;
    const made = fakeAdapter((name) =>
      name === "get_edge_suggestion_policy"
        ? on
        : name === "set_edge_suggestion_policy" && refuse
          ? { isError: true, structuredContent: { error: { reason: "suggestion_policy_invalid" } } }
          : { structuredContent: { counts: {}, days: 30, commit: "c" } },
    );
    const s = inSettings(made);
    fireEvent.change(await screen.findByLabelText("Days a suggestion stays listed"), { target: { value: "14" } });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    const question = screen.getByRole("alertdialog", { name: "Discard changes?" });
    const save = within(question).getByRole("button", { name: "Save changes" });
    expect(document.activeElement).toBe(save);
    // Refused: nothing is lost, the dialog stays open with the draft.
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(s.closed()).toBe(0);
    expect((screen.getByLabelText("Days a suggestion stays listed") as HTMLInputElement).value).toBe("14");
    // Saved: the dialog goes where the person wanted, here: closed.
    refuse = false;
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(s.closed()).toBe(1));
    expect(made.calls.filter((c) => c.name === "set_edge_suggestion_policy").map((c) => c.args["list_days"])).toEqual([14, 14]);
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

  it("an admin changes intervals: the bar's first «Save» shows the number that becomes overdue, the second saves", async () => {
    const made = fakeAdapter((name, args) =>
      name === "set_review_intervals"
        ? { structuredContent: { overdue_now: 7, commit: args["dry_run"] ? null : "c" } }
        : name === "list_vocabulary"
          ? vocab
          : { structuredContent: {} },
    );
    render(
      <SettingsModal
        adapter={made.adapter}
        initial="review"
        close={() => {}}
        locale="en-US"
        onFileInbox={() => {}}
        setLocale={() => {}}
        showCanonical={false}
        setShowCanonical={() => {}}
        onToast={() => {}}
        onChanged={() => {}}
        onOpenNote={() => {}}
        reloadKey={0}
      />,
    );
    const field = await screen.findByRole("textbox", { name: "Review interval for concept" });
    fireEvent.change(field, { target: { value: "9M" } });
    // No «Save» of its own: the bar of the dialog saves.
    expect(screen.queryByRole("button", { name: "Save …" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    const preview = await screen.findByTestId("interval-preview");
    expect(preview.textContent).toContain("7 sections");
    expect(preview.textContent).toContain("A second “Save changes” below saves.");
    expect(made.calls.filter((c) => c.name === "set_review_intervals")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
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
