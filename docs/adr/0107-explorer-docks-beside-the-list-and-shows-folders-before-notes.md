# ADR 0107 — The explorer docks beside the list, shows folders before notes, and the path above the list leads into it

## Status

Accepted and decided by the user, 2026-12-24. Changes the rejected option «a
sidebar that stays open» of
[ADR 0101](0101-explorer-shows-bundles-folders-and-notes-in-a-navigation-drawer.md),
where a note's favourite is set in point 1 of
[ADR 0102](0102-explorer-with-favourites-and-a-list-view-bundles-and-roles-in-one-table.md),
and what the path and × above the list do in
[ADR 0103](0103-the-search-field-shows-the-place-as-a-symbol-and-the-list-names-it.md).
Point 5 changed by [ADR 0119](0119-the-explorer-docks-beside-the-list-in-l-too.md).

## Context

- A folder showed its first 50 notes and only below them its subfolders. They
  were out of sight and looked misplaced.
- A folder one was led to stood at the lower edge of the explorer. What is in
  it was not seen.
- Above the list, a part of the path searched there, and × took the whole path
  away. To go up one folder one had to aim at the part before the last.
- «Search here» and the favourite, wanted most often, were behind «…».
- On a wide window the explorer covered the list one wanted to work through
  folder by folder.

### Out of Scope

- What the server gives, and who may read what.

## Decision

1. **Folders first, then five notes, then «Show 10 more»**, or as many as are
   left: a link, not a button. The note open on the page is always there, also
   before its turn comes.
2. **A folder one is led to is marked, with six rows below it in view**, or as
   many as there are. The explorer waits until the notes of the open folders
   are loaded, and stops as soon as the person scrolls, clicks or types.
3. **Above the list, a part of the path shows that folder in the explorer.**
   **× takes only the last part away** and searches one folder further up;
   above a bundle or a top folder that is everywhere.
4. **At a bundle or folder, in the tree, the list and the favourites alike,
   searching (a magnifier) and the favourite (a heart) are symbols** over the
   right end of the row, at a note the heart alone. They show under the
   pointer, at the marked row and with the focus. The «…» stays beside them
   with everything else. At a bundle it holds the same entries for everyone;
   one that is not for this person is off and says why. At a folder the menu is
   only there for who may change it. The context-menu key leads to them. The
   heart replaces the star.
5. **The explorer can be docked beside the list**, by a pin in its head: only
   on the results page, in S and M, from a window of 1600 px on. Otherwise it
   is the drawer as before. The browser remembers the pin. Docked, it stays
   when one searches from it, and a click on a folder only opens or closes it.
   Without the pin it is a drawer again; closing it takes the pin off.
6. **The button that opens the explorer stands at the very left** of the
   results page too, as on the start page: where the explorer comes from.

## Considered Options

- **Docked from 1920 px.** Most laptops and a full-HD screen would never have
  it, though the explorer (420 px) and the full list (860 px) fit side by side
  from about 1600 px. Rejected.
- **Docked in L and beside a note.** There the text needs the width. Rejected.
- **A click on a folder searches there while docked.** Every step through the
  tree would start a search. Rejected.
- **Only the two symbols at a folder, no «…».** Renaming, merging and
  dissolving a folder have no other place (ADR 0101). Rejected.
- **Changing a folder from the information below the tree**, or with the right
  button only. The way is longer, or nobody finds it. Rejected.
- **The marked row in the middle, always.** The tree would jump also where the
  row and what is in it are already seen. Rejected.

## Consequences

- To take the whole path away in one step, one empties the search field.
- In a folder of many notes one searches by name rather than going through the
  list ten at a time.
- On a device without a pointer the hearts of the notes are always shown,
  since a touch opens a note.

## References

- Code: `packages/editor/src/panels/Explorer.tsx`,
  `packages/editor/src/lib/ui/FolderTreeView.tsx`,
  `packages/editor/src/shell/ResultPlace.tsx`,
  `packages/editor/src/shell/use-shortcuts.ts` (`useExplorer`),
  `packages/editor/src/lib/ui/use-wide.ts`.
- Tests: `packages/editor/test/explorer.test.tsx`,
  `packages/editor/test/result-place.test.tsx`,
  `packages/editor/e2e/explorer.e2e.ts`.
