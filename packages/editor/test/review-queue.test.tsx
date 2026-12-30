import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/App.js";
import type { Adapter, ReviewItem } from "../src/lib/adapter.js";
import { categoryOf } from "../src/lib/review.js";
import { searchBox } from "./helpers.js";
import { withFindSections } from "./support/reference-lists.js";

afterEach(() => cleanup());

/**
 * §A0, the review view «To review» (editor-ux-konzept-18, E-UX2):
 *  - one row per queue item, none dropped;
 *  - the cut-off reaches the server as `since`;
 *  - confirming needs what is confirmed on screen, and covers one section;
 *  - answering a machine's question is a decision about the level.
 *
 * Rows are grouped by document; the review category is each row's subline.
 * The document ordering is tested in `search-lib.test.ts`.
 */

function state(over: Record<string, unknown> = {}) {
  return {
    validity: "current",
    curation: "human_only",
    classification: "internal",
    ...over,
  };
}

const ASKED: ReviewItem = {
  file: "bundles/acme/reisen.md",
  section_id: "sec-a00001",
  title: "Erstattung",
  validity: "current",
  trust: "confirmed",
  tier: "binding",
  last_reviewed: "2026-01-04",
  proposed_changes: [
    {
      key: "classification",
      from: "internal",
      to: "confidential",
      reason: "names an unannounced acquisition",
      at: "2026-05-02T10:00:00Z",
    },
  ],
  reason: "an agent asks to change classification → confidential",
};
const NEVER: ReviewItem = {
  file: "bundles/acme/neu.md",
  section_id: "sec-b00001",
  title: "Neue Regel",
  validity: "current",
  trust: "unconfirmed",
  reason: "never confirmed by a human",
};
const OUTDATED: ReviewItem = {
  file: "bundles/acme/alt.md",
  section_id: "sec-c00001",
  title: "Geänderter Text",
  validity: "current",
  trust: "confirmed",
  last_reviewed: "2026-03-01",
  confirmation_outdated: true,
  reason: "confirmed, but the text has changed since",
};
const STALE: ReviewItem = {
  file: "bundles/acme/lang.md",
  section_id: "sec-d00001",
  title: "Lange her",
  validity: "current",
  trust: "confirmed",
  last_reviewed: "2024-02-02",
  stale_confirmation: true,
  reason: "never confirmed by a human",
};
const WITHDRAWN: ReviewItem = {
  file: "bundles/acme/zweifel.md",
  section_id: "sec-e00001",
  title: "Angezweifelt",
  validity: "current",
  trust: "unconfirmed",
  last_reviewed: "2026-04-01",
  reason: "never confirmed by a human",
};
const ALL = [ASKED, NEVER, OUTDATED, STALE, WITHDRAWN];

const BODIES: Record<string, string> = {
  "sec-a00001": "Reisen werden erstattet.",
  "sec-b00001": "Reisekosten werden bis 80 Euro erstattet.",
  "sec-c00001": "Geändert.",
  "sec-d00001": "Alt.",
  "sec-e00001": "Zweifelhaft.",
};

function noteFor(item: ReviewItem) {
  return {
    file: item.file,
    frontmatter: { title: `Doc ${item.title}` },
    sections: [
      {
        id: item.section_id,
        title: item.title,
        seen_hash: `seen ${item.section_id}`,
        depth: 1,
        body: BODIES[item.section_id]!,
        state: state({
          id: item.section_id,
          ...(item.proposed_changes ? { proposed_changes: item.proposed_changes } : {}),
        }),
        // Derived by the server since taflux-okf/1 (were state fields).
        derived: {
          trust: item.trust,
          okf: item.trust === "confirmed" ? "human-reviewed" : "unverified",
          hash: "sha256:0",
          ...(item.last_reviewed ? { last_reviewed: item.last_reviewed } : {}),
        },
      },
    ],
  };
}

interface Call {
  name: string;
  args: Record<string, unknown>;
}

