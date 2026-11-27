import { describe, it, expect } from "vitest";

import {
  addEdge,
  setEdgeNote,
  normalizeEdgeNote,
  edgesOfSection,
  parseDocument,
  noteStateOf,
  headerOf,
  serializeHeader,
  serializeDocument,
  canonicalHeaderMismatch,
  rawHeaderText,
  runCommitGate,
  deriveSection,
  parseVocabulary,
  EDGE_NOTE_MAX,
  WriteRuleError,
  type Edge,
} from "../src/index.js";
import { noteDoc, sec, humanOk } from "./helpers.js";

/**
 * A note on a typed edge: one line saying why two sections belong together
 * (e.g. «Nur für interne Reisen, damit unterwegs gearbeitet werden kann»).
 * It is stored with the edge in the section's line of the header, written by
 * whoever set the edge, and changed on a confirmed edge by a person only.
 */

const VOCAB = parseVocabulary(
  `---\ntype: schema\nvocabulary:\n  types:\n    - type: guideline\n  relations:\n    - { term: betrifft, reverse: betrifft }\n    - { term: ausnahme_von, reverse: gilt mit Ausnahme von }\n---\n`,
);

const body = "## A {#sec-aaaaaa}\n\nText A.\n\n## B {#sec-bbbbbb}\n\nText B.";

function withEdges(edges: Edge[]) {
  return noteDoc({
    body,
    note: {
      sections: [
        sec({ id: "sec-aaaaaa", verified: [humanOk("Text A.")], edges }),
        sec({ id: "sec-bbbbbb" }),
      ],
    },
  });
}

describe("the note is stored with the edge, in the section's one line", () => {
  it("round-trips byte for byte, with the note last in the edge", () => {
    const text = serializeDocument(
      withEdges([
        {
          type: "ausnahme_von",
          to: "sec-bbbbbb",
          state: "confirmed",
          note: "Nur für interne Reisen, damit unterwegs gearbeitet werden kann.",
        },
      ]),
    );
    expect(text).toContain(
      "edges: [{ type: ausnahme_von, to: sec-bbbbbb, state: confirmed, " +
        'note: "Nur für interne Reisen, damit unterwegs gearbeitet werden kann." }]',
    );
    expect(canonicalHeaderMismatch(text)).toBeNull();
    const again = parseDocument(text);
    expect(serializeHeader(headerOf(again))).toBe(rawHeaderText(text));
    expect(noteStateOf(again).sections[0]!.edges![0]!.note).toBe(
      "Nur für interne Reisen, damit unterwegs gearbeitet werden kann.",
    );
  });

  it("quotes what YAML would read as something else: colons, quotes, hashes, numbers", () => {
    for (const note of [
      "Siehe Vertrag: §4",
      'Kunde sagt "ohne Beleg"',
      "#wichtig",
      "45",
      "true",
      "a, b",
      "{x}",
    ]) {
      const text = serializeDocument(
        withEdges([
          { type: "betrifft", to: "sec-bbbbbb", state: "confirmed", note },
        ]),
      );
      expect(canonicalHeaderMismatch(text)).toBeNull();
      const read = noteStateOf(parseDocument(text)).sections[0]!.edges![0]!;
      expect(read.note).toBe(note);
    }
  });

  it("an edge without a note is written as before (no empty field)", () => {
    const text = serializeDocument(
      withEdges([{ type: "betrifft", to: "sec-bbbbbb", state: "confirmed" }]),
    );
    expect(text).toContain(
      "edges: [{ type: betrifft, to: sec-bbbbbb, state: confirmed }]",
    );
  });

  it("listing a section's edges hands the note on", () => {
    const doc = withEdges([
      { type: "betrifft", to: "sec-bbbbbb", state: "proposed", note: "Weil." },
    ]);
    const state = noteStateOf(doc).sections[0];
    const stored = edgesOfSection(doc, state, "k.md", "sec-aaaaaa").filter(
      (e) => e.origin === "stored",
    );
    expect(stored[0]!.note).toBe("Weil.");
  });
});

