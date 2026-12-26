---
type: Term
title: "Section"
description: "The smallest unit of knowledge in taflux: a heading with its text, reviewed on its own."
tags: [glossary, section]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T08:00:00Z" }
x-doc-code:
  - packages/knowledge-store/src/types.ts
  - packages/knowledge-store/src/ids.ts
  - packages/knowledge-store/src/markdown.ts
---

# Section

A section is a heading in a note with the text below it, up to the next heading. It is the
smallest unit taflux works with: a search returns sections, and people confirm sections, not
files.

**Example:** The note «Escape routes» has the sections «Maximum length» and «In the basement». The
first one is confirmed. The second one was changed yesterday and waits for a review.

| | |
| --- | --- |
| German | Abschnitt |
| In the code | `section`, IDs such as `sec-b1e8` |

## What a section has of its own

[Classification](classification.md), [confirmation](confirmation.md), [bindingness](bindingness.md), [maintenance](maintenance.md), [edges](edge.md) and sources belong to the section
and not to the file. If someone changes one section, the others stay confirmed.

The ID stays the same when the heading changes or the note moves. It is unique in the whole
knowledge base.

## Decisions

- [ADR 0068](../../adr/0068-okf-header-einzige-wahrheit.md): one line per section in the header of the note
- [ADR 0099](../../adr/0099-section-ids-start-with-four-hex-digits-and-are-checked-against-the-whole-base.md): the IDs

## See also

- [Note format](../interfaces/note-format.md)
- [Confirmation](confirmation.md)
- [Maintenance](maintenance.md)
- [Validity](validity.md)