function appAdapter(
  items: ReviewItem[] = ALL,
  opts: { holdRelations?: Promise<void> } = {},
): { adapter: Adapter; calls: Call[] } {
  const calls: Call[] = [];
  const adapter: Adapter = {
    callTool: async (name, args) => {
      calls.push({ name, args });
      const ok = (structuredContent: Record<string, unknown>) => ({
        content: [],
        structuredContent,
      });
      switch (name) {
        case "list_notes":
          return ok({
            notes: items.map((i) => ({ file: i.file, title: i.title })),
          });
        case "read_note":
          return ok(noteFor(items.find((i) => i.file === args.file)!) as never);
        case "list_review_queue":
          return ok({ items, withheld_imports: 0, inbox: [] });
        case "list_quarantine":
          return ok({ items: [] });
        case "list_relations":
          if (opts.holdRelations) await opts.holdRelations;
          return ok({ relations: [], pending: [] });
        case "list_vocabulary":
          return ok({ terms: [] });
        default:
          return ok({ state: {} });
      }
    },
  };
  return { adapter, calls };
}

/** From the start page into the review view, through the stack line. */
async function openReview(): Promise<void> {
  fireEvent.click(await screen.findByRole("button", { name: "Review" }));
  await waitFor(() => expect(document.querySelectorAll(".rrow").length).toBeGreaterThan(0));
}

