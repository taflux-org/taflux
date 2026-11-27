import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, it, expect, afterEach } from "vitest";
import { HashingEmbedder } from "@taflux/retrieval";

import { wiringFromEnv, type WiringInput } from "../src/indexer/wiring.js";
import { IndexerClient } from "../src/indexer/client.js";
import { InProcessIndexService } from "../src/indexer/in-process.js";
import { NullAuditLog } from "../src/audit.js";
import { DeferredCountService } from "../src/indexer/deferred-counts.js";

/**
 * How an endpoint reaches its index: the start rules (indexer/wiring.ts).
 *
 * What held until 2026-11-20 (`configuredIndexBackend`): SQLite was the
 * default, `TAFLUX_INDEX=postgres` with `TAFLUX_PG_URL` switched to
 * PostgreSQL, and a typo never changed the storage. Decided 2026-11-20
 * (docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-23ede69, Entscheide 4 and 20):
 * SQLite is gone, and no endpoint writes an index itself. The old default is
 * asserted the other way round below, not deleted: a configuration from
 * before must not start quietly with another storage.
 *
 * The rule that stays: half a configuration refuses to start, it never
 * falls back to something else.
 */

const PG = "postgres://u:p@db:5432/x";
let root: string | undefined;

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = undefined;
});

function input(
  env: NodeJS.ProcessEnv,
  opts: { spaceName?: string; cloud?: boolean } = {},
): WiringInput {
  root = mkdtempSync(join(tmpdir(), "taflux-wiring-"));
  if (opts.cloud) {
    mkdirSync(join(root, "schema"));
    writeFileSync(
      join(root, "schema", "trust-spaces.md"),
      "---\ntype: schema\ntrust_spaces:\n  - name: local\n    max_classification: secret\n" +
        "  - name: cloud\n    max_classification: internal\n---\n\n## Trust spaces\n",
    );
  }
  return {
    rootPath: root,
    spaceName: opts.spaceName,
    embedder: new HashingEmbedder(8),
    audit: new NullAuditLog(),
    env,
  };
}

describe("the index wiring refuses what it cannot do safely", () => {
  it("the old default TAFLUX_INDEX=sqlite refuses to start and names what replaced it", () => {
    expect(() => wiringFromEnv(input({ TAFLUX_INDEX: "sqlite" }))).toThrow(
      /TAFLUX_INDEX=sqlite is no longer supported/,
    );
  });

  it("no setting at all refuses to start: no endpoint builds an index of its own", () => {
    expect(() => wiringFromEnv(input({}))).toThrow(/TAFLUX_PG_URL is not set/);
    expect(() => wiringFromEnv(input({ TAFLUX_PG_URL: PG }))).toThrow(
      /no index service/,
    );
  });

  it("refuses a half or unknown configuration instead of falling back", () => {
    expect(() =>
      wiringFromEnv(input({ TAFLUX_PG_URL: PG, TAFLUX_INDEXER_URL: "http://i" })),
    ).toThrow(/go together/);
    expect(() =>
      wiringFromEnv(input({ TAFLUX_PG_URL: PG, TAFLUX_INDEXER: "in-process" })),
    ).toThrow(/must be "inprocess" or unset/);
    expect(() =>
      wiringFromEnv(
        input({
          TAFLUX_PG_URL: PG,
          TAFLUX_INDEXER: "inprocess",
          TAFLUX_INDEXER_URL: "http://i",
          TAFLUX_INDEXER_TOKEN: "t",
        }),
      ),
    ).toThrow(/not two writers/);
  });

  // The safety half of Entscheid 20: a process that may write must never
  // write the database a filtering space reads.
  it("an in-process index service in a filtering space refuses to start", () => {
    expect(() =>
      wiringFromEnv(
        input(
          { TAFLUX_PG_URL: PG, TAFLUX_INDEXER: "inprocess" },
          { spaceName: "cloud", cloud: true },
        ),
      ),
    ).toThrow(/trust space "cloud": refusing to start/);
  });

  // The useful half, in the same test file: in the most closed space it
  // starts, with that space's database alone.
  it("in the most closed space the in-process service starts, with the own database only", async () => {
    const w = wiringFromEnv(
      input(
        { TAFLUX_PG_URL: PG, TAFLUX_INDEXER: "inprocess" },
        { spaceName: "local", cloud: true },
      ),
    );
    try {
      expect(w.service).toBeInstanceOf(InProcessIndexService);
      expect(w.ownUrl).toBe(PG);
      const spaces = (
        w.service as unknown as {
          indexer: { opts: { spaces: { name: string; url: string }[] } };
        }
      ).indexer.opts.spaces;
      expect(spaces).toEqual([{ name: "local", url: PG }]);
    } finally {
      await w.close?.();
    }
  });

  // A blind writer (profile write-only) reads no index: it gets no
  // credentials of a search database, and only it may start without one.
  it("a write-only endpoint behind the service needs no database; any other does", () => {
    const service = {
      TAFLUX_INDEXER_URL: "http://indexer:8790",
      TAFLUX_INDEXER_TOKEN: "t",
    };
    const w = wiringFromEnv({ ...input(service), writeOnly: true });
    expect(w.service).toBeInstanceOf(IndexerClient);
    expect(w.ownUrl).toBeUndefined();
    expect(() => wiringFromEnv(input(service))).toThrow(
      /TAFLUX_PG_URL is not set/,
    );
  });

  it("behind a separate index service the endpoint only talks to it", () => {
    const w = wiringFromEnv(
      input({
        TAFLUX_PG_URL: PG,
        TAFLUX_INDEXER_URL: "http://indexer:8790",
        TAFLUX_INDEXER_TOKEN: "t",
      }),
    );
    expect(w.service).toBeInstanceOf(IndexerClient);
    expect(w.ownUrl).toBe(PG);
  });

  // Entscheid 24 (2026-11-20): the endpoint of a filtering space calls
  // nobody in the closed area. With the address of the index service it
  // refuses to start, so a copied compose line cannot open that way again.
  it("an endpoint of a filtering space refuses the address of the index service", () => {
    expect(() =>
      wiringFromEnv(
        input(
          {
            TAFLUX_PG_URL: PG,
            TAFLUX_INDEXER_URL: "http://indexer:8790",
            TAFLUX_INDEXER_TOKEN: "t",
          },
          { spaceName: "cloud", cloud: true },
        ),
      ),
    ).toThrow(/TAFLUX_INDEXER_URL in trust space "cloud".*refusing/);
  });

  // What it gets instead: its own database to read, and a request log in
  // its own folder that the index service reads from inside.
  it("an endpoint of a filtering space asks for counts through its own log", async () => {
    const w = wiringFromEnv(
      input({ TAFLUX_PG_URL: PG }, { spaceName: "cloud", cloud: true }),
    );
    try {
      expect(w.service).toBeInstanceOf(DeferredCountService);
      expect(w.ownUrl).toBe(PG);
      await expect(w.service.reindex()).rejects.toThrow(/closed area/);
      expect(await w.service.classify({ text: "x" })).toBeUndefined();
    } finally {
      await w.close?.();
    }
    // Without a database of its own it has nothing to read.
    expect(() =>
      wiringFromEnv(input({}, { spaceName: "cloud", cloud: true })),
    ).toThrow(/TAFLUX_PG_URL/);
  });
});
