---
type: Term
title: "Disclosure level"
description: "How much an agent learns about sections that were left out of an answer."
tags: [glossary, confidentiality, search]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T23:30:00Z" }
x-doc-code:
  - packages/knowledge-store/src/trust-spaces.ts
  - packages/mcp-server/src/delivery.ts
  - packages/mcp-server/src/operations/precedence.ts
---

# Disclosure level

The disclosure level says how much an agent learns about [sections](section.md) that would have matched its
query but that its [trust space](trust-space.md) does not admit.

| Level | The agent learns |
| --- | --- |
| `L0` | nothing: it always gets the same sentence |
| `L1` | that something may be missing |
| `L2` (default) | also how many sections and why: too confidential, or not confirmed yet |

| | |
| --- | --- |
| German | Offenlegungsstufe |
| In the code | `ModelDisclosure` |
| Defined in | `disclosure` in `schema/trust-spaces.md`, for each trust space |

**Example:** An agent with a cloud model finds three sections. Two more are secret. With `L2`, it learns that
two sections may be missing because of confidentiality. The person then knows that the agent with the trusted
model has the complete answer. If a section is only not confirmed yet, the answer says that instead: someone has to
[confirm](confirmation.md) it.

## Why the default is `L2`

Without a hint, an incomplete answer looks complete, and people act on it. `L1` leaves them guessing about
the reason. `L2` tells them what to do.

## What it costs

Whoever asks very many questions can conclude from the numbers which topics exist in the closed knowledge.
The content, the title and the place always stay hidden. taflux does not notice such a series of queries.

Choose `L0` where even the existence of something is secret, for example the name of a client in a law firm.

## Good to know

- An unreadable value counts as `L0`.
- The level cannot be set for a single [bundle](bundle.md). An answer comes from many bundles, and the hint is
  about what is *not* in it. For a part of the knowledge, use a trust space of its own.
- Bundles the person may not read are never mentioned, whatever the level. An exception in such a bundle counts at the
  rule, but the answer does not say where it is.
- **At a rule,** the agent also learns that it has an [exception](exception.md) or an open
  [contradiction](contradiction.md) that this endpoint does not have: with `L2` how many, with `L1` only that there may
  be something, with `L0` nothing. The index service never writes more than that into `taflux_cloud`.
- The hint is only in the answer to the agent. taflux [does not record it](../crosscutting/audit-log.md).
- «Not confirmed» means that the level of the section would do, but no person has confirmed the level or the text. If
  the level is too high as well, the reason is «confidentiality».

## Decisions

- [ADR 0114](../../adr/0114-the-cloud-agent-learns-that-a-rule-has-an-exception-it-cannot-see.md): the hint about a missing exception

## See also

- [Trust space](trust-space.md)
- [Exception](exception.md)
- [Contradiction](contradiction.md)
- [Confidentiality](../crosscutting/confidentiality.md)
- [Settings in the knowledge base](../interfaces/settings-files.md)
- [Connect an agent app safely](../guides/connect-an-agent-app.md)
- [Run the cloud endpoint on its own server](../guides/run-the-cloud-endpoint-on-its-own-server.md)
