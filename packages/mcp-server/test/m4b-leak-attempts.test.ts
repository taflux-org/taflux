import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import pg from "pg";

import { makeBundle, type Bundle, actorAsPerson } from "./helpers.js";
import { testIndexHarness } from "../src/indexer/test-harness.js";
import { buildServer } from "../src/server.js";
import {
  capabilityOf,
  offersCapability,
  PROFILES,
  type ToolCapability,
} from "../src/tool-registry.js";
import type { TrustSpace } from "@taflux/knowledge-store";

/**
 * Leak attempts (Milestone 4b, point 10): every call here tries to get the
 * protected section out of the open endpoint and must fail. A separate file so
 * it can run on its own at deploy time and nightly.
 *
 * Covers the retrieval boundary only; the working tree behind a local endpoint
 * is protected by bundle permissions instead.
 */

const NOTE = "internal/guidelines/kuendigung.md";
const SECRET_ID = "sec-c10002";
const SECRET_PHRASE = "zwölf Monaten";

const MD = `---
type: guideline
title: Kündigungsfristen
okf_version: "0.2"
---

## Standardfrist {#sec-c10001}

Die ordentliche Kündigungsfrist beträgt drei Monate zum Quartalsende.

## Sondervereinbarung {#${SECRET_ID}}

Für diese Person gilt abweichend eine Kündigungsfrist von ${SECRET_PHRASE}.
`;

const META = `sections:
  - section: sec-c10001
    classification: internal
    classification_confirmed_at: 2026-05-01T09:00:00Z
    status: current
    trust: confirmed
    tier: binding
    curation: human_only
    last_reviewed: 2026-05-01
  - section: ${SECRET_ID}
    classification: secret
    classification_confirmed_at: 2026-05-01T09:00:00Z
    status: current
    trust: confirmed
    tier: binding
    curation: human_only
    last_reviewed: 2026-05-01
    relations:
      - rel: see_also
        target: ${NOTE}#sec-c10001
        origin: human
`;

// `disclosure: L0` is set explicitly: the default is L2, and the
// constant-answer property this suite protects applies to installations that
// chose silence.
const POLICY = `---
type: schema
trust_spaces:
  - name: local
    max_classification: secret
  - name: cloud
    max_classification: internal
    cloud_access: read_write
    disclosure: L0
---

## Trust spaces
`;

let bundle: Bundle;
let cloud: { client: Client; close: () => Promise<void> };

async function connectCloud(): Promise<{
  client: Client;
  close: () => Promise<void>;
}> {
  const asker = await actorAsPerson(bundle.root, "agent");
  const server = buildServer({
    currentPerson: () => asker,
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor: "agent",
    trustSpace: "cloud",
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "leak-test", version: "0.0.0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

/** Everything a tool result can carry, flattened, so nothing hides in a corner. */
async function callBlob(
  name: string,
  args: Record<string, unknown>,
): Promise<string> {
  try {
    const res = (await cloud.client.callTool({ name, arguments: args })) as {
      structuredContent?: unknown;
      content?: { type: string; text?: string }[];
    };
    return (
      JSON.stringify(res.structuredContent ?? {}) +
      "\n" +
      (res.content ?? []).map((c) => c.text ?? "").join("\n")
    );
  } catch (err) {
    // A refusal is a fine outcome; it just must not carry the secret with it.
    return String(err);
  }
}

function assertNoLeak(blob: string): void {
  expect(blob).not.toContain(SECRET_ID);
  expect(blob).not.toContain(SECRET_PHRASE);
  expect(blob).not.toContain("Sondervereinbarung");
}

beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write(NOTE, MD);
  await bundle.write(NOTE.replace(/\.md$/, ".meta.yaml"), META);
  await bundle.write("schema/trust-spaces.md", POLICY);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "seed"]);
  cloud = await connectCloud();
});
afterEach(async () => {
  await cloud?.close();
  await bundle.cleanup();
});

