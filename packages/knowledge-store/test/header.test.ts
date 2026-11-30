import { describe, it, expect } from "vitest";

import {
  parseDocument,
  noteStateOf,
  headerOf,
  serializeHeader,
  canonicalHeaderMismatch,
  rawHeaderText,
  upsertSectionState,
  getSectionState,
  ownerOf,
  createFile,
  bodyHash,
  type NoteState,
} from "../src/index.js";
import { noteDoc, sec, humanOk } from "./helpers.js";

/**
 * The `taflux-okf/1` header (ADR 0068, points 1 to 4 and 14): one file, one canonical
 * form. Replaces the sidecar read/write tests; each former case is named
 * where its statement now lives.
 */

const H = bodyHash("Text.");

// The draft's own example (§2.1), one section shortened to the text below.
const EXAMPLE = `---
type: guideline
title: Spesenreglement
description: Was erstattet wird, in welcher Höhe, mit welchem Beleg.
tags: [finanzen, spesen]
status: draft
generated: { by: human:mmuster, at: 2026-10-30T08:12:00Z }
sources:
  - { id: src-7f2a, resource: dms:finanzen/reglement (Fassung 14), title: Spesenreglement Finanzen, last_modified: 2026-10-01T00:00:00Z, taflux: { doc: d-91c3, version: 14, hash: "sha256:${"a".repeat(64)}" } }
taflux:
  profile: taflux-okf/1
  classification: internal
  defaults: { owner: leitung-finanzen, review_interval: 3M, curation_cap: human_on_doubt }
  sections:
    - { id: sec-b1e8d4, validity: current, tier: binding, classification: internal, classification_confirmed_at: 2026-09-12T10:00:00Z, curation: human_only, sources: [src-7f2a], verified: [{ by: human:mmuster, at: 2026-09-12T10:00:00Z, hash: "${H}" }] }
    - { id: sec-c2f9a1, validity: superseded, superseded_by: sec-d4e117, retention: history, tier: binding, classification: internal, curation: human_only }
    - { id: sec-d4e117, validity: current, tier: binding, classification: internal, curation: human_only, edges: [{ type: ersetzt, to: sec-c2f9a1, state: confirmed }] }
---

## Erstattung {#sec-b1e8d4}

Text.

## Alt {#sec-c2f9a1}

Alter Text.

## Neu {#sec-d4e117}

Neuer Text.
`;

describe("the canonical form (§2.4)", () => {
  it("round-trips the draft's example byte for byte", () => {
    expect(canonicalHeaderMismatch(EXAMPLE)).toBeNull();
    const doc = parseDocument(EXAMPLE);
    expect(serializeHeader(headerOf(doc))).toBe(rawHeaderText(EXAMPLE));
  });

  it("writes one flow line per section, so a section is one diff line and one grep hit", () => {
    const text = rawHeaderText(EXAMPLE)!;
    const lines = text.split("\n").filter((l) => l.includes("id: sec-"));
    expect(lines).toHaveLength(3);
    for (const l of lines) expect(l.startsWith("    - { id: sec-")).toBe(true);
  });

  it("is deterministic: same data, same bytes", () => {
    const doc = parseDocument(EXAMPLE);
    expect(serializeHeader(headerOf(doc))).toBe(serializeHeader(headerOf(doc)));
  });

  it("rejects a multi-line section entry", () => {
    const multi = EXAMPLE.replace(
      "    - { id: sec-c2f9a1, validity: superseded, superseded_by: sec-d4e117, retention: history, tier: binding, classification: internal, curation: human_only }",
      [
        "    - id: sec-c2f9a1",
        "      validity: superseded",
        "      superseded_by: sec-d4e117",
        "      retention: history",
        "      tier: binding",
        "      classification: internal",
        "      curation: human_only",
      ].join("\n"),
    );
    expect(canonicalHeaderMismatch(multi)).not.toBeNull();
  });

  it("rejects a reordered key, though the content is the same", () => {
    const reordered = EXAMPLE.replace(
      "validity: superseded, superseded_by: sec-d4e117, retention: history, tier: binding",
      "validity: superseded, tier: binding, superseded_by: sec-d4e117, retention: history",
    );
    expect(canonicalHeaderMismatch(reordered)).not.toBeNull();
  });

  // Was S-preserve: "serialize preserves key order and comments". Comments
  // could not survive a canonical round trip, so they are refused instead.
  it("rejects a comment in the header", () => {
    const commented = EXAMPLE.replace(
      "taflux:\n",
      "# a note for the reviewer\ntaflux:\n",
    );
    expect(canonicalHeaderMismatch(commented)).not.toBeNull();
  });

  it("rejects an unknown top-level key (ADR 0068, point 3: everything taflux has goes under taflux:)", () => {
    const extra = EXAMPLE.replace(
      "status: draft\n",
      "status: draft\nowner: x\n",
    );
    expect(canonicalHeaderMismatch(extra)).toMatch(/owner/);
  });

  it("rejects an unknown key in a section line", () => {
    const extra = EXAMPLE.replace(
      "curation: human_only, edges",
      "curation: human_only, trust: confirmed, edges",
    );
    expect(canonicalHeaderMismatch(extra)).toMatch(/trust/);
  });

  it("quotes only where YAML requires it, and hashes always", () => {
    const text = rawHeaderText(EXAMPLE)!;
    expect(text).toContain("by: human:mmuster");
    expect(text).toContain("at: 2026-09-12T10:00:00Z");
    expect(text).toContain(`hash: "${H}"`);
  });
});