describe("the review view shows every queue row, grouped by document", () => {
  it("puts every row on screen once, with its kind of work as the subline", async () => {
    // One row per item, none dropped or doubled, each showing its category.
    const { adapter } = appAdapter();
    render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
    await openReview();
    await waitFor(() => expect(document.querySelectorAll(".rrow").length).toBe(ALL.length));
    for (const item of ALL) {
      expect(
        Array.from(document.querySelectorAll(".rrow h4")).filter((h) => h.textContent === item.title),
      ).toHaveLength(1);
    }
    expect(document.querySelectorAll(".grp").length).toBe(ALL.length);
    for (const label of [
      "An agent is asking",
      "Never reviewed",
      "Reviewed, but not this version",
      "Not confirmed since the cut-off",
      "Withdrawn after a review",
    ]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
  });

  it("the reason stands in S, M and L (ADR 0105)", async () => {
    const { adapter } = appAdapter();
    render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
    await openReview();
    const row = () => document.querySelector(".rrow")!;
    const reason = row().querySelector(".marker")!.textContent!;
    expect(reason).not.toBe("");
    fireEvent.click(screen.getByRole("radio", { name: /^Focused/ }));
    await waitFor(() => expect(document.querySelector(".rlist.bare")).not.toBeNull());
    expect(row().querySelector(".marker")!.textContent).toBe(reason);
    fireEvent.click(screen.getByRole("radio", { name: /^Detailed/ }));
    await waitFor(() => expect(row().querySelector(".s")?.textContent).toBe(reason));
    window.localStorage.removeItem("taflux.listDetail");
  });

  it("a pending question outranks every other reason to be here", () => {
    // Unchanged from A0: the only row that costs something while it waits.
    expect(categoryOf({ ...STALE, proposed_changes: ASKED.proposed_changes })).toBe("asked");
    expect(categoryOf({ ...STALE, confirmation_outdated: true })).toBe("outdated");
    expect(categoryOf(NEVER)).toBe("never");
    expect(categoryOf(WITHDRAWN)).toBe("withdrawn");
  });
});

describe("the cut-off is the reviewer's, and it reaches the server", () => {
  it("passes `since` on load and reloads when it changes", async () => {
    // «Confirmed before» in the search panel writes `confirmed:<date>`.
    // The whole list is not loaded (Schritt 10): the counts
    // (directory_overview) and the review view (find_sections) carry it.
    const { adapter } = appAdapter();
    const inner = withFindSections(adapter);
    const outer: { name: string; args: Record<string, unknown> }[] = [];
    const recording = {
      ...inner,
      callTool: (name: string, args?: Record<string, unknown>) => {
        outer.push({ name, args: args ?? {} });
        return inner.callTool(name, args ?? {});
      },
    };
    render(<App adapter={recording} initialLocale="en-US" />);
    await openReview();
    for (const tool of ["directory_overview", "find_sections"]) {
      const first = outer.find((c) => c.name === tool && c.args.since !== undefined);
      expect(String(first?.args.since), tool).toMatch(/^\d{4}-\d{2}-\d{2}T00:00:00Z$/);
    }
    expect(outer.some((c) => c.name === "list_review_queue")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Filters: folders and axes" }));
    fireEvent.change(await screen.findByLabelText("confirmed before"), {
      target: { value: "2025-01-01" },
    });
    // Like typed text, a picker reaches the list when the search is sent.
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    await waitFor(() => {
      for (const tool of ["directory_overview", "find_sections"]) {
        expect(
          outer.some((c) => c.name === tool && c.args.since === "2025-01-01T00:00:00Z"),
          tool,
        ).toBe(true);
      }
    });
  });
});

describe("confirming shows the section first, and confirms one section", () => {
  it("will not confirm before what it confirms is on screen", async () => {
    // The button waits for the pending edge changes it would confirm
    // («Erneutes Bestätigen muss Arbeit bleiben»).
    let release: () => void = () => {};
    const held = new Promise<void>((r) => {
      release = r;
    });
    const { adapter } = appAdapter([NEVER], { holdRelations: held });
    render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
    await openReview();
    fireEvent.click(screen.getByText("Neue Regel", { selector: "h4" }));

    const button = (await screen.findByText("Confirm and continue")) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getAllByText(/Reisekosten werden bis 80 Euro/).length).toBeGreaterThan(0);
    release();
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  it("writes trust: confirmed for that one section, and only opens the next", async () => {
    // «Confirm and continue» must not become a sweep: it confirms this row,
    // then opens the next one without confirming it.
    const { adapter, calls } = appAdapter([NEVER, WITHDRAWN]);
    render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
    await openReview();
    fireEvent.click(screen.getByText("Neue Regel", { selector: "h4" }));
    const button = (await screen.findByText("Confirm and continue")) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);

    await waitFor(() => expect(calls.some((c) => c.name === "confirm_section")).toBe(true));
    // The next entry is open, read off the page itself: its address, and
    // the open review block (a run opens it for reading).
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-e00001"));
    await waitFor(() =>
      expect(document.querySelector("#sec-card-sec-e00001.rblock h2")?.textContent).toBe("Angezweifelt"),
    );
    expect(document.querySelector(".nsec.focus")).toBeNull();
    // … and still exactly one write happened.
    const writes = calls.filter((c) => c.name === "confirm_section" || c.name === "set_section_state");
    expect(writes).toHaveLength(1);
    // No timestamp and no confirmation of its own: those are the server's to
    // write; the text and the level on screen are sent as seen (entwurf E8).
    expect(writes[0]!.name).toBe("confirm_section");
    expect(writes[0]!.args).toEqual({
      file: "bundles/acme/neu.md",
      section_id: "sec-b00001",
      seen_hash: "seen sec-b00001",
      seen_classification: "internal",
    });
  });
});

describe("answering a machine's question is a decision about the level", () => {
  /**
   * Opens the question and takes the section into work. It now
   * opens for reading, and reading never changes metadata, the level
   * neither: the review block shows the question
   * without the buttons, and «Edit» leads to them.
   */
  async function openAsked(): Promise<Call[]> {
    const { adapter, calls } = appAdapter([ASKED]);
    render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
    await openReview();
    fireEvent.click(screen.getByText("Erstattung", { selector: "h4" }));
    const block = await waitFor(() => {
      const el = document.querySelector<HTMLElement>("#sec-card-sec-a00001.rblock");
      expect(el).not.toBeNull();
      return el!;
    });
    // Shown while reading, but not answerable there.
    expect(block.textContent).toContain("confidential");
    expect(screen.queryByText("Grant — set confidential")).toBeNull();
    fireEvent.click(within(block).getByRole("button", { name: "Edit" }));
    return calls;
  }

  it("grants by writing the level asked for", async () => {
    const calls = await openAsked();
    fireEvent.click(await screen.findByText("Grant — set confidential"));
    await waitFor(() => expect(calls.some((c) => c.name === "set_section_state")).toBe(true));
    expect(calls.find((c) => c.name === "set_section_state")!.args.patch).toEqual({
      classification: "confidential",
    });
  });

  it("refuses by writing the level that is already there", async () => {
    // Refusing is not "do nothing": a human touching the level is what settles
    // the question and lets the section back into the filtering spaces.
    const calls = await openAsked();
    fireEvent.click(await screen.findByText("Refuse — keep internal"));
    await waitFor(() => expect(calls.some((c) => c.name === "set_section_state")).toBe(true));
    expect(calls.find((c) => c.name === "set_section_state")!.args.patch).toEqual({
      classification: "internal",
    });
  });
});
