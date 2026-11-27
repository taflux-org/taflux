import { describe, it, expect, beforeEach, afterEach } from "vitest";
import pg from "pg";
import { DEFAULT_SPACE_NAME, TafluxError } from "@taflux/knowledge-store";

import { confirmedBy, connectAs, makeBundle, noteText, type Bundle } from "./helpers.js";
import { CatalogDirectory } from "../src/directory.js";
import { SystemGit } from "../src/git-adapter.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { findSectionsOp, OWN_COMMIT_WAIT_MS } from "../src/operations/find-sections.js";
import { testIndexHarness } from "../src/indexer/test-harness.js";

/**
 * `find_sections` and the directory under it (Teil C, Schritt 10,
 * 2026-11-21). The rows themselves are held equal to the editor's old
 * browser lists in editor/test/find-sections.integration.test.ts; here:
 *
 *  - without a usable directory the list is refused, never read from every
 *    file (Entscheid 32);
 *  - a list waits for a commit of the asker's own, at most five seconds,
 *    and says when it is behind (§6 Frage 6);
 *  - «last confirmed» is the latest human confirmation by time, as
 *    derive.ts has it, also in a list out of order (Befund 3 of the
 *    Übergabe, decided 2026-11-21).
 */

const TEXT = "Der Text dieser Regel.";

let bundle: Bundle;

beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write(
    "regeln/a.md",
    noteText({
      title: "Regeln",
      body: `## Regel {#sec-f20001}\n\n${TEXT}`,
      sections: [
        {
          id: "sec-f20001",
          // Out of order, as a merge or a hand edit leaves it: the latest
          // confirmation is the FIRST line.
          verified: [
            confirmedBy(TEXT, "2026-06-01T09:00:00Z", "human:spaet"),
            confirmedBy(TEXT, "2026-02-01T09:00:00Z", "human:frueh"),
          ],
        },
      ],
    }),
  );
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "seed"]);
});

afterEach(async () => {
  await bundle.cleanup();
});

type Res = { isError?: boolean; structuredContent?: Record<string, unknown> };

async function find(args: Record<string, unknown>): Promise<Res> {
  const c = await connectAs(bundle.root, "human");
  try {
    return (await c.client.callTool({ name: "find_sections", arguments: args })) as Res;
  } finally {
    await c.close();
  }
}

const rowsOf = (r: Res) =>
  (r.structuredContent?.["rows"] ?? []) as {
    id: string;
    derived: { last_reviewed?: string };
  }[];

describe("find_sections without a usable directory", () => {
  it("is refused with directory_unavailable, and reads no file", async () => {
    const fs = new BundleFileSystem(bundle.root);
    let opened = 0;
    const counting = {
      ...fs,
      readFile: (p: string) => {
        if (p.endsWith(".md") && !p.startsWith("schema/")) opened++;
        return fs.readFile(p);
      },
      writeFile: (p: string, c: string) => fs.writeFile(p, c),
      listFiles: (g: string) => fs.listFiles(g),
    };
    for (const directory of [
      undefined,
      { narrow: async () => undefined },
      { narrow: async () => undefined, lists: async () => undefined },
    ]) {
      const err = await findSectionsOp(
        { fs: counting, ...(directory ? { directory } : {}), who: "human" },
        {},
      ).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(TafluxError);
      expect((err as TafluxError).detail?.reason).toBe("directory_unavailable");
    }
    expect(opened).toBe(0);
  });

  it("a directory of an older layout is not usable until it is read again", async () => {
    // The harness reads the repository once (first call), then the layout
    // is set back as an older index service would have left it.
    expect(rowsOf(await find({})).map((r) => r.id)).toContain("sec-f20001");
    await testIndexHarness()!.settled(bundle.root);
    const url = testIndexHarness()!.databaseUrlFor(bundle.root, DEFAULT_SPACE_NAME);
    const dir = new CatalogDirectory(url, new SystemGit(bundle.root));
    const c = new pg.Client({ connectionString: url });
    await c.connect();
    try {
      expect(await dir.lists()).toBeDefined();
      await c.query("UPDATE catalog.repos SET layout = 2");
      expect(await dir.lists()).toBeUndefined();
    } finally {
      await c.end();
      await dir.close();
    }
  });
});

