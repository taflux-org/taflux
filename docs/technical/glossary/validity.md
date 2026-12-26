---
type: Term
title: "Validity"
description: "Whether a section still applies: current, superseded or retired."
tags: [glossary, validity]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T06:37:00Z" }
x-doc-code:
  - packages/knowledge-store/src/types.ts
  - packages/knowledge-store/src/guards.ts
  - packages/knowledge-store/src/transitions.ts
  - packages/editor/src/panels/AxesPanel.tsx
---

# Validity

The validity says whether a [section](section.md) still applies. The search of the agents finds only current sections.

**Example:** «Maximum length» from 2019 was replaced by a new version. The old section is superseded and points to the new one.
Whoever opens it sees that it no longer applies.

| | |
| --- | --- |
| German | Gültigkeit |
| In the code | `validity`, `superseded_by` |
| Needs | the role maintainer to change it; an agent cannot |

| Value | Meaning |
| --- | --- |
| current | applies |
| superseded | a newer section applies; it must be named |
| retired | no longer applies, and nothing takes its place |

A section becomes superseded when a contradiction is resolved in this way, or when a note is copied to another place. A person
can also change the value at the section. If she chooses «superseded» there, the editor takes the first other section
of the same note as the newer one and does not ask. To name another section, she
[resolves a contradiction](../ux/user-flows/resolve-a-contradiction.md) between the two.

## Not to be confused with

- **[Confirmation](confirmation.md):** whether a person vouches for the text. A current section can be unconfirmed.
- **`status`** in the header of a note: a value of the file format for the whole file.

## Decisions

- [ADR 0068](../../adr/0068-okf-header-einzige-wahrheit.md): one line per section in the header of the note

## See also

- [Section](section.md)
- [Contradiction](contradiction.md)
- [Move a note](../ux/user-flows/move-a-note.md)
