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
 * The explorer: open or not, and at which folder. Its key (⌘E / Ctrl+E by
 * default) opens and closes the drawer on every page, except with the cursor
 * in a section's text while the key is the text editor's «code». Under
 * another window it does nothing: two would stand over each other.
 *
 * `docked`: it stands beside the list and is always open (ADR 0107). The key
 * then leads into its search, and so does the button.
 *
 * The search's key leads into the explorer's search while the drawer is open:
 * the page's lies behind it. Beside the list both are in sight, and the key
 * belongs to the side the focus is on; pressed once more it leads to the page's
 * (ADR 0108).
 */
export function useExplorer(docked: boolean): {
  open: boolean;
  at: string | undefined;
  /** Counts the calls of `show`, so the same folder can be asked for again. */
  request: number;
  show: (at?: string) => void;
  close: () => void;
} {
  const [state, setState] = useState<{ open: boolean; at?: string; request: number }>({ open: false, request: 0 });
  const show = useCallback(
    (at?: string) => setState((s) => ({ open: true, request: s.request + 1, ...(at === undefined ? {} : { at }) })),
    [],
  );
  const close = useCallback(() => setState((s) => ({ open: false, request: s.request })), []);
  // Beside the list there is no drawer to come back once the room is gone.
  useEffect(() => {
    if (docked && state.open) setState((s) => ({ ...s, open: false }));
  }, [docked, state.open]);
  useDocumentKeydown(true, (e) => {
    const key = shortcuts().explorer;
    if (!pressed(e, key) || belongsToEditor(e, key)) return;
    e.preventDefault();
    const windows = document.querySelectorAll('[role="dialog"], [role="alertdialog"]').length;
    if (state.open && !docked) {
      if (windows <= 1) close();
    } else if (windows === 0) show();
  });
  const isOpen = docked || state.open;
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (!pressed(e, shortcuts().search)) return;
      const explorer = document.querySelector<HTMLElement>(".explorer");
      const field = explorer?.querySelector<HTMLInputElement>(".ex-search input");
      if (!explorer || !field) return;
      const at = document.activeElement;
      if (docked && (at === field || !explorer.contains(at))) return;
      // A window over the drawer keeps its keys.
      if (!docked && document.querySelectorAll('[role="dialog"], [role="alertdialog"]').length > 1) return;
      e.preventDefault();
      e.stopPropagation();
      field.focus();
      field.select();
    };
    // Before the page's own search hears it.
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [isOpen, docked]);
  return { open: isOpen, at: state.at, request: state.request, show, close };
}
