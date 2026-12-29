---
type: User Flow
title: "Confirm a section"
description: "How a person checks a waiting section in the editor and takes responsibility for it."
tags: [ux, review, confirmation]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T12:30:00Z" }
x-doc-code:
  - packages/editor/src/panels/NotePanel.tsx
  - packages/editor/src/panels/ConfirmSection.tsx
  - packages/editor/src/shell/use-run.ts
  - packages/mcp-server/src/operations/section-state.ts
  - packages/mcp-server/src/operations/four-eyes.ts
  - packages/knowledge-store/src/lifecycle.ts
---

# Confirm a section

**Goal:** A person has read a section and vouches for it, so that others can
rely on it.

**Requirement:** The person has the role confirmer in the bundle. To correct the
text, she also needs the role maintainer.

![Read the section; resolve an open contradiction; correct the text if needed; with the four-eyes principle another person confirms](../../diagrams/svg/confirm-a-section.svg)

## Steps

1. **Open the review queue.** On the start page, the person chooses «Review» and
   opens a section. The queue holds what she can settle: sections she may confirm, and an agent's
   proposals where she may change. It says how many more wait for others.
2. **Read.** The section is shown within its note, together with its
   classification. For whoever may confirm, «Details» is open from the start. It shows what she
   vouches for: the classification, how binding the section is, its edges to other sections and an
   agent's proposals. Closing «Details» takes the button away as well.
3. **Resolve a contradiction, if there is one.** Two sections that contradict
   each other cannot be confirmed. Instead of «Confirm», the editor shows
   «Resolve…».
4. **Correct the text, if needed.** The person chooses «Edit» and then «Save»
   or «Save and confirm».
5. **Confirm.** The person chooses «Confirm and continue», and the next waiting
   section opens. Outside a review run, the button is called «Confirm».

## What the confirmation records

- **Who and when:** the signed-in person and the time. The server
  sets both.
- **Which text:** a hash (a short checksum) of the text. If the text changes
  later, the confirmation no longer counts. Only the title and the text that were on her screen are confirmed.
- **Which classification:** the level the person saw. The section can now
  appear in the cloud, if its [trust space](../../glossary/trust-space.md)
  admits this level.

## When confirming is not possible

| Situation | What the person sees |
| --- | --- |
| She lacks the role confirmer. | There is no button. The top of the note names who may confirm. |
| Somebody changed the title or the text after she opened the note. | The server refuses. The editor shows the new version, and she reads it first. |
| The four-eyes principle applies, and she changed the section last. | The server refuses; another person must confirm. |
| The section contradicts a section she may not read. | A note says so and names the groups of the administrators. It does not reveal the other section. |

There is no button that confirms several sections at once.

## Decisions

- [ADR 0014](../../../adr/0014-rollen-je-bundle.md): reading, changing and confirming are separate rights
- [ADR 0020](../../../adr/0020-vier-augen-prinzip-zuletzt-geaendert-von.md): four-eyes principle
- [ADR 0125](../../../adr/0125-to-review-holds-what-the-person-can-settle.md): what the review queue holds
- [ADR 0037](../../../adr/0037-verborgene-widersprueche-sichtbar-machen.md): contradictions with sections a person may not read

## See also

- [Ways to write a note](../../runtime/ways-to-write-a-note.md)
- [Editor](../../building-blocks/editor.md)
- [Goals](../../introduction/goals.md)
- [One person, several models](../usage-contexts/one-person-several-models.md)
- [Release a text from quarantine](release-from-quarantine.md)
- [Resolve a contradiction](resolve-a-contradiction.md)
- [Review cycle](../../runtime/review-cycle.md): why a confirmed section comes back
- [Confirmation](../../glossary/confirmation.md)
- [Import existing documents](../../guides/import-existing-documents.md): imported sections are not in the review queue
