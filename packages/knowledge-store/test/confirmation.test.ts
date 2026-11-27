import { describe, it, expect } from "vitest";

import {
  parseDocument,
  noteStateOf,
  headerOf,
  serializeHeader,
  serializeDocument,
  canonicalHeaderMismatch,
  rawHeaderText,
  runCommitGate,
  parseVocabulary,
  exportNote,
  edgeClass,
  edgeConfirmationStatus,
  rejectedFor,
  assertEdgeJudgementAuthorship,
  assertApprovalAuthorship,
  settleEdge,
  settleEdgesOnReview,
  removeEdge,
  proposeClassificationRaise,
  WriteRuleError,
  type Edge,
  type NoteState,
  type RejectedEdge,
} from "../src/index.js";
import { noteDoc, sec, humanOk } from "./helpers.js";

/**
 * An edge is a proposal until a person decides it, and a person's
 * confirmation holds for exactly the two texts she saw (ADR 0048,
 * docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-421d5af): the block
 * `confirmation`, the rejected edges kept at the owner, their form and who
 * may write them (commit gate), the export, and what a confirmation of a
 * section settles on the way.
 *
 * Until 2026-11-27 a person's edge was confirmed at once and held for
 * good, whatever later happened to either text; every edge change reopened
 * both sections instead.
 */

const VOCAB = parseVocabulary(
  "---\ntype: schema\nvocabulary:\n  types:\n    - type: guideline\n  relations:\n" +
    "    - { term: betrifft, reverse: betrifft }\n" +
    "    - { term: verfeinert, role: refinement, reverse: wird verfeinert von }\n" +
    "    - { term: ersetzt, role: supersedes, reverse: ersetzt durch }\n" +
    "    - { term: widerspricht, role: contradiction, reverse: widerspricht }\n" +
    "    - { term: ausnahme_von, role: exception, reverse: gilt mit Ausnahme von }\n---\n",
);

const S1 = `sha256:${"1".repeat(64)}`;
const S2 = `sha256:${"2".repeat(64)}`;
const T1 = `sha256:${"a".repeat(64)}`;
const ANNA = "human:anna";
const BEAT = "human:beat";
const TO = "bnd_1c0004:sec-cccccc";

const stamp = { by: ANNA, at: "2026-11-27T10:00:00Z", s: S1, t: T1 };
const rejection: RejectedEdge = { type: "betrifft", to: TO, by: BEAT, at: "2026-11-27T11:00:00Z", s: S1, t: T1 };

const body = "## A {#sec-aaaaaa}\n\nText A.\n\n## B {#sec-bbbbbb}\n\nText B.";

function withEdges(edges: Edge[], rejected?: RejectedEdge[]) {
  return noteDoc({
    body,
    note: {
      sections: [
        sec({
          id: "sec-aaaaaa",
          verified: [humanOk("Text A.")],
          edges,
          ...(rejected ? { rejected_edges: rejected } : {}),
        }),
        sec({ id: "sec-bbbbbb" }),
      ],
    },
  });
}

const refines = (extra: Partial<Edge> = {}): Edge => ({
  type: "verfeinert",
  to: TO,
  state: "confirmed",
  confirmation: stamp,
  ...extra,
});

const reason = (f: () => unknown): string | undefined => {
  try {
    f();
  } catch (e) {
    return (e as WriteRuleError).detail?.reason;
  }
  return undefined;
};

describe("three classes of edges, by the role in the vocabulary (ADR 0048, point 3)", () => {
  it("0 without a role, 1 refinement and supersedes, 2 contradiction and exception", () => {
    expect(edgeClass(VOCAB, "betrifft")).toBe(0);
    expect(edgeClass(VOCAB, "verfeinert")).toBe(1);
    expect(edgeClass(VOCAB, "ersetzt")).toBe(1);
    expect(edgeClass(VOCAB, "widerspricht")).toBe(2);
    expect(edgeClass(VOCAB, "ausnahme_von")).toBe(2);
  });
});

