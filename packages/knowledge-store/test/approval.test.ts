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
  exceptionStatus,
  exceptionStatusIndexed,
  indexedApproval,
  exportNote,
  exceptionHolds,
  assertApprovalAuthorship,
  type WriteRuleError,
  type Edge,
  type EdgeApproval,
  type NoteState,
} from "../src/index.js";
import { noteDoc, sec, humanOk } from "./helpers.js";

/**
 * An exception across bundles with request and approval (ADR 0047,
 * docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-0c417e1): the block
 * `approval` on the edge, its status worked out when read, its form and
 * who may write it (commit gate).
 */

const VOCAB = parseVocabulary(
  "---\ntype: schema\nvocabulary:\n  types:\n    - type: guideline\n  relations:\n" +
    "    - { term: betrifft, reverse: betrifft }\n" +
    "    - { term: ausnahme_von, role: exception, reverse: gilt mit Ausnahme von }\n---\n",
);

const S1 = `sha256:${"1".repeat(64)}`;
const S2 = `sha256:${"2".repeat(64)}`;
const T1 = `sha256:${"a".repeat(64)}`;
const T2 = `sha256:${"b".repeat(64)}`;
const ANNA = "human:anna";
const BEAT = "human:beat";

const requested = { by: ANNA, at: "2026-11-26T10:00:00Z", s: S1, t: T1 };
const approved = { by: BEAT, at: "2026-11-26T11:00:00Z", s: S1, t: T1 };
const rejectedLater = { by: BEAT, at: "2026-11-26T12:00:00Z", note: "Feuerpolizei fehlt" };
const rejectedEarlier = { by: BEAT, at: "2026-11-26T10:30:00Z", note: "Erst Beleg" };

const body = "## A {#sec-aaaaaa}\n\nText A.\n\n## B {#sec-bbbbbb}\n\nText B.";
const TO = "bnd_1c0004:sec-cccccc";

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

const exception = (approval: EdgeApproval): Edge => ({
  type: "ausnahme_von",
  to: TO,
  state: "confirmed",
  note: "Fluchtweg im 2. UG",
  approval,
});

describe("the status of an exception is worked out from its block and both current texts", () => {
  const now = { s: S1, t: T1 };
  it("holds only when approved for exactly the current texts, or without a block (legacy)", () => {
    expect(exceptionStatus(undefined, now)).toBe("legacy");
    expect(exceptionStatus({ requested }, now)).toBe("requested");
    expect(exceptionStatus({ requested, approved }, now)).toBe("approved");
    expect(exceptionHolds("approved")).toBe(true);
    expect(exceptionHolds("legacy")).toBe(true);
    for (const st of ["requested", "lapsed", "rejected"] as const) {
      expect(exceptionHolds(st)).toBe(false);
    }
  });

  it("lapses when either text changes, and holds again once approved for the new texts", () => {
    expect(exceptionStatus({ requested, approved }, { s: S2, t: T1 })).toBe("lapsed");
    expect(exceptionStatus({ requested, approved }, { s: S1, t: T2 })).toBe("lapsed");
    const again = { ...approved, at: "2026-11-27T09:00:00Z", s: S2, t: T2 };
    expect(exceptionStatus({ requested, approved: again }, { s: S2, t: T2 })).toBe("approved");
  });

  it("is rejected when the rejection is newer than the approval, approved when older; a tie is a rejection", () => {
    expect(exceptionStatus({ requested, rejected: rejectedEarlier }, now)).toBe("rejected");
    expect(exceptionStatus({ requested, approved, rejected: rejectedLater }, now)).toBe("rejected");
    expect(exceptionStatus({ requested, approved, rejected: rejectedEarlier }, now)).toBe("approved");
    expect(
      exceptionStatus({ requested, approved, rejected: { ...rejectedLater, at: approved.at } }, now),
    ).toBe("rejected");
  });
});

describe("the block is stored in the edge's one line and read back as written", () => {
  it("round-trips byte for byte; fingerprints in quotes", () => {
    const text = serializeDocument(
      withEdges([exception({ requested, approved, rejected: rejectedEarlier })]),
    );
    expect(canonicalHeaderMismatch(text)).toBeNull();
    expect(text).toContain(
      `approval: { requested: { by: ${ANNA}, at: 2026-11-26T10:00:00Z, s: "${S1}", t: "${T1}" }`,
    );
    const again = parseDocument(text);
    expect(serializeHeader(headerOf(again))).toBe(rawHeaderText(text));
    expect(noteStateOf(again).sections[0]!.edges![0]!.approval).toEqual({
      requested,
      approved,
      rejected: rejectedEarlier,
    });
    expect(() => runCommitGate("k.md", again, VOCAB)).not.toThrow();
  });
});

describe("the gate holds the form of the block", () => {
  const gate = (edges: Edge[]) =>
    runCommitGate("k.md", parseDocument(serializeDocument(withEdges(edges))), VOCAB);
  const reason = (f: () => unknown): string | undefined => {
    try {
      f();
    } catch (e) {
      return (e as WriteRuleError).detail?.reason;
    }
    return undefined;
  };

  it("passes a request, an approval and a rejection as the server writes them", () => {
    expect(() => gate([exception({ requested })])).not.toThrow();
    expect(() => gate([exception({ requested, approved, rejected: rejectedLater })])).not.toThrow();
  });

  it("refuses a block on an edge that is no exception, an empty one, an agent's or a malformed stamp", () => {
    expect(
      reason(() => gate([{ type: "betrifft", to: TO, state: "confirmed", approval: { requested } }])),
    ).toBe("approval_form");
    expect(reason(() => gate([exception({})]))).toBe("approval_form");
    expect(reason(() => gate([exception({ requested: { ...requested, by: "agent:x" } })]))).toBe(
      "approval_form",
    );
    expect(reason(() => gate([exception({ requested: { ...requested, s: "sha256:kurz" } })]))).toBe(
      "approval_form",
    );
    expect(reason(() => gate([exception({ requested, rejected: { ...rejectedLater, note: " " } })]))).toBe(
      "approval_form",
    );
  });
});

