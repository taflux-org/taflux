---
type: Term
title: "Classification"
description: "How confidential a section is, in four levels."
tags: [glossary, classification, confidentiality]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T08:00:00Z" }
x-doc-code:
  - packages/knowledge-store/src/classification.ts
  - packages/knowledge-store/src/trust-spaces.ts
  - packages/knowledge-store/src/transitions.ts
---

# Classification

The classification says how confidential a [section](section.md) is. It decides which models may see it.

| | |
| --- | --- |
| German | Klassifizierung |
| In the code | `classification` |
| Applies to | each section; a file has the highest level of its sections |

| Level | Example |
| --- | --- |
| `public` | an article for the website |
| `internal` | how to order office supplies |
| `confidential` | an offer to a customer |
| `secret` | a planned takeover |

A new section gets the level of the section next to it, or `internal`. A person must confirm the
level before a filtering [trust space](trust-space.md) admits the section.

An agent can never lower a level.

## Decisions

- [ADR 0003](../../adr/0003-suchindex-in-postgres-je-raum-eine-datenbank.md): one database per trust space

## See also

- [Confidentiality](../crosscutting/confidentiality.md)
- [Trust space](trust-space.md)
