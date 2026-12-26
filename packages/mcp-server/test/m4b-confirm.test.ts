import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { buildServer } from "../src/server.js";
import {
  actorAsPerson,
  type Bundle,
  CONFIRMER,
  confirmedBy,
  makeBundle,
  noteText,
  REPO_MD,
  sectionOf,
  seenNow,
} from "./helpers.js";

/**
 * `confirm_section`, the write side of §E1. Without it, a filtering trust space
 * could never receive a newly created section. These tests cover that
 * end-to-end consequence.
 */

const NOTE = "internal/guidelines/neu.md";
const BODY = "Reisekosten werden bis 80 Euro pro Nacht erstattet.";
// The content is confirmed by a person; the level is not: a human entry for
// exactly this text.
const MD = noteText({
  type: "guideline",
  title: "Neue Regel",
  body: `## Erstattung {#sec-f00001}\n\n${BODY}`,
  sections: [{ id: "sec-f00001", verified: [confirmedBy(BODY)] }],
});
// The same, never read by anybody.
const MD_UNREAD = noteText({
  type: "guideline",
  title: "Neue Regel",
  body: `## Erstattung {#sec-f00001}\n\n${BODY}`,
  sections: [{ id: "sec-f00001" }],
});
const POLICY = `---
type: schema
trust_spaces:
  - name: local
    max_classification: secret
  - name: cloud
    max_classification: internal
    cloud_access: read_write
---

## Trust spaces
`;

let bundle: Bundle;
afterEach(async () => {
  await bundle?.cleanup();
});

async function connect(over: {
  actor?: "agent" | "human";
  trustSpace?: string;
}): Promise<{ client: Client; close: () => Promise<void> }> {
  const asker = (over.actor ?? "human") === "human" ? CONFIRMER : await actorAsPerson(bundle.root, "agent");
  const server = buildServer({
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor: over.actor ?? "human",
    ...(over.trustSpace ? { trustSpace: over.trustSpace } : {}),
    // Confirming needs a signed-in person (ADR 0014); since ADR 0051 every
    // server has one, the agent the actor as a person (actorAsPerson).
    currentPerson: () => asker,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "confirm-test", version: "0.0.0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

async function call(
  c: { client: Client },
  name: string,
  args: Record<string, unknown>,
): Promise<{
  isError: boolean;
  structured: Record<string, unknown>;
  text: string;
}> {
  const res = (await c.client.callTool({ name, arguments: args })) as {
    isError?: boolean;
    structuredContent?: Record<string, unknown>;
    content?: { text?: string }[];
  };
  return {
    isError: res.isError === true,
    structured: res.structuredContent ?? {},
    text: (res.content ?? []).map((x) => x.text ?? "").join("\n"),
  };
}

async function seed(md: string = MD): Promise<void> {
  bundle = await makeBundle();
  await bundle.write(NOTE, md);
  await bundle.write("schema/trust-spaces.md", POLICY);
  await bundle.write("schema/repo.md", REPO_MD);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "seed"]);
}

async function findsInCloud(query: string): Promise<boolean> {
  const cloud = await connect({ actor: "agent", trustSpace: "cloud" });
  try {
    const { structured } = await call(cloud, "search_knowledge", {
      query,
      limit: 20,
    });
    const hits = (structured.hits as { section_id?: string }[]) ?? [];
    return hits.some((h) => h.section_id === "sec-f00001");
  } finally {
    await cloud.close();
  }
}

describe("without a confirmation, new knowledge never reaches a filtering space", () => {
  it("is invisible to the cloud endpoint before confirmation", async () => {
    // The state the system was permanently in before this tool existed. The
    // section is `internal`, well under the cloud ceiling — and still absent,
    // because nobody attested to the level.
    await seed();
    expect(await findsInCloud("Reisekosten erstattet")).toBe(false);
  });

  it("becomes visible after a human confirms it", async () => {
    // The end-to-end claim. Everything else in this file supports this line.
    await seed();
    const editor = await connect({ actor: "human" });
    try {
      const r = await call(editor, "confirm_section", {
        file: NOTE,
        section_id: "sec-f00001",
        seen_hash: await seenNow(bundle.root, NOTE, "sec-f00001"),
        seen_classification: "internal",
      });
      expect(r.isError).toBe(false);
      expect(String(r.structured.classification_confirmed_at)).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    } finally {
      await editor.close();
    }
    expect(await findsInCloud("Reisekosten erstattet")).toBe(true);
  });

  it("writes the timestamp into the note's own header, where the export reads it too", async () => {
    await seed();
    const editor = await connect({ actor: "human" });
    try {
      await call(editor, "confirm_section", {
        file: NOTE,
        section_id: "sec-f00001",
        seen_hash: await seenNow(bundle.root, NOTE, "sec-f00001"),
        seen_classification: "internal",
      });
    } finally {
      await editor.close();
    }
    expect((await sectionOf(bundle, NOTE, "sec-f00001")).state!.classification_confirmed_at).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/,
    );
  });
});