describe("a confirmation holds for exactly the two texts (ADR 0048, point 4)", () => {
  it("is confirmed for the same texts, lapsed when either changes; open for a proposal; legacy without a block", () => {
    expect(edgeConfirmationStatus(refines(), { s: S1, t: T1 })).toBe("confirmed");
    expect(edgeConfirmationStatus(refines(), { s: S2, t: T1 })).toBe("lapsed");
    // Fail-closed: a far end that cannot be found matches nothing.
    expect(edgeConfirmationStatus(refines(), { s: S1, t: undefined })).toBe("lapsed");
    expect(edgeConfirmationStatus({ state: "proposed" }, { s: S1, t: T1 })).toBe("open");
    expect(edgeConfirmationStatus({ state: "removed", confirmation: stamp }, { s: S1, t: T1 })).toBe("open");
    expect(edgeConfirmationStatus({ state: "confirmed" }, { s: S1, t: T1 })).toBe("legacy");
  });

  it("is stored in the edge's one line and read back as written; a rejected edge too", () => {
    const text = serializeDocument(withEdges([refines()], [rejection]));
    expect(canonicalHeaderMismatch(text)).toBeNull();
    expect(text).toContain(
      `confirmation: { by: ${ANNA}, at: 2026-11-27T10:00:00Z, s: "${S1}", t: "${T1}" }`,
    );
    expect(text).toContain(
      `rejected_edges: [{ type: betrifft, to: ${TO}, by: ${BEAT}, at: 2026-11-27T11:00:00Z, s: "${S1}", t: "${T1}" }]`,
    );
    const again = parseDocument(text);
    expect(serializeHeader(headerOf(again))).toBe(rawHeaderText(text));
    const s = noteStateOf(again).sections[0]!;
    expect(s.edges![0]!.confirmation).toEqual(stamp);
    expect(s.rejected_edges).toEqual([rejection]);
    expect(() => runCommitGate("k.md", again, VOCAB)).not.toThrow();
  });
});

describe("the gate holds the form of a confirmation and of a rejected edge", () => {
  const gate = (edges: Edge[], rejected?: RejectedEdge[]) =>
    runCommitGate("k.md", parseDocument(serializeDocument(withEdges(edges, rejected))), VOCAB);

  it("passes them as the server writes them", () => {
    expect(() => gate([refines()], [rejection])).not.toThrow();
    expect(() => gate([refines({ state: "removed" })])).not.toThrow();
  });

  it("refuses a confirmation on an edge whose role binds none, on a proposal, or malformed; a malformed rejection", () => {
    expect(reason(() => gate([refines({ type: "betrifft" })]))).toBe("edge_judgement_form");
    expect(reason(() => gate([refines({ type: "ausnahme_von" })]))).toBe("edge_judgement_form");
    expect(reason(() => gate([refines({ state: "proposed" })]))).toBe("edge_judgement_form");
    expect(reason(() => gate([refines({ confirmation: { ...stamp, by: "agent:x" } })]))).toBe(
      "edge_judgement_form",
    );
    expect(reason(() => gate([refines({ confirmation: { ...stamp, t: "sha256:kurz" } })]))).toBe(
      "edge_judgement_form",
    );
    expect(reason(() => gate([], [{ ...rejection, by: "agent:x" }]))).toBe("edge_judgement_form");
  });
});

