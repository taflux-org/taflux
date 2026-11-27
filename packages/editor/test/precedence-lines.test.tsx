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
import { contradictedSectionIds, precedenceBriefs, type Corpus } from "../src/lib/corpus.js";
import type { Adapter, SectionState } from "../src/lib/adapter.js";
import { withFindSections } from "./support/reference-lists.js";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/**
 * The lines on precedence under a hit in the result list (decided
 * 2026-11-18, built 2026-11-19). Until then the list showed one marker
 * («exception», «contradiction») and said nothing of where the other side
 * is, of a more precise rule, or of edges into bundles the person may not
 * read; the search told only the model.
 */

const derived = {
  trust: "confirmed",
  okf: "human-reviewed",
  hash: "sha256:0",
} as const;

function state(over: Partial<SectionState> = {}): SectionState {
  return {
    id: "x",
    validity: "current",
    curation: "human_only",
    classification: "internal",
    tier: "binding",
    type: "policy",
    ...over,
  };
}

const RULE = "sec-aa0001";
const EXC = "sec-bb0001";
const PRECISE = "sec-cc0001";
const OLD = "sec-dd0001";

/** A rule; an exception to it; a more precise one; an archived exception. */
function corpus(): Corpus {
  return {
    exceptionTypes: ["ausnahme_von"],
    refinementTypes: ["verfeinert"],
    notes: [
      {
        file: "spesen.md",
        title: "Spesen",
        folder: "",
        frontmatter: {},
        sections: [
          {
            id: RULE,
            title: "Spesenreglement",
            depth: 1,
            body: "",
            state: state(),
            derived,
          },
        ],
        // From the server: one more edge, from a note this person may not
        // read. Kind and count only.
        hiddenPrecedence: { [RULE]: [{ kind: "contradicts", count: 2 }] },
      },
      {
        file: "projekt.md",
        title: "Projekt",
        folder: "",
        frontmatter: {},
        sections: [
          {
            id: EXC,
            title: "Spesen im Projekt A",
            depth: 1,
            body: "",
            state: state({
              edges: [{ type: "ausnahme_von", to: RULE, state: "confirmed" }],
            }),
            derived,
          },
          {
            id: PRECISE,
            title: "Kilometer",
            depth: 1,
            body: "",
            state: state({
              edges: [{ type: "verfeinert", to: RULE, state: "proposed" }],
            }),
            derived,
          },
          {
            id: OLD,
            title: "Alte Ausnahme",
            depth: 1,
            body: "",
            state: state({
              validity: "superseded",
              edges: [{ type: "ausnahme_von", to: RULE, state: "confirmed" }],
            }),
            derived,
          },
          {
            id: "sec-ee0001",
            title: "Zeigt ins Leere",
            depth: 1,
            body: "",
            state: state({
              // Not in the corpus: unreadable, another space, or gone. The
              // server counts the unreadable ones; nothing is named here.
              edges: [
                { type: "ausnahme_von", to: "sec-ff0001", state: "confirmed" },
              ],
            }),
            derived,
          },
        ],
      },
    ],
  };
}

describe("precedenceBriefs: the lines under each section", () => {
  // Until 2026-11-23 also «and counts what the server held back»: the list
  // no longer counts edges to unreadable sections (ADR 0037).
  it("names both ends of an exception and a refinement, and counts nothing the server held back", () => {
    const b = precedenceBriefs(corpus());
    expect(b.get(RULE)).toEqual({
      lines: [
        {
          kind: "has_exception",
          others: [
            {
              file: "projekt.md",
              id: EXC,
              title: "Spesen im Projekt A",
              proposed: false,
            },
          ],
        },
        {
          kind: "refined_by",
          others: [
            {
              file: "projekt.md",
              id: PRECISE,
              title: "Kilometer",
              proposed: true,
            },
          ],
        },
      ],
    });
    expect(b.get(EXC)?.lines).toEqual([
      expect.objectContaining({ kind: "exception_to" }),
    ]);
    expect(b.get(PRECISE)?.lines).toEqual([
      expect.objectContaining({ kind: "refines" }),
    ]);
  });

  it("leaves out archive and what is not in the corpus", () => {
    const b = precedenceBriefs(corpus());
    // The superseded exception is history: neither end says it.
    expect(JSON.stringify(b.get(RULE))).not.toContain(OLD);
    expect(b.has(OLD)).toBe(false);
    // An edge to a section not in the corpus gives no line and no guess.
    expect(b.has("sec-ee0001")).toBe(false);
  });

  it("a contradiction shows at both ends", () => {
    const c = corpus();
    c.notes[1]!.sections[0]!.state.edges = [
      { type: "contradicts", to: RULE, state: "confirmed" },
    ];
    const b = precedenceBriefs(c);
    expect(b.get(RULE)!.lines[0]!.kind).toBe("contradicts");
    expect(b.get(EXC)!.lines[0]!.kind).toBe("contradicts");
  });
});

