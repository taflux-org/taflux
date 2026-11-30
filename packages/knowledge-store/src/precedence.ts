import type { Tier } from "./types.js";
import { normalizeBundlePath } from "./bundles.js";

/**
 * Precedence between two sections that disagree is decided per pair by a
 * person and stored as an exception edge (docs/entwurf/vorrang.md). This
 * file only says what the structure can tell the person resolving. The
 * bundles stand side by side (ADR 0017), so the structure suggests no
 * winner. What it says: a binding rule is involved (overruling it is a decision with
 * weight), both sides sit in one bundle (only the content can decide), or
 * there is no order at all (docs/entwurf/vorrang.md#tfx-dd9c232).
 */

/** Why `suggestPrecedence` suggests what it suggests. */
export type PrecedenceHint =
  /** A binding rule is involved: overruling it is a person's weighty call. */
  | "binding"
  /** Two bundles side by side: no order exists. */
  | "unordered"
  /** Both in one bundle: only the content can decide. */
  | "same_bundle";

/**
 * What the structure says about a contradiction, for the person resolving it
 * (docs/entwurf/vorrang.md#tfx-c0e7128). Never a winner since inclusions are retired
 * (ADR 0017): `winner` stays in the answer so a client written before keeps
 * reading it, and it is always null.
 */
export function suggestPrecedence(
  self: { bundle: string; tier?: Tier },
  other: { bundle: string; tier?: Tier },
): { winner: null; hint: PrecedenceHint } {
  const a = normalizeBundlePath(self.bundle);
  const b = normalizeBundlePath(other.bundle);
  if (a === b) return { winner: null, hint: "same_bundle" };
  if (self.tier === "binding" || other.tier === "binding") {
    return { winner: null, hint: "binding" };
  }
  return { winner: null, hint: "unordered" };
}
