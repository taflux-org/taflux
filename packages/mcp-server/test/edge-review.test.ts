import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Person } from "@taflux/knowledge-store";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";
import { connectAs, copyKgiRepo, copyPreparedRepo, KGI_ALL, seenNow } from "./helpers.js";

/**
 * An edge opens no section, writing is not judging, and a person's
 * confirmation holds for exactly the two texts she saw (ADR 0048,
 * docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-421d5af).
 *
 * An agent acting for someone who only reads `brandschutz` proposes an
 * edge onto a confirmed company rule: the rule is not reopened and stays
 * in the cloud index, and rejecting the proposal leaves both sections
 * confirmed.
 *
 * Set up once, in the demo «Ingenieurbüro», and copied for each test: T and U, two rules in
 * `brandschutz`, confirmed by Martin Graf; S, a section in Projekt B,
 * confirmed by Sandra Huber (who reads brandschutz, but has no role there).
 */

const personOf = (id: keyof typeof KGI_PEOPLE): Person => ({
  id,
  name: KGI_PEOPLE[id]!.name,
  groups: [...KGI_PEOPLE[id]!.groups],
});
const sandra = personOf("sandra.huber");
const martin = personOf("martin.graf");
const BRANDSCHUTZ = "bnd_1c0004";

type Result = {
  isError?: boolean;
  structuredContent?: Record<string, unknown> & {
    error?: { reason?: string };
  };
};

let prepared: string;
let dir: string;
let root: string;
let T = { file: "", id: "" };
let U = { file: "", id: "" };
let S = { file: "", id: "" };

async function call(
  actor: "human" | "agent",
  person: Person,
  name: string,
  args: Record<string, unknown>,
): Promise<Result> {
  const c = await connectAs(root, actor, { person });
  try {
    return (await c.client.callTool({ name, arguments: args })) as Result;
  } finally {
    await c.close();
  }
}
function okOf(r: Result): Record<string, unknown> {
  expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
  return r.structuredContent!;
}
const reasonOf = (r: Result): string | undefined => r.structuredContent?.error?.reason;

async function note(
  bundle: string,
  name: string,
  title: string,
  classification = "internal",
): Promise<{ file: string; id: string }> {
  const made = okOf(
    await call("human", KGI_ALL, "create_section", {
      file: `${name}.md`,
      target_bundle: bundle,
      note_title: title,
      title,
      body: `${title}: Text für den Test.`,
      type: "guideline",
      classification,
    }),
  );
  const filed = okOf(await call("human", KGI_ALL, "file_note", { from: made.file, to: bundle }));
  return { file: filed.to as string, id: made.section_id as string };
}
async function confirm(person: Person, x: { file: string; id: string }, level = "internal"): Promise<void> {
  okOf(
    await call("human", person, "confirm_section", {
      file: x.file,
      section_id: x.id,
      seen_hash: await seenNow(root, x.file, x.id),
      seen_classification: level,
    }),
  );
}
async function trustOf(x: { file: string; id: string }): Promise<string> {
  const r = okOf(await call("human", KGI_ALL, "read_note", { file: x.file }));
  const sections = r.sections as { id: string; derived: { trust: string } }[];
  return sections.find((s) => s.id === x.id)!.derived.trust;
}
async function edgeState(file: string, to: string): Promise<string | undefined> {
  const text = await readFile(join(root, file), "utf8");
  return new RegExp(`to: ${to}, state: (\\w+)`).exec(text)?.[1];
}

beforeAll(async () => {
  prepared = await mkdtemp(join(tmpdir(), "taflux-edge-review-prepared-"));
  root = join(prepared, "repo");
  await copyKgiRepo(root);
  T = await note("brandschutz", "regel-t", "Regel T");
  U = await note("brandschutz", "regel-u", "Regel U");
  S = await note("projekte/projekt-b", "abschnitt-s", "Abschnitt S");
  await confirm(martin, T);
  await confirm(martin, U);
  await confirm(sandra, S);
}, 180_000);

