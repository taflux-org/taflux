import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/App.js";
import type { Adapter } from "../src/lib/adapter.js";
import { baseValuesOf, type Corpus, incomingMentions } from "../src/lib/corpus.js";
import { afterConfirm, initialOpen, nextOpenAfter, WINDOW_SIZE, type WindowInput } from "../src/lib/review-window.js";
import { searchBox } from "./helpers.js";
import { withFindSections } from "./support/reference-lists.js";

afterEach(async () => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
  // Opening a section scrolls it into view 80 ms later (`scrollTo` in
  // App.tsx). Let that run while the test document still exists: after the
  // last test of the file it would otherwise fire into a torn-down
  // environment («document is not defined»).
  await new Promise((resolve) => setTimeout(resolve, 100));
});

/**
 * Reviewing while reading. A waiting section stands open as a review block with
 * «Confirm» and «Edit»: one click instead of «Review» → in work → down →
 * «Confirm». The note says once why sections wait; base values stand once
 * at the top; a window of five open blocks keeps its size as blocks are
 * confirmed.
 */

// ---- the pieces, without a page --------------------------------------------

const st = (over: Record<string, unknown> = {}) => ({
  state: {
    id: "x",
    validity: "current" as const,
    curation: "human_only" as const,
    classification: "internal" as const,
    type: "policy",
    ...over,
  },
});

describe("base values of a note (display only)", () => {
  it("are per axis the value most sections have; a tie goes to the earlier one", () => {
    const base = baseValuesOf([
      st({ classification: "confidential" }),
      st(),
      st({ classification: "confidential", tier: "binding" }),
      st({ tier: "recommended" }),
    ] as never);
    expect(base.classification).toBe("confidential");
    expect(base.kind).toBe("policy");
    // binding and recommended once each: the first in the file wins.
    expect(base.bindingness).toBe("binding");
  });

  it("leave out an axis no section has a value for", () => {
    const base = baseValuesOf([st(), st()] as never);
    expect("bindingness" in base).toBe(false);
  });
});

describe("inward mentions from the loaded notes", () => {
  it("find links in every address form, once per section, not to itself", () => {
    const sec = (id: string, title: string, body: string) => ({
      id,
      title,
      depth: 2,
      body,
      ...st(),
      derived: { trust: "unconfirmed", okf: "unverified", hash: "" },
    });
    const corpus = {
      notes: [
        {
          file: "bundles/a/x.md",
          title: "X",
          folder: "a",
          frontmatter: {},
          sections: [
            sec("sec-aaaa01", "Ziel", "Siehe [mich](sec-aaaa01)."),
            sec("sec-aaaa02", "Quelle", "[eins](sec-aaaa01) und [zwei](/x.md#sec-aaaa01)."),
          ],
        },
        {
          file: "bundles/b/y.md",
          title: "Y",
          folder: "b",
          frontmatter: {},
          sections: [sec("sec-bbbb01", "Fremd", "[dort](taflux://bnd_a1b2c3/sec-aaaa01)")],
        },
      ],
    } as unknown as Corpus;
    const m = incomingMentions(corpus);
    expect(m.get("sec-aaaa01")!.map((x) => x.id)).toEqual(["sec-aaaa02", "sec-bbbb01"]);
  });
});

