import { describe, it, expect } from "vitest";
import {
  assertStateTransition,
  getSectionState,
  applyStateChange,
  admissionInputFor,
  bodyHash,
  confirmSection,
  deriveSection,
  parseDocument,
  normalizeIds,
  WriteRuleError,
  ReferenceError_,
  type SectionState,
  type NoteState,
} from "../src/index.js";

function state(over: Partial<SectionState> = {}): SectionState {
  return {
    id: "sec-aaaaaa",
    validity: "current",
    curation: "human_only",
    classification: "internal",
    tier: "recommended",
    ...over,
  };
}

const DOC = normalizeIds(
  parseDocument(
    `---\ntype: guideline\n---\n\n## A {#sec-aaaaaa}\n\nbody a\n\n## B {#sec-bbbbbb}\n\nbody b\n`,
  ),
  "x.md",
).doc;

// Was: "assertStateTransition — trust (T-agent-no-confirm,
// T-confirm-requires-date)": trust was a stored field a patch could set to
// `confirmed` (with `last_reviewed`). Trust is derived from `verified` now
// (E6), and `verified` is outside every patch: the only way to add a human
// entry is `confirmSection`, human-only, which dates and anchors it itself.
describe("confirmation is not a patch (T-agent-no-confirm)", () => {
  const one: NoteState = { sections: [state()] };

  it("refuses `verified` in a patch from either actor", () => {
    for (const actor of ["agent", "human"] as const) {
      expect(() =>
        applyStateChange(
          one,
          "sec-aaaaaa",
          {
            verified: [
              {
                by: "human:eva",
                at: "2026-08-18T00:00:00Z",
                hash: bodyHash("body a"),
              },
            ],
          },
          actor,
          { doc: DOC },
        ),
      ).toThrow(/written only by the server/);
    }
  });

  it("refuses reopened, frame and previous in a patch too", () => {
    for (const patch of [
      { reopened: { at: "2026-08-18T00:00:00Z", reason: "interval" as const } },
      { frame: { features: ["x"], hash: "h" } },
      { previous: "abc123" },
    ]) {
      expect(() =>
        applyStateChange(one, "sec-aaaaaa", patch, "human", { doc: DOC }),
      ).toThrow(/written only by the server/);
    }
  });

  it("confirmSection is human-only and dates and anchors the entry itself", () => {
    expect(() =>
      confirmSection(one, "sec-aaaaaa", "agent", {
        by: "human:eva",
        at: "2026-08-18T00:00:00Z",
        body: "body a",
      }),
    ).toThrow(/human-only/);
    const next = confirmSection(one, "sec-aaaaaa", "human", {
      by: "human:eva",
      at: "2026-08-18T00:00:00Z",
      body: "body a",
    });
    expect(next.sections[0]!.verified).toEqual([
      { by: "human:eva", at: "2026-08-18T00:00:00Z", hash: bodyHash("body a") },
    ]);
    expect(deriveSection(next.sections[0]!, "body a").trust).toBe("confirmed");
  });

  it("confirmSection refuses a non-human actor string", () => {
    expect(() =>
      confirmSection(one, "sec-aaaaaa", "human", {
        by: "process:nightly",
        at: "2026-08-18T00:00:00Z",
        body: "body a",
      }),
    ).toThrow(/human: actor/);
  });
});

describe("assertStateTransition — validity (T-agent-no-supersede, T-reactivation-human-only)", () => {
  it("rejects agent current → superseded", () => {
    const prev = state();
    const next = state({ validity: "superseded", superseded_by: "sec-bbbbbb" });
    expect(() => assertStateTransition(prev, next, "agent", DOC)).toThrow(
      WriteRuleError,
    );
  });

  it("allows human current → superseded with a valid ref", () => {
    const prev = state();
    const next = state({ validity: "superseded", superseded_by: "sec-bbbbbb" });
    expect(() => assertStateTransition(prev, next, "human", DOC)).not.toThrow();
  });

  it("rejects a dangling superseded_by (T-superseded-ref)", () => {
    const prev = state();
    const next = state({ validity: "superseded", superseded_by: "sec-nope99" });
    expect(() => assertStateTransition(prev, next, "human", DOC)).toThrow(
      ReferenceError_,
    );
  });

  it("reactivation superseded → current is human-only", () => {
    const prev = state({ validity: "superseded", superseded_by: "sec-bbbbbb" });
    const next = state({ validity: "current" });
    expect(() => assertStateTransition(prev, next, "agent", DOC)).toThrow(
      /human-only/,
    );
    expect(() => assertStateTransition(prev, next, "human", DOC)).not.toThrow();
  });

  it("retired → current is human-only", () => {
    const prev = state({ validity: "retired", retention: "history" });
    const next = state({ validity: "current" });
    expect(() => assertStateTransition(prev, next, "agent", DOC)).toThrow();
    expect(() => assertStateTransition(prev, next, "human", DOC)).not.toThrow();
  });
});

