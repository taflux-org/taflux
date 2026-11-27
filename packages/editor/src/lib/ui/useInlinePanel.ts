import {
  useEffect,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type RefObject,
} from "react";

/**
 * Behaviour for the inline boxes (`.dialog`, `.vocab-dialog`, …): boxes that
 * open in the normal flow below what triggered them, without an overlay.
 *
 * They are not dialogs in the ARIA sense (not modal, not layered), so they
 * get `role="group"` with a name, and only the behaviour a person expects:
 *
 * - on open, focus goes to the first field, or, in a pure confirmation, to
 *   the safe choice (the button marked `data-safe`);
 * - Escape inside the box does what its Cancel does;
 * - on close, focus returns to where it came from, unless the person has
 *   meanwhile put it somewhere else.
 *
 * Deliberately no focus trap and no locked background: the rest of the page
 * stays usable while the box is open. Markup, classes and position stay as
 * they were; the hook only adds props.
 *
 * `data-inline-panel` lets an enclosing modal (the settings) leave Escape to
 * the box instead of closing itself.
 */

export interface InlinePanelOptions {
  open: boolean;
  /** What Escape does; the same as the box's Cancel. */
  onClose: () => void;
  /** Overrides the default first focus. */
  initialFocus?: () => HTMLElement | null;
  /**
   * Where focus goes after closing. Needed when the trigger is not the same
   * element afterwards (e.g. a button that the box replaces while open).
   */
  returnFocus?: () => HTMLElement | null;
}

export interface InlinePanelProps<T extends HTMLElement> {
  ref: RefObject<T>;
  role: "group";
  "data-inline-panel": "";
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
}

const FIELDS =
  "input:not([type=hidden]):not(:disabled), textarea:not(:disabled), select:not(:disabled)";

function firstFocus(root: HTMLElement): HTMLElement | null {
  return (
    root.querySelector<HTMLElement>(FIELDS) ??
    root.querySelector<HTMLElement>("[data-safe]:not(:disabled)") ??
    root.querySelector<HTMLElement>("button:not(:disabled)")
  );
}

/** Focus was lost (to the body or to an element that is gone). */
function focusLost(doc: Document): boolean {
  const active = doc.activeElement;
  return active === null || active === doc.body || !active.isConnected;
}

/**
 * Keeps the initial focus where the box put it while the box is settling in.
 *
 * Without this, keyboard and screen-reader users land back in the field the
 * box belongs to: the Ark/Zag combobox returns focus to its input one frame
 * (~20 ms) after its list closes (`setFinalFocus` in the combobox machine,
 * scheduled through `raf`). That restore runs *after* this hook has focused
 * the safe choice, so the person is silently moved off «Cancel» while the
 * confirmation is open. Measured 2026-10-04 with a focus log in jsdom; the
 * cause was confirmed 2026-11-14 by the call stack of the late `focus()`
 * (combobox.machine `setFinalFocus` → `focusInputEl`).
 *
 * The rule: until the person acts (pointer or key), focus that leaves the
 * box without their doing is taken back. The first pointerdown or keydown
 * ends the hold, so clicking into the field to edit the draft keeps working.
 * Fail direction: toward keeping focus on the safe choice.
 */
function holdInitialFocus(root: HTMLElement, target: HTMLElement): () => void {
  const doc = root.ownerDocument;
  const onFocusIn = (e: FocusEvent) => {
    const to = e.target;
    if (to instanceof Node && root.contains(to)) return;
    if (!target.isConnected) return disarm();
    target.focus();
  };
  const disarm = () => {
    doc.removeEventListener("focusin", onFocusIn, true);
    doc.removeEventListener("pointerdown", disarm, true);
    doc.removeEventListener("keydown", disarm, true);
  };
  doc.addEventListener("focusin", onFocusIn, true);
  doc.addEventListener("pointerdown", disarm, true);
  doc.addEventListener("keydown", disarm, true);
  return disarm;
}

/**
 * After a box closed, how long a focus that falls to the page is still
 * taken back to `back` (ms). See `holdReturnFocus`.
 */