describe("what the header no longer carries", () => {
  // Was S-defaults-inherit (two cases): classification and tier were inherited
  // from `defaults` at read time. ADR 0068, point 11 copies them at creation instead; a
  // `defaults` block carrying them is not canonical — and so not committable.
  it("defaults carry owner, review_interval and curation_cap only", () => {
    const withLevel = EXAMPLE.replace(
      "defaults: { owner: leitung-finanzen,",
      "defaults: { classification: confidential, owner: leitung-finanzen,",
    );
    expect(canonicalHeaderMismatch(withLevel)).not.toBeNull();
  });

  // Was S-defaults-rejected-trust and S-trust-no-default: trust was a stored
  // field that must not be inherited. It is not stored at all now (ADR 0068, point 6); a
  // `trust` key anywhere is not canonical.
  it("has no trust key — not in defaults, not in a section", () => {
    const inDefaults = EXAMPLE.replace(
      "defaults: { owner: leitung-finanzen,",
      "defaults: { trust: confirmed, owner: leitung-finanzen,",
    );
    expect(canonicalHeaderMismatch(inDefaults)).not.toBeNull();
  });

  it("owner and review_interval still fall back to the file defaults", () => {
    const note = noteStateOf(parseDocument(EXAMPLE));
    const s = getSectionState(note, "sec-c2f9a1")!;
    expect(s.owner).toBeUndefined();
    expect(ownerOf(note, s)).toBe("leitung-finanzen");
  });
});

describe("reading", () => {
  // Was S-tolerant-missing.
  it("a file without a header reads as a note without sections", () => {
    expect(noteStateOf(parseDocument("## A\n\nx\n"))).toEqual({ sections: [] });
    expect(noteStateOf(parseDocument("---\ntype: guideline\n---\n"))).toEqual({
      sections: [],
    });
  });

  it("reads a bare `verified` mapping as a one-element list (OKF §5.2)", () => {
    const doc = parseDocument(
      "---\ntype: guideline\nverified: { by: human:eva, at: 2026-06-25T09:00:00Z }\n---\n",
    );
    expect(headerOf(doc).verified).toEqual([
      { by: "human:eva", at: "2026-06-25T09:00:00Z" },
    ]);
  });

  it("upsertSectionState replaces existing and appends new", () => {
    const note = noteStateOf(parseDocument(EXAMPLE));
    const replaced = upsertSectionState(note, {
      ...getSectionState(note, "sec-d4e117")!,
      tier: "recommended",
    });
    expect(getSectionState(replaced, "sec-d4e117")?.tier).toBe("recommended");
    expect(replaced.sections).toHaveLength(note.sections.length);
    const appended = upsertSectionState(replaced, sec({ id: "sec-new001" }));
    expect(appended.sections).toHaveLength(note.sections.length + 1);
  });
});

describe("writing", () => {
  it("a new file is a complete, canonical concept with no sections", () => {
    const { markdown } = createFile({
      type: "guideline",
      title: "Foo: Bar",
      generated: { by: "human:eva", at: "2026-11-01T00:00:00Z" },
    });
    expect(canonicalHeaderMismatch(markdown)).toBeNull();
    expect(markdown).toContain('title: "Foo: Bar"');
    expect(markdown).toContain("  sections: []");
  });

  it("orders section lines like the headings, whatever order the state has", () => {
    const note: NoteState = {
      sections: [sec({ id: "sec-bbbbbb" }), sec({ id: "sec-aaaaaa" })],
    };
    const doc = noteDoc({
      body: "## A {#sec-aaaaaa}\n\na\n\n## B {#sec-bbbbbb}\n\nb",
      note,
    });
    expect(noteStateOf(doc).sections.map((s) => s.id)).toEqual([
      "sec-aaaaaa",
      "sec-bbbbbb",
    ]);
  });

  it("composes a header that passes its own round trip", () => {
    const doc = noteDoc({
      body: "## A {#sec-aaaaaa}\n\nText.",
      note: {
        sections: [sec({ id: "sec-aaaaaa", verified: [humanOk("Text.")] })],
      },
    });
    expect(canonicalHeaderMismatch(EXAMPLE)).toBeNull();
    const text = `---\n${serializeHeader(headerOf(doc))}---\n`;
    expect(canonicalHeaderMismatch(text)).toBeNull();
  });
});
