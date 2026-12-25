---
type: Context
title: "System context"
description: "Who and what taflux is connected to, and who opens each connection."
tags: [context, interfaces]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T12:30:00Z" }
x-doc-code:
  - compose.yaml
  - packages/mcp-server/src/http.ts
  - packages/mcp-server/src/bin/export-okf.ts
  - packages/mcp-server/src/suggester/llm.ts
---

# System context

taflux is a knowledge base for people and AI agents. The knowledge is stored as
Markdown files in a Git repository. An agent may write. Only a person may
confirm that a text is correct.

![taflux in the middle: people, two kinds of agents and delivering programs use it; taflux uses an identity provider, model servers, a backup storage and writes exports](../diagrams/svg/system-context.svg)

## Who uses taflux

| Who | What they do | How they connect |
| --- | --- | --- |
| People | read, write, review and confirm | the editor in the browser |
| Agents with a trusted model | search and read everything their person may read; write new sections | Model Context Protocol (MCP, a standard interface between AI apps and tools) |
| Agents with a cloud model | write new notes and proposals; search only if this is switched on, and then only in a filtered part | MCP, at an endpoint of their own |
| Programs that only deliver | write new notes, read nothing | MCP, at a write-only endpoint |

An agent always acts on behalf of a person and never has more rights than that
person. A program that only delivers has no person. For this reason, everything
it writes waits in quarantine: no search finds it until a person decides.

## What taflux uses

| Neighbor | Purpose |
| --- | --- |
| Identity provider (IdP) | Signs people in with OpenID Connect (OIDC) and names their groups. For one person alone, taflux also runs without it. |
| Model servers | The embedding model turns texts and queries into vectors for the search by meaning. The reranker sorts the hits again; by default only for agents. A language model suggests edges (typed connections between sections). |
| Backup storage | Receives encrypted backups: a folder, and optionally S3 storage. |
| Other OKF readers | Read an export in the Open Knowledge Format (OKF). An export is a copy for in-house use. |

## What taflux does not do

- taflux does not call the model an agent works with. The agent app calls the
  model, and the agent app connects to taflux.
- No taflux endpoint offers a tool for web search or for reading web pages.

## Decisions

- [ADR 0011](../../adr/0011-anmeldung-beim-idp-agent-im-auftrag.md): sign-in at the customer's identity provider; an agent acts on behalf of a person
- [ADR 0051](../../adr/0051-immer-eine-bekannte-person.md): taflux runs only with a known person
- [ADR 0085](../../adr/0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md): a language model suggests edges in a process of its own

## See also

- [mcp-server](../building-blocks/mcp-server.md): the program behind every endpoint
- [One person, several models](../ux/usage-contexts/one-person-several-models.md)
- [Trust space](../glossary/trust-space.md)
