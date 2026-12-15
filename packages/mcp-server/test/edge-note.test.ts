import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  parseDocument,
  noteStateOf,
  getSectionState,
  resetRuntime,
} from "@taflux/knowledge-store";

import {
  makeBundle,
  connectAs,
  REPO_MD,
  type Bundle,
  CONFIRMER,
} from "./helpers.js";

/**
 * A note on an edge: one line saying why two sections belong together.
 *
 *  - set with the edge (`set_relation`, `note`), by a person or an agent
 *    (for an agent it is the reason for its proposal);
 *  - changed or removed with `set_relation_note`; on a confirmed edge by a
 *    person only;
 *  - changing it reopens both ends only when asked (`reopen`): the note is
 *    not part of the reviewed text, and whoever writes it has usually just
 *    read both sections;
 *  - shown at both ends by `list_relations`.
 */

const AUTH = "internal/guidelines/auth-service.md";
const A = "sec-a01f22";
const B = "sec-b1e8d4";
const NOTE = "Die Zeitlimits gelten für jeden Aufruf aus der Übersicht.";

type Result = {
  isError?: boolean;
  structuredContent?: Record<string, unknown> & { pending?: { note: string }[] };
};
type SectionRow = { id: string; derived: { trust: string } };
type RelationRow = { rel: string; note?: string; incoming?: boolean };

let bundle: Bundle;
beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/repo.md", REPO_MD);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "operator"]);
});
afterEach(async () => {
  resetRuntime();
  await bundle.cleanup();
});

async function call(
  actor: "agent" | "human",
  name: string,
  args: Record<string, unknown>,
): Promise<Result> {
  const { client, close } = await connectAs(
    bundle.root,
    actor,
    actor === "human" ? { person: CONFIRMER } : {},
  );
  try {
    return (await client.callTool({ name, arguments: args })) as Result;
  } finally {
    await close();
  }
}

async function stateOf(id: string) {
  const doc = parseDocument(await bundle.read(AUTH));
  return getSectionState(noteStateOf(doc), id)!;
}

async function trustOf(id: string): Promise<string> {
  const r = await call("human", "read_note", { file: AUTH });
  return (r.structuredContent!.sections as SectionRow[]).find((s) => s.id === id)!
    .derived.trust;
}

async function confirmBoth(): Promise<void> {
  for (const id of [A, B]) {
    const r = await call("human", "confirm_section", {
      file: AUTH,
      section_id: id,
    });
    expect(r.isError).toBeFalsy();
  }
}

describe("a note is set together with the edge", () => {
  it("a person's edge stores the note in the header line and shows it at both ends", async () => {
    const r = await call("human", "set_relation", {
      file: AUTH,
      section_id: A,
      rel: "see_also",
      target: B,
      note: `  ${NOTE}  `,
    });
    expect(r.isError).toBeFalsy();
    // A proposal, a person's too (ADR 0048, point 2). The note is stored
    // the same way.
    expect(await bundle.read(AUTH)).toContain(
      `edges: [{ type: see_also, to: ${B}, state: proposed, note: ${NOTE} }]`,
    );

    const own = await call("human", "list_relations", {
      file: AUTH,
      section_id: A,
    });
    const out = (own.structuredContent!.relations as RelationRow[]).find(
      (x) => x.rel === "see_also",
    )!;
    expect(out.note).toBe(NOTE);

    const far = await call("human", "list_relations", {
      file: AUTH,
      section_id: B,
    });
    const inward = (far.structuredContent!.relations as RelationRow[]).find(
      (x) => x.rel === "see_also" && x.incoming,
    );
    expect(inward?.note).toBe(NOTE);
  });

  it("an agent's proposal carries its reason for the reviewer", async () => {
    const r = await call("agent", "set_relation", {
      file: AUTH,
      section_id: A,
      rel: "related", // a synonym: stored as the curated term
      target: B,
      note: "Beide nennen dieselben Zeitlimits.",
    });
    expect(r.isError).toBeFalsy();
    expect((await stateOf(A)).edges).toEqual([
      {
        type: "see_also",
        to: B,
        state: "proposed",
        note: "Beide nennen dieselben Zeitlimits.",
      },
    ]);
    const list = await call("human", "list_relations", {
      file: AUTH,
      section_id: A,
    });
    expect(list.structuredContent!.pending![0]!.note).toBe(
      "Beide nennen dieselben Zeitlimits.",
    );
  });

  it("refuses a note over 200 characters or on several lines, and writes nothing", async () => {
    const head = await bundle.git(["rev-parse", "HEAD"]);
    for (const note of ["x".repeat(201), "eins\nzwei"]) {
      const r = await call("human", "set_relation", {
        file: AUTH,
        section_id: A,
        rel: "see_also",
        target: B,
        note,
      });
      expect(r.isError).toBe(true);
      expect(JSON.stringify(r)).toContain("edge_note_invalid");
    }
    expect(await bundle.git(["rev-parse", "HEAD"])).toBe(head);
  });

  it("setting an existing edge with another note points to set_relation_note", async () => {
    await call("human", "set_relation", {
      file: AUTH,
      section_id: A,
      rel: "see_also",
      target: B,
      note: NOTE,
    });
    const r = await call("human", "set_relation", {
      file: AUTH,
      section_id: A,
      rel: "see_also",
      target: B,
      note: "Anders.",
    });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r)).toContain("relation_exists");
    // The refused call left the stored note as it was.
    expect((await stateOf(A)).edges![0]!.note).toBe(NOTE);
  });

  it("setting an edge that exists as it is succeeds and writes nothing", async () => {
    // Not the error `nothing_to_commit`.
    await call("human", "set_relation", {
      file: AUTH,
      section_id: A,
      rel: "see_also",
      target: B,
      note: NOTE,
    });
    const head = await bundle.git(["rev-parse", "HEAD"]);
    for (const extra of [{}, { note: NOTE }]) {
      const r = await call("human", "set_relation", {
        file: AUTH,
        section_id: A,
        rel: "see_also",
        target: B,
        ...extra,
      });
      expect(r.isError, JSON.stringify(r)).toBeFalsy();
      expect(r.structuredContent!.exists).toBe(true);
      expect(r.structuredContent!.commit).toBe("");
    }
    // An agent proposing what a person already confirmed: nothing either.
    const agent = await call("agent", "set_relation", {
      file: AUTH,
      section_id: A,
      rel: "see_also",
      target: B,
    });
    expect(agent.structuredContent!.exists).toBe(true);
    expect(await bundle.git(["rev-parse", "HEAD"])).toBe(head);
  });
});

