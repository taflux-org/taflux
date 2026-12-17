import { describe, expect, it } from "vitest";

import {
  contentSteps,
  DemoContentError,
  grossContentDir,
  moment,
  parseDemoNote,
  readDemoContent,
} from "../src/demo/content.js";
import { GROSS_BUNDLES, GROSS_PEOPLE, GROSS_SCAFFOLD, grossScenario } from "../src/demo/fixture-gross.js";
import { KGI_SCAFFOLD } from "../src/demo/fixture-ingenieurbuero.js";
import type { Step } from "../src/demo/scenario.js";
import { GROSS_STORY } from "../src/demo/story-gross.js";

/**
 * The text of the large demo, checked without building it
 * (docs/graveyard/entwurf/demo-ausbau.md#tfx-b9aaa0d, point 4): a build takes
 * minutes and runs in `test:demo`; what can fail in a text file is found
 * here in a second, with file and line.
 */

const NOTE = `---
key: bs.x
by: thomas.wyss
type: policy
created: 2024-03-11
---
# Titel der Notiz

## Erster Abschnitt
<!-- confirmed: andrea.keller 2024-04-02, martin.graf 2026-02-16 -->

Satz eins. Satz zwei.

### Unterabschnitt
<!-- key: bs.x-unter; created: 2025-02-03 -->
Satz drei. Satz vier.

## Zweiter Abschnitt
<!-- created: 2025-05-05 -->

Satz fünf. Satz sechs.
`;

const errorOf = (text: string): string => {
  try {
    parseDemoNote(text, "brandschutz/x.md");
  } catch (e) {
    expect(e).toBeInstanceOf(DemoContentError);
    return (e as Error).message;
  }
  throw new Error("parsed without error");
};

describe("a note file of the large demo", () => {
  it("is read with its defaults and the fields under each heading", () => {
    const n = parseDemoNote(NOTE, "brandschutz/x.md");
    expect(n.noteTitle).toBe("Titel der Notiz");
    expect(n.sections.map((s) => [s.key, s.depth, s.by, s.created, s.type, s.classification])).toEqual([
      ["bs.x", 2, "thomas.wyss", "2024-03-11", "policy", "internal"],
      ["bs.x-unter", 3, "thomas.wyss", "2025-02-03", "policy", "internal"],
      ["bs.x.3", 2, "thomas.wyss", "2025-05-05", "policy", "internal"],
    ]);
    expect(n.sections[0]!.confirmed).toEqual([
      { by: "andrea.keller", at: "2024-04-02" },
      { by: "martin.graf", at: "2026-02-16" },
    ]);
    expect(n.sections[0]!.body).toBe("Satz eins. Satz zwei.");
    expect(n.sections[2]!.confirmed).toEqual([]);
  });

  it("a ### goes under its ##, the next ## after the ## before it", () => {
    const steps = contentSteps([parseDemoNote(NOTE, "brandschutz/x.md")], GROSS_PEOPLE)
      .map((s) => s.step)
      .filter((s): s is Extract<Step, { kind: "section" }> => s.kind === "section");
    expect(steps.map((s) => [s.key, s.after, s.placement])).toEqual([
      ["bs.x-unter", "bs.x", "child"],
      ["bs.x.3", "bs.x", "sibling"],
    ]);
  });

  // Each of these would otherwise build a demo that differs from its text,
  // or fail minutes into the build.
  it.each([
    ["no frontmatter", NOTE.replace(/^---\n/, ""), "starts with frontmatter"],
    ["unknown field above", NOTE.replace("type: policy", "type: policy\nowner: x"), 'unknown field "owner"'],
    [
      "unknown field under a heading",
      NOTE.replace("<!-- confirmed", "<!-- bestaetigt: x; confirmed"),
      'unknown field "bestaetigt"',
    ],
    [
      "text before the first section",
      NOTE.replace("# Titel der Notiz", "# Titel der Notiz\nLose Zeile."),
      "text before the first section",
    ],
    ["a ### first", NOTE.replace("## Erster Abschnitt", "### Erster Abschnitt"), "needs a ## before it"],
    [
      "a section written before the one above it",
      NOTE.replace("created: 2025-02-03", "created: 2023-01-01"),
      "created earlier than the section before it",
    ],
    [
      "confirmed before written",
      NOTE.replace("andrea.keller 2024-04-02", "andrea.keller 2024-01-02"),
      "confirmed before it was written",
    ],
    ["confirmations out of order", NOTE.replace("martin.graf 2026-02-16", "martin.graf 2024-04-01"), "from old to new"],
    ["a section without text", NOTE.replace("Satz fünf. Satz sechs.", ""), "has no text"],
    ["a date that is not one", NOTE.replace("created: 2024-03-11", "created: März"), "is a date"],
  ])("fails loudly with file and line: %s", (_name, text, msg) => {
    const m = errorOf(text);
    expect(m).toMatch(/^brandschutz\/x\.md:\d+: /);
    expect(m).toContain(msg);
  });

  it("a confirmation in the frontmatter holds for every section without its own; «none» leaves one out", () => {
    const text = NOTE.replace(
      "created: 2024-03-11\n---",
      "created: 2024-03-11\nconfirmed: martin.graf 2025-06-01\n---",
    ).replace("<!-- created: 2025-05-05 -->", "<!-- created: 2025-05-05; confirmed: none -->");
    const n = parseDemoNote(text, "brandschutz/x.md");
    expect(n.sections.map((s) => s.confirmed.map((c) => c.by))).toEqual([
      ["andrea.keller", "martin.graf"],
      ["martin.graf"],
      [],
    ]);
    // Written after the confirmation in the frontmatter: not confirmed by it.
    const later = parseDemoNote(
      text.replace("created: 2025-02-03", "created: 2025-07-01").replace("created: 2025-05-05", "created: 2025-08-01"),
      "brandschutz/x.md",
    );
    expect(later.sections[1]!.confirmed).toEqual([]);
  });

  it("an unknown person and a key used twice are refused", () => {
    const n = parseDemoNote(NOTE.replace("by: thomas.wyss", "by: niemand"), "a/x.md");
    expect(() => contentSteps([n], GROSS_PEOPLE)).toThrow(/unknown person "niemand"/);
    const twice = parseDemoNote(NOTE.replace("bs.x-unter", "bs.x"), "a/x.md");
    expect(() => contentSteps([twice], GROSS_PEOPLE)).toThrow(/key "bs.x" twice/);
  });
});