describe("find_sections and the asker's own commit", () => {
  it("says it is behind when the directory has not read the newest commit", async () => {
    expect((await find({})).structuredContent?.["behind"]).toBeUndefined();
    // By hand, not announced to the index service: its marker stays behind.
    await bundle.write("regeln/b.md", noteText({
      title: "Neu",
      body: "## Neu {#sec-f20002}\n\nVon Hand.",
      sections: [{ id: "sec-f20002" }],
    }));
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "by hand"]);
    const head = (await bundle.git(["rev-parse", "HEAD"])).trim();
    const t0 = Date.now();
    const res = await find({ commit: head });
    const waited = Date.now() - t0;
    expect(res.isError).not.toBe(true);
    expect(res.structuredContent?.["behind"]).toBe(true);
    // It waited, and not longer than the limit (plus the call itself).
    expect(waited).toBeGreaterThanOrEqual(OWN_COMMIT_WAIT_MS - 200);
    expect(waited).toBeLessThan(OWN_COMMIT_WAIT_MS + 4000);
    // The answer is the directory's: without the note nobody announced.
    expect(rowsOf(res).map((r) => r.id)).toContain("sec-f20001");
    expect(rowsOf(res).map((r) => r.id)).not.toContain("sec-f20002");
  }, 30_000);

  it("with fresh, waits for the newest commit the same way", async () => {
    await find({});
    await bundle.write("regeln/c.md", noteText({
      title: "Neu",
      body: "## Neu {#sec-f20003}\n\nVon Hand.",
      sections: [{ id: "sec-f20003" }],
    }));
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "by hand"]);
    const t0 = Date.now();
    const res = await find({ fresh: true });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(OWN_COMMIT_WAIT_MS - 200);
    expect(res.structuredContent?.["behind"]).toBe(true);
  }, 30_000);

  it("does not wait for a commit the directory has read", async () => {
    await find({});
    const head = (await bundle.git(["rev-parse", "HEAD"])).trim();
    const t0 = Date.now();
    const res = await find({ commit: head });
    expect(Date.now() - t0).toBeLessThan(OWN_COMMIT_WAIT_MS);
    expect(res.structuredContent?.["behind"]).toBeUndefined();
    const fresh = await find({ fresh: true });
    expect(fresh.structuredContent?.["behind"]).toBeUndefined();
  });
});

describe("«last confirmed» in the directory", () => {
  it("is the latest human confirmation by time, also when the list is out of order", async () => {
    const res = await find({});
    expect(rowsOf(res).find((r) => r.id === "sec-f20001")?.derived.last_reviewed).toBe(
      "2026-06-01T09:00:00Z",
    );
    // The filter «confirmed before» goes by the same instant: before
    // 2026-03-01 is not true of this section, before 2026-07-01 is.
    const before = async (d: string) =>
      rowsOf(await find({ filters: { confirmed: [d] } })).map((r) => r.id);
    expect(await before("2026-03-01")).not.toContain("sec-f20001");
    expect(await before("2026-07-01")).toContain("sec-f20001");
    // And the row the directory holds names that instant and its person.
    await testIndexHarness()!.settled(bundle.root);
    const url = testIndexHarness()!.databaseUrlFor(bundle.root, DEFAULT_SPACE_NAME);
    const c = new pg.Client({ connectionString: url });
    await c.connect();
    try {
      const row = (
        await c.query<{ verified_by: string; verified_at: Date; last_reviewed: string }>(
          "SELECT verified_by, verified_at, last_reviewed FROM catalog.sections WHERE section_id = 'sec-f20001'",
        )
      ).rows[0]!;
      expect(row.verified_by).toBe("human:spaet");
      expect(row.verified_at.toISOString()).toBe("2026-06-01T09:00:00.000Z");
      expect(row.last_reviewed).toBe("2026-06-01T09:00:00Z");
    } finally {
      await c.end();
    }
  });
});
