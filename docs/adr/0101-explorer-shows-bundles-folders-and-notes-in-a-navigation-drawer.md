# ADR 0101 — The explorer shows bundles, folders and notes in a navigation drawer; every note says where it lies and who may read it

## Status

Accepted and decided by the user, 2026-12-22; points 1 and 6 extended by
[ADR 0102](0102-explorer-with-favourites-and-a-list-view-bundles-and-roles-in-one-table.md);
the rejected option «a sidebar that stays open» changed by
[ADR 0107](0107-explorer-docks-beside-the-list-and-shows-folders-before-notes.md). Design:
[`graveyard/entwurf/ordnung-sichtbar-machen.md`](../graveyard/entwurf/ordnung-sichtbar-machen.md).
Changes point 9 of [ADR 0088](0088-notes-move-within-a-bundle-bundles-renamed-and-deleted-by-admins.md)
(where folders are managed) and points 4 and 6 of
[ADR 0093](0093-one-folder-tree-for-every-place-ark-tree-view-inbox-left-out.md)
(how names are compared; the inbox).

## Context

Knowledge lies in four levels: bundle, folder, note (one OKF file) and
section. The editor led to a note almost only through the search. The
result list and the head of a note wrote the path as plain text in which a
bundle looked like a folder. Who may read a note, which its bundle decides,
stood nowhere at the note, not even behind a click. The only tree with notes
in it was in «Settings → Bundles», where nobody looks for a note to read.

No list served a tree with notes: `find_sections` gives sections and does
not look at file names, `directory_overview` knows folders but no note in
them, and `list_notes` reads every file below a folder.

### Out of Scope

- Favourites, a flat list view and choosing a folder for a new note from the
  start page.
- Moving notes between bundles (ADR 0088).
- Titles of imported notes: the import still drops a title equal to the
  first heading.

## Decision

1. **The explorer** is a navigation drawer that slides over any page from
   the left and dims it. It shows the readable bundles, their folders and
   notes as one tree (`FolderTreeView`), and below the open note its
   sections. Opening a note closes it. Below the tree stand the path of the
   marked row, how much is in it, and the roles of its bundle.
2. **Its search** finds bundles, folders and notes by a part of a name:
   folders in the browser, notes on the server, at most 25 of each.
3. **`browse_notes`** serves both: read only, people only, never offered to
   agents. It takes a folder or words, never both, and gives one page of
   notes from the directory. The readable bundles are part of the query, so
   a folder one may not read answers like one that does not exist, and its
   notes are not counted. It never falls back to reading files.
4. **One rule compares names everywhere:** lower case, without accents, and
   umlauts as German writes them without (`ae`, `oe`, `ue`, `ss`). Names of
   folders and files are written so (ADR 0063), and a person types «lüftung».
   The editor and the server each have the rule (`foldName`); a test holds
   them equal.
5. **The inbox is still no folder.** But a bundle says how many notes wait in
   its inbox, and the search finds them, marked «in the inbox»: otherwise
   nobody would find the note they just wrote.
6. **Folders are managed in the explorer:** subfolder, rename, merge,
   dissolve, move ticked notes, new note here. The rules, the preview and the
   undo of ADR 0088 stay. «Settings → Bundles» keeps what concerns bundles
   as a whole.
7. **Every note says where it lies and who may read it,** in its head and in
   the result list: the path part by part, each leading into the explorer,
   with the bundle's own icon; and a button «Read: …» that names the roles of
   the bundle and what the person herself may do. While the bundle is not
   known, nothing is shown.
8. **Lists name a note without a title by its file.** Only the head of the
   note's page says «untitled», where the title can be given.
9. **Keys:** ⌘E or Ctrl+E opens and closes the explorer, ⌘K or Ctrl+K the
   search. Both can be changed per browser. In a section's text ⌘E stays
   «code». On a Mac, Ctrl with a letter in a text field stays the system's
   (Ctrl+E goes to the end of the line, Ctrl+K deletes up to it).

## Considered Options

- **A sidebar that stays open.** It takes width from the note on every page,
  also from people who only search. Rejected.
- **A page of its own.** One would leave the note to see where it lies.
  Rejected.
- **Columns side by side (Miller columns).** They need the whole width and
  show long file names badly. Rejected.
- **Notes in the folder tree of the search panel.** There a click on a folder
  sets a filter; the same tree would do two things. Rejected.
- **The first heading as the name of a note without a title.** It claims a
  title nobody gave, and many notes begin with the same heading. Rejected.
- **Access shown per section.** Access belongs to the bundle; the same words
  at every section say nothing more. Rejected.
- **`list_notes` with a prefix instead of a new tool.** It reads the files
  of the whole folder for a list of names, and cannot search. Rejected.
- **Ark UI's `Drawer`.** It is made for sheets dragged by touch. The `Dialog`
  the editor uses already keeps the focus, closes on Escape and stacks with
  the windows above it. Rejected.
- **Drag and drop:** as in ADR 0088. Rejected.

## Consequences

- Searching names by a part reads the names of every readable note; the
  load test `editor-start` measures it.
- The person who types an umlaut also finds folders that really are written
  with «ue» for another reason.
- The chosen keys are kept in the browser, not with the person: another
  browser starts with the defaults.
- Which folders are open is kept for the browser tab (`sessionStorage`).
  Paths do not stand in the address, because they can be confidential.

## References

- Code: `packages/editor/src/panels/Explorer.tsx`, `FolderForms.tsx`,
  `AccessButton.tsx`, `lib/ui/NotePath.tsx`, `lib/shortcuts.ts`,
  `lib/folder-tree.ts`; `packages/mcp-server/src/operations/browse-notes.ts`;
  `packages/retrieval/src/catalog.ts` (`browseNotes`).
- Tests: `packages/editor/test/explorer.test.tsx`,
  `test/access-and-shortcuts.test.tsx`, `e2e/explorer.e2e.ts`;
  `packages/mcp-server/test/browse-notes.test.ts`.
- ADR 0013, ADR 0022, ADR 0024, ADR 0063, ADR 0078, ADR 0088, ADR 0093.
