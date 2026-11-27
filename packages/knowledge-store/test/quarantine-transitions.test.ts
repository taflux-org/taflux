import { describe, it, expect } from "vitest";
import {
  assertStateTransition,
  applyStateChange,
  confirmSection,
  leaveQuarantine,
  deriveSection,
  getSectionState,
  parseDocument,
  normalizeIds,
  WriteRuleError,
  type SectionState,
  type NoteState,
} from "../src/index.js";

/**
 * E5-a §3.1, quarantine transitions. Sections are born quarantined on the
 * write-only path (no previous state) and leave only by a human, through
 * three exits:
 *   Befreien → unconfirmed   Commit → confirmed   Verfall → deletion
 *
 * Since the OKF-native header, quarantine is one key, `quarantine: { by, at,
 * token }`, and "unconfirmed/confirmed" are derived from `verified`. The exits
 * are dedicated library acts (`leaveQuarantine`, `confirmSection`); a state
 * patch cannot touch `quarantine` at all.
 *
 * «Befreien ≠ Bestätigen» (plan §6) has its own assertion.
 */

function state(over: Partial<SectionState> = {}): SectionState {
  return {
    id: "sec-aaaaaa",
    validity: "current",
    curation: "human_only",
    classification: "public",
    tier: "informational",
    ...over,
  };
}

const DOC = normalizeIds(
  parseDocument(`---\ntype: guideline\n---\n\n## A {#sec-aaaaaa}\n\nbody a\n`),
  "x.md",
).doc;

const quarantined = () =>
  state({
    quarantine: {
      by: "acme-blindwriter",
      at: "2026-05-01T00:00:00Z",
      token: "qtok-abc",
    },
  });

describe("entering quarantine", () => {
  it("a section is born quarantined on the write-only path (from undefined)", () => {
    // The only legal way in: no prior state, the flag already set. This is what
    // the write-only write produces, and it must pass.
    expect(() =>
      assertStateTransition(undefined, quarantined(), "agent", DOC),
    ).not.toThrow();
  });

  it("an existing section cannot be flipped into quarantine — not by an agent", () => {
    const prev = state(); // ordinary, indexed
    const next = quarantined();
    expect(() => assertStateTransition(prev, next, "agent", DOC)).toThrow(
      /cannot be moved INTO quarantine/,
    );
  });

  it("an existing section cannot be flipped into quarantine — not even by a human", () => {
    // Flipping the flag on an indexed section would hide vouched-for knowledge
    // from every reader; that is a denial-of-visibility, refused for both
    // actors, not a human-only capability.
    const prev = state();
    const next = quarantined();
    expect(() => assertStateTransition(prev, next, "human", DOC)).toThrow(
      /cannot be moved INTO quarantine/,
    );
  });
});

describe("leaving quarantine is human-only", () => {
  it("an agent may not free a quarantined section", () => {
    const prev = quarantined();
    const next = state(); // quarantine cleared
    expect(() => assertStateTransition(prev, next, "agent", DOC)).toThrow(
      /only a human may take a section out of quarantine/,
    );
  });

  it("an agent may not commit a quarantined section either", () => {
    const prev = quarantined();
    const next = state({
      verified: [
        {
          by: "human:eva",
          at: "2026-05-01T00:00:00Z",
          hash: "sha256:" + "0".repeat(64),
        },
      ],
    });
    expect(() => assertStateTransition(prev, next, "agent", DOC)).toThrow(
      /only a human may take a section out of quarantine/,
    );
  });

  it("a human may not leave the section quarantined while editing it", () => {
    // The only legal in-quarantine edit is none: free or commit first. A human
    // write that keeps the flag set is refused, so "edit then forget to clear
    // it" cannot silently leave poisoned text in quarantine forever.
    const prev = quarantined();
    const next = quarantined(); // still flagged
    expect(() => assertStateTransition(prev, next, "human", DOC)).toThrow(
      /must be freed or committed/,
    );
  });
});

describe("the three exits (human)", () => {
  const one = (s: SectionState): NoteState => ({ sections: [s] });

  it("Befreien → unconfirmed is allowed and is not a confirmation", () => {
    // Freeing is legal and lands on unconfirmed, never confirmed: no entry is
    // added to `verified`.
    const next = leaveQuarantine(one(quarantined()), "sec-aaaaaa", "human");
    const st = getSectionState(next, "sec-aaaaaa")!;
    expect(st.quarantine).toBeUndefined();
    expect(st.verified).toBeUndefined();
    expect(deriveSection(st, "body a").trust).toBe("unconfirmed");
  });

  it("Commit → confirmed is allowed for a human, and confirms this text", () => {
    const next = confirmSection(one(quarantined()), "sec-aaaaaa", "human", {
      by: "human:eva",
      at: "2026-05-01T10:00:00Z",
      body: "body a",
      seenClassification: "public",
    });
    const st = getSectionState(next, "sec-aaaaaa")!;
    expect(st.quarantine).toBeUndefined();
    expect(deriveSection(st, "body a").trust).toBe("confirmed");
    expect(st.classification_confirmed_at).toBe("2026-05-01T10:00:00Z");
  });

  it("an agent can use neither exit", () => {
    expect(() =>
      leaveQuarantine(one(quarantined()), "sec-aaaaaa", "agent"),
    ).toThrow(/only a human may take a section out of quarantine/);
    expect(() =>
      confirmSection(one(quarantined()), "sec-aaaaaa", "agent", {
        by: "human:eva",
        at: "2026-05-01T10:00:00Z",
        body: "body a",
      }),
    ).toThrow(/human-only/);
  });
});

describe("a state patch cannot reach quarantine", () => {
  // Was: "applyStateChange clears the provenance on every exit", with
  // `quarantined: false` as the patch. The exits are dedicated acts now, so
  // the statement that remains is the inverse: no patch may set or clear it,
  // from either actor — otherwise a set_section_state call could hide indexed
  // knowledge (set) or release blind-written text (clear).
  it("refuses quarantine in a patch, from a human and from an agent", () => {
    const sc: NoteState = { sections: [quarantined()] };
    for (const actor of ["human", "agent"] as const) {
      expect(() =>
        applyStateChange(
          sc,
          "sec-aaaaaa",
          {
            quarantine: undefined,
            curation: "human_only",
          } as Partial<SectionState>,
          actor,
          { doc: DOC },
        ),
      ).toThrow(/written only by the server/);
      expect(() =>
        applyStateChange(
          { sections: [state()] },
          "sec-aaaaaa",
          { quarantine: { by: "x", at: "2026-05-01T00:00:00Z", token: "t" } },
          actor,
          { doc: DOC },
        ),
      ).toThrow(WriteRuleError);
    }
  });
});
