import { describe, it, expect, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { App } from "../src/App.js";
import { searchBox } from "./helpers.js";
import type { Adapter } from "../src/lib/adapter.js";
import { withFindSections } from "./support/reference-lists.js";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/**
 * §4.4, step 5: the review run and the quarantine run (decided 2026-10-03:
 * the closing message names «confirmed elsewhere» apart; ← onto an entry
 * confirmed in this run shows it, without «Confirm»; the quarantine run holds
 * quarantine entries only).
 */

type Trust = "confirmed" | "unconfirmed";
interface Sec {
  id: string;
  title: string;
  depth: number;
  body: string;
  state: Record<string, unknown>;
  /** Derived by the server since taflux-okf/1 (was `state.trust`). */
  derived: { trust: Trust; okf: string; hash: string };
}

function world() {
  const dv = (trust: Trust) => ({
    trust,
    okf: trust === "confirmed" ? "human-reviewed" : "unverified",
    hash: "sha256:0",
  });
  const st = (_trust: Trust) => ({
    validity: "current",
    curation: "human_only",
    classification: "internal",
    type: "policy",
  });
  const notes: {
    file: string;
    frontmatter: { title: string };
    sections: Sec[];
  }[] = [
    {
      file: "bundles/acme/a.md",
      frontmatter: { title: "Alpha" },
      sections: [
        {
          id: "sec-a00001",
          title: "Alpha",
          depth: 1,
          body: "Eins.",
          state: st("unconfirmed"),
          derived: dv("unconfirmed"),
        },
        {
          id: "sec-a00002",
          title: "Alpha zwei",
          depth: 2,
          body: "Zwei.",
          state: st("unconfirmed"),
          derived: dv("unconfirmed"),
        },
      ],
    },
    {
      file: "bundles/acme/b.md",
      frontmatter: { title: "Beta" },
      sections: [
        {
          id: "sec-b00001",
          title: "Beta",
          depth: 1,
          body: "Drei.",
          state: st("unconfirmed"),
          derived: dv("unconfirmed"),
        },
      ],
    },
  ];
  const quarantine = [
    {
      file: "bundles/acme/q.md",
      section_id: "sec-c00001",
      title: "Blind eins",
      body: "x",
    },
    {
      file: "bundles/acme/q.md",
      section_id: "sec-c00002",
      title: "Blind zwei",
      body: "y",
    },
  ];
  const calls: string[] = [];
  const confirm = (id: string) => {
    for (const n of notes) {
      for (const x of n.sections) if (x.id === id) x.derived = dv("confirmed");
    }
  };
  const adapter: Adapter = {
    callTool: async (name, args) => {
      calls.push(name);
      const ok = (structuredContent: Record<string, unknown>) => ({
        content: [],
        structuredContent,
      });
      switch (name) {
        case "list_notes":
          return ok({
            notes: notes.map((n) => ({
              file: n.file,
              title: n.frontmatter.title,
            })),
          });
        case "read_note":
          return ok(notes.find((n) => n.file === args["file"])! as never);
        case "list_review_queue":
          return ok({
            items: notes.flatMap((n) =>
              n.sections
                .filter((x) => x.derived.trust !== "confirmed")
                .map((x) => ({
                  file: n.file,
                  section_id: x.id,
                  title: x.title,
                  validity: "current",
                  trust: "unconfirmed",
                  reason: "never",
                  reason_code: "never",
                })),
            ),
            withheld_imports: 0,
            inbox: [],
          });
        case "list_quarantine":
          return ok({ items: quarantine });
        case "free_section": {
          const i = quarantine.findIndex(
            (q) => q.section_id === args["section_id"],
          );
          if (i >= 0) quarantine.splice(i, 1);
          return ok({ commit: "abcdef1" });
        }
        // Confirming is `confirm_section` since taflux-okf/1 (was a
        // `set_section_state` patch).
        case "confirm_section":
          confirm(String(args["section_id"]));
          return ok({ commit: "abcdef1" });
        case "list_relations":
          return ok({ relations: [], pending: [] });
        default:
          return ok({ commit: "abcdef1" });
      }
    },
  };
  return { adapter, calls, confirm, quarantine };
}

async function openReview(adapter: Adapter, title: string): Promise<void> {
  render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
  await screen.findByTestId("inbox-line");
  fireEvent.click(screen.getByRole("button", { name: /^To review/ }));
  fireEvent.keyDown(searchBox(), { key: "Enter" });
  fireEvent.click(await screen.findByText(title, { selector: "h4" }));
}

const run = () => screen.queryByRole("region", { name: "Review run" });
/**
 * Clicks «Confirm and continue» once it can be pressed: after each move it
 * waits for the section's relations (pending edges must be on screen before
 * they can be confirmed), as a person waits for the button.
 */
async function confirmHere(): Promise<void> {
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Confirm and continue" }),
    ).toHaveProperty("disabled", false),
  );
  fireEvent.click(screen.getByRole("button", { name: "Confirm and continue" }));
}