describe("only a judging path writes a confirmation or a rejection, in its own person's name", () => {
  const state = (edges: Edge[], rejected?: RejectedEdge[]): NoteState => ({
    sections: [sec({ id: "sec-aaaaaa", edges, ...(rejected ? { rejected_edges: rejected } : {}) })],
  });
  const proposal: Edge = { type: "verfeinert", to: TO, state: "proposed" };

  it("lets settle_relation confirm or reject in its person's name", () => {
    expect(() =>
      assertEdgeJudgementAuthorship("k.md", state([proposal]), state([refines()]), {
        actor: "human",
        settling: true,
        settler: ANNA,
      }),
    ).not.toThrow();
    expect(() =>
      assertEdgeJudgementAuthorship("k.md", state([]), state([], [rejection]), {
        actor: "human",
        settling: true,
        settler: BEAT,
      }),
    ).not.toThrow();
  });

  it("refuses a new stamp from any other write, from an agent, or in another person's name", () => {
    const before = state([proposal]);
    const after = state([refines()]);
    expect(reason(() => assertEdgeJudgementAuthorship("k.md", before, after, { actor: "human" }))).toBe(
      "authorship_edge_judgement",
    );
    expect(
      reason(() =>
        assertEdgeJudgementAuthorship("k.md", before, after, { actor: "agent", settling: true, settler: ANNA }),
      ),
    ).toBe("authorship_edge_judgement");
    expect(
      reason(() =>
        assertEdgeJudgementAuthorship("k.md", before, after, { actor: "human", settling: true, settler: BEAT }),
      ),
    ).toBe("authorship_edge_judgement");
    expect(
      reason(() => assertEdgeJudgementAuthorship("k.md", state([]), state([], [rejection]), { actor: "agent" })),
    ).toBe("authorship_edge_judgement");
  });

  it("refuses stripping the block of an edge that stays confirmed: it would hold for good", () => {
    expect(
      reason(() =>
        assertEdgeJudgementAuthorship("k.md", state([refines()]), state([refines({ confirmation: undefined })]), {
          actor: "agent",
        }),
      ),
    ).toBe("authorship_edge_judgement");
  });

  it("lets every write keep a stamp, carry it to a new target or a copy, and drop a rejection", () => {
    // A move rewrites the target; the stamp is the same.
    expect(() =>
      assertEdgeJudgementAuthorship("k.md", state([refines()]), state([refines({ to: "bnd_1c0005:sec-cccccc" })]), {
        actor: "agent",
      }),
    ).not.toThrow();
    // A supersession copies the note into a new file: nothing before, the old note carried.
    expect(() =>
      assertEdgeJudgementAuthorship("neu.md", null, state([refines()]), {
        actor: "human",
        carried: [state([refines()])],
      }),
    ).not.toThrow();
    expect(() =>
      assertEdgeJudgementAuthorship("k.md", state([], [rejection]), state([]), { actor: "agent" }),
    ).not.toThrow();
  });

  it("carries an approval stamp the same way (a move of the rule, a supersession), and still refuses a new one", () => {
    const approval = { requested: stamp, approved: { ...stamp, by: BEAT } };
    const exc = (to: string): Edge => ({ type: "ausnahme_von", to, state: "confirmed", approval });
    expect(() =>
      assertApprovalAuthorship("k.md", state([exc(TO)]), state([exc("bnd_1c0005:sec-cccccc")]), { actor: "agent" }),
    ).not.toThrow();
    expect(() =>
      assertApprovalAuthorship("neu.md", null, state([exc(TO)]), { actor: "human", carried: [state([exc(TO)])] }),
    ).not.toThrow();
    expect(reason(() => assertApprovalAuthorship("neu.md", null, state([exc(TO)]), { actor: "human" }))).toBe(
      "authorship_approval",
    );
  });
});

describe("a rejection holds for the same two texts only (ADR 0048, point 5)", () => {
  it("matches the same pair while both texts are unchanged", () => {
    expect(rejectedFor([rejection], "betrifft", TO, { s: S1, t: T1 })).toEqual(rejection);
    expect(rejectedFor([rejection], "betrifft", TO, { s: S2, t: T1 })).toBeUndefined();
    expect(rejectedFor([rejection], "verfeinert", TO, { s: S1, t: T1 })).toBeUndefined();
    expect(rejectedFor([rejection], "betrifft", TO, { s: S1, t: undefined })).toBeUndefined();
  });
});

