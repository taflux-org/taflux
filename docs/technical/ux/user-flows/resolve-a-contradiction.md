---
type: User Flow
title: "Resolve a contradiction"
description: "How a person decides which of two sections applies when they contradict each other."
tags: [ux, edges, contradiction]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T23:00:00Z" }
x-doc-code:
  - packages/editor/src/panels/EdgeForms.tsx
  - packages/editor/src/panels/RelationsPanel.tsx
  - packages/editor/src/panels/ContradictionsPanel.tsx
  - packages/editor/src/panels/ExceptionForms.tsx
  - packages/mcp-server/src/operations/contradictions.ts
  - packages/mcp-server/src/operations/exceptions.ts
---

# Resolve a contradiction

**Goal:** Two sections say different things. A person decides what applies, so that both
people and agents get one answer.

**Requirement:** The person may read both sections and has the roles maintainer and
confirmer in both bundles.

![The person must be allowed to read the other section and have both roles in both bundles; otherwise she sees whom to ask; after resolving, both sections can be confirmed](../../diagrams/svg/resolve-a-contradiction.svg)

## Steps

1. **See it.** The section has a warning and names the other section. «Confirm» is replaced
   by «Resolve…».
2. **Read both sections.** taflux cannot decide which one is right.
3. **Choose what holds:**

   | Decision | Effect |
   | --- | --- |
   | One section is an exception to the other | The exception applies where it is meant to, the rule everywhere else. |
   | One section stands, the other is superseded | The other one no longer applies. A link leads to the new one. |
   | Both hold, each in its own area | Neither takes precedence. This is possible only for rules that apply only in their own bundle. |
   | There is no contradiction | The edge was wrong and is removed. |

4. **Write down the reason,** for example who decided. This is optional.
5. **Confirm.** Resolving does not confirm the sections, but now it is possible.

## When a person cannot resolve it

| Situation | What she sees |
| --- | --- |
| She lacks a role in one of the bundles. | which role is missing, and which groups have it |
| She may not read the other section. | that a contradiction exists, and which administrators can help; no title and no bundle |
| Her section should be an exception to a rule in another bundle. | «Request an exception…»: whoever may confirm the rule decides |

If the bundle of the rule uses the four-eyes principle, an exception can only be requested.

If the text of an approved exception or of its rule changes later, the approval lapses and
the rule applies again.

## Decisions

- [ADR 0018](../../../adr/0018-kante-verfeinert-ausnahme-nur-aus-widerspruch.md): an exception only comes from a contradiction
- [ADR 0036](../../../adr/0036-widersprueche-ueber-bundle-grenzen.md): contradictions between bundles
- [ADR 0037](../../../adr/0037-verborgene-widersprueche-sichtbar-machen.md): hidden contradictions
- [ADR 0047](../../../adr/0047-ausnahme-ueber-bundle-grenzen-antrag-und-genehmigung.md): request and approve an exception
- [ADR 0050](../../../adr/0050-ausnahme-durch-aufloesen-bei-vier-augen-nur-antrag.md): exceptions and the four-eyes principle

## See also

- [Confirm a section](confirm-a-section.md)
- [Suggester](../../building-blocks/suggester.md): a model can point out contradictions
- [Edge](../../glossary/edge.md)
- [Request an exception](request-an-exception.md)
- [Connect sections](connect-sections.md)
- [Contradiction](../../glossary/contradiction.md)