describe("the window of open review blocks (§6.5)", () => {
  const ids = Array.from({ length: 10 }, (_, i) => `s${i}`);
  const input = (waiting: string[], contradicted: string[] = []): WindowInput => ({
    order: ids,
    waiting: new Set(waiting),
    contradicted: new Set(contradicted),
  });

  it("opens the first five waiting ones; a contradiction is open but holds no place", () => {
    const open = initialOpen(input(ids, ["s1"]));
    expect(WINDOW_SIZE).toBe(5);
    // s1 is open beside five others: s0, s2, s3, s4, s5.
    expect([...open].sort()).toEqual(["s0", "s1", "s2", "s3", "s4", "s5"]);
  });

  it("after a confirmation the next waiting one after it opens, not one above", () => {
    const i = input(ids);
    const open = initialOpen(i);
    const r = afterConfirm(i, open, new Set(), "s2");
    expect(r.opened).toBe("s5");
    expect(r.open.has("s2")).toBe(false);
    expect(r.open.size).toBe(5);
  });

  it("with none left after it, the search goes on from the top", () => {
    const i = input(["s1", "s8", "s9"]);
    // s1 was never opened (say the person opened s8 and s9 by hand only).
    const r = afterConfirm(i, new Set(["s9"]), new Set(), "s9");
    expect(r.opened).toBe("s1");
  });

  it("what the person closed stays closed", () => {
    const i = input(ids);
    const r = afterConfirm(i, initialOpen(i), new Set(["s5"]), "s0");
    expect(r.opened).toBe("s6");
  });

  it("eight open, one confirmed: eight open", () => {
    const i = input(ids);
    const eight = new Set(["s0", "s1", "s2", "s3", "s4", "s5", "s6", "s7"]);
    const r = afterConfirm(i, eight, new Set(), "s3");
    expect(r.open.size).toBe(8);
    expect(r.opened).toBe("s8");
  });

  it("a contradiction is not opened in a confirmed one's place", () => {
    const i = input(ids, ["s5"]);
    const r = afterConfirm(i, initialOpen(i), new Set(), "s0");
    expect(r.opened).toBe("s6");
  });

  it("the focus goes to the next open block after the confirmed one, else from the top", () => {
    expect(nextOpenAfter(ids, new Set(["s1", "s4", "s7"]), "s4")).toBe("s7");
    expect(nextOpenAfter(ids, new Set(["s1", "s4"]), "s4")).toBe("s1");
    expect(nextOpenAfter(ids, new Set(["s4"]), "s4")).toBeNull();
  });
});

// ---- on the page -------------------------------------------------------------

const FILE = "bundles/acme/regeln.md";
type Trust = "confirmed" | "unconfirmed";
interface Sec {
  id: string;
  title: string;
  depth: number;
  body: string;
  state: Record<string, unknown>;
  derived: { trust: Trust; okf: string; hash: string };
}

/**
 * «Regeln»: a title section (confirmed) and ten rules, all waiting. Rule 3 is
 * confidential, the rest internal. `contra` adds a contradiction from rule 2
 * to rule 9. `hold` keeps the edges of one section from arriving.
 */
function world(
  opts: {
    contra?: boolean;
    hold?: { id: string; until: Promise<void> };
    /**
     * ADR 0037: the server says rule 2 is blocked by a contradiction with a
     * section the person may not read, and counts that edge.
     */
    hidden?: boolean;
  } = {},
) {
  const dv = (trust: Trust) => ({
    trust,
    okf: trust === "confirmed" ? "human-reviewed" : "unverified",
    hash: "sha256:0",
  });
  const state = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    validity: "current",
    curation: "human_only",
    classification: "internal",
    type: "policy",
    ...over,
  });
  const sections: Sec[] = [
    {
      id: "sec-f00000",
      title: "Regeln",
      depth: 1,
      body: "Einleitung.",
      state: state("sec-f00000"),
      derived: dv("confirmed"),
    },
    ...Array.from({ length: 10 }, (_, i) => {
      const id = `sec-f0000${i + 1 === 10 ? "a" : i + 1}`;
      return {
        id,
        title: `Regel ${i + 1}`,
        depth: 2,
        body: `Text der Regel ${i + 1}.`,
        state: state(id, i === 2 ? { classification: "confidential" } : {}) as Record<string, unknown>,
        derived: dv("unconfirmed"),
        seen_hash: `seen ${id}`,
      };
    }),
  ];
  if (opts.contra) {
    sections[2]!.state = {
      ...sections[2]!.state,
      edges: [{ type: "widerspricht", to: "sec-f00009", state: "confirmed" }],
    };
  }
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const adapter: Adapter = {
    callTool: async (name, args) => {
      calls.push({ name, args });
      const ok = (structuredContent: Record<string, unknown>) => ({
        content: [],
        structuredContent,
      });
      switch (name) {
        case "list_notes":
          return ok({ notes: [{ file: FILE, title: "Regeln" }] });
        case "read_note":
          return ok({
            file: FILE,
            frontmatter: { title: "Regeln" },
            sections,
            ...(opts.hidden
              ? {
                  contradicted_hidden: ["sec-f00002"],
                  admin_groups: ["administration"],
                  precedence_hidden: {
                    "sec-f00002": [{ kind: "contradicts", count: 1 }],
                  },
                }
              : {}),
          } as never);
        case "list_review_queue":
          return ok({
            items: sections
              .filter((x) => x.derived.trust !== "confirmed")
              .map((x) => ({
                file: FILE,
                section_id: x.id,
                title: x.title,
                validity: "current",
                trust: "unconfirmed",
                reason: "never",
                reason_code: "never",
              })),
            withheld_imports: 0,
            inbox: [],
          });
        case "list_quarantine":
          return ok({ items: [] });
        case "list_relations":
          if (opts.hold && args.section_id === opts.hold.id) {
            await opts.hold.until;
          }
          return ok({ relations: [], pending: [] });
        case "list_vocabulary":
          return ok({
            terms: [
              {
                kind: "relation",
                term: "widerspricht",
                synonyms: ["contradicts"],
                role: "contradiction",
              },
            ],
          });
        case "confirm_section":
          for (const x of sections) {
            if (x.id === args.section_id) x.derived = dv("confirmed");
          }
          return ok({ commit: "abcdef1" });
        default:
          return ok({ commit: "abcdef1" });
      }
    },
  };
  return { adapter, calls };
}

