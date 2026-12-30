import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { seenHash } from "@taflux/knowledge-store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { buildServer } from "../src/server.js";
import { actorAsPerson, type Bundle, CONFIRMER, makeBundle, REPO_MD, sectionOf, seenNow } from "./helpers.js";

/**
 * E5-a §3.4: the three quarantine exits, reached through the real MCP tools the
 * editor uses, plus the token resolution (§3.3) and the list filters.
 *
 *  - Befreien  → free_section       lands on unconfirmed, never confirmed
 *  - Commit    → confirm_section    lands on confirmed, flag cleared
 *  - Verfall   → delete_section     section gone from the tree
 *  - the receipt token resolves to exactly the one section (list_quarantine)
 *
 * «Befreien ≠ Bestätigen» is the load-bearing distinction, so it gets its own
 * assertion: freeing must not produce a confirmation.
 */

let bundle: Bundle;
beforeEach(async () => {
  bundle = await makeBundle();
  // An operator is needed for confirm (the Commit exit attributes a review).
  await bundle.write("schema/repo.md", REPO_MD);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "operator"]);
});
afterEach(async () => {
  await bundle.cleanup();
});

async function endpoint(over: {
  actor?: "agent" | "human";
  profile?: string;
  clientId?: string;
}): Promise<{ client: Client; close: () => Promise<void> }> {
  const agentPerson = await actorAsPerson(bundle.root, "agent");
  const server = buildServer({
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor: over.actor ?? "agent",
    // Since ADR 0051 every endpoint has a person, except the write-only one.
    ...((over.actor ?? "agent") === "human"
      ? { currentPerson: () => CONFIRMER }
      : over.profile === "write-only"
        ? {}
        : { currentPerson: () => agentPerson }),
    ...(over.profile ? { profile: over.profile } : {}),
    ...(over.clientId ? { clientId: over.clientId } : {}),
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "q34", version: "0.0.0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

/** Blind-write one section, return its file/id/token from the receipt. */
async function blindWrite(body = "Blind geschriebener Absatz."): Promise<{
  file: string;
  section_id: string;
  token: string;
}> {
  const { client, close } = await endpoint({
    profile: "write-only",
    clientId: "acme-blindwriter",
  });
  try {
    const res = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: "internal/guidelines/blind.md",
        title: "Beobachtung",
        body,
        type: "guideline",
        classification: "internal",
      },
    });
    const sc = (res as { structuredContent?: Record<string, unknown> }).structuredContent!;
    const receipt = sc.quarantine as { token: string };
    return {
      file: sc.file as string,
      section_id: sc.section_id as string,
      token: receipt.token,
    };
  } finally {
    await close();
  }
}

/** The state line (from the note's header) and its derived trust. */
async function stateOf(file: string, sectionId: string) {
  const s = await sectionOf(bundle, file, sectionId);
  return s.state ? { ...s.state, trust: s.trust } : undefined;
}

describe("the receipt token resolves to exactly one section", () => {
  it("list_quarantine with the token returns that one section", async () => {
    const w = await blindWrite();
    const { client, close } = await endpoint({ actor: "human" });
    try {
      const res = await client.callTool({
        name: "list_quarantine",
        arguments: { token: w.token },
      });
      const sc = (res as { structuredContent?: Record<string, unknown> }).structuredContent!;
      const items = sc.items as {
        file: string;
        section_id: string;
        body: string;
      }[];
      expect(items).toHaveLength(1);
      expect(items[0]!.section_id).toBe(w.section_id);
      // The editor shows the body — this is the one place the text is meant to
      // be seen, by a person.
      expect(items[0]!.body).toContain("Blind geschrieben");
    } finally {
      await close();
    }
  });

  it("carries the server-set arrival time, which the header already holds", async () => {
    // E-UX4: `quarantined_at` is returned and is the server's clock at write
    // time, not a caller-chosen value. Instants are to the second (§2.4).
    const sec = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "Z");
    const before = sec(new Date(Date.now() - 1000));
    const w = await blindWrite();
    const after = sec(new Date(Date.now() + 1000));
    const { client, close } = await endpoint({ actor: "human" });
    try {
      const res = await client.callTool({
        name: "list_quarantine",
        arguments: { token: w.token },
      });
      const items = (res as { structuredContent?: Record<string, unknown> }).structuredContent!.items as {
        quarantined_at?: string;
      }[];
      const at = items[0]!.quarantined_at;
      expect(at).toBeDefined();
      expect(at! >= before && at! <= after).toBe(true);
      const state = await stateOf(w.file, w.section_id);
      expect(at).toBe(state?.quarantine?.at);
    } finally {
      await close();
    }
  });

  it("a token that matches nothing yields an empty list, not an error", async () => {
    await blindWrite();
    const { client, close } = await endpoint({ actor: "human" });
    try {
      const res = await client.callTool({
        name: "list_quarantine",
        arguments: { token: "qtok-doesnotexist" },
      });
      expect(res.isError).toBeFalsy();
      const sc = (res as { structuredContent?: Record<string, unknown> }).structuredContent!;
      expect((sc.items as unknown[]).length).toBe(0);
    } finally {
      await close();
    }
  });

  it("client_id filters the list to one writer", async () => {
    await blindWrite();
    const { client, close } = await endpoint({ actor: "human" });
    try {
      const mine = await client.callTool({
        name: "list_quarantine",
        arguments: { client_id: "acme-blindwriter" },
      });
      const other = await client.callTool({
        name: "list_quarantine",
        arguments: { client_id: "someone-else" },
      });
      expect(
        ((mine as { structuredContent?: Record<string, unknown> }).structuredContent!.items as unknown[]).length,
      ).toBe(1);
      expect(
        ((other as { structuredContent?: Record<string, unknown> }).structuredContent!.items as unknown[]).length,
      ).toBe(0);
    } finally {
      await close();
    }
  });
});