describe("changing the note (set_relation_note)", () => {
  beforeEach(async () => {
    await call("human", "set_relation", {
      file: AUTH,
      section_id: A,
      rel: "see_also",
      target: B,
      note: NOTE,
    });
    await confirmBoth();
  });

  it("without reopen: the note changes, both confirmations stand", async () => {
    expect(await trustOf(A)).toBe("confirmed");
    const r = await call("human", "set_relation_note", {
      file: AUTH,
      section_id: A,
      rel: "see_also",
      target: B,
      note: "Neu begründet.",
    });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent!.reopened).toBe(false);
    expect((await stateOf(A)).edges![0]).toEqual({
      type: "see_also",
      to: B,
      state: "confirmed",
      note: "Neu begründet.",
    });
    expect(await trustOf(A)).toBe("confirmed");
    expect(await trustOf(B)).toBe("confirmed");
  });

  it("with reopen: both ends are back for review, with reason edge", async () => {
    const r = await call("human", "set_relation_note", {
      file: AUTH,
      section_id: A,
      rel: "see_also",
      target: B,
      note: "Neu begründet.",
      reopen: true,
    });
    expect(r.structuredContent!.reopened).toBe(true);
    expect(await trustOf(A)).toBe("unconfirmed");
    expect(await trustOf(B)).toBe("unconfirmed");
    expect((await stateOf(B)).reopened?.reason).toBe("edge");
  });

  it("null removes the note; the same note again writes no commit", async () => {
    const head = await bundle.git(["rev-parse", "HEAD"]);
    const same = await call("human", "set_relation_note", {
      file: AUTH,
      section_id: A,
      rel: "see_also",
      target: B,
      note: NOTE,
    });
    expect(same.structuredContent!.commit).toBe("");
    expect(await bundle.git(["rev-parse", "HEAD"])).toBe(head);

    await call("human", "set_relation_note", {
      file: AUTH,
      section_id: A,
      rel: "see_also",
      target: B,
      note: null,
    });
    expect((await stateOf(A)).edges![0]).toEqual({
      type: "see_also",
      to: B,
      state: "confirmed",
    });
  });

  it("an agent cannot change a confirmed edge's note", async () => {
    const head = await bundle.git(["rev-parse", "HEAD"]);
    const r = await call("agent", "set_relation_note", {
      file: AUTH,
      section_id: A,
      rel: "see_also",
      target: B,
      note: "Von der Maschine.",
    });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r)).toContain("edge_note_human_only");
    expect(await bundle.git(["rev-parse", "HEAD"])).toBe(head);
  });

  it("names a missing edge instead of creating one", async () => {
    const r = await call("human", "set_relation_note", {
      file: AUTH,
      section_id: B,
      rel: "see_also",
      target: A,
      note: "x",
    });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r)).toContain("edge_missing");
  });
});
