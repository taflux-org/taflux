---
type: Term
title: "Edge"
description: "A connection between two sections that says how they relate to each other."
tags: [glossary, edge, contradiction]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T08:00:00Z" }
x-doc-code:
  - packages/knowledge-store/src/types.ts
  - packages/knowledge-store/src/vocabulary.ts
  - packages/mcp-server/src/operations/relation-guards.ts
---

# Edge

An edge connects two [sections](section.md) and says **how** they belong together. An ordinary link in a text
only says *that* they do.

**Example:** «In the basement» *refines* «Maximum length». Whoever finds the general rule also learns
that there is a more precise one.

| | |
| --- | --- |
| German | Kante |
| In the code | `edge`; the tools are called `…_relation` |
| Kinds defined in | `relations` in `schema/vocabulary.md` |

| Role of the edge | Effect |
| --- | --- |
| `contradiction` | Both sections cannot be confirmed until a person resolves it. |
| `exception` | The exception applies instead of the rule. It only arises when a contradiction is resolved, or when a [request](../ux/user-flows/request-an-exception.md) is approved. |
| `refinement` | Both apply; one is more precise. |
| `supersedes` | The other section is replaced. |
| `parallel` | Two [bundles](bundle.md) have different rules on purpose. |
| `related` | Only a hint, without an effect. |

An edge that an agent or the [suggester](../building-blocks/suggester.md) sets is a proposal until
a person accepts it. An edge is stored only once, at one of the two sections. A **remark** can
explain it in one line.

## Decisions

- [ADR 0044](../../adr/0044-jede-relation-hat-eine-gegenrichtung.md): a name for each direction
- [ADR 0048](../../adr/0048-kante-oeffnet-keinen-abschnitt-vorschlag-urteil-an-texte-gebunden.md): an edge is a proposal until a person decides

## See also

- [Resolve a contradiction](../ux/user-flows/resolve-a-contradiction.md)
- [Suggester](../building-blocks/suggester.md)
- [Settings in the knowledge base](../interfaces/settings-files.md)
- [Bindingness](bindingness.md)
- [Vocabulary](vocabulary.md)
- [Connect sections](../ux/user-flows/connect-sections.md)
- [Exception](exception.md)
- [Contradiction](contradiction.md)