describe("assertStateTransition — classification (T-agent-no-downgrade)", () => {
  it("lets a human move the level in either direction", () => {
    const prev = state({ classification: "confidential" });
    expect(() =>
      assertStateTransition(
        prev,
        state({ classification: "internal" }),
        "human",
        DOC,
      ),
    ).not.toThrow();
    expect(() =>
      assertStateTransition(
        prev,
        state({ classification: "secret" }),
        "human",
        DOC,
      ),
    ).not.toThrow();
  });

  it("refuses an agent both ways, and says why each is refused", () => {
    // A direct agent raise means `applyStateChange` did not turn it into a
    // proposal; it is refused with its own message, distinct from a lowering.
    const prev = state({ classification: "confidential" });
    expect(() =>
      assertStateTransition(
        prev,
        state({ classification: "internal" }),
        "agent",
        DOC,
      ),
    ).toThrow(/human-only/);
    expect(() =>
      assertStateTransition(
        prev,
        state({ classification: "secret" }),
        "agent",
        DOC,
      ),
    ).toThrow(/recorded as a proposal/);
  });

  it("refuses an agent write that clears the level-confirmation", () => {
    // Unreachable for agents today; guards against a future path to it.
    const prev = state({
      classification: "confidential",
      classification_confirmed_at: "2026-05-01T09:00:00Z",
    });
    const cleared = state({ classification: "confidential" });
    expect(() => assertStateTransition(prev, cleared, "agent", DOC)).toThrow(
      /may not clear classification_confirmed_at/,
    );
    expect(() =>
      assertStateTransition(prev, cleared, "human", DOC),
    ).not.toThrow();
  });

  it("does not assert a content confirmation implies a level-confirmation", () => {
    // Confirmed content without a level confirmation is a valid, fail-closed
    // state when a human caused it.
    const entry = {
      by: "human:eva",
      at: "2026-05-01T00:00:00Z",
      hash: bodyHash("body a"),
    };
    const confirmedNoLevel = state({
      verified: [entry],
      classification: "internal",
    });
    expect(() =>
      assertStateTransition(
        state({ verified: [entry], classification: "secret" }),
        confirmedNoLevel,
        "human",
        DOC,
      ),
    ).not.toThrow();
  });
});

describe("assertStateTransition — curation (T-curation-no-autonomy)", () => {
  it("rejects agent toward autonomy, allows toward human_only", () => {
    const prev = state({ curation: "human_only" });
    const up = state({ curation: "ai_curated" });
    expect(() => assertStateTransition(prev, up, "agent", DOC)).toThrow();
    const prev2 = state({ curation: "ai_curated" });
    const down = state({ curation: "human_only" });
    expect(() =>
      assertStateTransition(prev2, down, "agent", DOC),
    ).not.toThrow();
  });
});

describe("applyStateChange — curation cap", () => {
  it("rejects a human exceeding the curation_cap", () => {
    const sidecar: NoteState = {
      sections: [state({ curation: "human_only" })],
    };
    expect(() =>
      applyStateChange(
        sidecar,
        "sec-aaaaaa",
        { curation: "ai_curated" },
        "human",
        { curationCap: "human_on_doubt", doc: DOC },
      ),
    ).toThrow(/curation_cap/);
  });

  it("applies a legal patch and returns a new sidecar", () => {
    const sidecar: NoteState = { sections: [state()] };
    const next = applyStateChange(
      sidecar,
      "sec-aaaaaa",
      { tier: "binding" },
      "agent",
      { doc: DOC },
    );
    expect(next.sections[0]!.tier).toBe("binding");
    expect(sidecar.sections[0]!.tier).toBe("recommended"); // pure
  });
});

describe("returning to current revokes the retirement", () => {
  const base = {
    sections: [state({ id: "sec-aaa111" }), state({ id: "sec-bbb222" })],
  };

  it("is reversible: superseded and back again", () => {
    // Reactivation must clear `retention` and `superseded_by`, which are not
    // allowed on a current section.
    const superseded = applyStateChange(
      base,
      "sec-aaa111",
      {
        validity: "superseded",
        superseded_by: "sec-bbb222",
        retention: "history",
      },
      "human",
    );
    expect(getSectionState(superseded, "sec-aaa111")?.validity).toBe(
      "superseded",
    );

    const back = applyStateChange(
      superseded,
      "sec-aaa111",
      { validity: "current" },
      "human",
    );
    const state = getSectionState(back, "sec-aaa111")!;
    expect(state.validity).toBe("current");
    // Both are gone: a successor that no longer succeeds anything would be a
    // lie, not merely untidy.
    expect(state.retention).toBeUndefined();
    expect(state.superseded_by).toBeUndefined();
  });

  it("leaves them alone when the status is not changing", () => {
    const superseded = applyStateChange(
      base,
      "sec-aaa111",
      {
        validity: "superseded",
        superseded_by: "sec-bbb222",
        retention: "history",
      },
      "human",
    );
    const touched = applyStateChange(
      superseded,
      "sec-aaa111",
      { classification: "public" },
      "human",
    );
    expect(getSectionState(touched, "sec-aaa111")?.retention).toBe("history");
  });
});

