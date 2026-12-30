---
type: Term
title: "Contradiction"
description: "Two sections that say different things, so that only a person can decide which one applies."
tags: [glossary, edge, contradiction]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T06:37:00Z" }
x-doc-code:
  - packages/knowledge-store/src/types.ts
  - packages/knowledge-store/src/confirmation.ts
  - packages/mcp-server/src/operations/contradictions.ts
  - packages/mcp-server/src/operations/precedence.ts
---

# Contradiction

Two [sections](section.md) contradict each other if they cannot both be right. In taflux, a contradiction is an
[edge](edge.md) that somebody has set or proposed. taflux does not decide which section is right.

**Example:** One section says «An escape route is at most 35 metres long», another one says «at most 40 metres».

| | |
| --- | --- |
| German | Widerspruch |
| In the code | `contradiction` as the role of an edge; `resolve_contradiction` |
| Needs | the roles maintainer and confirmer in both [bundles](bundle.md) to resolve it |

## What it does

While a contradiction is open, neither section can be confirmed. Agents still find both sections, with a hint that they
contradict each other. This already applies to a proposed contradiction that nobody has decided about.

If the endpoint of a cloud model has only one of the two sections, the agent learns that there is a contradiction, as far
as the [disclosure level](disclosure-level.md) allows. A contradiction that is only proposed is not mentioned there.

It counts only between two sections that are [current](validity.md).

## Between two bundles

A bundle can say that its rules hold only there (`scope: local`):

| The rules hold … | Effect |
| --- | --- |
| both beyond their bundle | Both sections are blocked. |
| one only in its bundle, the other beyond it | Only the section in the first bundle is blocked. |
| each only in its own bundle | This is not a contradiction. Both apply, each in its bundle. |

## Decisions

- [ADR 0036](../../adr/0036-widersprueche-ueber-bundle-grenzen.md): contradictions between bundles
- [ADR 0037](../../adr/0037-verborgene-widersprueche-sichtbar-machen.md): contradictions with a section someone may not read
- [ADR 0114](../../adr/0114-the-cloud-agent-learns-that-a-rule-has-an-exception-it-cannot-see.md): what the cloud agent learns

## See also

- [Resolve a contradiction](../ux/user-flows/resolve-a-contradiction.md)
- [Exception](exception.md)
- [Edge](edge.md)
- [Validity](validity.md)
- [Disclosure level](disclosure-level.md)
