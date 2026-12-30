---
type: User Flow
title: "Manage the vocabulary"
description: "How types, tags and kinds of edges are proposed, added, renamed, merged and removed."
tags: [ux, vocabulary]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T06:24:00Z" }
x-doc-code:
  - packages/editor/src/panels/VocabularyPanel.tsx
  - packages/editor/src/panels/AxesPanel.tsx
  - packages/editor/src/panels/SettingsModal.tsx
  - packages/mcp-server/src/operations/vocabulary.ts
  - packages/mcp-server/src/operations/review-intervals.ts
  - packages/mcp-server/src/tools/overview.ts
  - packages/knowledge-store/src/vocabulary.ts
  - packages/knowledge-store/src/vocab-proposal.ts
---

# Manage the vocabulary

**Goal:** Everybody uses the same word for the same thing. The words are in the
[vocabulary](../../glossary/vocabulary.md): types, tags and kinds of edges.

**Requirement:** The person is an administrator. Everyone can read the vocabulary, but only administrators change
it, because every change applies to the whole knowledge base.

It is in «Settings» → «Types» or «Relations». Three buttons switch between types, tags and relations. The
number beside a term says how often it is used.

## A new term is needed

| Who notices it | What happens |
| --- | --- |
| **An agent** | It checks the word with taflux. taflux names the term it already belongs to, or similar ones. If none fits, the agent asks its person. taflux stores nothing, and there is no list of proposals. |
| **A person without the role** | She asks an administrator. |
| **An administrator, while reading a note** | She enters the new type at the section and chooses «Curate … and use it». The type is added and set in one step. |

## Add a term

1. The administrator chooses «+ new …».
2. She enters the term and, if possible, one line about its meaning.
3. For a relation, she also enters the **reverse name**: how the edge is called from the other section, for
   example «superseded by» for «supersedes». If it reads the same from both sides, she enters the same word.
4. She chooses «Add …».

taflux refuses a term that already exists or is a synonym of another one. Upper and lower case make no
difference.

## Change a term

| Action | When | What happens |
| --- | --- | --- |
| **describe…** | The meaning is unclear. | Only the description changes. |
| **rename…** | The word is wrong, for example misspelt. | Every note that uses it is rewritten. The old word is gone. |
| **merge into…** | Two words mean the same. | Every note that uses the first word gets the second one. The first word stays as a synonym, so it is still understood. |
| **remove** | Nobody needs the term. | It is removed. If it is still in use, nothing happens, and taflux shows where. |
| **×** at a synonym | The word should no longer be understood. | The synonym is removed. |

Before renaming and merging, «Show what changes» lists every place. Nothing is written before the
administrator agrees. Texts and confirmations stay as they are.

## Terms that taflux needs

Some kinds of edges have a fixed meaning for taflux, for example the one for a contradiction. They can be
renamed, but not removed or merged into another one. Otherwise nobody could resolve a contradiction any more. See
[Edge](../../glossary/edge.md).

## What the editor cannot do here

| Wanted | Where |
| --- | --- |
| how often sections of a type are reviewed | «Settings» → «Review cadence» |
| default bindingness of a type | by hand in `schema/vocabulary.md`, key `default_tier` |
| highest maintenance level of a type | by hand, key `curation_cap` |
| fixed meaning of a relation | by hand, key `role` |
| a synonym that was never a term of its own | by hand, key `synonyms` |

A type that was added in the editor has no default bindingness and no review interval yet. A change by hand takes
effect once it is committed.

## Decisions

- [ADR 0034](../../../adr/0034-vokabular-wirkt-nur-auf-die-metadaten-kopie.md): what a change of the vocabulary triggers
- [ADR 0044](../../../adr/0044-jede-relation-hat-eine-gegenrichtung.md): the reverse name of a relation
- [ADR 0081](../../../adr/0081-review-interval-of-a-type-set-by-an-admin.md): review intervals
- [ADR 0086](../../../adr/0086-between-two-local-bundles-only-related-and-terms-with-a-role-are-protected.md): protected terms

## See also

- [Vocabulary](../../glossary/vocabulary.md)
- [Settings in the knowledge base](../../interfaces/settings-files.md)
- [Permissions](../../crosscutting/permissions.md)
- [Review cycle](../../runtime/review-cycle.md)
- [Import existing documents](../../guides/import-existing-documents.md): add types and tags first
- [Manage bundles](manage-bundles.md)
