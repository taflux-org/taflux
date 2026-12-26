---
type: User Flow
title: "Move a note"
description: "How a note gets into another folder or another bundle, and what happens to the references to it."
tags: [ux, notes, folders]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T06:37:00Z" }
x-doc-code:
  - packages/editor/src/panels/MoveNote.tsx
  - packages/editor/src/panels/FolderForms.tsx
  - packages/editor/src/panels/Explorer.tsx
  - packages/mcp-server/src/operations/inbox.ts
  - packages/mcp-server/src/operations/move-notes.ts
  - packages/mcp-server/src/operations/supersede-note.ts
---

# Move a note

**Goal:** A note is where people look for it, and everything that refers to it still works.

**Requirement:** The role maintainer, in both bundles if the note goes to another one. Agents cannot move notes.

![taflux moves the note if all references can follow; otherwise it offers a copy, and the old note either points to it or becomes a placeholder](../../diagrams/svg/move-a-note.svg)

## Move one note

1. The person opens the note and chooses the symbol «Move…».
2. She chooses the destination. The list says who can read each bundle. She can also type a folder that does not exist
   yet.
3. She chooses «Move».

The note keeps its file name, and its sections keep their IDs and confirmations. Links and edges in other notes get the
new address in the same commit.

**If the destination is in another bundle, other people can read the note afterwards.** The
[reader groups](../../glossary/reader-groups.md) of the destination apply from then on. The old text stays in the Git history.

«Back into the inbox» puts a note that was filed by mistake back into the [inbox](../../glossary/inbox.md) of its bundle.

## Move several notes or a folder

This works in the explorer and only **within one bundle**, so nobody gains or loses access.

| Wanted | In the menu of the folder |
| --- | --- |
| move some notes | «Select notes», then «Move to…» |
| rename a folder | «Rename…» |
| put everything into another folder | «Merge into…» |
| move everything one level up | «Dissolve» |
| create a folder | «New subfolder…», with existing notes or a first new one |

Before anything happens, a preview shows which notes move and in which other notes links change. Either all notes move,
or none. «Undo» moves them back, as long as nobody has changed them.

A folder exists only as long as it contains a note.

## If a reference cannot follow

taflux refuses the move in two cases:

- A note that refers to this one is read by people who may not read the destination. The new address would tell them
  where the note went.
- A reference is in a note the person may not change.

The editor then offers to **supersede** the note. taflux creates a copy at the destination. What happens to the old note
depends on who can read the destination:

| Destination | The old note |
| --- | --- |
| Everyone who read the old note can read the new one. | stays, marked as superseded, and points to the copy |
| Some of them cannot read it. | becomes a placeholder: no title, no text, no hint where the content went |

Before she decides, the editor shows which of the two happens, how many references follow, and the text.

**The copy is unconfirmed,** and its sections have new IDs. A confirmation belongs to one text in one place. With «Supersede and
confirm», the person confirms every section of the copy that she sees. She needs the role confirmer at the destination.

> [!CAUTION]
> A placeholder hides the text in taflux, but not in Git. Whoever can read the history of the repository can still
> read it.

## When moving is not possible

| Situation | What to do |
| --- | --- |
| A note with this file name is already there. | Choose another folder. taflux never overwrites a note. |
| Someone has changed the note in the meantime. | Read it again, then move it. |
| The note contains text in quarantine and would have to be superseded. | [Release or discard](release-from-quarantine.md) the text first. |

## Decisions

- [ADR 0017](../../../adr/0017-keine-includes-kanten-ueber-bundle-grenzen.md): references between bundles
- [ADR 0063](../../../adr/0063-regel-fuer-neue-namen.md): the rule for new names
- [ADR 0088](../../../adr/0088-notes-move-within-a-bundle-bundles-renamed-and-deleted-by-admins.md): moving notes within a bundle

## See also

- [Write and file a note](write-and-file-a-note.md)
- [Manage bundles](manage-bundles.md)
- [Reader groups](../../glossary/reader-groups.md)
- [Validity](../../glossary/validity.md)