describe("§4.4: the review run", () => {
  it("shows the position; → moves on without confirming anything", async () => {
    const w = world();
    await openReview(w.adapter, "Alpha");
    await waitFor(() => expect(run()?.textContent).toContain("Review 1 of 3"));
    fireEvent.click(
      screen.getByRole("button", { name: "Next entry, without confirming" }),
    );
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-a00002"));
    expect(run()!.textContent).toContain("Review 2 of 3");
    expect(w.calls).not.toContain("confirm_section");
  });

  it("confirm, confirm, confirm: back at the list with «All 3 reviewed», no step added", async () => {
    const w = world();
    await openReview(w.adapter, "Alpha");
    await waitFor(() => expect(run()).not.toBeNull());
    const length = window.history.length;
    for (const next of ["#/note/sec-a00002", "#/note/sec-b00001"]) {
      await confirmHere();
      await waitFor(() => expect(window.location.hash).toBe(next));
    }
    await confirmHere();
    await waitFor(() => expect(window.location.hash).toBe("#/list/review"));
    expect(screen.getByTestId("run-end").textContent).toContain(
      "All 3 reviewed",
    );
    expect(window.history.length).toBe(length);
  });

  it("an entry left behind by → is counted as skipped", async () => {
    const w = world();
    await openReview(w.adapter, "Alpha");
    await waitFor(() => expect(run()).not.toBeNull());
    fireEvent.click(
      screen.getByRole("button", { name: "Next entry, without confirming" }),
    );
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-a00002"));
    await confirmHere();
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-b00001"));
    await confirmHere();
    await waitFor(() => expect(window.location.hash).toBe("#/list/review"));
    expect(screen.getByTestId("run-end").textContent).toBe(
      "2 reviewed, 1 skipped",
    );
  });

  it("one confirmed elsewhere meanwhile is skipped and named apart", async () => {
    const w = world();
    await openReview(w.adapter, "Alpha");
    await waitFor(() => expect(run()).not.toBeNull());
    // Another window confirms the second entry.
    w.confirm("sec-a00002");
    await confirmHere();
    // The reload after the confirmation shows it gone: on to the third.
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-b00001"));
    await confirmHere();
    await waitFor(() => expect(window.location.hash).toBe("#/list/review"));
    expect(screen.getByTestId("run-end").textContent).toBe(
      "2 reviewed, 1 confirmed elsewhere",
    );
  });

  it("← onto an entry confirmed in this run shows it, without «Confirm»", async () => {
    const w = world();
    await openReview(w.adapter, "Alpha");
    await waitFor(() => expect(run()).not.toBeNull());
    await confirmHere();
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-a00002"));
    fireEvent.click(
      screen.getByRole("button", {
        name: "Previous entry, without confirming",
      }),
    );
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-a00001"));
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Confirm and continue" }),
      ).toBeNull(),
    );
    expect(run()!.textContent).toContain("Review 1 of 3");
  });

  it("the run survives a reload: it is in the entry", async () => {
    const w = world();
    await openReview(w.adapter, "Alpha");
    await waitFor(() => expect(run()).not.toBeNull());
    cleanup();
    render(<App adapter={withFindSections(w.adapter)} initialLocale="en-US" />);
    await waitFor(() => expect(run()?.textContent).toContain("Review 1 of 3"));
  });

  it("outside review there is no run", async () => {
    const w = world();
    render(<App adapter={withFindSections(w.adapter)} initialLocale="en-US" />);
    await screen.findByTestId("inbox-line");
    fireEvent.click(screen.getByRole("button", { name: /^All notes/ }));
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    fireEvent.click(await screen.findByText("Beta", { selector: "h4" }));
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-b00001"));
    expect(run()).toBeNull();
  });
});