describe("the gate refuses a note that is not one short line", () => {
  const gate = (note: string) =>
    runCommitGate(
      "k.md",
      parseDocument(
        serializeDocument(
          withEdges([
            { type: "betrifft", to: "sec-bbbbbb", state: "confirmed", note },
          ]),
        ),
      ),
      VOCAB,
    );

  it("passes one line up to the limit", () => {
    expect(() => gate("x".repeat(EDGE_NOTE_MAX))).not.toThrow();
  });

  it("refuses more than the limit, several lines, an empty note and outer spaces", () => {
    expect(() => gate("x".repeat(EDGE_NOTE_MAX + 1))).toThrow(/edge note/);
    expect(() => gate("eins\nzwei")).toThrow(/edge note/);
    expect(() => gate(" vorne")).toThrow(/edge note/);
    expect(() => gate("")).toThrow(/edge note/);
  });
});

describe("writing a note", () => {
  it("a new edge takes a note; empty means none; too long is refused, not cut", () => {
    expect(
      addEdge([], "betrifft", "sec-bbbbbb", "confirmed", "  Weil.  "),
    ).toEqual([
      { type: "betrifft", to: "sec-bbbbbb", state: "confirmed", note: "Weil." },
    ]);
    expect(addEdge([], "betrifft", "sec-bbbbbb", "confirmed", "   ")).toEqual([
      { type: "betrifft", to: "sec-bbbbbb", state: "confirmed" },
    ]);
    try {
      normalizeEdgeNote("x".repeat(EDGE_NOTE_MAX + 1));
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(WriteRuleError);
      expect((e as WriteRuleError).detail?.reason).toBe("edge_note_invalid");
    }
  });

  it("changing the note keeps the edge's state, and an unchanged note is no change", () => {
    const proposed: Edge[] = [
      { type: "betrifft", to: "sec-bbbbbb", state: "proposed", note: "Alt." },
    ];
    const human = setEdgeNote(
      proposed,
      "betrifft",
      "sec-bbbbbb",
      "Neu.",
      "human",
    );
    expect(human.changed).toBe(true);
    expect(human.edges[0]).toEqual({ ...proposed[0], note: "Neu." });
    expect(
      setEdgeNote(proposed, "betrifft", "sec-bbbbbb", " Alt. ", "human")
        .changed,
    ).toBe(false);
    const removed = setEdgeNote(
      proposed,
      "betrifft",
      "sec-bbbbbb",
      null,
      "human",
    );
    expect(removed.edges[0]).toEqual({
      type: "betrifft",
      to: "sec-bbbbbb",
      state: "proposed",
    });
  });

  it("an agent may change its proposal's note, never a confirmed edge's", () => {
    const edges: Edge[] = [
      { type: "betrifft", to: "sec-bbbbbb", state: "proposed" },
      {
        type: "ausnahme_von",
        to: "sec-bbbbbb",
        state: "confirmed",
        note: "Mensch.",
      },
    ];
    expect(
      setEdgeNote(edges, "betrifft", "sec-bbbbbb", "Grund.", "agent").changed,
    ).toBe(true);
    try {
      setEdgeNote(edges, "ausnahme_von", "sec-bbbbbb", "Anders.", "agent");
      expect.unreachable();
    } catch (e) {
      expect((e as WriteRuleError).detail?.reason).toBe("edge_note_human_only");
    }
  });

  it("there must be an edge to annotate", () => {
    try {
      setEdgeNote([], "betrifft", "sec-bbbbbb", "x", "human");
      expect.unreachable();
    } catch (e) {
      expect((e as WriteRuleError).detail?.reason).toBe("edge_missing");
    }
  });

  it("the note is not part of the text hash: changing it leaves a confirmation standing", () => {
    const before = noteStateOf(
      withEdges([{ type: "betrifft", to: "sec-bbbbbb", state: "confirmed" }]),
    ).sections[0]!;
    const after = {
      ...before,
      edges: setEdgeNote(
        before.edges,
        "betrifft",
        "sec-bbbbbb",
        "Weil.",
        "human",
      ).edges,
    };
    expect(deriveSection(after, "Text A.").trust).toBe("confirmed");
    expect(deriveSection(before, "Text A.").trust).toBe("confirmed");
  });
});
