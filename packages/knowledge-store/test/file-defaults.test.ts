import { describe, it, expect } from "vitest";
import {
  applyFileDefaults,
  reviewIntervalOf,
  ownerOf,
  deriveSection,
  foldNote,
  parseDocument,
  noteStateOf,
  runCommitGate,
  serializeDocument,
  parseVocabulary,
  type NoteState,
} from "../src/index.js";
import { sec, humanOk, noteDoc } from "./helpers.js";

/**
 * File defaults (`taflux.defaults`): owner, review interval and the ceiling
 * for machine care, for every section of a file without its own value.
 * Before 2026-11-09 the block was read but nothing could write it.
 */

const VOCAB = parseVocabulary(
  `---\ntype: schema\nvocabulary:\n  types:\n    - type: guideline\n---\n`,
);

const note = (over: Partial<NoteState> = {}): NoteState => ({
  sections: [
    sec({ id: "sec-aaaaaa", verified: [humanOk("Eins.")] }),
    sec({ id: "sec-bbbbbb", review_interval: "1M", owner: "hr" }),
  ],
  ...over,
});

describe("setting the file defaults", () => {
  it("sets, normalises and removes values", () => {
    const set = applyFileDefaults(
      note(),
      {
        owner: " team-platform ",
        review_interval: "6m",
        curation_cap: "human_on_doubt",
      },
      "human",
    );
    expect(set.defaults).toEqual({
      owner: "team-platform",
      review_interval: "6M",
      curation_cap: "human_on_doubt",
    });
    const cleared = applyFileDefaults(
      set,
      { owner: null, review_interval: "", curation_cap: null },
      "human",
    );
    // An empty block is not written at all.
    expect(cleared.defaults).toBeUndefined();
  });

  it("is refused to an agent", () => {
    expect(() => applyFileDefaults(note(), { owner: "x" }, "agent")).toThrow(
      /set by a person only/,
    );
  });

  it("refuses an interval that is not a count and a unit", () => {
    for (const bad of ["3", "M", "0M", "3 months", "-1M"]) {
      expect(() =>
        applyFileDefaults(note(), { review_interval: bad }, "human"),
      ).toThrow(/not a count and a unit/);
    }
  });

  it("refuses a ceiling below what a section already has, naming it", () => {
    const n = note({
      sections: [sec({ id: "sec-aaaaaa", curation: "human_on_doubt" })],
    });
    expect(() =>
      applyFileDefaults(n, { curation_cap: "human_only" }, "human"),
    ).toThrow(/below the curation of sec-aaaaaa/);
  });
});

describe("how the defaults are read: section, then file, then type", () => {
  const n = applyFileDefaults(
    note(),
    { owner: "team-platform", review_interval: "6M" },
    "human",
  );

  it("a section's own value wins; otherwise the file default applies", () => {
    expect(reviewIntervalOf(n.sections[1]!, n, undefined, undefined)).toBe(
      "1M",
    );
    expect(reviewIntervalOf(n.sections[0]!, n, undefined, undefined)).toBe(
      "6M",
    );
    expect(ownerOf(n, n.sections[1]!)).toBe("hr");
    expect(ownerOf(n, n.sections[0]!)).toBe("team-platform");
  });

  it("moves the due date of a confirmed section with the file default", () => {
    const at = humanOk("Eins.").at;
    const interval = reviewIntervalOf(n.sections[0]!, n, undefined, undefined);
    const due = deriveSection(n.sections[0]!, "Eins.", interval).stale_after;
    expect(due).toBe(
      new Date(new Date(at).setUTCMonth(new Date(at).getUTCMonth() + 6))
        .toISOString()
        .replace(/\.\d{3}Z$/, "Z"),
    );
  });

  it("is written in the header and passes the gate", () => {
    const doc = noteDoc({
      body: "## A {#sec-aaaaaa}\n\nEins.\n\n## B {#sec-bbbbbb}\n\nZwei.",
      note: n,
    });
    const text = serializeDocument(doc);
    expect(text).toContain(
      "  defaults: { owner: team-platform, review_interval: 6M }",
    );
    const back = parseDocument(text);
    expect(noteStateOf(back).defaults).toEqual(n.defaults);
    expect(foldNote(back, noteStateOf(back)).status).toBeDefined();
    expect(() => runCommitGate("k.md", back, VOCAB)).not.toThrow();
  });

  it("the gate refuses a hand-written value no tool would write", () => {
    const doc = noteDoc({
      body: "## A {#sec-aaaaaa}\n\nEins.\n\n## B {#sec-bbbbbb}\n\nZwei.",
      note: n,
    });
    const bad = serializeDocument(doc).replace(
      "review_interval: 6M",
      "review_interval: bald",
    );
    expect(() => runCommitGate("k.md", parseDocument(bad), VOCAB)).toThrow(
      /review_interval "bald"/,
    );
  });
});
