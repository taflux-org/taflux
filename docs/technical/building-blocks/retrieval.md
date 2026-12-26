---
type: Building Block
title: "retrieval"
description: "The package for search: it writes the search databases, finds sections by words and by meaning, and puts the results in order."
tags: [building-block, search, postgresql]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T18:00:00Z" }
x-doc-code:
  - packages/retrieval/src/index.ts
  - packages/retrieval/src/entries.ts
  - packages/retrieval/src/postgres-index.ts
  - packages/retrieval/src/catalog.ts
  - packages/retrieval/src/embedder.ts
  - packages/retrieval/src/embedding-cache.ts
  - packages/retrieval/src/vectors.ts
  - packages/retrieval/src/rrf.ts
  - packages/retrieval/src/reranker.ts
  - packages/mcp-server/src/operations/search-index.ts
  - compose.yaml
---

# retrieval

`packages/retrieval` contains everything that has to do with search. It is a
library and does not run by itself.

![The index service uses the writing part, which fills PostgreSQL; the endpoints and the suggester use the searching part, which only reads](../diagrams/svg/retrieval-parts.svg)

- **Writing.** Only the [index service](index-service.md) uses this part.
- **Searching.** The endpoints and the [suggester](suggester.md) use this part.
  They open the database with a role that may only read.

What the databases contain is described in
[Search databases](search-databases.md).

## From a note to a row

For each section of a note, `retrieval` creates one row. It contains the text, the
title, the state of the section, its bundle and the [reader groups](../glossary/reader-groups.md). It leaves out:

- sections in quarantine,
- sections that the [trust space](../glossary/trust-space.md) does not admit.

If a section has no state in the header, it counts as `secret` and unconfirmed.

Each row also gets a vector. `retrieval` sends the title and the text to the
embedding model. The vector is stored in the cache under the hash of this text. If
the text has not changed, the model is not asked again.

## From a query to an order

| Step | Method |
| --- | --- |
| Find by words | BM25, a method that gives rare words more weight |
| Find by meaning | Comparison of vectors, with an index of the type HNSW (a graph of similar vectors) |
| Combine both lists | Reciprocal Rank Fusion (RRF): only the position in each list counts |
| Take the bindingness into account | Binding and recommended sections get a higher weight |
| Check the best results again | Reranker, a model that reads query and text together |

[One search, step by step](../runtime/search.md) shows the complete sequence.

The embedding model in `compose.yaml` returns vectors with 2560 numbers. To save
memory, the index uses only the first 256. PostgreSQL then compares the best 200
sections again with the full vectors.

## When a section counts as matching

A search by meaning always returns the nearest sections, even if none of them fits. taflux therefore needs a
limit. A section counts as a real match if **both** searches find it, by words and by meaning.

This follows from the numbers in the code: a section found by one search gets at most 0.0167, one found by both
gets up to 0.0333, and the limit `weakMatchThreshold` is 0.02 between them.

> [!CAUTION]
> **Confidentiality depends on this limit.** taflux also uses it to count left-out sections and to answer
> `/classify`. If it is higher, secret sections are overlooked there. If it is lower, almost every request
> counts as secret. The same applies to a change of the formula.

In an ordinary search, the limit removes nothing. The answer only says that no hit fits well.

## Models

`retrieval` contains no model. It calls two over HTTP: the embedding model for the vectors
and the reranker for the order of the best hits. Without the embedding model, a search by
an agent fails; without the reranker, it only loses this last step.

[Models](../crosscutting/models.md) describes where they may run, what they read and what
happens when they change.

## Decisions

- [ADR 0004](../../adr/0004-hybride-suche-pg-search-und-pgvector.md): word search and search by meaning together
- [ADR 0005](../../adr/0005-vektoren-qwen3-mrl-halfvec-reranker.md): models and shortened vectors
- [ADR 0041](../../adr/0041-reranker-kopf-aus-beiden-armen.md): what the reranker reads
- [ADR 0072](../../adr/0072-narrowed-search-index-first-exact-up-to-a-limit.md): search in selected folders

## See also

- [Index service](index-service.md)
- [Search databases](search-databases.md)
- [Database tables](../interfaces/database.md)
- [Suggester](suggester.md)
- [Models](../crosscutting/models.md)
