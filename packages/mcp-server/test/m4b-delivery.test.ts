import { describe, it, expect, afterEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import {
  makeBundle,
  noteText,
  confirmedBy,
  AUTH_OVERVIEW,
  AUTH_TIMEOUT,
  type Bundle,
  actorAsPerson,
} from "./helpers.js";
import { buildServer } from "../src/server.js";
import {
  modelDisclosureFor,
  parseDisclosure,
  parseTrustSpaces,
  resolveTrustSpace,
} from "@taflux/knowledge-store";
import type { TrustSpace } from "@taflux/knowledge-store";
import { modelFinding, type DeliveryRecord } from "../src/delivery.js";
import { auditPathFor } from "../src/audit.js";
import { readFile } from "node:fs/promises";

/**
 * The delivery finding (Milestone 4b, point 4). The model learns at most a
 * count, and only if the operator allows it; never which sections, ranks or
 * scores. The tests check that the count is real when shown and absent when
 * not.
 */

const NOTE = "internal/guidelines/kuendigung.md";
const SECRET_ID = "sec-c10002";

const STANDARD =
  "Die ordentliche Kündigungsfrist beträgt drei Monate zum Quartalsende.";
const SPECIAL =
  "Für diese Person gilt abweichend eine Kündigungsfrist von zwölf Monaten.";
const LEVEL_AT = "2026-05-01T09:00:00Z";

// Was a Markdown file plus a `.meta.yaml` sidecar before taflux-okf/1; the
// same state now lives in the header: both sections confirmed by a human,
// with a confirmed level, one internal and one secret.
const MD = noteText({
  type: "guideline",
  title: "Kündigungsfristen",
  body:
    `## Standardfrist {#sec-c10001}\n\n${STANDARD}\n\n` +
    `## Sondervereinbarung {#${SECRET_ID}}\n\n${SPECIAL}`,
  sections: [
    {
      id: "sec-c10001",
      tier: "binding",
      classification: "internal",
      classification_confirmed_at: LEVEL_AT,
      verified: [confirmedBy(STANDARD, LEVEL_AT)],
    },
    {
      id: SECRET_ID,
      tier: "binding",
      classification: "secret",
      classification_confirmed_at: LEVEL_AT,
      verified: [confirmedBy(SPECIAL, LEVEL_AT)],
    },
  ],
});

/** The policy, with the cloud space's ceiling as a parameter. */
const policy = (disclosure?: string): string =>
  `---
type: schema
trust_spaces:
  - name: local
    max_classification: secret
  - name: cloud
    max_classification: internal
    cloud_access: read_write
${disclosure ? `    disclosure: ${disclosure}\n` : ""}---

## Trust spaces
`;

/**
 * A query that reaches the secret section through both retrieval arms, as the
 * relevance cut requires. "Kündigungsfrist" alone is only found by the text
 * arm, so the cut reports nothing.
 */
const SECRET_QUERY = "Sondervereinbarung zwölf Monaten";

let bundle: Bundle;

async function connect(over: {
  actor?: "agent" | "human";
  trustSpace?: string;
}): Promise<{ client: Client; close: () => Promise<void> }> {
  const asker = await actorAsPerson(bundle.root, over.actor ?? "agent");
  const server = buildServer({
    currentPerson: () => asker,
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor: over.actor ?? "agent",
    ...(over.trustSpace ? { trustSpace: over.trustSpace } : {}),
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "delivery-test", version: "0.0.0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

async function search(
  c: { client: Client },
  query: string,
): Promise<{ text: string; structured: Record<string, unknown> }> {
  const res = (await c.client.callTool({
    name: "search_knowledge",
    arguments: { query, limit: 50 },
  })) as {
    structuredContent?: Record<string, unknown>;
    content?: { text?: string }[];
  };
  return {
    text: (res.content ?? []).map((x) => x.text ?? "").join("\n"),
    structured: res.structuredContent ?? {},
  };
}

/**
 * The stock fixture has no `classification_confirmed_at`, so a filtering space
 * would refuse every section. These tests confirm the fixture's levels first
 * (the overview is confirmed, the timeout section is not) and vary only what
 * they test.
 */
const AUTH_LEVELS_CONFIRMED = noteText({
  type: "guideline",
  title: "Auth Service",
  body:
    `## Overview {#sec-a01f22}\n\n${AUTH_OVERVIEW}\n\n` +
    `## Timeout configuration {#sec-b1e8d4}\n\n${AUTH_TIMEOUT}`,
  sections: [
    {
      id: "sec-a01f22",
      tier: "informational",
      classification_confirmed_at: LEVEL_AT,
      verified: [confirmedBy(AUTH_OVERVIEW, LEVEL_AT)],
    },
    {
      id: "sec-b1e8d4",
      tier: "binding",
      curation: "human_on_doubt",
      classification_confirmed_at: LEVEL_AT,
    },
  ],
});

const MANIFEST = (extra: string): string =>
  `bundle_id: bnd_a1b2c3\nreaders:\n  - everyone\n${extra ? `${extra}\n` : ""}`;

async function seed(disclosure?: string, manifestExtra = ""): Promise<void> {
  bundle = await makeBundle();
  await bundle.write(NOTE, MD);
  await bundle.write(
    "internal/guidelines/auth-service.md",
    AUTH_LEVELS_CONFIRMED,
  );
  await bundle.write("schema/trust-spaces.md", policy(disclosure));
  await bundle.write(".taflux.yaml", MANIFEST(manifestExtra));
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "seed"]);
}

afterEach(async () => {
  await bundle?.cleanup();
});

describe("the count is real, not decoration", () => {
  it("reports the withheld section when the space allows L2", async () => {
    await seed("L2");
    const c = await connect({ trustSpace: "cloud" });
    try {
      const { text, structured } = await search(c, SECRET_QUERY);
      // One secret section is touched by this query and is not in the cloud
      // index. If this ever reads 0, the checker is not running and every other
      // test in this file is passing vacuously.
      expect(structured["potential_omissions"]).toBe(1);
      expect(structured["omission_reason"]).toBe("confidentiality");
      expect(text).toMatch(/1 potential omission \(confidentiality\)/);
      // The count, and nothing beyond it. No id, no title, no rank, no score.
      // Asserted over the finding's own keys rather than over the whole result:
      // the visible hits legitimately carry scores, and a blanket search for
      // "score" would flag those and prove nothing about the finding.
      expect(new Set(Object.keys(structured))).toEqual(
        new Set([
          "hits",
          "toc",
          "delivery_id",
          "omissions_checked",
          "possible_omissions",
          "potential_omissions",
          "omission_reason",
        ]),
      );
      const blob = JSON.stringify(structured) + text;
      expect(blob).not.toContain(SECRET_ID);
      expect(blob).not.toContain("Sondervereinbarung von zwölf");
      // And the withheld section's own text is nowhere in the hits either.
      expect(JSON.stringify(structured["hits"])).not.toContain("zwölf Monaten");
    } finally {
      await c.close();
    }
  });

  it("returns hits and reports nothing withheld, for an unrelated query", async () => {
    // The counterpart that makes the test above mean something: the checker
    // distinguishes, rather than warning on everything. Without the relevance
    // cut this would also report an omission, and a warning that fires always
    // is one the user learns to ignore.
    await seed("L2");
    const c = await connect({ trustSpace: "cloud" });
    try {
      // Was "auth service client timeout" before taflux-okf/1. That query
      // touches the unconfirmed timeout section, which the cloud space now
      // drops (no human saw it) and therefore rightly reports; this query
      // touches only the confirmed overview.
      const { text, structured } = await search(
        c,
        "auth service short-lived tokens",
      );

      // The half this test was missing. Asserting "no omissions" over an empty
      // result set proves nothing — an answer with no hits trivially omits
      // nothing relevant. The claim only has content if the delivery actually
      // delivered, so that is asserted first.
      const hits = structured["hits"] as { section_id?: string }[] | undefined;
      expect(Array.isArray(hits)).toBe(true);
      expect(hits!.length).toBeGreaterThan(0);
      expect(JSON.stringify(hits)).toContain("auth-service");

      expect(structured["omissions_checked"]).toBe(true);
      expect(structured["potential_omissions"]).toBeUndefined();
      expect(structured["possible_omissions"]).toBeUndefined();
      expect(text).not.toMatch(/potential omission|may be incomplete/);
    } finally {
      await c.close();
    }
  });

  it("reports text the cloud drops for want of a human confirmation (entwurf §3.2)", async () => {
    // New with taflux-okf/1: a filtering space admits only text a human saw.
    // The timeout section has a confirmed level but unconfirmed content, so
    // it is not in the cloud index. The checker applies the same rule as the
    // index; checking the level alone would leave this gap unreported.
    await seed("L2");
    const c = await connect({ trustSpace: "cloud" });
    try {
      const { structured } = await search(c, "auth service client timeout");
      expect(structured["potential_omissions"]).toBe(1);
      expect(JSON.stringify(structured["hits"])).not.toContain("sec-b1e8d4");
      // Not a trust omission: strict/permissive cannot lift it.
      expect(structured["trust_omissions"]).toBeUndefined();
    } finally {
      await c.close();
    }
  });

  it("says nothing at all in the closed space, where nothing is withheld", async () => {
    await seed("L2");
    const c = await connect({ trustSpace: "local" });
    try {
      const { structured } = await search(c, SECRET_QUERY);
      // An unfiltered space omits nothing for confidentiality, so there is no
      // finding to make — not "0 omissions", which would be an answer to a
      // question nobody asked.
      expect(structured["omissions_checked"]).toBeUndefined();
      expect(structured["potential_omissions"]).toBeUndefined();
      expect(structured["delivery_id"]).toMatch(/^dlv-/);
    } finally {
      await c.close();
    }
  });
});

describe("the switch actually switches", () => {
  it("speaks by default — a policy document with no disclosure key", async () => {
    // The default is L2: count and reason tell a user whether to re-run
    // locally. Silence is opt-in for installations where existence itself is
    // secret.
    await seed();
    const c = await connect({ trustSpace: "cloud" });
    try {
      const { text, structured } = await search(c, SECRET_QUERY);
      expect(structured["potential_omissions"]).toBe(1);
      expect(text).toMatch(/confidentiality/);
    } finally {
      await c.close();
    }
  });

  it("goes silent for the firm that writes L0, and stays constant there", async () => {
    // The exception, asserted in the same file as the default so that changing
    // one without the other is visible. Constant is the point: at L0 a delivery
    // that withheld something and one that did not must be indistinguishable,
    // or the silence is only a formatting difference.
    await seed("L0");
    const c = await connect({ trustSpace: "cloud" });
    try {
      const { text, structured } = await search(c, SECRET_QUERY);
      expect(structured["potential_omissions"]).toBeUndefined();
      expect(structured["possible_omissions"]).toBeUndefined();
      expect(text).not.toMatch(/incomplete|potential omission|confidentiality/);
      expect(structured["delivery_id"]).toMatch(/^dlv-/);
    } finally {
      await c.close();
    }
  });

  it("gives existence but not the count at L1", async () => {
    await seed("L1");
    const c = await connect({ trustSpace: "cloud" });
    try {
      const { text, structured } = await search(c, SECRET_QUERY);
      expect(structured["possible_omissions"]).toBe(true);
      expect(structured["potential_omissions"]).toBeUndefined();
      expect(text).toMatch(/may be incomplete/);
      expect(text).not.toMatch(/1 potential/);
    } finally {
      await c.close();
    }
  });

  it("takes the level from the space alone, ignoring a manifest that names one", async () => {
    // The per-bundle `omission_disclosure` key was removed: an answer cannot be
    // attributed to the bundles it omitted, so one bundle's setting silenced
    // the endpoint for all. A stale manifest still carrying the key must not
    // change what the endpoint says in either direction.
    await seed("L2", "omission_disclosure: L0");
    const quiet = await connect({ trustSpace: "cloud" });
    try {
      const { structured } = await search(quiet, SECRET_QUERY);
      // The manifest asks for silence, the space says L2. The space decides.
      expect(structured["potential_omissions"]).toBe(1);
    } finally {
      await quiet.close();
    }
    await bundle.cleanup();

    await seed("L0", "omission_disclosure: L2");
    const loud = await connect({ trustSpace: "cloud" });
    try {
      const { structured } = await search(loud, SECRET_QUERY);
      // And the other direction, which was never possible and still is not.
      expect(structured["potential_omissions"]).toBeUndefined();
      expect(structured["possible_omissions"]).toBeUndefined();
    } finally {
      await loud.close();
    }
  });
});

describe("the disclosure level has exactly one source", () => {
  // An endpoint reports exactly what its space's policy document says.
  it("is the space's setting, and L2 when the space has none", () => {
    const cloud: TrustSpace = { name: "cloud", max_classification: "internal" };
    expect(modelDisclosureFor(cloud)).toBe("L2");
    expect(modelDisclosureFor({ ...cloud, disclosure: "L0" })).toBe("L0");
    expect(modelDisclosureFor({ ...cloud, disclosure: "L1" })).toBe("L1");
  });

  it("reads an unparseable policy value as silence, not as the default", () => {
    // With L2 as default, an unreadable value must pin the space to L0 instead
    // of falling through to the default, so a typo never makes the endpoint say
    // more than the operator wrote.
    expect(parseDisclosure("L2")).toBe("L2");
    expect(parseDisclosure("L9")).toBeUndefined();
    const typo = parseTrustSpaces(
      "---\ntype: schema\ntrust_spaces:\n  - name: local\n    max_classification: secret\n" +
        "  - name: cloud\n    max_classification: internal\n    disclosure: L9\n---\n\n## x\n",
    );
    expect(modelDisclosureFor(resolveTrustSpace(typo, "cloud"))).toBe("L0");
  });
});

describe("an unchecked delivery is not a clean one", () => {
  // The single most misleading answer this code could give is "0 omissions"
  // when the check never ran: it asserts a completeness nobody established.
  const base: DeliveryRecord = {
    delivery_id: "dlv-000000000000",
    space: "cloud",
    profile: "read-write",
    reason: "confidentiality",
    count: { withheld: 0, checked: false },
    at: "2026-05-01T00:00:00Z",
  };

  it("states the uncertainty above L0 instead of implying completeness", () => {
    const f = modelFinding(base, "L2");
    expect(f.structured["omissions_checked"]).toBe(false);
    expect(f.text).toMatch(/could not be determined/);
    expect(f.text).toMatch(/possibly\s+incomplete/);
    expect(f.structured["potential_omissions"]).toBeUndefined();
  });

  it("still says nothing at L0, because L0 says nothing", () => {
    const f = modelFinding(base, "L0");
    expect(f.text).not.toMatch(/could not be determined/);
    expect(Object.keys(f.structured)).toEqual(["delivery_id"]);
  });

  it("distinguishes a checked zero from an unchecked one", () => {
    const checked = modelFinding(
      { ...base, count: { withheld: 0, checked: true } },
      "L2",
    );
    expect(checked.structured["omissions_checked"]).toBe(true);
    expect(checked.text).not.toMatch(/could not be determined/);
  });
});

describe("the L3 detail reaches the log and nowhere else", () => {
  it("writes the withheld section ids to the audit log at L0", async () => {
    // The asymmetry that lets the log be L3 while the model channel is L0: the
    // ids never travel outward. `countWithheld` returns a count; the ids reach
    // the file through a sink the closed closure owns. So the strictest possible
    // model disclosure and the fullest possible record coexist.
    await seed("L0");
    const c = await connect({ trustSpace: "cloud" });
    try {
      const { text, structured } = await search(c, SECRET_QUERY);
      // The model was told nothing.
      expect(structured["potential_omissions"]).toBeUndefined();
      expect(text).not.toContain(SECRET_ID);

      const lines = (
        await readFile(
          auditPathFor(bundle.root, new Date().toISOString()),
          "utf8",
        )
      )
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as Record<string, unknown>);

      const id = structured["delivery_id"] as string;
      const delivery = lines.find(
        (l) => l["kind"] === "delivery" && l["delivery_id"] === id,
      );
      const omission = lines.find(
        (l) => l["kind"] === "omission" && l["delivery_id"] === id,
      );
      // Both lines, tied by the same id.
      expect(delivery).toBeDefined();
      expect(delivery!["query"]).toBe(SECRET_QUERY);
      expect(delivery!["space"]).toBe("cloud");
      expect(omission).toBeDefined();
      expect(omission!["section_ids"]).toEqual([SECRET_ID]);
      expect(omission!["reason"]).toBe("confidentiality");
    } finally {
      await c.close();
    }
  });

  it("writes a delivery line even when nothing was withheld", async () => {
    // Same reason the delivery_id is always minted: a line that appeared only
    // in the omission case would make its own presence the bit L0 withholds —
    // and anyone with read access to the log would have an oracle.
    await seed();
    const c = await connect({ trustSpace: "cloud" });
    try {
      const { structured } = await search(
        c,
        // Not "… client timeout" any more: see the unrelated-query test.
        "auth service short-lived tokens",
      );
      const lines = (
        await readFile(
          auditPathFor(bundle.root, new Date().toISOString()),
          "utf8",
        )
      )
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as Record<string, unknown>);
      const id = structured["delivery_id"] as string;
      expect(
        lines.some((l) => l["kind"] === "delivery" && l["delivery_id"] === id),
      ).toBe(true);
      expect(
        lines.some((l) => l["kind"] === "omission" && l["delivery_id"] === id),
      ).toBe(false);
    } finally {
      await c.close();
    }
  });
});