describe("only the approval paths write the block, and only in the name of their person", () => {
  const state = (approval?: EdgeApproval, withEdge = true): NoteState => ({
    sections: [
      sec({
        id: "sec-aaaaaa",
        ...(withEdge
          ? { edges: [approval ? exception(approval) : { type: "betrifft", to: TO, state: "confirmed" as const }] }
          : {}),
      }),
    ],
  });
  const reason = (f: () => unknown): string | undefined => {
    try {
      f();
    } catch (e) {
      return (e as WriteRuleError).detail?.reason;
    }
    return undefined;
  };

  it("lets the approval path add an entry in its own person's name", () => {
    expect(() =>
      assertApprovalAuthorship("k.md", state({ requested }), state({ requested, approved }), {
        actor: "human",
        approving: true,
        approver: BEAT,
      }),
    ).not.toThrow();
  });

  it("refuses an entry from any other write, from an agent, or in another person's name", () => {
    const before = state({ requested });
    const after = state({ requested, approved });
    expect(
      reason(() => assertApprovalAuthorship("k.md", before, after, { actor: "human", approver: BEAT })),
    ).toBe("authorship_approval");
    expect(
      reason(() =>
        assertApprovalAuthorship("k.md", before, after, { actor: "agent", approving: true, approver: BEAT }),
      ),
    ).toBe("authorship_approval");
    expect(
      reason(() =>
        assertApprovalAuthorship("k.md", before, after, { actor: "human", approving: true, approver: ANNA }),
      ),
    ).toBe("authorship_approval");
    // An entry taken away while the edge stays is a change too.
    expect(
      reason(() =>
        assertApprovalAuthorship("k.md", after, before, { actor: "human", approving: true, approver: BEAT }),
      ),
    ).toBe("authorship_approval");
  });

  it("lets any write remove the edge with its block (the project withdraws), and leave a block unchanged", () => {
    expect(() =>
      assertApprovalAuthorship("k.md", state({ requested }), state(undefined, false), { actor: "human" }),
    ).not.toThrow();
    expect(() =>
      assertApprovalAuthorship("k.md", state({ requested }), state({ requested }), { actor: "agent" }),
    ).not.toThrow();
  });
});

describe("E2: the stored form for the databases holds no person and gives the same status", () => {
  it("keeps times and fingerprints only, in a fixed order, and none without a block", () => {
    const stored = indexedApproval({ requested, approved, rejected: rejectedEarlier })!;
    expect(stored).not.toContain("human:");
    expect(stored).not.toContain("Erst Beleg");
    expect(JSON.parse(stored)).toEqual({
      requested: { at: requested.at, s: S1, t: T1 },
      approved: { at: approved.at, s: S1, t: T1 },
      rejected: { at: rejectedEarlier.at },
    });
    expect(indexedApproval({ approved, requested })).toBe(indexedApproval({ requested, approved }));
    expect(indexedApproval(undefined)).toBeNull();
  });

  it("gives the status exceptionStatus gives; legacy without a block; a broken form or a missing end holds nothing", () => {
    for (const a of [{ requested }, { requested, approved }, { requested, approved, rejected: rejectedLater }]) {
      for (const now of [{ s: S1, t: T1 }, { s: S2, t: T1 }]) {
        expect(exceptionStatusIndexed(indexedApproval(a), now)).toBe(exceptionStatus(a, now));
      }
    }
    expect(exceptionStatusIndexed(null, { s: S1, t: T1 })).toBe("legacy");
    expect(exceptionStatusIndexed("{kaputt", { s: S1, t: T1 })).toBe("requested");
    // The target not in this index (no fingerprint): the rule holds.
    expect(exceptionStatusIndexed(indexedApproval({ requested, approved }), { s: S1, t: null })).toBe("lapsed");
  });
});

describe("E2: the OKF export takes an exception across bundles only when it holds, and without its block", () => {
  const exported = (holds?: (file: string, id: string, e: Edge) => boolean) =>
    exportNote("k.md", withEdges([exception({ requested, approved })]), holds ? { exceptionHolds: holds } : {})!
      .markdown;

  it("keeps a holding exception without the block (no person, no hash)", () => {
    const md = exported(() => true);
    expect(md).toContain("type: ausnahme_von, to: bnd_1c0004:sec-cccccc, state: confirmed, note: ");
    expect(md).not.toContain("approval");
    expect(md).not.toContain("human:anna");
  });

  it("leaves one that does not hold at home, and every one when nobody can say (fail-closed)", () => {
    for (const md of [exported(() => false), exported()]) {
      expect(md).not.toContain("ausnahme_von");
      expect(md).not.toContain("approval");
    }
  });

  it("passes an exception without a block through as before", () => {
    const plain = withEdges([{ type: "ausnahme_von", to: TO, state: "confirmed", note: "alt" }]);
    expect(exportNote("k.md", plain, {})!.markdown).toBe(serializeDocument(plain));
  });
});
