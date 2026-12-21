/**
 * The names under which taflux keeps its own data in a note's header
 * (ADR 0097). OKF v0.3 §4.1 asks producers to name their keys
 * `x-<producer>-<name>`, and no future OKF version defines a key starting
 * with `x-`. The names are fixed in the code, the same in every
 * installation: a key that differed per installation would make a note of
 * one unreadable for another.
 *
 * A module of their own so that `header.ts` and `markdown.ts` can both use
 * them without importing each other.
 */

/** The block with the state of each section, at the top of the header. */
export const STATE_KEY = "x-taflux-state";

/** taflux's provenance pointer inside one `sources` entry. */
export const SOURCE_KEY = "x-taflux-source";
