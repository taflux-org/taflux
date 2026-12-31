import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Bundle, CONFIRMER, connect, connectAs, makeBundle, REPO_MD, sectionOf, seenNow } from "./helpers.js";

const AUTH = "internal/guidelines/auth-service.md";

interface Structured {
  [k: string]: unknown;
}
function structured(res: unknown): Structured {
  return (res as { structuredContent: Structured }).structuredContent;
}
function isError(res: unknown): boolean {
  return (res as { isError?: boolean }).isError === true;
}

let bundle: Bundle;

beforeEach(async () => {
  bundle = await makeBundle();
  // The operator is repo-wide now; confirming a section attributes a human
  // review and needs one. A fresh tree deliberately has none.
  await bundle.write("schema/repo.md", REPO_MD);
});
afterEach(async () => {
  await bundle.cleanup();
});

async function confirm(client: Awaited<ReturnType<typeof connectAs>>["client"], section_id: string): Promise<void> {
  const res = await client.callTool({
    name: "confirm_section",
    arguments: { file: AUTH, section_id, seen_hash: await seenNow(bundle.root, AUTH, section_id) },
  });
  expect(isError(res)).toBe(false);
}

// Was: "typed edges live in the meta file, at both ends". An edge is stored
// once, at its owner, in the note's header (ADR 0068, point 7); structure and mentions are
// computed from the text on read. The statements that remain are what
// list_relations shows and what a write commits.
describe("M3 — typed edges: stored once at the owner, the rest computed", () => {
  it("computes the structure of the document, and stores none of it", async () => {
    const { client, close } = await connect(bundle.root);
    const res = await client.callTool({
      name: "list_relations",
      arguments: { file: AUTH, section_id: "sec-a01f22" },
    });
    const rels = structured(res).relations as {
      rel: string;
      target: string;
      origin: string;
    }[];
    expect(rels.map((r) => r.rel)).toContain("next");
    expect(rels.find((r) => r.rel === "next")!.target).toBe(`${AUTH}#sec-b1e8d4`);
    expect(rels.map((r) => r.rel)).toContain("sibling");
    expect(rels.every((r) => r.origin === "structure")).toBe(true);

    // Was: "mirrors the level" into the meta file. The header has no level
    // and no structural edge: the headings are the only place they live.
    const text = await bundle.read(AUTH);
    expect(text).not.toMatch(/level:|\bnext\b|sibling/);
    await close();
  });

  // The link names its target from the repository root, as the tools name
  // paths. taflux writes it in the unambiguous form (here: the same file)
  // and says so; read by OKF v0.3 the written form points where the agent
  // meant (docs/graveyard/entwurf/okf-links.md#tfx-3503b19).
  it("turns a link in the text into a mentions edge, written unambiguously; an agent's text is unconfirmed", async () => {
    const { client, close } = await connect(bundle.root);
    const written = await client.callTool({
      name: "write_section",
      arguments: {
        file: AUTH,
        section_id: "sec-b1e8d4",
        body: `Thirty seconds; see [the overview](${AUTH}#sec-a01f22).`,
      },
    });
    expect(structured(written).rewritten_links).toEqual([
      { section_id: "sec-b1e8d4", from: `${AUTH}#sec-a01f22`, to: "#sec-a01f22" },
    ]);
    expect(await bundle.read(AUTH)).toContain("see [the overview](#sec-a01f22).");
    const own = structured(
      await client.callTool({
        name: "list_relations",
        arguments: { file: AUTH, section_id: "sec-b1e8d4" },
      }),
    );
    const mention = (own.relations as { rel: string; origin: string }[]).find((r) => r.rel === "mentions")!;
    // Was: the mention was flagged `change: added`. A mention follows the
    // text, and the text an agent wrote is unconfirmed by itself (its hash
    // has no human entry) — that is the review flag now.
    expect(mention.origin).toBe("text");
    expect((await sectionOf(bundle, AUTH, "sec-b1e8d4")).trust).toBe("unconfirmed");
    // Nothing about the mention is stored at either end.
    expect(await bundle.read(AUTH)).not.toContain("mentions");

    // The far end still learns who mentions it: before taflux-okf/1 from a
    // stored `mentioned_by` mirror, now from the index.
    await client.callTool({ name: "rebuild_index", arguments: {} });
    const far = structured(
      await client.callTool({
        name: "list_relations",
        arguments: { file: AUTH, section_id: "sec-a01f22" },
      }),
    ).relations as { rel: string; section_id: string; incoming?: boolean }[];
    expect(far.find((r) => r.rel === "mentioned_by")).toMatchObject({
      section_id: "sec-b1e8d4",
      incoming: true,
    });
    await close();
  });

  it("writes a curated edge once, at its owner, in one commit", async () => {
    const { client, close } = await connectAs(bundle.root, "human", {
      person: CONFIRMER,
    });
    const before = (await bundle.git(["rev-parse", "HEAD"])).trim();

    const res = await client.callTool({
      name: "set_relation",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        rel: "related", // a synonym; stored canonically as see_also
        target: `${AUTH}#sec-b1e8d4`,
      },
    });
    expect(isError(res)).toBe(false);
    expect(structured(res).rel).toBe("see_also");

    const parent = (await bundle.git(["rev-parse", "HEAD~1"])).trim();
    expect(parent).toBe(before); // exactly one commit

    // A proposal, a person's too (ADR 0048, point 2). Stored once, at the
    // owner.
    const owner = await sectionOf(bundle, AUTH, "sec-a01f22");
    expect(owner.state!.edges).toEqual([{ type: "see_also", to: "sec-b1e8d4", state: "proposed" }]);
    // The far end stores nothing.
    expect((await sectionOf(bundle, AUTH, "sec-b1e8d4")).state!.edges).toBeUndefined();
    await close();
  });

  it("refuses a derived relation and an uncurated one", async () => {
    const { client, close } = await connectAs(bundle.root, "human", {
      person: CONFIRMER,
    });
    const derived = await client.callTool({
      name: "set_relation",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        rel: "child",
        target: `${AUTH}#sec-b1e8d4`,
      },
    });
    expect(isError(derived)).toBe(true);
    expect(JSON.stringify(structured(derived))).toContain("derived relation");

    const unknown = await client.callTool({
      name: "set_relation",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        rel: "implies",
        target: `${AUTH}#sec-b1e8d4`,
      },
    });
    expect(isError(unknown)).toBe(true);
    expect(JSON.stringify(structured(unknown))).toContain("curated relation vocabulary");
    await close();
  });

  // Writing is not judging (ADR 0048, point 2): a person's
  // delete_relation of a confirmed edge is a removal
  // wish too, and settle_relation carries it out.
  it("a removal of a confirmed edge is logical until a person decides it, an agent's and a person's", async () => {
    const human = await connectAs(bundle.root, "human", { person: CONFIRMER });
    const edge = {
      file: AUTH,
      section_id: "sec-b1e8d4",
      rel: "see_also",
      target: `${AUTH}#sec-a01f22`,
    };
    await human.client.callTool({ name: "set_relation", arguments: edge });
    await human.client.callTool({
      name: "settle_relation",
      arguments: { ...edge, decision: "confirm" },
    });
    const agent = await connect(bundle.root);
    const del = await agent.client.callTool({
      name: "delete_relation",
      arguments: {
        file: AUTH,
        section_id: "sec-b1e8d4",
        rel: "see_also",
        target: `${AUTH}#sec-a01f22`,
      },
    });
    expect(isError(del)).toBe(false);
    await agent.close();

    // Still there, marked — a removal is visible until it is confirmed.
    const pendingView = structured(
      await human.client.callTool({
        name: "list_relations",
        arguments: { file: AUTH, section_id: "sec-b1e8d4" },
      }),
    );
    expect(pendingView.pending).toHaveLength(1);
    expect((pendingView.pending as { state: string }[])[0]!.state).toBe("removed");

    // The human confirms the section; the edge goes.
    await confirm(human.client, "sec-b1e8d4");
    expect(await bundle.read(AUTH)).not.toContain("see_also");

    // A person's removal of a confirmed edge waits as well; the decision
    // is settle_relation (in the editor in the same click).
    await human.client.callTool({ name: "set_relation", arguments: edge });
    await human.client.callTool({
      name: "settle_relation",
      arguments: { ...edge, decision: "confirm" },
    });
    await human.client.callTool({ name: "delete_relation", arguments: edge });
    expect(await bundle.read(AUTH)).toContain("type: see_also, to: sec-a01f22, state: removed");
    const granted = await human.client.callTool({
      name: "settle_relation",
      arguments: { ...edge, decision: "reject" },
    });
    expect(isError(granted)).toBe(false);
    expect(await bundle.read(AUTH)).not.toContain("see_also");
    // A mere proposal goes at once, as before.
    await human.client.callTool({ name: "set_relation", arguments: edge });
    await human.client.callTool({ name: "delete_relation", arguments: edge });
    expect(await bundle.read(AUTH)).not.toContain("see_also");
    await human.close();
  });

  // Was: "a mirror can only be removed at the end that owns it". There is no
  // mirror; the far end has nothing to remove, and says so.
  it("the far end holds nothing, so a removal there finds no edge", async () => {
    const { client, close } = await connectAs(bundle.root, "human", {
      person: CONFIRMER,
    });
    await client.callTool({
      name: "set_relation",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        rel: "see_also",
        target: `${AUTH}#sec-b1e8d4`,
      },
    });
    const res = await client.callTool({
      name: "delete_relation",
      arguments: {
        file: AUTH,
        section_id: "sec-b1e8d4",
        rel: "see_also",
        target: `${AUTH}#sec-a01f22`,
      },
    });
    expect(isError(res)).toBe(true);
    expect(JSON.stringify(structured(res))).toContain("cannot be removed");
    // The owner's edge is untouched.
    expect((await sectionOf(bundle, AUTH, "sec-a01f22")).state!.edges).toHaveLength(1);
    await close();
  });

  // Saved and confirmed in one act, with a link taflux rewrites on the way:
  // the confirmation covers the text the person wrote (`anchorHash` leaves
  // out the address of a link), so it holds for the rewritten one.
  it("a human's own text is not a proposal: nothing is pending; a rewritten link keeps the confirmation", async () => {
    const { client, close } = await connectAs(bundle.root, "human", {
      person: CONFIRMER,
    });
    const written = await client.callTool({
      name: "write_section",
      arguments: {
        file: AUTH,
        section_id: "sec-b1e8d4",
        body: `Thirty seconds; see [overview](${AUTH}#sec-a01f22) and nothing else.`,
        confirm: true,
      },
    });
    expect(isError(written), JSON.stringify(written)).toBe(false);
    expect((structured(written).rewritten_links as unknown[]).length).toBe(1);
    expect(await bundle.read(AUTH)).toContain("[overview](#sec-a01f22)");
    expect((await sectionOf(bundle, AUTH, "sec-b1e8d4")).trust).toBe("confirmed");
    const view = structured(
      await client.callTool({
        name: "list_relations",
        arguments: { file: AUTH, section_id: "sec-b1e8d4" },
      }),
    );
    expect(view.pending).toHaveLength(0);
    await close();
  });
});