describe("get_delivery_status is app-only", () => {
  it("is not offered to the model at all", async () => {
    await seed("L2");
    const agent = await connect({ actor: "agent", trustSpace: "cloud" });
    try {
      const names = (await agent.client.listTools()).tools.map((t) => t.name);
      // Absence, not refusal: a model that could call it would read back the
      // count the disclosure level withheld.
      expect(names).not.toContain("get_delivery_status");
    } finally {
      await agent.close();
    }
  });

  it("tells the human the count even where the model got L0", async () => {
    // The human column of the matrix is L2 regardless of the space — the switch
    // governs the model channel only. This is the path by which a user learns
    // what was left out when the operator chose silence toward the model.
    await seed("L0"); // the operator chose silence; the human is unaffected
    const human = await connect({ actor: "human", trustSpace: "cloud" });
    try {
      const { structured } = await search(human, SECRET_QUERY);
      expect(structured["potential_omissions"]).toBeUndefined(); // model channel: L0
      const id = structured["delivery_id"] as string;

      const res = (await human.client.callTool({
        name: "get_delivery_status",
        arguments: { delivery_id: id },
      })) as { structuredContent?: Record<string, unknown> };
      const st = res.structuredContent ?? {};
      expect(st["known"]).toBe(true);
      expect(st["checked"]).toBe(true);
      expect(st["withheld"]).toBe(1);
      expect(st["reason"]).toBe("confidentiality");
      expect(st["space"]).toBe("cloud");
      expect(st["session_deliveries_with_omissions"]).toBe(1);
    } finally {
      await human.close();
    }
  });

  it("reports an unknown id as unknown, never as clean", async () => {
    await seed();
    const human = await connect({ actor: "human", trustSpace: "cloud" });
    try {
      const res = (await human.client.callTool({
        name: "get_delivery_status",
        arguments: { delivery_id: "dlv-ffffffffffff" },
      })) as { structuredContent?: Record<string, unknown> };
      expect((res.structuredContent ?? {})["known"]).toBe(false);
      expect((res.structuredContent ?? {})["withheld"]).toBeUndefined();
    } finally {
      await human.close();
    }
  });
});

