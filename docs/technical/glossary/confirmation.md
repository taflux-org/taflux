---
type: Term
title: "Confirmation"
description: "A person vouches for exactly the current text of a section."
tags: [glossary, confirmation, review]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T08:00:00Z" }
x-doc-code:
  - packages/knowledge-store/src/derive.ts
  - packages/knowledge-store/src/lifecycle.ts
  - packages/knowledge-store/src/types.ts
---

# Confirmation

With a confirmation, a person says: this text is correct, and I vouch for it. Only people can
confirm, never agents.

**Example:** Laura confirms the [section](section.md) «Maximum length». On the next day, an agent changes a word.
The section is unconfirmed again, because Laura vouched for the old text.

| | |
| --- | --- |
| German | Bestätigung |
| In the code | `verified`, `confirm_section`; the result is called `trust` |
| Needs | the role confirmer |

## How taflux knows whether it still counts

taflux stores no word such as «confirmed». It stores who confirmed when, and a hash of the text.
With every reading, it compares this hash with the current text. So a confirmation can never
stand next to a text it does not belong to.

The person also confirms only what she has seen. When she opens a note, the server sends a checksum of the title and the text
of each section. The editor sends it back with the confirmation. If the section is different by then, nothing is confirmed.

| State | Meaning |
| --- | --- |
| confirmed | a person confirmed exactly this text |
| confirmed, other text | the text was changed afterwards |
| unconfirmed | nobody has confirmed it, or it was reopened for a new review |

If only the address of a link changes because a note was moved, the confirmation stays.

## Decisions

- [ADR 0068](../../adr/0068-okf-header-einzige-wahrheit.md): trust is calculated, not stored
- [ADR 0020](../../adr/0020-vier-augen-prinzip-zuletzt-geaendert-von.md): four-eyes principle

## See also

- [Confirm a section](../ux/user-flows/confirm-a-section.md)
- [Review cycle](../runtime/review-cycle.md)
- [Section](section.md)
