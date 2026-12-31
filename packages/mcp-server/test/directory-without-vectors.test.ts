import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { DEFAULT_SPACE_NAME, type EmbedderPort } from "@taflux/knowledge-store";
import { HashingEmbedder, PostgresCatalog, PostgresVecIndex } from "@taflux/retrieval";
import { freshTestDatabase, type TestDatabase } from "@taflux/retrieval/testing";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SystemGit } from "../src/git-adapter.js";
import { Indexer } from "../src/indexer/indexer.js";
import { type Bundle, CONFIRMER, connectAs, makeBundle, noteText, seenNow } from "./helpers.js";

/**
 * The directory does not wait for the vectors (ADR 0129). Without the
 * embedding service the search index stays at the old commit, but the editor
 * reads, writes and finds a new section by its id; when the service is back,
 * the next pass brings the search index up, with the right edges.
 */

const NOTE = "internal/guidelines/auth-service.md";
const TIMEOUT = "sec-b1e8d4";

/** What the tools called here answer, together. */
interface Answer {
  file: string;
  section_id: string;
  sections: { body: string }[];
  rows: { id: string }[];
  behind?: true;
  meaning_unavailable?: true;
}

describe("the editor without the embedding service", () => {
  let up = true;
  // An embedding service that can be switched off, as the endpoint calls it.
  const service = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => {
      body += d;
    });
    req.on("end", () => {
      if (!up) {
        res.writeHead(503);
        res.end("down");
        return;
      }
      const input = [JSON.parse(body).input].flat() as string[];
      res.setHeader("content-type", "application/json");
      void new HashingEmbedder(8)
        .embed(input)
        .then((all) => res.end(JSON.stringify({ data: all.map((embedding, index) => ({ index, embedding })) })));
    });
  });
  const saved = { ...process.env };
  beforeAll(async () => {
    await new Promise<void>((ok) => service.listen(0, "127.0.0.1", ok));
    process.env.TAFLUX_EMBEDDER = "llama";
    process.env.TAFLUX_EMBED_URL = `http://127.0.0.1:${(service.address() as AddressInfo).port}/v1/embeddings`;
    process.env.TAFLUX_EMBED_DIMENSION = "8";
  });
  afterAll(() => {
    for (const k of ["TAFLUX_EMBEDDER", "TAFLUX_EMBED_URL", "TAFLUX_EMBED_DIMENSION"]) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    service.close();
  });

  for (const [when, first] of [
    ["fails later", true],
    ["was never there, the database is empty", false],
  ] as const) {
    it(`${when}: opens, saves, confirms, and finds a new section by its id`, async () => {
      up = first;
      const bundle = await makeBundle();
      const c = await connectAs(bundle.root, "human", { person: CONFIRMER });
      const call = async (name: string, args: Record<string, unknown>) => {
        const r = await c.client.callTool({ name, arguments: args });
        expect(r.isError, `${name}: ${JSON.stringify(r.content)}`).not.toBe(true);
        return r.structuredContent as unknown as Answer;
      };
      try {
        if (first) await call("find_sections", {});
        up = false;
        expect((await call("note_context", { file: NOTE })).sections).toHaveLength(2);
        expect((await call("note_context", { section_id: TIMEOUT })).file).toBe(NOTE);
        await call("write_section", { file: NOTE, section_id: TIMEOUT, body: "The client timeout is 45 seconds." });
        expect((await call("note_context", { section_id: TIMEOUT })).sections[1]?.body).toContain("45 seconds");
        await call("confirm_section", {
          file: NOTE,
          section_id: TIMEOUT,
          seen_hash: await seenNow(bundle.root, NOTE, TIMEOUT),
          classification: "internal",
        });
        const made = await call("create_section", {
          file: NOTE,
          title: "Retries",
          body: "Three attempts, then an error.",
          type: "guideline",
        });
        expect((await call("note_context", { section_id: made.section_id })).file).toBe(NOTE);
        const list = await call("find_sections", { words: ["attempts"] });
        expect(list.rows.map((r) => r.id)).toEqual([made.section_id]);
        expect(list.behind).toBeUndefined();
        // The other side: the search by meaning is what is missing, and it says so.
        expect((await call("find_sections", { words: ["attempts"], ranking: "meaning" })).meaning_unavailable).toBe(
          true,
        );
      } finally {
        up = true;
        await c.close();
        await bundle.cleanup();
      }
    }, 60_000);
  }
});

