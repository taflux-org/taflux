import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { PostgresVecIndex } from "@taflux/retrieval";
import type { QueryOptions } from "@taflux/knowledge-store";

import { makeBundle, connectAs, noteText, REPO_MD, type Bundle } from "./helpers.js";

/**
 * `search_knowledge` with `folders` (ADR 0072): an agent narrows its search
 * to up to five folders, so the hits are not taken up by other folders.
 *
 * Both sides: the sections of the named folders are found though 60
 * elsewhere match better, and nothing outside the folders comes back; a
 * folder the person may not read answers exactly like one that does not
 * exist.
 */

const ROLES = `---\ntype: schema\ngroups:\n  menschen: [human]\n  andere: [jemand]\n---\n\n# Roles\n`;

let bundle: Bundle;

function note(title: string, id: string, body: string): string {
  return noteText({ title, body: `## ${title} {#${id}}\n\n${body}`, sections: [{ id }] });
}

beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/repo.md", REPO_MD);
  await bundle.write("schema/roles.md", ROLES);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "roles"]);
  const { client, close } = await connectAs(bundle.root, "human");
  for (const [path, readers] of [
    ["viel", ["everyone"]],
    ["klein", ["everyone"]],
    ["kleiner", ["everyone"]],
    ["geheim", ["andere"]],
  ] as const) {
    const res = await client.callTool({
      name: "create_bundle",
      arguments: { path, readers: [...readers], maintainers: [...readers] },
    });
    expect((res as { isError?: boolean }).isError, JSON.stringify(res)).not.toBe(true);
  }
  await close();
  for (let i = 0; i < 60; i++) {
    const id = `sec-7a${i.toString(16).padStart(4, "0")}`;
    await bundle.write(`viel/zahnrad-${i}.md`, note(`Zahnrad ${i}`, id, "Zahnrad Zahnrad Zahnrad."));
  }
  await bundle.write("klein/getriebe.md", note("Getriebe", "sec-7b0001", "Wellen, Lager und ein Zahnrad."));
  await bundle.write("kleiner/kette.md", note("Kette", "sec-7d0001", "Eine Kette über ein Zahnrad."));
  await bundle.write("geheim/x.md", note("Geheimes Zahnrad", "sec-7c0001", "Zahnrad geheim."));
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "zahnraeder"]);
});

afterEach(async () => {
  await bundle.cleanup();
});

type Res = { isError?: boolean; content: { text: string }[]; structuredContent?: Record<string, unknown> };

async function search(args: Record<string, unknown>): Promise<Res> {
  const c = await connectAs(bundle.root, "agent");
  try {
    return (await c.client.callTool({ name: "search_knowledge", arguments: args })) as Res;
  } finally {
    await c.close();
  }
}

const idsOf = (r: Res) =>
  ((r.structuredContent?.["hits"] ?? []) as { section_id: string }[]).map((h) => h.section_id);

describe("search_knowledge with folders", () => {
  it("finds the folder's section though 60 elsewhere match better, and nothing outside the folders", async () => {
    const narrowed = await search({ query: "Zahnrad", limit: 10, folders: ["klein"] });
    expect(narrowed.isError).not.toBe(true);
    expect(idsOf(narrowed)).toEqual(["sec-7b0001"]);
    // `klein` is a folder, not a beginning of a name: kleiner/ stays out.
    expect(idsOf(narrowed)).not.toContain("sec-7d0001");
    // Two folders, written with slashes: both, and only them.
    const two = await search({ query: "Zahnrad", limit: 10, folders: ["/klein/", "kleiner"] });
    expect(idsOf(two).sort()).toEqual(["sec-7b0001", "sec-7d0001"]);
  });

  it("a folder the person may not read answers like one that does not exist", async () => {
    const locked = await search({ query: "Zahnrad geheim", folders: ["geheim"] });
    const missing = await search({ query: "Zahnrad geheim", folders: ["gibt-es-nicht"] });
    expect(locked.isError).not.toBe(true);
    expect(idsOf(locked)).toEqual([]);
    expect(idsOf(missing)).toEqual([]);
    expect(locked.content[0]!.text.split("\n")[0]).toBe(missing.content[0]!.text.split("\n")[0]);
  });

  it("passes the folders as path prefixes and thorough to the index; at most five folders", async () => {
    const original = PostgresVecIndex.prototype.query;
    const seen: QueryOptions[] = [];
    PostgresVecIndex.prototype.query = async function (this: PostgresVecIndex, q, opts) {
      seen.push(opts);
      return original.call(this, q, opts);
    };
    try {
      await search({ query: "Zahnrad", folders: ["klein", "klein/"], thorough: true });
      await search({ query: "Zahnrad" });
    } finally {
      PostgresVecIndex.prototype.query = original;
    }
    expect(seen[0]!.paths).toEqual(["klein/"]);
    expect(seen[0]!.thorough).toBe(true);
    // Without folders nothing is narrowed and nothing is compared one by one.
    expect(seen[1]!.paths).toBeUndefined();
    expect(seen[1]!.thorough).toBeUndefined();
    // Six folders are refused by the input schema, before the tool runs
    // (an error answer or a rejected call, depending on the SDK version).
    const six = await search({ query: "Zahnrad", folders: ["a", "b", "c", "d", "e", "f"] }).catch(
      () => ({ isError: true, content: [] }) as Res,
    );
    expect(six.isError).toBe(true);
  });
});
