import { describe, expect, it } from "vitest";
import type { Adapter, ReviewItem, SectionDerived, SectionState, Trust } from "../src/lib/adapter.js";
import {
  type Corpus,
  folderOf,
  groupByNote,
  indentLevels,
  loadCorpus,
  loadQuarantine,
  reviewRows,
  rowsOf,
} from "../src/lib/corpus.js";
import { contradictionTypes } from "../src/lib/edges.js";
import { overviewRows } from "../src/lib/folder-tree.js";
import { makeI18n } from "../src/lib/i18n.js";
import {
  applyQuery,
  axisValue,
  getFilter,
  listsWholeNotes,
  parseQuery,
  type QueryFormat,
  rewriteQuery,
  setFilter,
} from "../src/lib/query.js";
import { CATEGORIES } from "../src/lib/review.js";

/**
 * editor-ux-konzept-18 §4, the pure functions:
 *  - queries accept both languages and normalise to the canonical form;
 *    `kind` and folders are never translated;
 *  - a view's implied values apply without becoming a token;
 *  - grouping keeps every row; indentation counts visible ancestors.
 */

const de = makeI18n("de-CH");
const en = makeI18n("en-US");
const fmt = (i: ReturnType<typeof makeI18n>): QueryFormat => ({
  key: i.keyLabel,
  value: i.valueLabel,
});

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

/**
 * Trust is derived by the server since taflux-okf/1 and travels next to the
 * state (it was `state.trust` before).
 */
function derived(trust: Trust = "unconfirmed"): SectionDerived {
  return {
    trust,
    okf: trust === "confirmed" ? "human-reviewed" : "unverified",
    hash: "sha256:0",
  };
}

describe("the query language takes either language and stores neither", () => {
  it("parses German and English to the same canonical filter", () => {
    const a = parseQuery("klassifizierung:vertraulich gültigkeit:abgelöst spesen");
    const b = parseQuery("classification:confidential validity:superseded spesen");
    expect(a).toEqual(b);
    expect(a.filters).toEqual({
      classification: ["confidential"],
      validity: ["superseded"],
    });
    expect(a.terms).toEqual(["spesen"]);
  });

  it("accepts the ASCII spelling of umlauts", () => {
    expect(parseQuery("gueltigkeit:abgeloest").filters).toEqual({
      validity: ["superseded"],
    });
  });

  it("never translates kind or folder — both are the customer's data", () => {
    // `kind` is a curated term; translating it would show a word nobody
    // curated. A folder is a path. Both pass through as typed.
    const p = parseQuery("art:Policy ordner:steuern/research");
    expect(p.filters).toEqual({
      kind: ["Policy"],
      folder: ["steuern/research"],
    });
    expect(de.valueLabel("kind", "policy")).toBe("policy");
    expect(de.valueLabel("classification", "internal")).toBe("intern");
  });

  it("writes in the display language and reads back canonically", () => {
    let q = setFilter("", "classification", "internal", fmt(de));
    expect(q).toBe("klassifizierung:intern ");
    expect(getFilter(q, "classification")).toBe("internal");
    // Removing is setting to nothing, and the rest of the query survives.
    q = setFilter("hebesatz klassifizierung:intern ", "classification", "", fmt(de));
    expect(q).toBe("hebesatz ");
  });

  it("a language switch rewrites the filters and keeps the words", () => {
    expect(rewriteQuery("spesen klassifizierung:intern", fmt(en))).toBe("spesen classification:internal ");
  });

  it("the original-form switch shows canonical values even in de-CH", () => {
    const canonical = makeI18n("de-CH", true);
    expect(canonical.valueLabel("validity", "superseded")).toBe("superseded");
    expect(canonical.keyLabel("validity")).toBe("validity");
  });
});

