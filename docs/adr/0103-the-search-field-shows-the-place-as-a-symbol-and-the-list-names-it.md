# ADR 0103 — The search field shows where it searches as a symbol of fixed width, one panel holds the only folder tree, and the list names its place

## Status

Accepted and decided by the user, 2026-12-23. Replaces point 5 of
[ADR 0102](0102-explorer-with-favourites-and-a-list-view-bundles-and-roles-in-one-table.md)
and the last sentence of point 3 of
[ADR 0093](0093-one-folder-tree-for-every-place-ark-tree-view-inbox-left-out.md).
What the path and × above the list do is changed by
[ADR 0107](0107-explorer-docks-beside-the-list-and-shows-folders-before-notes.md).

## Context

A button at the start of the search field named the folder the search is
limited to. It repeated what stood in the text right beside it, and it had
further faults:

- It took any text after `ordner:` for a folder. While one typed
  `ordner:schu` it said «schu», though no such folder exists and the search
  compares whole folder names.
- It grew and shrank with every letter, so the text beside it moved. It could
  take 40 % of the field, the room a long path needs.
- It showed the text being typed, while the list below still answered the
  search sent before. Nothing said where the list had been searched, but a
  filter in the notation of the search text.
- With two folder filters the search applies both; the button named one.

Around the search field stood three folder trees: in the button's own window,
in the search panel, and beside the hits for `ordner:`. A choice in the first
searched at once, in the others only after Enter. The tree beside the hits
took so much width that long paths ran into it.

### Out of Scope

- The tree of the explorer (ADR 0101) and the choice of a folder when a note
  is moved, filed or created (ADR 0093, `FolderPicker`).
- Which notes a search with `ordner:` finds.

## Decision

1. **A symbol, no name.** The start of the field shows one of: everywhere, a
   bundle, a folder, a folder outside every bundle, or a name that is in no
   folder list. The name stands in the text only; for a screen reader and as
   a tooltip the symbol says it in words. It takes the place of the magnifier.
2. **Its width never changes**, also in views without folders and while a
   command is typed. So the text always begins at the same place.
3. **A name that is in no list is not called wrong.** The symbol says «not in
   the folder list». An inbox is in no tree, and the search does find its
   notes.
4. **One panel.** The symbol opens the search panel, with the folder tree and
   the other filters side by side, and puts the focus on the tree. It has no
   window of its own.
5. **A choice in the tree does not search yet.** It is written into the text,
   the panel stays open and the focus goes back to the field, so a further
   filter can be set; Enter searches.
6. **The tree or the hits, never both.** `ordner:` alone shows the tree; with
   something typed after it, the hits have the whole width. ↓ goes from the
   field into the tree, a letter goes back and types on.
7. **The list says where it was searched:** «17 matches in akquise», each part
   of the path a button that searches there at once, × to search everywhere.
   This line answers the search sent, not the text being typed. It takes the
   place of the filter `ordner:…` above the list. With two folder filters
   both stay there as filters.

## Considered Options

- **The folder as a unit inside the text** (`ordner:akquise` turns into one
  piece with ×). It needs an editor of its own instead of a plain input:
  cursor, copying, undo and screen readers would have to be solved again.
  Rejected.
- **One button for view and folder** («All notes in akquise»). It takes the
  folder out of the text, so text and button could say different things, which
  ADR 0102 rejected, and its width changes. Rejected.
- **Only the line above the list, no symbol.** Then nothing shows someone new
  that a search can be limited to a folder. Rejected.
- **The name in the button only while the text has no `ordner:`.** Then the
  text moves as soon as the filter is typed. Rejected.
- **Searching at once on a choice in the tree.** One step fewer for the folder
  alone, but every further filter would be a search of its own. Rejected.

## Consequences

- The folder still stands in two places, with different meaning: the field
  says what will be searched, the line what the list shows.
- Someone who knew the button by its text has to learn the symbol; the
  placeholder of the empty field names `ordner:` as an example.
- The symbol switches the panel from expressions to pickers, because only the
  pickers have the tree.

## References

- Code: `packages/editor/src/panels/SearchField.tsx`, `SearchScope.tsx`,
  `packages/editor/src/shell/ResultPlace.tsx`,
  `packages/editor/src/lib/ui/MarkedPath.tsx`.
- Tests: `packages/editor/test/access-and-shortcuts.test.tsx`,
  `test/folder-tree-view.test.tsx`, `test/result-place.test.tsx`,
  `e2e/explorer.e2e.ts`.
- ADR 0093, ADR 0101, ADR 0102.