export const RETURN_FOCUS_WINDOW_MS = 300;

/**
 * Returns focus to `pick()` if, shortly after the box closed, focus falls
 * to the page (body) without the person's doing.
 *
 * Why: the close returns focus at once only if it is already lost. Inside
 * a modal window (ActionModal, an Ark dialog), focus can still sit in the
 * window's content at that moment; the window unmounts a little later and
 * drops focus to the page, with nobody to bring it back. Keyboard users
 * then stand at the top of the page. Seen 2026-11-26: «Move…» → «Cancel»
 * lost focus 11 times in 120 within the editor's full test run, and when
 * it came back it was within 5 ms, so waiting longer in the test would not
 * have helped (the test «MoveNote: Cancel also brings focus back»).
 *
 * The rule, the same as on open: until the person acts (pointer or key),
 * focus that falls to the page is taken back, for a short time after
 * closing. Focus the person or the app put somewhere else stays there.
 */
function holdReturnFocus(pick: () => HTMLElement | null): void {
  // The page this box closed on. Its timers run up to
  // RETURN_FOCUS_WINDOW_MS later; by then the page may be gone (in the
  // tests: jsdom torn down after the last test of a file, so the global
  // `document` no longer exists — seen 2026-11-27 in m4-panels.test.tsx as
  // «document is not defined»). A gone page has no focus to bring back.
  const doc = document;
  const timers: number[] = [];
  const restore = () => {
    if (typeof document === "undefined" || !doc.defaultView) return;
    if (!focusLost(doc)) return;
    const back = pick();
    if (back?.isConnected) back.focus();
  };
  const disarm = () => {
    for (const t of timers) clearTimeout(t);
    doc.removeEventListener("pointerdown", disarm, true);
    doc.removeEventListener("keydown", disarm, true);
  };
  doc.addEventListener("pointerdown", disarm, true);
  doc.addEventListener("keydown", disarm, true);
  for (const ms of [0, 20, 100, 250]) timers.push(window.setTimeout(restore, ms));
  timers.push(window.setTimeout(disarm, RETURN_FOCUS_WINDOW_MS));
}

export function useInlinePanel<T extends HTMLElement = HTMLDivElement>(
  opts: InlinePanelOptions,
): InlinePanelProps<T> {
  const ref = useRef<T>(null);
  const cameFrom = useRef<HTMLElement | null>(null);
  const latest = useRef(opts);
  latest.current = opts;

  // Remember the trigger before anything inside the box can take focus. A
  // layout effect runs before child effects that might focus something.
  useLayoutEffect(() => {
    if (!opts.open) return;
    const active = document.activeElement;
    // StrictMode replays effects; by then focus is already inside the box
    // and must not replace the real origin.
    if (ref.current?.contains(active)) return;
    cameFrom.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
  }, [opts.open]);

  useEffect(() => {
    if (!opts.open) return;
    const root = ref.current;
    let undoHold: (() => void) | undefined;
    if (root) {
      const target = latest.current.initialFocus?.() ?? firstFocus(root);
      if (target && !root.contains(document.activeElement)) {
        target.focus();
        undoHold = holdInitialFocus(root, target);
      }
    }
    // Runs when `open` turns false and when the box unmounts, which is how
    // most boxes close. The DOM is already updated here, so a trigger that
    // was rendered anew can be found.
    return () => {
      undoHold?.();
      const from = cameFrom.current;
      const pick = () =>
        latest.current.returnFocus?.() ?? (from?.isConnected ? from : null);
      const back = pick();
      if (back && focusLost(document)) back.focus();
      holdReturnFocus(pick);
    };
  }, [opts.open]);

  return {
    ref,
    role: "group",
    "data-inline-panel": "",
    onKeyDown: (e) => {
      if (e.key !== "Escape") return;
      // An open list inside the box (a combobox) closes first; Ark does that.
      const target = e.target as HTMLElement;
      if (target.closest?.('[aria-expanded="true"]')) return;
      e.stopPropagation();
      latest.current.onClose();
    },
  };
}
