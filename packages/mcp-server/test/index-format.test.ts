import { createHash } from "node:crypto";
import { parseTrustSpaces } from "@taflux/knowledge-store";
import { CATALOG_LAYOUT, INDEX_SCHEMA_VERSION } from "@taflux/retrieval";
import { describe, expect, it } from "vitest";

import { computeNote } from "../src/indexer/note-work.js";

/**
 * What the index service writes for ONE note given as fixed text (ADR 0025,
 * point 3). The database remembers the commit it has read, not the code that
 * read it. If the code reads the same file differently, only a higher
 * `INDEX_SCHEMA_VERSION` (search index) and `CATALOG_LAYOUT` (directory) make
 * the service read everything again.
 *
 * The error this prevents: an index service from before ADR 0097 and
 * ADR 0099 read notes in the new format, found no section in any of them and
 * noted the commit as read. The newer service saw the commit and read
 * nothing; the search by words and by meaning found nothing, without an
 * error message.
 *
 * The note is text on purpose, not made with `noteText`: that one writes with
 * the current code, so a changed header key would change the note as well and
 * the test would stay green.
 */

const NOTE = `---
type: guideline
title: Kontrollgänge
tags: [baustelle]
status: stable
generated: { by: human:seed, at: 2026-07-01T00:00:00Z }
x-taflux-state:
  profile: taflux-okf/2
  classification: internal
  sections:
    - { id: sec-0299, type: policy, validity: current, tier: binding, classification: internal, curation: human_only, edges: [{ type: verfeinert, to: "taflux://bnd_1c0004/sec-9b61", state: confirmed }] }
    - { id: sec-8a0001, validity: superseded, tier: recommended, classification: confidential, curation: ai_curated }
---

## Kontrollgänge auch allein {#sec-0299}

Die Bauleitung darf allein gehen, siehe [Früher](#sec-8a0001).

## Früher {#sec-8a0001}

Kontrollgänge nur zu zweit.
`;

/**
 * The fingerprint per number. Red here means: the same note now gives other
 * rows. Raise the number and add the new fingerprint under it. Never change
 * the fingerprint of a number already there: a database written by the old
 * code would keep its old rows.
 */
const ENTRIES_OF_VERSION: Record<number, string> = {
  8: "dbf1f83ec7c02eae3582c2ebdb12b1129b0ab7939411ce0c8a9b9f92eee446f6",
};
const ROWS_OF_LAYOUT: Record<number, string> = {
  10: "6ade094ef404d7200b660647ea9bfa76af9cb1d23843b90c18df9fd9da250797",
};

const POLICY = parseTrustSpaces(`---
type: schema
trust_spaces:
  - name: local
    max_classification: secret
---
`);

const result = computeNote(
  {
    rel: "geschaeftsleitung/baustellenkontrollen.md",
    md: NOTE,
    blob: "0".repeat(40),
    bundle: { path: "geschaeftsleitung", bundle_id: "bnd_1c0007", readers: ["everyone"], scope: "shared" },
  },
  { spaces: POLICY.spaces, breakFirstFilter: false },
);

/** With sorted keys: the order in which the code sets fields is no change. */
function fingerprint(value: unknown): string {
  const sorted = JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
  return createHash("sha256").update(sorted).digest("hex");
}

describe("the rows of a fixed note, per format number", () => {
  it("both sections are read, the 4-digit id too", () => {
    expect(result.error).toBeUndefined();
    expect(result.spaces.local?.entries.map((e) => [e.section_id, e.classification, e.validity])).toEqual([
      ["sec-0299", "internal", "current"],
      ["sec-8a0001", "confidential", "superseded"],
    ]);
    expect(result.catalog?.sections.map((s) => s.section_id)).toEqual(["sec-0299", "sec-8a0001"]);
  });

  it("the search index's rows are those of INDEX_SCHEMA_VERSION; else raise it", () => {
    expect(fingerprint(result.spaces.local?.entries), `INDEX_SCHEMA_VERSION ${INDEX_SCHEMA_VERSION}`).toBe(
      ENTRIES_OF_VERSION[INDEX_SCHEMA_VERSION],
    );
  });

  it("the directory's rows are those of CATALOG_LAYOUT; else raise it", () => {
    expect(fingerprint(result.catalog), `CATALOG_LAYOUT ${CATALOG_LAYOUT}`).toBe(ROWS_OF_LAYOUT[CATALOG_LAYOUT]);
  });
});
