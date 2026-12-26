---
type: Term
title: "Reader groups"
description: "The groups whose members may find and read everything in a bundle."
tags: [glossary, permissions]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T08:00:00Z" }
x-doc-code:
  - packages/knowledge-store/src/bundles.ts
  - packages/retrieval/src/postgres-index.ts
---

# Reader groups

The reader groups of a [bundle](bundle.md) say which **people** may read it, themselves or through their
agents. They answer the question: who may know this?

**Example:** The bundle `personal` has the reader group `hr`. Someone outside this group does not
find anything from it and does not even see that the bundle exists.

| | |
| --- | --- |
| German | Lesergruppen; in older documents «Leserkreis» |
| In the code | `readers`, `readerGroups`, `readers_key` |
| Defined in | `readers` in `.taflux.yaml` |

## Not to be confused with

A **[trust space](trust-space.md)** decides which *model* may see a [section](section.md). Both apply at the same
time: an agent finds a section only if its person is in the reader groups and its trust space
admits the section.

## Effect on the database

All bundles with the same reader groups share one part of the search table. A search only reads
the parts for the groups of the person. Few different combinations of groups therefore make the
search faster.

## Decisions

- [ADR 0010](../../adr/0010-leserkreis-an-der-werkzeuggrenze.md): checked before every tool
- [ADR 0071](../../adr/0071-search-table-partitioned-by-reader-groups.md): the search table is divided by reader groups

## See also

- [Bundle](bundle.md)
- [Protection zone](protection-zone.md)
- [Permissions](../crosscutting/permissions.md)
- [My area](my-area.md)
- [Manage bundles](../ux/user-flows/manage-bundles.md)
- [Move a note](../ux/user-flows/move-a-note.md)