describe("the confirmation is never a machine statement", () => {
  it("is not offered to an agent at all", async () => {
    // Absence, not refusal. `human_only` in the registry, so a model-facing
    // endpoint does not list it.
    await seed();
    const agent = await connect({ actor: "agent" });
    try {
      const names = (await agent.client.listTools()).tools.map((t) => t.name);
      expect(names).not.toContain("confirm_section");
    } finally {
      await agent.close();
    }
  });

  it("refuses an agent that reaches the operation anyway", async () => {
    // Belt and braces, and worth having: an agent-written confirmation would be
    // indistinguishable from a human one afterwards. The failure would be
    // silent, which is the kind worth a second check.
    await seed();
    const { confirmSectionOp } = await import("../src/operations.js");
    const { BundleFileSystem } = await import("../src/fs-adapter.js");
    const { SystemGit } = await import("../src/git-adapter.js");
    await expect(
      confirmSectionOp(
        new BundleFileSystem(bundle.root),
        new SystemGit(bundle.root),
        { name: "t", email: "t@taflux.test" },
        undefined,
        "agent",
        { file: NOTE, section_id: "sec-f00001", seen_hash: await seenNow(bundle.root, NOTE, "sec-f00001") },
      ),
    ).rejects.toThrow(/human-only/);
  });

  // Was: the key was stripped by the schema and the call silently did
  // nothing ("asserted on the outcome, since no error occurs"). The patch
  // schema is strict now (Pflichtfall 10): the call is refused, so the agent
  // learns it was refused instead of believing it was stored.
  it("refuses an agent patching the field through set_section_state", async () => {
    await seed();
    const before = await bundle.read(NOTE);
    const agent = await connect({ actor: "agent" });
    try {
      const r = await call(agent, "set_section_state", {
        file: NOTE,
        section_id: "sec-f00001",
        patch: { classification_confirmed_at: "2026-05-01T09:00:00Z" },
      });
      expect(r.isError).toBe(true);
    } finally {
      await agent.close();
    }
    expect(await bundle.read(NOTE)).toBe(before);
    expect(await findsInCloud("Reisekosten erstattet")).toBe(false);
  });
});

