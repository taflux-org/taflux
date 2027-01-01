---
type: Concept
title: "Models"
description: "Which AI models taflux uses, where they may run, what each one reads, and what happens if one does not answer."
tags: [crosscutting, models, embedding, reranker, language-model]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T06:30:00Z" }
x-doc-code:
  - packages/mcp-server/src/operations/search-index.ts
  - packages/mcp-server/src/bin/suggester.ts
  - packages/retrieval/src/embedder.ts
  - packages/retrieval/src/reranker.ts
  - packages/knowledge-store/src/trust-spaces.ts
  - docker/rpxy/models.toml
  - docker/rpxy/llm-external.example.toml
  - compose.yaml
  - docker/compose/compose.llm-external.yaml
  - docker/compose/compose.models-external.yaml
  - packages/mcp-server/src/operations/model-access.ts
---

# Models

taflux contains no AI model. It calls up to three models over HTTP. Only the first one is
necessary.

This page is not about the model of an agent app. taflux does not call that one: the app
does, and it connects to taflux itself. See [Confidentiality](confidentiality.md), and
[Local models, measured](../quality/local-models.md) for how well some of them answer.

| Model | Task | Used by | Default in `compose.yaml` |
| --- | --- | --- | --- |
| Embedding | turns texts and queries into vectors for the search by meaning | [index service](../building-blocks/index-service.md), every endpoint that searches, suggester | Qwen3-Embedding-4B |
| Reranker | reads the best hits again and sorts them | search of the agents | Qwen3-Reranker-4B |
| Language model | suggests edges between sections | [suggester](../building-blocks/suggester.md) | gemma-4-26b |

## In-house or at a provider

Each model can run in-house or at a provider. The rule is the same for all three: **a model
must be as trustworthy as the most closed text it reads.** Examples of providers are Infomaniak and Cohere; which
one a company trusts is its own decision.

| Model | Reads | At a provider, it must be trusted with | Interface |
| --- | --- | --- | --- |
| Embedding | **every** section and every query | everything, also `secret` | embeddings in the format of OpenAI, or Ollama |
| Reranker | queries and the hits of one [trust space](../glossary/trust-space.md) | the highest level of this trust space | rerank in the format of Cohere |
| Language model | sections of every level, also unconfirmed ones; not those in quarantine or in excluded bundles | everything, also `secret` | chat in the format of OpenAI |

What counts for a provider is the contract and the operation, for example the location,
whether texts are stored, and whether they are used for training.

### Consent

Whether a provider may be used is not only a technical setting. The company should give its
consent in the knowledge base, where Git shows who decided it and when:

| Model | Setting of the service | Consent in `schema/trust-spaces.md` | Ready for Docker Compose |
| --- | --- | --- | --- |
| Embedding | `TAFLUX_EMBED_LOCATION=external` | `embedder: external`, only in the trust space that admits `secret` | yes, `compose.models-external.yaml` |
| Reranker | `TAFLUX_RERANKER=external` | `reranker: external` | yes, `compose.models-external.yaml` |
| Language model | `TAFLUX_LLM=external` | `llm: external`, only in the trust space that admits `secret` | yes, `compose.llm-external.yaml` |

If the consent is missing, the services refuse to start or to search. For the embedding model, taflux asks
again before every request: taking the consent back stops it without a restart. The cloud endpoint has no
knowledge base. It reads the consent from its database, and until it is there, a search fails with a message.

### Set up a provider

1. In `schema/trust-spaces.md`, add `embedder: external` and `reranker: external` to the trust space that admits
   `secret`, and commit it.
2. In `.env`, enter the values that are listed at the top of `docker/compose/compose.models-external.yaml`, there with the
   ones for Infomaniak.
3. Add the file directly after `compose.yaml`:

   ```bash
   docker compose -f compose.yaml -f docker/compose/compose.models-external.yaml up -d
   ```

Without this file, there is no way to a provider. A reranker at the cloud endpoint is not possible.

On 29 December 2026, this was tried with Qwen3-Embedding-8B and Qwen3-Reranker-0.6B at Infomaniak and the medium demo:
471 sections were read in within half a minute, and five questions were answered. taflux ran without Docker there, only
the way to the provider was a container. If the provider limits the number of requests, taflux does not wait yet: reading
in continues with the next pass, a search fails. The language model has not been tested with a provider.

### What taflux cannot check

`local` is a statement by the person who runs taflux. taflux refuses it for an address on the internet: local are
only this computer, names without a dot, names ending in `.localhost`, `.local` or `.internal`, and private IP
addresses. But it does not look up where such a name leads. In Docker Compose, the network ensures it: the services have no way
to the internet and reach the models only through a proxy that passes on two paths.

## If a model does not answer

| Model | What happens |
| --- | --- |
| Embedding | The index service tries again in the next pass. A search by an agent fails. The editor shows the results of the word search. Opening, writing and confirming a note works as before, also for new sections. |
| Reranker | The search continues with the order it had before. |
| Language model | The suggester tries a section up to 5 times. Everything else works as before. |

## Changing a model

- **Embedding:** all services must use the same model, because vectors of different models
  cannot be compared. If the model does not match the database, an endpoint refuses to use it.
  After a change, the index service computes all vectors again. With a large knowledge base,
  this can take hours.
- **Reranker and language model** can be changed at any time.

## Decisions

- [ADR 0005](../../adr/0005-vektoren-qwen3-mrl-halfvec-reranker.md): the models and shortened vectors
- [ADR 0045](../../adr/0045-reranker-4b-nur-fuer-agenten.md): the reranker only for agents by default
- [ADR 0111](../../adr/0111-edge-suggestions-by-a-model-at-a-provider-only-for-the-whole-closed-trust-space.md): a language model at a provider
- [ADR 0120](../../adr/0120-embedding-model-at-a-provider-needs-a-consent-and-local-refuses-the-internet.md): an embedding model at a provider

## See also

- [Confidentiality](confidentiality.md)
- [retrieval](../building-blocks/retrieval.md): how the search uses the models
- [Suggester](../building-blocks/suggester.md)
- [Settings of the services](../deployment/settings.md)
- [Run the models on a Mac](../guides/run-the-models-on-a-mac.md)
- [Run the models on Linux](../guides/run-the-models-on-linux.md)
- [Suggest edges with a language model](../guides/suggest-edges-with-a-language-model.md)
