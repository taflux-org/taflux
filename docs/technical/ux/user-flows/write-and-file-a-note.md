---
type: User Flow
title: "Write and file a note"
description: "How a new note is written, waits in the inbox and gets its place."
tags: [ux, writing, inbox]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T23:00:00Z" }
x-doc-code:
  - packages/editor/src/panels/NewNote.tsx
  - packages/editor/src/panels/InboxFiling.tsx
  - packages/editor/src/panels/MarkdownField.tsx
  - packages/editor/src/lib/leave-guard.tsx
  - packages/mcp-server/src/operations/inbox.ts
---

# Write and file a note

**Goal:** Someone writes down new knowledge without interrupting her work for long. Someone
else gives the note its place later, or she does it herself.

**Requirement:** Both need the role maintainer in the bundle.

## Write

1. On the start page, the person chooses «New note…».
2. She chooses the bundle and enters a heading and the text. A title and a folder are
   optional.
3. She chooses «Create». The note now waits in the inbox of this bundle.

«My area – only for you» stands first in the list of bundles. It is a bundle of its own beside the others. If the
person has none yet, it is created together with the note. A note she writes there is stored at once and does not
wait in an inbox.

**Good to know**

- A heading always starts a new section. If someone pastes text with a heading, the editor
  asks whether it should become a section or bold text.
- If someone else has saved the same section in the meantime, the editor shows both versions.
  Nothing is overwritten without a decision.

## File

1. On the start page, the person chooses «File» in the line of the inbox.
2. The window shows one note after the other, with a proposed destination. Next to each
   destination it says who can read the note there.
3. She accepts the proposal, chooses another folder, or skips the note.

Filing decides who can read the note. If the destination has other [reader groups](../../glossary/reader-groups.md) than the
inbox, the window says so.

## Afterwards

Filing does not confirm anything. The sections still wait for a
[confirmation](confirm-a-section.md). Agents at `taflux-local` find them already, marked as
unconfirmed.

## Decisions

- [ADR 0013](../../../adr/0013-eingang-je-bundle.md): one inbox per bundle
- [ADR 0019](../../../adr/0019-schreiben-im-team-direkt-auf-main.md): what happens if two people change the same section
- [ADR 0078](../../../adr/0078-my-area-a-bundle-read-by-one-person.md): «My area»
- [ADR 0124](../../../adr/0124-my-area-is-chosen-among-the-bundles-and-deleted-by-its-person.md): «My area» in the list of bundles

## See also

- [Ways to write a note](../../runtime/ways-to-write-a-note.md)
- [The write path](../../runtime/write-path.md)
- [Inbox](../../glossary/inbox.md)
- [Import existing documents](../../guides/import-existing-documents.md)
- [Move a note](move-a-note.md)
