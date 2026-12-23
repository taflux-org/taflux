# ADR 0093 — Every place that shows folders uses one model and one Ark tree view; the inbox is in none of them

## Status

Accepted and decided by the user, 2026-12-17; points 4 and 6 changed by
[ADR 0101](0101-explorer-shows-bundles-folders-and-notes-in-a-navigation-drawer.md),
the last sentence of point 3 by
[ADR 0103](0103-the-search-field-shows-the-place-as-a-symbol-and-the-list-names-it.md). Design:
[`graveyard/entwurf/ordnerbaum.md`](../graveyard/entwurf/ordnerbaum.md).

## Context

The editor showed folders at five places in four ways, built by two
functions. The search panel listed every folder flat and always open; it
could not tell a bundle from a folder, because `directory_overview` did not
say which folders are bundles. «Settings → Bundles» had a tree of its own,
on purpose without ARIA tree semantics. Choosing a target for a move or for
filing from the inbox were flat lists of radio buttons or a combobox. The
count beside a folder meant different things: in the search panel the
readable notes in the folder and below it, the inbox included; in the
settings the notes of the bundle without nested bundles, the inbox
included.

What matters:

- The places show different folders to different people on purpose. The
  search panel shows only folders with notes the person may read; an admin
  sees in the settings bundles he may not read, without their counts.
- «Move note» is fast with the keyboard: it finds a typed word anywhere in
  the whole path, the focus stays in the field, and every row is a hit.
- A knowledge base holds well over a thousand folders.
- Every visible text exists in four languages.

### Out of Scope

- Whether and how a note is moved back into an inbox is not decided here.
- Which notes a search with `ordner:` finds is not decided here.
- Moving notes between bundles is not changed (ADR 0088).

## Decision

1. **One model.** `folder-tree.ts` builds every folder tree of the editor
   (`buildTree`, `overviewRows`), each place from its own data.
2. **One tree component.** `FolderTreeView` on Ark UI's TreeView: the
   arrow keys move between rows and open or close them, letters jump to a
   name, Tab leaves the tree. It loads no data. Where a folder is chosen, a
   click on the name chooses and only the chevron opens; elsewhere a click
   opens. Closed branches are not in the page.
3. **One way to choose a folder.** `FolderPicker`: with an empty field the
   tree, with something typed a flat list of hits in which the focus stays
   in the field (`aria-activedescendant`). In the search panel the list of
   hits stays beside an unfiltered tree that opens the way to the hit
   marked in the list.
4. **One search rule.** The input is split at spaces; a folder is a hit
   when every word stands somewhere in its whole path, case left aside.
   Paths with a word at the start of a folder name come first, each group
   alphabetical. A flat list shows at most 25 hits and says how many more
   there are.
5. **`directory_overview` names the readable bundles** in a list `bundles`,
   in the same form as its folders. Only readable ones, as in
   `list_bundles`.
6. **The inbox is in no folder tree.** Inbox folders (`<bundle>/inbox`)
   are not shown, and every count is the number of readable notes in the
   folder and below it without an inbox: the same number at every place.
   The general inbox is a bundle and stays a row.
7. **Icons instead of ◆ and ▫:** a package for a bundle, a folder for a
   folder in a bundle, a dashed folder for a folder outside every bundle,
   drawn like the other icons in `icons.tsx`. What an icon means is said in
   words by the row's title.
8. **Keyboard in «Settings → Bundles»:** on a note Space ticks it and Enter
   opens it; the context-menu key or Shift+F10 opens a row's «…» menu,
   which Tab does not reach. The menu stands beside the row, so its clicks
   and keys do not reach the tree.

## Considered Options

- **Only a filtered tree for choosing.** It finds the same hits, but is
  slower with the keyboard: the tree view moves the real focus to a row,
  so typing on means going back to the field; the folders above a hit are
  rows that cost key presses (Ark skips only closed rows); and a tree has
  the tree's order, no ranking.
- **A tree in the search panel that filters along with `ordner:`.** The
  same hits would stand twice, in the list and in the tree.
- **`bundle: true` per folder in `directory_overview`.** Its `folders`
  name only folders that hold notes directly; a bundle whose notes all lie
  in subfolders would get no mark.
- **The component loads its data itself.** Every place would then read
  through one piece of code, and one fault there would show names someone
  may not see.
- **A folder with a shield as the bundle icon.** It says «boundary» more
  exactly, but at 13–15 px it is hard to tell from a folder.
- **Keeping the separate trees.** Two keyboard behaviours, two meanings of
  the count, and every change twice.

## Consequences

- Look, keyboard and search rule of folders change at one place.
- The search panel marks bundles; every place shows the same count.
- The count beside a folder can be smaller than the number of notes a
  search with `ordner:` finds, because the search still finds the notes in
  an inbox.
- The counts in the settings come from the directory: before the index
  service has read the knowledge base they are missing.
- The editor depends on Ark's tree view. Ark acts on a click a moment
  later, and an opened branch shows its rows only after it measured
  itself; tests wait for both.
- `directory_overview` answers with one more field; a client that does not
  know it ignores it.
- To decide again: when Ark's tree view no longer fits (its interface
  changes, or it cannot carry the size of a tree), when a place must show
  folders from two sources at once, or when the inbox gets a place in the
  tree.

## References

- `packages/editor/src/lib/folder-tree.ts`,
  `packages/editor/src/lib/ui/FolderTreeView.tsx`,
  `packages/editor/src/lib/ui/FolderMark.tsx`,
  `packages/editor/src/lib/icons.tsx`
- `packages/editor/src/panels/SearchField.tsx`,
  `packages/editor/src/panels/BundleTree.tsx`
- `packages/mcp-server/src/operations/find-sections.ts` (`overviewOp`)
- Tests: `packages/editor/test/folder-tree.test.tsx`,
  `packages/editor/test/folder-tree-view.test.tsx`,
  `packages/mcp-server/test/reader-circle-tools.test.ts`
- ADR 0088
- Ark UI, Tree View: https://ark-ui.com/docs/components/tree-view
