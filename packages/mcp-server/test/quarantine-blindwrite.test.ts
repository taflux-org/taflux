import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { buildServer } from "../src/server.js";
import {
  toolsFor,
  PROFILES,
  type EndpointShape,
} from "../src/tool-registry.js";
import { makeBundle, type Bundle, actorAsPerson, STARTER } from "./helpers.js";
import { sectionOf } from "./helpers.js";

/**
 * E5-a §3.2: a blind write lands in quarantine, and the write-only endpoint is
 * the only thing that can produce one.
 *
 *  - write_section is not offered under write_only (it overwrites; a blind
 *    writer may only add). Decision E5-§3.2(a).
 *  - a write-only endpoint requires TAFLUX_CLIENT_ID or it refuses to start.
 *  - create_section under write_only produces a quarantined section stamped
 *    with the client id; the same call under read_write does not.
 */

const OPEN: EndpointShape["space"] = {
  name: "open",
  max_classification: "secret",
};

describe("write_only offers create_section but not write_section", () => {
  it("write_section is absent, create_section present", () => {
    const offered = toolsFor({
      actor: "agent",
      profile: PROFILES.write_only,
      space: OPEN,
    });
    expect(offered).toContain("create_section");
    expect(offered).not.toContain("write_section");
  });
});

describe("a write-only endpoint refuses to start without a client id", () => {
  let bundle: Bundle;
  beforeEach(async () => {
    bundle = await makeBundle();
  });
  afterEach(async () => {
    await bundle.cleanup();
  });

  it("throws a startup error naming TAFLUX_CLIENT_ID", () => {
    expect(() =>
      buildServer({
        bundleRoot: bundle.root,
        author: { name: "t", email: "t@taflux.test" },
        profile: "write-only",
        // no clientId
      }),
    ).toThrow(/TAFLUX_CLIENT_ID/);
  });

  it("starts once a client id is supplied", () => {
    expect(() =>
      buildServer({
        bundleRoot: bundle.root,
        author: { name: "t", email: "t@taflux.test" },
        profile: "write-only",
        clientId: "acme-blindwriter",
      }),
    ).not.toThrow();
  });

  it("read_write does not require a client id", () => {
    expect(() =>
      buildServer({
        bundleRoot: bundle.root,
        author: { name: "t", email: "t@taflux.test" },
        currentPerson: () => STARTER,
        // default profile, no clientId
      }),
    ).not.toThrow();
  });
});

describe("create_section quarantines only under the blind-write profile", () => {
  let bundle: Bundle;
  beforeEach(async () => {
    bundle = await makeBundle();
  });
  afterEach(async () => {
    await bundle.cleanup();
  });

  async function connect(over: {
    profile?: string;
    clientId?: string;
  }): Promise<{ client: Client; close: () => Promise<void> }> {
    const asker = await actorAsPerson(bundle.root, "agent");
    const server = buildServer({
      ...(over.profile === "write-only" ? {} : { currentPerson: () => asker }),
      bundleRoot: bundle.root,
      author: { name: "t", email: "t@taflux.test" },
      actor: "agent",
      ...(over.profile ? { profile: over.profile } : {}),
      ...(over.clientId ? { clientId: over.clientId } : {}),
    });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "q-test", version: "0.0.0" });
    await Promise.all([server.connect(st), client.connect(ct)]);
    return {
      client,
      close: async () => {
        await client.close();
        await server.close();
      },
    };
  }

  // Read the header straight off the tree — a write-only endpoint cannot
  // read, so verification has to go around it, which is exactly right: the
  // property is a fact on disk, not something the endpoint reports.
  async function stateOf(file: string, sectionId: string) {
    const s = await sectionOf(bundle, file, sectionId);
    return s.state ? { ...s.state, trust: s.trust } : undefined;
  }

  it("a blind write is born quarantined and stamped with the client id", async () => {
    const { client, close } = await connect({
      profile: "write-only",
      clientId: "acme-blindwriter",
    });
    let sectionId: string;
    let file: string;
    try {
      const res = await client.callTool({
        name: "create_section",
        arguments: {
          note_title: "",
          file: "internal/guidelines/blind.md",
          title: "Beobachtung",
          body: "Ein blind geschriebener Absatz.",
          type: "guideline",
          classification: "internal",
        },
      });
      const sc = (res as { structuredContent?: Record<string, unknown> })
        .structuredContent!;
      file = sc["file"] as string;
      sectionId = sc["section_id"] as string;
    } finally {
      await close();
    }

    const st = await stateOf(file, sectionId);
    expect(st?.quarantine?.by).toBe("acme-blindwriter");
    // Quarantine is orthogonal to trust — the section is still unconfirmed, not
    // a fourth trust value.
    expect(st?.trust).toBe("unconfirmed");
  });

  it("the same call under read_write is not quarantined", async () => {
    const { client, close } = await connect({}); // default read-write
    let sectionId: string;
    let file: string;
    try {
      const res = await client.callTool({
        name: "create_section",
        arguments: {
          note_title: "",
          file: "internal/guidelines/normal.md",
          title: "Beobachtung",
          body: "Ein normal geschriebener Absatz.",
          type: "guideline",
          classification: "internal",
        },
      });
      const sc = (res as { structuredContent?: Record<string, unknown> })
        .structuredContent!;
      file = sc["file"] as string;
      sectionId = sc["section_id"] as string;
    } finally {
      await close();
    }

    const st = await stateOf(file, sectionId);
    expect(st?.quarantine).toBeUndefined();
    expect(st?.trust).toBe("unconfirmed");
  });

  it("the blind-write receipt carries a token + editor URL, and the token is on the section (§3.3)", async () => {
    const { client, close } = await connect({
      profile: "write-only",
      clientId: "acme-blindwriter",
    });
    let sc: Record<string, unknown>;
    try {
      const res = await client.callTool({
        name: "create_section",
        arguments: {
          note_title: "",
          file: "internal/guidelines/receipt.md",
          title: "Beobachtung",
          body: "Blind geschrieben, mit Quittung.",
          type: "guideline",
          classification: "internal",
        },
      });
      sc = (res as { structuredContent?: Record<string, unknown> })
        .structuredContent!;
      // The receipt reaches the client in both the text and the structured
      // content; the text is what an agent actually reads.
      const textOut = (
        (res as { content?: { type: string; text?: string }[] }).content ?? []
      )
        .map((c) => c.text ?? "")
        .join(" ");
      expect(textOut).toMatch(/editor\/quarantine\//);
    } finally {
      await close();
    }

    const receipt = sc["quarantine"] as
      { token: string; editor_url: string; client_id: string } | undefined;
    expect(receipt).toBeDefined();
    expect(receipt!.token).toMatch(/^qtok-/);
    expect(receipt!.editor_url).toContain(receipt!.token);
    expect(receipt!.client_id).toBe("acme-blindwriter");

    // The token binds to exactly this section: it is stored on the section's
    // sidecar entry, which is how the editor resolves it back to one section.
    const st = await stateOf(sc["file"] as string, sc["section_id"] as string);
    expect(st?.quarantine?.token).toBe(receipt!.token);
  });
});