describe("the result list shows them under the hit", () => {
  function adapter(): Adapter {
    const c = corpus();
    return {
      callTool: async (name, args) => {
        const ok = (structuredContent: Record<string, unknown>) => ({
          content: [],
          structuredContent,
        });
        switch (name) {
          case "list_notes":
            return ok({
              notes: c.notes.map((n) => ({ file: n.file, title: n.title })),
            });
          case "read_note": {
            // The editor asks for the hidden count with every note.
            expect(args["precedence_hidden"]).toBe(true);
            const n = c.notes.find((x) => x.file === args["file"])!;
            return ok({
              file: n.file,
              frontmatter: { title: n.title },
              sections: n.sections,
              ...(n.hiddenPrecedence
                ? { precedence_hidden: n.hiddenPrecedence }
                : {}),
            });
          }
          case "list_vocabulary":
            return ok({
              terms: [
                { kind: "relation", term: "ausnahme_von", role: "exception" },
                { kind: "relation", term: "verfeinert", role: "refinement" },
              ],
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

  // Until 2026-11-23 «…, the hidden ones as a number»: since ADR 0037 the
  // list says nothing of edges to sections the person may not read; the
  // open note says it, under «Details» and before «Confirm».
  it("one line per kind, the title opens the other side, nothing on the hidden ones", async () => {
    render(<App adapter={withFindSections(adapter())} initialLocale="de-CH" />);
    await screen.findByTestId("inbox-line");
    fireEvent.click(screen.getByRole("button", { name: /^Alle Notizen/ }));
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    await waitFor(() => expect(document.querySelector(".prec")).not.toBeNull());

    // The rule's lines: the first row of the list that has any.
    const prec = [...document.querySelectorAll(".prec")].find((p) =>
      p.textContent?.includes("Ausnahme dazu:"),
    )!;
    expect(prec.textContent).toContain("Ausnahme dazu:");
    expect(prec.textContent).toContain("Spesen im Projekt A");
    expect(prec.textContent).toContain("(gilt dort vor)");
    expect(prec.textContent).toContain("Genauer gefasst in:");
    expect(prec.textContent).toContain("Kilometer (Vorschlag)");
    expect(prec.textContent).not.toContain("nicht lesen darfst");
    // Beside the row, not inside it: a button may not hold another.
    expect(prec.closest("button")).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: "Spesen im Projekt A" }),
    );
    await waitFor(() => expect(window.location.hash).toBe(`#/note/${EXC}`));
  });
});

/**
 * ADR 0036: a contradiction between two rules that each hold only in their
 * own bundle is none; under the hit it reads «ruled differently in», as an
 * edge resolved «both hold» does. Both halves: with one side shared it is
 * a contradiction again.
 */
describe("ruled differently in another bundle (ADR 0036)", () => {
  const two = (farScope: "local" | "shared", type = "widerspricht"): Corpus => ({
    contradictionTypes: ["widerspricht"],
    parallelTypes: ["anders_geregelt_in"],
    notes: [
      {
        file: "a/style.md", title: "A", folder: "a", frontmatter: {}, bundleId: "bnd_a",
        sections: [{ id: "sec-a10001", title: "Stil A", depth: 1, body: "", derived: { ...derived, scope: "local" },
          state: state({ id: "sec-a10001", edges: [{ type, to: "bnd_b:sec-b10001", state: "confirmed" }] }) }],
      },
      {
        file: "b/style.md", title: "B", folder: "b", frontmatter: {}, bundleId: "bnd_b",
        sections: [{ id: "sec-b10001", title: "Stil B", depth: 1, body: "", derived: { ...derived, scope: farScope },
          state: state({ id: "sec-b10001" }) }],
      },
    ],
  });
  const kinds = (c: Corpus) => precedenceBriefs(c).get("sec-a10001")?.lines.map((l) => l.kind);

  it("reads a contradiction between two local rules as parallel, one with a shared side as a contradiction", () => {
    expect(kinds(two("local"))).toEqual(["parallel"]);
    expect(kinds(two("shared"))).toEqual(["contradicts"]);
    expect(kinds(two("shared", "anders_geregelt_in"))).toEqual(["parallel"]);
  });

  // ADR 0049 (2026-11-27): between a local rule (A) and a shared rule of
  // another bundle (B), only A is blocked and marked; B reads «applies
  // here, open only in the bundle of A». Until then both read
  // «contradiction open» and both were marked. Both sides in one test.
  it("marks only the local side; the shared side reads contradicted_locally", () => {
    const c = two("shared");
    expect(kinds(c)).toEqual(["contradicts"]);
    expect(precedenceBriefs(c).get("sec-b10001")?.lines.map((l) => l.kind)).toEqual(["contradicted_locally"]);
    expect([...contradictedSectionIds(c)]).toEqual(["sec-a10001"]);
    // Two shared rules: both marked, as before.
    const both: Corpus = {
      ...c,
      notes: c.notes.map((n) => ({
        ...n,
        sections: n.sections.map((x) => ({ ...x, derived: { ...x.derived, scope: "shared" as const } })),
      })),
    };
    expect([...contradictedSectionIds(both)].sort()).toEqual(["sec-a10001", "sec-b10001"]);
  });
});