describe("M3 — an edge needs two real ends, and it costs a confirmation", () => {
  it("refuses an id that does not exist", async () => {
    const { client, close } = await connectAs(bundle.root, "human", {
      person: CONFIRMER,
    });
    const head = (await bundle.git(["rev-parse", "HEAD"])).trim();

    const res = await client.callTool({
      name: "set_relation",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        rel: "see_also",
        target: `${AUTH}#sec-ffffff`, // minted ids are never guessable
      },
    });
    expect(isError(res)).toBe(true);
    const message = JSON.stringify(structured(res));
    expect(message).toContain("never guessed");
    expect((await bundle.git(["rev-parse", "HEAD"])).trim()).toBe(head);
    await close();
  });

  it("refuses a note that does not exist rather than storing half an edge", async () => {
    const { client, close } = await connectAs(bundle.root, "human", {
      person: CONFIRMER,
    });
    const res = await client.callTool({
      name: "set_relation",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        rel: "see_also",
        target: "nope/missing.md#sec-123456",
      },
    });
    expect(isError(res)).toBe(true);
    expect(JSON.stringify(structured(res))).toContain("does not exist");
    expect(await bundle.read(AUTH)).not.toContain("123456");
    await close();
  });

  // An edge has its own state and its own judgement (ADR 0048;
  // settle_relation): setting it writes a
  // proposal and leaves both sections as they were, so a vouched-for text
  // stays in the cloud index (docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-421d5af).
  it("attaching an edge reopens no section: it waits as a proposal, a person's too", async () => {
    const { client, close } = await connectAs(bundle.root, "human", {
      person: CONFIRMER,
    });
    await confirm(client, "sec-b1e8d4");
    expect((await sectionOf(bundle, AUTH, "sec-a01f22")).trust).toBe("confirmed");

    const res = await client.callTool({
      name: "set_relation",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        rel: "see_also",
        target: `${AUTH}#sec-b1e8d4`,
      },
    });
    expect(isError(res)).toBe(false);
    expect(structured(res).reopened).toBe(false);
    for (const id of ["sec-a01f22", "sec-b1e8d4"]) {
      const s = await sectionOf(bundle, AUTH, id);
      expect(s.trust).toBe("confirmed");
      expect(s.state!.reopened).toBeUndefined();
    }
    // Writing is not judging: even a person who may confirm writes a
    // proposal; she decides it with settle_relation.
    expect((await sectionOf(bundle, AUTH, "sec-a01f22")).state!.edges).toEqual([
      { type: "see_also", to: "sec-b1e8d4", state: "proposed" },
    ]);
    await close();
  });

  // Was: "a removal by an agent also reopens, and the confirmation carries
  // it out". The removal no longer reopens (ADR 0048, point 1); a
  // confirmation of the section still carries out the removal of an edge
  // without a role (point 3).
  it("a removal by an agent reopens nothing, and the confirmation of the section carries it out", async () => {
    const human = await connectAs(bundle.root, "human", { person: CONFIRMER });
    await human.client.callTool({
      name: "set_relation",
      arguments: {
        file: AUTH,
        section_id: "sec-b1e8d4",
        rel: "see_also",
        target: `${AUTH}#sec-a01f22`,
      },
    });
    const settled = await human.client.callTool({
      name: "settle_relation",
      arguments: {
        file: AUTH,
        section_id: "sec-b1e8d4",
        rel: "see_also",
        target: `${AUTH}#sec-a01f22`,
        decision: "confirm",
      },
    });
    expect(isError(settled)).toBe(false);
    await confirm(human.client, "sec-b1e8d4");
    expect((await sectionOf(bundle, AUTH, "sec-b1e8d4")).trust).toBe("confirmed");

    const agent = await connect(bundle.root);
    await agent.client.callTool({
      name: "delete_relation",
      arguments: {
        file: AUTH,
        section_id: "sec-b1e8d4",
        rel: "see_also",
        target: `${AUTH}#sec-a01f22`,
      },
    });
    await agent.close();
    const after = await sectionOf(bundle, AUTH, "sec-b1e8d4");
    expect(after.trust).toBe("confirmed");
    expect(after.state!.edges).toEqual([{ type: "see_also", to: "sec-a01f22", state: "removed" }]);

    await confirm(human.client, "sec-b1e8d4");
    expect(await bundle.read(AUTH)).not.toContain("see_also");
    await human.close();
  });

  // The far end is made unconfirmed on purpose (request_review): the edge
  // itself does not do that. Confirming one end does not vouch for the
  // other.
  it("an agent's proposal without a role clears once both ends are reviewed, in either order", async () => {
    const reviewer = await connectAs(bundle.root, "human", { person: CONFIRMER });
    const asked = await reviewer.client.callTool({
      name: "request_review",
      arguments: { file: AUTH, section_id: "sec-a01f22" },
    });
    expect(isError(asked)).toBe(false);
    await reviewer.close();
    expect((await sectionOf(bundle, AUTH, "sec-a01f22")).trust).not.toBe("confirmed");

    const agent = await connect(bundle.root);
    await agent.client.callTool({
      name: "set_relation",
      arguments: {
        file: AUTH,
        section_id: "sec-b1e8d4",
        rel: "see_also",
        target: `${AUTH}#sec-a01f22`,
      },
    });
    await agent.close();
    expect((await sectionOf(bundle, AUTH, "sec-b1e8d4")).state!.edges).toEqual([
      { type: "see_also", to: "sec-a01f22", state: "proposed" },
    ]);

    const { client, close } = await connectAs(bundle.root, "human", {
      person: CONFIRMER,
    });
    // Owner first: the far end is not confirmed, so the proposal stays —
    // confirming one end does not vouch for the other.
    await confirm(client, "sec-b1e8d4");
    expect((await sectionOf(bundle, AUTH, "sec-b1e8d4")).state!.edges![0]!.state).toBe("proposed");
    // Far end second: its confirmation settles the owner's proposal. A marker
    // nobody can clear would be a permanent false alarm.
    await confirm(client, "sec-a01f22");
    expect((await sectionOf(bundle, AUTH, "sec-b1e8d4")).state!.edges![0]!.state).toBe("confirmed");
    for (const id of ["sec-a01f22", "sec-b1e8d4"]) {
      const view = structured(
        await client.callTool({
          name: "list_relations",
          arguments: { file: AUTH, section_id: id },
        }),
      );
      expect(view.pending).toHaveLength(0);
    }
    await close();
  });
});

