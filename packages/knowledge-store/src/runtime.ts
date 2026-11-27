import { createHash, randomBytes } from "node:crypto";

/**
 * The two sources of non-determinism in a write: the clock and random salts
 * (section ids, bundle ids, quarantine tokens).
 *
 * Production uses the real clock and `crypto.randomBytes`. `taflux demo init`
 * swaps both for a fixed, advancing clock and a seeded stream, so two runs
 * produce byte-identical trees (docs/entwurf/okf-nativ.md#tfx-0db1a28) — which is what lets the
 * demo double as the CI golden fixture.
 *
 * Module state rather than a parameter on every write path: the clock is read
 * in roughly twenty places, and threading it through each would make the
 * deterministic mode the one that is easy to forget in a new path. The
 * override is only reachable from code (never from a request), and
 * `resetRuntime` restores the real sources.
 */

interface Runtime {
  now: () => Date;
  random: (bytes: number) => Buffer;
}

const REAL: Runtime = {
  now: () => new Date(),
  random: (bytes) => randomBytes(bytes),
};

let current: Runtime = REAL;

/** The current instant. */
export function now(): Date {
  return current.now();
}

/** The current instant as ISO 8601 with `Z`, to the second (§2.4). */
export function nowIso(): string {
  return isoSeconds(current.now());
}

/** `bytes` random bytes (or seeded ones in deterministic mode). */
export function randomSalt(bytes: number): Buffer {
  return current.random(bytes);
}

/** An instant formatted canonically: `2026-09-12T10:00:00Z`. */
export function isoSeconds(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/**
 * Deterministic mode: the clock starts at `start` and advances by `stepMs` on
 * every read; random bytes are a sha256 stream over `seed` and a counter.
 */
export function setDeterministicRuntime(args: {
  start: Date;
  stepMs?: number;
  seed: string;
}): void {
  let t = args.start.getTime();
  const step = args.stepMs ?? 1000;
  let counter = 0;
  current = {
    now: () => {
      const d = new Date(t);
      t += step;
      return d;
    },
    random: (bytes) => {
      const out = Buffer.alloc(bytes);
      let filled = 0;
      while (filled < bytes) {
        const block = createHash("sha256")
          .update(`${args.seed}\u0000${counter++}`)
          .digest();
        block.copy(out, filled, 0, Math.min(block.length, bytes - filled));
        filled += block.length;
      }
      return out;
    },
  };
}

/** Moves the deterministic clock to a given instant (demo scripting). */
export function setClock(at: Date): void {
  const random = current.random;
  let t = at.getTime();
  current = {
    now: () => {
      const d = new Date(t);
      t += 1000;
      return d;
    },
    random,
  };
}

/** Restores the real clock and random source. */
export function resetRuntime(): void {
  current = REAL;
}
