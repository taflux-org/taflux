/**
 * Heading detection for section bodies.
 *
 * A heading typed into a body starts a new section, and the server rejects
 * such a body (`heading_in_body`). The editor detects it before saving and
 * offers to promote it, demote it to bold text, or keep editing.
 *
 * Typing `#` is not blocked: the intent is usually right, only the placement
 * is wrong, and swallowed input makes people distrust the editor.
 */

export interface DetectedHeading {
  level: number;
  title: string;
  /** Zero-based index of the line the heading is on. */
  line: number;
}

const ATX_HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const SETEXT_UNDERLINE = /^\s{0,3}(=+|-{2,})\s*$/;
const LIST_ITEM = /^\s{0,3}[-*+]\s/;

/** Marks lines inside fenced code blocks, which are text, not structure. */
function fenceRanges(lines: string[]): boolean[] {
  const inFence: boolean[] = [];
  let open: string | null = null;
  for (const line of lines) {
    const fence = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      // biome-ignore lint/style/noNonNullAssertion: group 1 of the fence pattern is three or more fence characters, so it and its first character exist.
      const marker = fence[1]![0]!;
      if (open === null) open = marker;
      else if (open === marker) open = null;
      inFence.push(true);
      continue;
    }
    inFence.push(open !== null);
  }
  return inFence;
}

/** Whether line `i` is the text line of a setext heading (`Title` over `---`). */
function isSetextHeading(
  lines: string[],
  fenced: boolean[],
  i: number,
): boolean {
  // biome-ignore lint/style/noNonNullAssertion: callers pass the index of a line.
  const line = lines[i]!;
  const next = lines[i + 1];
  return (
    next !== undefined &&
    !fenced[i + 1] &&
    line.trim() !== "" &&
    SETEXT_UNDERLINE.test(next) &&
    !LIST_ITEM.test(line)
  );
}

/**
 * Finds ATX (`## Title`) and setext (`Title` over `---`) headings in a body.
 * Approximates the server's remark-based check; the server stays authoritative.
 */
export function findHeadings(markdown: string): DetectedHeading[] {
  const lines = markdown.split("\n");
  const fenced = fenceRanges(lines);
  const out: DetectedHeading[] = [];

  for (const [i, line] of lines.entries()) {
    if (fenced[i]) continue;

    const atx = ATX_HEADING.exec(line);
    if (atx) {
      // biome-ignore lint/style/noNonNullAssertion: groups 1 and 2 of ATX_HEADING are not optional, so a match has both.
      out.push({ level: atx[1]!.length, title: atx[2]!.trim(), line: i });
      continue;
    }

    if (isSetextHeading(lines, fenced, i)) {
      out.push({
        // biome-ignore lint/style/noNonNullAssertion: a setext heading is a line followed by its underline, so line i + 1 exists.
        level: lines[i + 1]!.trim().startsWith("=") ? 1 : 2,
        title: line.trim(),
        line: i,
      });
    }
  }

  return out;
}

export function hasHeading(markdown: string): boolean {
  return findHeadings(markdown).length > 0;
}

/** Turns every heading into bold text, keeping the words. */
export function demoteHeadings(markdown: string): string {
  const lines = markdown.split("\n");
  const fenced = fenceRanges(lines);
  const out: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    // biome-ignore lint/style/noNonNullAssertion: i < lines.length; an index loop because a setext heading skips its underline (i++ below).
    const line = lines[i]!;
    if (fenced[i]) {
      out.push(line);
      continue;
    }
    const atx = ATX_HEADING.exec(line);
    if (atx) {
      // biome-ignore lint/style/noNonNullAssertion: group 2 of ATX_HEADING is not optional, so a match has it.
      out.push(`**${atx[2]!.trim()}**`);
      continue;
    }
    if (isSetextHeading(lines, fenced, i)) {
      out.push(`**${line.trim()}**`);
      i++; // Skip the underline.
      continue;
    }
    out.push(line);
  }

  return out.join("\n");
}

/** How a promoted heading will be placed, for the preview text. */
export function placementOf(
  headingLevel: number,
  parentLevel: number,
): "child" | "sibling" {
  return headingLevel > parentLevel ? "child" : "sibling";
}
