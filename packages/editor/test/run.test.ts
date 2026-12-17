import { describe, expect, it } from "vitest";
import {
  entryReachable,
  nextWaiting,
  runTally,
  splitEntryKey,
  stepTarget,
  stillWaiting,
  withDone,
} from "../src/lib/run.js";
import type { NavSession } from "../src/lib/use-route.js";

/**
 * The rules of a review or quarantine run (lib/run.ts, ADR 0094). The tests
 * that render the whole app (sessions.test.tsx) check the same rules through
 * the page; these hold the edge cases.
 */

const review = (items: string[], mine: string[] = []): NavSession => ({ kind: "review", items, mine });
const quarantine = (items: string[], mine: string[] = []): NavSession => ({ kind: "quarantine", items, mine });
/** Still on the list: everything but `gone`. */
const listedBut =
  (...gone: string[]) =>
  (key: string): boolean =>
    !gone.includes(key);

describe("which review entries still wait", () => {
  it("counts every entry as waiting before the server answered once, so a run does not end at its start", () => {
    expect(stillWaiting(null, "a.md#s1")).toBe(true);
  });

  it("counts an entry not asked about as waiting, and an asked one only if the server still lists it", () => {
    const check = { asked: new Set(["a.md#s1", "a.md#s2"]), still: new Set(["a.md#s1"]) };
    expect(stillWaiting(check, "a.md#s1")).toBe(true);
    expect(stillWaiting(check, "a.md#s2")).toBe(false);
    expect(stillWaiting(check, "b.md#s3")).toBe(true);
  });
});

describe("where ← and → stop", () => {
  it("skips an entry dealt with elsewhere, in both directions", () => {
    const run = review(["a", "b", "c"]);
    expect(stepTarget(run, 0, 1, listedBut("b"))).toBe("c");
    expect(stepTarget(run, 2, -1, listedBut("b"))).toBe("a");
  });

  it("stops at an entry the person confirmed in a review run, not at one released in quarantine", () => {
    // Confirmed in review: still shown, without «Confirm». Released from
    // quarantine: gone, so nothing to show.
    expect(entryReachable(review(["a", "b"], ["b"]), "b", listedBut("b"))).toBe(true);
    expect(entryReachable(quarantine(["a", "b"], ["b"]), "b", listedBut("b"))).toBe(false);
    expect(stepTarget(quarantine(["a", "b", "c"], ["b"]), 0, 1, listedBut("b"))).toBe("c");
  });

  it("has no step at either end, and none outside the run", () => {
    const run = review(["a", "b"]);
    expect(stepTarget(run, 0, -1, listedBut())).toBeNull();
    expect(stepTarget(run, 1, 1, listedBut())).toBeNull();
    expect(stepTarget(run, -1, 1, listedBut())).toBeNull();
  });
});

describe("what comes after an entry is done", () => {
  it("goes on to the next waiting entry ahead, and does not turn back to one passed over with →", () => {
    // «a» was passed over; «b» is done now; «c» left the list elsewhere.
    const run = withDone(review(["a", "b", "c", "d"]), "b");
    expect(nextWaiting(run, 1, listedBut("c"))).toBe("d");
    expect(nextWaiting(run, 3, listedBut("c"))).toBeUndefined();
  });

  it("counts an entry done once, however often it is confirmed", () => {
    const once = withDone(review(["a", "b"]), "a");
    expect(withDone(once, "a")).toBe(once);
    expect(once.mine).toEqual(["a"]);
  });
});

describe("the counts at the end of a run", () => {
  it("counts done, dealt with elsewhere and skipped apart, and together they are the run", () => {
    // «a» done here, «b» gone from the list, «c» passed over and still waiting.
    expect(runTally(review(["a", "b", "c"], ["a"]), listedBut("b"))).toEqual({ done: 1, elsewhere: 1, skipped: 1 });
  });

  it("counts an entry done here as done, not as elsewhere, though it has left the list", () => {
    expect(runTally(quarantine(["a", "b"], ["a", "b"]), listedBut("a", "b"))).toEqual({
      done: 2,
      elsewhere: 0,
      skipped: 0,
    });
  });
});

describe("an entry's key", () => {
  it("splits at the last #, so a file name may hold one", () => {
    expect(splitEntryKey("notes/a#b.md#sec-1")).toEqual({ file: "notes/a#b.md", id: "sec-1" });
  });
});