describe("§4.4: the quarantine run", () => {
  it("release, release: back at the list with «All 2 dealt with»", async () => {
    const w = world();
    render(<App adapter={withFindSections(w.adapter)} initialLocale="en-US" />);
    await screen.findByTestId("inbox-line");
    fireEvent.click(screen.getByRole("button", { name: /^Quarantine/ }));
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    fireEvent.click(await screen.findByText("Blind eins", { selector: "h4" }));
    const bar = await screen.findByRole("region", { name: "Quarantine run" });
    expect(bar.textContent).toContain("Entry 1 of 2");
    fireEvent.click(screen.getByRole("button", { name: "Release" }));
    await waitFor(() =>
      expect(
        screen.getByRole("region", { name: "Quarantine run" }).textContent,
      ).toContain("Entry 2 of 2"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Release" }));
    await waitFor(() => expect(window.location.hash).toBe("#/list/quarantine"));
    expect(screen.getByTestId("run-end").textContent).toContain(
      "All 2 dealt with",
    );
  });
});

describe("runs as commands («/», 2026-10-03)", () => {
  async function slashCommand(text: string): Promise<void> {
    render(<App adapter={withFindSections(world().adapter)} initialLocale="en-US" />);
    await screen.findByTestId("inbox-line");
    fireEvent.click(screen.getByRole("button", { name: /^All notes/ }));
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    await waitFor(() => expect(window.location.hash).toBe("#/list/all"));
    fireEvent.change(searchBox(), { target: { value: text } });
  }
  const actions = () =>
    [...document.querySelectorAll(".actionrow")].map((a) => a.textContent);

  it("«/start» offers the review run with what waits; Enter opens its first entry", async () => {
    await slashCommand("/start");
    expect(actions()).toEqual(["Start the review run3"]);
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    await waitFor(() => expect(window.location.hash).toBe("#/note/sec-a00001"));
    await waitFor(() => expect(run()?.textContent).toContain("Review 1 of 3"));
  });

  it("«/work» opens the quarantine run at its first entry", async () => {
    await slashCommand("/work");
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    await waitFor(() => expect(window.location.hash).toBe("#/quarantine"));
    const bar = await screen.findByRole("region", { name: "Quarantine run" });
    expect(bar.textContent).toContain("Entry 1 of 2");
  });

  it("a run with nothing waiting is not offered", async () => {
    const w = world();
    w.quarantine.splice(0);
    render(<App adapter={withFindSections(w.adapter)} initialLocale="en-US" />);
    await screen.findByTestId("inbox-line");
    fireEvent.click(screen.getByRole("button", { name: /^All notes/ }));
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    fireEvent.change(searchBox(), { target: { value: "/work" } });
    expect(document.querySelectorAll(".actionrow")).toHaveLength(0);
  });
});

describe("the match count sits above the list, not beside the field", () => {
  it("shows the count there, with the singular for one", async () => {
    render(<App adapter={withFindSections(world().adapter)} initialLocale="en-US" />);
    await screen.findByTestId("inbox-line");
    fireEvent.click(screen.getByRole("button", { name: /^All notes/ }));
    fireEvent.change(searchBox(), { target: { value: "beta" } });
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    await waitFor(() =>
      expect(document.querySelector(".rcount")?.textContent).toBe("1 match"),
    );
    // Both halves: in the list, and no longer in the bar beside the field.
    expect(document.querySelector(".qbar2")!.textContent).not.toMatch(
      /\d+ match/,
    );
  });
});