describe("classification_confirmed_at — the confirmation of the level (§E1)", () => {
  const confirmed: NoteState = {
    sections: [
      state({
        id: "sec-a",
        classification: "internal",
        classification_confirmed_at: "2026-05-01T09:00:00Z",
      }),
    ],
  };

  it("refuses an agent that asks for the field", () => {
    // Checked against the patch: an agent-written confirmation would look human.
    expect(() =>
      applyStateChange(
        { sections: [state({ id: "sec-a" })] },
        "sec-a",
        { classification_confirmed_at: "2026-05-01T09:00:00Z" },
        "agent",
      ),
    ).toThrow(/human-only/);
  });

  it("allows a human to write it", () => {
    const next = applyStateChange(
      { sections: [state({ id: "sec-a" })] },
      "sec-a",
      { classification_confirmed_at: "2026-05-01T09:00:00Z" },
      "human",
    );
    expect(next.sections[0]!.classification_confirmed_at).toBe(
      "2026-05-01T09:00:00Z",
    );
  });

  it("turns an agent's raise into a proposal and leaves the record alone", () => {
    // The stored level stays the person's; the raise becomes a proposal.
    const next = applyStateChange(
      confirmed,
      "sec-a",
      { classification: "secret" },
      "agent",
      {
        reason: "mentions an unannounced acquisition",
        now: () => "2026-06-01T10:00:00Z",
      },
    );
    const s = next.sections[0]!;
    expect(s.classification).toBe("internal");
    expect(s.classification_confirmed_at).toBe("2026-05-01T09:00:00Z");
    expect(s.proposed_changes).toEqual([
      {
        key: "classification",
        from: "internal",
        to: "secret",
        reason: "mentions an unannounced acquisition",
        at: "2026-06-01T10:00:00Z",
      },
    ]);
  });

  it("folds the pending raise fail-closed, so asking costs no confidentiality", () => {
    // The pending raise already applies, so there is no leak window.
    const next = applyStateChange(
      confirmed,
      "sec-a",
      { classification: "secret" },
      "agent",
    );
    const input = admissionInputFor(next.sections[0]!);
    expect(input.classification).toBe("secret");
    expect(input.classification_confirmed).toBe(false);
  });

  it("only folds raises: a lowering is still refused outright", () => {
    // Recording a wish to lower would be a machine asking for a door to be
    // opened, with nothing but the queue holding it shut in the meantime.
    expect(() =>
      applyStateChange(
        confirmed,
        "sec-a",
        { classification: "public" },
        "agent",
      ),
    ).toThrow(/human-only/);
  });

  it("a human answering the question clears it, either way", () => {
    // Granting it and refusing it both settle it. Leaving the proposal behind
    // would keep the section folded out of every filtering space after the
    // question had been answered — the quiet-loss direction.
    const asked = applyStateChange(
      confirmed,
      "sec-a",
      { classification: "secret" },
      "agent",
    );
    const granted = applyStateChange(
      asked,
      "sec-a",
      {
        classification: "secret",
        classification_confirmed_at: "2026-06-02T08:00:00Z",
      },
      "human",
    );
    expect(granted.sections[0]!.proposed_changes).toBeUndefined();
    expect(granted.sections[0]!.classification).toBe("secret");

    const refused = applyStateChange(
      asked,
      "sec-a",
      { classification_confirmed_at: "2026-06-02T08:00:00Z" },
      "human",
    );
    expect(refused.sections[0]!.proposed_changes).toBeUndefined();
    expect(refused.sections[0]!.classification).toBe("internal");
  });

  it("keeps one open question per axis, not a pile", () => {
    let s = applyStateChange(
      confirmed,
      "sec-a",
      { classification: "secret" },
      "agent",
    );
    s = applyStateChange(
      s,
      "sec-a",
      { classification: "confidential" },
      "agent",
    );
    expect(s.sections[0]!.proposed_changes).toHaveLength(1);
    expect(s.sections[0]!.proposed_changes![0]!.to).toBe("confidential");
  });

  it("re-dates it when a human decides a level, rather than clearing it", () => {
    // The human who changes the level has decided it, so the stamp is renewed
    // (otherwise lowering a level would hide the section from the cloud).
    const next = applyStateChange(
      confirmed,
      "sec-a",
      { classification: "public" },
      "human",
      { now: () => "2026-09-08T12:00:00Z" },
    );
    expect(next.sections[0]!.classification_confirmed_at).toBe(
      "2026-09-08T12:00:00Z",
    );
    expect(next.sections[0]!.classification).toBe("public");
  });

  // Was: "treats writing an inherited level onto the section as a decision".
  // There is no inherited level any more (E11: defaults carry no
  // classification; every section line writes its own). The inverse is
  // asserted in header.test.ts: a header whose `defaults` carries a
  // classification is not canonical and fails the gate.

  it("does not renew when the value written is the one already there", () => {
    // Re-confirming an unchanged level is `confirm_section`'s job.
    const next = applyStateChange(
      confirmed,
      "sec-a",
      { classification: "internal", tier: "recommended" },
      "human",
      { now: () => "2026-09-08T12:00:00Z" },
    );
    expect(next.sections[0]!.classification_confirmed_at).toBe(
      "2026-05-01T09:00:00Z",
    );
  });

  // Was: "does not date a level at section creation" via a patch on an
  // absent section. Creation no longer goes through applyStateChange at all
  // (create_section writes the line, and assertCreateInvariants refuses a
  // stamp there — guards.test.ts). What remains here: a patch on a section
  // without a line is refused rather than inventing one.
  it("refuses a patch for a section without a state line", () => {
    expect(() =>
      applyStateChange(
        { sections: [] },
        "sec-new",
        { classification: "internal" },
        "human",
        { now: () => "2026-09-08T12:00:00Z" },
      ),
    ).toThrow(/no state line/);
  });

  it("keeps it across a change that is not a change of level", () => {
    // The counterpart that makes the two above mean something. Revocation tied
    // to any edit would drop sections out of every open space on a tier change.
    const next = applyStateChange(
      confirmed,
      "sec-a",
      { tier: "recommended" },
      "agent",
    );
    expect(next.sections[0]!.classification_confirmed_at).toBe(
      "2026-05-01T09:00:00Z",
    );
  });

  it("refuses a patch that changes the level and keeps the old timestamp", () => {
    // Only reachable for a caller supplying both in one patch: the automatic
    // revocation handles every other path. Kept because a stale confirmation is
    // the exact failure §E1 exists to prevent.
    expect(() =>
      applyStateChange(
        confirmed,
        "sec-a",
        {
          classification: "public",
          classification_confirmed_at: "2026-05-01T09:00:00Z",
        },
        "human",
      ),
    ).toThrow(/must renew or drop classification_confirmed_at/);
  });
});

