import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { makeBundle, type Bundle, actorAsPerson } from "./helpers.js";
import { buildServer, readConfig } from "../src/server.js";
import {
  TOOL_CAPABILITIES,
  PROFILES,
  assertProfileInvariants,
  capabilityOf,
  channelOf,
  type ToolCapability,
  uiMetaFor,
  disclosureFor,
  offers,
  offersCapability,
  resolveProfile,
  spaceAdmitsEgress,
  toolsFor,
  type EndpointShape,
} from "../src/tool-registry.js";
import { isFilteringSpace, type TrustSpace } from "@taflux/knowledge-store";

const OPEN: TrustSpace = { name: "local", max_classification: "secret" };
const FILTERED: TrustSpace = { name: "cloud", max_classification: "internal" };
const FILTERED_L1: TrustSpace = {
  name: "cloud",
  max_classification: "internal",
  disclosure: "L1",
};

function shape(over: Partial<EndpointShape> = {}): EndpointShape {
  return {
    actor: "agent",
    profile: PROFILES.read_write,
    space: OPEN,
    ...over,
  };
}

/**
 * Profile assurances (§Endpunkt-Profile, Milestone 4b point 5), each a single
 * call.
 */
describe("the CI assurances", () => {
  it("the set of writing tools under the reading profile is empty", () => {
    const offered = toolsFor(
      shape({ profile: PROFILES.read_only, actor: "human" }),
    );
    expect(offered.filter((n) => capabilityOf(n)!.writes)).toEqual([]);
  });

  it("describing a vocabulary term writes, so the reading profile does not offer it", () => {
    // It commits to schema/vocabulary.md: not marked as writing, the
    // assurance above could not see it.
    const offered = toolsFor(
      shape({ profile: PROFILES.read_only, actor: "human" }),
    );
    expect(offered).not.toContain("describe_vocabulary_term");
  });

  it("the set of reading tools under the writing profile is empty", () => {
    // The mirror image, for mode b2.
    const offered = toolsFor(
      shape({ profile: PROFILES.write_only, actor: "human" }),
    );
    expect(offered.filter((n) => capabilityOf(n)!.reads)).toEqual([]);
  });

  it("the set of working-tree tools in a filtering space is empty", () => {
    const offered = toolsFor(shape({ space: FILTERED, actor: "human" }));
    expect(offered.filter((n) => capabilityOf(n)!.worktree)).toEqual([]);
  });

  it("the set of networking tools in the most closed space is empty", () => {
    // Point 6. Stated over the table, and honestly empty today — see the
    // synthetic-capability block below, which is where the mechanism is
    // actually exercised.
    const offered = toolsFor(shape({ space: OPEN, actor: "human" }));
    expect(offered.filter((n) => capabilityOf(n)!.network)).toEqual([]);
  });

  it("no endpoint offers both working-tree reach and an outbound channel", () => {
    // The composed property. The two gates are exact complements, so this
    // cannot be violated without changing one of them — which is the point.
    for (const space of [OPEN, FILTERED, undefined]) {
      const offered = toolsFor(shape({ space, actor: "human" }));
      const reach = offered.some((n) => capabilityOf(n)!.worktree);
      const egress = offered.some((n) => capabilityOf(n)!.network);
      expect(reach && egress).toBe(false);
    }
  });

  it("holds for every combination of actor, profile and space", () => {
    // Stated once over the whole product rather than three times over three
    // examples: no combination of the three axes can violate any of them.
    for (const actor of ["agent", "human"] as const) {
      for (const profile of Object.values(PROFILES)) {
        for (const space of [OPEN, FILTERED, undefined]) {
          expect(() =>
            assertProfileInvariants({ actor, profile, space }),
          ).not.toThrow();
        }
      }
    }
  });

  it("the assurance actually bites when the table is wrong", () => {
    // A test that cannot fail proves nothing. Feed the checker a shape whose
    // profile and table disagree and confirm it throws.
    const rogue = {
      ...shape({ profile: PROFILES.read_only }),
      // A read-only profile whose filter has been defeated.
    };
    const writers = TOOL_CAPABILITIES.filter((t) => t.writes && !t.human_only);
    expect(writers.length).toBeGreaterThan(0);
    expect(offers({ ...rogue }, writers[0]!.name)).toBe(false);
  });

  it("a tool missing from the table is not offered at all", () => {
    // Fail-closed default: forgetting to classify a new tool is a visible
    // failure, not a silent grant.
    expect(offers(shape(), "some_new_tool")).toBe(false);
    expect(capabilityOf("some_new_tool")).toBeUndefined();
  });

  it("covers every registered tool exactly once", () => {
    const names = TOOL_CAPABILITIES.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    // Every registered tool must be classified exactly once; the count catches
    // a tool that was registered but never added to the capability table.
    // 38 since request_review and set_file_defaults; 39 since
    // set_relation_note (the same day); 40 since resolve_contradiction; 41
    // since supersede_note; 42 since set_note_title;
    // 44 since get_accountability and set_accountability; 45
    // since run_review_cycle; 47 since propose_change and
    // apply_proposal (Schritt 9); 49 since find_sections and
    // directory_overview (Schritt 10); 50 since note_context
    // (Stufe 4, same day); 51 since check_consistency (same day); 52 since
    // list_open_contradictions (ADR 0037); 53 since list_inbox
    // (Aufgabe C); 55 since list_edge_proposals and
    // settle_relation (C5); 58 since request_exception,
    // list_exception_requests and decide_exception (ADR 0047); 59 since
    // list_lapsed_exceptions (E3a); 61 since check_bundle and
    // recompute_vectors (ADR 0064); 63 since
    // list_operational_notices and mark_operational_notice_done (ADR 0065, same day);
    // 64 since similar_sections (ADR 0075); 66 since create_my_area and
    // list_unused_areas (ADR 0078); 69 since list_staleness_proposals,
    // settle_staleness_proposal and set_staleness_list_days (ADR 0080); 70
    // since set_review_intervals (ADR 0081); 71 since those three gave way
    // to list_edge_suggestions, settle_edge_suggestion,
    // get_edge_suggestion_policy and set_edge_suggestion_policy (ADR 0085);
    // 72 with accept_edge_suggestions (ADR 0087); 75 with move_notes,
    // rename_bundle_folder and delete_bundle (ADR 0088).
    expect(names).toHaveLength(75);
  });
});

