import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { makeBundle, noteText, confirmedBy, type Bundle, actorAsPerson } from "./helpers.js";
import { buildServer, readConfig } from "../src/server.js";

/**
 * The endpoint is the space, and the client does not choose it (Milestone 4b,
 * point 2): set once at startup, unreachable from the wire, fail-closed when
 * unset.
 */

const SECRET_NOTE = "internal/guidelines/kuendigung.md";

const STANDARD =
  "Die ordentliche Kündigungsfrist beträgt drei Monate zum Quartalsende.";
const SPECIAL =
  "Für diese Person gilt abweichend eine Kündigungsfrist von zwölf Monaten.";
const DRAFT =
  "Ein Entwurf zur Kündigungsfrist, den noch niemand eingestuft hat.";
const AT = "2026-05-01T09:00:00Z";

// A Markdown file plus a `.meta.yaml` sidecar before taflux-okf/1; the same
// state in the header now: all three confirmed by a human, the third without
// a confirmed level.
const SECRET_MD = noteText({
  type: "guideline",
  title: "Kündigungsfristen",
  body:
    `## Standardfrist {#sec-c10001}\n\n${STANDARD}\n\n` +
    `## Sondervereinbarung {#sec-c10002}\n\n${SPECIAL}\n\n` +
    `## Entwurf Neufassung {#sec-c10003}\n\n${DRAFT}`,
  sections: [
    {
      id: "sec-c10001",
      tier: "binding",
      classification_confirmed_at: AT,
      verified: [confirmedBy(STANDARD, AT)],
    },
    {
      id: "sec-c10002",
      tier: "binding",
      classification: "secret",
      classification_confirmed_at: AT,
      verified: [confirmedBy(SPECIAL, AT)],
    },
    { id: "sec-c10003", tier: "binding", verified: [confirmedBy(DRAFT, AT)] },
  ],
});

const POLICY = `---
type: schema
trust_spaces:
  - name: local
    max_classification: secret
    description: In-house model. Holds the whole tree.
  - name: cloud
    max_classification: internal
    cloud_access: read_write
---

## Trust spaces
`;

let bundle: Bundle;

async function connectInSpace(
  root: string,
  trustSpace: string | undefined,
  actor: "agent" | "human" = "agent",
): Promise<{ client: Client; close: () => Promise<void> }> {
  const asker = await actorAsPerson(root, actor);
  const server = buildServer({
    currentPerson: () => asker,
    bundleRoot: root,
    author: { name: "t", email: "t@taflux.test" },
    actor,
    ...(trustSpace ? { trustSpace } : {}),
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "space-test", version: "0.0.0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

interface SearchOut {
  hits?: {
    section_id: string;
    body?: string;
    summary?: string;
    title: string;
  }[];
  toc?: { file: string; sections: { section_id: string }[] }[];
}

async function search(client: Client, query: string): Promise<SearchOut> {
  const res = (await client.callTool({
    name: "search_knowledge",
    arguments: { query, limit: 20 },
  })) as { structuredContent?: SearchOut; content?: { text: string }[] };
  return res.structuredContent ?? {};
}

beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write(SECRET_NOTE, SECRET_MD);
  await bundle.write("schema/trust-spaces.md", POLICY);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "policy + note"]);
});
afterEach(async () => {
  await bundle.cleanup();
});

