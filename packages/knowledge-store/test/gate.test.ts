import { describe, it, expect } from "vitest";
import {
  runCommitGate,
  assertOkfMinimum,
  assertDomainVocabulary,
  parseDocument,
  parseVocabulary,
  serializeDocument,
  noteStateOf,
  confirmSection,
  appendProcessVerification,
  withHeader,
  composeHeader,
  WriteRuleError,
  type NoteState,
} from "../src/index.js";
import { noteDoc, sec, humanOk, processOk } from "./helpers.js";

const VOCAB = parseVocabulary(
  `---\ntype: schema\nvocabulary:\n  types:\n    - type: guideline\n    - type: value\n  tags: [security]\n  relations:\n    - { term: betrifft, reverse: betrifft }\n---\n`,
);

describe("OKF minimum (G-okf-minimum)", () => {
  it("rejects a knowledge file without a type", () => {
    const doc = parseDocument(`---\ntitle: X\n---\n\n## A {#sec-a}\n`);
    expect(() => assertOkfMinimum("a.md", doc)).toThrow(WriteRuleError);
  });

  it("requires reserved types on _views/** and schema/**", () => {
    const wrongView = parseDocument(`---\ntype: guideline\n---\n`);
    expect(() => assertOkfMinimum("_views/by-type/x.md", wrongView)).toThrow();
    const view = parseDocument(`---\ntype: view\n---\n`);
    expect(() => assertOkfMinimum("_views/by-type/x.md", view)).not.toThrow();
    const schema = parseDocument(`---\ntype: schema\n---\n`);
    expect(() =>
      assertOkfMinimum("schema/vocabulary.md", schema),
    ).not.toThrow();
  });
});

describe("domain vocabulary (G-domain-vocab)", () => {
  it("rejects a type outside the vocabulary; skips reserved paths", () => {
    const bad = parseDocument(`---\ntype: made-up\n---\n`);
    expect(() => assertDomainVocabulary("k.md", bad, VOCAB)).toThrow();
    // reserved paths skipped entirely
    const view = parseDocument(`---\ntype: view\n---\n`);
    expect(() =>
      assertDomainVocabulary("_views/by-type/x.md", view, VOCAB),
    ).not.toThrow();
  });

  it("rejects a tag outside the vocabulary", () => {
    const bad = parseDocument(`---\ntype: guideline\ntags: [nope]\n---\n`);
    expect(() => assertDomainVocabulary("k.md", bad, VOCAB)).toThrow();
    const good = parseDocument(`---\ntype: guideline\ntags: [security]\n---\n`);
    expect(() => assertDomainVocabulary("k.md", good, VOCAB)).not.toThrow();
  });
});

