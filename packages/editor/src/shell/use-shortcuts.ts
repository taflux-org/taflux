import { useEffect, useState } from "react";
import type { Route } from "../lib/route.js";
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
 * ⌘K / Ctrl+K on a page without a search field (a note, a quarantine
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
    if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "k") return;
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
