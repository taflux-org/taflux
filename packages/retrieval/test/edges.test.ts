import { describe, it, expect } from "vitest";
import {
  parseDocument,
  noteStateOf,
  type NoteState,
  type ParsedDocument,
  type Ref,
} from "@taflux/knowledge-store";

import {
  HashingEmbedder,
  edgesForNote,
  entriesForNote,
} from "../src/index.js";
import type { PostgresVecIndex } from "../src/postgres-index.js";
import { pgIndex } from "./pg-index.js";

/**
 * The derived edge table: rebuilt from the tree, and a per-note refresh never
 * touches another note's edges.
 *
 * Before taflux-okf/1 the fixture was two sidecars: every edge stored, the
 * structural ones included, and a `mirror: true` copy at the far end. Now
 * the header stores only typed edges, once, at their owner (entwurf §2.5);
 * structure comes from the headings, and "who points here?" is the index's
 * job. The claims are the same.
 */

const NOTE = `---
title: Auth
type: guideline
taflux:
  profile: taflux-okf/1
  classification: internal
  sections:
    - { id: sec-a01f22, type: guideline, validity: current, tier: recommended, classification: internal, curation: human_only, edges: [{ type: see_also, to: "bnd_a1b2c3:sec-999999", state: proposed }] }
    - { id: sec-b1e8d4, type: guideline, validity: current, tier: recommended, classification: internal, curation: human_only }
---

## Overview {#sec-a01f22}

Text.

### Timeouts {#sec-b1e8d4}

More text.
`;

const OPS = `---
title: Ops
type: guideline
taflux:
  profile: taflux-okf/1
  classification: internal
  sections:
    - { id: sec-999999, validity: current, tier: recommended, classification: internal, curation: human_only, edges: [{ type: see_also, to: "bnd_a1b2c3:sec-a01f22", state: proposed, note: Der Betrieb braucht die Zeitlimits. }] }
---

## Runbook {#sec-999999}

Ops text.
`;

function makeIndex(): Promise<PostgresVecIndex> {
  return pgIndex({ embedder: new HashingEmbedder(64) });
}

/** Where each id lives, as the server's id index would answer. */
const locate = (ref: Ref): string | undefined =>
  ({
    "sec-999999": "ops.md",
    "sec-a01f22": "auth.md",
    "sec-b1e8d4": "auth.md",
  })[ref.sectionId];

function docs(): {
  auth: ParsedDocument;
  note: NoteState;
  ops: ParsedDocument;
  opsNote: NoteState;
} {
  const auth = parseDocument(NOTE);
  const ops = parseDocument(OPS);
  return { auth, note: noteStateOf(auth), ops, opsNote: noteStateOf(ops) };
}

function allEdges() {
  const { auth, note, ops, opsNote } = docs();
  return [
    ...edgesForNote("auth.md", auth, note, locate),
    ...edgesForNote("ops.md", ops, opsNote, locate),
  ];
}

describe("edgesForNote flattens the edges of a note", () => {
  it("emits the stored edge with its state, and the structure from the headings", () => {
    const { auth, note } = docs();
    const edges = edgesForNote("auth.md", auth, note, locate);
    // child + parent from the headings, see_also from the header.
    expect(edges.map((e) => e.rel).sort()).toEqual([
      "child",
      "parent",
      "see_also",
    ]);
    const seeAlso = edges.find((e) => e.rel === "see_also")!;
    expect(seeAlso).toMatchObject({
      src_file: "auth.md",
      src_id: "sec-a01f22",
      dst_file: "ops.md",
      dst_id: "sec-999999",
      origin: "stored",
      state: "proposed",
    });
    expect(edges.find((e) => e.rel === "child")!.origin).toBe("structure");
  });

  it("prefers the section's own type over the file frontmatter type", () => {
    const { auth, note } = docs();
    const entries = entriesForNote("auth.md", auth, note);
    expect(entries.every((e) => e.type === "guideline")).toBe(true);
    expect(entries.find((e) => e.section_id === "sec-b1e8d4")!.depth).toBe(3);
  });
});

describe("the edge table answers both directions", () => {
  it("resolves backlinks with the far title and state, and flags dangling ends", async () => {
    const index = await makeIndex();
    const { auth, note } = docs();
    await index.rebuild(entriesForNote("auth.md", auth, note));
    await index.upsertEdges(["auth.md", "ops.md"], allEdges());

    const inward = await index.backlinks("auth.md", "sec-a01f22");
    // The parent edge (from sec-b1e8d4) and the edge ops.md owns.
    expect(inward.map((e) => e.rel).sort()).toEqual(["parent", "see_also"]);
    expect(inward.find((e) => e.rel === "parent")).toMatchObject({
      file: "auth.md",
      section_id: "sec-b1e8d4",
      title: "Timeouts",
      trust: "unconfirmed",
      dangling: false,
    });
    // ops.md was never indexed as a document, so that far end is dangling.
    expect(inward.find((e) => e.rel === "see_also")!.dangling).toBe(true);
    // The note stands at the owner (ops.md); the far end learns it here.
    expect(inward.find((e) => e.rel === "see_also")!.note).toBe(
      "Der Betrieb braucht die Zeitlimits.",
    );
    expect(inward.find((e) => e.rel === "parent")!.note).toBeUndefined();

    const outward = await index.outlinks("auth.md", "sec-a01f22");
    expect(outward.map((e) => e.rel).sort()).toEqual(["child", "see_also"]);
    expect(outward.find((e) => e.rel === "see_also")!.state).toBe("proposed");
  });

  it("re-indexing one note leaves another note's edges alone", async () => {
    const index = await makeIndex();
    const { auth, note } = docs();
    await index.rebuild(entriesForNote("auth.md", auth, note));
    await index.upsertEdges(["auth.md", "ops.md"], allEdges());

    // auth.md drops every edge; ops.md is untouched and keeps its own.
    await index.upsertEdges(["auth.md"], []);
    expect(await index.outlinks("auth.md", "sec-a01f22")).toEqual([]);
    const stillThere = await index.outlinks("ops.md", "sec-999999");
    expect(stillThere).toHaveLength(1);
    expect(stillThere[0]!.rel).toBe("see_also");
  });

  it("a rebuild clears the table, so the index can always be thrown away", async () => {
    const index = await makeIndex();
    const { auth, note } = docs();
    await index.upsertEdges(
      ["auth.md"],
      edgesForNote("auth.md", auth, note, locate),
    );
    await index.rebuild(entriesForNote("auth.md", auth, note));
    expect(await index.outlinks("auth.md", "sec-a01f22")).toEqual([]);
  });
});
