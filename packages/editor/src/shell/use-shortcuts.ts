import { useCallback, useEffect, useState } from "react";
import type { Route } from "../lib/route.js";
import { belongsToEditor, pressed, shortcuts } from "../lib/shortcuts.js";
import { isTyping, useDocumentKeydown } from "../lib/ui/keys.js";

type Page = Route["page"];

/**
 * The table of contents of a note page, open or not. Alt+I opens and closes
 * it (`e.code`, since Option+I is a dead key on a Mac), not in a text field
 * or the editor — Escape leaves the text first. Another page or note closes
 * it.
 */
export function useToc(page: Page, noteFile: string | undefined): [boolean, (open: boolean) => void] {
  const [tocOpen, setTocOpen] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another page or note is the trigger: it closes the table of contents.
  useEffect(() => setTocOpen(false), [page, noteFile]);
  useDocumentKeydown(page === "note", (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.code !== "KeyI" || isTyping(e.target)) return;
    e.preventDefault();
    setTocOpen((o) => !o);
  });
  return [tocOpen, setTocOpen];
}

/**
 * The search's key (⌘K / Ctrl+K by default) on a page without a search field (a note, a quarantine
 * entry, an unaddressed file): to the results page of the same view, with
 * the search open. The search field handles ⌘K itself where it exists, so
 * this listens only where it does not; one key, one meaning: «search».
 *
 * `goToResults` leaves the page (with the leave question) and calls
 * `requestSearch` on the way. Returns the request counter for the search
 * field (`openRequest`).
 */
export function useSearchShortcut(page: Page, goToResults: (requestSearch: () => void) => void): number {
  const [searchRequest, setSearchRequest] = useState(0);
  useDocumentKeydown(page !== "list" && page !== "start", (e) => {
    if (!pressed(e, shortcuts().search)) return;
    e.preventDefault();
    goToResults(() => setSearchRequest((n) => n + 1));
  });
  // Spent once the results page shows it: otherwise every later search field
  // (after Back, say) would mount with the request and open by itself.
  useEffect(() => {
    if (page === "list" && searchRequest !== 0) {
      const timer = window.setTimeout(() => setSearchRequest(0), 0);
      return () => window.clearTimeout(timer);
    }
  }, [page, searchRequest]);
  return searchRequest;
}

/**
 * The explorer's drawer: open or not, and at which folder. Its key (⌘E /
 * Ctrl+E by default) opens and closes it on every page, except with the
 * cursor in a section's text while the key is the text editor's «code».
 * Under another window it does nothing: two would stand over each other.
 */
export function useExplorer(): {
  open: boolean;
  at: string | undefined;
  show: (at?: string) => void;
  close: () => void;
} {
  const [state, setState] = useState<{ at?: string } | null>(null);
  const show = useCallback((at?: string) => setState(at === undefined ? {} : { at }), []);
  const close = useCallback(() => setState(null), []);
  useDocumentKeydown(true, (e) => {
    const key = shortcuts().explorer;
    if (!pressed(e, key) || belongsToEditor(e, key)) return;
    e.preventDefault();
    const windows = document.querySelectorAll('[role="dialog"], [role="alertdialog"]').length;
    if (state) {
      if (windows <= 1) close();
    } else if (windows === 0) show();
  });
  return { open: state !== null, at: state?.at, show, close };
}
