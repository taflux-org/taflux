import { describe, expect, it } from "vitest";

import type { Indexer } from "../src/indexer/indexer.js";
import { createIndexerService, reconcileAtFromEnv } from "../src/indexer/service.js";

/**
 * ADR 0077: an announced commit (/changed) starts a pass at once, not after
 * a wait; commits announced while a pass runs are read by one more pass
 * after it, not one each. The editor waits for that pass after its own
 * write.
 */

function fakeIndexer(): { indexer: Indexer; started: number[]; finish: () => void } {
  const started: number[] = [];
  let release: (() => void)[] = [];
  const indexer = {
    sync: () => {
      started.push(Date.now());
      return new Promise((r) => release.push(() => r({ idle: true })));
    },
  } as unknown as Indexer;
  return {
    indexer,
    started,
    finish: () => {
      const now = release;
      release = [];
      for (const r of now) r();
    },
  };
}

async function changed(base: string): Promise<void> {
  const res = await fetch(`${base}/changed`, {
    method: "POST",
    headers: { authorization: "Bearer t0ken" },
  });
  expect(res.status).toBe(202);
}

const settle = () => new Promise((r) => setTimeout(r, 30));

describe("the index service after /changed (ADR 0077)", () => {
  it("starts a pass at once, and one more for commits announced while it runs", async () => {
    const fake = fakeIndexer();
    const svc = createIndexerService({
      indexer: fake.indexer,
      token: "t0ken",
      pollMs: 0,
      reconcileAt: "off",
      checkCycleDays: 0,
    });
    const http = svc.app.listen(0, "127.0.0.1");
    await new Promise((r) => http.once("listening", r));
    try {
      const base = `http://127.0.0.1:${(http.address() as { port: number }).port}`;
      const asked = Date.now();
      await changed(base);
      await settle();
      expect(fake.started).toHaveLength(1);
      // At once, not after the old wait of 2 s.
      expect(fake.started[0]! - asked).toBeLessThan(500);

      // Three commits while the pass runs: one more pass, not three.
      await changed(base);
      await changed(base);
      await changed(base);
      await settle();
      expect(fake.started).toHaveLength(1);
      fake.finish();
      await settle();
      expect(fake.started).toHaveLength(2);
      fake.finish();
      await svc.idle();
      expect(fake.started).toHaveLength(2);
    } finally {
      svc.stop();
      http.close();
    }
  });
});

describe("the time of the nightly comparison (TAFLUX_INDEXER_RECONCILE_AT)", () => {
  it("is 03:30 when unset or empty, else the time given or off", () => {
    expect(reconcileAtFromEnv({})).toBe("03:30");
    expect(reconcileAtFromEnv({ TAFLUX_INDEXER_RECONCILE_AT: " " })).toBe("03:30");
    expect(reconcileAtFromEnv({ TAFLUX_INDEXER_RECONCILE_AT: "23:59" })).toBe("23:59");
    expect(reconcileAtFromEnv({ TAFLUX_INDEXER_RECONCILE_AT: "off" })).toBe("off");
  });

  it("a wrong value stops the start instead of leaving the comparison out", () => {
    for (const at of ["3 Uhr", "3:30", "24:00", "03:60", "of"]) {
      expect(() => reconcileAtFromEnv({ TAFLUX_INDEXER_RECONCILE_AT: at })).toThrow(
        /TAFLUX_INDEXER_RECONCILE_AT.*HH:MM/,
      );
    }
  });
});
