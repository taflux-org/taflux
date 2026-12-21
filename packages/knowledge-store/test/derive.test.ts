import { describe, expect, it } from "vitest";

import {
  addInterval,
  appendProcessVerification,
  bodyHash,
  confirmSection,
  deriveSection,
  foldNote,
  generatedFor,
  type NoteState,
  noteStateOf,
  parseVocabulary,
  removeSection,
  reopenSection,
  replaceSectionBody,
  type SectionState,
  sectionAdmittedTo,
  selectDue,
  type TrustSpace,
  trustAdmitsCloud,
} from "../src/index.js";
import { humanOk, noteDoc, processOk, sec } from "./helpers.js";

/**
 * Derivations (ADR 0068, point 15). Replaces the former aggregate tests: the
 * fold is the same idea (an OKF consumer may infer less trust than
 * warranted, never more), now computed from `verified` instead of a stored
 * `trust`.
 */

const BODIES = ["Eins.", "Zwei.", "Drei.", "Vier.", "Fünf."];
const ids = ["sec-aaaaa1", "sec-aaaaa2", "sec-aaaaa3", "sec-aaaaa4", "sec-aaaaa5"];
const body = BODIES.map((b, i) => `## T${i} {#${ids[i]}}\n\n${b}`).join("\n\n");

function confirmedAll(n = 5, at = "2026-09-12T10:00:00Z"): SectionState[] {
  return ids.slice(0, n).map((id, i) => sec({ id, verified: [humanOk(BODIES[i]!, at)] }));
}

const CLOUD: TrustSpace = { name: "cloud", max_classification: "internal" };

describe("§3.2 per section", () => {
  it("bestätigt: a human entry for this text, newer than reopened", () => {
    const d = deriveSection(sec({ id: "sec-a", verified: [humanOk("t")] }), "t");
    expect(d.trust).toBe("confirmed");
    expect(d.okf).toBe("human-reviewed");
    expect(d.last_reviewed).toBe("2026-09-12T10:00:00Z");
  });

  it("bestätigt, nicht diese Fassung: only an older text was confirmed", () => {
    const d = deriveSection(sec({ id: "sec-a", verified: [humanOk("alt")] }), "neu");
    expect(d.trust).toBe("confirmed_other_text");
    expect(d.okf).toBe("unverified");
    // The last sighting still counts as last_reviewed.
    expect(d.last_reviewed).toBe("2026-09-12T10:00:00Z");
  });

  it("machine-confirmed: only process entries for this text", () => {
    const d = deriveSection(sec({ id: "sec-a", verified: [processOk("t")] }), "t");
    expect(d.trust).toBe("unconfirmed");
    expect(d.okf).toBe("machine-confirmed");
  });

  it("stale_after: latest valid entry plus the interval", () => {
    const d = deriveSection(sec({ id: "sec-a", verified: [humanOk("t", "2026-09-12T10:00:00Z")] }), "t", "3M");
    expect(d.stale_after).toBe("2026-12-12T10:00:00Z");
  });
});

describe("cloud eligibility (§3.2, fail-closed)", () => {
  const level = { classification_confirmed_at: "2026-09-12T10:00:00Z" };

  it("needs a settled level AND a human who saw exactly this text", () => {
    const s = sec({ id: "sec-a", ...level, verified: [humanOk("t")] });
    expect(trustAdmitsCloud(s, deriveSection(s, "t"))).toBe(true);
    expect(sectionAdmittedTo(CLOUD, s, deriveSection(s, "t"))).toBe(true);
  });

  // Two halves together (docs/arbeitsweise.md#tfx-277dd97): the record
  // stays untouched AND the
  // section leaves the cloud index — by itself, because B changes.
  it("a machine rewrite leaves the record alone and takes the section out of the cloud", () => {
    const s = sec({ id: "sec-a", ...level, verified: [humanOk("t")] });
    const before = JSON.stringify(s);
    const d = deriveSection(s, "t, rewritten by an agent");
    expect(JSON.stringify(s)).toBe(before);
    expect(trustAdmitsCloud(s, d)).toBe(false);
    expect(sectionAdmittedTo(CLOUD, s, d)).toBe(false);
  });

  it("a level stamp without a content confirmation is not enough", () => {
    const s = sec({ id: "sec-a", ...level });
    expect(sectionAdmittedTo(CLOUD, s, deriveSection(s, "t"))).toBe(false);
  });

  it("a machine-confirmed section without any human entry is not enough", () => {
    const s = sec({ id: "sec-a", ...level, verified: [processOk("t")] });
    expect(sectionAdmittedTo(CLOUD, s, deriveSection(s, "t"))).toBe(false);
  });

  it("the local full index is not filtered by trust", () => {
    const s = sec({ id: "sec-a" });
    expect(sectionAdmittedTo(undefined, s, deriveSection(s, "t"))).toBe(true);
    expect(sectionAdmittedTo({ name: "local", max_classification: "secret" }, s, deriveSection(s, "t"))).toBe(true);
  });

  it("a quarantined section is in no index at all", () => {
    const s = sec({
      id: "sec-a",
      quarantine: { by: "c", at: "2026-01-01T00:00:00Z", token: "t" },
    });
    expect(sectionAdmittedTo(undefined, s, deriveSection(s, "t"))).toBe(false);
  });
});

