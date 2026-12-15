/**
 * Carries a click in the reading view of a section over into its editor, so
 * the cursor lands where the person clicked.
 *
 * The two views do not lay text out the same way (the editor adds a toolbar,
 * sets lists and tables differently), so screen coordinates do not carry
 * over. Text does: the click remembers the characters around it, and the
 * editor looks for the same characters. Where they occur more than once, the
 * occurrence nearest to the counted position wins.
 *
 * Measured in Chromium on a deliberately mixed body (bold, italic, link, hard
 * break, lists, tasks, quote, table, image, raw HTML, code block, umlauts):
 * 57 of 59 words found, against 39 of 59 by counting characters alone. The
 * two misses were an image's alt text, which the reading view shows as text
 * and the editor does not have at all; there the cursor goes to the nearest
 * place that can be found (best effort).
 *
 * Whitespace is collapsed on both sides before comparing: the reading view
 * keeps a soft line break as "\n", the editor shows a space.
 */

/** A click in the reading view, as text around it. */
export interface CaretAnchor {
  /** Up to `CONTEXT` characters before the click (whitespace collapsed). */
  before: string;
  /** Up to `CONTEXT` characters after the click (whitespace collapsed). */
  after: string;
  /** Position of the click in the collapsed text: the tiebreaker. */
  offset: number;
  /** Where on screen the click was (viewport y), to keep the line there. */
  clientY: number;
}

/**
 * What the editor is asked to do with the cursor when it is built: put it at
 * a click (`CaretAnchor`), at the start of the text, or nothing (no focus).
 */
export type CaretRequest = CaretAnchor | "start" | null | undefined;

const CONTEXT = 16;

/**
 * Collapses runs of whitespace to one space. `map[i]` is the collapsed index
 * of raw index `i` (with one extra entry for the end).
 */
export function collapse(raw: string): { text: string; map: number[] } {
  // UTF-16 units, not code points: DOM offsets count units.
  const map: number[] = [];
  let text = "";
  for (let k = 0; k < raw.length; k++) {
    // biome-ignore lint/style/noNonNullAssertion: k < raw.length; indexed by UTF-16 unit on purpose, as the offsets are, so no iteration by code point.
    const ch = raw[k]!;
    const ws = /\s/.test(ch);
    if (ws && text.endsWith(" ")) {
      map.push(text.length - 1);
      continue;
    }
    map.push(text.length);
    text += ws ? " " : ch;
  }
  map.push(text.length);
  return { text, map };
}

/** The raw index of collapsed index `i`: the first raw index mapped to it. */
export function rawIndex(map: readonly number[], i: number): number {
  for (const [k, v] of map.entries()) if (v >= i) return k;
  return map.length - 1;
}

/** The anchor at collapsed index `i` of `text`. */
export function anchorAt(text: string, i: number, clientY: number): CaretAnchor {
  return {
    before: text.slice(Math.max(0, i - CONTEXT), i),
    after: text.slice(i, i + CONTEXT),
    offset: i,
    clientY,
  };
}

/**
 * Where the anchor lies in `text` (collapsed), or -1. Tries the full context
 * first and shortens it step by step; among several hits of one length the
 * one nearest to `anchor.offset` wins.
 */
export function findAnchor(text: string, anchor: CaretAnchor): number {
  const longest = Math.max(anchor.before.length, anchor.after.length);
  for (let k = longest; k >= 1; k--) {
    const b = anchor.before.slice(-k);
    const a = anchor.after.slice(0, k);
    const needle = b + a;
    if (!needle) continue;
    let best = -1;
    let from = 0;
    for (;;) {
      const j = text.indexOf(needle, from);
      if (j < 0) break;
      const pos = j + b.length;
      if (best < 0 || Math.abs(pos - anchor.offset) < Math.abs(best - anchor.offset)) {
        best = pos;
      }
      from = j + 1;
    }
    if (best >= 0) return best;
  }
  return -1;
}

/** The text nodes under `root`, in document order. */
export function textNodes(root: Node): Text[] {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  return nodes;
}

/**
 * The anchor of a click at (`x`, `y`) inside `root`, or null when the
 * browser cannot say which character is there (jsdom, a click beside the
 * text). Uses `caretPositionFromPoint` (standard) or `caretRangeFromPoint`
 * (WebKit/Blink).
 */
export function captureAnchor(
  root: Element,
  x: number,
  y: number,
): CaretAnchor | null {
  const doc = root.ownerDocument as Document & {
    caretPositionFromPoint?: (x: number, y: number) => {
      offsetNode: Node;
      offset: number;
    } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  let node: Node | null = null;
  let offset = 0;
  const position = doc.caretPositionFromPoint?.(x, y);
  if (position) {
    node = position.offsetNode;
    offset = position.offset;
  } else {
    const range = doc.caretRangeFromPoint?.(x, y);
    if (range) {
      node = range.startContainer;
      offset = range.startOffset;
    }
  }
  if (!node || !root.contains(node) || node.nodeType !== Node.TEXT_NODE) {
    return null;
  }
  const nodes = textNodes(root);
  let raw = 0;
  for (const n of nodes) {
    if (n === node) break;
    raw += n.data.length;
  }
  const { text, map } = collapse(nodes.map((n) => n.data).join(""));
  return anchorAt(text, map[raw + offset] ?? text.length, y);
}

/**
 * The DOM point (text node, offset) under `root` for the anchor, or the
 * nearest point that can be found: the counted offset, clamped to the text.
 * Null only when `root` has no text at all.
 */
export function locateAnchor(
  root: Node,
  anchor: CaretAnchor,
): { node: Text; offset: number } | null {
  const nodes = textNodes(root);
  if (nodes.length === 0) return null;
  const { text, map } = collapse(nodes.map((n) => n.data).join(""));
  const found = findAnchor(text, anchor);
  const target = found >= 0 ? found : Math.min(anchor.offset, text.length);
  let raw = rawIndex(map, target);
  for (const n of nodes) {
    if (raw <= n.data.length) return { node: n, offset: raw };
    raw -= n.data.length;
  }
  // biome-ignore lint/style/noNonNullAssertion: nodes is not empty (returned above when it is).
  const last = nodes[nodes.length - 1]!;
  return { node: last, offset: last.data.length };
}

/** The nearest ancestor that scrolls vertically, or the page's scroller. */
export function scrollParent(el: Element): Element {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const overflow = getComputedStyle(p).overflowY;
    if (
      (overflow === "auto" || overflow === "scroll") &&
      p.scrollHeight > p.clientHeight
    ) {
      return p;
    }
  }
  return document.scrollingElement ?? document.documentElement;
}
