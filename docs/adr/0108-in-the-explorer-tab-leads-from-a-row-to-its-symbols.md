# ADR 0108 — In the explorer Tab leads from a row to its symbols

## Status

Accepted, 2026-12-24. The user asked for a better way by keyboard and for the
best one to be built. Adds to points 1
and 4 of [ADR 0107](0107-explorer-docks-beside-the-list-and-shows-folders-before-notes.md).

## Context

Who finds a bundle or folder by name in the explorer and presses Enter sees it
marked in the tree, but the focus stayed in the search field. The symbols of
the row were reached only from the row, with the context-menu key or Shift+F10.
A Mac keyboard has no context-menu key, and hardly anyone knows the other. To
search in the folder or open its menu one took the mouse. In the list the open
folder had no symbols at all.

### Out of Scope

- The entries of the menu «…».
- The search field of the page.

## Decision

1. **Enter on a hit puts the focus on its row**, and so does a favourite, and
   opening the explorer at a bundle or folder. ↑ and ↓ go on from there.
   Opened at a note page the focus is on the section the page is at, else on
   the note. A letter typed at any row goes into the search, in the tree and in
   the list, so nothing is lost by not starting there. Changing between tree
   and list keeps the place, and the focus goes to it. The row with
   the focus always has its frame, also after a click, where a browser by
   itself draws none.
2. **Tab leads from the row in focus to its symbols:** magnifier, heart, «…».
   Enter presses the one in focus. After the last one Tab leaves the tree.
   Shift+Tab goes back one by one; Escape goes back to the row.
3. **Only the row in focus takes part.** ↑ and ↓ move between the rows.
4. **In the list the open folder is a row too**, with the same symbols. Going
   into a folder the focus is on it, no longer on the way up above it. → and
   Enter lead from it to the first entry. What is in it stands one column
   further in, a folder with an arrow there, so it does not look like a
   neighbour of the open one.
5. The context-menu key, Shift+F10, ← and → keep working.
6. **There is one frame, and it is the focus.** The folder one is at has a
   tinted ground instead. The frame lies whole inside the row or symbol, and
   every row of the tree, the list and the favourites is tall enough for both.
7. **After «Show 10 more» the focus goes to the end of what came**: the link
   again, or the last note once all are there.
8. **«Show … more» stands only for three notes or more.** One or two are shown
   at once: the link would take as much room as they do. So «Show 10 more»
   brings up to twelve, and says how many. This refines point 1 of ADR 0107.
9. **The key of the search (⌘K, Ctrl+K) leads into the explorer's search while
   the drawer is open.** The page's lies behind it, and on a note page the key
   even left the note. Docked, both are in sight: the key belongs to the side
   the focus is on, and pressed once more it leads to the page's. This refines
   point 9 of [ADR 0101](0101-explorer-shows-bundles-folders-and-notes-in-a-navigation-drawer.md).

## Considered Options

- **Enter leads straight to the magnifier.** A second Enter would search, but
  ↑ and ↓ would no longer move in the tree, and Enter pressed twice by mistake
  would close the explorer. Rejected.
- **One letter per action at a row** (such as S, F, M). A letter typed at a row
  goes into the search (ADR 0101), and nothing shows which letters there are.
  Rejected.
- **Every symbol a stop for Tab.** Tab would go through all rows of the tree.
  Rejected.

- **A thin frame for the folder one is at, a thick one for the focus.** Two
  frames at once, and it is not clear which one the keys act on. Rejected.
- **A ground that fades after a second or two instead of the frame.** Once it
  is gone nothing shows where ↑ and ↓ go on from. Rejected.

## Consequences

- From a row, Tab reaches what follows the tree only after its symbols.
- An entry of the menu that is off is skipped by the arrow keys, so its reason
  is shown to the mouse only.

## References

- Code: `packages/editor/src/panels/Explorer.tsx` (`symbolKey`, `focusMarked`),
  `packages/editor/src/panels/FolderList.tsx`.
- Tests: `packages/editor/test/explorer.test.tsx`,
  `packages/editor/e2e/explorer.e2e.ts`.
