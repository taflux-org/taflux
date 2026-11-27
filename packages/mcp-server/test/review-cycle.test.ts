import { describe, it, expect, afterEach, vi } from "vitest";

import { resetRuntime, setClock } from "@taflux/knowledge-store";

import { makeBundle, type Bundle } from "./helpers.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { SystemGit } from "../src/git-adapter.js";
import type { AuditEntry, AuditPort } from "../src/audit.js";
import {
  msUntil,
  reviewCycleSettings,
  runReviewCycle,
  startReviewCycle,
  REVIEW_CYCLE_DEFAULTS,
} from "../src/review-cycle.js";
import { WriteLock } from "../src/write-lock.js";

/**
 * Who starts the rolling review cycle, and when (decided 2026-11-19,
 * docs/entwurf/pruefzyklus-und-indextakt.md#tfx-02c21e4). Until then nothing did:
 * `reviewCycleOp` ran only when the demo was generated. Which sections a run
 * picks (at most `cap` open per bundle) is tested with `selectDue` in
 * knowledge-store (derive.test.ts).
 */

let bundle: Bundle | undefined;
afterEach(async () => {
  vi.useRealTimers();
  resetRuntime();
  await bundle?.cleanup();
  bundle = undefined;
});

class Lines implements AuditPort {
  entries: AuditEntry[] = [];
  async append(e: AuditEntry): Promise<void> {
    this.entries.push(e);
  }
}

async function deps(lock?: WriteLock) {
  bundle = await makeBundle();
  const fs = new BundleFileSystem(bundle.root);
  const audit = new Lines();
  return {
    audit,
    deps: {
      fs,
      git: new SystemGit(fs.rootPath),
      author: { name: "t", email: "t@taflux.test" },
      index: undefined,
      audit,
      ...(lock ? { lock } : {}),
    },
  };
}

describe("settings: off unless asked, and a wrong value stops the start", () => {
  it("defaults: off, 03:00, ten per bundle", () => {
    expect(reviewCycleSettings({})).toEqual(REVIEW_CYCLE_DEFAULTS);
    expect(REVIEW_CYCLE_DEFAULTS).toEqual({
      enabled: false,
      at: "03:00",
      cap: 10,
    });
  });

  it("reads on, the time and the cap", () => {
    expect(
      reviewCycleSettings({
        TAFLUX_REVIEW_CYCLE: "on",
        TAFLUX_REVIEW_CYCLE_AT: "22:15",
        TAFLUX_REVIEW_CYCLE_CAP: "4",
      }),
    ).toEqual({ enabled: true, at: "22:15", cap: 4 });
  });

  it("refuses what it cannot read, rather than not running quietly", () => {
    expect(() => reviewCycleSettings({ TAFLUX_REVIEW_CYCLE: "yes" })).toThrow(
      /on" or "off/,
    );
    expect(() =>
      reviewCycleSettings({ TAFLUX_REVIEW_CYCLE_AT: "3 Uhr" }),
    ).toThrow(/HH:MM/);
    expect(() =>
      reviewCycleSettings({ TAFLUX_REVIEW_CYCLE_AT: "24:00" }),
    ).toThrow(/HH:MM/);
    expect(() => reviewCycleSettings({ TAFLUX_REVIEW_CYCLE_CAP: "0" })).toThrow(
      /at least 1/,
    );
  });
});

describe("msUntil: the next time of day", () => {
  it("later today, or tomorrow once it has passed", () => {
    const now = new Date(2026, 10, 19, 2, 30, 0);
    expect(msUntil("03:00", now)).toBe(30 * 60_000);
    const after = new Date(2026, 10, 19, 3, 0, 0);
    expect(msUntil("03:00", after)).toBe(24 * 60 * 60_000);
  });
});

describe("one run leaves one line in the audit log", () => {
  it("also when nothing is due: «checked, nothing» is not «did not run»", async () => {
    // Before anything in the helper's notes is due.
    setClock(new Date("2026-01-02T00:00:00Z"));
    const { deps: d, audit } = await deps(new WriteLock(undefined));
    const before = await bundle!.git(["rev-list", "--count", "HEAD"]);
    const r = await runReviewCycle(d, { cap: 10, trigger: "tool" });
    expect(r.reopened).toEqual([]);
    expect(await bundle!.git(["rev-list", "--count", "HEAD"])).toBe(before);
    expect(audit.entries).toEqual([
      expect.objectContaining({
        kind: "review_cycle",
        trigger: "tool",
        dry_run: false,
        cap: 10,
        reopened: 0,
      }),
    ]);
    // Numbers and bundle paths only: no section id, no text.
    expect(JSON.stringify(audit.entries)).not.toMatch(/sec-/);
  });
});

describe("the timer runs it once a day at the set time", () => {
  it("not before, and once at the time", async () => {
    setClock(new Date("2026-01-02T00:00:00Z"));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { deps: d, audit } = await deps(new WriteLock(undefined));
    const clock = () => new Date(2026, 10, 19, 2, 59, 0);
    const lines: string[] = [];
    const t = startReviewCycle(
      d,
      { enabled: true, at: "03:00", cap: 10 },
      (l) => lines.push(l),
      clock,
    );
    await vi.advanceTimersByTimeAsync(59_000);
    expect(audit.entries).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000);
    // The run itself does real file and git work: let it finish in real
    // time.
    vi.useRealTimers();
    await vi.waitFor(() => expect(audit.entries.length).toBe(1), {
      timeout: 10_000,
    });
    t.stop();
    expect(lines.filter((l) => l.includes("failed"))).toEqual([]);
    expect(audit.entries).toEqual([
      expect.objectContaining({ kind: "review_cycle", trigger: "timer" }),
    ]);
  });
});