async function openNote(adapter: Adapter): Promise<void> {
  render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
  await screen.findByTestId("inbox-line");
  fireEvent.click(screen.getByRole("button", { name: /^All notes/ }));
  fireEvent.keyDown(searchBox(), { key: "Enter" });
  fireEvent.click(await screen.findByText("Regel 1", { selector: "h4" }));
  await screen.findByText("Regeln", { selector: "h1" });
}

const card = (id: string) => document.querySelector<HTMLElement>(`#sec-card-${id}`)!;
const openBlocks = () =>
  [...document.querySelectorAll<HTMLElement>(".nsec.rblock")].map((el) => el.id.replace("sec-card-", ""));
const R = (n: number) => `sec-f0000${n === 10 ? "a" : n}`;
async function confirmIn(id: string): Promise<void> {
  const button = within(card(id)).getByRole("button", { name: "Confirm" });
  await waitFor(() => expect(button).toHaveProperty("disabled", false));
  fireEvent.click(button);
}

describe("review blocks in a note being read", () => {
  it("the five first waiting sections stand open; the others show only a label", async () => {
    const w = world();
    await openNote(w.adapter);
    await waitFor(() => expect(openBlocks()).toHaveLength(5));
    expect(openBlocks()).toEqual([R(1), R(2), R(3), R(4), R(5)]);
    // Closed: the label, no «Confirm».
    expect(card(R(6)).querySelector(".rtag")!.textContent).toBe("Never reviewed");
    expect(within(card(R(6))).queryByRole("button", { name: "Confirm" })).toBeNull();
    // Only open blocks asked for their edges: five calls, not ten.
    await waitFor(() => expect(w.calls.filter((c) => c.name === "list_relations")).toHaveLength(5));
  });

  it("one click confirms, with the level seen; the next one after it opens, and takes the focus on its heading", async () => {
    const w = world();
    await openNote(w.adapter);
    await waitFor(() => expect(openBlocks()).toHaveLength(5));
    // Said beside the button, before the click (CloudNotice.tsx).
    expect(within(card(R(2))).getByTestId("cloud-hint").textContent).toBe(
      "Classification “internal”: once confirmed, agents with a cloud model can read this text too.",
    );
    await confirmIn(R(2));
    await waitFor(() => expect(w.calls.some((c) => c.name === "confirm_section")).toBe(true));
    expect(w.calls.find((c) => c.name === "confirm_section")!.args).toEqual({
      file: FILE,
      section_id: R(2),
      seen_hash: `seen ${R(2)}`,
      seen_classification: "internal",
    });
    await waitFor(() => expect(openBlocks()).toEqual([R(1), R(3), R(4), R(5), R(6)]));
    // On the next open block's heading — not on its «Confirm»: a second
    // Enter must not confirm a second section.
    await waitFor(() => expect(document.activeElement).toBe(card(R(3)).querySelector("h2")));
    expect(card(R(2)).querySelector(".rdone")!.textContent).toBe("confirmed ✓");
    // Exactly one write.
    expect(w.calls.filter((c) => c.name === "confirm_section")).toHaveLength(1);
  });

  it("«Confirm» waits until the section's proposals are on screen", async () => {
    let release: () => void = () => {};
    const until = new Promise<void>((r) => {
      release = r;
    });
    const w = world({ hold: { id: R(1), until } });
    await openNote(w.adapter);
    await waitFor(() => expect(openBlocks()).toHaveLength(5));
    const button = within(card(R(1))).getByRole("button", { name: "Confirm" });
    expect(button).toHaveProperty("disabled", true);
    release();
    await waitFor(() => expect(button).toHaveProperty("disabled", false));
  });

  it("what the person closed stays closed; the window does not open it again", async () => {
    const w = world();
    await openNote(w.adapter);
    await waitFor(() => expect(openBlocks()).toHaveLength(5));
    fireEvent.click(within(card(R(5))).getByRole("button", { name: /^Details/ }));
    expect(openBlocks()).toEqual([R(1), R(2), R(3), R(4)]);
    await confirmIn(R(1));
    await waitFor(() => expect(openBlocks()).toEqual([R(2), R(3), R(4), R(6)]));
  });

  it("closing «Details» takes «Confirm» away, opening brings both back (ADR 0125)", async () => {
    const w = world();
    await openNote(w.adapter);
    await waitFor(() => expect(openBlocks()).toHaveLength(5));
    const both = () => [
      card(R(5)).querySelector(".rdetails") !== null,
      within(card(R(5))).queryByRole("button", { name: "Confirm" }) !== null,
    ];
    expect(both()).toEqual([true, true]);
    fireEvent.click(within(card(R(5))).getByRole("button", { name: /^Details/ }));
    expect(both()).toEqual([false, false]);
    fireEvent.click(within(card(R(5))).getByRole("button", { name: /^Details/ }));
    expect(both()).toEqual([true, true]);
  });

  it("eight open, one confirmed: eight open", async () => {
    const w = world();
    await openNote(w.adapter);
    await waitFor(() => expect(openBlocks()).toHaveLength(5));
    for (const n of [6, 7, 8]) {
      fireEvent.click(within(card(R(n))).getByRole("button", { name: /^Details/ }));
    }
    expect(openBlocks()).toHaveLength(8);
    await confirmIn(R(4));
    await waitFor(() => expect(openBlocks()).toContain(R(9)));
    expect(openBlocks()).toHaveLength(8);
  });

  it("says once for the note why sections wait; «Understood» keeps the counts, for the tab", async () => {
    const w = world();
    await openNote(w.adapter);
    await waitFor(() => expect(document.querySelectorAll(".nwait")).toHaveLength(1));
    const line = document.querySelector(".nwait")!;
    expect(line.textContent).toContain("10 never reviewed");
    expect(line.textContent).toContain("Read, then «Confirm»");
    // No sentence at the sections any more (it stood at each one).
    expect(document.querySelectorAll(".nsec.resting .callout")).toHaveLength(0);
    fireEvent.click(within(line as HTMLElement).getByRole("button", { name: /^Why/ }));
    expect(line.textContent).toContain("New text. Nobody has read it yet.");
    fireEvent.click(within(line as HTMLElement).getByRole("button", { name: "Understood" }));
    expect(line.textContent).toContain("10 never reviewed");
    expect(line.textContent).not.toContain("Read, then");
    expect(window.sessionStorage.getItem("taflux.reviewHelpSeen")).toBe("1");
    // The page again in the same tab (the address keeps the note): short.
    cleanup();
    render(<App adapter={withFindSections(world().adapter)} initialLocale="en-US" />);
    await screen.findByText("Regeln", { selector: "h1" });
    await waitFor(() => expect(document.querySelector(".nwait")?.textContent).not.toContain("Read, then"));
  });

  it("base values stand once at the top; a section names only where it differs", async () => {
    const w = world();
    await openNote(w.adapter);
    await waitFor(() => expect(openBlocks()).toHaveLength(5));
    expect(document.querySelector(".nbase")!.textContent).toBe("Base values: policy · internal · current · human only");
    // Rule 3 is confidential: said in its line; the others say nothing.
    expect(card(R(3)).querySelector(".dev")!.textContent).toContain("confidential");
    expect(card(R(1)).querySelector(".dev")!.textContent).not.toContain("internal");
  });

  it("in a review block the level is never greyed out, though it equals the base value", async () => {
    const w = world();
    await openNote(w.adapter);
    await waitFor(() => expect(openBlocks()).toHaveLength(5));
    const level = card(R(1)).querySelector('.rmeta [data-axis="classification"]')!;
    expect(level.className).not.toContain("same");
    expect(level.textContent).toContain("internal");
    // Both halves: in the details of a section that does not wait, the same
    // value is grey like every value equal to the base.
    fireEvent.click(within(card("sec-f00000")).getByRole("button", { name: /^Details/ }));
    expect(card("sec-f00000").querySelector('.rmeta [data-axis="classification"]')!.className).toContain("same");
    // Shown, never changed: no field and no select while reading.
    expect(card(R(1)).querySelector("input, select")).toBeNull();
  });

  it("«Edit» takes the section into work", async () => {
    const w = world();
    await openNote(w.adapter);
    await waitFor(() => expect(openBlocks()).toHaveLength(5));
    fireEvent.click(within(card(R(2))).getByRole("button", { name: "Edit" }));
    await waitFor(() => expect(card(R(2)).className).toContain("focus"));
  });
});

