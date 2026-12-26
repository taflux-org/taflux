---
type: Term
title: "Inbox"
description: "A folder in which new notes wait until a person files them."
tags: [glossary, inbox]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T08:00:00Z" }
x-doc-code:
  - packages/mcp-server/src/operations/inbox.ts
  - packages/mcp-server/src/inbox/takeover.ts
---

# Inbox

New notes first go into the inbox of their [bundle](bundle.md). They wait there until a person moves them to the
right folder. This is called **filing**.

**Example:** An agent writes down the result of a conversation. The note is in
`brandschutz/inbox/`. Laura files it in `brandschutz/escape-routes/`.

| | |
| --- | --- |
| German | Eingang; filing is «Einordnen» |
| In the code | `inbox`, `file_note` |
| Needs | the role maintainer to file a note |

## Not to be confused with

- **Quarantine:** text from an unknown source that no agent can find. A note in the inbox can be in
  quarantine, but most are not. See [Quarantine](../runtime/quarantine.md).
- **Inbox repository:** a Git repository of its own into which `taflux-cloud` writes.
- **Unconfirmed:** filing says nothing about whether the text is correct. A note can be filed and
  unconfirmed, or confirmed and still in the inbox.

In «My area», new notes do not go into an inbox.

## Decisions

- [ADR 0013](../../adr/0013-eingang-je-bundle.md): one inbox per bundle

## See also

- [Write and file a note](../ux/user-flows/write-and-file-a-note.md)
- [Quarantine](../runtime/quarantine.md)
- [Import existing documents](../guides/import-existing-documents.md)
- [Quarantine](quarantine.md) in the glossary
