import { describe, expect, it } from "vitest";
import {
  canonicalDefinition,
  exportNote,
  footnoteFindings,
  footnotesOf,
  headerOf,
  isFootnoteLabel,
  type NoteState,
  noteStateOf,
  parseDocument,
  parseVocabulary,
  planImport,
  runCommitGate,
  type SourceEntry,
  serializeDocument,
  WriteRuleError,
  withCanonicalDefinitions,
  withRenamedReferences,
} from "../src/index.js";
import { noteDoc, sec } from "./helpers.js";

/*
 * Footnotes per section (ADR 0100, docs/graveyard/entwurf/fussnoten-je-abschnitt.md#tfx-6f17b4e
 * and #tfx-86b6f58).
 */

const VKF: SourceEntry = {
  id: "vkf-2015",
  title: "VKF Brandschutzrichtlinie",
  resource: "https://www.vkf.ch/fluchtwege.pdf",
};
const BOOK: SourceEntry = { id: "buch", resource: "Müller 2019, S. 12" };
const VKF_DEF = "[^vkf-2015]: VKF Brandschutzrichtlinie, <https://www.vkf.ch/fluchtwege.pdf>";

const VOCAB = parseVocabulary(`---\ntype: schema\nvocabulary:\n  types:\n    - type: guideline\n---\n`);

describe("the canonical definition (ADR 0100, point 1)", () => {
  it("is title and resource, an http(s) resource in angle brackets as the writer writes a link", () => {
    expect(canonicalDefinition(VKF)).toBe(VKF_DEF);
  });

  it("is the resource alone without a title, and the text once when title equals resource", () => {
    expect(canonicalDefinition(BOOK)).toBe("[^buch]: Müller 2019, S. 12");
    expect(canonicalDefinition({ id: "1", title: "Müller 2019, S. 12", resource: "Müller 2019, S. 12" })).toBe(
      "[^1]: Müller 2019, S. 12",
    );
  });

  it("writes taflux:// and every other non-web resource as text, not as a link", () => {
    expect(canonicalDefinition({ id: "t", title: "Regel", resource: "taflux://bnd_1234/sec-abcd" })).toBe(
      "[^t]: Regel, taflux://bnd_1234/sec-abcd",
    );
  });

  it("escapes Markdown in the title through the writer", () => {
    expect(canonicalDefinition({ id: "q", title: "*Bericht* [2019]", resource: "x" })).toBe(
      "[^q]: \\*Bericht\\* \\[2019], x",
    );
  });

  it("takes as labels only what GFM reads as one", () => {
    expect(isFootnoteLabel("vkf-2015")).toBe(true);
    expect(isFootnoteLabel("v1.2")).toBe(true);
    expect(isFootnoteLabel("a b")).toBe(false);
    expect(isFootnoteLabel("a]b")).toBe(false);
    expect(isFootnoteLabel("")).toBe(false);
  });
});

describe("reading footnotes of a section", () => {
  it("counts a reference without a definition, but not an escaped one or one in code", () => {
    expect(footnotesOf("Text [^vkf-2015] und `[^c]` und \\[^d].").references).toEqual(["vkf-2015"]);
  });
});

describe("writing the definitions (ADR 0100, point 5)", () => {
  it("inserts the missing, replaces the different, removes one without a reference", () => {
    const r = withCanonicalDefinitions("Satz.[^vkf-2015] Und [^buch].\n\n[^vkf-2015]: alt\n\n[^lose]: weg", [
      VKF,
      BOOK,
    ]);
    expect(r.body).toBe(`Satz.[^vkf-2015] Und [^buch].\n\n${VKF_DEF}\n\n[^buch]: Müller 2019, S. 12`);
    expect(r.changes).toEqual({ inserted: ["buch"], replaced: ["vkf-2015"], removed: ["lose"] });
    expect(r.unknown).toEqual([]);
  });

  it("leaves a text without footnotes as it is, and a canonical one unchanged", () => {
    expect(withCanonicalDefinitions("* Punkt", [VKF]).body).toBe("* Punkt");
    const done = `Satz.[^vkf-2015]\n\n${VKF_DEF}`;
    const again = withCanonicalDefinitions(done, [VKF]);
    expect(again.body).toBe(done);
    expect(again.changes).toEqual({ inserted: [], replaced: [], removed: [] });
  });

  it("names a reference to no source as unknown", () => {
    expect(withCanonicalDefinitions("Satz.[^neu]", [VKF]).unknown).toEqual(["neu"]);
  });

  it("renames references and drops their old definitions (blind write)", () => {
    const body = withRenamedReferences(`Satz.[^vkf-2015]\n\n${VKF_DEF}`, new Map([["vkf-2015", "vkf-2015-2"]]));
    expect(body).toBe("Satz.[^vkf-2015-2]");
  });
});