describe("trust omissions are reported separately, and never summed", () => {
  /**
   * The fixture's `sec-b1e8d4` is unconfirmed: strict mode drops it,
   * permissive keeps it. The caller can lift this kind of omission itself.
   *
   * These ran in the cloud space before taflux-okf/1. A filtering space now
   * admits only text a human confirmed (entwurf §3.2, cloud eligibility), so
   * there is nothing left for strict mode to drop there; the unconfirmed
   * section is a space omission (next test). Strict mode still matters in the
   * local space, where these tests now run.
   */
  const strictSearch = async (
    c: { client: Client },
    query: string,
  ): Promise<{ text: string; structured: Record<string, unknown> }> => {
    const res = (await c.client.callTool({
      name: "search_knowledge",
      arguments: { query, limit: 50, mode: "strict" },
    })) as {
      structuredContent?: Record<string, unknown>;
      content?: { text?: string }[];
    };
    return {
      text: (res.content ?? []).map((x) => x.text ?? "").join("\n"),
      structured: res.structuredContent ?? {},
    };
  };

  it("reports the trust omission in strict mode and says how to lift it", async () => {
    await seed();
    const c = await connect({ trustSpace: "local" });
    try {
      const { text, structured } = await strictSearch(
        c,
        "auth service client timeout",
      );
      expect(structured["trust_omissions"]).toBe(1);
      expect(structured["trust_omissions_liftable"]).toBe(true);
      expect(text).toMatch(/1 potential omission \(trust\)/);
      expect(text).toMatch(/mode "permissive"/);
    } finally {
      await c.close();
    }
  });

  it("says nothing about trust in permissive mode", async () => {
    // Permissive drops only `blocked`, which is invisible in every mode. A
    // count there would be a new oracle rather than a pointer to something the
    // caller may already have.
    await seed();
    const c = await connect({ trustSpace: "local" });
    try {
      const { text, structured } = await search(
        c,
        "auth service client timeout",
      );
      expect(structured["trust_omissions"]).toBeUndefined();
      expect(text).not.toMatch(/\(trust\)/);
    } finally {
      await c.close();
    }
  });

  it("reports trust even at L0, because L0 protects something else", async () => {
    // The level governs confidentiality. A trust omission says nothing about
    // the closed space, so withholding it would protect nothing and cost the
    // caller a pointer it is entitled to.
    await seed("L0");
    const c = await connect({ trustSpace: "local" });
    try {
      const { structured } = await strictSearch(
        c,
        "auth service client timeout",
      );
      expect(structured["trust_omissions"]).toBe(1);
      // The local space filters nothing, so there is no confidentiality
      // finding at all, whatever the level.
      expect(structured["potential_omissions"]).toBeUndefined();
      expect(structured["possible_omissions"]).toBeUndefined();
    } finally {
      await c.close();
    }
  });

  it("keeps the two counts in separate fields, never as a sum", () => {
    // Tested via `modelFinding` directly, so it does not depend on the
    // embedder's ranking. If the two counts were ever summed, a caller could
    // compare strict and permissive runs and derive the confidentiality count
    // that L0 hides.
    const both: DeliveryRecord = {
      delivery_id: "dlv-000000000000",
      space: "cloud",
      profile: "read-write",
      reason: "confidentiality",
      count: { withheld: 1, checked: true },
      trust: { withheld: 1, checked: true },
      at: "2026-05-01T00:00:00Z",
    };
    const f = modelFinding(both, "L2");
    expect(f.structured["potential_omissions"]).toBe(1);
    expect(f.structured["trust_omissions"]).toBe(1);
    // No combined figure under any name, and no "2" in the prose.
    expect(f.structured["omissions"]).toBeUndefined();
    expect(f.structured["total_omissions"]).toBeUndefined();
    expect(f.text).not.toMatch(/2 potential omissions/);
    // Each line names its kind, so a reader cannot merge them either.
    expect(f.text).toMatch(/1 potential omission \(confidentiality\)/);
    expect(f.text).toMatch(/1 potential omission \(trust\)/);
  });

  it("still gives the trust count when the confidentiality check failed", () => {
    // The two are independent. A checker that could not reach the closed index
    // has established nothing about confidentiality — and nothing about trust
    // either way, which is counted in the endpoint's own index.
    const f = modelFinding(
      {
        delivery_id: "dlv-000000000000",
        space: "cloud",
        profile: "read-write",
        reason: "confidentiality",
        count: { withheld: 0, checked: false },
        trust: { withheld: 2, checked: true },
        at: "2026-05-01T00:00:00Z",
      },
      "L2",
    );
    expect(f.structured["omissions_checked"]).toBe(false);
    expect(f.structured["trust_omissions"]).toBe(2);
    expect(f.text).toMatch(/could not be determined/);
    expect(f.text).toMatch(/2 potential omissions \(trust\)/);
  });

  it("states that the figures are estimates and may be incomplete", async () => {
    await seed("L2");
    const c = await connect({ trustSpace: "cloud" });
    try {
      const { text } = await strictSearch(c, "auth service client timeout");
      // Said once, wherever a count appears. A user told "2" who later finds a
      // third stops believing the number; a user told "at least 2" does not.
      expect(text).toMatch(/estimates from a relevance check/);
      expect(text).toMatch(/may be further omissions it did not detect/);
    } finally {
      await c.close();
    }
  });
});