describe("a view brings its own condition, not a token", () => {
  const rows = [
    {
      id: "a",
      title: "A",
      body: "",
      folder: "f",
      state: state(),
      derived: derived("confirmed"),
    },
    {
      id: "b",
      title: "B",
      body: "",
      folder: "f",
      state: state(),
      derived: derived("unconfirmed"),
    },
    {
      id: "c",
      title: "C",
      body: "",
      folder: "f",
      state: state({ validity: "superseded" }),
      derived: derived("confirmed"),
    },
  ];

  it("'current' means confirmed and current, with nothing in the query", () => {
    expect(applyQuery(rows, parseQuery(""), "current").map((r) => r.id)).toEqual(["a"]);
    expect(applyQuery(rows, parseQuery(""), "all").map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("'review' locks nothing — confirmed rows belong in the stack too", () => {
    // Stale confirmations are `trust: confirmed` but still review work (A4).
    expect(applyQuery(rows, parseQuery(""), "review")).toHaveLength(3);
  });

  it("a word finds a section by its id in every spelling", () => {
    const r = [
      {
        id: "sec-d1a95a",
        title: "T",
        body: "",
        folder: "",
        state: state(),
        derived: derived(),
      },
    ];
    for (const w of ["d1a95a", "sec-d1a95a", "#sec-d1a95a"]) {
      expect(applyQuery(r, parseQuery(w), "all")).toHaveLength(1);
    }
  });

  it("a folder filter takes its subfolders along", () => {
    const r = [
      {
        id: "1",
        title: "",
        body: "",
        folder: "acme/steuern",
        state: state(),
        derived: derived(),
      },
      {
        id: "2",
        title: "",
        body: "",
        folder: "acme/steuern/research",
        state: state(),
        derived: derived(),
      },
      {
        id: "3",
        title: "",
        body: "",
        folder: "acme/steuerneu",
        state: state(),
        derived: derived(),
      },
    ];
    expect(applyQuery(r, parseQuery("ordner:acme/steuern"), "all").map((x) => x.id)).toEqual(["1", "2"]);
  });
});

describe("the list keeps every row, and indents only under what is visible", () => {
  it("indentation counts visible ancestors, not heading depth", () => {
    // h1, h2, h3, h2 → 0, 1, 2, 1. A lone h3 stands flush left: an indent
    // must point at something on screen.
    expect(indentLevels([{ depth: 1 }, { depth: 2 }, { depth: 3 }, { depth: 2 }])).toEqual([0, 1, 2, 1]);
    expect(indentLevels([{ depth: 3 }])).toEqual([0]);
    expect(indentLevels([{ depth: 1 }, { depth: 3 }])).toEqual([0, 1]);
  });

  it("a list holds whole notes only when nothing but folders narrows it", () => {
    const whole = (q: string, ctx: Parameters<typeof listsWholeNotes>[1] = "all") =>
      listsWholeNotes(parseQuery(q), ctx);
    expect(whole("")).toBe(true);
    expect(whole("ordner:acme")).toBe(true);
    expect(whole("ordner:acme ordner:beta")).toBe(true);
    expect(whole("", "mine")).toBe(true);
    // A word, an axis, a date: each can leave the parent section out.
    expect(whole("ordner:acme türen")).toBe(false);
    expect(whole("ordner:acme reviewed:open")).toBe(false);
    expect(whole("confirmed:2026-01-01")).toBe(false);
    // These views have a condition of their own.
    expect(whole("", "current")).toBe(false);
    expect(whole("ordner:acme", "review")).toBe(false);
  });

  it("groups by document in order of first appearance", () => {
    const g = groupByNote([
      { file: "a.md", noteTitle: "A", folder: "", id: "1" },
      { file: "b.md", noteTitle: "B", folder: "", id: "2" },
      { file: "a.md", noteTitle: "A", folder: "", id: "3" },
    ]);
    expect(g.map((x) => [x.file, x.rows.map((r) => r.id)])).toEqual([
      ["a.md", ["1", "3"]],
      ["b.md", ["2"]],
    ]);
  });

  it("the folder drops the leading bundles/ and keeps the bundle", () => {
    expect(folderOf("bundles/acme/steuern/x.md")).toBe("acme/steuern");
    expect(folderOf("inbox/x.md")).toBe("inbox");
    expect(folderOf("x.md")).toBe("");
    // The count holds the notes below a folder too.
    expect(
      overviewRows(
        [
          { folder: "acme/steuern", notes: 1 },
          { folder: "acme", notes: 1 },
        ],
        [],
      ),
    ).toEqual([
      { path: "acme", depth: 0, count: 2, kind: "container" },
      { path: "acme/steuern", depth: 1, count: 1, kind: "container" },
    ]);
  });
});

describe("the review stack is grouped by document and drops nothing (E-UX2)", () => {
  const corpus: Corpus = {
    notes: [
      {
        file: "bundles/acme/a.md",
        title: "Alpha",
        folder: "acme",
        frontmatter: {},
        sections: [
          {
            id: "s1",
            title: "One",
            depth: 1,
            body: "b1",
            state: state(),
            derived: derived(),
          },
          {
            id: "s2",
            title: "Two",
            depth: 2,
            body: "b2",
            state: state(),
            derived: derived(),
          },
        ],
      },
      {
        file: "bundles/acme/z.md",
        title: "Zulu",
        folder: "acme",
        frontmatter: {},
        sections: [
          {
            id: "s3",
            title: "Three",
            depth: 1,
            body: "b3",
            state: state(),
            derived: derived(),
          },
        ],
      },
    ],
  };
  const item = (file: string, id: string, over: Partial<ReviewItem> = {}): ReviewItem => ({
    file,
    section_id: id,
    title: id,
    validity: "current",
    trust: "unconfirmed",
    reason: "r",
    ...over,
  });

  it("every queue item is exactly one row, even one the corpus does not hold", () => {
    // An item missing from the corpus still gets a row from the queue fields.
    const items = [
      item("bundles/acme/a.md", "s2", {
        last_reviewed: "2025-01-01",
        trust: "confirmed",
      }),
      item("bundles/acme/z.md", "s3"),
      item("bundles/other/gone.md", "s9", { title: "Gone" }),
      item("bundles/acme/a.md", "s1"),
    ];
    const rows = reviewRows(items, corpus);
    expect(rows).toHaveLength(items.length);
    expect(new Set(rows.map((r) => `${r.file}#${r.id}`)).size).toBe(items.length);
    expect(rows.find((r) => r.id === "s9")!.title).toBe("Gone");
  });

  it("orders documents by their most urgent kind of work, sections in document order", () => {
    const items = [
      // z.md: stale only → rank 3
      item("bundles/acme/z.md", "s3", {
        last_reviewed: "2025-01-01",
        trust: "confirmed",
      }),
      // a.md: s2 never read (rank 1), s1 asked about (rank 0) → a.md first
      item("bundles/acme/a.md", "s2"),
      item("bundles/acme/a.md", "s1", {
        proposed_changes: [{ key: "classification", to: "secret", at: "2026-01-01" }],
      }),
    ];
    const rows = reviewRows(items, corpus);
    expect(rows.map((r) => r.id)).toEqual(["s1", "s2", "s3"]);
    expect(rows.map((r) => r.category)).toEqual(["asked", "never", "stale"]);
  });

  it("the kind of work is a filter, so the cheap pile can still be pulled out", () => {
    const rows = reviewRows(
      [
        item("bundles/acme/a.md", "s1"),
        item("bundles/acme/z.md", "s3", {
          last_reviewed: "2025-01-01",
          trust: "confirmed",
        }),
      ],
      corpus,
    );
    expect(applyQuery(rows, parseQuery("prüfgrund:vor_stichtag"), "review").map((r) => r.id)).toEqual(["s3"]);
    expect(applyQuery(rows, parseQuery("reason:never"), "review").map((r) => r.id)).toEqual(["s1"]);
  });
});

describe("loading goes through the same read tools as everything else", () => {
  function recording(): {
    adapter: Adapter;
    calls: { name: string; args: Record<string, unknown> }[];
  } {
    const calls: { name: string; args: Record<string, unknown> }[] = [];
    return {
      calls,
      adapter: {
        callTool: async (name, args) => {
          calls.push({ name, args });
          if (name === "list_notes")
            return {
              content: [],
              structuredContent: {
                notes: [{ file: "bundles/acme/a.md", title: "Listed" }],
              },
            };
          if (name === "read_note")
            return {
              content: [],
              structuredContent: {
                file: "bundles/acme/a.md",
                frontmatter: { title: "From frontmatter" },
                sections: [
                  {
                    id: "s1",
                    title: "One",
                    depth: 1,
                    body: "",
                    state: state(),
                    derived: derived(),
                  },
                ],
              },
            };
          if (name === "list_quarantine") return { content: [], structuredContent: { items: [] } };
          return { content: [], structuredContent: {} };
        },
      },
    };
  }

  it("reads the notes, and never through search_knowledge", async () => {
    // search_knowledge logs a delivery per call and skips superseded
    // sections (E-UX1).
    const { adapter, calls } = recording();
    const corpus = await loadCorpus(adapter);
    // Then the vocabulary, for the relation names that mean a contradiction
    // (since the edge note; before, the calls ended at read_note).
    expect(calls.map((c) => c.name)).toEqual(["list_notes", "read_note", "list_vocabulary"]);
    expect(rowsOf(corpus)[0]!.noteTitle).toBe("From frontmatter");
    expect(calls.some((c) => c.name === "search_knowledge")).toBe(false);
  });

  it("passes a receipt token through to list_quarantine, and nothing without one", async () => {
    const { adapter, calls } = recording();
    await loadQuarantine(adapter, "qtok-abc123");
    await loadQuarantine(adapter);
    const q = calls.filter((c) => c.name === "list_quarantine");
    expect(q[0]!.args).toEqual({ token: "qtok-abc123" });
    expect(q[1]!.args).toEqual({});
  });
});

describe("a contradiction marks both ends, though only one end stores it", () => {
  // The edge is stored once, at its owner (entwurf §2.5), so `rowsOf` works it out over the
  // corpus.
  const section = (id: string, edges: SectionState["edges"] = []) => ({
    id,
    title: id,
    depth: 1,
    body: "",
    state: state({ id, edges }),
    derived: derived(),
  });
  const corpus = (edgeState: "proposed" | "confirmed" | "removed"): Corpus => ({
    notes: [
      {
        file: "a.md",
        title: "A",
        folder: "",
        frontmatter: {},
        sections: [
          section("sec-aaaaaa", [
            {
              type: "contradicts",
              to: "taflux://bnd_a1b2c3/sec-bbbbbb",
              state: edgeState,
            },
          ]),
          section("sec-cccccc"),
        ],
      },
      {
        file: "b.md",
        title: "B",
        folder: "",
        frontmatter: {},
        sections: [section("sec-bbbbbb")],
      },
    ],
  });

  it("marks the owner and the target, and nothing else", () => {
    const marked = rowsOf(corpus("confirmed"))
      .filter((r) => r.contradicted)
      .map((r) => r.id);
    expect(marked).toEqual(["sec-aaaaaa", "sec-bbbbbb"]);
  });

  it("an open contradiction is review work: category «contradiction», first in urgency", () => {
    const rows = rowsOf(corpus("confirmed"));
    expect(rows.filter((r) => r.category === "contradiction").map((r) => r.id)).toEqual(["sec-aaaaaa", "sec-bbbbbb"]);
    expect(CATEGORIES[0]).toBe("contradiction");
    // prüfgrund:widerspruch finds them in any view.
    const found = applyQuery(rows, parseQuery("prüfgrund:widerspruch"), "all");
    expect(found.map((r) => r.id)).toEqual(["sec-aaaaaa", "sec-bbbbbb"]);
  });

  it("a contradiction to archive is history, not a marker (docs/entwurf/vorrang.md)", () => {
    const base = corpus("confirmed");
    const archived: Corpus = {
      notes: base.notes.map((n) =>
        n.file !== "b.md"
          ? n
          : {
              ...n,
              sections: n.sections.map((x) => ({
                ...x,
                state: { ...x.state, validity: "superseded" as const },
              })),
            },
      ),
    };
    expect(rowsOf(archived).filter((r) => r.contradicted)).toHaveLength(0);
  });

  it("a decided exception marks both ends, calmly", () => {
    const base = corpus("confirmed");
    const decided: Corpus = {
      exceptionTypes: ["ausnahme_von"],
      notes: base.notes.map((n) => ({
        ...n,
        sections: n.sections.map((x) => ({
          ...x,
          state: {
            ...x.state,
            ...(x.state.edges
              ? {
                  edges: x.state.edges.map((e) => ({
                    ...e,
                    type: "ausnahme_von",
                  })),
                }
              : {}),
          },
        })),
      })),
    };
    const rows = rowsOf(decided);
    expect(rows.filter((r) => r.exception).map((r) => r.id)).toEqual(["sec-aaaaaa", "sec-bbbbbb"]);
    expect(rows.some((r) => r.contradicted)).toBe(false);
  });

  it("knows a contradiction by the synonym `contradicts`, whatever the term is called", () => {
    const base = corpus("confirmed");
    const named: Corpus = {
      notes: base.notes.map((n) => ({
        ...n,
        sections: n.sections.map((x) => ({
          ...x,
          state: {
            ...x.state,
            ...(x.state.edges
              ? {
                  edges: x.state.edges.map((e) => ({
                    ...e,
                    type: "widerspricht",
                  })),
                }
              : {}),
          },
        })),
      })),
    };
    // Without the vocabulary only `contradicts` counts.
    expect(rowsOf(named).filter((r) => r.contradicted)).toHaveLength(0);
    const withVocab: Corpus = {
      ...named,
      contradictionTypes: contradictionTypes([
        { term: "widerspricht", synonyms: ["contradicts"] },
        { term: "betrifft", synonyms: [] },
      ]),
    };
    expect(
      rowsOf(withVocab)
        .filter((r) => r.contradicted)
        .map((r) => r.id),
    ).toEqual(["sec-aaaaaa", "sec-bbbbbb"]);
  });

  it("a proposed contradiction counts; a removed one does not", () => {
    expect(rowsOf(corpus("proposed")).filter((r) => r.contradicted)).toHaveLength(2);
    expect(rowsOf(corpus("removed")).filter((r) => r.contradicted)).toHaveLength(0);
  });
});

describe("the reviewed axis has the three derived values", () => {
  it("filters on 'confirmed in another version' in either language", () => {
    const rows = [
      {
        id: "a",
        title: "",
        body: "",
        folder: "",
        state: state(),
        derived: derived("confirmed"),
      },
      {
        id: "b",
        title: "",
        body: "",
        folder: "",
        state: state(),
        derived: derived("confirmed_other_text"),
      },
    ];
    for (const q of ["reviewed:confirmed_other_text", "geprüft:bestätigt_andere_fassung"]) {
      expect(applyQuery(rows, parseQuery(q), "all").map((r) => r.id)).toEqual(["b"]);
    }
  });
});

describe("a value missing in a hand-written file is the server's", () => {
  // Decided with the user in Schritt 10 (Befund 2): the editor showed and
  // filtered a missing classification as `internal` and a missing
  // bindingness as `recommended`, while the server works with `secret`
  // and `informational` for such a section (and the lists now come from
  // the server). Both halves: missing values are the server's; a stored
  // value is still what it is.
  const row = (state: Partial<SectionState>) => ({
    state: { id: "sec-000001", validity: "current", curation: "human_only", ...state } as SectionState,
    derived: { trust: "unconfirmed" as Trust },
  });
  it("missing: secret and informational", () => {
    expect(axisValue(row({}), "classification")).toBe("secret");
    expect(axisValue(row({}), "bindingness")).toBe("informational");
    expect(axisValue(row({}), "kind")).toBe("");
  });
  it("stored: as stored", () => {
    expect(axisValue(row({ classification: "internal" }), "classification")).toBe("internal");
    expect(axisValue(row({ tier: "recommended" }), "bindingness")).toBe("recommended");
    expect(axisValue(row({ type: "policy" }), "kind")).toBe("policy");
  });
});
