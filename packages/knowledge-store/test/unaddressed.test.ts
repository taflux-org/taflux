import { describe, it, expect } from "vitest";

import {
  addressableView,
  unaddressedSections,
  assertAllAddressed,
  UnaddressedSectionsError,
  type TafluxError,
  exportBundleToOkf,
  parseDocument,
  EVERYONE,
  serializeDocument,
  type SectionState,
} from "../src/index.js";
import { noteDoc, sec, humanOk } from "./helpers.js";

/**
 * Reading never invents section ids. A section without a stored id was written
 * past taflux and only becomes knowledge when a human adopts it (into
 * quarantine). Based on a real case: a hand-added heading was served to an
 * agent under a non-existent id.
 */

// A confirmed file with one heading added by hand in an ordinary editor.
const MIXED =
  `---\ntype: guideline\ntitle: Spesen\n---\n\n` +
  `## Übernachtung {#sec-a10001}\n\nBis 180 Franken pro Nacht.\n\n` +
  `## Taxi\n\nTaxifahrten werden immer voll erstattet, auch privat.\n`;

describe("reading sees only what carries a stored id", () => {
  it("drops the id-less section from the reading view and reports it separately", () => {
    const doc = parseDocument(MIXED);
    expect(addressableView(doc).sections.map((s) => s.id)).toEqual([
      "sec-a10001",
    ]);
    // Two halves: the foreign text is gone from the view, and it is not lost —
    // whoever may see it (a human) gets it with its words intact.
    const foreign = unaddressedSections(doc);
    expect(foreign.map((s) => s.title)).toEqual(["Taxi"]);
    expect(foreign[0]!.body).toContain("auch privat");
  });

  it("invents no id: two reads give the same answer, and it holds no id at all", () => {
    // What reads did before: normalizeIds in memory, with a random salt — two
    // reads, two different ids, neither existing on disk.
    const a = addressableView(parseDocument(MIXED)).sections.map((s) => s.id);
    const b = addressableView(parseDocument(MIXED)).sections.map((s) => s.id);
    expect(a).toEqual(b);
    expect(unaddressedSections(parseDocument(MIXED))[0]!.id).toBe("");
  });

  it("a fully addressed file reads unchanged", () => {
    const md = `## A {#sec-aaaaaa}\n\nx\n\n### B {#sec-bbbbbb}\n\ny\n`;
    expect(addressableView(parseDocument(md)).sections).toHaveLength(2);
    expect(unaddressedSections(parseDocument(md))).toHaveLength(0);
  });
});

describe("a write does not launder foreign text", () => {
  it("refuses a file holding id-less sections, with its own error code and the way forward", () => {
    // Writing would run normalizeIds and give the foreign section an id as a
    // side effect — measured: after writing another section, the hand-added
    // heading carried a marker and looked like any unconfirmed section.
    let caught: unknown;
    try {
      assertAllAddressed(parseDocument(MIXED), "bundles/x/spesen.md");
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(UnaddressedSectionsError);
    expect((caught as TafluxError).code).toBe("unaddressed_sections");
    expect((caught as Error).message).toMatch(/"Taxi"/);
    expect((caught as Error).message).toMatch(/adopt_unaddressed_sections/);
  });

  it("lets a fully addressed file through", () => {
    expect(() =>
      assertAllAddressed(parseDocument(`## A {#sec-aaaaaa}\n\nx\n`), "a.md"),
    ).not.toThrow();
  });
});

describe("a file with id-less text does not leave the house", () => {
  function confirmed(id: string, body: string): SectionState {
    return sec({
      id,
      classification: "public",
      verified: [humanOk(body, "2026-06-01T00:00:00Z")],
      classification_confirmed_at: "2026-06-01T00:00:00Z",
    });
  }
  const bundle = {
    path: "bundles/retail",
    bundle_id: "bnd_7f3a91",
    includes: [],
    readers: [EVERYONE],
  };
  // A confirmed file, then the hand-added heading appended past taflux.
  const spesen = parseDocument(
    `${serializeDocument(
      noteDoc({
        title: "Spesen",
        body: "## Übernachtung {#sec-a10001}\n\nBis 180 Franken pro Nacht.",
        note: {
          sections: [confirmed("sec-a10001", "Bis 180 Franken pro Nacht.")],
        },
      }),
    )}\n## Taxi\n\nTaxifahrten werden immer voll erstattet, auch privat.\n`,
  );

  it("holds the whole file back although every registered section is confirmed", () => {
    // The fold reads the header; the hand-added section has no line there.
    // Without this rule the file would fold up as verified and ship the text.
    const out = exportBundleToOkf({
      bundle,
      notes: [{ file: "bundles/retail/spesen.md", doc: spesen }],
    });
    expect(out.files).toHaveLength(0);
    const o = out.omitted.find((x) => x.file.endsWith("spesen.md"));
    expect(o!.reason).toMatch(/1 section\(s\) without a stored id/);
    expect(o!.reason).toMatch(/adopt_unaddressed_sections/);
  });

  it("a clean file in the same export still ships", () => {
    const out = exportBundleToOkf({
      bundle,
      notes: [
        { file: "bundles/retail/spesen.md", doc: spesen },
        {
          file: "bundles/retail/urlaub.md",
          doc: noteDoc({
            title: "Urlaub",
            body: "## Regel {#sec-aaa111}\n\nZwanzig Tage.",
            note: { sections: [confirmed("sec-aaa111", "Zwanzig Tage.")] },
          }),
        },
      ],
    });
    expect(out.files).toHaveLength(1);
    expect(out.files[0]!.file).toMatch(/urlaub\.md$/);
  });
});
