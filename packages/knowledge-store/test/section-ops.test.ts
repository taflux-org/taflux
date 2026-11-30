import { describe, it, expect } from "vitest";
import { sec, humanOk } from "./helpers.js";
import {
  deleteSection,
  splitSection,
  parseDocument,
  normalizeIds,
  getSection,
  getSectionState,
  findIncomingReferences,
  ReferenceError_,
  SplitPointError,
  type NoteState,
} from "../src/index.js";

const MD = `---
type: guideline
---

## Overview {#sec-a01f22}

The auth service issues short-lived tokens. It is the single source of truth.

Second paragraph about rotation and drains follows here.

## Timeout {#sec-b1e8d4}

The client timeout is 30 seconds.
`;

// The overview was confirmed by a human; the timeout is superseded by it.
const NOTE: NoteState = {
  sections: [
    sec({
      id: "sec-a01f22",
      tier: "binding",
      curation: "human_on_doubt",
      verified: [humanOk("x", "2026-07-13T00:00:00Z")],
    }),
    sec({
      id: "sec-b1e8d4",
      validity: "superseded",
      superseded_by: "sec-a01f22",
      retention: "history",
    }),
  ],
};

function load(): { doc: ReturnType<typeof parseDocument>; sidecar: NoteState } {
  return {
    doc: normalizeIds(parseDocument(MD), "auth.md").doc,
    sidecar: NOTE,
  };
}

describe("deleteSection (O-delete-refuses-refs)", () => {
  it("refuses when an incoming superseded_by points at the target", () => {
    const { doc, sidecar } = load();
    // sec-b1e8d4.superseded_by -> sec-a01f22, so deleting a01f22 must refuse.
    expect(() => deleteSection(doc, sidecar, "sec-a01f22")).toThrow(
      ReferenceError_,
    );
    try {
      deleteSection(doc, sidecar, "sec-a01f22");
    } catch (e) {
      expect((e as Error).message).toContain("sec-b1e8d4");
    }
  });

  it("succeeds once the referrer is gone", () => {
    const { doc, sidecar } = load();
    // delete the referrer first
    const step1 = deleteSection(doc, sidecar, "sec-b1e8d4");
    expect(getSection(step1.doc, "sec-b1e8d4")).toBeUndefined();
    expect(getSectionState(step1.note, "sec-b1e8d4")).toBeUndefined();
    // now the target has no incoming references
    expect(findIncomingReferences(step1.note.sections, "sec-a01f22")).toEqual(
      [],
    );
    const step2 = deleteSection(step1.doc, step1.note, "sec-a01f22");
    expect(getSection(step2.doc, "sec-a01f22")).toBeUndefined();
  });
});

describe("splitSection (O-split-id-ownership, O-split-lossless)", () => {
  it("original keeps its id; new part is fresh + unconfirmed; refs preserved", () => {
    const { doc, sidecar } = load();
    const res = splitSection(doc, sidecar, "sec-a01f22", {
      at: "single source of truth.",
      newTitle: "Rotation",
    });
    // original id retained
    expect(getSection(res.doc, "sec-a01f22")).toBeDefined();
    // new id minted and present
    expect(res.newId).toMatch(/^sec-[0-9a-f]{6}/);
    expect(getSection(res.doc, res.newId)).toBeDefined();
    // the new line copies the axes (ADR 0068, point 11: written out) but carries no
    // confirmation: `verified` is not copied, so it derives as unconfirmed
    const newState = getSectionState(res.note, res.newId)!;
    expect(newState.verified).toBeUndefined();
    expect(newState.classification_confirmed_at).toBeUndefined();
    expect(newState.classification).toBe("internal");
    expect(newState.tier).toBe("binding");
    expect(newState.curation).toBe("human_on_doubt");
    // incoming superseded_by still resolves to the original id
    expect(findIncomingReferences(res.note.sections, "sec-a01f22")).toContain(
      "sec-b1e8d4",
    );
  });

  it("a part of a section without a stored state is secret, as the section counts", () => {
    const { doc, sidecar } = load();
    const bare = { ...sidecar, sections: sidecar.sections.filter((x) => x.id !== "sec-a01f22") };
    const res = splitSection(doc, bare, "sec-a01f22", {
      at: "single source of truth.",
      newTitle: "Rotation",
    });
    expect(getSectionState(res.note, res.newId)!.classification).toBe("secret");
  });

  it("lossless: concatenation of the two bodies equals the original", () => {
    const { doc, sidecar } = load();
    const before = getSection(doc, "sec-a01f22")!.body;
    const res = splitSection(doc, sidecar, "sec-a01f22", {
      at: "single source of truth.",
      newTitle: "Rotation",
    });
    const first = getSection(res.doc, "sec-a01f22")!.body;
    const second = getSection(res.doc, res.newId)!.body;
    // normalise whitespace: no prose tokens lost
    const norm = (x: string) => x.replace(/\s+/g, " ").trim();
    expect(norm(first + " " + second)).toBe(norm(before));
  });

  it("throws on an unknown split marker", () => {
    const { doc, sidecar } = load();
    expect(() =>
      splitSection(doc, sidecar, "sec-a01f22", {
        at: "NOT PRESENT",
        newTitle: "X",
      }),
    ).toThrow(SplitPointError);
  });
});
