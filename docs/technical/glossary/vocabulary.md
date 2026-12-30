---
type: Term
title: "Vocabulary"
description: "The list of words a company uses for types, tags and kinds of edges."
tags: [glossary, vocabulary]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T06:24:00Z" }
x-doc-code:
  - packages/knowledge-store/src/vocabulary.ts
  - packages/knowledge-store/src/types.ts
  - packages/mcp-server/src/operations/vocabulary.ts
---

# Vocabulary

The vocabulary is the list of words that notes may use for their type, their tags and the kinds of their
[edges](edge.md). The company chooses the words, in its own language. taflux refuses words that are not in the list.

**Example:** The vocabulary contains the type `guideline` with the synonym `leitfaden`. If someone writes
`leitfaden`, taflux stores `guideline`. A search for guidelines then finds all of them.

| | |
| --- | --- |
| German | Vokabular; a single word is a «Begriff» |
| In the code | `vocabulary`, `term` |
| Defined in | `schema/vocabulary.md` |
| Changed by | administrators |

| Part | What it is for |
| --- | --- |
| **Types** | what kind of text a [section](section.md) is; they can set its [bindingness](bindingness.md) and how often it is reviewed |
| **Tags** | what a note is about |
| **Relations** | how two sections belong together; each one has a name for both directions |

There is one vocabulary for the whole knowledge base, not one per [bundle](bundle.md).

A section whose type nobody has chosen yet has the placeholder `unknown_type`. It is not part of the
vocabulary.

## Decisions

- [ADR 0044](../../adr/0044-jede-relation-hat-eine-gegenrichtung.md): a name for each direction
- [ADR 0086](../../adr/0086-between-two-local-bundles-only-related-and-terms-with-a-role-are-protected.md): protected terms

## See also

- [Manage the vocabulary](../ux/user-flows/manage-the-vocabulary.md)
- [Settings in the knowledge base](../interfaces/settings-files.md)
- [Edge](edge.md)
- [Bindingness](bindingness.md)
- [Connect sections](../ux/user-flows/connect-sections.md)
