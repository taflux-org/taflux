---
type: Term
title: "Exception"
description: "A section that applies instead of a rule in one certain case, approved by those responsible for the rule."
tags: [glossary, edge, exception]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T06:37:00Z" }
x-doc-code:
  - packages/knowledge-store/src/approval.ts
  - packages/knowledge-store/src/types.ts
  - packages/mcp-server/src/operations/exceptions.ts
---

# Exception

An exception is a [section](section.md) that applies instead of a rule in one certain case. An [edge](edge.md) connects
it with the rule. Everywhere else, the rule still applies.

**Example:** The rule says «Customer data is never stored on laptops». The exception says «On site in the tunnel, the plans
may be on an encrypted laptop». An agent that finds the exception learns that it takes precedence there.

| | |
| --- | --- |
| German | Ausnahme |
| In the code | `exception` as the role of an edge; `request_exception`, `decide_exception` |
| Needs | the role confirmer in the bundle of the rule |

## When it applies

taflux does not store whether an exception applies. It works it out with every reading:

| State | What applies |
| --- | --- |
| requested | the rule |
| approved | the exception |
| lapsed: one of the two texts has changed since the approval | the rule |
| rejected | the rule |

If an agent with a cloud model finds a rule whose exception its endpoint does not have, the answer says so, as far as the
[disclosure level](disclosure-level.md) allows. It never says which exception it is.

## Not to be confused with

A **refinement** says the same as the rule, only more precisely. Both apply, and nobody has to approve it.

## Decisions

- [ADR 0018](../../adr/0018-kante-verfeinert-ausnahme-nur-aus-widerspruch.md): refinement and exception
- [ADR 0047](../../adr/0047-ausnahme-ueber-bundle-grenzen-antrag-und-genehmigung.md): request and approval
- [ADR 0114](../../adr/0114-the-cloud-agent-learns-that-a-rule-has-an-exception-it-cannot-see.md): what the cloud agent learns

## See also

- [Request an exception](../ux/user-flows/request-an-exception.md)
- [Contradiction](contradiction.md)
- [Edge](edge.md)
- [Disclosure level](disclosure-level.md)