describe("§3.3 the fold", () => {
  it("status: stable when every live section is human-reviewed", () => {
    const doc = noteDoc({ body, note: { sections: confirmedAll() } });
    expect(foldNote(doc, noteStateOf(doc)).status).toBe("stable");
  });

  // Pflichtfall 5
  it("one unconfirmed section under four confirmed: draft, and no `verified`", () => {
    const sections = confirmedAll();
    sections[2] = sec({ id: ids[2]! });
    const doc = noteDoc({ body, note: { sections } });
    const fold = foldNote(doc, noteStateOf(doc));
    expect(fold.status).toBe("draft");
    expect(fold.verified).toBeUndefined();
  });

  // Pflichtfall 6
  it("one machine-confirmed section among human-reviewed ones: `verified` holds ONLY process entries", () => {
    const sections = confirmedAll();
    sections[1] = sec({ id: ids[1]!, verified: [processOk(BODIES[1]!)] });
    sections[3] = sec({
      id: ids[3]!,
      verified: [humanOk(BODIES[3]!), processOk(BODIES[3]!, "2026-09-14T02:00:00Z")],
    });
    const doc = noteDoc({ body, note: { sections } });
    const fold = foldNote(doc, noteStateOf(doc));
    // Only the process entry, though section 3 also carries a human one. Its
    // time is the actor's LATEST valid one (ADR 0095; was the oldest,
    // 2026-09-13).
    expect(fold.verified).toEqual([{ by: "process:nightly", at: "2026-09-14T02:00:00Z" }]);
    expect(fold.status).toBe("draft");
  });

  // ADR 0095: was «with the OLDEST valid at». An OKF v0.3 reader counts
  // only entries not older than `generated.at`; with the oldest, a file
  // whose every section a person confirmed read as unverified as soon as
  // one section was changed and confirmed again.
  it("human-reviewed file: one entry per human actor with the LATEST valid at, plus process actors", () => {
    const sections = confirmedAll(5, "2026-09-12T10:00:00Z");
    sections[0] = sec({
      id: ids[0]!,
      verified: [humanOk(BODIES[0]!, "2026-08-01T00:00:00Z")],
    });
    sections[4] = sec({
      id: ids[4]!,
      verified: [humanOk(BODIES[4]!, "2026-09-20T00:00:00Z", "human:max"), processOk(BODIES[4]!)],
    });
    const doc = noteDoc({ body, note: { sections } });
    expect(foldNote(doc, noteStateOf(doc)).verified).toEqual([
      { by: "human:eva", at: "2026-09-12T10:00:00Z" },
      { by: "human:max", at: "2026-09-20T00:00:00Z" },
      { by: "process:nightly", at: "2026-09-13T02:00:00Z" },
    ]);
  });

  it("status: deprecated when every live section is superseded; retired ones do not count", () => {
    const sections = confirmedAll(3).map((s, i) =>
      i === 0
        ? { ...s, validity: "retired" as const, retention: "lesson" as const }
        : { ...s, validity: "superseded" as const, superseded_by: ids[0]! },
    );
    const doc = noteDoc({
      body: body.split("\n\n## T3")[0]!,
      note: { sections },
    });
    expect(foldNote(doc, noteStateOf(doc)).status).toBe("deprecated");
  });

  it("stale_after: the earliest over the sections, from each section's interval", () => {
    const sections = confirmedAll(2);
    sections[0] = { ...sections[0]!, review_interval: "1M" };
    sections[1] = { ...sections[1]!, review_interval: "1Y" };
    const doc = noteDoc({
      body: body.split("\n\n## T2")[0]!,
      note: { sections },
    });
    expect(foldNote(doc, noteStateOf(doc)).stale_after).toBe("2026-10-12T10:00:00Z");
  });

  it("stale_after falls back to the defaults, then to the type", () => {
    const vocab = parseVocabulary(
      "---\ntype: schema\nvocabulary:\n  types:\n    - { type: guideline, default_review_interval: 6M }\n  tags: []\n  relations: []\n---\n",
    );
    const one = { sections: confirmedAll(1) };
    const doc1 = noteDoc({
      body: body.split("\n\n## T1")[0]!,
      note: one,
      vocab,
    });
    expect(foldNote(doc1, noteStateOf(doc1), vocab).stale_after).toBe("2027-03-12T10:00:00Z");
    const withDefault: NoteState = {
      ...one,
      defaults: { review_interval: "2W" },
    };
    const doc2 = noteDoc({
      body: body.split("\n\n## T1")[0]!,
      note: withDefault,
      vocab,
    });
    expect(foldNote(doc2, noteStateOf(doc2), vocab).stale_after).toBe("2026-09-26T10:00:00Z");
  });

  it("taflux.classification: the highest level, retired text and pending raises included", () => {
    const sections = confirmedAll(3);
    sections[0] = { ...sections[0]!, classification: "public" };
    sections[1] = {
      ...sections[1]!,
      validity: "retired",
      retention: "lesson",
      classification: "confidential",
    };
    const doc = noteDoc({
      body: body.split("\n\n## T3")[0]!,
      note: { sections },
    });
    expect(foldNote(doc, noteStateOf(doc)).classification).toBe("confidential");
    sections[2] = {
      ...sections[2]!,
      proposed_changes: [
        {
          key: "classification",
          from: "internal",
          to: "secret",
          at: "2026-01-01T00:00:00Z",
        },
      ],
    };
    const doc2 = noteDoc({
      body: body.split("\n\n## T3")[0]!,
      note: { sections },
    });
    expect(foldNote(doc2, noteStateOf(doc2)).classification).toBe("secret");
  });
});