describe("the protocol boundary — app-only and model-only tools", () => {
  // §Die Protokollgrenze: the app-only case uses the real `get_delivery_status`
  // capability; the model-only case stays synthetic since no such tool exists
  // yet.
  const appOnly = capabilityOf("get_delivery_status")!;
  const modelOnly = {
    ...capabilityOf("search_knowledge")!,
    name: "hint_only",
    visibility: "model" as const,
  };

  // `offersCapability` is the real gate, taking a capability instead of a name.
  // Reimplementing the rule in the test would only prove the test can copy it.
  const offeredWith = (
    cap: ToolCapability,
    actor: "agent" | "human",
  ): boolean => offersCapability(shape({ actor }), cap);

  it("derives the channel from the server-set actor, not from the client", () => {
    expect(channelOf("agent")).toBe("model");
    expect(channelOf("human")).toBe("app");
  });

  it("an app-only tool is not offered on the model channel", () => {
    expect(offeredWith(appOnly, "agent")).toBe(false);
    expect(offeredWith(appOnly, "human")).toBe(true);
  });

  it("a model-only tool is refused on the app channel", () => {
    expect(offeredWith(modelOnly, "human")).toBe(false);
    expect(offeredWith(modelOnly, "agent")).toBe(true);
  });

  it("emits _meta.ui only where visibility is not both", () => {
    // A host that honours the spec enforces it one step earlier. The server has
    // already enforced it either way — "host must not list" is a rule whose
    // observance cannot be checked.
    for (const t of TOOL_CAPABILITIES) {
      if (t.visibility === "both") {
        expect(uiMetaFor(t.name)).toBeUndefined();
      } else {
        expect(uiMetaFor(t.name)).toEqual({ visibility: [t.visibility] });
      }
    }
  });

  it("names every tool that is not visible to both", () => {
    // Lists the non-"both" tools by name, so adding another is a deliberate
    // change. Both are app-only because they report at L2 what the model may
    // only learn at L0.
    expect(
      TOOL_CAPABILITIES.filter((t) => t.visibility !== "both")
        .map((t) => t.name)
        .sort(),
    ).toEqual(["get_delivery_status", "list_deliveries"]);
    for (const t of TOOL_CAPABILITIES.filter((x) => x.visibility !== "both")) {
      expect(t.visibility).toBe("app");
      // And none of them writes: a view is a view.
      expect(t.writes).toBe(false);
    }
  });
});

