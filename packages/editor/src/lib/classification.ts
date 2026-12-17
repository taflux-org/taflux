/**
 * Copy of `CLASSIFICATION_ORDER` from `@taflux/knowledge-store`
 * (classification.ts): a value import from there would pull node-only
 * modules into the browser bundle (as with `RESET_PHRASE`). A test keeps
 * both equal (test/classification.test.ts), so neither can change alone.
 */

/** The scale, most open first. */
export const CLASSIFICATION_ORDER = ["public", "internal", "confidential", "secret"] as const;

export type Classification = (typeof CLASSIFICATION_ORDER)[number];