// Was "full gate (G-aggregate-gate)": the frontmatter aggregate had to match
// the sidecar. The same statement now covers the whole header (§5 steps
// 4–7); Pflichtfall 2 lists the rejections.
describe("full gate (§5)", () => {
  const body = "## A {#sec-aaaaaa}\n\nbody";
  const note: NoteState = {
    sections: [sec({ id: "sec-aaaaaa", verified: [humanOk("body")] })],
  };
  const good = () => noteDoc({ body, note });
  const src = () => serializeDocument(good());
  const gate = (
    text: string,
    extra: Parameters<typeof runCommitGate>[3] = {},
  ) => runCommitGate("k.md", parseDocument(text), VOCAB, extra);

  it("passes a header the serialiser wrote", () => {
    expect(() => gate(src())).not.toThrow();
  });

  it("a person's review request names the person, and only a request does", () => {
    const reopened = (r: Record<string, unknown>) =>
      serializeDocument(
        noteDoc({
          body,
          note: {
            sections: [
              sec({
                id: "sec-aaaaaa",
                verified: [humanOk("body")],
                reopened: r as never,
              }),
            ],
          },
        }),
      );
    const at = "2026-11-09T10:00:00Z";
    const request = reopened({ at, reason: "request", by: "human:eva" });
    expect(request).toContain(
      "reopened: { at: 2026-11-09T10:00:00Z, reason: request, by: human:eva }",
    );
    expect(() => gate(request)).not.toThrow();
    expect(() => gate(reopened({ at, reason: "request" }))).toThrow(
      /reopened.by is set exactly when/,
    );
    expect(() =>
      gate(reopened({ at, reason: "interval", by: "human:eva" })),
    ).toThrow(/reopened.by is set exactly when/);
    expect(() =>
      gate(reopened({ at, reason: "request", by: "process:x" })),
    ).toThrow(/human: actor/);
  });

  it("Pflichtfall 2: rejects a multi-line section entry", () => {
    const multi = src().replace(
      /    - \{ id: sec-aaaaaa, (.*) \}\n/,
      (_m, rest: string) =>
        "    - id: sec-aaaaaa\n" +
        rest
          .split(/, (?![^[]*\])/)
          .map((kv: string) => `      ${kv}`)
          .join("\n") +
        "\n",
    );
    expect(multi).toContain("    - id: sec-aaaaaa\n");
    expect(() => gate(multi)).toThrow(/canonical form/);
  });

  it("Pflichtfall 2: rejects a heading without its line", () => {
    const missing = src() + "\n## B {#sec-bbbbbb}\n\nmore\n";
    expect(() => gate(missing)).toThrow(/heading \{#sec-bbbbbb\} has no line/);
  });

  it("Pflichtfall 2: rejects a line without its heading", () => {
    const orphan = src().replace("## A {#sec-aaaaaa}\n\nbody\n", "");
    expect(() => gate(orphan)).toThrow(/no heading carries that id/);
  });

  it("Pflichtfall 2: rejects any *.meta.yaml in the tree", () => {
    expect(() => gate(src(), { treeFiles: ["k.md", "k.meta.yaml"] })).toThrow(
      /sidecar files are not part of/,
    );
    // The reserved facts file is not a sidecar (§2.5).
    expect(() =>
      gate(src(), { treeFiles: ["k.md", "k.facts.yaml"] }),
    ).not.toThrow();
  });

  it("Pflichtfall 2: rejects `status: current` (the wrong value range)", () => {
    // A section line with the old axis name and an OKF status with a section
    // value: both are refused.
    const oldName = src().replace("validity: current", "status: current");
    expect(() => gate(oldName)).toThrow(WriteRuleError);
    const fileLevel = src().replace("status: stable", "status: current");
    expect(() => gate(fileLevel)).toThrow(/derived fields/);
  });

  it("Pflichtfall 2: rejects a file-level `verified` that differs from the recomputation", () => {
    const forged = src().replace(
      "verified:\n  - { by: human:eva, at: 2026-09-12T10:00:00Z }",
      "verified:\n  - { by: human:eva, at: 2026-01-01T00:00:00Z }",
    );
    expect(forged).not.toBe(src());
    expect(() => gate(forged)).toThrow(/derived fields .* verified/);
  });

  it("Pflichtfall 2: rejects a hand-added human entry (authorship)", () => {
    const before = noteStateOf(parseDocument(src()));
    const unconfirmed: NoteState = { sections: [sec({ id: "sec-aaaaaa" })] };
    const doc = noteDoc({ body, note: unconfirmed });
    const handEdited = noteDoc({ body, note }); // gains a human entry
    // Not a confirmation: refused, for a human editor save and for an agent.
    for (const actor of ["human", "agent"] as const) {
      expect(() =>
        runCommitGate("k.md", handEdited, VOCAB, {
          previous: noteStateOf(doc),
          authorship: { actor },
        }),
      ).toThrow(/outside a confirmation/);
    }
    // The confirmation path is allowed to add exactly that.
    expect(() =>
      runCommitGate("k.md", handEdited, VOCAB, {
        previous: noteStateOf(doc),
        authorship: { actor: "human", confirming: true },
      }),
    ).not.toThrow();
    expect(before.sections).toHaveLength(1);
  });

  // The second half of this test held «verified is append-only». That rule
  // is replaced by the fixed rule of ADR 0082; the protective side (a write
  // may not drop an entry the rule keeps) stays here, the full rule is
  // tested in «verified keeps exactly the entries the fixed rule selects».
  it("authorship: process entries only in an internal run; an entry the rule keeps cannot be dropped", () => {
    const base = noteStateOf(good());
    const withProcess = appendProcessVerification(base, "sec-aaaaaa", {
      by: "process:taflux-renewal",
      at: "2026-10-01T00:00:00Z",
      body: "body",
    });
    const doc = noteDoc({ body, note: withProcess });
    expect(() =>
      runCommitGate("k.md", doc, VOCAB, {
        previous: base,
        authorship: { actor: "human" },
      }),
    ).toThrow(/outside an internal run/);
    expect(() =>
      runCommitGate("k.md", doc, VOCAB, {
        previous: base,
        authorship: { actor: "agent", internalRun: true },
      }),
    ).not.toThrow();
    // Dropping an entry rewrites who vouched for what.
    const dropped = noteDoc({
      body,
      note: { sections: [sec({ id: "sec-aaaaaa" })] },
    });
    expect(() =>
      runCommitGate("k.md", dropped, VOCAB, {
        previous: base,
        authorship: { actor: "human" },
      }),
    ).toThrow(/loses a verified entry the fixed rule keeps/);
  });

  it("verified keeps exactly the entries the fixed rule selects (ADR 0082): the rule's drops pass, any other drop and any kept extra are refused", () => {
    // The example of ADR 0082. Seven human entries and two process entries,
    // all for the current text; Anna confirms again.
    const h = (by: string, at: string) => humanOk("body", `${at}T10:00:00Z`, `human:${by}`);
    const p = (at: string) => processOk("body", `${at}T02:00:00Z`);
    const history = [
      h("reto", "2021-03-01"),
      h("anna", "2022-05-10"),
      h("reto", "2023-01-15"),
      h("beat", "2023-06-20"),
      h("reto", "2024-01-22"),
      h("carla", "2024-09-02"),
      h("reto", "2025-01-20"),
      p("2025-02-01"),
      p("2025-08-01"),
    ];
    // A file written before ADR 0082: the list was never compacted.
    const start: NoteState = {
      sections: [sec({ id: "sec-aaaaaa", verified: history })],
    };
    const doc = parseDocument(`---\ntype: guideline\n---\n\n${body}\n`);
    const confirmed = confirmSection(start, "sec-aaaaaa", "human", {
      by: "human:anna",
      at: "2026-12-12T10:00:00Z",
      body: "body",
    });
    const header = composeHeader(doc, confirmed, VOCAB, {
      by: "human:anna",
      at: "2026-12-12T10:00:00Z",
    });
    const asConfirmation = { previous: start, authorship: { actor: "human" as const, confirming: true } };
    const ats = (list: readonly { by: string; at: string }[] | undefined) =>
      (list ?? []).map((v) => `${v.by} ${v.at.slice(0, 10)}`);

    // Useful side: the write path drops exactly anna 2022-05-10,
    // reto 2023-01-15 and process 2025-02-01, and the gate lets it pass.
    expect(ats(header.taflux!.sections[0]!.verified)).toEqual([
      "human:reto 2021-03-01",
      "human:beat 2023-06-20",
      "human:reto 2024-01-22",
      "human:carla 2024-09-02",
      "human:reto 2025-01-20",
      "process:nightly 2025-08-01",
      "human:anna 2026-12-12",
    ]);
    expect(() =>
      runCommitGate("k.md", withHeader(doc, header), VOCAB, asConfirmation),
    ).not.toThrow();

    const withList = (keep: (v: { by: string; at: string }) => boolean, extra = [] as typeof history) => {
      const line = header.taflux!.sections[0]!;
      return withHeader(doc, {
        ...header,
        taflux: {
          ...header.taflux!,
          sections: [{ ...line, verified: [...(line.verified ?? []).filter(keep), ...extra] }],
        },
      });
    };
    // Protective side 1: dropping an entry the rule keeps (reto 2024-01-22
    // is among the newest five) is refused.
    expect(() =>
      runCommitGate(
        "k.md",
        withList((v) => !(v.by === "human:reto" && v.at.startsWith("2024-01-22"))),
        VOCAB,
        asConfirmation,
      ),
    ).toThrow(/loses a verified entry the fixed rule keeps/);
    // Protective side 2: keeping an entry the rule drops is refused too; a
    // writer may not choose which part of the history stays visible.
    expect(() =>
      runCommitGate(
        "k.md",
        withList(() => true, [h("reto", "2023-01-15")]),
        VOCAB,
        asConfirmation,
      ),
    ).toThrow(/keeps a verified entry the fixed rule drops/);
    // A write that adds no entry, by an agent, compacts the old list too:
    // without Anna's new entry all seven human entries stay (each is the
    // newest of its person, among the newest five or the oldest); only the
    // older process entry drops. The rule, not the writer, removes it.
    const compactedOnly = composeHeader(doc, start, VOCAB, {
      by: "taflux-agent/mcp",
      at: "2026-12-12T11:00:00Z",
    });
    expect(ats(compactedOnly.taflux!.sections[0]!.verified)).toEqual(
      ats(history.filter((v) => !v.at.startsWith("2025-02-01"))),
    );
    expect(() =>
      runCommitGate("k.md", withHeader(doc, compactedOnly), VOCAB, {
        previous: start,
        authorship: { actor: "agent" },
      }),
    ).not.toThrow();
  });

  it("confirmSection's output passes the gate as a confirmation", () => {
    const start: NoteState = { sections: [sec({ id: "sec-aaaaaa" })] };
    const doc = noteDoc({ body, note: start });
    const confirmed = confirmSection(start, "sec-aaaaaa", "human", {
      by: "human:eva",
      at: "2026-10-01T00:00:00Z",
      body: "body",
      seenClassification: "internal",
    });
    const next = withHeader(
      doc,
      composeHeader(doc, confirmed, VOCAB, {
        by: "human:eva",
        at: "2026-10-01T00:00:00Z",
      }),
    );
    expect(() =>
      runCommitGate("k.md", next, VOCAB, {
        previous: start,
        authorship: { actor: "human", confirming: true },
      }),
    ).not.toThrow();
  });

  it("refuses an unknown edge type and a derived one stored by hand", () => {
    const withEdge = (type: string) =>
      noteDoc({
        body: body + "\n\n## B {#sec-bbbbbb}\n\nb",
        note: {
          sections: [
            sec({
              id: "sec-aaaaaa",
              edges: [{ type, to: "sec-bbbbbb", state: "confirmed" }],
            }),
            sec({ id: "sec-bbbbbb" }),
          ],
        },
      });
    expect(() =>
      runCommitGate("k.md", withEdge("betrifft"), VOCAB),
    ).not.toThrow();
    expect(() => runCommitGate("k.md", withEdge("erfunden"), VOCAB)).toThrow(
      /relation "erfunden"/,
    );
    expect(() => runCommitGate("k.md", withEdge("next"), VOCAB)).toThrow(
      /computed on read/,
    );
  });

  it("refuses taflux.omitted in the repository (it belongs to the export)", () => {
    const text = src().replace(
      "  classification: internal\n  sections:",
      "  classification: internal\n  omitted: { count: 1, reasons: [retired] }\n  sections:",
    );
    expect(() => gate(text)).toThrow(/written by the export only/);
  });
});
