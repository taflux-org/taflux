import { describe, it, expect } from "vitest";
import { exportBundleForSpace, type SourceNote } from "../src/space-export.js";
import type { TrustSpace } from "../src/trust-spaces.js";

/**
 * The bundle export per trust space.
 *
 * The claim is stronger than everything before it: not "the open index does not
 * find it" but "the open tree never held it". Everything here is in service of
 * that one sentence, so the tests are written to attack it rather than to
 * confirm the happy path.
 */

const CLOUD: TrustSpace = { name: "cloud", max_classification: "internal" };
const LOCAL: TrustSpace = { name: "local", max_classification: "secret" };

const SECRET_TEXT = "zwoelf Monate Kuendigungsfrist fuer Frau Berger";

const MD = `---
type: guideline
title: Kündigungsfristen
okf_version: "0.2"
---

## Standardfrist {#sec-c10001}

Die ordentliche Frist betraegt drei Monate zum Quartalsende.

## Sondervereinbarung {#sec-c10002}

${SECRET_TEXT}
`;

const META = `sections:
  - section: sec-c10001
    classification: internal
    classification_confirmed_at: 2026-05-01T09:00:00Z
    status: current
    trust: confirmed
    relations:
      - rel: supersedes
        target: sec-c10002
        origin: human
  - section: sec-c10002
    classification: secret
    classification_confirmed_at: 2026-05-01T09:00:00Z
    status: current
    trust: confirmed
`;

const note = (over: Partial<SourceNote> = {}): SourceNote => ({
  file: "internal/guidelines/kuendigung.md",
  markdown: MD,
  sidecar: META,
  ...over,
});

describe("the exported tree never held the closed content", () => {
  it("removes the secret section's prose from the markdown", () => {
    const r = exportBundleForSpace([note()], CLOUD);
    const md = r.notes[0]!.markdown;
    expect(md).not.toContain(SECRET_TEXT);
    expect(md).not.toContain("sec-c10002");
    expect(md).not.toContain("Sondervereinbarung");
    // …and keeps what is admitted, or the export would be useless.
    expect(md).toContain("drei Monate zum Quartalsende");
    expect(md).toContain("sec-c10001");
    expect(r.removedSections).toBe(1);
  });

  it("removes the section's state from the sidecar", () => {
    const r = exportBundleForSpace([note()], CLOUD);
    const side = r.notes[0]!.sidecar!;
    expect(side).not.toContain("sec-c10002");
    expect(side).toContain("sec-c10001");
    // Even the classification is gone: "there exists a secret section here" is
    // itself the thing being withheld.
    expect(side).not.toContain("secret");
  });

  it("drops a relation that points at a removed section", () => {
    // The subtle one. The prose is gone and, without this, `sec-c10001` would
    // still carry `supersedes: sec-c10002` — handing over the id of a section
    // the reader may not know exists. Ids are L3.
    const r = exportBundleForSpace([note()], CLOUD);
    expect(r.notes[0]!.sidecar).not.toContain("supersedes");
    expect(r.removedRelations).toBe(1);
    expect(r.warnings.join(" ")).toMatch(/dropped 1 relation/);
  });

  it("drops a cross-file relation too", () => {
    // Targets may be `path.md#sec-x`. A per-note pass would never see that the
    // target was removed in a different file.
    const other: SourceNote = {
      file: "internal/guidelines/other.md",
      markdown: `---\ntype: guideline\ntitle: O\n---\n\n## A {#sec-d00001}\n\nText.\n`,
      sidecar: `sections:
  - section: sec-d00001
    classification: internal
    classification_confirmed_at: 2026-05-01T09:00:00Z
    status: current
    trust: confirmed
    relations:
      - rel: refines
        target: internal/guidelines/kuendigung.md#sec-c10002
        origin: human
`,
    };
    const r = exportBundleForSpace([note(), other], CLOUD);
    const exported = r.notes.find((n) => n.file.endsWith("other.md"))!;
    expect(exported.sidecar).not.toContain("sec-c10002");
    expect(exported.sidecar).not.toContain("refines");
  });

  it("omits a note entirely when nothing survives", () => {
    // An empty file with a familiar name is itself information:
    // "kuendigung-berger.md, 0 sections" says a great deal.
    const allSecret = note({
      file: "internal/personal/berger.md",
      markdown: `---\ntype: note\ntitle: B\n---\n\n## S {#sec-e00001}\n\n${SECRET_TEXT}\n`,
      sidecar: `sections:
  - section: sec-e00001
    classification: secret
    classification_confirmed_at: 2026-05-01T09:00:00Z
    status: current
    trust: confirmed
`,
    });
    const r = exportBundleForSpace([allSecret], CLOUD);
    expect(r.notes).toHaveLength(0);
    expect(r.omittedNotes).toEqual([
      { file: "internal/personal/berger.md", reason: 'no section admitted by space "cloud"' },
    ]);
  });

  it("removes an ungoverned section rather than letting it travel", () => {
    // The dangerous direction. A heading the sidecar says nothing about was
    // never offered to `spaceAdmits`, so it was never refused — it would go by
    // default. Refuse to guess.
    const ungoverned = note({
      markdown: `${MD}\n## Nachtrag {#sec-c10003}\n\nUngoverned prose.\n`,
    });
    const r = exportBundleForSpace([ungoverned], CLOUD);
    expect(r.notes[0]!.markdown).not.toContain("Ungoverned prose");
    expect(r.warnings.join(" ")).toMatch(/no sidecar entry/);
  });

  it("refuses an unconfirmed classification, like the index does", () => {
    // Not a special case in this module: it asks `spaceAdmits`, the same
    // predicate the index builder uses. A second implementation here would be a
    // second thing to keep in step.
    const unconfirmed = note({
      sidecar: `sections:
  - section: sec-c10001
    classification: internal
    status: current
    trust: confirmed
`,
    });
    const r = exportBundleForSpace([unconfirmed], CLOUD);
    expect(r.notes).toHaveLength(0);
  });
});