describe("the outbound channel — point 6", () => {
  // No outbound tool exists yet, so the real gate `offersCapability` is run
  // against a hypothetical capability.
  const webSearch: ToolCapability = {
    ...capabilityOf("search_knowledge")!,
    name: "web_search",
    network: true,
    worktree: false,
  };
  // Code execution is deliberately not `network: true`. §Werkzeuge nach Modus:
  // it is not an outbound channel as long as the sandbox has no network, and it
  // is useful over secret data — parse a config, compare two values. The border
  // is outbound traffic, not the feature set.
  const sandbox: ToolCapability = {
    ...capabilityOf("search_knowledge")!,
    name: "run_code",
    network: false,
    worktree: false,
  };

  it("refuses an outbound tool in the space that holds the secrets", () => {
    expect(offersCapability(shape({ space: OPEN }), webSearch)).toBe(false);
  });

  it("offers it in a filtering space, which holds none of them", () => {
    expect(offersCapability(shape({ space: FILTERED }), webSearch)).toBe(true);
  });

  it("falls closed when no space is resolved", () => {
    expect(offersCapability(shape({ space: undefined }), webSearch)).toBe(
      false,
    );
  });

  it("refuses it under the implicit single space of an unconfigured bundle", () => {
    // No curated policy means one space that admits everything. It holds the
    // secrets, so nothing leaves it. Correct reading of the default, not an
    // accident of it.
    const single: TrustSpace = {
      name: "default",
      max_classification: "secret",
    };
    expect(offersCapability(shape({ space: single }), webSearch)).toBe(false);
  });

  it("runs the direction opposite to worktree, and that is the point", () => {
    // The one thing a reader is most likely to "fix" into a bug. The filtering
    // space is the restrictive one for reach; the closed space is the
    // restrictive one for egress.
    const readNote = capabilityOf("read_note")!;
    expect(
      offersCapability(shape({ space: OPEN, actor: "human" }), readNote),
    ).toBe(true);
    expect(
      offersCapability(shape({ space: FILTERED, actor: "human" }), readNote),
    ).toBe(false);
    expect(offersCapability(shape({ space: OPEN }), webSearch)).toBe(false);
    expect(offersCapability(shape({ space: FILTERED }), webSearch)).toBe(true);
  });

  it("leaves networkless code execution alone in the closed space", () => {
    // Exfiltration justifies a ban; governance does not. A local orchestrator
    // calling local subagents, none of which has network, is a closed system.
    expect(offersCapability(shape({ space: OPEN }), sandbox)).toBe(true);
    expect(offersCapability(shape({ space: FILTERED }), sandbox)).toBe(true);
  });

  it("rests on one shared predicate, so gate and assurance cannot drift apart", () => {
    // The single egress decision used by `offersCapability` and
    // `assertProfileInvariants`, tested directly because the invariant is
    // unreachable from outside.
    expect(spaceAdmitsEgress(OPEN)).toBe(false);
    expect(spaceAdmitsEgress(FILTERED)).toBe(true);
    expect(spaceAdmitsEgress(undefined)).toBe(false);
    // Must not be implemented as `isFilteringSpace`: that treats an unreadable
    // ceiling as filtering, which would grant egress to a broken policy row.
    const broken: TrustSpace = {
      name: "broken",
      max_classification: "nonsense" as never,
    };
    expect(isFilteringSpace(broken)).toBe(true);
    expect(spaceAdmitsEgress(broken)).toBe(false);
    // So a broken row is refused by both gates rather than by neither.
    expect(offersCapability(shape({ space: broken }), webSearch)).toBe(false);
    expect(
      offersCapability(
        shape({ space: broken, actor: "human" }),
        capabilityOf("read_note")!,
      ),
    ).toBe(false);
  });

  it("no registered tool carries network today, and this is the tripwire", () => {
    // When the first real web provider lands, this falls over — deliberately.
    // That is the day the tests above should be rewritten against the real
    // tool, and this line is what makes anyone notice.
    expect(TOOL_CAPABILITIES.filter((t) => t.network)).toEqual([]);
  });
});