describe("deciding an edge: proposal, lapsed confirmation, removal wish", () => {
  it("confirms a proposal with its stamp, renews a lapsed one, refuses a confirmed one", () => {
    const p: Edge[] = [{ type: "verfeinert", to: TO, state: "proposed" }];
    expect(settleEdge(p, "verfeinert", TO, "confirm", { confirmation: stamp })).toEqual([refines()]);
    const fresh = { ...stamp, s: S2 };
    expect(settleEdge([refines()], "verfeinert", TO, "confirm", { lapsed: true, confirmation: fresh })).toEqual([
      refines({ confirmation: fresh }),
    ]);
    expect(settleEdge([refines()], "verfeinert", TO, "reject", { lapsed: true })).toEqual([]);
    expect(reason(() => settleEdge([refines()], "verfeinert", TO, "confirm"))).toBe("edge_not_open");
  });

  it("delete_relation writes: a proposal goes, a confirmed edge becomes a removal wish, for every caller", () => {
    expect(removeEdge([{ type: "betrifft", to: TO, state: "proposed" }], "betrifft", TO, false)).toEqual([]);
    expect(removeEdge([refines()], "verfeinert", TO, false)).toEqual([refines({ state: "removed" })]);
    // A judging path removes at once.
    expect(removeEdge([refines()], "verfeinert", TO, true)).toEqual([]);
  });
});

describe("confirming a section settles only edges without a role on the way (ADR 0048, point 3)", () => {
  it("settles a proposal and a removal wish of class 0; leaves class 1 and 2 as they are", () => {
    const edges: Edge[] = [
      { type: "betrifft", to: "sec-111111", state: "proposed" },
      { type: "betrifft", to: "sec-222222", state: "removed" },
      { type: "verfeinert", to: "sec-333333", state: "proposed" },
      { type: "widerspricht", to: "sec-444444", state: "removed" },
    ];
    const out = settleEdgesOnReview(edges, "k.md", () => true, (e) => edgeClass(VOCAB, e.type) === 0)!;
    expect(out).toEqual([
      { type: "betrifft", to: "sec-111111", state: "confirmed" },
      { type: "verfeinert", to: "sec-333333", state: "proposed" },
      { type: "widerspricht", to: "sec-444444", state: "removed" },
    ]);
  });
});

describe("the OKF export keeps no judgement stamps (ADR 0048, point 8)", () => {
  const exported = (holds?: (file: string, id: string, e: Edge) => boolean) =>
    exportNote(
      "k.md",
      withEdges([refines()], [rejection]),
      holds ? { confirmationHolds: holds } : {},
    )!.markdown;

  it("drops the block and the rejected edges; a confirmation that holds stays confirmed", () => {
    const md = exported(() => true);
    expect(md).toContain("type: verfeinert, to: bnd_1c0004:sec-cccccc, state: confirmed");
    expect(md).not.toContain("confirmation");
    expect(md).not.toContain("rejected_edges");
    // The persons of the stamps; the section's own verification stays.
    expect(md).not.toContain(ANNA);
    expect(md).not.toContain(BEAT);
  });

  it("sends an edge as a proposal when its confirmation lapsed or nobody can say (fail-closed)", () => {
    for (const md of [exported(() => false), exported()]) {
      expect(md).toContain("type: verfeinert, to: bnd_1c0004:sec-cccccc, state: proposed");
      expect(md).not.toContain(ANNA);
      expect(md).not.toContain(BEAT);
    }
  });
});

describe("a lower section superseding or refining a higher one: the level is asked (ADR 0048, point 6)", () => {
  const at = "2026-11-27T12:00:00Z";
  it("proposes the higher level, keeps the stored one; nothing for an equal or lower level", () => {
    const s = sec({ id: "sec-aaaaaa", classification: "public" });
    const raised = proposeClassificationRaise(s, "secret", "ersetzt einen Abschnitt «secret»", at);
    expect(raised.classification).toBe("public");
    expect(raised.proposed_changes).toEqual([
      { key: "classification", from: "public", to: "secret", reason: "ersetzt einen Abschnitt «secret»", at },
    ]);
    expect(proposeClassificationRaise(s, "public", "x", at)).toBe(s);
    expect(proposeClassificationRaise(sec({ id: "sec-aaaaaa", classification: "secret" }), "internal", "x", at).proposed_changes).toBeUndefined();
    // A pending raise at least as high stays.
    expect(proposeClassificationRaise(raised, "internal", "y", at)).toBe(raised);
  });
});
