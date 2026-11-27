import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readableBundlesFor } from "@taflux/knowledge-store";
import { PostgresCatalog } from "@taflux/retrieval";

import { connectAs, copyKgiRepo } from "./helpers.js";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { loadBundleMap } from "../src/bundle-registry.js";

/**
 * `note_context` by section id checks the found file against the reader
 * circle before reading it (todo 2026-11-21: «tote Wächter»). No real path
 * reaches that check: the directory is asked only for readable bundles.
 * So the test makes the directory answer wrongly (it names a file of a
 * bundle the person may not read) and holds that the tool refuses and
 * reads nothing. Gegenprobe: the same person reads a note she may read.
 */

let dir: string;
let root: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "taflux-ctx-guard-"));
  root = join(dir, "repo");
  await copyKgiRepo(root);
}, 300_000);

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("note_context by section id, with a directory that answers wrongly", () => {
  it("refuses a file the person may not read, before reading it", async () => {
    const fs = new BundleFileSystem(root);
    const map = await loadBundleMap(fs);
    const gl = map.byPath("geschaeftsleitung")!.bundle_id;
    const [id, p] = Object.entries(KGI_PEOPLE!).find(([, x]) => {
      const ids = new Set(readableBundlesFor(map, { id: "x", name: "x", groups: x.groups }).ids);
      return ids.has(map.byPath("grundlagen")!.bundle_id) && !ids.has(gl);
    })!;
    const person = { id, name: p.name, groups: p.groups };
    const secret = (await fs.listFiles("geschaeftsleitung")).find((f) => f.endsWith(".md") && !f.endsWith("index.md"))!;
    const open = (await fs.listFiles("grundlagen")).find((f) => f.endsWith(".md") && !f.endsWith("index.md"))!;
    const c = await connectAs(root, "human", { person });
    const proto = PostgresCatalog.prototype as unknown as {
      locate: (ids: string[], readable: string[]) => Promise<unknown[]>;
    };
    const orig = proto.locate;
    let answer = secret;
    proto.locate = async (ids) => ids.map((sid) => ({ path: answer, section_id: sid, title: "x" }));
    try {
      // The first call lets the index service read the repository.
      await c.client.callTool({ name: "directory_overview", arguments: {} });
      const refused = (await c.client.callTool({
        name: "note_context",
        arguments: { section_id: "sec-000001" },
      })) as { isError?: boolean; structuredContent?: unknown };
      expect(refused.isError).toBe(true);
      expect(JSON.stringify(refused.structuredContent)).toContain("bundle_not_readable");
      expect(JSON.stringify(refused.structuredContent)).not.toContain("sections");
      // Gegenprobe: a file she may read is read.
      answer = open;
      const read = (await c.client.callTool({
        name: "note_context",
        arguments: { section_id: "sec-000001" },
      })) as { isError?: boolean; structuredContent?: { file?: string } };
      expect(read.isError, JSON.stringify(read).slice(0, 300)).not.toBe(true);
      expect(read.structuredContent?.file).toBe(open);
    } finally {
      proto.locate = orig;
      await c.close();
    }
  }, 300_000);
});