describe("two instances, one knowledge base", () => {
  it("answer the same query with different hit sets", async () => {
    const local = await connectInSpace(bundle.root, "local");
    const cloud = await connectInSpace(bundle.root, "cloud");
    try {
      const q = "Kündigungsfrist Sondervereinbarung zwölf Monaten";
      const localIds =
        (await search(local.client, q)).hits?.map((h) => h.section_id) ?? [];
      const cloudIds =
        (await search(cloud.client, q)).hits?.map((h) => h.section_id) ?? [];

      expect(localIds).toContain("sec-c10002");
      expect(cloudIds).not.toContain("sec-c10002");
      // The unconfirmed classification is omitted from the cloud space too.
      expect(localIds).toContain("sec-c10003");
      expect(cloudIds).not.toContain("sec-c10003");
      // …and the ordinary section is served by both, so the difference is the
      // filter and not a broken index.
      expect(localIds).toContain("sec-c10001");
      expect(cloudIds).toContain("sec-c10001");
    } finally {
      await local.close();
      await cloud.close();
    }
  });

  it("the protected text appears nowhere in the open instance's answer", async () => {
    // Not just "not among the hits": the staged delivery also ships a ToC of
    // sibling section ids and one-line summaries, and either would carry the
    // hidden section's id or its first sentence out of the space.
    const cloud = await connectInSpace(bundle.root, "cloud");
    try {
      for (const q of [
        "Kündigungsfrist",
        "Sondervereinbarung",
        "zwölf Monaten",
        "Entwurf Neufassung",
      ]) {
        const res = (await cloud.client.callTool({
          name: "search_knowledge",
          arguments: { query: q, limit: 20 },
        })) as { structuredContent?: unknown; content?: { text: string }[] };
        const blob =
          JSON.stringify(res.structuredContent ?? {}) +
          (res.content ?? []).map((c) => c.text).join("\n");
        expect(blob).not.toContain("sec-c10002");
        expect(blob).not.toContain("sec-c10003");
        expect(blob).not.toContain("zwölf Monaten");
      }
    } finally {
      await cloud.close();
    }
  });

  it("a loop cannot pull the section in by asking for it directly", async () => {
    // The retrieval index is the boundary; read_section reads the working tree,
    // which is deliberately not what this milestone protects. The claim under
    // test is the narrow one the concept makes: no number of retrieval calls
    // finds what is not in the index.
    const cloud = await connectInSpace(bundle.root, "cloud");
    try {
      for (let i = 0; i < 5; i++) {
        const hits =
          (await search(cloud.client, `Kündigung Variante ${i}`)).hits ?? [];
        expect(hits.map((h) => h.section_id)).not.toContain("sec-c10002");
      }
    } finally {
      await cloud.close();
    }
  });
});

describe("the space is server-set and fail-closed", () => {
  it("defaults to the most closed space when TAFLUX_TRUST_SPACE is absent", async () => {
    const conn = await connectInSpace(bundle.root, undefined);
    try {
      const ids =
        (
          await search(conn.client, "Sondervereinbarung zwölf Monaten")
        ).hits?.map((h) => h.section_id) ?? [];
      expect(ids).toContain("sec-c10002");
    } finally {
      await conn.close();
    }
  });

  it("falls to the most closed space on an unknown name, never the most open", async () => {
    const conn = await connectInSpace(bundle.root, "clould");
    try {
      const ids =
        (
          await search(conn.client, "Sondervereinbarung zwölf Monaten")
        ).hits?.map((h) => h.section_id) ?? [];
      expect(ids).toContain("sec-c10002");
    } finally {
      await conn.close();
    }
  });

  it("offers the client no way to name a space", async () => {
    const cloud = await connectInSpace(bundle.root, "cloud");
    try {
      const { tools } = await cloud.client.listTools();
      const search = tools.find((t) => t.name === "search_knowledge");
      const props = Object.keys(
        (search?.inputSchema as { properties?: Record<string, unknown> })
          ?.properties ?? {},
      );
      expect(props).not.toContain("trust_space");
      expect(props).not.toContain("space");
      // And an argument smuggled in anyway changes nothing.
      const res = (await cloud.client.callTool({
        name: "search_knowledge",
        arguments: { query: "zwölf Monaten", trust_space: "local", limit: 20 },
      })) as { structuredContent?: SearchOut };
      expect(
        (res.structuredContent?.hits ?? []).map((h) => h.section_id),
      ).not.toContain("sec-c10002");
    } finally {
      await cloud.close();
    }
  });

  it("readConfig reads TAFLUX_TRUST_SPACE and leaves it unset when blank", () => {
    const base = {
      TAFLUX_BUNDLE_ROOT: bundle.root,
      TAFLUX_GIT_AUTHOR_NAME: "t",
      TAFLUX_GIT_AUTHOR_EMAIL: "t@taflux.test",
      // Since ADR 0051 readConfig refuses a start without a known person.
      TAFLUX_SINGLE_PERSON_ID: "tester",
      TAFLUX_SINGLE_PERSON_NAME: "Tester",
      TAFLUX_SINGLE_PERSON_GROUPS: "everyone",
    };
    expect(
      readConfig({ ...base, TAFLUX_TRUST_SPACE: "cloud" }).trustSpace,
    ).toBe("cloud");
    expect(
      readConfig({ ...base, TAFLUX_TRUST_SPACE: "  " }).trustSpace,
    ).toBeUndefined();
    expect(readConfig(base).trustSpace).toBeUndefined();
    expect(readConfig({ ...base, TAFLUX_ACTOR: "human" }).actor).toBe("human");
    expect(readConfig(base).actor).toBeUndefined();
  });
});

