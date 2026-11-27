import { describe, it, expect, afterEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import {
  makeBundle,
  noteText,
  confirmedBy,
  REPO_MD,
  type Bundle,
  CONFIRMER,
  actorAsPerson,
} from "./helpers.js";
import { buildServer } from "../src/server.js";

/**
 * The system's core path end to end: a public model files research in taflux,
 * and the local endpoint and editor see it unfiltered.
 *
 * Also pins the two surprising behaviours on that path so they cannot be
 * "fixed" into a leak later.
 */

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
  const asker =
    (over.actor ?? "agent") === "human"
      ? CONFIRMER
      : await actorAsPerson(bundle.root, "agent");
  const server = buildServer({
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor: over.actor ?? "agent",
    // Since ADR 0051 every server has a person: the agent gets the actor
    // as a person (actorAsPerson), who confirms nothing.
    currentPerson: () => asker,
    ...(over.trustSpace ? { trustSpace: over.trustSpace } : {}),
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "cw", version: "0.0.0" });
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

async function finds(
  where: { actor?: "agent" | "human"; trustSpace?: string },
  query: string,
  needle: string,
): Promise<boolean> {
  const c = await connect(where);
  try {
    const { structured } = await call(c, "search_knowledge", {
      query,
      limit: 20,
    });
    return JSON.stringify(structured["hits"] ?? []).includes(needle);
  } finally {
    await c.close();
  }
}

async function seed(): Promise<void> {
  bundle = await makeBundle();
  await bundle.write("schema/trust-spaces.md", POLICY);
  // The operator: a confirmation is attributed to it (§5.3), and the one
  // test that confirms needs it named.
  await bundle.write("schema/repo.md", REPO_MD);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "seed"]);
}

describe("a public model files knowledge, and it lands", () => {
  it("offers a cloud agent the tools it needs to write", async () => {
    // If this ever narrows, the system stops being a place knowledge goes into
    // and becomes a place knowledge only comes out of.
    await seed();
    const cloud = await connect({ trustSpace: "cloud" });
    try {
      const names = (await cloud.client.listTools()).tools.map((t) => t.name);
      expect(names).toContain("create_section");
      expect(names).toContain("search_knowledge");
      // Since 2026-11-20 (Schritt 11, docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-9ebd009): an existing section is not changed from the
      // cloud; the agent proposes a change, a person takes it over.
      expect(names).not.toContain("write_section");
      expect(names).toContain("propose_change");
      // …and still none of the tools that read past the index.
      expect(names).not.toContain("read_note");
      expect(names).not.toContain("read_section");
      expect(names).not.toContain("list_notes");
    } finally {
      await cloud.close();
    }
  });

  it("lands in the shared tree, where the editor sees it at once", async () => {
    // One working tree, several endpoints. The cloud agent's write is not a
    // copy that has to be reconciled — it is the same file.
    await seed();
    const cloud = await connect({ trustSpace: "cloud" });
    try {
      const r = await call(cloud, "create_section", {
        note_title: "",
        file: "internal/research/vektordatenbanken.md",
        title: "Vektordatenbanken 2026",
        body: "HNSW bleibt der Standard fuer approximative Nachbarsuche.",
        // Required, and rightly so: the agent must state a level. It may raise
        // one later; it may not confirm it.
        classification: "internal",
      });
      expect(r.isError).toBe(false);
    } finally {
      await cloud.close();
    }

    // The human endpoint — closed space — sees it without any further step.
    expect(await finds({ actor: "human" }, "HNSW Nachbarsuche", "HNSW")).toBe(
      true,
    );
  });
});

describe("two surprises on that path, pinned down", () => {
  it("the cloud agent cannot find its own write until a human confirms", async () => {
    // Intended behaviour: a filtering space only admits sections with a
    // human-confirmed classification, including the endpoint's own writes
    // (§E1). The write is still visible to the editor and the local agent.
    await seed();
    const cloud = await connect({ trustSpace: "cloud" });
    try {
      await call(cloud, "create_section", {
        note_title: "",
        file: "internal/research/hnsw.md",
        title: "HNSW",
        body: "Hierarchical navigable small world graphs.",
        classification: "internal",
      });
    } finally {
      await cloud.close();
    }

    expect(
      await finds({ trustSpace: "cloud" }, "navigable small world", "HNSW"),
    ).toBe(false);
    expect(
      await finds({ actor: "human" }, "navigable small world", "HNSW"),
    ).toBe(true);

    // …and after the human act, the cloud endpoint has it too.
    const editor = await connect({ actor: "human" });
    try {
      const { structured } = await call(editor, "search_knowledge", {
        query: "navigable small world",
        limit: 20,
      });
      const hit = (
        structured["hits"] as { file?: string; section_id?: string }[]
      )[0]!;
      // The confirmation dates the level only when the person saw it
      // (entwurf E8: `seen_classification`); before taflux-okf/1 every
      // confirmation dated it.
      const r = await call(editor, "confirm_section", {
        file: hit.file,
        section_id: hit.section_id,
        seen_classification: "internal",
      });
      expect(r.isError).toBe(false);
    } finally {
      await editor.close();
    }
    expect(
      await finds({ trustSpace: "cloud" }, "navigable small world", "HNSW"),
    ).toBe(true);
  });

  it("a cloud write cannot reach past its own space", async () => {
    // The write path does not become a read path. A cloud agent may file
    // knowledge; it still cannot see what its space excludes, and writing does
    // not change that.
    await seed();
    // A file plus sidecar before taflux-okf/1; the header carries it now.
    await bundle.write(
      "internal/hr/fristen.md",
      noteText({
        title: "Fristen",
        body: "## Sonderfall {#sec-s00001}\n\nZwoelf Monate fuer Frau Berger.",
        sections: [
          {
            id: "sec-s00001",
            classification: "secret",
            classification_confirmed_at: "2026-05-01T09:00:00Z",
            verified: [
              confirmedBy(
                "Zwoelf Monate fuer Frau Berger.",
                "2026-05-01T09:00:00Z",
              ),
            ],
          },
        ],
      }),
    );
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "secret"]);

    const cloud = await connect({ trustSpace: "cloud" });
    try {
      await call(cloud, "create_section", {
        note_title: "",
        file: "internal/research/notiz.md",
        title: "Notiz",
        body: "Irgendetwas.",
        classification: "internal",
      });
      const { structured } = await call(cloud, "search_knowledge", {
        query: "Zwoelf Monate Berger Frist",
        limit: 20,
      });
      expect(JSON.stringify(structured["hits"] ?? [])).not.toContain("Berger");
      expect(JSON.stringify(structured["hits"] ?? [])).not.toContain(
        "sec-s00001",
      );
    } finally {
      await cloud.close();
    }
  });
});
