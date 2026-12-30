import type { I18n } from "../lib/i18n.js";
import type { Context } from "../lib/query.js";
import type { BackLink } from "../lib/use-route.js";

/**
 * The link back in a word or two: the head of a note names the note, not
 * the search one came from. The rest is its tooltip (`backTitle`).
 */
export function backLabel(back: BackLink, t: I18n["t"]): string {
  if (back.kind === "start") return t("back.start");
  if (back.kind === "note") return t("back.notePlain");
  return back.q.trim() ? t("back.resultsShort") : t(`ctx.${back.ctx}` as "ctx.all");
}

/**
 * Where the link back leads, named after where one came from. It does
 * what the browser's Back button does; without an origin (a deep link) it
 * goes to the start page, so it says «Start».
 *
 * `here` is the list shown now: its text, view and count. `titleOf` names a
 * note seen before in this tab; a note not seen has no title at hand.
 */
export function backTitle(
  back: BackLink,
  here: { q: string; ctx: Context; count: number },
  titleOf: (file: string) => string | undefined,
  t: I18n["t"],
): string {
  if (back.kind === "start") return t("back.start");
  if (back.kind === "note") {
    const title = back.file ? titleOf(back.file) : undefined;
    return title ? t("back.note", { title }) : t("back.notePlain");
  }
  if (!back.q.trim()) return t(`ctx.${back.ctx}` as "ctx.all");
  // The count only where it is the count of that search: the list the
  // person left, with the same text and view.
  return back.q === here.q && back.ctx === here.ctx
    ? t("back.results", { q: back.q, count: here.count })
    : t("back.resultsPlain", { q: back.q });
}
