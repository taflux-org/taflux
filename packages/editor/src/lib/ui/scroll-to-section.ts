import { flashSection } from "./flash.js";
import { jumpIntoView } from "./use-quick-return.js";

/**
 * Brings a section card and its list row into view, after rendering, and
 * marks the card briefly (flash.ts) — the same mark as the outline and the
 * match bar, so a hit opened from the results is found the same way.
 */
export function scrollToSection(id: string): void {
  window.setTimeout(() => {
    // A jump: it does not bring a hidden app bar back (variant E).
    jumpIntoView(document.getElementById(`sec-card-${id}`), {
      behavior: "smooth",
      block: "center",
    });
    flashSection(id);
    document.getElementById(`row-${id}`)?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  }, 80);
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