describe("a confirmation attests to one level, not to the section forever", () => {
  it("an agent's raise takes effect at once without touching the record", async () => {
    // An agent's raise is a proposal, folded fail-closed while pending. Both
    // halves are asserted together: the record must stay intact (no
    // contradiction between trust and level confirmation) and the section must
    // leave the cloud index (no leak).
    await seed();
    const editor = await connect({ actor: "human" });
    try {
      await call(editor, "confirm_section", {
        file: NOTE,
        section_id: "sec-f00001",
        seen_hash: await seenNow(bundle.root, NOTE, "sec-f00001"),
        seen_classification: "internal",
      });
    } finally {
      await editor.close();
    }
    expect(await findsInCloud("Reisekosten erstattet")).toBe(true);

    const agent = await connect({ actor: "agent" });
    try {
      const r = await call(agent, "set_section_state", {
        file: NOTE,
        section_id: "sec-f00001",
        patch: { classification: "secret" },
        reason: "names an unannounced acquisition",
      });
      expect(r.isError).toBe(false);
    } finally {
      await agent.close();
    }

    const line = (await sectionOf(bundle, NOTE, "sec-f00001")).state!;
    // What a person wrote is still what is written down.
    expect(line.classification_confirmed_at).toBeTruthy();
    expect(line.classification).toBe("internal");
    // And the machine's question sits next to it, with its reason.
    expect(line.proposed_changes![0]!.reason).toBe("names an unannounced acquisition");
    // The fold does the work.
    expect(await findsInCloud("Reisekosten erstattet")).toBe(false);
  });

  it("the pending question reaches the top of the review queue", async () => {
    // A proposal is the only queue item that costs something while it waits:
    // the fold holds the section out of every filtering space until somebody
    // answers. An unanswered one is a quiet loss of reach, not a growing
    // backlog — which is why it outranks the tier and why it does not expire.
    await seed();
    const agent = await connect({ actor: "agent" });
    try {
      await call(agent, "set_section_state", {
        file: NOTE,
        section_id: "sec-f00001",
        patch: { classification: "secret" },
        reason: "names an unannounced acquisition",
      });
    } finally {
      await agent.close();
    }

    const editor = await connect({ actor: "human" });
    try {
      const queue = (await call(editor, "list_review_queue", {})).structured.items as {
        section_id: string;
        reason: string;
        reason_code: string;
      }[];
      expect(queue[0]?.section_id).toBe("sec-f00001");
      expect(queue[0]?.reason).toContain("classification → secret");
      expect(queue[0]?.reason_code).toBe("proposal");

      // Answering it — either way — settles it and restores the section.
      await call(editor, "confirm_section", {
        file: NOTE,
        section_id: "sec-f00001",
        seen_hash: await seenNow(bundle.root, NOTE, "sec-f00001"),
        seen_classification: "internal",
      });
      const after = (await call(editor, "list_review_queue", {})).structured.items as { section_id: string }[];
      expect(after.map((i) => i.section_id)).not.toContain("sec-f00001");
    } finally {
      await editor.close();
    }
    expect(await findsInCloud("Reisekosten erstattet")).toBe(true);
  });

  it("a human lowering the level dates that decision, and it takes effect at once", async () => {
    // A human lowering the level confirms the new level with a fresh stamp, so
    // the section reaches the cloud as intended without a second step.
    await seed();
    const editor = await connect({ actor: "human" });
    try {
      await call(editor, "confirm_section", {
        file: NOTE,
        section_id: "sec-f00001",
        seen_hash: await seenNow(bundle.root, NOTE, "sec-f00001"),
        seen_classification: "internal",
      });
      const r = await call(editor, "set_section_state", {
        file: NOTE,
        section_id: "sec-f00001",
        patch: { classification: "public" },
      });
      expect(r.isError).toBe(false);
      const state = r.structured.state as Record<string, string>;
      expect(state.classification).toBe("public");
      expect(state.classification_confirmed_at).toBeTruthy();
    } finally {
      await editor.close();
    }
    expect(await findsInCloud("Reisekosten erstattet")).toBe(true);
  });

  it("but a lowering is still refused for an agent", async () => {
    // The half that keeps the clause above from being a hole. The direction that
    // moves content into cloud reach stays a deliberate human act; it is not
    // proposable either, because a wish in a queue holds nothing shut.
    await seed();
    const agent = await connect({ actor: "agent" });
    try {
      const r = await call(agent, "set_section_state", {
        file: NOTE,
        section_id: "sec-f00001",
        patch: { classification: "public" },
      });
      expect(r.isError).toBe(true);
      expect(r.text).toMatch(/human-only/);
    } finally {
      await agent.close();
    }
  });

  it("survives a change that is not a change of level", async () => {
    // The counterpart that makes the two above mean something: revocation must
    // be tied to the level, not to any edit. Otherwise every tier change would
    // silently drop a section out of every open space.
    await seed();
    const editor = await connect({ actor: "human" });
    try {
      await call(editor, "confirm_section", {
        file: NOTE,
        section_id: "sec-f00001",
        seen_hash: await seenNow(bundle.root, NOTE, "sec-f00001"),
        seen_classification: "internal",
      });
      await call(editor, "set_section_state", {
        file: NOTE,
        section_id: "sec-f00001",
        patch: { tier: "recommended" },
      });
    } finally {
      await editor.close();
    }
    expect((await sectionOf(bundle, NOTE, "sec-f00001")).state!.classification_confirmed_at).toBeTruthy();
    expect(await findsInCloud("Reisekosten erstattet")).toBe(true);
  });
});

