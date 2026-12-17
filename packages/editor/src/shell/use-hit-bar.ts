import { useEffect, useState } from "react";
import { isTyping, useDocumentKeydown } from "../lib/ui/keys.js";
import { showSection } from "../lib/ui/scroll-to-section.js";

/**
 * The match bar of a note opened from the results: the note's hits, with
 * ↑ / ↓ between them. It starts at the section opened and moves with the
 * bar; it is not the section in work, since the bar does not take sections
 * into work. Not kept in the history entry: after a reload the bar starts
 * again at the section in the address.
 *
 * Alt+↑ / Alt+↓ move the bar too. Not where the keys mean something else:
 * in a text field, a select (Alt+↓ opens it) or the editor (Option+↑/↓
 * moves by paragraph on a Mac). Read off `e.code`, not `e.key`: with Option
 * held, a Mac keyboard reports other characters for some keys.
 */
export function useHitBar(opts: {
  /** Shown at all: a note page with a note and more than one hit. */
  shown: boolean;
  hits: string[] | null;
  /** The section opened; the bar starts there. */
  openedId: string | undefined;
  noteFile: string | undefined;
}): { hitIndex: number; goHit: (index: number) => void } {
  const { shown, hits, openedId, noteFile } = opts;
  const [hitAt, setHitAt] = useState<string | null>(null);
  const hitKey = hits?.join() ?? "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new set of hits or another note is the trigger: the bar starts again at the section opened.
  useEffect(() => setHitAt(null), [hitKey, noteFile]);
  const hitIndex = hits ? Math.max(hits.indexOf(hitAt ?? openedId ?? ""), 0) : 0;
  const goHit = (index: number): void => {
    const id = hits?.[index];
    if (!id) return;
    setHitAt(id);
    showSection(id);
  };
  useDocumentKeydown(shown, (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.code !== "ArrowUp" && e.code !== "ArrowDown") return;
    if (isTyping(e.target)) return;
    e.preventDefault();
    goHit(hitIndex + (e.code === "ArrowUp" ? -1 : 1));
  });
  return { hitIndex, goHit };
}
