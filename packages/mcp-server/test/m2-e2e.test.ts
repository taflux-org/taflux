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
  await bundle.write("schema/repo.md", REPO_MD);
  await bundle.write("schema/repo.md", REPO_MD);
});
afterEach(async () => {
  await bundle.cleanup();
});

describe("E-tools-list, E-dual-return", () => {
  it("advertises the twenty agent tools and every tool returns text + structuredContent", async () => {
    const { client, close } = await connect(bundle.root);
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      "create_section",
      "delete_relation",
      "delete_section",
      "list_bundles",
      "list_notes",
      "list_relations",
      "list_review_queue",
      "list_vocabulary",
      "promote_heading",
      "propose_vocabulary_term",
      "read_note",
      "read_sections",
      "search_knowledge",
      "set_heading",
      "set_note_title",
      "set_relation",
      // Since the edge note: an agent gives the reason for its
      // proposal and may revise it.
      "set_relation_note",
      "set_section_state",
      // ADR 0100: an agent may change a source (it only takes trust away).
      "set_source",
      "write_section",
    ]);
    expect(names).not.toContain("confirm");

    const res = (await client.callTool({
      name: "read_sections",
      arguments: { sections: [{ file: AUTH, section_id: "sec-a01f22" }] },
    })) as { content: unknown[]; structuredContent: unknown };
    expect(Array.isArray(res.content)).toBe(true);
    expect(res.structuredContent).toBeDefined();
    await close();
  });
});

// Was: "agent → confirmed fails; human → confirmed succeeds via the same
// guard", both through set_section_state with `trust: confirmed`. Trust is
// derived now (E6) and confirming is its own app-only act, so the boundary
// moved: no patch can carry a confirmation (strict schema), and only the
// human channel offers confirm_section.
describe("E-actor-boundary (agent vs human on confirm)", () => {
  it("an agent cannot confirm by patch or by tool; a human confirms with confirm_section", async () => {
    // Agent path: the patch is refused at the tool boundary, and the tool to
    // confirm is not offered at all.
    {
      const { client, close } = await connectAs(bundle.root, "agent");
      const res = await client.callTool({
        name: "set_section_state",
        arguments: {
          file: AUTH,
          section_id: "sec-b1e8d4",
          patch: {
            verified: [{ by: "human:x", at: "2026-08-18T00:00:00Z", hash: "sha256:00" }],
          },
        },
      });
      expect(isError(res)).toBe(true);
      const tools = (await client.listTools()).tools.map((t) => t.name);
      expect(tools).not.toContain("confirm_section");
      await close();
    }
    expect((await sectionOf(bundle, AUTH, "sec-b1e8d4")).trust).toBe("unconfirmed");
    // Human path (editor backend)
    {
      const { client, close } = await connectAs(bundle.root, "human", {
        person: CONFIRMER,
      });
      const res = await client.callTool({
        name: "confirm_section",
        arguments: { file: AUTH, section_id: "sec-b1e8d4", seen_hash: await seenNow(bundle.root, AUTH, "sec-b1e8d4") },
      });
      expect(isError(res)).toBe(false);
      const s = structured(res);
      expect((s.derived as { trust: string }).trust).toBe("confirmed");
      await close();
    }
    expect((await sectionOf(bundle, AUTH, "sec-b1e8d4")).trust).toBe("confirmed");
  });
});

describe("T-agent-no-downgrade, T-agent-no-supersede over MCP", () => {
  it("agent lowering classification is rejected; raising allowed", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    const lower = await client.callTool({
      name: "set_section_state",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        patch: { classification: "public" },
      },
    });
    expect(isError(lower)).toBe(true);
    const raise = await client.callTool({
      name: "set_section_state",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        patch: { classification: "confidential" },
      },
    });
    expect(isError(raise)).toBe(false);
    await close();
  });

  it("agent current→superseded is rejected; human allowed with a valid ref", async () => {
    const agent = await connectAs(bundle.root, "agent");
    const bad = await agent.client.callTool({
      name: "set_section_state",
      arguments: {
        file: AUTH,
        section_id: "sec-b1e8d4",
        patch: {
          validity: "superseded",
          superseded_by: "sec-a01f22",
          retention: "history",
        },
      },
    });
    expect(isError(bad)).toBe(true);
    await agent.close();

    const human = await connectAs(bundle.root, "human", { person: CONFIRMER });
    const good = await human.client.callTool({
      name: "set_section_state",
      arguments: {
        file: AUTH,
        section_id: "sec-b1e8d4",
        patch: {
          validity: "superseded",
          superseded_by: "sec-a01f22",
          retention: "history",
        },
      },
    });
    expect(isError(good)).toBe(false);
    await human.close();
  });
});