describe("M3 — a heading in a body is refused, and promoted on request", () => {
  it("write_section refuses a body containing a heading", async () => {
    const { client, close } = await connect(bundle.root);
    const res = await client.callTool({
      name: "write_section",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        body: "Intro.\n\n### Test 3\n\nthis is the content of test 2\n",
      },
    });
    expect(isError(res)).toBe(true);
    const err = structured(res).error as { code: string; message: string };
    expect(err.code).toBe("heading_in_body");
    expect(err.message).toContain("promote_heading");
    // Nothing was written.
    expect(await bundle.read(AUTH)).not.toContain("Test 3");
    await close();
  });

  it("promote_heading moves the text exactly once and keeps the parent id", async () => {
    const { client, close } = await connectAs(bundle.root, "human", {
      person: CONFIRMER,
    });
    const res = await client.callTool({
      name: "promote_heading",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        body: "Intro.\n\n### Test 3\n\nthis is the content of test 2\n",
      },
    });
    expect(isError(res)).toBe(false);
    const promoted = structured(res).promoted as {
      section_id: string;
      level: number;
    }[];
    expect(promoted).toHaveLength(1);
    expect(promoted[0]!.level).toBe(3); // deeper than the h2 parent → child

    const md = await bundle.read(AUTH);
    expect(md.split("content of test 2").length - 1).toBe(1);
    expect(md).toContain("{#sec-a01f22}"); // the parent kept its id

    // The new note is a child of the parent, in the meta file.
    const rels = structured(
      await client.callTool({
        name: "list_relations",
        arguments: { file: AUTH, section_id: promoted[0]!.section_id },
      }),
    ).relations as { rel: string; target: string }[];
    expect(rels.find((r) => r.rel === "parent")!.target).toBe(`${AUTH}#sec-a01f22`);

    // And it starts unreviewed, as anything nobody has confirmed must.
    const note = structured(await client.callTool({ name: "read_note", arguments: { file: AUTH } })).sections as {
      id: string;
      derived: { trust: string };
    }[];
    expect(note.find((s) => s.id === promoted[0]!.section_id)!.derived.trust).toBe("unconfirmed");
    await close();
  });

  it("refuses a promotion when the body has no heading", async () => {
    const { client, close } = await connect(bundle.root);
    const res = await client.callTool({
      name: "promote_heading",
      arguments: { file: AUTH, section_id: "sec-a01f22", body: "Just text." },
    });
    expect(isError(res)).toBe(true);
    expect(JSON.stringify(structured(res))).toContain("no heading");
    await close();
  });
});

