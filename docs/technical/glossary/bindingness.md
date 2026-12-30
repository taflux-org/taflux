---
type: Term
title: "Bindingness"
description: "How strictly a section applies: binding, recommended or informational."
tags: [glossary, bindingness]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T08:00:00Z" }
x-doc-code:
  - packages/knowledge-store/src/types.ts
  - packages/knowledge-store/src/precedence.ts
  - packages/knowledge-store/src/vocabulary.ts
---

# Bindingness

The bindingness says how strictly people have to follow a [section](section.md).

| | |
| --- | --- |
| German | Verbindlichkeit |
| In the code | `tier` |

| Value | Meaning | Example |
| --- | --- | --- |
| binding | must be followed | «An escape route is at most 35 metres long.» |
| recommended | should be followed; other ways are possible | «Use the checklist before every inspection.» |
| informational | only explains something | «How the smoke extraction works» |

A new section gets the value of its type in the vocabulary. An agent sees the bindingness with
every hit and can say in its answer whether something is a rule or only a tip.

taflux never decides a contradiction by the bindingness. If a binding section is involved, the
editor points this out, and a person decides.

## Decisions

- [ADR 0018](../../adr/0018-kante-verfeinert-ausnahme-nur-aus-widerspruch.md): how exceptions to a rule arise

## See also

- [Edge](edge.md)
- [Settings in the knowledge base](../interfaces/settings-files.md)
- [Vocabulary](vocabulary.md)
