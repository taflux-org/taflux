import type { Actor, Curation, NoteDefaults, NoteState } from "./types.js";
import { WriteRuleError } from "./ports.js";

/**
 * File defaults (`taflux.defaults`): values that apply to every section of
 * one file that does not carry its own. Read in this order — the section's
 * own value, then the file default, then the default of the section's type
 * in the vocabulary:
 *
 *  - `owner`           — who answers for the content (no type default);
 *  - `review_interval` — how long a confirmation lasts before the section is
 *                        due again (`3M`, `14D`, `2W`, `1Y`);
 *  - `curation_cap`    — the most autonomy machine care may get in this file.
 *                        A ceiling, not a value: the stricter of this and the
 *                        type's cap applies to every section.
 *
 * Never a classification, a tier or a confirmation: those stand on every
 * section and are never inherited (entwurf E11).
 */

/** Curation ordered by autonomy; higher is more autonomous. */
export const CURATION_RANK: Record<Curation, number> = {
  human_only: 0,
  human_on_doubt: 1,
  ai_curated: 2,
};

const INTERVAL_RE = /^([1-9]\d{0,3})([DWMY])$/;

/** `3M`, `14D`, `2W`, `1Y`; a positive count and one unit. */
export function isReviewInterval(value: string): boolean {
  return INTERVAL_RE.test(value);
}

/** An owner is a short name on one line: a team, a role, a person. */
export function isOwner(value: string): boolean {
  return value.length > 0 && value.length <= 100 && !/[\n\r]/.test(value);
}

/** A change to the file defaults; `null` removes a value. */
export interface FileDefaultsPatch {
  owner?: string | null;
  review_interval?: string | null;
  curation_cap?: Curation | null;
}

/**
 * Applies a change to the file defaults. Human only: a default changes how
 * often many sections come up for review and how far machines may care for
 * them, which is a decision about the whole file.
 *
 * A ceiling below what a section already has is refused, naming the
 * sections: lowering them is a decision per section, not a side effect.
 */
export function applyFileDefaults(
  note: NoteState,
  patch: FileDefaultsPatch,
  actor: Actor,
): NoteState {
  if (actor !== "human") {
    throw new WriteRuleError(
      "file defaults are set by a person only: they change how often every " +
        "section of the file comes up for review and how far machines may " +
        "care for it.",
      { reason: "defaults_human_only" },
    );
  }
  const next: NoteDefaults = { ...(note.defaults ?? {}) };

  if (patch.owner !== undefined) {
    if (patch.owner === null || patch.owner.trim() === "") delete next.owner;
    else {
      const owner = patch.owner.trim();
      if (!isOwner(owner)) {
        throw new WriteRuleError(
          `owner must be a short name on one line (at most 100 characters)`,
          { reason: "defaults_owner_invalid" },
        );
      }
      next.owner = owner;
    }
  }

  if (patch.review_interval !== undefined) {
    if (patch.review_interval === null || patch.review_interval.trim() === "") {
      delete next.review_interval;
    } else {
      const interval = patch.review_interval.trim().toUpperCase();
      if (!isReviewInterval(interval)) {
        throw new WriteRuleError(
          `review interval "${patch.review_interval}" is not a count and a ` +
            `unit: 14D, 2W, 3M or 1Y`,
          {
            reason: "defaults_interval_invalid",
            params: { value: String(patch.review_interval) },
          },
        );
      }
      next.review_interval = interval;
    }
  }

  if (patch.curation_cap !== undefined) {
    if (patch.curation_cap === null) delete next.curation_cap;
    else {
      const cap = patch.curation_cap;
      if (!(cap in CURATION_RANK)) {
        throw new WriteRuleError(`unknown curation "${String(cap)}"`, {
          reason: "defaults_cap_invalid",
        });
      }
      const above = note.sections
        .filter((s) => CURATION_RANK[s.curation] > CURATION_RANK[cap])
        .map((s) => s.id);
      if (above.length > 0) {
        throw new WriteRuleError(
          `the ceiling ${cap} is below the curation of ${above.join(", ")}; ` +
            `lower those sections first`,
          {
            reason: "defaults_cap_below_sections",
            params: { capValue: cap, sections: above.join(", ") },
          },
        );
      }
      next.curation_cap = cap;
    }
  }

  const out: NoteState = { ...note };
  if (Object.values(next).some((v) => v !== undefined)) out.defaults = next;
  else delete out.defaults;
  return out;
}
