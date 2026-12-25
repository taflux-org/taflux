---
type: User Flow
title: "Find knowledge"
description: "How a person finds a section in the editor and sees whether she can rely on it."
tags: [ux, search]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T23:00:00Z" }
x-doc-code:
  - packages/editor/src/panels/SearchField.tsx
  - packages/editor/src/panels/ResultList.tsx
  - packages/editor/src/shell/ResultsPage.tsx
  - packages/editor/src/lib/query.ts
  - packages/mcp-server/src/operations/find-sections.ts
---

# Find knowledge

**Goal:** A person finds the section that answers her question, and sees whether it still
applies and who confirmed it.

**Requirement:** The person may read the bundle. Otherwise the section does not appear, and
nothing tells her that it exists.

## Steps

1. **Choose a view.** «All notes» searches everything. «Current notes» leaves out what is not
   confirmed or no longer applies.
2. **Type.** While typing, the search panel shows first hits. Enter opens the list.
3. **Read the list.** It has two parts: «Word search» finds the words, «Search by meaning»
   also finds sections that use other words. A section whose text contradicts another one has
   a warning.
4. **Narrow down, if there are too many hits.** A folder or a filter such as
   `classification:internal` limits the list.
5. **Open the section.** The note opens at this section. Its state, its edges and the person
   who confirmed it are shown there.

There is also a way without a search: the explorer shows bundles, folders and notes.

## What the list tells

| Sign | Meaning |
| --- | --- |
| Contradiction | Another section says something different, and nobody has decided yet. |
| Superseded | A newer section applies. A link leads to it. |
| Exception | The section applies instead of a general rule. |
| Not confirmed | Nobody has vouched for the current text. |

## When nothing is found

- The editor offers to search in all notes if the view was too narrow.
- If the model server does not answer, the list shows the word search only and says so.
- A text that was just saved may be missing for a moment. The list says so, too.

## Decisions

- [ADR 0040](../../../adr/0040-suche-nach-bedeutung-im-editor.md): search by meaning in the editor
- [ADR 0105](../../../adr/0105-views-below-the-field-one-search-panel-and-a-list-in-three-steps.md): the list in three steps

## See also

- [One search, step by step](../../runtime/search.md): the search by an agent
- [Information architecture](../information-architecture.md)
