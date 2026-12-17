import { useEffect, useState } from "react";

/**
 * Wide enough for the outline as a column beside the note (≥ 1400 px). Below
 * that, the button in the note's head opens it.
 */
export function useWide(): boolean {
  const query = "(min-width: 1400px)";
  const get = (): boolean =>
    typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches;
  const [wide, setWide] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const m = window.matchMedia(query);
    const on = (): void => setWide(m.matches);
    m.addEventListener?.("change", on);
    return () => m.removeEventListener?.("change", on);
  }, []);
  return wide;
}