// Was: "trust: confirmed attests to both — §E1 as corrected", through a
// human `set_section_state` with `trust: confirmed`. Confirming is one act,
// `confirm_section`: the text always, and the level when the person saw it.
describe("one confirmation attests to the text and the level it saw — §E1", () => {
  it("writes the level stamp along with the text's entry, from one act", async () => {
    // Two separate acts would allow a section that looks reviewed but stays
    // outside every filtering space.
    await seed(MD_UNREAD);
    const editor = await connect({ actor: "human" });
    try {
      const r = await call(editor, "confirm_section", {
        file: NOTE,
        section_id: "sec-f00001",
        seen_hash: await seenNow(bundle.root, NOTE, "sec-f00001"),
        seen_classification: "internal",
      });
      expect(r.isError).toBe(false);
    } finally {
      await editor.close();
    }
    const s = await sectionOf(bundle, NOTE, "sec-f00001");
    expect(s.trust).toBe("confirmed");
    expect(s.state!.classification_confirmed_at).toBeTruthy();
    // …and the section is in the cloud space, from that one act.
    expect(await findsInCloud("Reisekosten erstattet")).toBe(true);
  });

  it("does not stamp a level the person did not see as stored", async () => {
    await seed(MD_UNREAD);
    const editor = await connect({ actor: "human" });
    try {
      await call(editor, "confirm_section", {
        file: NOTE,
        section_id: "sec-f00001",
        seen_hash: await seenNow(bundle.root, NOTE, "sec-f00001"),
        seen_classification: "public",
      });
    } finally {
      await editor.close();
    }
    const s = await sectionOf(bundle, NOTE, "sec-f00001");
    expect(s.trust).toBe("confirmed");
    expect(s.state!.classification_confirmed_at).toBeUndefined();
    expect(await findsInCloud("Reisekosten erstattet")).toBe(false);
  });

  it("does not fabricate a confirmation for any other patch", async () => {
    // A tier change is not a review.
    await seed();
    const editor = await connect({ actor: "human" });
    try {
      await call(editor, "set_section_state", {
        file: NOTE,
        section_id: "sec-f00001",
        patch: { tier: "recommended" },
      });
    } finally {
      await editor.close();
    }
    const s = await sectionOf(bundle, NOTE, "sec-f00001");
    expect(s.state!.classification_confirmed_at).toBeUndefined();
    expect(s.state!.verified).toHaveLength(1);
  });

  it("dates the confirmation, so the queue can ask for a re-review", async () => {
    // The timestamp is the moment of the confirmation. Its job is to let
    // `list_review_queue` ask "confirmed since when" — a review process that
    // never revisits has a growing blind spot.
    await seed();
    const editor = await connect({ actor: "human" });
    try {
      await call(editor, "confirm_section", {
        file: NOTE,
        section_id: "sec-f00001",
        seen_hash: await seenNow(bundle.root, NOTE, "sec-f00001"),
        seen_classification: "internal",
      });

      // Confirmed just now: not in the queue at all.
      const fresh = await call(editor, "list_review_queue", {});
      expect(JSON.stringify(fresh.structured)).not.toContain("sec-f00001");

      // Asked for anything not confirmed since tomorrow: it is back.
      const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
      const stale = await call(editor, "list_review_queue", {
        since: tomorrow,
      });
      const items = (stale.structured.items as Record<string, unknown>[]) ?? [];
      const item = items.find((i) => i.section_id === "sec-f00001");
      expect(item).toBeDefined();
      expect(item!.stale_confirmation).toBe(true);
      expect(item!.trust).toBe("confirmed");
    } finally {
      await editor.close();
    }
  });

  it("lists a never-confirmed section under `since` as well", async () => {
    await seed();
    const editor = await connect({ actor: "human" });
    try {
      const r = await call(editor, "list_review_queue", {
        since: "2020-01-01T00:00:00Z",
      });
      const items = (r.structured.items as Record<string, unknown>[]) ?? [];
      const item = items.find((i) => i.section_id === "sec-f00001");
      expect(item).toBeDefined();
      expect(item!.classification_confirmed_at).toBeUndefined();
    } finally {
      await editor.close();
    }
  });
});

