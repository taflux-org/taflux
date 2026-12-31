import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Person, TrustSpace } from "@taflux/knowledge-store";
import {
  levelFitsSpace,
  modelDisclosureFor,
  parseDisclosure,
  parseTrustSpaces,
  resolveTrustSpace,
} from "@taflux/knowledge-store";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type DeliveryRecord, modelFinding } from "../src/delivery.js";
import { buildServer } from "../src/server.js";
import {
  AUTH_OVERVIEW,
  AUTH_TIMEOUT,
  actorAsPerson,
  type Bundle,
  confirmedBy,
  makeBundle,
  noteText,
} from "./helpers.js";

/**
 * The delivery finding (Milestone 4b, point 4). The model learns at most a
 * count, and only if the operator allows it; never which sections, ranks or
 * scores. The tests check that the count is real when shown and absent when
 * not.
 */

const NOTE = "internal/guidelines/kuendigung.md";
const SECRET_ID = "sec-c10002";

const STANDARD = "Die ordentliche Kündigungsfrist beträgt drei Monate zum Quartalsende.";
const SPECIAL = "Für diese Person gilt abweichend eine Kündigungsfrist von zwölf Monaten.";
const LEVEL_AT = "2026-05-01T09:00:00Z";

// Was a Markdown file plus a `.meta.yaml` sidecar before taflux-okf/1; the
// same state now lives in the header: both sections confirmed by a human,
// with a confirmed level, one internal and one secret.
const MD = noteText({
  type: "guideline",
  title: "Kündigungsfristen",
  body: `## Standardfrist {#sec-c10001}\n\n${STANDARD}\n\n` + `## Sondervereinbarung {#${SECRET_ID}}\n\n${SPECIAL}`,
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
  /** Who asks; without it, the actor (`actorAsPerson`). */
  person?: Person;
}): Promise<{ client: Client; close: () => Promise<void> }> {
  const asker = over.person ?? (await actorAsPerson(bundle.root, over.actor ?? "agent"));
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
    `## Overview {#sec-a01f22}\n\n${AUTH_OVERVIEW}\n\n` + `## Timeout configuration {#sec-b1e8d4}\n\n${AUTH_TIMEOUT}`,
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
  await bundle.write("internal/guidelines/auth-service.md", AUTH_LEVELS_CONFIRMED);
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
      expect(structured.potential_omissions).toBe(1);
      expect(structured.omission_reason).toBe("confidentiality");
      expect(text).toMatch(/1 potential omission \(confidentiality\)/);
      // The count, and nothing beyond it. No id, no title, no rank, no score.
      // Asserted over the finding's own keys rather than over the whole result:
      // the visible hits legitimately carry scores, and a blanket search for
      // "score" would flag those and prove nothing about the finding.
      expect(new Set(Object.keys(structured))).toEqual(
        new Set([
          "hits",
          // The caller's own words that stand in none of the sections here (ADR 0134).
          "words_nowhere",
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
      expect(JSON.stringify(structured.hits)).not.toContain("zwölf Monaten");
    } finally {
      await c.close();
    }
  });

  it("returns hits and reports nothing withheld, for an unrelated query", async () => {
    // Counterpart to the test above: proves the checker doesn't warn on every query.
    await seed("L2");
    const c = await connect({ trustSpace: "cloud" });
    try {
      // This query must match only the confirmed overview section. Any query
      // that also matches the unconfirmed timeout section (including via the
      // note title "Auth Service") would rightly report an omission.
      const { text, structured } = await search(c, "issues short-lived tokens");

      // Check that something came back first: an empty result would pass the
      // "no omissions" checks below without proving anything.
      const hits = structured.hits as { section_id?: string }[] | undefined;
      expect(Array.isArray(hits)).toBe(true);
      expect(hits!.length).toBeGreaterThan(0);
      expect(JSON.stringify(hits)).toContain("auth-service");

      expect(structured.omissions_checked).toBe(true);
      expect(structured.potential_omissions).toBeUndefined();
      expect(structured.possible_omissions).toBeUndefined();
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
      const { text, structured } = await search(c, "auth service client timeout");
      // Not called confidential: it is `internal`, and somebody only has to
      // confirm it.
      expect(structured.unconfirmed_omissions).toBe(1);
      expect(structured.possible_omissions).toBe(true);
      expect(structured.potential_omissions).toBeUndefined();
      expect(structured.omission_reason).toBeUndefined();
      expect(text).toMatch(/1 potential omission \(not confirmed\)/);
      expect(text).not.toMatch(/\(confidentiality\)/);
      expect(JSON.stringify(structured.hits)).not.toContain("sec-b1e8d4");
      // Not a trust omission: strict/permissive cannot lift it.
      expect(structured.trust_omissions).toBeUndefined();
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
      expect(structured.omissions_checked).toBeUndefined();
      expect(structured.potential_omissions).toBeUndefined();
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
      expect(structured.potential_omissions).toBe(1);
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
      expect(structured.potential_omissions).toBeUndefined();
      expect(structured.possible_omissions).toBeUndefined();
      expect(text).not.toMatch(/incomplete|potential omission|confidentiality/);
    } finally {
      await c.close();
    }
  });

  it("gives existence but not the count at L1", async () => {
    await seed("L1");
    const c = await connect({ trustSpace: "cloud" });
    try {
      const { text, structured } = await search(c, SECRET_QUERY);
      expect(structured.possible_omissions).toBe(true);
      expect(structured.potential_omissions).toBeUndefined();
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
      expect(structured.potential_omissions).toBe(1);
    } finally {
      await quiet.close();
    }
    await bundle.cleanup();

    await seed("L0", "omission_disclosure: L2");
    const loud = await connect({ trustSpace: "cloud" });
    try {
      const { structured } = await search(loud, SECRET_QUERY);
      // And the other direction, which was never possible and still is not.
      expect(structured.potential_omissions).toBeUndefined();
      expect(structured.possible_omissions).toBeUndefined();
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
    count: { withheld: 0, checked: false },
  };

  it("states the uncertainty above L0 instead of implying completeness", () => {
    const f = modelFinding(base, "L2");
    expect(f.structured.omissions_checked).toBe(false);
    expect(f.text).toMatch(/could not be determined/);
    expect(f.text).toMatch(/possibly\s+incomplete/);
    expect(f.structured.potential_omissions).toBeUndefined();
  });

  it("still says nothing at L0, because L0 says nothing", () => {
    const f = modelFinding(base, "L0");
    expect(f.text).not.toMatch(/could not be determined/);
    expect(f.structured).toEqual({});
  });

  it("distinguishes a checked zero from an unchecked one", () => {
    const checked = modelFinding({ ...base, count: { withheld: 0, checked: true } }, "L2");
    expect(checked.structured.omissions_checked).toBe(true);
    expect(checked.text).not.toMatch(/could not be determined/);
  });
});

describe("a search is recorded nowhere (ADR 0112)", () => {
  /** Every file under `.taflux/`, as one text; empty without the folder. */
  const logs = async (): Promise<string> => {
    const dir = join(bundle.root, ".taflux");
    const names = await readdir(dir, { recursive: true }).catch(() => [] as string[]);
    const texts = await Promise.all(names.map((n) => readFile(join(dir, n), "utf8").catch(() => "")));
    return texts.join("\n");
  };

  it.each([
    ["cloud", "permissive"],
    ["local", "permissive"],
    ["local", "strict"],
  ])("in %s, %s: neither the text of the search nor what was left out", async (trustSpace, mode) => {
    await seed("L2");
    const c = await connect({ trustSpace });
    try {
      const res = await c.client.callTool({ name: "search_knowledge", arguments: { query: SECRET_QUERY, mode } });
      expect(res.isError).toBeFalsy();
      // The endpoint takes its request back after the answer, without
      // making the caller wait for it.
      await vi.waitFor(async () => expect(await logs()).not.toContain(SECRET_QUERY), { timeout: 5_000 });
      const log = await logs();
      expect(log).not.toContain(SECRET_ID);
      expect(log).not.toContain('"delivery"');
      expect(log).not.toContain('"omission"');
    } finally {
      await c.close();
    }
  });

  it("the tools that read the searches back are gone, also for a person", async () => {
    await seed("L2");
    const c = await connect({ actor: "human" });
    try {
      const names = (await c.client.listTools()).tools.map((x) => x.name);
      expect(names).toContain("search_knowledge");
      expect(names).not.toContain("list_deliveries");
      expect(names).not.toContain("get_delivery_status");
    } finally {
      await c.close();
    }
  });
});

describe("the reason for a left-out section", () => {
  const record = (withheld: number, unconfirmed?: number): DeliveryRecord => ({
    count: { withheld, ...(unconfirmed === undefined ? {} : { unconfirmed }), checked: true },
  });

  it("two numbers at L2, each with its reason", () => {
    const f = modelFinding(record(3, 2), "L2");
    expect(f.structured).toMatchObject({
      possible_omissions: true,
      potential_omissions: 1,
      omission_reason: "confidentiality",
      unconfirmed_omissions: 2,
    });
    expect(f.text).toMatch(/1 potential omission \(confidentiality\)/);
    expect(f.text).toMatch(/2 potential omissions \(not confirmed\)/);
  });

  it("not told apart: the stricter reason, confidentiality", () => {
    const f = modelFinding(record(2), "L2");
    expect(f.structured.potential_omissions).toBe(2);
    expect(f.structured.unconfirmed_omissions).toBeUndefined();
  });

  it("a level above the ceiling, unknown or missing is never «only not confirmed»", () => {
    const cloud: TrustSpace = { name: "cloud", max_classification: "internal" };
    expect(levelFitsSpace(cloud, { classification: "public" })).toBe(true);
    expect(levelFitsSpace(cloud, { classification: "internal" })).toBe(true);
    for (const classification of ["confidential", "secret", "intrenal", undefined]) {
      expect(levelFitsSpace(cloud, { classification }), String(classification)).toBe(false);
    }
    expect(levelFitsSpace({ ...cloud, max_classification: "oops" as never }, { classification: "public" })).toBe(false);
  });

  it("L1 and L0 do not say which reason it was", () => {
    // The number of unconfirmed sections is about sections this endpoint
    // does not hold: at L0 it would tell that there is something.
    expect(modelFinding(record(1, 1), "L1")).toEqual(modelFinding(record(1, 0), "L1"));
    expect(modelFinding(record(1, 1), "L0")).toEqual(modelFinding(record(0, 0), "L0"));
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
      const { text, structured } = await strictSearch(c, "auth service client timeout");
      expect(structured.trust_omissions).toBe(1);
      expect(structured.trust_omissions_liftable).toBe(true);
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
      const { text, structured } = await search(c, "auth service client timeout");
      expect(structured.trust_omissions).toBeUndefined();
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
      const { structured } = await strictSearch(c, "auth service client timeout");
      expect(structured.trust_omissions).toBe(1);
      // The local space filters nothing, so there is no confidentiality
      // finding at all, whatever the level.
      expect(structured.potential_omissions).toBeUndefined();
      expect(structured.possible_omissions).toBeUndefined();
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
      count: { withheld: 1, checked: true },
      trust: { withheld: 1, checked: true },
    };
    const f = modelFinding(both, "L2");
    expect(f.structured.potential_omissions).toBe(1);
    expect(f.structured.trust_omissions).toBe(1);
    // No combined figure under any name, and no "2" in the prose.
    expect(f.structured.omissions).toBeUndefined();
    expect(f.structured.total_omissions).toBeUndefined();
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
        count: { withheld: 0, checked: false },
        trust: { withheld: 2, checked: true },
      },
      "L2",
    );
    expect(f.structured.omissions_checked).toBe(false);
    expect(f.structured.trust_omissions).toBe(2);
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

/**
 * The counts are about what the asking person may read (concept, «Gegen
 * welchen Bestand gerechnet wird»; ADR 0009, point 8). A number that
 * included other bundles would tell her, question by question, which
 * topics exist there.
 */
describe("the counts say nothing about bundles the person may not read", () => {
  const LAURA: Person = { id: "laura", name: "Laura", groups: [] };
  const BOSS: Person = { id: "boss", name: "Boss", groups: ["geschaeftsleitung"] };
  const SHARE = "Der Bonus der Direktion beträgt zwanzig Prozent.";
  const PAYMENT = "Der Bonus der Direktion wird im März bezahlt.";
  const QUERY = "Bonus Direktion";

  /** One bundle for everybody, one for the management: a secret and an unconfirmed section. */
  async function twoBundles(): Promise<void> {
    bundle = await makeBundle();
    await bundle.write("internal/.taflux.yaml", "bundle_id: bnd_a1b2c3\nreaders:\n  - everyone\n");
    await bundle.write("leitung/.taflux.yaml", "bundle_id: bnd_d4e5f6\nreaders:\n  - geschaeftsleitung\n");
    await bundle.write(
      "leitung/bonus.md",
      noteText({
        type: "guideline",
        title: "Bonus",
        body: `## Bonus der Direktion {#sec-d10001}\n\n${SHARE}\n\n## Bonus Auszahlung {#sec-d10002}\n\n${PAYMENT}`,
        sections: [
          {
            id: "sec-d10001",
            tier: "binding",
            classification: "secret",
            classification_confirmed_at: LEVEL_AT,
            verified: [confirmedBy(SHARE, LEVEL_AT)],
          },
          { id: "sec-d10002", tier: "binding", classification: "internal", classification_confirmed_at: LEVEL_AT },
        ],
      }),
    );
    await bundle.write("schema/trust-spaces.md", policy("L2"));
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "two bundles"]);
  }

  async function ask(person: Person, trustSpace: string, mode: string) {
    const c = await connect({ person, trustSpace });
    try {
      const res = (await c.client.callTool({
        name: "search_knowledge",
        arguments: { query: QUERY, limit: 50, mode },
      })) as { structuredContent: Record<string, unknown>; content: { text: string }[] };
      return { ...res.structuredContent, text: res.content.map((x) => x.text).join("\n") } as Record<string, unknown>;
    } finally {
      await c.close();
    }
  }

  it("left out for confidentiality, at the cloud endpoint", async () => {
    await twoBundles();
    const laura = await ask(LAURA, "cloud", "permissive");
    expect(laura.omissions_checked).toBe(true);
    expect(laura.possible_omissions).toBeUndefined();
    expect(laura.potential_omissions).toBeUndefined();
    expect(laura.text).not.toMatch(/omission|incomplete/);
    expect(laura.unconfirmed_omissions).toBeUndefined();
    // The other half: who may read the bundle still learns that both are
    // missing, each with its own reason.
    const boss = await ask(BOSS, "cloud", "permissive");
    expect(boss.potential_omissions).toBe(1);
    expect(boss.unconfirmed_omissions).toBe(1);
  });

  it("left out for lack of a confirmation (strict), at the local endpoint", async () => {
    await twoBundles();
    const laura = await ask(LAURA, "local", "strict");
    expect(laura.trust_omissions).toBeUndefined();
    expect(laura.text).not.toMatch(/omission/);
    expect((await ask(BOSS, "local", "strict")).trust_omissions).toBe(1);
  });
});