describe("the closed space gets everything", () => {
  it("changes nothing when the space admits it all", () => {
    const r = exportBundleForSpace([note()], LOCAL);
    expect(r.removedSections).toBe(0);
    expect(r.removedRelations).toBe(0);
    expect(r.notes[0]!.markdown).toContain(SECRET_TEXT);
    expect(r.notes[0]!.sidecar).toContain("supersedes");
  });
});

describe("the exhaustive check — no admitted string survives that should not", () => {
  it("finds the secret text nowhere in the whole result", () => {
    // Written as a sweep over the SERIALISED result rather than as field
    // assertions, because the failure this guards against is a field nobody
    // thought of: a new sidecar key, a summary, a cached body. Anything that
    // carries the text forward fails here even if no other test knows it exists.
    const r = exportBundleForSpace([note()], CLOUD);
    const blob = JSON.stringify(r.notes);
    for (const needle of [SECRET_TEXT, "sec-c10002", "Sondervereinbarung"]) {
      expect(blob).not.toContain(needle);
    }
  });

  it("carries previous_body only for sections that are admitted", () => {
    // `previous_body` is the pre-edit text of its own section, so it travels
    // with an admitted one — and must vanish with a removed one. Named here
    // because "an old copy of the body" is exactly the field a filtering pass
    // overlooks.
    const withPrev = note({
      sidecar: META.replace(
        "  - section: sec-c10002",
        "    previous_body: harmless earlier text\n  - section: sec-c10002",
      ).replace(
        "    trust: confirmed\n$",
        "    trust: confirmed\n    previous_body: OLD SECRET BODY\n",
      ) + "    previous_body: OLD SECRET BODY\n",
    });
    const r = exportBundleForSpace([withPrev], CLOUD);
    const blob = JSON.stringify(r.notes);
    expect(blob).not.toContain("OLD SECRET BODY");
    expect(blob).toContain("harmless earlier text");
  });
});