describe("Befreien → free_section", () => {
  it("lands on unconfirmed and clears the quarantine fields — never confirmed", async () => {
    const w = await blindWrite();
    const { client, close } = await endpoint({ actor: "human" });
    try {
      const res = await client.callTool({
        name: "free_section",
        arguments: { file: w.file, section_id: w.section_id },
      });
      expect(res.isError).toBeFalsy();
    } finally {
      await close();
    }
    const st = await stateOf(w.file, w.section_id);
    // The whole point of «Befreien ≠ Bestätigen»: no entry, no stamp.
    expect(st?.trust).toBe("unconfirmed");
    expect(st?.quarantine).toBeUndefined();
    expect(st?.verified).toBeUndefined();
    expect(st?.classification_confirmed_at).toBeUndefined();
  });

  it("an agent cannot free a section", async () => {
    const w = await blindWrite();
    // A read-write agent endpoint does not even offer free_section (human-only),
    // so calling it is an error — the withholding is the enforcement.
    const { client, close } = await endpoint({});
    try {
      const res = await client.callTool({
        name: "free_section",
        arguments: { file: w.file, section_id: w.section_id },
      });
      expect(res.isError).toBe(true);
    } finally {
      await close();
    }
    // Still quarantined.
    const st = await stateOf(w.file, w.section_id);
    expect(st?.quarantine?.by).toBe("acme-blindwriter");
  });
});

describe("Commit → confirm_section", () => {
  it("lands on confirmed and clears the quarantine fields in one act", async () => {
    const w = await blindWrite();
    const { client, close } = await endpoint({ actor: "human" });
    try {
      const res = await client.callTool({
        name: "confirm_section",
        arguments: {
          file: w.file,
          section_id: w.section_id,
          seen_hash: await seenNow(bundle.root, w.file, w.section_id),
        },
      });
      expect(res.isError).toBeFalsy();
    } finally {
      await close();
    }
    const st = await stateOf(w.file, w.section_id);
    expect(st?.trust).toBe("confirmed");
    expect(st?.verified?.[0]?.by).toBe("human:mmuster");
    expect(st?.quarantine).toBeUndefined();
  });

  it("only the text the list showed: another one stays in quarantine, unconfirmed", async () => {
    const w = await blindWrite();
    const { client, close } = await endpoint({ actor: "human" });
    try {
      const list = await client.callTool({ name: "list_quarantine", arguments: {} });
      const items = (list.structuredContent as { items: { section_id: string; seen_hash: string }[] }).items;
      const shown = items.find((i) => i.section_id === w.section_id)!.seen_hash;
      expect(shown).toBe(await seenNow(bundle.root, w.file, w.section_id));
      const res = await client.callTool({
        name: "confirm_section",
        arguments: { file: w.file, section_id: w.section_id, seen_hash: seenHash("Another", "text") },
      });
      expect(res.isError).toBe(true);
    } finally {
      await close();
    }
    const st = await stateOf(w.file, w.section_id);
    expect(st?.trust).toBe("unconfirmed");
    expect(st?.quarantine?.by).toBe("acme-blindwriter");
  });
});

describe("Verfall → delete_section", () => {
  it("removes the section from the working tree", async () => {
    const w = await blindWrite();
    const { client, close } = await endpoint({ actor: "human" });
    try {
      const res = await client.callTool({
        name: "delete_section",
        arguments: { file: w.file, section_id: w.section_id },
      });
      expect(res.isError).toBeFalsy();
    } finally {
      await close();
    }
    const st = await stateOf(w.file, w.section_id);
    expect(st).toBeUndefined();
  });
});
