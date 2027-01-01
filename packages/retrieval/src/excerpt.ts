import type { QueryHit } from "@taflux/knowledge-store";

/** A place in a text, in UTF-16 units, end not included. */
export interface Span {
  start: number;
  end: number;
}

/**
 * The part of `body` a search shows instead of the whole text (ADR 0131):
 * the stretch of `max` characters that holds the most different found words,
 * or the beginning when the section was found by its meaning, its title or
 * the title of its note. Which of the two it is, is always said.
 */
export function excerptOf(body: string, max: number, found: readonly Span[]): NonNullable<QueryHit["excerpt"]> {
  const text = body.trim();
  if (text.length <= max) return { from: "whole", text };
  const lead = body.length - body.trimStart().length;
  const spans = found
    .map((s) => ({ start: s.start - lead, end: s.end - lead }))
    .filter((s) => s.start >= 0 && s.end <= text.length)
    .sort((a, b) => a.start - b.start);

  let best: { start: number; end: number; words: number; count: number } | undefined;
  for (const [i, first] of spans.entries()) {
    const words = new Set<string>();
    let count = 0;
    let end = first.end;
    for (const s of spans.slice(i)) {
      if (s.end > first.start + max) break;
      words.add(text.slice(s.start, s.end).toLowerCase());
      count++;
      end = Math.max(end, s.end);
    }
    // The first of equals: what comes earlier usually says what it is about.
    if (!best || words.size > best.words || (words.size === best.words && count > best.count)) {
      best = { start: first.start, end, words: words.size, count };
    }
  }
  // One word longer than an excerpt: nothing sensible to centre on.
  if (!best || best.words === 0) return { from: "start", text: cut(text, 0, max) };
  const room = max - (best.end - best.start);
  const start = Math.max(0, Math.min(best.start - Math.floor(room / 2), text.length - max));
  return { from: "match", text: cut(text, start, start + max, best) };
}

/** `text` from `from` to `to`, ending at whole words outside `keep`, with `…` where something is missing. */
function cut(text: string, from: number, to: number, keep: Span = { start: from, end: from }): string {
  let start = from;
  let end = Math.min(to, text.length);
  if (start > 0 && !/\s/.test(text.charAt(start - 1))) {
    const gap = text.slice(start, keep.start).search(/\s/);
    if (gap >= 0) start += gap;
  }
  if (end < text.length && !/\s/.test(text.charAt(end))) {
    const tail = text.slice(Math.max(start, keep.end), end);
    const gap = tail.search(/\s\S*$/);
    if (gap >= 0) end = Math.max(start, keep.end) + gap;
  }
  // Never half of a character of two units.
  if (/[\uDC00-\uDFFF]/.test(text.charAt(start))) start++;
  if (/[\uD800-\uDBFF]/.test(text.charAt(end - 1))) end--;
  const part = text.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "… " : ""}${part}${end < text.length ? " …" : ""}`;
}

/** PostgreSQL's `snippet_positions` counts UTF-8 bytes; a text here is counted in UTF-16 units. */
export function spansOfBytes(body: string, bytes: readonly (readonly [number, number])[]): Span[] {
  const buf = Buffer.from(body, "utf8");
  const at = (n: number): number => buf.subarray(0, n).toString("utf8").length;
  return bytes.map(([start, end]) => ({ start: at(start), end: at(end) }));
}

/** Where a word of `body` begins with one of `beginnings` (ADR 0076), which `snippet_positions` does not report. */
export function spansOfBeginnings(body: string, beginnings: readonly string[]): Span[] {
  // Letters and digits only (`wordBeginnings`), so nothing needs escaping.
  return beginnings.flatMap((w) =>
    [...body.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${w}[\\p{L}\\p{N}]*`, "giu"))].map((m) => ({
      start: m.index,
      end: m.index + m[0].length,
    })),
  );
}
