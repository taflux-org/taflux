import { describe, it, expect, inject } from "vitest";

import type { FileSystemPort, QueryHit } from "@taflux/knowledge-store";
import { HashingEmbedder } from "@taflux/retrieval";

import { makeSpaceIndexes } from "../src/tools.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { IndexerClient } from "../src/indexer/client.js";
import type { AuditPort } from "../src/audit.js";

/**
 * Hidden exceptions and contradictions (docs/entwurf/vorrang.md#tfx-b0d34e4): a comparison
 * that could not run is "not checked", in the return value and in the log.
 *
 * What held before (until 2026-11-16): the count fell back to 0 and nothing
 * was logged — in the log that read exactly like "nothing hidden". Changed
 * by the user's decision of 2026-11-16 (ADR 0007): fail toward "not
 * checked", like the count of withheld sections already did.
 *
 * Each test asserts both halves: what the caller gets AND what the log
 * says. The log line of a failed check names no section.
 */

// The demo «Ingenieurbüro», built once per run (kgi-tree.global-setup.ts).
const EXAMPLE = inject("kgiTree");

class MemoryAudit implements AuditPort {
  lines: Record<string, unknown>[] = [];
  async append(entry: Record<string, unknown>): Promise<void> {
    this.lines.push(entry);
  }
}

/**
 * Since 2026-11-20 every endpoint reaches its index through an index
 * service (indexer/wiring.ts). One that never answers, for the tests below.
 */
const unreachable = {
  service: new IndexerClient("http://127.0.0.1:9/", "token", 500),
  ownUrl: "postgres://unused@127.0.0.1:9/unused",
};

const HIT = {
  file: "brandschutz/entrauchung.md",
  section_id: "sec-x",
} as unknown as QueryHit;

/** A file system that fails on every read, like a vanished mount. */
const broken: FileSystemPort = {
  readFile: async () => {
    throw new Error("disk gone");
  },
  writeFile: async () => {
    throw new Error("disk gone");
  },
  listFiles: async () => {
    throw new Error("disk gone");
  },
} as unknown as FileSystemPort;

describe("hidden precedence that could not be compared", () => {
  it("in the endpoint's own comparison: not checked, and the log says so without naming a section", async () => {
    const audit = new MemoryAudit();
    const spaces = makeSpaceIndexes(
      broken,
      new HashingEmbedder(64),
      "cloud",
      audit,
      unreachable,
    );

    const r = await spaces.hiddenPrecedenceFor([HIT], {}, "d-1");

    expect(r).toEqual({ withheld: 0, checked: false });
    expect(audit.lines).toEqual([
      expect.objectContaining({
        kind: "omission",
        delivery_id: "d-1",
        space: "cloud",
        reason: "contradiction",
        checked: false,
        withheld: 0,
        section_ids: [],
      }),
    ]);
  });

  it("behind an index service that does not answer: not checked, logged once by the endpoint", async () => {
    const audit = new MemoryAudit();
    const spaces = makeSpaceIndexes(
      new BundleFileSystem(EXAMPLE),
      new HashingEmbedder(64),
      "cloud",
      audit,
      unreachable,
    );

    const r = await spaces.hiddenPrecedenceFor([HIT], {}, "d-2");

    expect(r).toEqual({ withheld: 0, checked: false });
    expect(audit.lines.filter((l) => l["kind"] === "omission")).toEqual([
      expect.objectContaining({
        delivery_id: "d-2",
        space: "cloud",
        reason: "contradiction",
        checked: false,
        section_ids: [],
      }),
    ]);
  });

  it("where nothing can be hidden (the most closed space), it is checked and none, with no log line", async () => {
    const audit = new MemoryAudit();
    const spaces = makeSpaceIndexes(
      new BundleFileSystem(EXAMPLE),
      new HashingEmbedder(64),
      "local",
      audit,
      unreachable,
    );

    const r = await spaces.hiddenPrecedenceFor([HIT], {}, "d-3");

    expect(r).toEqual({ withheld: 0, checked: true });
    expect(audit.lines).toEqual([]);
  });
});