describe("the deliveries view — point 8", () => {
  it("shows a delivery made by a different process", async () => {
    // The reason the view reads the log and not this process's memory. The
    // interesting deliveries are the cloud agent's; the editor is a separate
    // process in the closed space. They meet on the file both append to.
    await seed("L0"); // incidental here: the model channel is not what is tested

    const cloud = await connect({ trustSpace: "cloud" });
    let id: string;
    try {
      const { structured } = await search(cloud, SECRET_QUERY);
      id = structured["delivery_id"] as string;
      // At L0 the cloud caller was told nothing.
      expect(structured["potential_omissions"]).toBeUndefined();
    } finally {
      await cloud.close();
    }

    // A different server object, human actor, closed space — the editor.
    const editor = await connect({ actor: "human" });
    try {
      const res = (await editor.client.callTool({
        name: "list_deliveries",
        arguments: {},
      })) as { structuredContent?: Record<string, unknown> };
      const rows = (res.structuredContent ?? {})["deliveries"] as
        Record<string, unknown>[] | undefined;
      const row = rows?.find((r) => r["delivery_id"] === id);
      expect(row).toBeDefined();
      expect(row!["space"]).toBe("cloud");
      expect(row!["withheld"]).toBe(1);
      expect(row!["query"]).toBe(SECRET_QUERY);
      expect((res.structuredContent ?? {})["with_omissions"]).toBe(1);
    } finally {
      await editor.close();
    }
  });

  it("reports at L2 — counts and reasons, never the sections", async () => {
    // The log holds `section_ids`; the view drops them. The disclosure matrix
    // gives the human channel L2 and L3 to the log alone. Widening that may be
    // reasonable one day, but not in passing while building a list.
    await seed();
    const cloud = await connect({ trustSpace: "cloud" });
    try {
      await search(cloud, SECRET_QUERY);
    } finally {
      await cloud.close();
    }
    const editor = await connect({ actor: "human" });
    try {
      const res = (await editor.client.callTool({
        name: "list_deliveries",
        arguments: {},
      })) as {
        structuredContent?: Record<string, unknown>;
        content?: { text?: string }[];
      };
      const blob =
        JSON.stringify(res.structuredContent) +
        (res.content ?? []).map((c) => c.text ?? "").join("");
      expect(blob).not.toContain(SECRET_ID);
      expect(blob).not.toContain("section_ids");
      // …and the vagueness is carried into the view, not left in the tool result.
      expect(blob).toMatch(/estimates from a relevance check/);
    } finally {
      await editor.close();
    }
  });

  it("keeps the two omission kinds apart in the view as well", async () => {
    await seed();
    // Local, not cloud as before taflux-okf/1: strict mode only drops
    // something where unconfirmed text is admitted at all (see above).
    const cloud = await connect({ trustSpace: "local" });
    try {
      await cloud.client.callTool({
        name: "search_knowledge",
        arguments: {
          query: "auth service client timeout",
          limit: 50,
          mode: "strict",
        },
      });
    } finally {
      await cloud.close();
    }
    const editor = await connect({ actor: "human" });
    try {
      const res = (await editor.client.callTool({
        name: "list_deliveries",
        arguments: {},
      })) as { structuredContent?: Record<string, unknown> };
      const rows = (res.structuredContent ?? {})["deliveries"] as Record<
        string,
        unknown
      >[];
      const row = rows[0]!;
      // Separate fields here too. A single "omissions" column would let a
      // reader of the view do the same subtraction the model channel cannot.
      expect(row["trust_withheld"]).toBe(1);
      expect(row["withheld"]).toBe(0);
      expect(row["omissions"]).toBeUndefined();
    } finally {
      await editor.close();
    }
  });

  it("finds a delivery in the log after the in-memory record is gone", async () => {
    // Read-through. Before this, a restart made every earlier delivery
    // "unknown" — truthful, but useless, with the durable record on disk the
    // whole time.
    await seed();
    const cloud = await connect({ trustSpace: "cloud" });
    let id: string;
    try {
      id = (await search(cloud, SECRET_QUERY)).structured[
        "delivery_id"
      ] as string;
    } finally {
      await cloud.close();
    }
    const editor = await connect({ actor: "human" });
    try {
      const res = (await editor.client.callTool({
        name: "get_delivery_status",
        arguments: { delivery_id: id },
      })) as { structuredContent?: Record<string, unknown> };
      const st = res.structuredContent ?? {};
      expect(st["known"]).toBe(true);
      expect(st["source"]).toBe("audit_log");
      expect(st["withheld"]).toBe(1);
    } finally {
      await editor.close();
    }
  });

  it("still reports a genuinely unknown id as unknown", async () => {
    // Read-through must not turn "we have no record" into a guess.
    await seed();
    const editor = await connect({ actor: "human" });
    try {
      const res = (await editor.client.callTool({
        name: "get_delivery_status",
        arguments: { delivery_id: "dlv-ffffffffffff" },
      })) as { structuredContent?: Record<string, unknown> };
      expect((res.structuredContent ?? {})["known"]).toBe(false);
    } finally {
      await editor.close();
    }
  });
});
