import { useEffect } from "react";

/**
 * The results page's column starts where the view («Alle Notizen») starts,
 * at any width: the bar is set from the left, so a centred column met it at
 * one width only. The text of the rows lines up with the button's edge
 * (13 px inside the column, as the rows' own padding). Without it, as in
 * tests, the column stays centred (styles.css, `--list-x`).
 */
export function useListColumnUnderView(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    const root = document.documentElement.style;
    const set = (): void => {
      const btn = document.querySelector<HTMLElement>(".qbar2 .viewbtn");
      if (!btn) return;
      const x = Math.max(16, Math.round(btn.getBoundingClientRect().left) - 13);
      root.setProperty("--list-x", `${x}px`);
      // Inside the scrolling list, whose own padding is 16 px.
      root.setProperty("--list-x-in", `${x - 16}px`);
    };
    set();
    window.addEventListener("resize", set);
    // The brand's width changes once its font has loaded.
    if ("fonts" in document) void document.fonts.ready.then(set);
    return () => {
      window.removeEventListener("resize", set);
      root.removeProperty("--list-x");
      root.removeProperty("--list-x-in");
    };
  }, [on]);
}