afterAll(async () => {
  await rm(prepared, { recursive: true, force: true });
});

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "taflux-edge-review-"));
  root = join(dir, "repo");
  await copyPreparedRepo(join(prepared, "repo"), root);
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("an edge opens no section (ADR 0048, point 1)", () => {
  it("an agent's proposal onto a company rule leaves the rule's file and its confirmation alone; rejecting it leaves both confirmed", async () => {
    const before = await readFile(join(root, T.file), "utf8");
    okOf(
      await call("agent", sandra, "set_relation", {
        file: S.file,
        section_id: S.id,
        rel: "betrifft",
        target: `taflux://${BRANDSCHUTZ}/${T.id}`,
      }),
    );
    expect(await readFile(join(root, T.file), "utf8")).toBe(before);
    expect(await trustOf(T)).toBe("confirmed");
    expect(await trustOf(S)).toBe("confirmed");
    okOf(
      await call("human", sandra, "settle_relation", {
        file: S.file,
        section_id: S.id,
        rel: "betrifft",
        target: `taflux://${BRANDSCHUTZ}/${T.id}`,
        decision: "reject",
      }),
    );
    expect(await trustOf(T)).toBe("confirmed");
    expect(await trustOf(S)).toBe("confirmed");
    expect(await readFile(join(root, T.file), "utf8")).toBe(before);
  });
});

describe("a rejection stays, and holds for the same two texts (ADR 0048, point 5)", () => {
  it("refuses the agent the same proposal again, lets a person set it, and lets the agent again once a text changed", async () => {
    const edge = { file: S.file, section_id: S.id, rel: "betrifft", target: `taflux://${BRANDSCHUTZ}/${T.id}` };
    okOf(await call("agent", sandra, "set_relation", edge));
    okOf(await call("human", sandra, "settle_relation", { ...edge, decision: "reject" }));
    expect(await readFile(join(root, S.file), "utf8")).toContain("rejected_edges:");

    const again = await call("agent", sandra, "set_relation", edge);
    expect(reasonOf(again)).toBe("relation_rejected");
    expect(await edgeState(S.file, `taflux://${BRANDSCHUTZ}/${T.id}`)).toBeUndefined();

    // A text changes: the rejection no longer matches.
    okOf(
      await call("human", sandra, "write_section", {
        file: S.file,
        section_id: S.id,
        body: "Abschnitt S: neuer Text für den Test.",
      }),
    );
    okOf(await call("agent", sandra, "set_relation", edge));
    expect(await edgeState(S.file, `taflux://${BRANDSCHUTZ}/${T.id}`)).toBe("proposed");
  });

  it("a person may set a rejected edge anyway; the rejection goes", async () => {
    const edge = { file: S.file, section_id: S.id, rel: "betrifft", target: `taflux://${BRANDSCHUTZ}/${T.id}` };
    okOf(await call("agent", sandra, "set_relation", edge));
    okOf(await call("human", sandra, "settle_relation", { ...edge, decision: "reject" }));
    okOf(await call("human", sandra, "set_relation", edge));
    const text = await readFile(join(root, S.file), "utf8");
    expect(text).not.toContain("rejected_edges:");
    expect(await edgeState(S.file, `taflux://${BRANDSCHUTZ}/${T.id}`)).toBe("proposed");
  });
});

describe("against ticking off (ADR 0048, point 7)", () => {
  it("an agent gives a reason for a relation with a role, not for one without", async () => {
    const r = await call("agent", sandra, "set_relation", {
      file: S.file,
      section_id: S.id,
      rel: "verfeinert",
      target: `taflux://${BRANDSCHUTZ}/${T.id}`,
    });
    expect(reasonOf(r)).toBe("relation_note_required");
    okOf(
      await call("agent", sandra, "set_relation", {
        file: S.file,
        section_id: S.id,
        rel: "verfeinert",
        target: `taflux://${BRANDSCHUTZ}/${T.id}`,
        note: "Präzisiert die Regel für Projekt B.",
      }),
    );
    okOf(
      await call("agent", sandra, "set_relation", {
        file: S.file,
        section_id: S.id,
        rel: "betrifft",
        target: `taflux://${BRANDSCHUTZ}/${U.id}`,
      }),
    );
  });

  it("at most 5 proposals wait at one section; a person may still set one", async () => {
    const PROJEKT_B = "bnd_1c00b1";
    const targets = [`taflux://${BRANDSCHUTZ}/${T.id}`, `taflux://${BRANDSCHUTZ}/${U.id}`];
    for (let i = 0; i < 4; i++) {
      targets.push(`taflux://${PROJEKT_B}/${(await note("projekte/projekt-b", `ziel-${i}`, `Ziel ${i}`)).id}`);
    }
    const proposal = (target: string) => ({ file: S.file, section_id: S.id, rel: "betrifft", target });
    for (const target of targets.slice(0, 5)) {
      okOf(await call("agent", sandra, "set_relation", proposal(target)));
    }
    const sixth = await call("agent", sandra, "set_relation", proposal(targets[5]!));
    expect(reasonOf(sixth)).toBe("relation_proposals_capped");
    okOf(await call("human", sandra, "set_relation", proposal(targets[5]!)));
  });
});

