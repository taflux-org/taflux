---
type: Term
title: "Quarantine"
description: "Text from outside that no agent can find until a person has decided about it."
tags: [glossary, quarantine, security]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T06:37:00Z" }
x-doc-code:
  - packages/knowledge-store/src/types.ts
  - packages/knowledge-store/src/lifecycle.ts
  - packages/mcp-server/src/operations/quarantine-list.ts
  - packages/mcp-server/src/quarantine-guard.ts
---

# Quarantine

A [section](section.md) is in quarantine if it came from a source nobody vouches for: from a cloud agent, from a program, or
because someone wrote it into a file outside taflux. It is in no search index, and every tool of an agent answers as if it
did not exist. People see it only in a list of its own, as plain text.

**Example:** A cloud agent writes a summary of a meeting. The text waits in quarantine. Laura reads it and releases it. From then
on, it is an ordinary section that nobody has confirmed yet.

| | |
| --- | --- |
| German | Quarantäne |
| In the code | `quarantine`, `free_section` |
| Needs | the role maintainer to release or discard a text |

If nobody decides, taflux deletes the section, by default after 14 days.

## Not to be confused with

- **[Inbox](inbox.md):** the folder in which new notes wait for their place. Agents with access to it find them already.
- **Unconfirmed:** nobody has vouched for the text yet, but agents with a trusted model find it.

## Decisions

- [ADR 0031](../../adr/0031-cloud-endpunkt-ohne-geschlossenen-bestand.md): what the cloud endpoint writes waits in quarantine
- [ADR 0128](../../adr/0128-for-an-agent-a-section-in-quarantine-does-not-exist.md): for an agent, it does not exist

## See also

- [Quarantine](../runtime/quarantine.md): how the text gets there
- [Release a text from quarantine](../ux/user-flows/release-from-quarantine.md)
- [Inbox](inbox.md)