describe("the text of the large demo", () => {
  const notes = readDemoContent(grossContentDir());
  const sections = notes.flatMap((n) => n.sections.map((s) => ({ note: n, s })));
  const keys = new Set(sections.map(({ s }) => s.key));
  const bundleOf = (file: string) => Object.values(GROSS_BUNDLES).find((b) => file.startsWith(`${b.path}/`));

  it("builds a scenario: every file in a bundle, every person known", () => {
    expect(notes.length).toBeGreaterThan(0);
    expect(() => grossScenario()).not.toThrow();
  });

  // And only once they exist: a step before the section is written fails
  // the build minutes in, with a message that names no date.
  it("every story step names sections the text has, written before the step", () => {
    const writtenAt = new Map(sections.map(({ s }) => [s.key, moment(s.created, "write")]));
    for (const { at, step } of GROSS_STORY) {
      const when = moment(at, "story");
      const named = [
        "key" in step ? step.key : undefined,
        "to" in step ? step.to : undefined,
        "other" in step ? step.other : undefined,
      ].filter((k): k is string => typeof k === "string");
      for (const k of named) {
        expect(keys.has(k), k).toBe(true);
        expect(writtenAt.get(k)! <= when, `${k} is written after ${at}`).toBe(true);
      }
    }
  });

  // docs/graveyard/entwurf/demo-ausbau.md#tfx-ce3038d: 1 to 10 sections per file, 2 to 10 sentences each.
  it("has the form the design asks for", () => {
    for (const n of notes) {
      expect(n.sections.length, n.file).toBeGreaterThanOrEqual(1);
      expect(n.sections.length, n.file).toBeLessThanOrEqual(10);
    }
    for (const { note, s } of sections) {
      const sentences = s.body.split(/[.!?»](?:\s|$)/).filter((x) => x.trim()).length;
      expect(sentences, `${note.file} «${s.title}»`).toBeGreaterThanOrEqual(2);
      expect(sentences, `${note.file} «${s.title}»`).toBeLessThanOrEqual(10);
    }
  });

  // docs/graveyard/entwurf/demo-ausbau.md#tfx-ae346ec:
  // on average 2.5 to 4 sections per file, at least a fifth of the files
  // with more than 4, at least three with more than 7 on two levels.
  it("has long notes too: the mean, the share above 4, three above 7 on two levels", () => {
    const counts = notes.map((n) => n.sections.length);
    const mean = counts.reduce((a, b) => a + b, 0) / counts.length;
    expect(mean).toBeGreaterThanOrEqual(2.5);
    expect(mean).toBeLessThanOrEqual(4);
    expect(counts.filter((c) => c > 4).length / counts.length).toBeGreaterThanOrEqual(0.2);
    const long = notes.filter(
      (n) => n.sections.length > 7 && n.sections.some((s) => s.depth === 2) && n.sections.some((s) => s.depth === 3),
    );
    expect(long.length, long.map((n) => n.file).join(", ")).toBeGreaterThanOrEqual(3);
  });

  // The rights the build will check, checked here first: a wrong name
  // would otherwise fail minutes into `test:demo`.
  it("who writes may maintain the bundle; who confirms may confirm, and not their own text where four eyes hold", () => {
    for (const { note, s } of sections) {
      if (s.as === "blind") continue; // no person: the portal (ADR 0013)
      const b = bundleOf(note.file)!;
      const groups = GROSS_PEOPLE[s.by]!.groups;
      expect(
        b.maintainers.some((g) => groups.includes(g)),
        `${note.file} «${s.title}»: ${s.by} does not maintain ${b.path}`,
      ).toBe(true);
      const confirmers = "confirmers" in b ? b.confirmers : b.maintainers;
      for (const c of s.confirmed) {
        const cg = GROSS_PEOPLE[c.by]!.groups;
        expect(
          confirmers.some((g) => cg.includes(g)),
          `${note.file} «${s.title}»: ${c.by} does not confirm in ${b.path}`,
        ).toBe(true);
        if ("four_eyes" in b && b.four_eyes) {
          expect(c.by, `${note.file} «${s.title}»: four eyes`).not.toBe(s.by);
        }
      }
    }
  });
});

