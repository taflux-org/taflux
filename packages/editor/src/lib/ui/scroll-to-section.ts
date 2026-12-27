import { flashSection } from "./flash.js";
import { jumpIntoView } from "./use-quick-return.js";

/** The rendering and its effects have run: the place measured is the one that stays. */
const SETTLE_MS = 80;
/** A note that takes longer is not coming, or the person has gone on. */
const GIVE_UP_MS = 30_000;

let stopWaiting: () => void = () => {};

/** Forgets a jump whose section has not come yet: the page now shows something else. */
export function cancelScrollToSection(): void {
  stopWaiting();
  stopWaiting = () => {};
}

/**
 * Brings a section card and its list row into view, after rendering, and
 * marks the card briefly (flash.ts) — the same mark as the outline and the
 * match bar, so a hit opened from the results is found the same way.
 *
 * A note opened for the first time comes from the server: the jump waits for
 * the card, however long that takes. Only the last jump asked for counts.
 *
 * `stay`: marked only, not scrolled. For «Edit» at a click in the text, where
 * the editor keeps the clicked line in its place (`placeCaret`): centring the
 * card here as well would move that line away from under the eye.
 */
export function scrollToSection(id: string, stay = false): void {
  cancelScrollToSection();
  const cardId = `sec-card-${id}`;
  const jump = (): void => {
    // A jump: it does not bring a hidden app bar back (variant E).
    if (!stay) jumpIntoView(document.getElementById(cardId), { behavior: "smooth", block: "center" });
    flashSection(id);
  };
  let timer = window.setTimeout(() => {
    document.getElementById(`row-${id}`)?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
    if (document.getElementById(cardId)) return jump();
    const seen = new MutationObserver(() => {
      if (!document.getElementById(cardId)) return;
      seen.disconnect();
      window.clearTimeout(timer);
      timer = window.setTimeout(jump, SETTLE_MS);
    });
    seen.observe(document.body, { childList: true, subtree: true });
    timer = window.setTimeout(() => seen.disconnect(), GIVE_UP_MS);
    stopWaiting = () => {
      seen.disconnect();
      window.clearTimeout(timer);
    };
  }, SETTLE_MS);
  stopWaiting = () => window.clearTimeout(timer);
}

/**
 * Brings a section into view at once and marks it briefly, so the eye finds
 * where the page moved to. Takes nothing into work. Shared by the match bar
 * and the table of contents.
 */
export function showSection(id: string): void {
  const card = document.getElementById(`sec-card-${id}`);
  jumpIntoView(card, { behavior: "smooth", block: "center" });
  flashSection(id);
}
