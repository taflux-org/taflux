import { useEffect } from "react";

/** As in styles.css: below it, brand and search stand in two rows. */
const NARROW = 760;
/** The search at its full width (styles.css, `.qbar.with-search`). */
const FULL = 860;
/** What a row has on both sides of its text (styles.css, `.rrow`). */
const ROW_PADDING = 13;

/**
 * The results page's column (ADR 0104). The head of a note stands out to the
 * left of it with its line and icon (styles.css, `--list-hang`), so its name
 * is on the same line as everything else.
 *
 * - With the search at its full width, the column is exactly as wide as the
 *   search field: its lines start and end with the frame, its text starts
 *   under the text of the view, which stands as far inside the frame as a
 *   row's text does.
 * - In a smaller window a long path needs the room under the brand: the text
 *   starts where the text of the brand starts.
 * - On a narrow screen it starts at the edge of the page.
 *
 * Everything is counted from the edge of the page, which is not that of the
 * window while the explorer stands beside it (ADR 0107).
 *
 * Without the hook, as in tests, the column is centred.
 */
export function useListColumn(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    const root = document.documentElement.style;
    const set = (): void => {
      const brand = document.querySelector<HTMLElement>(".qbar .brand");
      const field = document.querySelector<HTMLElement>(".qbar2 .sbox");
      if (!brand || !field) return;
      const bar = brand.closest(".qbar")?.getBoundingClientRect();
      if (!bar) return;
      const page = bar.width;
      const frame = field.getBoundingClientRect();
      const full = page > NARROW && (field.closest(".qbar2")?.getBoundingClientRect().width ?? 0) >= FULL - 0.5;
      let x = Math.round(frame.left - bar.left);
      let end = Math.round(frame.right - bar.left);
      if (!full) {
        const text =
          brand.getBoundingClientRect().left - bar.left + Number.parseFloat(getComputedStyle(brand).paddingLeft);
        x = page <= NARROW ? 16 : Math.max(16, Math.round(text) - ROW_PADDING);
        end = Math.min(page - 16, end + ROW_PADDING);
      }
      root.setProperty("--list-x", `${x}px`);
      // Inside the scrolling list, whose own padding is 16 px.
      root.setProperty("--list-x-in", `${x - 16}px`);
      root.setProperty("--list-w", `${end - x}px`);
    };
    set();
    // The bar's width changes with the window and with the explorer beside it.
    const bar = document.querySelector(".qbar");
    const seen = bar && typeof ResizeObserver === "function" ? new ResizeObserver(set) : null;
    if (bar) seen?.observe(bar);
    // The brand's width changes once its font has loaded.
    if ("fonts" in document) void document.fonts.ready.then(set);
    return () => {
      seen?.disconnect();
      for (const name of ["--list-x", "--list-x-in", "--list-w"]) root.removeProperty(name);
    };
  }, [on]);
}