describe("M3 — who may rewrite a body, and what that costs", () => {
  it("refuses an agent on a human_only section and says what to do instead", async () => {
    const { client, close } = await connect(bundle.root);
    const head = (await bundle.git(["rev-parse", "HEAD"])).trim();
    const res = await client.callTool({
      name: "write_section",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22", // human_only in the fixture
        body: "Rewritten by a machine.",
      },
    });
    expect(isError(res)).toBe(true);
    const message = JSON.stringify(structured(res));
    expect(message).toContain("maintained by humans");
    expect(message).toContain("superseded");
    expect((await bundle.git(["rev-parse", "HEAD"])).trim()).toBe(head);
    await close();
  });

  // Was: "keeps both versions and drops trust": the replaced text was copied
  // into the sidecar (`previous_body`). Git keeps it now; the header keeps
  // the commit that holds it (`previous`), and read_note serves the text to a
  // person; an agent never gets it (ADR 0110).
  it("keeps both versions and the confirmation stops counting when an agent may maintain the section", async () => {
    const human = await connectAs(bundle.root, "human", { person: CONFIRMER });
    await confirm(human.client, "sec-b1e8d4");
    await human.close();
    const confirmedAt = (await bundle.git(["rev-parse", "HEAD"])).trim();

    const { client, close } = await connect(bundle.root);
    await client.callTool({
      name: "write_section",
      arguments: {
        file: AUTH,
        section_id: "sec-b1e8d4",
        body: "The client timeout is 90 seconds.",
      },
    });

    const s = await sectionOf(bundle, AUTH, "sec-b1e8d4");
    expect(s.text).toContain("90 seconds");
    expect(s.state!.previous).toBe(confirmedAt);
    // The human entry is untouched — it now names an older text.
    expect(s.state!.verified).toHaveLength(1);
    expect(s.trust).toBe("confirmed_other_text");
    // The agent is told the state, and never the replaced text.
    const outline = structured(await client.callTool({ name: "read_note", arguments: { file: AUTH } }));
    const view = (outline.sections as { section_id: string; state: { trust: string } }[]).find(
      (x) => x.section_id === "sec-b1e8d4",
    );
    expect(view?.state.trust).toBe("confirmed_other_text");
    expect(JSON.stringify(outline)).not.toContain("30 seconds");
    await close();

    const editor = await connectAs(bundle.root, "human", { person: CONFIRMER });
    const forPerson = structured(await editor.client.callTool({ name: "read_note", arguments: { file: AUTH } }))
      .sections as { id: string; previous_body?: string }[];
    expect(forPerson.find((x) => x.id === "sec-b1e8d4")!.previous_body).toContain("30 seconds");
    await editor.close();
  });

  it("keeps the first replaced text when a second machine edit follows", async () => {
    const { client, close } = await connect(bundle.root);
    const seed = (await bundle.git(["rev-parse", "HEAD"])).trim();
    await client.callTool({
      name: "write_section",
      arguments: { file: AUTH, section_id: "sec-b1e8d4", body: "Second." },
    });
    await client.callTool({
      name: "write_section",
      arguments: { file: AUTH, section_id: "sec-b1e8d4", body: "Third." },
    });
    // The last text a human actually saw must survive both edits.
    expect((await sectionOf(bundle, AUTH, "sec-b1e8d4")).state!.previous).toBe(seed);
    await close();
  });

  it("a human's save is not a confirmation: the entry stands still", async () => {
    // A save does not add a verified entry: that is an attestation. The old
    // entry stays and no longer matches, which shows "confirmed, but not
    // this version".
    const { client, close } = await connectAs(bundle.root, "human", {
      person: CONFIRMER,
    });
    const res = await client.callTool({
      name: "write_section",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22", // confirmed 2026-07-13
        body: "The auth service issues short-lived tokens, reviewed today.",
      },
    });
    expect(isError(res)).toBe(false);
    const sc = structured(res);
    expect((sc.derived as { trust: string; last_reviewed: string }).trust).toBe("confirmed_other_text");
    expect((sc.derived as { last_reviewed: string }).last_reviewed).toBe("2026-07-13T00:00:00Z");
    expect((sc.state as { verified: unknown[] }).verified).toHaveLength(1);

    // And the queue can now say which of the two it is.
    const queue = structured(await client.callTool({ name: "list_review_queue", arguments: {} })).items as {
      section_id: string;
      reason: string;
    }[];
    const item = queue.find((i) => i.section_id === "sec-a01f22");
    expect(item?.reason).toBe("confirmed, but the text has changed since");
    await close();
  });

  it("`confirm: true` confirms the new text and settles both axes", async () => {
    // The counterpart. It is also the fix for a second route to a
    // confirmation that skipped `classification_confirmed_at`: a section
    // confirmed this way never entered a filtering space, and nothing said why.
    const { client, close } = await connectAs(bundle.root, "human", {
      person: CONFIRMER,
    });
    const sc = structured(
      await client.callTool({
        name: "write_section",
        arguments: {
          file: AUTH,
          section_id: "sec-a01f22",
          body: "Short-lived tokens, checked and vouched for.",
          confirm: true,
        },
      }),
    );
    expect((sc.derived as { trust: string }).trust).toBe("confirmed");
    const state = sc.state as {
      verified: { by: string }[];
      classification_confirmed_at?: string;
    };
    expect(state.verified).toHaveLength(2);
    expect(state.verified[1]!.by).toBe("human:mmuster");
    expect(state.classification_confirmed_at).toBeTruthy();

    const queue = structured(await client.callTool({ name: "list_review_queue", arguments: {} })).items as {
      section_id: string;
    }[];
    expect(queue.map((i) => i.section_id)).not.toContain("sec-a01f22");
    await close();
  });

  it("a human's save clears the machine's proposal", async () => {
    const agent = await connect(bundle.root);
    await agent.client.callTool({
      name: "write_section",
      arguments: {
        file: AUTH,
        section_id: "sec-b1e8d4",
        body: "Machine text.",
      },
    });
    await agent.close();
    expect((await sectionOf(bundle, AUTH, "sec-b1e8d4")).state!.previous).toBeDefined();

    const { client, close } = await connectAs(bundle.root, "human", {
      person: CONFIRMER,
    });
    await client.callTool({
      name: "write_section",
      arguments: { file: AUTH, section_id: "sec-b1e8d4", body: "Human text." },
    });
    expect((await sectionOf(bundle, AUTH, "sec-b1e8d4")).state!.previous).toBeUndefined();
    await close();
  });

  it("saving alone never confirms; `confirm` is a separate, explicit act", async () => {
    const { client, close } = await connectAs(bundle.root, "human", {
      person: CONFIRMER,
    });
    const plain = structured(
      await client.callTool({
        name: "write_section",
        arguments: {
          file: AUTH,
          section_id: "sec-b1e8d4", // unconfirmed in the fixture
          body: "Saved but not vouched for.",
        },
      }),
    ).derived as { trust: string };
    expect(plain.trust).toBe("unconfirmed");

    const confirmed = structured(
      await client.callTool({
        name: "write_section",
        arguments: {
          file: AUTH,
          section_id: "sec-b1e8d4",
          body: "Saved and vouched for.",
          confirm: true,
        },
      }),
    ).derived as { trust: string };
    expect(confirmed.trust).toBe("confirmed");
    await close();
  });

  it("an agent cannot confirm, whatever it passes", async () => {
    const { client, close } = await connect(bundle.root);
    const res = await client.callTool({
      name: "write_section",
      arguments: {
        file: AUTH,
        section_id: "sec-b1e8d4",
        body: "Machine text.",
        confirm: true,
      },
    });
    // The flag is ignored on the agent path — trust falls, it never rises.
    expect(isError(res)).toBe(false);
    expect((structured(res).derived as { trust: string }).trust).toBe("unconfirmed");
    expect((structured(res).state as { verified?: unknown }).verified).toBeUndefined();
    await close();
  });

  it("the vocabulary-writing tool is not even advertised to an agent", async () => {
    const agent = await connect(bundle.root);
    const agentTools = (await agent.client.listTools()).tools.map((t) => t.name);
    await agent.close();
    expect(agentTools).not.toContain("add_vocabulary_term");

    const human = await connectAs(bundle.root, "human", { person: CONFIRMER });
    const humanTools = (await human.client.listTools()).tools.map((t) => t.name);
    await human.close();
    expect(humanTools).toContain("add_vocabulary_term");
  });
});

