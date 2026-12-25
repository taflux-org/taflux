---
type: Building Block
title: "Suggester"
description: "Suggests edges between sections with a language model; people accept or reject them."
tags: [building-block, edges, language-model]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T18:00:00Z" }
x-doc-code:
  - packages/mcp-server/src/bin/suggester.ts
  - packages/mcp-server/src/suggester/run.ts
  - packages/mcp-server/src/suggester/log.ts
  - packages/mcp-server/src/suggester/llm.ts
  - compose.llm-external.yaml
  - packages/mcp-server/src/operations/edge-suggestions.ts
  - packages/mcp-server/src/tools/edge-suggestions.ts
  - packages/knowledge-store/src/edge-suggestion-policy.ts
  - compose.yaml
---

# Suggester

An edge is a connection between two sections with a meaning, for example «refines» or
«contradicts». People can set edges in the editor. The suggester helps them: it finds
possible edges and suggests them with a reason. A person decides about each
suggestion.

The program is called `taflux-suggester`. It is optional. Without it, everything else
works as before.

## How a suggestion is made

![Sequence: the suggester finds changed sections in Git, searches for similar ones, asks the language model, checks the answer and writes a log; a person decides in the editor, and only an accepted edge is committed](../diagrams/svg/edge-suggestion.svg)

- **Step 1:** Every 30 seconds, the suggester asks Git for new commits. It looks only
  for sections whose text is new or changed. It waits until a text has not changed
  for 5 minutes.
- **Steps 2 and 3:** It searches for similar sections in `taflux_closed`, at most 5 by
  default.
- **Steps 4 and 5:** It sends the texts to the language model, together with the kinds
  of edges the vocabulary allows. The model answers in a fixed format.
- **Steps 6 and 7:** It checks the answer. Only suggestions that the server would accept
  as an edge go into the log. If a section would then have more than 5 open
  suggestions, the model chooses the best ones.
- **Steps 8 to 10:** The editor shows the open suggestions. If a person accepts one, the
  endpoint sets the edge and commits it. If she rejects it, the same suggestion comes
  again only after one of the two texts has changed. A suggestion nobody decides
  about disappears from the list after 30 days.

At its first start, the suggester does not go through the existing notes. It begins with
the next change.

## What the suggester may do

| It reads | It writes |
| --- | --- |
| the main repository | its log and its own state, both in `.taflux/edge-suggestions/` |
| `taflux_closed`, with a role that may only read | nothing in Git |
| the settings in `schema/edge-suggestions.md` | nothing in a database |

The log is not part of the repository. If it is lost, the open suggestions are lost, but
no knowledge.

A note could contain text that tries to give instructions to the model. In the worst
case, this leads to a wrong suggestion, which a person then rejects.

## Settings

An administrator defines in `schema/edge-suggestions.md` what may be suggested. The file
can be changed in the settings of the editor. Without this file, there are no
suggestions. If the file contains an error, there are also none until it is corrected.

The settings include:

- which bundles are left out completely,
- whether an edge may connect two different bundles,
- how many suggestions may be open per section,
- which groups see the suggestions.

A person sees a suggestion only if she may read both sections and has the role
confirmer for the section the edge would belong to.

## The language model

By default, the model runs in the company's own network. A model at a provider is also
possible, but only one the company trusts with everything: it automatically gets texts of
every classification, also `secret`, and unconfirmed texts. It never gets sections in
quarantine or from bundles that are left out.

For this, two settings must agree. Otherwise, the suggester does not start:

| Setting | Where |
| --- | --- |
| `TAFLUX_LLM=external` | the settings of the service |
| `llm: external` at the trust space that admits `secret` | `schema/trust-spaces.md`, so the permission is recorded in Git |

In Docker Compose, the additional file `compose.llm-external.yaml` starts a proxy,
`llm-egress`. It passes the texts to one address only. The suggester itself still has no
way to the internet.

If the model does not answer, the suggester tries a section up to 5 times.

## Decisions

- [ADR 0085](../../adr/0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md): a program of its own, a log, and people decide
- [ADR 0111](../../adr/0111-edge-suggestions-by-a-model-at-a-provider-only-for-the-whole-closed-trust-space.md): a model at a provider, only for the whole closed trust space
- [ADR 0087](../../adr/0087-edge-suggestions-every-type-either-direction-what-set-relation-takes-best-five.md): all kinds of edges, in both directions, the best five

## See also

- [mcp-server](mcp-server.md)
- [retrieval](retrieval.md)
- [Resolve a contradiction](../ux/user-flows/resolve-a-contradiction.md)
