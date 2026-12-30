# ADR 0124 — «My area» is chosen among the bundles and deleted by the person it belongs to

## Status

Accepted and decided by the user, 2026-12-29. Changes point 8 of
[ADR 0078](0078-my-area-a-bundle-read-by-one-person.md) (how the editor offers
the area) and point 7 of
[ADR 0088](0088-notes-move-within-a-bundle-bundles-renamed-and-deleted-by-admins.md)
(who deletes a bundle, and only an empty one), for the own area only.

## Context

«My area» is a bundle that only one person reads. In the window «New note», a
button «Create my area…» stood below the choice of bundle. Whoever had already
chosen a bundle, for example `administration`, read it as «my area **in**
`administration`» and expected private notes there. The button also opened a
second pair of «Create» and «Cancel» inside the window.

Nobody but an admin could delete an area, and only an empty one. taflux deletes
sections, but no whole note. Whoever wanted to get rid of private drafts
would first have had to move them into a bundle that others read.

### Out of Scope

- Private notes inside a bundle that others read are not part of this decision.
- Deleting a single note is not part of this decision.
- What an admin may do with the area of another person is not changed.
- The protection of the area is not changed: whoever may clone the repository
  can read it.

## Decision

1. **«My area – only for you» is the first entry in the list of bundles** of
   the window «New note», also before the area exists. The button is gone.
2. **Choosing it writes nothing, and one line says who can read there:** in
   taflux only the person, and whoever looks after taflux technically. The line
   stands there every time, also when the area exists, and uses no words from
   git: the people who write notes need not know it. The area is made
   when the person creates her note, by `create_my_area` just before the note.
   If the note is refused, the area stays and is chosen.
3. **The person deletes her own area herself, with every note in it,** the
   inbox of the area included. The new tool `delete_my_area` needs no admin
   role and names no bundle: the server takes the area of the person who asks.
   Only people may use it, no agent. It is one commit.
4. **She confirms a number.** The editor shows how many notes go, says that older
   versions keep them, and sends the number along. If the area holds another number by then, for example because
   an agent has written a note, nothing is deleted.
5. **References from outside prevent it.** If a section outside the area points
   to a note in it (by an edge, a link, or as its successor), nothing is
   deleted. The answer names the places she may read and only counts the others.
6. **Nothing is deleted that git does not hold.** If a file in the folder of the
   area was never committed, taflux refuses, because no history could bring it
   back.
7. **In the settings,** «Bundles and roles» has a menu at the own area for
   everyone, with «Delete». «Rename…» is not offered there, because the server
   always refuses it.

## Considered Options

- **Keep the button, but hide it once a bundle is chosen.** Less work.
  Rejected: it still does not say that the area is a bundle beside the others.
- **A box that explains the area** (what it is, not protected, how to share, where
  to delete). Rejected: the window had to be scrolled, and sharing and deleting
  explain themselves where one does them.
- **No warning at all.** Rejected: «only for you» would promise more than taflux
  keeps, and the technical documentation is not read before writing.
- **The warning behind «More about this».** Rejected: whoever does not open it
  would not know the one thing that matters before writing.
- **The person deletes her area only when it is empty.** Rejected: she would
  still have to move private drafts to where others read them.
- **Remove the references from outside as well.** Rejected: this would change
  notes of others, and end confirmations there.
- **`delete_bundle` with an exception for the own area.** Rejected: an admin's
  tool for empty bundles would then also delete notes, depending on who asks.

## Consequences

- In the window «New note», the text field takes less height in a low window, so
  that «Create» stays in sight. This holds for every bundle.
- An area is no longer made without a first note in the editor.
- The text of the deleted notes stays in the git history.
- After deleting, the person can make a new, empty area. It has another id.
- If a note was moved out of the area as a copy with a successor, the copy
  points back to the old note. This edge has to be removed before the area can
  be deleted.

## References

- Code: `packages/mcp-server/src/operations/bundle-folders.ts`
  (`deleteMyAreaOp`), `packages/editor/src/panels/BundlePicker.tsx`,
  `NewNote.tsx`, `MyArea.tsx`, `BundleTable.tsx`
- Tests: `packages/mcp-server/test/my-area.test.ts`,
  `packages/editor/test/my-area.test.tsx`
