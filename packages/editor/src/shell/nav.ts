import type { NavIntent } from "../lib/route.js";
import type { NavSession } from "../lib/use-route.js";

/**
 * The note in view. `file` is missing after a deep link until the server
 * says which note holds the section.
 */
export type Selection = { file?: string; id: string } | null;

/**
 * Opens a section. `intent` says which kind of move it is, and with it
 * whether Back returns here (route.ts `historyMode`). `hitList` is the
 * note's hits when opened from the results page; `nextSession` the run the
 * section belongs to. Left out, each keeps or clears its value as `intent`
 * says (App.tsx `jump`).
 */
export type Jump = (
  file: string,
  id: string,
  intent: NavIntent,
  hitList?: string[] | null,
  nextSession?: NavSession | null,
  /** The page stays where it is: the section is on screen, at a click in it. */
  stay?: boolean,
) => void;
