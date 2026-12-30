import { useEffect, useState } from "react";

/** Whether the window is at least so wide, in CSS pixels. */
export function useMinWidth(px: number): boolean {
  const query = `(min-width: ${px}px)`;
  const get = (): boolean =>
    typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches;
  const [wide, setWide] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const m = window.matchMedia(query);
    const on = (): void => setWide(m.matches);
    m.addEventListener?.("change", on);
    return () => m.removeEventListener?.("change", on);
  }, [query]);
  return wide;
}

/**
 * Wide enough for the outline as a column beside the note. Below that, the
 * button in the note's head opens it.
 */
export const useWide = (): boolean => useMinWidth(1400);

/** Wide enough for the explorer (420 px) beside a list at its full width (ADR 0107). */
export const useDockWidth = (): boolean => useMinWidth(1600);