describe("an open contradiction while reading", () => {
  it("is marked with the red «!» in the line, before «Resolve…» and in the outline; no «Confirm»", async () => {
    const w = world({ contra: true });
    await openNote(w.adapter);
    await waitFor(() => expect(card(R(2)).className).toContain("rblock"));
    for (const n of [2, 9]) {
      const c = card(R(n));
      // In the line under the title …
      expect(c.querySelector(".dev .contra svg")).not.toBeNull();
      expect(c.querySelector(".dev .contra")!.getAttribute("data-tip")).toBe("Contradiction");
      // … and before «Resolve…», which stands for «Confirm».
      const resolve = within(c).getByRole("button", { name: /Resolve…/ });
      expect(resolve.querySelector(".contra svg")).not.toBeNull();
      expect(within(c).queryByRole("button", { name: "Confirm" })).toBeNull();
    }
    // Rule 9 is open though it is the ninth: a contradiction holds no place.
    expect(openBlocks()).toEqual([R(1), R(2), R(3), R(4), R(5), R(6), R(9)]);
    // Not on a section without a contradiction.
    expect(card(R(1)).querySelector(".contra")).toBeNull();
    // The outline: the red mark in the clock's place, and in the legend.
    fireEvent.click(screen.getByRole("button", { name: /^Outline/ }));
    const rows = [...document.querySelectorAll<HTMLElement>(".tocrow")];
    const row = (t: string) => rows.find((r) => r.textContent?.startsWith(t))!;
    expect(row("Regel 2").querySelector(".mark.contra svg")).not.toBeNull();
    expect(row("Regel 1").querySelector(".mark.contra")).toBeNull();
    expect(row("Regel 1").querySelector(".mark.warn svg")).not.toBeNull();
    expect(document.querySelector(".toc-legend")!.textContent).toContain("open contradiction");
  });

  it("«Resolve…» opens the section in work, with the resolve form", async () => {
    const w = world({ contra: true });
    await openNote(w.adapter);
    await waitFor(() => expect(card(R(2)).className).toContain("rblock"));
    fireEvent.click(within(card(R(2))).getByRole("button", { name: /Resolve…/ }));
    await waitFor(() => expect(card(R(2)).className).toContain("focus"));
    expect(w.calls.some((c) => c.name === "confirm_section")).toBe(false);
  });
});

