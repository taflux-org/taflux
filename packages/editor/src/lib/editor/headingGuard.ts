import { InputRule } from "@milkdown/prose/inputrules";
import type { EditorState, Transaction } from "@milkdown/prose/state";

/**
 * Typing `#` … `######` plus a space at the start of a line does not turn the
 * line into a heading. In taflux a heading is a section boundary, not
 * formatting: a typed heading used to look like formatting while editing and
 * then, on save, turned into a question about promoting it to a section — two
 * concepts for one keystroke. The guard says so at the moment of typing and
 * points to «Add section» / «Add subsection», which create a section as one.
 *
 * What the guard does not cover, deliberately: pasted Markdown with headings.
 * That still reaches the save step, where the heading check offers promote or
 * demote — the safety net stays, it is just no longer the normal way in.
 */
export const HEADING_TRIGGER = /^(#{1,6})\s$/;

/**
 * The rule's handler, separate so it can be tested without a view: it reports
 * the level that was refused and returns `null`, so the typed characters stay
 * as plain text. Returning null also lets later rules run, which is why the
 * editor removes Milkdown's own heading rule (`wrapInHeadingInputRule`) — with
 * it still in place this guard would only add a hint to a heading.
 */
export function headingGuardHandler(
  onReject: (level: number) => void,
): (state: EditorState, match: RegExpMatchArray) => Transaction | null {
  return (_state, match) => {
    onReject(match[1]?.length ?? 1);
    return null;
  };
}

/**
 * Not in code blocks and not in inline code: `#` is code there. Code blocks
 * are excluded by InputRule's default (`inCode: false`); inline code is not —
 * `inCodeMark` defaults to `true` — so it is switched off here explicitly.
 */
export function headingGuardRule(onReject: (level: number) => void): InputRule {
  return new InputRule(HEADING_TRIGGER, headingGuardHandler(onReject), {
    inCode: false,
    inCodeMark: false,
  });
}
