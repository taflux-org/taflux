import { describe, it, expect } from "vitest";

import {
  assertAuthorship,
  applyStateChange,
  parseDocument,
  noteStateOf,
  sectionFingerprint,
  exportNote,
  type NoteState,
  type SectionState,
} from "../src/index.js";

/**
 * `last_change` (ADR 0020): who changed a section's content last, for the
 * four-eyes principle. The library holds the two rules that keep the name
 * honest; the server sets the value (`stampLastChange`).
 */

const base: SectionState = {
  id: "sec-aaaaaa",
  validity: "current",
  tier: "recommended",
  classification: "internal",
  curation: "human_only",
};
const note = (s: Partial<SectionState>): NoteState => ({
  sections: [{ ...base, ...s }],
});
const ANNA = { by: "human:anna", at: "2026-11-18T10:00:00Z", hash: "sha256:a" };

describe("the gate lets a write name only its own person", () => {
  it("a new record for the writer passes; for someone else it is refused", () => {
    expect(() =>
      assertAuthorship("a.md", note({}), note({ last_change: ANNA }), {
        actor: "human",
        person: "human:anna",
      }),
    ).not.toThrow();
    expect(() =>
      assertAuthorship("a.md", note({}), note({ last_change: ANNA }), {
        actor: "human",
        person: "human:beat",
      }),
    ).toThrow(/last_change may name only the person/);
  });

  it("without a person no record may be written, but an unchanged one stays", () => {
    expect(() =>
      assertAuthorship("a.md", note({}), note({ last_change: ANNA }), {
        actor: "agent",
      }),
    ).toThrow(/last_change/);
    expect(() =>
      assertAuthorship(
        "a.md",
        note({ last_change: ANNA }),
        note({ last_change: ANNA }),
        { actor: "agent" },
      ),
    ).not.toThrow();
  });

  it("dropping a record is allowed (a change without a known author)", () => {
    expect(() =>
      assertAuthorship("a.md", note({ last_change: ANNA }), note({}), {
        actor: "agent",
      }),
    ).not.toThrow();
  });
});

it("no state patch can set it: it is written only by the write path", () => {
  expect(() =>
    applyStateChange(
      note({}),
      base.id,
      { last_change: ANNA } as Partial<SectionState>,
      "human",
    ),
  ).toThrow(/last_change is written only by the server/);
});

it("survives the header round trip", () => {
  const md =
    "---\ntype: guideline\ntaflux:\n  profile: taflux-okf/1\n  sections:\n" +
    '    - { id: sec-aaaaaa, validity: current, tier: recommended, classification: internal, curation: human_only, last_change: { by: human:anna, at: 2026-11-18T10:00:00Z, hash: "sha256:a" } }\n' +
    "---\n\n## A {#sec-aaaaaa}\n\nText.\n";
  expect(noteStateOf(parseDocument(md)).sections[0]!.last_change).toEqual(ANNA);
});

describe("the fingerprint covers title, text and classification", () => {
  const fp = sectionFingerprint("Titel", "* eins", "internal");
  it.each([
    ["the title", sectionFingerprint("Anders", "* eins", "internal")],
    ["the text", sectionFingerprint("Titel", "* zwei", "internal")],
    ["the classification", sectionFingerprint("Titel", "* eins", "confidential")],
  ])("a change of %s changes it", (_, other) => {
    expect(other).not.toBe(fp);
  });
  it("the way taflux writes Markdown does not", () => {
    expect(sectionFingerprint(" Titel ", "- eins\n", "internal")).toBe(fp);
  });
});

describe("the OKF export leaves last_change out (decided 2026-11-18)", () => {
  // It names a person (or a pseudonym) and serves only the four-eyes check
  // inside taflux. Before, an open export was byte-identical with the
  // repository for every note; now for every note without the field, and
  // for one with it apart from that field.
  const md =
    "---\ntype: guideline\ntaflux:\n  profile: taflux-okf/1\n  sections:\n" +
    '    - { id: sec-aaaaaa, validity: current, tier: recommended, classification: internal, curation: human_only, last_change: { by: human:anna, at: 2026-11-18T10:00:00Z, hash: "sha256:a" } }\n' +
    "---\n\n## A {#sec-aaaaaa}\n\nText.\n";

  it("an open export drops it and keeps everything else", () => {
    const doc = parseDocument(md);
    const out = exportNote("a.md", doc, {})!;
    expect(out.markdown).not.toContain("last_change");
    expect(out.markdown).not.toContain("human:anna");
    expect(out.removed).toBe(0);
    // The rest of the line is what the repository holds.
    expect(out.markdown).toContain(
      "{ id: sec-aaaaaa, validity: current, tier: recommended, classification: internal, curation: human_only }",
    );
    expect(out.markdown).toContain("## A {#sec-aaaaaa}\n\nText.");
  });

  it("the repository keeps it: the export changes nothing in the source", () => {
    const doc = parseDocument(md);
    exportNote("a.md", doc, {});
    expect(noteStateOf(doc).sections[0]!.last_change).toEqual(ANNA);
  });
});
