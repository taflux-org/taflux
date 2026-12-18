import { createHash } from "node:crypto";

import { randomSalt } from "./runtime.js";

/**
 * Stable section ids (§4.3), independent of heading, body and position, which
 * all change over a section's life:
 *
 *   seed = `${relativeFilePath}\u0000${monotonicCounter}\u0000${randomSalt}`
 *   id   = "sec-" + sha256(seed).hexSlice(0, 4)   // see `idCandidates`
 *
 * The counter only reduces collisions within one pass. The random salt makes
 * ids non-guessable.
 *
 * An id is unique in the whole base, not only in its file (ADR 0099): the
 * editor opens a section by its id alone, and an edge names a section by
 * bundle and id. The library sees one file; the write path asks the index
 * which of the candidates are taken elsewhere (`IdPolicy`).
 */

const NUL = "\u0000";

/** The shortest id: 4 hex digits, so a small bundle keeps short ids. */
export const SECTION_ID_MIN_DIGITS = 4;

/**
 * The candidates for one drawn hash, in the order they are tried (ADR 0099):
 * the first 4 hex digits, then alternately a step of 1 to 15 added and one
 * more digit of the hash appended, until 16 digits:
 *
 *   sec-3a7f → sec-3a82 (+3) → sec-3a820 → sec-3a826 (+6) → sec-3a826c → …
 *
 * The step keeps a short id where the short space has room; one more digit
 * reaches a longer, emptier space in few steps once the short one is full
 * (a base of millions of sections). The step is not plus one: an id placed
 * after a collision would sit next to a taken one, and the next collision
 * there would hit its neighbour more often than chance (primary clustering).
 *
 * The step comes from the hash (its digits read from the end), not from a
 * random draw at each try: all candidates of a hash are known in advance, so
 * the index is asked for them in one question, and a retry with the same
 * salt gives the same candidates. Without the salt it is as unpredictable
 * as a random number.
 */
export function idCandidates(fullHash: string): string[] {
  const out: string[] = [];
  let v = fullHash.slice(0, SECTION_ID_MIN_DIGITS);
  out.push(v);
  let steps = 0;
  for (let k = 0; v.length < 16; k++) {
    if (k % 2 === 0) {
      // 1 to 15, from a digit of the hash; fffa + 15 grows a digit by itself.
      const step = (Number.parseInt(fullHash.charAt(fullHash.length - 1 - steps), 16) % 15) + 1;
      steps++;
      v = (BigInt(`0x${v}`) + BigInt(step)).toString(16).padStart(v.length, "0");
    } else {
      v = v + fullHash.charAt(v.length);
    }
    out.push(v);
  }
  return out.map((x) => `sec-${x}`);
}

/**
 * How one pass mints ids that are unique beyond its file. `salt` is fixed
 * across retries, so a retry draws the same hashes in the same order and
 * only skips what the index reported taken (`reserved`): a taken id moves
 * one step along its candidates instead of being replaced by an unrelated
 * one. `drawn` collects every candidate of every hash drawn, for the one
 * question to the index.
 */
export interface IdPolicy {
  salt: Buffer;
  reserved: ReadonlySet<string>;
  drawn: string[];
}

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
    /** Every candidate of every hash drawn is appended here. */
    private readonly drawn?: string[],
  ) {
    this.salt = (salt ?? randomSalt(16)).toString("hex");
  }

  /** The first candidate (`idCandidates`) of the next hash not in `taken`. */
  mint(taken: ReadonlySet<string>): string {
    for (;;) {
      const seed = `${this.relPath}${NUL}${this.counter}${NUL}${this.salt}`;
      const full = createHash("sha256").update(seed).digest("hex");
      this.counter += 1;
      const candidates = idCandidates(full);
      this.drawn?.push(...candidates);
      const free = candidates.find((c) => !taken.has(c));
      if (free !== undefined) return free;
      // Every candidate is taken (practically impossible): draw a new hash.
    }
  }
}

/** A minter that follows `policy` (see `IdPolicy`); a plain one without. */
export function minterFor(relPath: string, policy?: IdPolicy): IdMinter {
  return policy ? new IdMinter(relPath, policy.salt, policy.drawn) : new IdMinter(relPath);
}

/** True if `s` is a syntactically valid section id marker value. */
export function isSectionId(s: string): boolean {
  return /^sec-[0-9a-f]{4,}$/.test(s);
}