describe("the confirmation entry is the server's to write, never the caller's", () => {
  // Was: "an agent's last_reviewed never reaches the record" (stripped by the
  // schema, refused by applyStateChange). The strict schema refuses the
  // whole patch now; the record is untouched.
  it("an agent's date or entry never reaches the record", async () => {
    await seed();
    const before = await bundle.read(NOTE);
    const agent = await connect({ actor: "agent" });
    try {
      for (const patch of [
        { last_reviewed: "2099-01-01", tier: "recommended" },
        {
          verified: [{ by: "human:x", at: "2099-01-01T00:00:00Z", hash: "sha256:00" }],
        },
      ]) {
        const r = await call(agent, "set_section_state", {
          file: NOTE,
          section_id: "sec-f00001",
          patch,
        });
        expect(r.isError).toBe(true);
      }
    } finally {
      await agent.close();
    }
    expect(await bundle.read(NOTE)).toBe(before);
  });

  it("a human's confirmation is dated by the server, attributed and anchored", async () => {
    await seed(MD_UNREAD);
    const editor = await connect({ actor: "human" });
    try {
      // The tool has no date field at all: a mistyped or copy-pasted date
      // cannot become an attestation.
      const r = await call(editor, "confirm_section", {
        file: NOTE,
        section_id: "sec-f00001",
        seen_hash: await seenNow(bundle.root, NOTE, "sec-f00001"),
        at: "2099-01-01T00:00:00Z",
      });
      expect(r.isError).toBe(false);
      const entry = (
        r.structured.state as {
          verified: { by: string; at: string; hash: string }[];
        }
      ).verified[0]!;
      expect(entry.at.slice(0, 10)).toBe(new Date().toISOString().slice(0, 10));
      expect(entry.by).toBe("human:mmuster");
      expect(entry.hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    } finally {
      await editor.close();
    }
  });
});

describe("the queue can tell 'never looked at' from 'looked at a while ago'", () => {
  it("reports last_reviewed as evidence, and reports the server's date only", async () => {
    // Kept in one test so the safety half (the caller cannot choose the date)
    // cannot be dropped while the useful half stays.
    await seed(MD_UNREAD);
    const editor = await connect({ actor: "human" });
    try {
      // A section nobody has read: no entry at all.
      const never = await call(editor, "list_review_queue", {});
      const a = ((never.structured.items as Record<string, unknown>[]) ?? []).find(
        (i) => i.section_id === "sec-f00001",
      );
      expect(a).toBeDefined();
      expect(a!.last_reviewed).toBeUndefined();
      expect(String(a!.reason)).toContain("never confirmed");

      // Now a person reviews it — and passes a date of their own choosing.
      await call(editor, "confirm_section", {
        file: NOTE,
        section_id: "sec-f00001",
        seen_hash: await seenNow(bundle.root, NOTE, "sec-f00001"),
        seen_classification: "internal",
        at: "2099-01-01T00:00:00Z",
      });
      const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
      const later = await call(editor, "list_review_queue", {
        since: tomorrow,
      });
      const b = ((later.structured.items as Record<string, unknown>[]) ?? []).find(
        (i) => i.section_id === "sec-f00001",
      );
      expect(b).toBeDefined();
      // Reported, so the view can put it in the fourth pile …
      expect(String(b!.last_reviewed).slice(0, 10)).toBe(new Date().toISOString().slice(0, 10));
      // … and not the date the caller asked for.
      expect(JSON.stringify(later.structured)).not.toContain("2099-01-01");
    } finally {
      await editor.close();
    }
  });
});

describe("refusing a proposal is a write, not an omission", () => {
  it("re-writing the level that is already there settles the question", async () => {
    // Refusing a proposal must write something: a pending proposal keeps the
    // section out of every filtering space. Asserted together: the proposal is
    // gone and the section is reachable again.
    await seed();
    const agent = await connect({ actor: "agent" });
    try {
      await call(agent, "set_section_state", {
        file: NOTE,
        section_id: "sec-f00001",
        patch: { classification: "secret" },
        reason: "names an unannounced acquisition",
      });
    } finally {
      await agent.close();
    }
    expect(await findsInCloud("Reisekosten erstattet")).toBe(false);

    const editor = await connect({ actor: "human" });
    try {
      // Confirm it first, so the section is otherwise fit for the cloud space:
      // this test is about the proposal, not about the confirmation.
      await call(editor, "confirm_section", {
        file: NOTE,
        section_id: "sec-f00001",
        seen_hash: await seenNow(bundle.root, NOTE, "sec-f00001"),
        seen_classification: "internal",
      });
      const agent2 = await connect({ actor: "agent" });
      try {
        await call(agent2, "set_section_state", {
          file: NOTE,
          section_id: "sec-f00001",
          patch: { classification: "secret" },
          reason: "asking again",
        });
      } finally {
        await agent2.close();
      }
      expect(await findsInCloud("Reisekosten erstattet")).toBe(false);

      // The refusal: the level that is already on disk, written by a human.
      const r = await call(editor, "set_section_state", {
        file: NOTE,
        section_id: "sec-f00001",
        patch: { classification: "internal" },
      });
      expect(r.isError).toBe(false);
      const queue = await call(editor, "list_review_queue", {});
      expect(JSON.stringify(queue.structured)).not.toContain("proposed_changes");
    } finally {
      await editor.close();
    }
    expect(await findsInCloud("Reisekosten erstattet")).toBe(true);
  });
});
