import { createHash } from "node:crypto";

import { randomSalt } from "./runtime.js";

/**
 * Stable section ids (§4.3), independent of heading, body and position, which
 * all change over a section's life:
 *
 *   seed = `${relativeFilePath}\u0000${monotonicCounter}\u0000${randomSalt}`
 *   id   = "sec-" + sha256(seed).hexSlice(0, 6)   // extended on collision
 *
 * The counter only reduces collisions within one pass. The random salt makes
 * ids non-guessable.
 */

const NUL = "\u0000";

/**
 * A per-operation id minter. Construct one per normalizeIds pass so the
 * monotonic counter is scoped to that pass and never leaks into addresses.
 */
export class IdMinter {
  private counter = 0;
  private readonly salt: string;

  constructor(
    private readonly relPath: string,
    salt?: Buffer,
  ) {
    this.salt = (salt ?? randomSalt(16)).toString("hex");
  }

  /**
   * Mints an id that is unique within `taken`: a 6-hex-char prefix, extended
   * to 8, 10, … on collision (§4.2).
   */
  mint(taken: ReadonlySet<string>): string {
    for (;;) {
      const seed = `${this.relPath}${NUL}${this.counter}${NUL}${this.salt}`;
      const full = createHash("sha256").update(seed).digest("hex");
      this.counter += 1;

      // Extend the prefix before drawing a new hash, so a collision lengthens
      // the id instead of changing which heading owns the short form.
      for (let len = 6; len <= full.length; len += 2) {
        const candidate = "sec-" + full.slice(0, len);
        if (!taken.has(candidate)) {
          return candidate;
        }
      }
      // The full hash is taken (practically impossible): draw a new one.
    }
  }
}

/** True if `s` is a syntactically valid section id marker value. */
export function isSectionId(s: string): boolean {
  return /^sec-[0-9a-f]{6}(?:[0-9a-f]{2})*$/.test(s);
}