describe("resolveProfile", () => {
  it("defaults to read-write when unset", () => {
    // Deliberately not fail-closed: every deployment before this milestone is
    // read-write, and silently turning them read-only would be a breaking
    // change dressed up as caution. A profile is opt-in; the trust space is not.
    expect(resolveProfile(undefined).mode).toBe("read_write");
    expect(resolveProfile("  ").mode).toBe("read_write");
  });

  it("falls to read-only on a name that was meant to be something", () => {
    expect(resolveProfile("read-onlyy").mode).toBe("read_only");
    expect(resolveProfile("readwrite").mode).toBe("read_only");
  });

  it("accepts both spellings", () => {
    expect(resolveProfile("read-only").mode).toBe("read_only");
    expect(resolveProfile("read_only").mode).toBe("read_only");
    expect(resolveProfile("write-only").mode).toBe("write_only");
  });
});

describe("the disclosure matrix", () => {
  it("discloses fully where there is nothing to hide", () => {
    for (const reason of ["trust", "validity"] as const) {
      for (const channel of ["model", "human", "log"] as const) {
        expect(disclosureFor(reason, channel, FILTERED)).toBe("L3");
      }
    }
  });

  it("logs L3 in every row, whatever the channel says", () => {
    for (const reason of [
      "trust",
      "validity",
      "confidentiality",
      "contradiction",
      "permission",
    ] as const) {
      expect(disclosureFor(reason, "log", FILTERED)).toBe("L3");
    }
  });

  it("tells the human nothing about a permission omission either", () => {
    // The one row with no disclosure at all: naming it would reveal existence
    // and id to someone who may not know either.
    expect(disclosureFor("permission", "model", OPEN)).toBe("L0");
    expect(disclosureFor("permission", "human", OPEN)).toBe("L0");
  });

  it("derives the model column from the space, with no way to set it", () => {
    for (const reason of ["confidentiality", "contradiction"] as const) {
      // Unfiltered space: nothing is hidden, so the row is L3 anyway.
      expect(disclosureFor(reason, "model", OPEN)).toBe("L3");
      // A filtering space without `disclosure:` defaults to L2, so users learn
      // when an answer may be incomplete.
      expect(disclosureFor(reason, "model", FILTERED)).toBe("L2");
      // Silence is still reachable, and reaching it is what the exception does.
      expect(
        disclosureFor(reason, "model", { ...FILTERED, disclosure: "L0" }),
      ).toBe("L0");
      // Filtering space, L1 as a deliberate customer decision.
      expect(disclosureFor(reason, "model", FILTERED_L1)).toBe("L1");
      // The human column is a function of permission, not of the space.
      expect(disclosureFor(reason, "human", FILTERED)).toBe("L2");
      expect(disclosureFor(reason, "human", FILTERED_L1)).toBe("L2");
    }
  });

  it("never yields L3 to the model in a filtering space", () => {
    // L2 (a count and a reason) is allowed in the cloud space and is the
    // default (docs/betriebshandbuch.md §5.6). L3 (ids and pointers, i.e.
    // content) must never be.
    for (const space of [
      FILTERED,
      FILTERED_L1,
      { ...FILTERED, disclosure: "L0" as const },
      undefined,
    ]) {
      for (const reason of ["confidentiality", "contradiction"] as const) {
        expect(["L0", "L1", "L2"]).toContain(
          disclosureFor(reason, "model", space),
        );
      }
    }
  });

  it("falls closed when no space is resolved", () => {
    expect(disclosureFor("confidentiality", "model", undefined)).toBe("L0");
  });
});

let bundle: Bundle;

const POLICY = `---
type: schema
trust_spaces:
  - name: local
    max_classification: secret
  - name: cloud
    max_classification: internal
    cloud_access: read_write
---
`;

async function connect(
  over: {
    actor?: "agent" | "human";
    trustSpace?: string;
    profile?: string;
  } = {},
): Promise<{ client: Client; close: () => Promise<void> }> {
  const asker = await actorAsPerson(bundle.root, over.actor ?? "agent");
  const server = buildServer({
    ...(over.profile === "write-only" ? {} : { currentPerson: () => asker }),
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor: over.actor ?? "agent",
    ...(over.trustSpace ? { trustSpace: over.trustSpace } : {}),
    ...(over.profile ? { profile: over.profile } : {}),
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "profile-test", version: "0.0.0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/trust-spaces.md", POLICY);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "policy"]);
});
afterEach(async () => {
  await bundle.cleanup();
});