describe("writing is not judging (ADR 0048, point 2)", () => {
  it("a person's delete_relation turns a confirmed edge into a removal wish; settle_relation carries it out", async () => {
    const edge = { file: T.file, section_id: T.id, rel: "betrifft", target: `taflux://${BRANDSCHUTZ}/${U.id}` };
    okOf(await call("human", KGI_ALL, "set_relation", edge));
    okOf(await call("human", KGI_ALL, "settle_relation", { ...edge, decision: "confirm" }));
    okOf(await call("human", KGI_ALL, "delete_relation", edge));
    expect(await edgeState(T.file, `taflux://${BRANDSCHUTZ}/${U.id}`)).toBe("removed");
    expect(await trustOf(T)).toBe("confirmed");
    okOf(await call("human", KGI_ALL, "settle_relation", { ...edge, decision: "reject" }));
    expect(await edgeState(T.file, `taflux://${BRANDSCHUTZ}/${U.id}`)).toBeUndefined();
  });
});

describe("a confirmation holds for exactly the two texts (ADR 0048, point 4)", () => {
  it("lapses when a text changes, is listed again, and is renewed by settle_relation", async () => {
    const edge = { file: T.file, section_id: T.id, rel: "verfeinert", target: `taflux://${BRANDSCHUTZ}/${U.id}` };
    okOf(await call("human", KGI_ALL, "set_relation", { ...edge, note: "T sagt es genauer." }));
    okOf(await call("human", KGI_ALL, "settle_relation", { ...edge, decision: "confirm" }));
    expect(await readFile(join(root, T.file), "utf8")).toContain("confirmation: { by: human:");
    const view = async () =>
      (
        okOf(await call("human", KGI_ALL, "list_relations", { file: T.file, section_id: T.id })).relations as {
          rel: string;
          section_id: string;
          confirmation?: string;
        }[]
      ).find((r) => r.rel === "verfeinert" && r.section_id === U.id);
    expect((await view())?.confirmation).toBe("confirmed");
    expect(reasonOf(await call("human", KGI_ALL, "settle_relation", { ...edge, decision: "confirm" }))).toBe(
      "edge_not_open",
    );

    okOf(
      await call("human", KGI_ALL, "write_section", {
        file: U.file,
        section_id: U.id,
        body: "Regel U: geänderter Text für den Test.",
      }),
    );
    expect((await view())?.confirmation).toBe("lapsed");
    const listed = (
      okOf(await call("human", KGI_ALL, "list_edge_proposals", {})).items as {
        section_id: string;
        target_section_id: string;
        state: string;
      }[]
    ).filter((i) => i.section_id === T.id && i.target_section_id === U.id);
    expect(listed.map((i) => i.state)).toEqual(["lapsed"]);
    // The edge still works as before: still a refinement, still in the file.
    expect(await edgeState(T.file, `taflux://${BRANDSCHUTZ}/${U.id}`)).toBe("confirmed");

    okOf(await call("human", KGI_ALL, "settle_relation", { ...edge, decision: "confirm" }));
    expect((await view())?.confirmation).toBe("confirmed");
  });

  it("the confirmation of a section does not confirm an edge with a role on the way", async () => {
    const edge = { file: T.file, section_id: T.id, rel: "verfeinert", target: `taflux://${BRANDSCHUTZ}/${U.id}` };
    okOf(await call("agent", KGI_ALL, "set_relation", { ...edge, note: "T sagt es genauer." }));
    await confirm(martin, T);
    expect(await edgeState(T.file, `taflux://${BRANDSCHUTZ}/${U.id}`)).toBe("proposed");
  });
});

describe("a lower section superseding or refining a higher one: its level is asked (ADR 0048, point 6)", () => {
  it("proposes the higher level at the lower owner, writes only the owner's file; not the other way round", async () => {
    const P = await note("brandschutz", "oeffentlich-p", "Öffentlich P", "public");
    const before = await readFile(join(root, T.file), "utf8");
    okOf(
      await call("human", KGI_ALL, "set_relation", {
        file: P.file,
        section_id: P.id,
        rel: "verfeinert",
        target: `taflux://${BRANDSCHUTZ}/${T.id}`,
      }),
    );
    const text = await readFile(join(root, P.file), "utf8");
    expect(text).toContain("key: classification, from: public, to: internal");
    expect(await readFile(join(root, T.file), "utf8")).toBe(before);

    // An internal text refining a public one: nothing flows down.
    okOf(
      await call("human", KGI_ALL, "set_relation", {
        file: U.file,
        section_id: U.id,
        rel: "verfeinert",
        target: `taflux://${BRANDSCHUTZ}/${P.id}`,
      }),
    );
    expect(await readFile(join(root, U.file), "utf8")).not.toContain("key: classification");
  });
});
