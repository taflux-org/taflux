import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";

import { EdgeProposals } from "../src/panels/EdgeProposals.js";
import { fakeAdapter } from "./helpers.js";

/**
 * «Links to confirm» from the start page (C5, decided 2026-11-26,
 * docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-88b88e0): the open links
 * the server lists to the person, each decided with settle_relation.
 * Proposal: «Confirm» confirms, «Discard» rejects. Removal wish: «Remove»
 * grants it (reject), «Keep» turns it down (confirm).
 */

afterEach(cleanup);

const PROPOSAL = {
  file: "brandschutz/regel-t.md",
  section_id: "sec-aaaaaa",
  title: "Regel T",
  bundle: "brandschutz",
  rel: "betrifft",
  target: "bnd_1c0004:sec-bbbbbb",
  state: "proposed",
  note: "Beide nennen Fluchtwege",
  target_file: "brandschutz/regel-u.md",
  target_section_id: "sec-bbbbbb",
  target_title: "Regel U",
  target_bundle: "brandschutz",
};
const REMOVAL = {
  ...PROPOSAL,
  file: "brandschutz/regel-u.md",
  section_id: "sec-bbbbbb",
  title: "Regel U",
  target: "bnd_1c0004:sec-aaaaaa",
  state: "removed",
  note: undefined,
  target_file: "brandschutz/regel-t.md",
  target_section_id: "sec-aaaaaa",
  target_title: "Regel T",
};

function box(opts: { refuse?: boolean; items?: unknown[]; total?: number } = {}) {
  const decided: number[] = [];
  const opened: string[] = [];
  let items = opts.items ?? [PROPOSAL, REMOVAL];
  const made = fakeAdapter((name, args) => {
    if (name === "list_edge_proposals") {
      const offset = (args["offset"] as number | undefined) ?? 0;
      return {
        structuredContent: { items: items.slice(offset), total: opts.total ?? items.length, offset },
      };
    }
    if (name === "settle_relation") {
      if (opts.refuse) {
        return {
          isError: true,
          structuredContent: { error: { reason: "role_missing_confirmer", params: { path: "brandschutz" } } },
          text: "refused",
        };
      }
      items = items.filter((i) => (i as { file: string }).file !== args["file"]);
      return { structuredContent: {} };
    }
    return { structuredContent: {} };
  });
  render(
    <EdgeProposals
      adapter={made.adapter}
      open
      onClose={() => undefined}
      onDecided={() => decided.push(1)}
      onOpen={(file, id) => opened.push(`${file}#${id}`)}
    />,
  );
  return { ...made, decided, opened };
}

const rows = () => screen.getAllByTestId("edge-proposal");

describe("the window «Links to confirm»", () => {
  it("names both sections, the relation and the note, and marks a removal wish", async () => {
    box();
    await waitFor(() => expect(rows()).toHaveLength(2));
    const [p, r] = rows();
    expect(p!.textContent).toContain("Regel T");
    expect(p!.textContent).toContain("betrifft");
    expect(p!.textContent).toContain("Regel U");
    expect(p!.textContent).toContain("Beide nennen Fluchtwege");
    expect(within(p!).getByRole("button", { name: "Confirm" })).toBeTruthy();
    expect(within(p!).getByRole("button", { name: "Discard" })).toBeTruthy();
    // Until 2026-11-27 «An agent asks to remove …»: only an agent's removal
    // waited. Since ADR 0048 (point 2) a person's delete_relation of a
    // confirmed link is a removal wish too.
    expect(r!.textContent).toContain("Someone asks to remove this confirmed link.");
    expect(within(r!).getByRole("button", { name: "Remove" })).toBeTruthy();
    expect(within(r!).getByRole("button", { name: "Keep" })).toBeTruthy();
  });

  // ADR 0048, point 4: a confirmation lapses when one of the two texts
  // changes; the link is listed again and decided like a proposal.
  it("marks a lapsed confirmation and offers «Confirm» and «Discard»", async () => {
    const { calls } = box({ items: [{ ...PROPOSAL, state: "lapsed" }] });
    await waitFor(() => expect(rows()).toHaveLength(1));
    const [l] = rows();
    expect(l!.textContent).toContain("Confirmed, but one of the two texts has changed since.");
    expect(l!.textContent).not.toContain("asks to remove");
    fireEvent.click(within(l!).getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(calls.some((c) => c.name === "settle_relation" && c.args["decision"] === "confirm")).toBe(true),
    );
  });

  it("confirms a proposal through settle_relation, then counts again and lists again", async () => {
    const { calls, decided } = box();
    await waitFor(() => expect(rows()).toHaveLength(2));
    fireEvent.click(within(rows()[0]!).getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(calls.find((c) => c.name === "settle_relation")!.args).toEqual({
      file: "brandschutz/regel-t.md",
      section_id: "sec-aaaaaa",
      rel: "betrifft",
      target: "bnd_1c0004:sec-bbbbbb",
      decision: "confirm",
    });
    expect(decided).toHaveLength(1);
    // Neither set_relation nor delete_relation: they need maintainer and
    // reopen both sections.
    expect(calls.some((c) => c.name === "set_relation" || c.name === "delete_relation")).toBe(false);
  });

  it("grants a removal wish with «Remove» (reject) and turns it down with «Keep» (confirm)", async () => {
    const first = box({ items: [REMOVAL] });
    await waitFor(() => expect(rows()).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(first.calls.some((c) => c.name === "settle_relation")).toBe(true));
    expect(first.calls.find((c) => c.name === "settle_relation")!.args["decision"]).toBe("reject");
    cleanup();
    const second = box({ items: [REMOVAL] });
    await waitFor(() => expect(rows()).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    await waitFor(() => expect(second.calls.some((c) => c.name === "settle_relation")).toBe(true));
    expect(second.calls.find((c) => c.name === "settle_relation")!.args["decision"]).toBe("confirm");
  });

  it("discards a proposal (reject) and shows a refusal in the person's language, the link still listed", async () => {
    const { calls, decided } = box({ refuse: true });
    await waitFor(() => expect(rows()).toHaveLength(2));
    fireEvent.click(within(rows()[0]!).getByRole("button", { name: "Discard" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(calls.find((c) => c.name === "settle_relation")!.args["decision"]).toBe("reject");
    expect(rows()).toHaveLength(2);
    expect(decided).toHaveLength(0);
  });

  it("opens the owning section, and asks for the next page when more wait", async () => {
    const { calls, opened } = box({ total: 60 });
    await waitFor(() => expect(rows()).toHaveLength(2));
    fireEvent.click(within(rows()[0]!).getByRole("button", { name: "Open" }));
    expect(opened).toEqual(["brandschutz/regel-t.md#sec-aaaaaa"]);
    fireEvent.click(screen.getByRole("button", { name: "Show 58 more" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.name === "list_edge_proposals").at(-1)!.args).toEqual({ limit: 50, offset: 2 }),
    );
  });
});
