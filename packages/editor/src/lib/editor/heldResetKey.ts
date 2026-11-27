import { useEffect, useState } from "react";

/**
 * The key at which the editor is rebuilt from the stored text, held still
 * while the text is unsaved.
 *
 * The editor is rebuilt whenever the stored body changes, and that used to
 * include changes nobody made to this section: every write to the same file
 * (an axis, a heading, an edge, a new section) re-serializes the Markdown,
 * and in a hand-written file that normalizes other sections too (`* x` →
 * `- x`, `__a__` → `**a**`). With unsaved text in the editor, the rebuild
 * replaced it with the stored text — gone, without any way out being taken.
 *
 * So while the text is unsaved the key stays where it was. Once it is saved
 * or discarded, the key catches up and the editor shows what is stored.
 *
 * The price, named: if the stored body really changed underneath (another
 * writer), saving overwrites it. In the single-seat setup that is the person
 * themself; with shared operation (milestone 5) this is a merge question,
 * not a reason to drop someone's text.
 *
 * Since 2026-11-18 that price is no longer paid silently (ADR 0019): the
 * save sends the stored text the editing started from, and the server
 * refuses when another writer changed the section in between. The field
 * then shows both versions (`MarkdownField`). Holding the key stays right:
 * dropping the person's text was never the answer.
 *
 * Only the body is held, never the identity: another file or section always
 * rebuilds, or one section's text would appear in another.
 */
export function useHeldResetKey(
  identity: string,
  body: string,
  dirty: boolean,
): string {
  const live = `${identity}#${body}`;
  const [held, setHeld] = useState(live);
  // While clean, follow the stored text; the last clean key is what is held
  // from the moment the text becomes unsaved.
  useEffect(() => {
    if (!dirty) setHeld(live);
  }, [dirty, live]);
  const sameSection = held.startsWith(`${identity}#`);
  return dirty && sameSection ? held : live;
}