describe("a review run opens its entry for reading (§6.7)", () => {
  it("only the current entry stands open, with «Confirm and continue»; the window is off", async () => {
    const w = world();
    render(<App adapter={withFindSections(w.adapter)} initialLocale="en-US" />);
    await screen.findByTestId("inbox-line");
    fireEvent.click(screen.getByRole("button", { name: /^To review/ }));
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    fireEvent.click(await screen.findByText("Regel 3", { selector: "h4" }));
    await waitFor(() => expect(openBlocks()).toEqual([R(3)]));
    expect(document.querySelector(".nsec.focus")).toBeNull();
    // Focused on its heading, so a screen reader starts there.
    await waitFor(() => expect(document.activeElement).toBe(card(R(3)).querySelector("h2")));
    const next = within(card(R(3))).getByRole("button", {
      name: "Confirm and continue",
    });
    await waitFor(() => expect(next).toHaveProperty("disabled", false));
    fireEvent.click(next);
    await waitFor(() => expect(window.location.hash).toBe(`#/note/${R(4)}`));
    await waitFor(() => expect(openBlocks()).toEqual([R(4)]));
  });
});

describe("a contradiction with a section the person may not read (ADR 0037)", () => {
  it("is said before «Confirm», which is greyed out with the reason; others confirm as before", async () => {
    const w = world({ hidden: true });
    await openNote(w.adapter);
    await waitFor(() => expect(openBlocks()).toContain(R(2)));
    const note = await within(card(R(2))).findByTestId("blocked-hidden");
    expect(note.textContent).toContain("Open contradiction:");
    expect(note.textContent).toContain("a section you may not read");
    expect(note.textContent).toContain("Ask the administrators (administration)");
    const button = within(card(R(2))).getByRole("button", { name: "Confirm" });
    expect(button).toHaveProperty("disabled", true);
    expect(button.getAttribute("title")).toContain("Cannot be confirmed");
    fireEvent.click(button);
    expect(w.calls.some((c) => c.name === "confirm_section")).toBe(false);
    // Rule 1 is not touched by it.
    expect(within(card(R(1))).queryByTestId("blocked-hidden")).toBeNull();
    await confirmIn(R(1));
    await waitFor(() => expect(w.calls.some((c) => c.name === "confirm_section")).toBe(true));
  });

  it("in work too: «Confirm» greyed out, the note above it", async () => {
    const w = world({ hidden: true });
    await openNote(w.adapter);
    await waitFor(() => expect(openBlocks()).toContain(R(2)));
    fireEvent.click(within(card(R(2))).getByRole("button", { name: "Edit" }));
    await waitFor(() => expect(card(R(2)).classList.contains("focus")).toBe(true));
    expect(within(card(R(2))).getByTestId("blocked-hidden")).toBeTruthy();
    expect(within(card(R(2))).getByRole("button", { name: "Confirm" })).toHaveProperty("disabled", true);
  });

  it("counts the edge under «Details», by kind", async () => {
    const w = world({ hidden: true });
    await openNote(w.adapter);
    await waitFor(() => expect(openBlocks()).toContain(R(2)));
    const line = await within(card(R(2))).findByTestId("hidden-edges");
    expect(line.textContent).toBe("1 more edge (contradiction) leads to a section you may not read.");
    expect(within(card(R(1))).queryByTestId("hidden-edges")).toBeNull();
  });

  it("says nothing where the server reports nothing", async () => {
    const w = world();
    await openNote(w.adapter);
    await waitFor(() => expect(openBlocks()).toContain(R(2)));
    expect(document.querySelector("[data-testid=blocked-hidden]")).toBeNull();
    expect(document.querySelector("[data-testid=hidden-edges]")).toBeNull();
  });
});