describe("the write paths and the derivations together", () => {
  // Pflichtfall 3 (library half; the MCP half is in mcp-server)
  it("rewriting a confirmed section: other text, file draft, file `verified` gone", () => {
    const doc = noteDoc({ body, note: { sections: confirmedAll() } });
    const before = foldNote(doc, noteStateOf(doc));
    expect(before.verified).toBeDefined();
    const edited = replaceSectionBody(doc, ids[0]!, "Eins, neu.");
    const note = noteStateOf(edited);
    expect(deriveSection(note.sections[0]!, "Eins, neu.").trust).toBe("confirmed_other_text");
    const after = foldNote(edited, note);
    expect(after.status).toBe("draft");
    expect(after.verified).toBeUndefined();
  });

  it("a confirmation in the same second as the reopening still counts", () => {
    // Found by the M4 move test: a new edge reopened the section and the
    // human confirmed it within the same second. Stamps are to the second and
    // §3.2 needs h.at > reopened.at, so the section stayed reopened. The
    // confirmation is stamped at least one second after the reopening.
    const note: NoteState = {
      sections: [
        sec({
          id: "sec-000001",
          reopened: { at: "2026-09-12T10:00:00Z", reason: "edge" },
        }),
      ],
    };
    const next = confirmSection(note, "sec-000001", "human", {
      by: "human:eva",
      at: "2026-09-12T10:00:00Z",
      body: "Eins.",
      seenClassification: "internal",
    });
    const s = next.sections[0]!;
    expect(s.verified![0]!.at).toBe("2026-09-12T10:00:01Z");
    expect(s.classification_confirmed_at).toBe("2026-09-12T10:00:01Z");
    expect(deriveSection(s, "Eins.").trust).toBe("confirmed");
  });

  it("a reopening in the second of a confirmation stamped ahead still counts", () => {
    // Found by the edge-note test under load: a new edge reopened both ends,
    // both were confirmed in the same second (stamped 1 s ahead, see above),
    // and a note change with «review again» followed in that second. Its
    // reopening was not later than the confirmation and was ignored.
    const note: NoteState = {
      sections: [
        sec({
          id: "sec-000001",
          verified: [humanOk("Eins.", "2026-09-12T10:00:01Z")],
        }),
      ],
    };
    const { note: next, reopened } = reopenSection(note, "sec-000001", {
      at: "2026-09-12T10:00:00Z",
      reason: "edge",
      body: "Eins.",
    });
    expect(reopened).toBe(true);
    const s = next.sections[0]!;
    expect(s.reopened!.at).toBe("2026-09-12T10:00:02Z");
    expect(deriveSection(s, "Eins.").trust).toBe("unconfirmed");
  });

  // Pflichtfall 4
  it("confirming it again: a new entry with the current hash, file stable again", () => {
    const doc = replaceSectionBody(noteDoc({ body, note: { sections: confirmedAll() } }), ids[0]!, "Eins, neu.");
    const next = confirmSection(noteStateOf(doc), ids[0]!, "human", {
      by: "human:eva",
      at: "2026-10-01T00:00:00Z",
      body: "Eins, neu.",
    });
    const entries = next.sections[0]!.verified!;
    expect(entries).toHaveLength(2);
    expect(entries[1]!.hash).toBe(bodyHash("Eins, neu."));
    expect(foldNote(doc, next).status).toBe("stable");
  });

  // Pflichtfall 7 (library half)
  it("reopened by the cycle: unconfirmed despite a valid hash; only `cap` are reopened", () => {
    const sections = confirmedAll(5, "2026-01-01T00:00:00Z").map((s) => ({
      ...s,
      review_interval: "1M",
    }));
    const doc = noteDoc({ body, note: { sections } });
    const { due, selected } = selectDue([{ file: "a.md", doc, note: noteStateOf(doc) }], "2026-03-01T00:00:00Z", 2);
    expect(due).toHaveLength(5);
    expect(selected).toHaveLength(2);
    let note = noteStateOf(doc);
    for (const d of selected) {
      note = reopenSection(note, d.id, {
        at: "2026-03-01T00:00:00Z",
        reason: "interval",
        body: BODIES[ids.indexOf(d.id)]!,
      }).note;
    }
    const trusts = note.sections.map((s, i) => deriveSection(s, BODIES[i]!).trust);
    expect(trusts.filter((t) => t === "unconfirmed")).toHaveLength(2);
    expect(trusts.filter((t) => t === "confirmed")).toHaveLength(3);
    // The ones not selected stay confirmed and export a past stale_after.
    expect(foldNote(doc, noteStateOf(doc)).stale_after! < "2026-03-01T00:00:00Z").toBe(true);
  });

  // ADR 0023, point 3: `cap`
  // bounds the OPEN cycle backlog per bundle.
  it("the cycle tops up to the cap per bundle and pauses while its own reopenings wait", () => {
    const sections = confirmedAll(5, "2026-01-01T00:00:00Z").map((s) => ({
      ...s,
      review_interval: "1M",
    }));
    const doc = noteDoc({ body, note: { sections } });
    const first = selectDue([{ file: "a.md", doc, note: noteStateOf(doc) }], "2026-03-01T00:00:00Z", 2);
    expect(first.selected).toHaveLength(2);
    let note = noteStateOf(doc);
    for (const d of first.selected) {
      note = reopenSection(note, d.id, {
        at: "2026-03-01T00:00:00Z",
        reason: "interval",
        body: BODIES[ids.indexOf(d.id)]!,
      }).note;
    }
    // Next day, nobody reviewed: two are open, the cap is two — nothing more.
    const second = selectDue([{ file: "a.md", doc, note }], "2026-03-02T00:00:00Z", 2);
    expect(second.selected).toEqual([]);
    expect(second.bundles).toEqual([{ bundle: "", open: 2, due: 3, selected: 0 }]);
    // Someone confirms one again: the next run reopens exactly one.
    const back = first.selected[0]!;
    note = confirmSection(note, back.id, "human", {
      by: "human:eva",
      at: "2026-03-02T09:00:00Z",
      body: BODIES[ids.indexOf(back.id)]!,
    });
    const third = selectDue([{ file: "a.md", doc, note }], "2026-03-03T00:00:00Z", 2);
    expect(third.selected).toHaveLength(1);
  });

  it("one bundle's open backlog does not stop another bundle", () => {
    const sections = confirmedAll(5, "2026-01-01T00:00:00Z").map((s) => ({
      ...s,
      review_interval: "1M",
    }));
    const doc = noteDoc({ body, note: { sections } });
    let full = noteStateOf(doc);
    for (const id of ids.slice(0, 2)) {
      full = reopenSection(full, id, {
        at: "2026-03-01T00:00:00Z",
        reason: "interval",
        body: BODIES[ids.indexOf(id)]!,
      }).note;
    }
    const bundleOf = (f: string) => (f.startsWith("personal/") ? "personal" : "vorlagen");
    const r = selectDue(
      [
        { file: "personal/a.md", doc, note: full },
        { file: "vorlagen/a.md", doc, note: noteStateOf(doc) },
      ],
      "2026-03-02T00:00:00Z",
      2,
      undefined,
      bundleOf,
    );
    expect(r.selected.map((d) => d.file)).toEqual(["vorlagen/a.md", "vorlagen/a.md"]);
    expect(r.bundles).toEqual([
      { bundle: "personal", open: 2, due: 3, selected: 0 },
      { bundle: "vorlagen", open: 0, due: 5, selected: 2 },
    ]);
  });

  it("a section reopened for another reason does not count against the cap", () => {
    const sections = confirmedAll(5, "2026-01-01T00:00:00Z").map((s) => ({
      ...s,
      review_interval: "1M",
    }));
    const doc = noteDoc({ body, note: { sections } });
    const note = reopenSection(noteStateOf(doc), ids[0]!, {
      at: "2026-03-01T00:00:00Z",
      reason: "request",
      body: BODIES[0]!,
    }).note;
    const r = selectDue([{ file: "a.md", doc, note }], "2026-03-02T00:00:00Z", 2);
    expect(r.selected).toHaveLength(2);
    expect(r.bundles[0]!.open).toBe(0);
  });

  // Pflichtfall 8 (library half)
  it("renewal with process:taflux-renewal: tier stays human-reviewed, stale_after moves on", () => {
    const s = sec({
      id: "sec-a",
      review_interval: "3M",
      verified: [humanOk("t", "2026-01-01T00:00:00Z")],
    });
    const before = deriveSection(s, "t", "3M");
    const renewed = appendProcessVerification({ sections: [s] }, "sec-a", {
      by: "process:taflux-renewal",
      at: "2026-03-15T00:00:00Z",
      body: "t",
    }).sections[0]!;
    const after = deriveSection(renewed, "t", "3M");
    expect(after.okf).toBe("human-reviewed");
    expect(after.stale_after! > before.stale_after!).toBe(true);
    expect(after.stale_after).toBe("2026-06-15T00:00:00Z");
  });
});

