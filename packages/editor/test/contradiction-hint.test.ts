import { describe, it, expect } from "vitest";

import { makeI18n } from "../src/lib/i18n.js";
import { ALLOWED, type Rights } from "../src/lib/bundle-rights.js";
import {
  blockedSummary,
  contradictionEdge,
  contradictionHint,
} from "../src/lib/contradiction-hint.js";
import type { EdgeBrief } from "../src/lib/corpus.js";

/**
 * The hints at an open contradiction (docs/entwurf/demo-ausbau.md#tfx-b86f4b1).
 * Resolving needs maintainer AND confirmer in BOTH bundles, so the note
 * beside the section looks at both. The cases of the large demo.
 */
const { t } = makeI18n("en-US");
const de = makeI18n("de-CH").t;

const rights = (
  bundle: string,
  mayChange: boolean,
  mayConfirm: boolean,
  groups: { m?: string[]; c?: string[] } = {},
): Rights => ({
  ...ALLOWED,
  bundle,
  mayChange,
  mayConfirm,
  maintainers: groups.m ?? [],
  confirmers: groups.c ?? [],
});

const edge: EdgeBrief = {
  dir: "in",
  type: "widerspricht",
  name: "widerspricht",
  file: "geschaeftsleitung/baustellenkontrollen.md",
  id: "sec-18d36a",
  title: "Kontrollgänge auch allein",
  proposed: false,
  role: "contradiction",
};

describe("the note beside a section with an open contradiction", () => {
  it("names the other section, and that confirming waits for the resolution", () => {
    const h = contradictionHint(
      edge,
      rights("arbeitssicherheit", true, true),
      rights("geschaeftsleitung", true, true),
      t,
    );
    expect(h.blocked).toBe(
      "This section contradicts “Kontrollgänge auch allein” (geschaeftsleitung). Confirming waits for the resolution.",
    );
  });

  it("may resolve (both roles in both bundles): where to click", () => {
    const h = contradictionHint(
      edge,
      rights("arbeitssicherheit", true, true),
      rights("geschaeftsleitung", true, true),
      t,
    );
    expect(h.lacks).toBeNull();
    expect(h.how).toContain("“Resolve…” below");
  });

  it("confirmer here, maintainer there: what she lacks, and that she can confirm after", () => {
    const h = contradictionHint(
      edge,
      rights("arbeitssicherheit", false, true),
      rights("geschaeftsleitung", true, true),
      t,
    );
    expect(h.how).toContain("you lack “change” in arbeitssicherheit.");
    expect(h.how).toContain("Afterwards you can confirm here.");
    expect(h.lacks).toContain("“change” in arbeitssicherheit");
  });

  // Both halves: what Lukas Meier lacks, and who has it instead.
  it("no role in the other bundle (Lukas Meier): both roles there, and the groups that have them", () => {
    const h = contradictionHint(
      { ...edge, dir: "out", file: "brandschutz/fluchtwege.md", title: "Länge der Fluchtwege" },
      rights("projekte/rietli", true, true, { m: ["team-rietli"], c: ["team-rietli"] }),
      rights("brandschutz", false, false, {
        m: ["sicherheit"],
        c: ["sicherheit", "geschaeftsleitung"],
      }),
      de,
    );
    expect(h.how).toContain("dir fehlt «ändern» und «bestätigen» in brandschutz.");
    expect(h.how).toContain(
      "Beide Rollen haben in projekte/rietli: team-rietli; in brandschutz: sicherheit.",
    );
    // geschaeftsleitung only confirms in brandschutz: not named.
    expect(h.how).not.toContain("geschaeftsleitung");
    expect(h.lacks).toContain("Beide Rollen haben");
  });

  it("says nothing about groups when the roles are unknown", () => {
    const h = contradictionHint(
      edge,
      rights("arbeitssicherheit", false, true),
      rights("geschaeftsleitung", true, true),
      t,
    );
    expect(h.how).not.toContain("Both roles are held");
  });

  it("an end whose other side is not readable has no such note (BlockedHiddenNote says it)", () => {
    expect(contradictionEdge([{ ...edge, title: "", file: "" }])).toBeUndefined();
    expect(contradictionEdge([{ ...edge, role: "exception" }])).toBeUndefined();
    expect(contradictionEdge([edge])).toBe(edge);
  });
});

describe("the line «Waiting for review» at the top of the note", () => {
  const sections = [
    { id: "a", title: "Ausgänge der Sporthalle" },
    { id: "b", title: "Fluchtweglänge im 2. UG" },
  ];

  it("only blocked sections wait: names the section, no hint by role", () => {
    const s = blockedSummary(sections, new Set(["b"]), new Set(["b"]), de);
    expect(s.line).toBe(
      "«Fluchtweglänge im 2. UG» lässt sich erst nach dem Auflösen eines Widerspruchs bestätigen; was dafür nötig ist, steht beim Abschnitt.",
    );
    expect(s.othersWait).toBe(false);
  });

  // Both halves: the blocked one is named, and the hint by role stays for
  // the one that can be confirmed (the case the demo showed, 2026-11-25).
  it("a blocked and a confirmable section wait: both", () => {
    const s = blockedSummary(sections, new Set(["a", "b"]), new Set(["b"]), t);
    expect(s.line).toContain("“Fluchtweglänge im 2. UG” can be confirmed only once");
    expect(s.othersWait).toBe(true);
  });

  it("several blocked: counted, not listed", () => {
    const s = blockedSummary(sections, new Set(["a", "b"]), new Set(["a", "b"]), t);
    expect(s.line).toContain("2 sections can be confirmed only once");
    expect(s.othersWait).toBe(false);
  });

  it("no contradiction: nothing said, the hint by role as before", () => {
    const s = blockedSummary(sections, new Set(["a"]), new Set(), t);
    expect(s.line).toBeNull();
    expect(s.othersWait).toBe(true);
  });
});