describe("M3 — vocabulary: propose, then a human decides", () => {
  it("resolves a synonym instead of asking, and stores the primary term", async () => {
    const { client, close } = await connect(bundle.root);
    const res = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: AUTH,
        title: "Least privilege",
        body: "Grant the narrowest access that works.",
        type: "grundsatz", // a synonym of `principle`
        classification: "internal",
      },
    });
    expect(isError(res)).toBe(false);
    const state = structured(res).state as { type: string };
    expect(state.type).toBe("principle");
    await close();
  });

  it("writes nothing on an unknown type and returns the near misses", async () => {
    const { client, close } = await connect(bundle.root);
    const headBefore = (await bundle.git(["rev-parse", "HEAD"])).trim();
    const res = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: AUTH,
        title: "Rotation",
        body: "Rotate keys quarterly.",
        type: "guidelines",
        classification: "internal",
      },
    });
    expect(isError(res)).toBe(true);
    const proposal = structured(res).vocabulary_proposal as {
      near_misses: { term: string }[];
      known_terms: string[];
    };
    expect(proposal.near_misses[0]!.term).toBe("guideline");
    expect(proposal.known_terms).toContain("principle");
    expect((await bundle.git(["rev-parse", "HEAD"])).trim()).toBe(headBefore);
    await close();
  });

  it("an agent may not add a term, only propose it", async () => {
    const { client, close } = await connect(bundle.root);
    const res = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: AUTH,
        title: "Rotation",
        body: "Rotate keys quarterly.",
        type: "policy",
        classification: "internal",
        type_decision: { kind: "create_new" },
      },
    });
    expect(isError(res)).toBe(true);
    expect(JSON.stringify(structured(res))).toContain("only a human");
    await close();
  });

  it("a human can file the new term as a synonym, in the same commit as its first use", async () => {
    const { client, close } = await connectAs(bundle.root, "human", {
      person: CONFIRMER,
    });
    const res = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: AUTH,
        title: "Rotation",
        body: "Rotate keys quarterly.",
        type: "richtlinie",
        classification: "internal",
        type_decision: { kind: "synonym_of", term: "guideline" },
      },
    });
    expect(isError(res)).toBe(false);
    expect((structured(res).state as { type: string }).type).toBe("guideline");

    const vocab = await bundle.read("schema/vocabulary.md");
    expect(vocab).toContain("richtlinie");
    // One commit carries the term and the section that needed it.
    const files = await bundle.git(["show", "--name-only", "--format=", "HEAD"]);
    expect(files).toContain("schema/vocabulary.md");
    expect(files).toContain(AUTH);
    await close();
  });

  it("a human can add a genuinely new term, and it is usable immediately", async () => {
    const { client, close } = await connectAs(bundle.root, "human", {
      person: CONFIRMER,
    });
    const added = await client.callTool({
      name: "add_vocabulary_term",
      arguments: {
        kind: "type",
        term: "runbook",
        description: "Steps to carry out an operation.",
        default_tier: "informational",
      },
    });
    expect(isError(added)).toBe(false);

    const used = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: AUTH,
        title: "Key rotation runbook",
        body: "Rotate, verify, publish.",
        type: "runbook",
        classification: "internal",
      },
    });
    expect(isError(used)).toBe(false);
    expect((structured(used).state as { type: string }).type).toBe("runbook");
    await close();
  });

  it("propose_vocabulary_term writes nothing and reports what it matched on", async () => {
    const { client, close } = await connect(bundle.root);
    const head = (await bundle.git(["rev-parse", "HEAD"])).trim();
    const res = await client.callTool({
      name: "propose_vocabulary_term",
      arguments: { kind: "type", term: "grundsatz" },
    });
    expect(structured(res).resolved_to).toBe("principle");
    expect((await bundle.git(["rev-parse", "HEAD"])).trim()).toBe(head);
    await close();
  });

  // ADR 0044: every relation has a name read from its target.
  it("a new relation without its reverse name is refused, add and propose", async () => {
    const human = await connectAs(bundle.root, "human", { person: CONFIRMER });
    const added = await human.client.callTool({
      name: "add_vocabulary_term",
      arguments: { kind: "relation", term: "loest_ab" },
    });
    expect(isError(added)).toBe(true);
    expect(JSON.stringify(structured(added))).toMatch(/vocab_reverse_required/);
    await human.close();

    const agent = await connect(bundle.root);
    const proposed = await agent.client.callTool({
      name: "propose_vocabulary_term",
      arguments: { kind: "relation", term: "loest_ab" },
    });
    expect(isError(proposed)).toBe(true);
    await agent.close();
  });

  it("list_vocabulary names each relation's reverse; a new one keeps it", async () => {
    const { client, close } = await connectAs(bundle.root, "human", {
      person: CONFIRMER,
    });
    const added = await client.callTool({
      name: "add_vocabulary_term",
      arguments: { kind: "relation", term: "loest_ab", reverse: "abgelöst von" },
    });
    expect(isError(added)).toBe(false);
    const listed = await client.callTool({ name: "list_vocabulary", arguments: {} });
    const terms = structured(listed).terms as { term: string; reverse?: string }[];
    expect(terms.find((t) => t.term === "loest_ab")?.reverse).toBe("abgelöst von");
    expect(terms.find((t) => t.term === "see_also")?.reverse).toBe("see also");
    await close();
  });
});