describe("intervals become absolute instants", () => {
  it("adds months, days, weeks and years", () => {
    expect(addInterval("2026-01-31T00:00:00Z", "1D")).toBe("2026-02-01T00:00:00Z");
    expect(addInterval("2026-01-01T00:00:00Z", "2W")).toBe("2026-01-15T00:00:00Z");
    expect(addInterval("2026-01-15T00:00:00Z", "3M")).toBe("2026-04-15T00:00:00Z");
    expect(addInterval("2026-01-15T00:00:00Z", "1Y")).toBe("2027-01-15T00:00:00Z");
  });

  it("returns null for something it cannot read, rather than guessing", () => {
    expect(addInterval("2026-01-01T00:00:00Z", "soon")).toBeNull();
    expect(addInterval("not a date", "3M")).toBeNull();
  });
});

// ADR 0095. Both sides of the rule in one place: what is content moves
// `generated`, what is not keeps it.
describe("generated changes only with the content (ADR 0095)", () => {
  const G0 = { by: "human:eva", at: "2026-09-01T00:00:00Z" };
  const NOW = { by: "taflux-agent/mcp", at: "2026-10-01T00:00:00Z" };
  const linked = `${body}\n\nSiehe [Drei](/a.md#${ids[2]}).`;
  const before = noteDoc({ body: linked, note: { sections: confirmedAll() }, generated: G0 });

  it("keeps it for a write that changes no text: a confirmation, a classification", () => {
    const sections = confirmedAll().map((s, i) => (i === 0 ? { ...s, classification: "confidential" as const } : s));
    const after = noteDoc({ body: linked, note: { sections }, generated: G0 });
    expect(generatedFor(before, after, NOW)).toEqual(G0);
  });

  it("keeps it when only the address of a link to a section changed (a repair, OKF v0.3 §5.2)", () => {
    const after = noteDoc({
      body: linked.replace(`/a.md#${ids[2]}`, `/b/a.md#${ids[2]}`),
      note: { sections: confirmedAll() },
      generated: G0,
    });
    expect(generatedFor(before, after, NOW)).toEqual(G0);
  });

  it("moves it for a changed text, a removed section, a new title (E2)", () => {
    expect(generatedFor(before, replaceSectionBody(before, ids[1]!, "Zwei, geändert."), NOW)).toEqual(NOW);
    expect(generatedFor(before, removeSection(before, ids[4]!), NOW)).toEqual(NOW);
    const titled = noteDoc({ title: "Neu", body: linked, note: { sections: confirmedAll() }, generated: G0 });
    expect(generatedFor(before, titled, NOW)).toEqual(NOW);
  });

  it("a new file gets the write's own", () => {
    expect(generatedFor(null, before, NOW)).toEqual(NOW);
  });
});
