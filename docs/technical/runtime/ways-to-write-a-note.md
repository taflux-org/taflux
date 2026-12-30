---
type: Runtime View
title: "Ways to write a note"
description: "Every way text gets into taflux, where it waits, and who may confirm it."
tags: [runtime, writing, review, quarantine]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T12:30:00Z" }
x-doc-code:
  - packages/mcp-server/src/operations/create-section.ts
  - packages/mcp-server/src/operations/write-section.ts
  - packages/mcp-server/src/operations/section-state.ts
  - packages/mcp-server/src/operations/import-note.ts
  - packages/mcp-server/src/operations/inbox.ts
  - packages/mcp-server/src/inbox/takeover.ts
  - packages/mcp-server/src/inbox/proposals.ts
  - packages/knowledge-store/src/guards.ts
---

# Ways to write a note

A note is a Markdown file. It consists of sections, and each section is
reviewed on its own. New text never counts as confirmed. Only a person confirms
a section, always in the editor.

![New text waits either as an unconfirmed section or in quarantine; a person confirms, releases or discards it](../diagrams/svg/ways-to-write.svg)

## Text by people and trusted agents

| Way | What happens |
| --- | --- |
| **A person writes a new note** | The note waits in the inbox of the chosen bundle until someone files it, that is, moves it to its folder. |
| **An agent drafts, a person confirms** | The agent creates the section at the local endpoint. A person reads it and confirms it unchanged. |
| **An agent drafts, a person edits and confirms** | The person corrects the draft and chooses «Save and confirm», or saves first and confirms later. |
| **A person changes an existing section** | The earlier confirmation no longer counts, because it belongs to the old text. The section must be confirmed again. |
| **An agent changes an existing section** | Allowed only if a person has opened the section for this: its maintenance (`curation` in the code) is not `human_only`. The editor shows the old text next to the new one. |
| **A person imports a Markdown file** | Each heading becomes a section. The note waits in an inbox, and nothing in it is confirmed. |

These sections are **unconfirmed**. Agents in the most closed
[trust space](../glossary/trust-space.md) find them already, marked as
unconfirmed. Agents with a cloud model do not find them.

Filing and confirming are independent. A section can be confirmed while its
note is still in the inbox.

## Text that waits in quarantine

| Way | What happens |
| --- | --- |
| **An agent writes at the cloud endpoint** | The note is stored in a separate inbox repository. Every 10 seconds (default), the editor endpoint copies new notes from there into quarantine. |
| **An agent proposes a change at the cloud endpoint** | The section itself stays as it is. In the editor, a person takes the proposal over or discards it. After taking it over, the section is unconfirmed. |
| **A program delivers a note** | A write-only endpoint puts it into quarantine directly. The program learns nothing about existing notes. |
| **Text is written outside taflux** | Someone added a section to the file directly, by hand or by a Git merge. The section has no id, so taflux does not deliver it. **Until this is resolved, nobody can change the note through taflux.** In the editor, a person can take the text into quarantine. |

Text in **quarantine** is in no index, so no agent finds it. A person has three
choices:

- **Release:** the section becomes an ordinary unconfirmed section.
- **Release and confirm:** the person also vouches for the text.
- **Discard:** the section is deleted.

Releasing and discarding need the role maintainer in the bundle. Confirming needs
the role confirmer. A proposal is only taken over or discarded.

If nobody decides in time, a daily run deletes the section. The default is 14
days; `schema/repo.md` can set another period.

## Two exceptions

- **«[My area](../glossary/my-area.md)».** This bundle is read by one person only. Her new notes are
  stored in their folder at once, without the inbox.
- **Four-eyes principle.** If a bundle uses it, the person who last changed a
  section cannot confirm it. «Save and confirm» is then not available.

## Decisions

- [ADR 0013](../../adr/0013-eingang-je-bundle.md): one inbox per bundle
- [ADR 0020](../../adr/0020-vier-augen-prinzip-zuletzt-geaendert-von.md): four-eyes principle
- [ADR 0031](../../adr/0031-cloud-endpunkt-ohne-geschlossenen-bestand.md): the cloud endpoint has no access to the closed knowledge base
- [ADR 0078](../../adr/0078-my-area-a-bundle-read-by-one-person.md): «My area»

## See also

- [The write path](write-path.md): what happens technically in each case
- [Confirm a section](../ux/user-flows/confirm-a-section.md)
- [mcp-server](../building-blocks/mcp-server.md)
- [Release a text from quarantine](../ux/user-flows/release-from-quarantine.md)
- [Write and file a note](../ux/user-flows/write-and-file-a-note.md)
- [Quarantine](quarantine.md): how text from outside is taken over
- [Maintenance](../glossary/maintenance.md)
- [My area](../glossary/my-area.md)
- [Import existing documents](../guides/import-existing-documents.md)
