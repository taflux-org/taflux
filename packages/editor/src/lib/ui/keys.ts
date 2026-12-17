import { useEffect, useRef } from "react";

/**
 * True where a key belongs to what has the focus: text fields, selects and
 * editable text. Page shortcuts stay out of those.
 */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== "function") return false;
  if (el.isContentEditable) return true;
  return el.closest('input, textarea, select, [contenteditable="true"]') !== null;
}

/**
 * A page shortcut: listens to every key on the document while `enabled`.
 * The handler is read when a key arrives, so it sees the values of the last
 * render without the listener being added again on every render.
 */
export function useDocumentKeydown(enabled: boolean, onKey: (e: KeyboardEvent) => void): void {
  const handler = useRef(onKey);
  handler.current = onKey;
  useEffect(() => {
    if (!enabled) return;
    const listener = (e: KeyboardEvent): void => handler.current(e);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [enabled]);
}
