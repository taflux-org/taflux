# ADR 0088 — Notes move within their bundle in one commit, with a preview; bundles are renamed and deleted by admins

## Status

Accepted and decided by the user, 2026-12-14; point 7 changed for the own
area by [ADR 0124](0124-my-area-is-chosen-among-the-bundles-and-deleted-by-its-person.md), point 9 changed by
[ADR 0101](0101-explorer-shows-bundles-folders-and-notes-in-a-navigation-drawer.md),
point 8 superseded by [ADR 0112](0112-the-audit-log-records-no-searches-and-nothing-git-already-holds.md). Design:
[`entwurf/ordner-verwalten.md`](../graveyard/entwurf/ordner-verwalten.md).

## Context

The category «Settings → Bundles» listed every bundle and folder with its
full path, offered «+ folder» to admins only and showed the inbox. Nobody
could restructure a bundle: there was no way to rename, merge or dissolve a
folder, and a new ordinary folder came about only with a note filed into it
— the dialog for it wrote nothing. `file_note` could move any note, but one
at a time, one commit each, with no preview and no way back.

A folder without a file does not exist in git. Edges name their target by
the bundle's id (`bnd_…:sec-…`); links within a bundle start at its root
(`/folder/note.md#sec-…`); links into another bundle name its id.

### Out of Scope

- Moving notes between bundles in one go: it changes who may read them;
  `supersede_note`, one note at a time, stays the way.
- Renaming a note's file.
- Deleting a bundle that holds notes.
- Empty ordinary folders (a marker file).

## Decision

1. **`move_notes`** (people only) moves notes to other folders of the SAME
   bundle: a list of pairs file → file, the file name kept. All or nothing
   (ADR 0026), one commit. A folder that does not exist yet comes about
   (names after ADR 0063); a folder left without a file no longer exists.
   Links within the bundle to a moved note get its new address in the same
   commit; edges stay as they are. Not into or out of an inbox (that is
   filing, `file_note`). The role `maintainer` in that bundle, checked by
   the tool for every note.
2. **A preview** (`dry_run`) writes nothing and says what the move would
   do: the notes, the other notes whose links change, the sections that
   must be confirmed again, the folders left empty, and per note what
   would refuse it. The editor shows it before every move.
3. **Undo:** the answer carries each moved note's new fingerprint; moving
   back with them is refused once a note changed since (ADR 0019).
4. **Renaming, merging and dissolving a folder, and creating a subfolder
   by moving, are this one move** with targets the editor works out. A
   subfolder also comes about with a first note: created in the bundle's
   inbox (ADR 0013) and filed into the new folder by the same person.
5. **«Last changed» is not stamped by a move.** A section whose text the
   move does not change keeps its `last_change`; only a section whose link
   was rewritten gets a new one.
6. **`rename_bundle_folder`** (admins) gives a bundle, or a folder outside
   every bundle that holds bundles, a new path in one commit. Each bundle
   keeps its id. Notes waiting in an inbox that propose a place under the
   old path get the new one; the paths the policy of edge suggestions
   carries for reading follow. Refused for the general inbox and the
   personal areas (their places taflux sets), into a bundle, onto a path
   that exists, and where the tree would get a bundle inside another.
7. **`delete_bundle`** (admins) deletes a bundle that holds nothing but its
   manifest and derived files, in one commit, and takes it out of the lists
   of the policy of edge suggestions in the same commit (a policy naming an
   unknown id is refused as a whole, ADR 0087, point 6).
8. **The audit log** gets a line per move (bundle and count, no paths), per
   renamed bundle and per deleted bundle.
9. **The editor:** a collapsible tree with a filter, one menu «…» per row
   showing only what the person may do there, the inbox and the folders of
   inboxes not shown; ticking notes and «Move to…» with a new folder in the
   chooser; no drag and drop.

## Considered Options

- **Many `file_note` calls:** one commit per note, and a failure halfway
  leaves a folder half moved. Rejected.
- **Separate tools for renaming, merging and dissolving:** four sets of
  rules and checks for one act. Rejected.
- **Empty folders with a marker file:** changes the rules of the bundle
  tree, and each marker is a file without knowledge. Rejected.
- **Renaming a file on a name clash when merging (`note-2.md`):** a name
  nobody chose, found by nobody later. Rejected: the whole move is refused
  and the clash named.
- **Drag and drop:** easily dropped in the wrong place, hard with the
  keyboard. Rejected.
- **Moving between bundles in the same tool:** the reader groups change;
  that needs the warnings of `supersede_note`. Rejected.

## Consequences

- A move is worked out in memory first (`OverlayFs`), so a refused move and
  a preview leave the working tree untouched.
- `file_note` still stamps every section of a filed note as changed by the
  person filing it; for a note out of an inbox that is usually true.
- The editor reads a folder's notes only when it is opened (`list_notes`
  with `prefix`).

## References

- Code: `packages/mcp-server/src/operations/move-notes.ts`,
  `operations/bundle-folders.ts`, `operations/overlay-fs.ts`,
  `tools/folders.ts`; `packages/editor/src/panels/BundleTree.tsx`,
  `lib/folder-tree.ts`.
- Tests: `packages/mcp-server/test/folders.test.ts`,
  `packages/editor/test/folder-tree.test.tsx`, `test/m4-panels.test.tsx`.
- ADR 0013, ADR 0014, ADR 0019, ADR 0026, ADR 0063, ADR 0078, ADR 0087.
