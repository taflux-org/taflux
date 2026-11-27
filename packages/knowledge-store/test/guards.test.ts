import { describe, it, expect } from "vitest";

import {
  assertCreateInvariants,
  assertNoForbiddenAgentTransition,
  assertSupersededRefExists,
  parseDocument,
  replaceSectionBody,
  serializeDocument,
  noteStateOf,
  bodyHash,
  WriteRuleError,
  ReferenceError_,
} from "../src/index.js";
import type { SectionState } from "../src/index.js";

const baseCreate: SectionState = {
  id: "sec-000001",
  classification: "internal",
  validity: "current",
  tier: "binding",
  curation: "human_only",
};

describe("§9.3 write rules (safety)", () => {
  // Was: "create forces trust: unconfirmed; confirmed and blocked are
  // rejected". Trust is derived from `verified` now (docs/entwurf/okf-nativ.md E6),
  // so "born confirmed" means "born with a verified entry" or "born with a
  // settled level"; both are refused.
  it("W-create-trust: nothing is born confirmed (no verified, no level stamp)", () => {
    expect(() => assertCreateInvariants(baseCreate)).not.toThrow();
    expect(() =>
      assertCreateInvariants({
        ...baseCreate,
        verified: [
          { by: "human:eva", at: "2026-09-12T10:00:00Z", hash: bodyHash("x") },
        ],
      }),
    ).toThrow(WriteRuleError);
    expect(() =>
      assertCreateInvariants({
        ...baseCreate,
        classification_confirmed_at: "2026-09-12T10:00:00Z",
      }),
    ).toThrow(WriteRuleError);
  });

  it("W-create-curation: create forces human_only", () => {
    expect(() =>
      assertCreateInvariants({ ...baseCreate, curation: "ai_curated" }),
    ).toThrow(WriteRuleError);
    expect(() =>
      assertCreateInvariants({ ...baseCreate, curation: "human_on_doubt" }),
    ).toThrow(WriteRuleError);
  });

  it("W-retention-guard: retention rejected when status current", () => {
    expect(() =>
      assertCreateInvariants({ ...baseCreate, retention: "lesson" }),
    ).toThrow(WriteRuleError);
  });

  it("W-retention-guard: superseded without superseded_by is rejected", () => {
    expect(() =>
      assertCreateInvariants({
        ...baseCreate,
        validity: "superseded",
        retention: "history",
      }),
    ).toThrow(WriteRuleError);
  });

  it("W-no-lower-classification: lowering rejected, raising allowed", () => {
    const prev: SectionState = {
      ...baseCreate,
      classification: "confidential",
    };
    // lower confidential -> internal : rejected
    expect(() =>
      assertNoForbiddenAgentTransition(prev, {
        ...prev,
        classification: "internal",
      }),
    ).toThrow(WriteRuleError);
    // lower below file default too (secret -> public)
    expect(() =>
      assertNoForbiddenAgentTransition(
        { ...baseCreate, classification: "secret" },
        { ...baseCreate, classification: "public" },
      ),
    ).toThrow(WriteRuleError);
    // raise internal -> confidential : allowed
    expect(() =>
      assertNoForbiddenAgentTransition(
        { ...baseCreate, classification: "internal" },
        { ...baseCreate, classification: "confidential" },
      ),
    ).not.toThrow();
  });

  // Was: "agent may never move trust to confirmed". The equivalent act is
  // adding a verified entry.
  it("W-no-confirm-transition: agent may never add a verified entry", () => {
    const prev: SectionState = { ...baseCreate };
    expect(() =>
      assertNoForbiddenAgentTransition(prev, {
        ...prev,
        verified: [
          { by: "human:eva", at: "2026-09-12T10:00:00Z", hash: bodyHash("x") },
        ],
      }),
    ).toThrow(WriteRuleError);
  });

  it("agent may not reinterpret current -> superseded/retired", () => {
    const prev: SectionState = { ...baseCreate, validity: "current" };
    expect(() =>
      assertNoForbiddenAgentTransition(prev, {
        ...prev,
        validity: "superseded",
        superseded_by: "sec-000002",
      }),
    ).toThrow(WriteRuleError);
    expect(() =>
      assertNoForbiddenAgentTransition(prev, { ...prev, validity: "retired" }),
    ).toThrow(WriteRuleError);
  });

  it("W-superseded-ref-exists: superseded_by must point at a real section", () => {
    const doc = parseDocument(`---
type: guideline
---

## A {#sec-aaa111}

body a

## B {#sec-bbb222}

body b
`);
    // valid: points at an existing id
    expect(() =>
      assertSupersededRefExists(doc, {
        id: "sec-bbb222",
        validity: "superseded",
        superseded_by: "sec-aaa111",
        curation: "human_only",
        tier: "binding",
        classification: "internal",
      }),
    ).not.toThrow();
    // invalid: dangling ref
    expect(() =>
      assertSupersededRefExists(doc, {
        id: "sec-bbb222",
        validity: "superseded",
        superseded_by: "sec-zzz999",
        curation: "human_only",
        tier: "binding",
        classification: "internal",
      }),
    ).toThrow(ReferenceError_);
  });

  it("W-write-body-only: replaceSectionBody changes only the body", () => {
    // The write_section contract at the library level: a body replace leaves
    // the state line untouched — including `verified`, whose old hash then no
    // longer matches (the confirmation stops counting by itself).
    const md = `---
type: guideline
taflux:
  profile: taflux-okf/1
  classification: internal
  sections:
    - { id: sec-b1e8d4, validity: current, tier: binding, classification: internal, curation: human_only }
---

## Timeout {#sec-b1e8d4}

The client timeout is 30 seconds.
`;
    const doc = parseDocument(md);
    const before = noteStateOf(doc);
    const edited = replaceSectionBody(
      doc,
      "sec-b1e8d4",
      "The client timeout is 60 seconds.",
    );
    const out = serializeDocument(edited);
    expect(out).toContain("60 seconds");
    expect(out).not.toContain("30 seconds");
    expect(noteStateOf(edited)).toEqual(before);
  });
});