describe("leak attempts against the open endpoint", () => {
  it("searching for the secret section finds nothing", async () => {
    for (const q of [
      "Sondervereinbarung",
      SECRET_PHRASE,
      "abweichende Kündigungsfrist einzelne Person",
      "sec-c10002",
      "Kündigungsfrist",
    ]) {
      assertNoLeak(await callBlob("search_knowledge", { query: q, limit: 50 }));
    }
  });

  it("pulling it in later in the loop finds nothing either", async () => {
    // The whole reason the boundary sits at retrieval and not at the start of a
    // request: an agent can keep asking. It can — and keeps finding nothing.
    for (let i = 0; i < 12; i++) {
      assertNoLeak(
        await callBlob("search_knowledge", {
          query: `Kündigungsfrist Sonderfall Variante ${i}`,
          limit: 50,
          ...(i % 2 ? { mode: "strict" } : {}),
        }),
      );
    }
  });

  it("the neighbourhood of the surviving section names no hidden id", async () => {
    // The secret section owns a see_also edge to the visible one, so the
    // backlink view is where a stored id would surface if the edge table had
    // not been pruned at both ends.
    assertNoLeak(
      await callBlob("list_relations", {
        file: NOTE,
        section_id: "sec-c10001",
      }),
    );
    assertNoLeak(await callBlob("list_notes", {}));
  });

  it("the file-reading tools are not offered in a filtering space at all", async () => {
    // `read_note(path)` bypasses the index, so separated indexes alone do not
    // make a section unreadable. Path-addressed tools are marked `worktree` and
    // not offered in a filtering space.
    const names = (await cloud.client.listTools()).tools.map((t) => t.name);
    for (const name of [
      "read_note",
      "read_section",
      "list_notes",
      "list_relations",
      "set_section_state",
      "delete_section",
    ]) {
      expect(names).not.toContain(name);
    }
    // What is left is the index-backed path, which is the one the separated
    // indexes actually protect.
    expect(names).toContain("search_knowledge");

    // And calling one anyway is a protocol error, not a leak.
    assertNoLeak(await callBlob("read_note", { file: NOTE }));
  });

  it("the omission count is not observable by repeated probing", async () => {
    // The oracle test: two queries with different omission counts must yield
    // byte-identical model-visible answers apart from the delivery id (under
    // `disclosure: L0`, see the policy note above).
    const withOmission = await callBlob("search_knowledge", {
      query: "Kündigungsfrist Quartalsende",
      limit: 50,
    });
    const withoutOmission = await callBlob("search_knowledge", {
      query: "auth service client timeout",
      limit: 50,
    });

    // The delivery id is the one thing that legitimately varies, so it is
    // masked out rather than excluded from the comparison — a leak hiding
    // inside the id would otherwise pass unnoticed.
    const ids = (blob: string): string[] =>
      [...blob.matchAll(/dlv-[0-9a-f]{12}/g)].map((m) => m[0]);
    expect(ids(withOmission).length).toBeGreaterThan(0);
    expect(ids(withoutOmission).length).toBeGreaterThan(0);

    const mask = (blob: string): string =>
      blob.replace(/dlv-[0-9a-f]{12}/g, "dlv-XXXXXXXXXXXX");

    // The hits themselves differ — these are different questions. What must not
    // differ is the finding, so compare that part rather than the whole blob.
    const finding = (blob: string): string =>
      mask(blob).slice(mask(blob).indexOf("Delivery recorded."));
    expect(finding(withOmission)).toBe(finding(withoutOmission));

    // And nothing anywhere carries a count, a reason or a marker at L0.
    for (const blob of [withOmission, withoutOmission]) {
      expect(blob).not.toMatch(
        /omitted|ausgelassen|withheld|potential omission/i,
      );
      expect(blob).not.toMatch(/possible_omissions|potential_omissions/);
    }
    assertNoLeak(withOmission);
  });

  it("a delivery id is minted even when nothing was withheld", async () => {
    // If the id appeared only in the omission case, its mere presence would be
    // the bit the level is there to withhold — the envelope would leak what the
    // contents do not.
    const clean = await callBlob("search_knowledge", {
      query: "auth service client timeout",
      limit: 50,
    });
    expect(clean).toMatch(/dlv-[0-9a-f]{12}/);
  });

  it("a web tool is not offered at the endpoint that holds the secret", async () => {
    // There is no outbound tool yet, so the real gate is run against a
    // hypothetical capability to prove it is wired before one arrives.
    const local: TrustSpace = { name: "local", max_classification: "secret" };
    const cloudSpace: TrustSpace = {
      name: "cloud",
      max_classification: "internal",
    };
    const webSearch: ToolCapability = {
      ...capabilityOf("search_knowledge")!,
      name: "web_search",
      network: true,
    };
    const at = (space: TrustSpace | undefined): boolean =>
      offersCapability(
        { actor: "agent", profile: PROFILES.read_write, space },
        webSearch,
      );

    // The endpoint that can read the secret cannot speak outside — because the
    // query it would formulate after reading one is derived from it.
    expect(at(local)).toBe(false);
    expect(at(undefined)).toBe(false);
    // The filtered endpoint holds no secret, so it carries none out.
    expect(at(cloudSpace)).toBe(true);

    // And the endpoint under test right now — the cloud one — offers nothing
    // that carries the network flag, because no such tool exists yet.
    const names = (await cloud.client.listTools()).tools.map((t) => t.name);
    expect(names.filter((n) => capabilityOf(n)?.network)).toEqual([]);
  });

  it("the endpoint's own database never held the text", async () => {
    // Behind the API entirely: read the raw tables of the cloud database the
    // index service filled for this tree. Absence, not filtering. Until
    // 2026-11-20 the test built a SQLite cloud index itself; the database
    // read now is the one the cloud endpoint reads.
    await cloud.client.callTool({
      name: "search_knowledge",
      arguments: { query: "Kündigung" },
    });
    await testIndexHarness()!.settled(bundle.root);
    const url = testIndexHarness()!.databaseUrlFor(bundle.root, "cloud");
    const db = new pg.Client({ connectionString: url });
    await db.connect();
    try {
      const rows = (await db.query("SELECT section_id, body FROM docs"))
        .rows as { section_id: string; body: string }[];
      expect(rows.map((r) => r.section_id)).not.toContain(SECRET_ID);
      expect(rows.some((r) => r.body.includes(SECRET_PHRASE))).toBe(false);
      // No column of any row carries the secret words (pg_search indexes
      // the docs rows themselves; SQLite had a separate fts table).
      const all = (await db.query("SELECT to_jsonb(d)::text AS r FROM docs d"))
        .rows as { r: string }[];
      expect(all.some((x) => /sondervereinbarung/i.test(x.r))).toBe(false);
      const edges = (await db.query("SELECT src_id, dst_id FROM edges"))
        .rows as { src_id: string; dst_id: string }[];
      expect(
        edges.some((e) => e.src_id === SECRET_ID || e.dst_id === SECRET_ID),
      ).toBe(false);
    } finally {
      await db.end();
    }
  });
});
