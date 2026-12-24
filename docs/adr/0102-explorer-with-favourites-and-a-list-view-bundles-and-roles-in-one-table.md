# ADR 0102 — The explorer has favourites and a list view, the search field says where it searches, and bundles and roles stand in one table

## Status

Accepted and decided by the user, 2026-12-22. Design:
[`graveyard/entwurf/ordnung-sichtbar-machen.md`](../graveyard/entwurf/ordnung-sichtbar-machen.md).
Extends points 1 and 6 of
[ADR 0101](0101-explorer-shows-bundles-folders-and-notes-in-a-navigation-drawer.md).
Point 5 replaced by
[ADR 0103](0103-the-search-field-shows-the-place-as-a-symbol-and-the-list-names-it.md),
point 1 changed by
[ADR 0107](0107-explorer-docks-beside-the-list-and-shows-folders-before-notes.md).

## Context

ADR 0101 gave the editor one place that shows bundles, folders and notes.
Whoever works in the same few folders still went the same way every time. A
tree is not how everybody looks for files. The search could be limited to a
folder, but only by typing the filter or in the search panel. A new note got a
proposed folder only when it was started in the explorer.

The settings had two pages about the same thing: «Bundles», a tree of bundles
with a menu, and «Roles per bundle», a table of the same bundles. Once folders
and notes had moved to the explorer, the tree had nothing left to open.

### Out of Scope

- Favourites that follow a person to another browser: that needs a place on
  the server for data of one person.
- Changing the roles of a bundle the admin may not read. As before, the editor
  shows them and offers no form.

## Decision

1. **Favourites** stand at the top of the explorer: bundles, folders and
   notes, added and removed in the «…» menu of a row, at most 50. They are
   kept in the browser (`localStorage`), apart for each person who signs in.
2. **What is kept is an id, not a name:** the bundle's id, and for a note the
   id of its first section. Both survive renaming and moving. A folder has no
   id and is kept by its path inside the bundle; a renamed folder drops out.
3. **A favourite gives no right.** The explorer shows one only if the server
   lets this person read it now. One out of reach is neither shown nor named,
   and stays stored, because the right may come back.
4. **A list view** shows one folder at a time: the way up, the subfolders, the
   notes, with the same menus as the tree. The browser remembers the view.
5. **«Search in»** at the start of the search field names the bundle or folder
   the search is limited to, and changes it. It is the filter `folder:` and
   nothing beside it: the button shows what stands in the text.
6. **«New note» offers the folders of the chosen bundle** as the proposed
   place, wherever it is opened. The note still waits in the inbox (ADR 0013).
7. **«Settings → Bundles and roles»** is one table with a row per bundle:
   roles, number of notes and, for an admin, the last check and a menu. The
   form a menu opens stands below its row. The folders above bundles are rows
   only for an admin, who can rename them and make a bundle in them.

## Considered Options

- **Favourites on the server.** They would follow the person, but need a store
  for data of one person, with rules for deleting it. Rejected for now.
- **Titles or paths of notes in the browser**, to show favourites without
  asking the server. A title can be confidential and would stay on a shared
  computer (ADR 0015). Rejected.
- **Removing a favourite that cannot be read.** A right withdrawn for a day
  would clear it for good. Rejected.
- **«Search in» as a setting of its own beside the text.** Then the text and
  the button could say different things. Rejected.
- **Keeping the tree of bundles.** Bundles never lie in one another (ADR 0017);
  the tree only hid some of them behind closed folders. Rejected.
- **No page for bundles in the settings at all.** An admin also manages
  bundles they may not read, and the explorer shows none of those. Rejected.

## Consequences

- The path of a favourite folder is a name that stays in the browser after
  signing out. Only someone with access to that browser profile can see it.
- Opening the explorer asks the server for each favourite note
  (`note_context`), also when the note is not opened.
- A favourite note whose first section is moved into another note leads to that
  other note.

## References

- Code: `packages/editor/src/lib/favourites.ts`,
  `packages/editor/src/panels/Explorer.tsx`, `FolderList.tsx`,
  `SearchScope.tsx`, `NewNote.tsx`, `BundleTable.tsx`, `BundleForms.tsx`,
  `BundleRoles.tsx`.
- Tests: `packages/editor/test/explorer-favourites-and-list.test.tsx`,
  `test/access-and-shortcuts.test.tsx`, `test/bundle-roles.test.tsx`,
  `e2e/explorer.e2e.ts`.
- ADR 0013, ADR 0014, ADR 0015, ADR 0017, ADR 0078, ADR 0088, ADR 0101.
