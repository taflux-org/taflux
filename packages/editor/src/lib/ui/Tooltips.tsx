import { useEffect, useState } from "react";

/**
 * Short tooltips for elements marked `data-tip`, shown after a fixed
 * 500 ms (decided 2026-11-09). The browser's own tooltip (`title`) waits as
 * long as the system says — felt «up to two seconds» on macOS — and cannot be
 * tuned. The label for screen readers stays on the element (`aria-label`
 * or visible text); this is only the visual hint for the mouse.
 *
 * One layer for the whole app: it follows the pointer over `[data-tip]` and
 * goes away on leaving, pressing, scrolling or any key.
 *
 * Every other `title` in the app is taken over too (2026-11-09: «alle
 * Tooltips»): on the first hover the text moves from `title` to `data-tip`,
 * before the browser's own tooltip can show. An element whose name came
 * only from its `title` gets it as `aria-label`, so nothing goes silent.
 */
export const TIP_DELAY_MS = 500;

interface Tip {
  text: string;
  x: number;
  y: number;
}

/** Moves a `title` to `data-tip`, keeping the accessible name. */
function adopt(el: Element): void {
  const title = el.getAttribute("title") ?? "";
  el.removeAttribute("title");
  if (!title) return;
  // Always the latest: React may have set a new title since.
  el.setAttribute("data-tip", title);
  const named =
    el.hasAttribute("aria-label") ||
    el.hasAttribute("aria-labelledby") ||
    (el.textContent ?? "").trim() !== "";
  if (!named) el.setAttribute("aria-label", title);
}

export function TooltipLayer(): JSX.Element | null {
  const [tip, setTip] = useState<Tip | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    let current: Element | null = null;
    const hide = (): void => {
      window.clearTimeout(timer);
      current = null;
      setTip(null);
    };
    const over = (e: PointerEvent): void => {
      const el =
        (e.target as Element | null)?.closest?.("[data-tip], [title]") ?? null;
      if (el && el.hasAttribute("title") && !(el instanceof SVGElement)) {
        adopt(el);
      }
      if (el === current) return;
      window.clearTimeout(timer);
      setTip(null);
      current = el;
      if (!el) return;
      timer = window.setTimeout(() => {
        if (!el.isConnected) return;
        const r = el.getBoundingClientRect();
        const text = el.getAttribute("data-tip") ?? "";
        if (!text) return;
        setTip({
          text,
          x: Math.min(
            Math.max(r.left + r.width / 2, 120),
            window.innerWidth - 120,
          ),
          y: r.bottom + 6,
        });
      }, TIP_DELAY_MS);
    };
    document.addEventListener("pointerover", over);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("scroll", hide, true);
    document.addEventListener("keydown", hide, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("scroll", hide, true);
      document.removeEventListener("keydown", hide, true);
    };
  }, []);

  if (!tip) return null;
  return (
    <div
      className="tip"
      role="tooltip"
      aria-hidden="true"
      style={{ left: tip.x, top: tip.y }}
    >
      {tip.text}
    </div>
  );
}
