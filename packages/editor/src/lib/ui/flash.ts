/**
 * Marks a section card briefly after the page moved to it, so the eye finds
 * where it landed: a stripe at its left edge in the accent colour lights up
 * and fades (styles.css `.hitflash`). On an open review block the block's
 * own stripe lights up and returns to its colour instead of a second one.
 *
 * One mark for every way of getting there (decided 2026-11-13): a hit opened
 * from the results, a step of a review run, the outline, the match bar, Back.
 * Before, only the outline and the match bar marked the card (a ring around
 * it), and a section opened from the results showed the browser's focus
 * outline around its heading instead — read as a stray black frame.
 *
 * Takes nothing into work and moves no focus; the caller scrolls.
 */
export const FLASH_CLASS = "hitflash";
export const FLASH_MS = 1400;

const timers = new WeakMap<Element, number>();

export function flashSection(id: string): void {
  const card = document.getElementById(`sec-card-${id}`);
  if (!card) return;
  const pending = timers.get(card);
  if (pending !== undefined) window.clearTimeout(pending);
  // Restart the animation when the same card is marked twice in a row:
  // without the reflow in between, the browser keeps the running one.
  card.classList.remove(FLASH_CLASS);
  void (card as HTMLElement).offsetWidth;
  card.classList.add(FLASH_CLASS);
  timers.set(
    card,
    window.setTimeout(() => {
      card.classList.remove(FLASH_CLASS);
      timers.delete(card);
    }, FLASH_MS),
  );
}