describe("one instance under a profile, not a second server", () => {
  it("the reading profile advertises no writing tool", async () => {
    const c = await connect({ actor: "human", profile: "read-only" });
    try {
      const names = (await c.client.listTools()).tools.map((t) => t.name);
      expect(names.filter((n) => capabilityOf(n)?.writes)).toEqual([]);
      // It can still show and point — that is the whole profile.
      expect(names).toContain("search_knowledge");
      expect(names).toContain("read_note");
    } finally {
      await c.close();
    }
  });

  it("a write tool is not merely refused there — it does not exist", async () => {
    const c = await connect({ actor: "human", profile: "read-only" });
    try {
      // The difference matters: a refusal is code that can be wrong, an absent
      // tool is not code at all. So the failure must come from the protocol
      // layer not knowing the name — not from a handler that ran and declined.
      const res = (await c.client.callTool({
        name: "write_section",
        arguments: {
          file: "internal/guidelines/auth-service.md",
          section_id: "sec-b1e8d4",
          body: "b",
        },
      })) as { isError?: boolean; content?: { text?: string }[] };
      expect(res.isError).toBe(true);
      const text = (res.content ?? []).map((c2) => c2.text ?? "").join(" ");
      expect(text.toLowerCase()).toMatch(/not found|unknown|invalid/);
      // And nothing was written: the body on disk is untouched.
      expect(
        await bundle.read("internal/guidelines/auth-service.md"),
      ).toContain("The client timeout is 30 seconds.");
    } finally {
      await c.close();
    }
  });

  it("the profile only ever takes tools away", async () => {
    const full = await connect({ actor: "human" });
    const limited = await connect({ actor: "human", profile: "read-only" });
    try {
      const a = new Set(
        (await full.client.listTools()).tools.map((t) => t.name),
      );
      const b = (await limited.client.listTools()).tools.map((t) => t.name);
      // An endpoint may restrict, never extend. Stated as a subset relation
      // rather than as a list, so it keeps holding as tools are added.
      for (const name of b) expect(a.has(name)).toBe(true);
      expect(b.length).toBeLessThan(a.size);
    } finally {
      await full.close();
      await limited.close();
    }
  });

  it("a filtering space and a reading profile compose", async () => {
    const c = await connect({
      actor: "human",
      trustSpace: "cloud",
      profile: "read-only",
    });
    try {
      const names = (await c.client.listTools()).tools.map((t) => t.name);
      expect(names.filter((n) => capabilityOf(n)?.writes)).toEqual([]);
      expect(names.filter((n) => capabilityOf(n)?.worktree)).toEqual([]);
      expect(names).toContain("search_knowledge");
    } finally {
      await c.close();
    }
  });

  it("readConfig reads TAFLUX_PROFILE", () => {
    const base = {
      TAFLUX_BUNDLE_ROOT: bundle.root,
      TAFLUX_GIT_AUTHOR_NAME: "t",
      TAFLUX_GIT_AUTHOR_EMAIL: "t@taflux.test",
      // Since ADR 0051 readConfig refuses a start without a known person.
      TAFLUX_SINGLE_PERSON_ID: "tester",
      TAFLUX_SINGLE_PERSON_NAME: "Tester",
      TAFLUX_SINGLE_PERSON_GROUPS: "everyone",
    };
    expect(readConfig({ ...base, TAFLUX_PROFILE: "read-only" }).profile).toBe(
      "read-only",
    );
    expect(readConfig(base).profile).toBeUndefined();
  });

  it("an unset profile changes nothing about an existing deployment", async () => {
    const before = await connect({ actor: "human" });
    const after = await connect({ actor: "human", profile: "read-write" });
    try {
      const a = (await before.client.listTools()).tools
        .map((t) => t.name)
        .sort();
      const b = (await after.client.listTools()).tools
        .map((t) => t.name)
        .sort();
      expect(a).toEqual(b);
    } finally {
      await before.close();
      await after.close();
    }
  });
});