describe("a pass without vectors", () => {
  /** Fails while `down`; waits while `gate` is set. */
  class Switchable implements EmbedderPort {
    private readonly inner = new HashingEmbedder(64);
    readonly dimension = 64;
    down = false;
    gate: Promise<void> | undefined;
    async embed(texts: string[]): Promise<number[][]> {
      await this.gate;
      if (this.down) throw new Error("no embedding service");
      return this.inner.embed(texts);
    }
  }

  let bundle: Bundle;
  let db: TestDatabase;
  let store: PostgresCatalog;
  let index: PostgresVecIndex;
  let embedder: Switchable;
  let indexer: Indexer;

  const start = (parallelWriteNotes?: number) => {
    indexer = new Indexer({
      git: new SystemGit(bundle.root),
      embedder,
      spaces: [{ name: DEFAULT_SPACE_NAME, url: db.url }],
      log: () => undefined,
      ...(parallelWriteNotes !== undefined ? { parallelWriteNotes } : {}),
    });
  };
  const head = async () => (await bundle.git(["rev-parse", "HEAD"])).trim();
  const commit = async (rel: string, text: string) => {
    await bundle.write(rel, text);
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-qm", "x"]);
  };

  beforeEach(async () => {
    bundle = await makeBundle();
    db = await freshTestDatabase("t_novec");
    embedder = new Switchable();
    store = new PostgresCatalog(db.url, { readOnly: true });
  });
  /** The first pass, then a reader: it refuses a database without tables. */
  const firstPass = async () => {
    await indexer.sync();
    index = new PostgresVecIndex({ embedder, url: db.url, readOnly: true });
  };
  afterEach(async () => {
    await store.close();
    await index.close();
    await indexer.close();
    await db.drop();
    await bundle.cleanup();
  });

  for (const [size, bound] of [
    ["small", undefined],
    ["large, space by space", 0],
  ] as const) {
    it(`${size}: the directory is at the commit, the search index stays; then both, and nothing differs`, async () => {
      await commit("team/.taflux.yaml", "bundle_id: bnd_c1c1c1\nreaders: [everyone]\n");
      await commit(
        "team/older.md",
        noteText({
          title: "Older",
          body: "## Plan {#sec-cc0004}\n\nLater: [goal](taflux://bnd_c1c1c1/sec-cc0001).",
          sections: [{ id: "sec-cc0004" }],
        }),
      );
      start(bound);
      await firstPass();
      const before = await head();
      embedder.down = true;
      // The section an older note already links to arrives during the outage.
      await commit(
        "team/new.md",
        noteText({ title: "New", body: "## Goal {#sec-cc0001}\n\nA goal.", sections: [{ id: "sec-cc0001" }] }),
      );
      await expect(indexer.sync()).rejects.toThrow(/no embedding service/);
      await commit(
        "team/from.md",
        noteText({
          title: "From",
          body: "## Start {#sec-cc0002}\n\nSee [goal](taflux://bnd_c1c1c1/sec-cc0001).",
          sections: [{ id: "sec-cc0002" }],
        }),
      );
      await expect(indexer.sync()).rejects.toThrow(/no embedding service/);
      expect(await store.indexedCommit()).toBe(await head());
      expect(await index.indexedCommit()).toBe(before);
      expect((await store.locate(["sec-cc0002"], ["bnd_c1c1c1"])).map((l) => l.path)).toEqual(["team/from.md"]);

      // The directory is ahead now: the pass must not take edges from it as
      // if it stood at the search index's commit.
      embedder.down = false;
      await indexer.sync();
      expect(await index.indexedCommit()).toBe(await head());
      const links = await index.backlinks("team/new.md", "sec-cc0001");
      expect(links.filter((e) => e.origin === "text").map((e) => e.section_id)).toEqual(["sec-cc0002", "sec-cc0004"]);
      const check = await indexer.checkConsistency();
      expect(check.spaces[0]?.differing_notes, JSON.stringify(check)).toBe(0);
      expect(check.directory?.differing_notes).toBe(0);
    }, 60_000);
  }

  it("a slow embedding service does not hold up the directory", async () => {
    start();
    await firstPass();
    const before = await head();
    let open: () => void = () => undefined;
    embedder.gate = new Promise((ok) => {
      open = ok;
    });
    await commit(
      "internal/guidelines/slow.md",
      noteText({ title: "Slow", body: "## Slow {#sec-cc0003}\n\nText.", sections: [{ id: "sec-cc0003" }] }),
    );
    const pass = indexer.sync();
    await expect.poll(() => store.indexedCommit(), { timeout: 10_000 }).toBe(await head());
    expect(await index.indexedCommit()).toBe(before);
    open();
    await pass;
    expect(await index.indexedCommit()).toBe(await head());
  }, 60_000);
});