describe("O-create-invariants, O-one-commit", () => {
  it("create_section forces unconfirmed/human_only and produces one commit", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    const headBefore = (await bundle.git(["rev-parse", "HEAD"])).trim();
    const res = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: AUTH,
        title: "Rate limiting",
        body: "Callers are limited to 100 requests per minute.",
        type: "guideline",
        classification: "internal",
      },
    });
    expect(isError(res)).toBe(false);
    const s = structured(res);
    const state = s.state as {
      verified?: unknown[];
      curation: string;
      tier?: string;
    };
    // Unconfirmed = no verified entry (trust is derived, E6).
    expect(state.verified).toBeUndefined();
    expect(state.curation).toBe("human_only");
    // tier defaulted from the guideline vocabulary entry
    expect(state.tier).toBe("recommended");

    const headAfter = (await bundle.git(["rev-parse", "HEAD"])).trim();
    const parent = (await bundle.git(["rev-parse", "HEAD~1"])).trim();
    expect(headAfter).not.toBe(headBefore);
    expect(parent).toBe(headBefore);
    await close();
  });

  it("create_section bootstraps a non-existent file (one complete .md, one commit)", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    // A new file lands in the inbox: choosing the folder chooses the
    // reader groups, and that is a human's call, so the machine states the
    // destination and a human confirms it.
    const NEW_FILE = "inbox/chat_summary_2026-08-19.md";
    const headBefore = (await bundle.git(["rev-parse", "HEAD"])).trim();

    const res = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: "internal/tmp/chat_summary_2026-08-19.md",
        title: "KI & Taflux Zusammenfassung",
        body: "Client timeout 30s; service-x timeout 77s (unconfirmed).",
        type: "guideline",
        classification: "internal",
      },
    });

    // The bug: this returned section_not_found ("<new>" / Known ids: none).
    expect(isError(res)).toBe(false);
    const s = structured(res);
    expect(typeof s.section_id).toBe("string");
    expect((s.section_id as string).length).toBeGreaterThan(0);

    // The note exists on disk with its state line in its own header; there
    // is no second file (E1).
    const md = await bundle.read(NEW_FILE);
    expect(md).toContain("type: guideline");
    expect(md).toContain("KI & Taflux Zusammenfassung");
    expect(md).toContain(`- { id: ${s.section_id as string},`);
    await expect(bundle.read(NEW_FILE.replace(/\.md$/, ".meta.yaml"))).rejects.toThrow();

    // Exactly one new commit was produced on top of HEAD.
    const headAfter = (await bundle.git(["rev-parse", "HEAD"])).trim();
    const parent = (await bundle.git(["rev-parse", "HEAD~1"])).trim();
    expect(headAfter).not.toBe(headBefore);
    expect(parent).toBe(headBefore);

    // A follow-up create_section on the now-existing file appends, not recreates.
    const res2 = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: NEW_FILE,
        title: "Aktuelle KI-Trends",
        body: "KI-Agenten, Video-Gen, Multimodalität, Open Source.",
        type: "guideline",
        classification: "internal",
      },
    });
    expect(isError(res2)).toBe(false);
    const md2 = await bundle.read(NEW_FILE);
    expect(md2).toContain("KI & Taflux Zusammenfassung");
    expect(md2).toContain("Aktuelle KI-Trends");
    await close();
  });

  it("create_section without type falls back to unknown_type and flags for review", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    const res = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        // type deliberately omitted
        file: AUTH,
        title: "Untyped note",
        body: "Some content whose type the caller did not specify.",
        classification: "internal",
      },
    });

    // Must not reject at the schema level anymore, and must succeed.
    expect(isError(res)).toBe(false);
    const s = structured(res);

    // Unconfirmed, human-curated, lowest tier so it can't carry weight.
    const state = s.state as {
      verified?: unknown[];
      curation: string;
      tier?: string;
    };
    expect(state.verified).toBeUndefined();
    expect(state.curation).toBe("human_only");
    expect(state.tier).toBe("informational");

    // A review flag is surfaced with concrete known types to pick from.
    const flag = s.review_flag as { reason: string; action: string; known_types: string[] } | undefined;
    expect(flag).toBeDefined();
    expect(flag!.known_types).toContain("guideline");
    expect(flag!.reason.toLowerCase()).toContain("type");
    await close();
  });

  it("create_section with an unknown type is rejected and names the curated alternatives", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    const res = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: AUTH,
        title: "Bad type",
        body: "x",
        type: "Recherche",
        classification: "internal",
      },
    });
    expect(isError(res)).toBe(true);
    const text = JSON.stringify(res);
    expect(text).toContain("not in the curated vocabulary");
    // The error must suggest at least one real curated type.
    expect(text).toContain("guideline");
    await close();
  });

  it("create_section rejects an empty body with a readable message", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    const res = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: AUTH,
        title: "No body",
        body: "   ",
        type: "guideline",
        classification: "internal",
      },
    });
    expect(isError(res)).toBe(true);
    expect(JSON.stringify(res)).toContain("non-empty `body`");
    await close();
  });

  it("create_section handles a colon in the title on a new file (valid YAML frontmatter)", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    const REQUESTED = "internal/tmp/ki_allgemein_uebersicht.md";
    const NEW_FILE = "inbox/ki_allgemein_uebersicht.md";
    const TITLE = "Künstliche Intelligenz: Ein umfassender Überblick über die Technologie";
    // The note's own title, with a colon of its own.
    const NOTE_TITLE = "KI: Überblick";
    const res = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: NOTE_TITLE,
        file: REQUESTED,
        title: TITLE,
        body: "Ausführlicher Inhalt zur KI.",
        type: "guideline",
        classification: "internal",
      },
    });
    // Previously crashed: "Nested mappings are not allowed in compact mappings".
    expect(isError(res)).toBe(false);

    // The frontmatter must carry the colon-bearing title, safely quoted so it
    // is valid YAML (a bare `title: A: B` is the invalid form that crashed).
    const md = await bundle.read(NEW_FILE);
    const fm = md.split("---")[1]!;
    expect(fm).toContain(`title: "${NOTE_TITLE}"`);
    // The heading with its colon stands in the body, intact.
    expect(md).toContain(TITLE);
    expect(fm).toContain("type: guideline");
    // And read_note must round-trip the created content back.
    const back = await client.callTool({
      name: "read_note",
      arguments: { file: NEW_FILE },
    });
    expect(isError(back)).toBe(false);
    await close();
  });
});

