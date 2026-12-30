---
type: Term
title: "Bundle"
description: "A folder of notes with its own rights and rules."
tags: [glossary, bundle, permissions]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T08:00:00Z" }
x-doc-code:
  - packages/knowledge-store/src/bundles.ts
  - packages/mcp-server/src/bundle-registry.ts
---

# Bundle

A bundle is a folder with notes and a file `.taflux.yaml`. It is the unit for rights: this file
says who may read, change and confirm everything in it.

**Example:** `brandschutz` is a bundle for the fire safety rules. Everyone reads it, and the safety
team changes it.

| | |
| --- | --- |
| German | Bundle |
| In the code | `bundle`, IDs such as `bnd_7f3a91` |
| Defined in | `.taflux.yaml` in the folder |

## Good to know

- Bundles stand next to each other. A bundle never inherits rights from another one.
- A bundle can contain any number of folders. They only create order and have no rights of their
  own.
- Rules can hold only in their bundle or also beyond it (`scope`). For example, a rule of one
  project then does not contradict the rule of the company.
- «My area» is a bundle that only one person can read.

## Decisions

- [ADR 0014](../../adr/0014-rollen-je-bundle.md): roles per bundle
- [ADR 0017](../../adr/0017-keine-includes-kanten-ueber-bundle-grenzen.md): bundles do not contain each other
- [ADR 0049](../../adr/0049-projektregel-blockiert-keine-firmenregel-geltung-nur-am-bundle.md): where the rules of a bundle hold

## See also

- [Reader groups](reader-groups.md)
- [Settings in the knowledge base](../interfaces/settings-files.md)
- [Permissions](../crosscutting/permissions.md)
- [My area](my-area.md)
- [Manage bundles](../ux/user-flows/manage-bundles.md)
