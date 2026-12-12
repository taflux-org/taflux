import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

import { StalenessBox, StalenessProposals } from "../src/panels/StalenessProposals.js";
import { ReviewCadence } from "../src/panels/SettingsModal.js";
import type { Staleness } from "../src/lib/use-staleness.js";
import { fakeAdapter } from "./helpers.js";

/**
 * The window «Recently created and maybe outdated» (ADR 0080): whoever may
 * confirm the older section decides — «Mark as superseded» sets the edge
 * through set_relation first, then takes the proposal off the list; «Not
 * outdated» only takes it off. Whoever only created the new one opens both.
 */

afterEach(cleanup);

const item = (mayDecide: boolean) => ({
  new: { file: "team/neu.md", section_id: "sec-aaaaaa", title: "Neue Regel" },
  older: { file: "team/alt.md", section_id: "sec-bbbbbb", title: "Alte Regel" },
  at: "2026-12-12T08:00:00.000Z",
  mine: !mayDecide,
  may_decide: mayDecide,
});

function show(staleness: Staleness, fail?: string) {
  const made = fakeAdapter((name) =>
    name === fail
      ? { isError: true, structuredContent: { error: { reason: "staleness_not_open" } } }
      : { structuredContent: {} },
  );
  const decided: number[] = [];
  render(
    <StalenessProposals
      adapter={made.adapter}
      open
      onClose={() => {}}
      staleness={staleness}
      onDecided={() => decided.push(1)}
      onOpen={() => {}}
    />,
  );
  // `list_bundles` is the reading of the own area's name (area-display.ts).
  const writes = () => made.calls.filter((c) => c.name !== "list_bundles");
  return { ...made, writes, decided };
}

describe("StalenessProposals", () => {
  it("«Mark as superseded»: the edge first, the new supersedes the older, then off the list", async () => {
    const s = show({ items: [item(true)], rel: "ersetzt", days: 30 });
    fireEvent.click(await screen.findByRole("button", { name: "Mark as superseded" }));
    await waitFor(() => expect(s.decided).toHaveLength(1));
    expect(s.writes().map((c) => c.name)).toEqual(["set_relation", "settle_staleness_proposal"]);
    expect(s.writes()[0]!.args).toEqual({
      file: "team/neu.md",
      section_id: "sec-aaaaaa",
      rel: "ersetzt",
      target: "team/alt.md#sec-bbbbbb",
    });
    expect(s.writes()[1]!.args).toMatchObject({ outcome: "superseded" });
  });

  it("«Not outdated» only takes it off the list", async () => {
    const s = show({ items: [item(true)], rel: "ersetzt", days: 30 });
    fireEvent.click(await screen.findByRole("button", { name: "Not outdated" }));
    await waitFor(() => expect(s.decided).toHaveLength(1));
    expect(s.writes().map((c) => c.name)).toEqual(["settle_staleness_proposal"]);
    expect(s.writes()[0]!.args).toMatchObject({ outcome: "dismissed" });
  });

  it("a refused edge is said, and nothing is taken off the list", async () => {
    const s = show({ items: [item(true)], rel: "ersetzt", days: 30 }, "set_relation");
    fireEvent.click(await screen.findByRole("button", { name: "Mark as superseded" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(s.writes().map((c) => c.name)).toEqual(["set_relation"]);
    expect(s.decided).toEqual([]);
  });

  it("whoever only created the new section may open both, not decide", async () => {
    show({ items: [item(false)], rel: "ersetzt", days: 30 });
    expect(await screen.findByRole("button", { name: "Open older" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Mark as superseded" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Not outdated" })).toBeNull();
  });
});

describe("StalenessBox on the note", () => {
  it("decides there, the same way as the window", async () => {
    const made = fakeAdapter(() => ({ structuredContent: {} }));
    const decided: number[] = [];
    render(
      <StalenessBox
        adapter={made.adapter}
        items={[item(true)]}
        rel="ersetzt"
        onDecided={() => decided.push(1)}
        onOpen={() => {}}
      />,
    );
    expect(await screen.findByText(/Resembles the newer section/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Not outdated" }));
    await waitFor(() => expect(decided).toHaveLength(1));
    expect(
      made.calls.filter((c) => c.name !== "list_bundles").map((c) => c.name),
    ).toEqual(["settle_staleness_proposal"]);
  });

  it("says who decides, when it is not the reader", async () => {
    const made = fakeAdapter(() => ({ structuredContent: {} }));
    render(
      <StalenessBox
        adapter={made.adapter}
        items={[item(false)]}
        rel="ersetzt"
        onDecided={() => {}}
        onOpen={() => {}}
      />,
    );
    expect(await screen.findByText(/Whoever may confirm this section decides/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Not outdated" })).toBeNull();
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
