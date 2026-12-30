---
type: Context
title: "System context"
description: "Who and what taflux is connected to, and who opens each connection."
tags: [context, interfaces]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T21:30:00Z" }
x-doc-code:
  - compose.yaml
  - packages/mcp-server/src/http.ts
  - packages/mcp-server/src/tool-registry.ts
  - packages/mcp-server/src/bin/export-okf.ts
  - packages/mcp-server/src/suggester/llm.ts
---

# System context

taflux is a knowledge base for people and AI agents. The knowledge is stored as
Markdown files in a Git repository. An agent may write. Only a person may
confirm that a text is correct.

![taflux in the middle: people and agents use it, some programs only write, others only read; taflux uses an identity provider, model servers, a backup storage and writes exports](../diagrams/svg/system-context.svg)

## Who uses taflux

People use the editor in the browser. Agents and other programs connect through the
Model Context Protocol (MCP, a standard interface between AI apps and tools).

What an agent or a program may do does not depend on what it is. It depends on the
endpoint it is connected to. Two settings of the endpoint decide:

- **The profile:** read and write, only read, or only write.
- **The [trust space](../glossary/trust-space.md):** which sections the endpoint can
  find.

| The endpoint | Suits, for example |
| --- | --- |
| reads and writes, finds everything | an agent with a model the company trusts, in-house or at a provider |
| reads and writes, finds a filtered part | an agent with a cloud model such as Claude, if company policy allows it to search |
| only writes | the same agent, if company policy forbids it to read; a contact form that passes on messages |
| only reads | a customer portal that shows answers but never changes anything |

The same model can therefore be a reader and writer in one company and only a writer
in another. `compose.yaml` sets up `taflux-cloud` so that it only writes.

## On whose behalf

- **An agent** always acts on behalf of a person and never has more rights than that
  person.
- **A program that reads** also needs a person: a user of its own, with groups that
  read only the bundles it needs.
- **A program that only writes** needs no person. For this reason, everything it
  writes waits in quarantine: no search finds it until a person decides.

## What taflux uses

| Neighbor | Purpose |
| --- | --- |
| Identity provider (IdP) | Signs people in with OpenID Connect (OIDC) and names their groups. For one person alone, taflux also runs without it. |
| Model servers | Run in-house or at a provider. The embedding model turns texts and queries into vectors for the search by meaning. The reranker sorts the hits again; by default only for agents. A language model suggests edges (typed connections between sections); at a provider, it must be allowed to see everything. |
| Backup storage | Receives encrypted backups: a folder, and optionally S3 storage. |
| Other OKF readers | Read an export in the Open Knowledge Format (OKF). An export is a copy for in-house use. |

## One taflux or several

A trust space and a zone are two different things:

- **Trust spaces** lie within one taflux. They decide which model finds which section.
- **Protection zones** are several installations of taflux, for example one for the management and
  one for everyone else. Each has its own Git repository, its own databases and its own
  passwords.

This page shows one taflux, so one zone. The page [Protection zone](../glossary/protection-zone.md) shows two
and explains the difference.

## What taflux does not do

- taflux does not call the model an agent works with. The agent app calls the
  model, and the agent app connects to taflux.
- No taflux endpoint offers a tool for web search or for reading web pages.

## Decisions

- [ADR 0011](../../adr/0011-anmeldung-beim-idp-agent-im-auftrag.md): sign-in at the customer's identity provider; an agent acts on behalf of a person
- [ADR 0051](../../adr/0051-immer-eine-bekannte-person.md): taflux runs only with a known person
- [ADR 0085](../../adr/0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md): a language model suggests edges in a process of its own

## See also

- [Goals](goals.md): what taflux is for, and what it is not for
- [mcp-server](../building-blocks/mcp-server.md): the program behind every endpoint
- [One person, several models](../ux/usage-contexts/one-person-several-models.md)
- [Protection zone](../glossary/protection-zone.md)
- [Constraints](constraints.md)