// Was: "last_reviewed and its anchor — the content confirmation". The date
// and the anchor are one `verified` entry now; what these tests asserted
// about them is asserted on the derivation instead.
describe("the anchor of a confirmation (derived trust)", () => {
  const entry = (body: string, at = "2026-05-01T00:00:00Z") => ({
    by: "human:eva",
    at,
    hash: bodyHash(body),
  });

  it("the anchor answers a question the date cannot", () => {
    // Three states, and the middle one is the one a date alone cannot
    // express: confirmed, dated, and no longer describing the text on disk.
    const anchored = state({ verified: [entry("the text as reviewed")] });
    expect(deriveSection(anchored, "the text as reviewed").trust).toBe(
      "confirmed",
    );
    expect(deriveSection(anchored, "rewritten since").trust).toBe(
      "confirmed_other_text",
    );
    // Unconfirmed is not "other text": there is no confirmation at all.
    expect(deriveSection(state(), "anything").trust).toBe("unconfirmed");
  });

  it("does not invalidate a line-ending change", () => {
    // The anchor must notice a change of text, not a change of file format.
    const anchored = state({ verified: [entry("line one\nline two")] });
    expect(deriveSection(anchored, "line one\r\nline two\n").trust).toBe(
      "confirmed",
    );
  });

  // Was: "treats a pre-anchor confirmation as current, not as broken". Every
  // entry carries its hash now, so there is no anchor-less confirmation; the
  // inverse holds: an entry for another text never counts.
  it("an entry whose hash does not match never counts as confirmation", () => {
    const s = state({ verified: [entry("other")] });
    expect(deriveSection(s, "any text at all").okf).toBe("unverified");
  });

  it("a reopened section is unconfirmed despite a valid hash, until a newer entry", () => {
    const s = state({
      verified: [entry("t", "2026-05-01T00:00:00Z")],
      reopened: { at: "2026-06-01T00:00:00Z", reason: "interval" },
    });
    expect(deriveSection(s, "t").trust).toBe("unconfirmed");
    const again = state({
      verified: [
        entry("t", "2026-05-01T00:00:00Z"),
        entry("t", "2026-06-02T00:00:00Z"),
      ],
      reopened: { at: "2026-06-01T00:00:00Z", reason: "interval" },
    });
    expect(deriveSection(again, "t").trust).toBe("confirmed");
  });
});
