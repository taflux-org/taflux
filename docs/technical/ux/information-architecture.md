---
type: Information Architecture
title: "Information architecture"
description: "The pages of the editor, the views on the knowledge, and how a person moves between them."
tags: [ux, editor, navigation]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T23:00:00Z" }
x-doc-code:
  - packages/editor/src/lib/route.ts
  - packages/editor/src/lib/query.ts
  - packages/editor/src/shell/StartPage.tsx
  - packages/editor/src/shell/ResultsPage.tsx
  - packages/editor/src/shell/DetailPage.tsx
  - packages/editor/src/shell/ViewBar.tsx
  - packages/editor/src/shell/Windows.tsx
  - packages/editor/src/panels/Explorer.tsx
  - packages/editor/src/lib/shortcuts.ts
  - packages/editor/src/lib/leave-guard.tsx
---

# Information architecture

The editor has few pages. Each page does one thing: find, choose or read.

![Start page, explorer, results, windows, note and quarantine entry, and how they lead to each other](../diagrams/svg/information-architecture.svg)

| Page | What it shows | Address |
| --- | --- | --- |
| **Start page** | search, views, what waits for the person, the bundles, recently confirmed sections | empty |
| **Results** | the list of hits; no note beside it | `#/list/` and the view |
| **Note** | one note with all its sections | `#/note/` and the section ID |
| **Quarantine entry** | one text from outside, as plain text | `#/quarantine` |

Three things open on top of a page:

- **The explorer** shows bundles, folders and notes as a tree. It slides in from the left.
  On a wide screen, it can stay open beside the results.
- **Windows** are for a task with an end: file the inbox, write a new note, decide about
  edges, change settings.
- **The search panel** opens below the search field and offers recent searches, filters and
  first hits.

## Views

A view limits what the search looks at. It answers the question «What do I want to do?»:

| View | Shows |
| --- | --- |
| All notes | everything the person may read |
| Current notes | only sections that apply and whose current text a person confirmed |
| To review | sections that wait for a review and that the person can settle, with the reason; on request also those for others |
| Quarantine | texts from outside that nobody has checked |
| My area | the person's own bundle, once she has created one |

## What waits on the start page

The start page has one line per stack: how many entries wait, why, and a button. Lines for
decisions only appear if there is something this person may decide. The inbox line is always
there, also with 0, so that a growing inbox is noticed.

## Rules for moving around

- **The way back always works.** Each search and each opened note is a step in the browser
  history.
- **Text is not lost.** If a section has unsaved changes, the editor asks before it leaves:
  save, discard, or keep editing.
- **The address contains no search text and no file name.** A search can be confidential,
  and browsers store addresses.
- **Folders are only a way to the text.** The bundle decides who may read a note.

## Keyboard

| Key | Effect |
| --- | --- |
| ⌘K or Ctrl+K | search |
| ⌘E or Ctrl+E | explorer |
| Alt+I | table of contents of a note |
| ↑ and ↓, Enter | choose an entry in the search panel |

Every person can change the keys for search and explorer.

## Decisions

- [ADR 0043](../../adr/0043-im-suchpanel-waehlt-nur-die-tastatur.md): only the keyboard selects in the search panel
- [ADR 0101](../../adr/0101-explorer-shows-bundles-folders-and-notes-in-a-navigation-drawer.md): the explorer
- [ADR 0105](../../adr/0105-views-below-the-field-one-search-panel-and-a-list-in-three-steps.md): views, search panel and list
- [ADR 0109](../../adr/0109-each-search-and-each-folder-found-is-a-step-in-the-browser-history.md): steps in the browser history

## See also

- [Editor](../building-blocks/editor.md): how it is built
- [Find knowledge](user-flows/find-knowledge.md)
- [Design system](design-system.md)
- [Personas](personas.md)