describe("gate stage 4c: footnotes (ADR 0100, point 4)", () => {
  const BODY = `## A {#sec-aaaaaa}\n\nSatz.[^vkf-2015]\n\n${VKF_DEF}`;
  const note = (over: Partial<NoteState> = {}): NoteState => ({
    sources: [VKF],
    sections: [sec({ id: "sec-aaaaaa", sources: ["vkf-2015"] })],
    ...over,
  });
  const gate = (body: string, n: NoteState) =>
    runCommitGate("k.md", parseDocument(serializeDocument(noteDoc({ body, note: n }))), VOCAB);
  const refusal = (body: string, n: NoteState): string => {
    try {
      gate(body, n);
    } catch (e) {
      expect(e).toBeInstanceOf(WriteRuleError);
      expect((e as WriteRuleError).detail?.reason).toBe("footnote_rule");
      return (e as Error).message;
    }
    throw new Error("the gate passed");
  };

  it("passes the canonical form and refuses every deviation", () => {
    expect(() => gate(BODY, note())).not.toThrow();
    expect(refusal(BODY.replace("Brandschutzrichtlinie,", "Richtlinie,"), note())).toMatch(/not the one taflux writes/);
    expect(refusal(`${BODY}\n\n${VKF_DEF}`, note())).toMatch(/defined 2 times/);
    expect(refusal(BODY, note({ sections: [sec({ id: "sec-aaaaaa" })] }))).toMatch(/not in the section's sources line/);
    expect(refusal(BODY, note({ sources: [], sections: [sec({ id: "sec-aaaaaa" })] }))).toMatch(
      /names no sources entry/,
    );
    expect(refusal(`## A {#sec-aaaaaa}\n\nOhne Verweis.\n\n${VKF_DEF}`, note())).toMatch(/not referenced/);
  });

  it("refuses a reference without a definition anywhere in the file", () => {
    // Taken out of the written text, not composed without it: the writer
    // would escape a reference no definition backs (`\[^…]`), and the gate
    // would see plain text.
    const text = serializeDocument(noteDoc({ body: BODY, note: note() })).replace(`\n\n${VKF_DEF}`, "");
    expect(text).toContain("Satz.[^vkf-2015]\n");
    expect(() => runCommitGate("k.md", parseDocument(text), VOCAB)).toThrow(/no definition/);
  });

  it("refuses a definition that stands in another section than its reference", () => {
    const split = `## A {#sec-aaaaaa}\n\nSatz.[^vkf-2015]\n\n## B {#sec-bbbbbb}\n\nB.\n\n${VKF_DEF}`;
    const n = note({ sections: [sec({ id: "sec-aaaaaa", sources: ["vkf-2015"] }), sec({ id: "sec-bbbbbb" })] });
    expect(refusal(split, n)).toMatch(/sec-aaaaaa: \[\^vkf-2015\] has no definition/);
  });

  it("refuses a label that equals an id only regardless of case", () => {
    const body = `## A {#sec-aaaaaa}\n\nSatz.[^VKF-2015]\n\n${VKF_DEF.replace("[^vkf-2015]", "[^VKF-2015]")}`;
    expect(refusal(body, note())).toMatch(/names no sources entry/);
  });

  it("allows an id in the line without a footnote (provenance, point 2)", () => {
    expect(() => gate("## A {#sec-aaaaaa}\n\nOhne Beleg.", note())).not.toThrow();
  });

  it("finds the same as the gate through footnoteFindings", () => {
    expect(footnoteFindings(`Satz.[^vkf-2015]\n\n${VKF_DEF}`, ["vkf-2015"], [VKF])).toEqual([]);
  });
});

describe("x-taflux-source.imported_with (ADR 0100, point 8)", () => {
  it("is read and written back in canonical form", () => {
    const doc = noteDoc({
      body: "## A {#sec-aaaaaa}\n\nText.",
      note: {
        sources: [{ ...VKF, taflux: { imported_with: "src-abcdef" } }],
        sections: [sec({ id: "sec-aaaaaa" })],
      },
    });
    const text = serializeDocument(doc);
    expect(text).toContain("x-taflux-source: { imported_with: src-abcdef }");
    expect(noteStateOf(parseDocument(text)).sources?.[0]?.taflux?.imported_with).toBe("src-abcdef");
    expect(() => runCommitGate("k.md", parseDocument(text), VOCAB)).not.toThrow();
  });
});

describe("import of foreign sources and footnotes (ADR 0100, point 8)", () => {
  const FOREIGN = [
    "---",
    "type: guideline",
    "sources:",
    "  - id: din-1946",
    "    title: DIN 1946",
    "    resource: https://din.example/1946",
    "    x-other: dropped",
    "  - id: sia-382",
    "    resource: SIA 382/1",
    "  - title: no id",
    "    resource: x",
    "---",
    "",
    "## Lüftung",
    "",
    "Luftwechsel.[^din-1946] Laut Müller.[^1] Literal [^nix] hier.",
    "",
    "## Schluss",
    "",
    "Auch hier.[^din-1946]",
    "",
    "[^din-1946]: Anderer Text",
    "",
    "[^1]: Müller 2019, S. 12",
    "",
  ].join("\n");

  it("keeps every foreign entry marked imported_with, creates one for a footnote without, drops the definitions", () => {
    const plan = planImport({ markdown: FOREIGN, vocabulary: VOCAB });
    const own = plan.provenance.id;
    expect(plan.sources).toEqual([
      { id: "din-1946", title: "DIN 1946", resource: "https://din.example/1946", taflux: { imported_with: own } },
      { id: "sia-382", resource: "SIA 382/1", taflux: { imported_with: own } },
      { id: "1", title: "Müller 2019, S. 12", resource: "Müller 2019, S. 12", taflux: { imported_with: own } },
    ]);
    expect(plan.droppedSources).toEqual(["#3"]);
    expect(plan.droppedFields).not.toContain("sources");
    expect(plan.footnotes).toEqual({
      replaced: [{ label: "din-1946", text: "Anderer Text" }],
      created: ["1"],
      asText: [],
    });
    expect(plan.markdown).not.toContain("]: ");
    expect(plan.markdown).toContain("Luftwechsel.[^din-1946] Laut Müller.[^1] Literal \\[^nix] hier.");
  });

  it("leaves a file without footnotes or sources as before", () => {
    const plan = planImport({ markdown: "---\ntype: guideline\n---\n\n## A\n\n* Punkt\n", vocabulary: VOCAB });
    expect(plan.sources).toEqual([]);
    expect(plan.markdown).toContain("* Punkt");
  });
});

describe("export: a source no section names leaves only with the whole note (ADR 0100, point 9)", () => {
  const doc = (retireB: boolean) =>
    noteDoc({
      body: "## A {#sec-aaaaaa}\n\nA.\n\n## B {#sec-bbbbbb}\n\nB.",
      note: {
        sources: [
          { id: "named", resource: "N" },
          { id: "doc-only", resource: "D", taflux: { imported_with: "named" } },
        ],
        sections: [
          sec({ id: "sec-aaaaaa", sources: ["named"] }),
          sec({
            id: "sec-bbbbbb",
            ...(retireB ? { validity: "retired" as const, retention: "history" as const } : {}),
          }),
        ],
      },
    });
  const ids = (markdown: string) => (headerOf(parseDocument(markdown)).sources ?? []).map((s) => s.id);

  it("keeps it when nothing is left out", () => {
    const out = exportNote("k.md", doc(false), { plain: true });
    expect(ids(out?.markdown ?? "")).toEqual(["named", "doc-only"]);
  });

  it("drops it when a section is left out, and keeps what a kept section names", () => {
    const out = exportNote("k.md", doc(true), {});
    expect(out?.removed).toBe(1);
    expect(ids(out?.markdown ?? "")).toEqual(["named"]);
  });
});