describe("the bundles of the two sizes", () => {
  // docs/graveyard/entwurf/demo-ausbau.md#tfx-eb3c562: shared for the rules of all, local for the rest.
  it("the large size: shared and local as designed, four eyes only in brandschutz", () => {
    const shared = Object.values(GROSS_BUNDLES)
      .filter((b) => b.scope === "shared")
      .map((b) => b.path)
      .sort();
    expect(shared).toEqual([
      "arbeitssicherheit",
      "brandschutz",
      // Articles of Wikipedia (docs/graveyard/entwurf/demo-ausbau.md#tfx-18da7e3).
      "fachwissen",
      "geschaeftsleitung",
      "grundlagen",
      "it",
      "normen",
      "projekte/holzbau-brandschutz",
      "vorlagen",
    ]);
    const fourEyes = Object.entries(GROSS_SCAFFOLD)
      .filter(([, text]) => text.includes("four_eyes: true"))
      .map(([path]) => path);
    expect(fourEyes).toEqual(["brandschutz/.taflux.yaml"]);
    // The projects become local on 2025-06-02 (scenario 12); the scaffold's
    // manifests name no scope.
    expect(GROSS_SCAFFOLD["projekte/rietli/.taflux.yaml"]).not.toContain("scope:");
    expect(GROSS_BUNDLES.rietli.localFrom).toBe("2025-06-02");
    expect(GROSS_SCAFFOLD["personal/.taflux.yaml"]).toContain("scope: local");
  });

  // The other half: the small size stays as it was, its tests rely on it
  // (docs/graveyard/entwurf/demo-ausbau.md#tfx-b9aaa0d, point 5).
  it("the small size: no scope, no four eyes", () => {
    for (const [path, text] of Object.entries(KGI_SCAFFOLD)) {
      expect(text, path).not.toMatch(/^scope:/m);
      expect(text, path).not.toMatch(/^four_eyes:/m);
    }
  });
});
