import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseVocabulary, relationRole } from "@taflux/knowledge-store";

import { connectAs, makeBundle, type Bundle } from "./helpers.js";

/**
 * ADR 0086: a relation term with a role is protected. The code finds the
 * meaning «contradiction», «exception» or «related» only through such a
 * term; removed or merged away, nobody could resolve a contradiction as an
 * exception any more, and nobody would be told. Renaming stays allowed
 * and takes the role along: the name is the company's.
 */

const VOCAB = `---
type: schema
vocabulary:
  types:
    - type: guideline
      default_tier: recommended
  tags: [security]
  relations:
    - term: see_also
      reverse: see also
    - term: beruht_auf
      reverse: Grundlage für
    - term: widerspricht
      reverse: widerspricht
      role: contradiction
    - term: betrifft
      reverse: betrifft
      role: related
---
`;

let bundle: Bundle;

beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/vocabulary.md", VOCAB);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "vocabulary with roles"]);
});
afterEach(async () => {
  await bundle.cleanup();
});

type Result = { isError?: boolean; structuredContent?: Record<string, unknown> };
const reasonOf = (r: Result): unknown =>
  (r.structuredContent?.["error"] as { reason?: string } | undefined)?.reason;

describe("terms with a role are protected (ADR 0086)", () => {
  it("removing: refused for a term with a role, even unused; a term without one goes", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const call = async (name: string, args: Record<string, unknown>) =>
      (await client.callTool({ name, arguments: args })) as Result;
    const refused = await call("remove_vocabulary_term", { kind: "relation", term: "widerspricht" });
    expect(refused.isError).toBe(true);
    expect(reasonOf(refused)).toBe("vocab_role_protected");
    const gone = await call("remove_vocabulary_term", { kind: "relation", term: "beruht_auf" });
    await close();
    expect(gone.isError, JSON.stringify(gone.structuredContent)).toBeFalsy();
    const after = await bundle.read("schema/vocabulary.md");
    expect(after).toContain("term: widerspricht");
    expect(after).not.toContain("term: beruht_auf");
  });

  it("merging: a term with a role is never `from`, not even in the preview; it may be `into`", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const call = async (name: string, args: Record<string, unknown>) =>
      (await client.callTool({ name, arguments: args })) as Result;
    for (const confirm of [false, true]) {
      const refused = await call("merge_vocabulary_terms", {
        kind: "relation",
        from: "betrifft",
        into: "see_also",
        confirm,
      });
      expect(refused.isError).toBe(true);
      expect(reasonOf(refused)).toBe("vocab_role_protected_merge");
    }
    const into = await call("merge_vocabulary_terms", {
      kind: "relation",
      from: "see_also",
      into: "betrifft",
      confirm: true,
    });
    await close();
    expect(into.isError, JSON.stringify(into.structuredContent)).toBeFalsy();
    const vocab = parseVocabulary(await bundle.read("schema/vocabulary.md"));
    expect(relationRole(vocab, "betrifft")).toBe("related");
  });

  it("renaming keeps the role; a name read the same both ways stays so under the new name", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const call = async (name: string, args: Record<string, unknown>) =>
      (await client.callTool({ name, arguments: args })) as Result;
    for (const [from, to] of [
      ["widerspricht", "konflikt"],
      ["betrifft", "hat_zu_tun_mit"],
    ] as const) {
      const r = await call("rename_vocabulary_term", { kind: "relation", from, to, confirm: true });
      expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
    }
    await close();
    // Loads: a `related` term whose reverse were still «betrifft» would not.
    const vocab = parseVocabulary(await bundle.read("schema/vocabulary.md"));
    expect(relationRole(vocab, "konflikt")).toBe("contradiction");
    expect(relationRole(vocab, "hat_zu_tun_mit")).toBe("related");
    expect(vocab.relations.get("konflikt")?.reverse).toBe("konflikt");
    expect(vocab.relations.get("hat_zu_tun_mit")?.reverse).toBe("hat_zu_tun_mit");
    expect(vocab.relations.has("widerspricht")).toBe(false);
    // A role was never claimed twice on the way: every write passed the gate.
  });
});
