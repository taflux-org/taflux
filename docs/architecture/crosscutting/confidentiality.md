---
type: Concept
title: "Confidentiality"
description: "How taflux keeps closed knowledge away from models that must not see it, and where this protection ends."
tags: [crosscutting, confidentiality, classification, security]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T05:00:00Z" }
x-doc-code:
  - packages/knowledge-store/src/trust-spaces.ts
  - packages/knowledge-store/src/transitions.ts
  - packages/knowledge-store/src/classification.ts
  - packages/mcp-server/src/tool-registry.ts
  - packages/mcp-server/src/indexer/indexer.ts
  - SECURITY.md
---

# Confidentiality

taflux promises: **closed knowledge does not reach a model that must not see it.**
[Permissions](permissions.md) decide which *people* may read something. This page is about
*models*, because a cloud model passes everything it reads on to its provider.

## The idea: it is not there

taflux does not ask a model to keep a secret, and it does not filter an answer at the last
moment. What a [trust space](../glossary/trust-space.md) does not admit is **not in its
database**. An endpoint cannot deliver what it does not have, not even with a clever question
or with an error in the search.

In addition, tools that could bypass the database do not exist at such an endpoint, for
example `read_note`.

## Levels

Each section has a classification: `public`, `internal`, `confidential` or `secret`. The level
of a file is the highest level of its sections.

| Action | Person | Agent |
| --- | --- | --- |
| set the level of a new section | yes (maintainer) | only the same as or higher than the default |
| raise | yes (maintainer), at once | proposes it; the higher level applies immediately |
| lower | yes (maintainer) | **never**, not even as a proposal |
| confirm the level | yes: whoever sets a new level, or confirms the section | never |

The rule behind this: a mistake may make knowledge less visible, but never more visible.

## When a section reaches a filtering database

All of these conditions must be met:

1. The level is not higher than the trust space admits.
2. A person has confirmed the level, and no proposal for a higher one is open.
3. A person has confirmed exactly the current text.
4. The section is not in quarantine.

If one of them no longer applies, the index service removes the section with its next run,
normally within seconds.

**Example:** A maintainer changes one sentence in a confirmed section with the level
`internal`. The confirmation belonged to the old text. The section disappears from
`taflux_cloud` until someone confirms it again. Agents with a trusted model still find it,
marked as unconfirmed.

## If something is unclear

| Unclear | taflux assumes |
| --- | --- |
| a level is missing or unreadable | `secret` |
| an endpoint names an unknown trust space | the most closed one, for an endpoint with access to the knowledge base |
| a request cannot be classified | the most closed trust space |

## Left-out sections

If a cloud agent gets an incomplete answer, a person should know. But the hint itself reveals
something. The company decides how much, with `disclosure`:

| Value | The agent learns |
| --- | --- |
| `L0` | nothing |
| `L1` | that something was left out |
| `L2` (default) | also how many sections and why |

The content, the title and the place are never named. The number is an estimate. Where even
the existence of a document is a secret, for example in a law firm, `L0` is the right value.

## Who sees text apart from the agent

| Recipient | Which text | Setting |
| --- | --- | --- |
| Embedding model | **all sections** and every search query | in-house, or at a provider trusted with `secret` |
| Reranker | queries and hits | a provider needs `reranker: external` |
| Language model for edge suggestions | sections of every level, except in excluded bundles | a provider needs `llm: external` |
| Backup storage | everything, encrypted | `BACKUP_TARGET` |

### The embedding model reads everything

This is easily forgotten: the embedding model gets the complete knowledge base, also `secret`.
It must therefore be as trustworthy as the most closed trust space. The company has two
choices:

- **In-house:** no text leaves the company. This is the default in Docker Compose.
- **At a provider the company trusts with all its knowledge.** What counts is the contract and
  the operation, for example the location, whether texts are stored, and whether they are used
  for training. The provider must offer an interface compatible with OpenAI
  (`TAFLUX_EMBED_URL`).

For a provider, there is no ready configuration yet, and it has not been tested. taflux also
does not ask for consent here, unlike for the reranker and the language model: whoever sets the
address decides for the whole knowledge base.

All services must use the same embedding model. After a change, the index service computes all
vectors again.

## Where the protection ends

- **taflux does not know which model an app uses.** Whoever connects a cloud model to
  `taflux-local` has bypassed the protection. This must be prevented when setting up the app.
- **An agent can pass on text.** If it reads something at `taflux-local` and also has access
  to the internet, it can send it there. An agent with access to closed knowledge should have no
  way out.
- **The files are not encrypted.** Whoever has access to the server can read them.
- **People can classify wrongly.** taflux makes sure that a person decides, not that she
  decides correctly.

## Decisions

- [ADR 0003](../../adr/0003-suchindex-in-postgres-je-raum-eine-datenbank.md): one database per trust space
- [ADR 0031](../../adr/0031-cloud-endpunkt-ohne-geschlossenen-bestand.md): the cloud endpoint has no access to the closed knowledge base
- [ADR 0111](../../adr/0111-edge-suggestions-by-a-model-at-a-provider-only-for-the-whole-closed-trust-space.md): a language model at a provider

## See also

- [Trust space](../glossary/trust-space.md)
- [Permissions](permissions.md): which people may read a section
- [Index service](../building-blocks/index-service.md): fills the databases
- [Quarantine](../runtime/quarantine.md)
