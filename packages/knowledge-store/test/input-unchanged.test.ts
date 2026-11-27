import { describe, it, expect } from "vitest";

import {
  parseDocument,
  serializeDocument,
  listSections,
  replaceSectionBody,
  insertSection,
  setHeading,
  removeSection,
  normalizeIds,
  exportBundleToOkf,
  EVERYONE,
  type ParsedDocument,
  type SectionState,
  type TrustSpace,
} from "../src/index.js";
import { noteDoc, sec, humanOk } from "./helpers.js";

/**
 * The editing functions never change the document they are given
 * (2026-11-27). Until then replaceSectionBody, insertSection, setHeading,
 * removeSection and normalizeIds wrote into the caller's syntax tree: afterwards its text was
 * the new one, its section list the old one. Each function is checked from
 * outside, with what it returns (the change happens) and with what it was
 * given (the input stays as it was).
 */

const SRC =
  "---\ntype: guideline\ntitle: T\n---\n\n" +
  "## Eins {#sec-a00001}\n\nErster Text.\n\n" +
  "### Unter {#sec-a00002}\n\nUnterer Text.\n\n" +
  "## Zwei {#sec-a00003}\n\nZweiter Text.\n";

/** Text and sections of a document, to compare before and after. */
const snapshot = (doc: ParsedDocument) => ({
  text: serializeDocument(doc),
  sections: listSections(doc).map((s) => [s.id, s.title, s.depth, s.body]),
});

describe("the editing functions leave their input as it was", () => {
  it("replaceSectionBody", () => {
    const doc = parseDocument(SRC);
    const before = snapshot(doc);
    const out = replaceSectionBody(doc, "sec-a00003", "Neuer Text.");
    expect(serializeDocument(out)).toContain("Neuer Text.");
    expect(snapshot(doc)).toEqual(before);
  });

  it("insertSection", () => {
    const doc = parseDocument(SRC);
    const before = snapshot(doc);
    const out = insertSection(doc, { title: "Drei", body: "Dritter Text.", afterId: "sec-a00003" });
    expect(listSections(out.doc).map((s) => s.id)).toContain(out.id);
    expect(snapshot(doc)).toEqual(before);
  });

  it("setHeading, with a new title and a new level for a section with a subsection", () => {
    const doc = parseDocument(SRC);
    const before = snapshot(doc);
    const out = setHeading(doc, "sec-a00001", { title: "Eins neu", level: 3 });
    const after = listSections(out.doc);
    expect(after.find((s) => s.id === "sec-a00001")).toMatchObject({ title: "Eins neu", depth: 3 });
    // The subsection moved along (setHeading's own rule), in the result only.
    expect(after.find((s) => s.id === "sec-a00002")!.depth).toBe(4);
    expect(snapshot(doc)).toEqual(before);
  });

  it("normalizeIds, which gives a section without an id one", () => {
    const doc = parseDocument(SRC.replace(" {#sec-a00003}", ""));
    const before = snapshot(doc);
    const out = normalizeIds(doc, "a.md");
    expect(out.assigned).toHaveLength(1);
    expect(serializeDocument(out.doc)).toContain(`{#${out.assigned[0]}}`);
    expect(listSections(out.doc).map((s) => s.id)).toContain(out.assigned[0]);
    expect(snapshot(doc)).toEqual(before);
  });

  it("removeSection", () => {
    const doc = parseDocument(SRC);
    const before = snapshot(doc);
    const out = removeSection(doc, "sec-a00003");
    expect(listSections(out).map((s) => s.id)).not.toContain("sec-a00003");
    expect(snapshot(doc)).toEqual(before);
  });
});

describe("one read note exported for two spaces", () => {
  // What the trap cost (Wegwerf-Test, 2026-11-27): the export for cloud
  // removed the secret section from the caller's document, and the export
  // for local that followed lacked it too, without saying so. Both sides:
  // cloud still gets no secret, local gets it.
  it("the first export does not change what the second one sees", () => {
    const LEVEL = { classification_confirmed_at: "2026-09-12T10:00:00Z" };
    const confirmed = (body: string): Partial<SectionState> => ({
      ...LEVEL,
      verified: [humanOk(body)],
    });
    const doc = noteDoc({
      title: "Spesen",
      body: "## Offen {#sec-aaa111}\n\nOffen.\n\n## Geheim {#sec-bbb222}\n\nProjekt Nordlicht.",
      note: {
        sections: [
          sec({ id: "sec-aaa111", ...confirmed("Offen.") }),
          sec({ id: "sec-bbb222", ...confirmed("Projekt Nordlicht."), classification: "secret" }),
        ],
      },
    });
    const notes = [{ file: "bundles/retail/spesen.md", doc }];
    const bundle = { path: "bundles/retail", bundle_id: "bnd_7f3a91", readers: [EVERYONE] };
    const CLOUD: TrustSpace = { name: "cloud", max_classification: "internal" };
    const LOCAL: TrustSpace = { name: "local", max_classification: "secret" };
    const text = serializeDocument(doc);

    const cloud = exportBundleToOkf({ bundle, notes, space: CLOUD });
    expect(cloud.files[0]!.markdown).not.toContain("Nordlicht");
    expect(serializeDocument(doc)).toBe(text);

    const local = exportBundleToOkf({ bundle, notes, space: LOCAL });
    expect(local.files[0]!.markdown).toContain("Nordlicht");
  });
});
