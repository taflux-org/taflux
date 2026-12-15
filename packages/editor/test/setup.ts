/**
 * jsdom gaps that Ark UI (zag) relies on. Real browsers have all of these.
 *
 * - `CSS.escape`: used to look up items by value.
 * - `scrollIntoView`: used to keep the highlighted item in view.
 * - `ResizeObserver`: used by the positioning (floating-ui) of the list.
 * - Layout: jsdom lays nothing out, so every element has no client rects and
 *   counts as invisible. Ark's focus trap then finds nothing focusable. Here
 *   a connected element outside `[hidden]` gets one 1×1 rect.
 */
if (typeof globalThis.CSS === "undefined") {
  (globalThis as { CSS?: unknown }).CSS = {};
}
if (typeof CSS.escape !== "function") {
  // Minimal CSS.escape (https://drafts.csswg.org/cssom/#serialize-an-identifier).
  CSS.escape = (value: string): string =>
    String(value).replace(
      // biome-ignore lint/suspicious/noControlCharactersInRegex: CSS.escape escapes exactly these control characters (CSSOM spec); the regex has to name them.
      /([\0-\x1f\x7f]|^-?\d)|^-$|[^\0-\x1f\x7f-\uFFFF\w-]/g,
      (ch, ctrl: string | undefined) => {
        if (ch === "\0") return "\uFFFD";
        if (ctrl) return `\\${ch.charCodeAt(ch.length - 1).toString(16)} `;
        return `\\${ch}`;
      },
    );
}
if (typeof Element.prototype.scrollIntoView !== "function") {
  Element.prototype.scrollIntoView = function scrollIntoView(): void {};
}
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
}
const noRects = Element.prototype.getClientRects;
Element.prototype.getClientRects = function getClientRects(): DOMRectList {
  if (!this.isConnected || this.closest("[hidden]")) return noRects.call(this);
  const rect = {
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 1,
    bottom: 1,
    width: 1,
    height: 1,
  };
  const list = [{ ...rect, toJSON: () => rect }] as unknown as DOMRectList;
  return list;
};

/**
 * The same gap for `Range`, which jsdom does not lay out at all: ProseMirror
 * measures a text range when it scrolls the cursor into view after a DOM
 * selection change (`coordsAtPos` → `singleRect`). Without these the call
 * throws outside any test — an unhandled error that failed the whole Vitest
 * run (exit 1) although every test passed. An empty rect is what a real
 * browser returns for a collapsed range off screen.
 */
const emptyRect = (): DOMRect =>
  ({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: 0,
    height: 0,
    toJSON: () => ({}),
  }) as DOMRect;
if (typeof Range.prototype.getClientRects !== "function") {
  Range.prototype.getClientRects = function getClientRects(): DOMRectList {
    return [] as unknown as DOMRectList;
  };
}
if (typeof Range.prototype.getBoundingClientRect !== "function") {
  Range.prototype.getBoundingClientRect = emptyRect;
}

/**
 * The address is page state since milestone 4d (`lib/route.ts`): the app
 * opens the page its hash and history entry name. jsdom keeps `location` and
 * `history.state` across the tests of a file, so a test that ended on a note
 * would open the next test's app on that note. Each test starts at the bare
 * editor URL, as a fresh tab does; a test about addresses sets its own.
 */
import { beforeEach } from "vitest";
beforeEach(() => {
  window.history.replaceState(null, "", "/");
  window.sessionStorage.clear();
});
