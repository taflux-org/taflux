---
type: User Flow
title: "Release a text from quarantine"
description: "How a person decides about a text that came from outside and that no agent can find yet."
tags: [ux, quarantine]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T23:00:00Z" }
x-doc-code:
  - packages/editor/src/panels/QuarantinePanel.tsx
  - packages/knowledge-store/src/lifecycle.ts
  - packages/mcp-server/src/operations/quarantine-list.ts
  - packages/mcp-server/src/bin/expire-quarantine.ts
---

# Release a text from quarantine

**Goal:** A person decides whether a text from an unknown source may become part of the
knowledge base.

**Requirement:** The role maintainer to release or discard a text, the role confirmer to
confirm it.

## Steps

1. On the start page, the person chooses «Release» in the line of the quarantine.
2. She sees who delivered the text and when. The text is shown as plain text. Links cannot
   be clicked, because nobody vouches for the source. Above the buttons stands the
   [classification](../../glossary/classification.md). A red box warns if agents with a cloud model can
   receive the text after «Release and confirm». Up to which level that is, `schema/trust-spaces.md`
   says.
3. She decides:

   | Button | Effect |
   | --- | --- |
   | «Release» | The section waits for a review like any other new text. She does not vouch for it. |
   | «Release and confirm» | She has checked the content and the classification shown, and vouches for both. |
   | «Discard» | The section is deleted. The editor asks once more. |

If the text has changed since the list was loaded, «Release and confirm» is refused, and the editor loads it again.

«Release» is the highlighted button. Whoever clicks without thinking does not vouch for
anything.

## Proposals from the cloud

An agent at `taflux-cloud` can propose a change to an existing section. The entry then shows
today's text and the proposal. The person takes the proposal over or discards it. If the
section has changed since then, she cannot take it over any more.

## If nobody decides

A daily run deletes texts that have waited too long, by default after 14 days.

Releasing does not move a note. It stays in the inbox until someone
[files it](write-and-file-a-note.md).

## Decisions

- [ADR 0013](../../../adr/0013-eingang-je-bundle.md): one inbox per bundle
- [ADR 0031](../../../adr/0031-cloud-endpunkt-ohne-geschlossenen-bestand.md): what the cloud endpoint writes waits in quarantine

## See also

- [Ways to write a note](../../runtime/ways-to-write-a-note.md)
- [Confirm a section](confirm-a-section.md)
- [Quarantine](../../runtime/quarantine.md): what happens technically
- [Quarantine](../../glossary/quarantine.md) in the glossary