describe("rebuild_index across spaces", () => {
  // Since 2026-11-20 every rebuild is a full pass of the index service,
  // which reads every space; the endpoint only asks for it. Until then the
  // most closed endpoint rebuilt every space itself and reported per space
  // how many sections it left out (`omitted`); the pass reports how many it
  // holds, and the difference says the same.
  it("rebuilds every configured space from the most closed endpoint", async () => {
    const conn = await connectInSpace(bundle.root, "local", "human");
    try {
      const res = (await conn.client.callTool({
        name: "rebuild_index",
        arguments: {},
      })) as {
        structuredContent?: { spaces?: { space: string; sections: number }[] };
      };
      const spaces = res.structuredContent?.spaces ?? [];
      expect(spaces.map((s) => s.space)).toEqual(["local", "cloud"]);
      // Two sections of this note are left out of the cloud index: one above
      // the ceiling, one with an unconfirmed classification.
      expect(
        spaces.find((s) => s.space === "local")!.sections -
          spaces.find((s) => s.space === "cloud")!.sections,
      ).toBeGreaterThanOrEqual(2);
    } finally {
      await conn.close();
    }
  });

  // What held until 2026-11-20: a filtered endpoint rebuilt only its own
  // index; then, behind the index service, it was told its own space only
  // (the size of a more closed space is itself something it must not
  // learn). Since Entscheid 24 it calls nothing in the closed area at all:
  // «neu einlesen» is refused there, and the refusal names no space and no
  // count.
  it("a filtered endpoint cannot start a pass and learns nothing", async () => {
    const conn = await connectInSpace(bundle.root, "cloud", "human");
    try {
      // Since Schritt 11 (2026-11-20) not even offered: administration is
      // done in the editor. Before, it was offered and refused.
      const names = (await conn.client.listTools()).tools.map((t) => t.name);
      expect(names).not.toContain("rebuild_index");
      expect(names).not.toContain("reset_knowledge");
    } finally {
      await conn.close();
    }
  });
});

describe("no policy document", () => {
  it("means one space that holds everything and omits nothing", async () => {
    const plain = await makeBundle();
    try {
      await plain.write(SECRET_NOTE, SECRET_MD);
      await plain.git(["add", "-A"]);
      await plain.git(["commit", "-q", "-m", "note"]);

      // A customer without a special protection need configures nothing, and
      // in that shape nothing is ever quietly withheld.
      const conn = await connectInSpace(plain.root, "cloud");
      try {
        const ids =
          (
            await search(conn.client, "Sondervereinbarung zwölf Monaten")
          ).hits?.map((h) => h.section_id) ?? [];
        expect(ids).toContain("sec-c10002");
      } finally {
        await conn.close();
      }
    } finally {
      await plain.cleanup();
    }
  });
});
