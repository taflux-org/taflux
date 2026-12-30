import { useSyncExternalStore } from "react";
import { isTyping } from "./ui/keys.js";

/**
 * The keys that open the explorer and the search, each person's to change
 * (Settings → Keyboard shortcuts). Kept per browser: a browser belongs to
 * one operating system, so Mac and Windows get keys of their own.
 *
 * `mod` is ⌘ on a Mac and Ctrl elsewhere. A stored value that cannot be
 * read counts as none: the default holds.
 */

export type ShortcutAction = "explorer" | "search";

export interface Shortcut {
  mod: boolean;
  alt: boolean;
  shift: boolean;
  /** One letter or digit, lower case. */
  key: string;
}

export const DEFAULT_SHORTCUTS: Record<ShortcutAction, Shortcut> = {
  explorer: { mod: true, alt: false, shift: false, key: "e" },
  search: { mod: true, alt: false, shift: false, key: "k" },
};

const STORAGE_KEY = "taflux.shortcuts";

export function isMac(): boolean {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

const same = (a: Shortcut, b: Shortcut): boolean =>
  a.mod === b.mod && a.alt === b.alt && a.shift === b.shift && a.key === b.key;

function read(): Record<ShortcutAction, Shortcut> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}") as Record<string, Partial<Shortcut>>;
    const of = (action: ShortcutAction): Shortcut => {
      const s = raw?.[action];
      return s && typeof s.key === "string" && /^[a-z0-9]$/.test(s.key) && (s.mod === true || s.alt === true)
        ? { mod: s.mod === true, alt: s.alt === true, shift: s.shift === true, key: s.key }
        : DEFAULT_SHORTCUTS[action];
    };
    return { explorer: of("explorer"), search: of("search") };
  } catch {
    return DEFAULT_SHORTCUTS;
  }
}

let current: Record<ShortcutAction, Shortcut> | null = null;
const listeners = new Set<() => void>();
export const shortcuts = (): Record<ShortcutAction, Shortcut> => {
  current ??= read();
  return current;
};

/** Keeps a new key; null goes back to the default. */
export function saveShortcut(action: ShortcutAction, next: Shortcut | null): void {
  current = { ...shortcuts(), [action]: next ?? DEFAULT_SHORTCUTS[action] };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Not remembered; it holds until the page is reloaded.
  }
  for (const l of listeners) l();
}

/** Reads the stored keys anew (tests). */
export function forgetShortcuts(): void {
  current = null;
  for (const l of listeners) l();
}

export function useShortcuts(): Record<ShortcutAction, Shortcut> {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, shortcuts);
}

/**
 * The key pressed, as one letter or digit. With Alt a Mac types a sign of
 * its own («ø»), so the place on the keyboard is read then; without, the
 * letter, which on a Swiss keyboard is not always at the same place.
 */
function keyOf(e: Pick<KeyboardEvent, "key" | "code" | "altKey">): string {
  const letter = e.key.toLowerCase();
  if (!e.altKey && /^[a-z0-9]$/.test(letter)) return letter;
  return /^(?:Key|Digit)([A-Z0-9])$/.exec(e.code)?.[1]?.toLowerCase() ?? "";
}

/** The shortcut a key press makes, or null while only Shift, Alt or such is held. */
export function shortcutOf(e: KeyboardEvent): Shortcut | null {
  const key = keyOf(e);
  if (key === "") return null;
  return { mod: isMac() ? e.metaKey : e.ctrlKey, alt: e.altKey, shift: e.shiftKey, key };
}

export function pressed(e: KeyboardEvent, s: Shortcut): boolean {
  // On a Mac Ctrl works too, but not in a text: there Ctrl+E and Ctrl+K are
  // the system's own (end of line, delete to the end).
  const mod = isMac() ? e.metaKey || (e.ctrlKey && !isTyping(e.target)) : e.ctrlKey || e.metaKey;
  return mod === s.mod && e.altKey === s.alt && e.shiftKey === s.shift && keyOf(e) === s.key;
}

/** «⌘E» on a Mac, «Ctrl+E» elsewhere. */
export function shortcutLabel(s: Shortcut): string {
  const key = s.key.toUpperCase();
  if (isMac()) return `${s.alt ? "⌥" : ""}${s.shift ? "⇧" : ""}${s.mod ? "⌘" : ""}${key}`;
  return [...(s.mod ? ["Ctrl"] : []), ...(s.alt ? ["Alt"] : []), ...(s.shift ? ["Shift"] : []), key].join("+");
}

/** For `aria-keyshortcuts`. */
export const ariaShortcut = (s: Shortcut): string =>
  [
    ...(s.mod ? [isMac() ? "Meta" : "Control"] : []),
    ...(s.alt ? ["Alt"] : []),
    ...(s.shift ? ["Shift"] : []),
    s.key.toUpperCase(),
  ].join("+");

/** «Code» of the text editor: where the cursor is in a section's text, this stays its. */
const EDITOR_CODE: Shortcut = { mod: true, alt: false, shift: false, key: "e" };
/** The text editor's others (Milkdown), and the outline's Alt+I. */
const TAKEN = (s: Shortcut): boolean =>
  (s.mod && !s.alt && !s.shift && "biyzacvx".includes(s.key)) ||
  (s.mod && !s.alt && s.shift && "bz".includes(s.key)) ||
  (s.mod && s.alt && /[0-9cx]/.test(s.key)) ||
  (!s.mod && s.alt && !s.shift && s.key === "i");
/** Keys a browser does not hand to a page, or that every page should leave it. */
const BROWSER = (s: Shortcut): boolean => s.mod && !s.alt && "wtnqrlpfshmjd".includes(s.key);

export type ShortcutProblem = "needsModifier" | "taken" | "browser";

/** Why a key cannot be used for an action, or null. */
export function shortcutProblem(action: ShortcutAction, s: Shortcut): ShortcutProblem | null {
  if (!s.mod && !s.alt) return "needsModifier";
  const other = action === "explorer" ? "search" : "explorer";
  if (TAKEN(s) || same(s, shortcuts()[other])) return "taken";
  // The search opens from the text too, so it may not take «code» there.
  if (action === "search" && same(s, EDITOR_CODE)) return "taken";
  return BROWSER(s) ? "browser" : null;
}

/** Whether the explorer's key is the text editor's «code», and the cursor stands in a text. */
export function belongsToEditor(e: KeyboardEvent, s: Shortcut): boolean {
  const el = e.target as HTMLElement | null;
  return same(s, EDITOR_CODE) && el?.closest?.('.ProseMirror, [contenteditable="true"]') != null;
}
export const isEditorCode = (s: Shortcut): boolean => same(s, EDITOR_CODE);