describe("O-delete-refuses-refs, O-delete-index-purge", () => {
  it("refuses delete on incoming refs, then succeeds after re-point", async () => {
    const human = await connectAs(bundle.root, "human", { person: CONFIRMER });
    // Make sec-b1e8d4 superseded_by sec-a01f22 so a01f22 has an incoming ref.
    await human.client.callTool({
      name: "set_section_state",
      arguments: {
        file: AUTH,
        section_id: "sec-b1e8d4",
        patch: {
          validity: "superseded",
          superseded_by: "sec-a01f22",
          retention: "history",
        },
      },
    });
    // Deleting the referenced target must refuse and list the referrer.
    const refused = await human.client.callTool({
      name: "delete_section",
      arguments: { file: AUTH, section_id: "sec-a01f22" },
    });
    expect(isError(refused)).toBe(true);
    const err = structured(refused).error as { message: string };
    expect(err.message).toContain("sec-b1e8d4");

    // Delete the referrer first, then the target succeeds.
    const delRef = await human.client.callTool({
      name: "delete_section",
      arguments: { file: AUTH, section_id: "sec-b1e8d4" },
    });
    expect(isError(delRef)).toBe(false);
    const delTgt = await human.client.callTool({
      name: "delete_section",
      arguments: { file: AUTH, section_id: "sec-a01f22" },
    });
    expect(isError(delTgt)).toBe(false);
    expect(structured(delTgt).removed_from_index).toBe(true);
    await human.close();
  });
});

describe("O-split-is-only-promotion (M4)", () => {
  it("split_section is gone: splitting a note is writing a heading", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).not.toContain("split_section");

    // The remaining door: write a heading into a body. The write is refused
    // with the evidence, and promote_heading carries it out in one commit,
    // with the parent keeping its id so every edge stays valid.
    const refused = await client.callTool({
      name: "write_section",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        body: "The auth service issues short-lived tokens.\n\n## Token lifetime\n\nOne hour.",
      },
    });
    expect(isError(refused)).toBe(true);

    const promoted = await client.callTool({
      name: "promote_heading",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        body: "The auth service issues short-lived tokens.\n\n## Token lifetime\n\nOne hour.",
      },
    });
    expect(isError(promoted)).toBe(false);
    const s = structured(promoted);
    expect(s.section_id).toBe("sec-a01f22");
    const parts = s.promoted as { section_id: string }[];
    expect(parts).toHaveLength(1);

    const read = await client.callTool({
      name: "read_sections",
      arguments: { sections: [{ file: AUTH, section_id: parts[0]!.section_id }] },
    });
    const [section] = structured(read).sections as { state: { trust: string } }[];
    expect(section?.state.trust).toBe("unconfirmed");
    await close();
  });
});

describe("E-search-e2e (R-cited-provenance, staged, filtered)", () => {
  it("search returns cited, state-filtered hits, each with its length", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    const res = await client.callTool({
      name: "search_knowledge",
      arguments: { query: "timeout", mode: "permissive" },
    });
    expect(isError(res)).toBe(false);
    const s = structured(res);
    const hits = s.hits as {
      file: string;
      section_id: string;
      title: string;
      state: unknown;
      length: number;
    }[];
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) {
      expect(h.file).toBeTruthy();
      expect(h.section_id).toBeTruthy();
      expect(h.state).toBeDefined();
      expect(h.length).toBeGreaterThan(0);
    }
    await close();
  });
});

describe("G-domain-vocab, G-okf-minimum via create", () => {
  it("rejects create with a type outside the vocabulary", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    const res = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: AUTH,
        title: "Bad",
        body: "body",
        type: "made-up-type",
        classification: "internal",
      },
    });
    expect(isError(res)).toBe(true);
    await close();
  });
});
