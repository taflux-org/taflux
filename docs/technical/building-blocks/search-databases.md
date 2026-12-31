---
type: Building Block
title: "Search databases"
description: "What the PostgreSQL databases contain, who writes and reads them, and what can be built again from Git."
tags: [building-block, postgresql, index]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T16:00:00Z" }
x-doc-code:
  - compose.yaml
  - docker/postgres/init-spaces.sh
  - docker/postgres/roles.sh
  - packages/retrieval/src/postgres-index.ts
  - packages/retrieval/src/catalog.ts
  - packages/retrieval/src/embedding-cache.ts
  - packages/retrieval/src/edge-cache.ts
  - packages/mcp-server/src/indexer/meta-files.ts
---

# Search databases

Each [trust space](../glossary/trust-space.md) has a PostgreSQL database of its own. `compose.yaml` starts two
PostgreSQL servers, so that `taflux_cloud` is separate from `taflux_closed`.

## Contents

| Content | `taflux_closed` | `taflux_cloud` | Used for |
| --- | --- | --- | --- |
| **Search index** (table `docs`) | every section that is not in quarantine | admitted sections only | search |
| **Edges** (table `edges`) | yes | only between admitted sections | exceptions and contradictions of a hit |
| **Copy of the settings** (table `meta_files`) | yes | yes | `taflux-cloud` reads the vocabulary, the trust spaces and the [reader groups](../glossary/reader-groups.md) here, because it has no access to the repository |
| **Directory** (schema `catalog`) | every note and section, also in quarantine | no | lists, review queue and overview in the editor |
| **Cache** (schema `cache`) | vectors and edges computed before | no | saves the index service work |

The directory is a table of all notes and sections. It is not a folder.

If the trust space of `taflux-cloud` allows only writing (`cloud_access:
write_only`), `taflux_cloud` contains no sections.

## Two ways to find a section

The search index can be searched in two ways:

- **Word search** finds the words of the query in the title and the text. It uses
  the extension `pg_search` and the ranking method BM25.
- **Search by meaning** compares the vector of the query with the vectors of the
  sections. It uses the extension `pgvector`.

The table `docs` is divided into partitions (parts of a table that PostgreSQL
stores separately). All bundles with the same reader groups share a partition.
A search reads only the partitions with bundles the person may read.

## Who may do what

| Database role | Rights |
| --- | --- |
| `taflux_indexer` | writes both databases |
| `taflux_closed` | reads the database `taflux_closed`, except the cache |
| `taflux_cloud` | reads the database `taflux_cloud` |

The two reading roles cannot connect to each other's database.

## What happens if a database is lost

The index service builds the search databases again from Git. Without the vector
cache, the model server has to compute every vector again. This can take hours.

The database `taflux_auth` is different. It holds the sign-in sessions of the
editor and exists only if people sign in with an identity provider. It is not
built from Git.

## Decisions

- [ADR 0003](../../adr/0003-suchindex-in-postgres-je-raum-eine-datenbank.md): one database per trust space
- [ADR 0004](../../adr/0004-hybride-suche-pg-search-und-pgvector.md): word search and search by meaning in PostgreSQL
- [ADR 0129](../../adr/0129-the-directory-does-not-wait-for-the-vectors.md): the directory does not wait for the vectors
- [ADR 0025](../../adr/0025-verzeichnis-und-suchindex-zwischenspeicher-wahrheit-in-git.md): directory and search index are copies
- [ADR 0071](../../adr/0071-search-table-partitioned-by-reader-groups.md): partitions by reader groups

## See also

- [Index service](index-service.md)
- [One search, step by step](../runtime/search.md)
- [Database tables](../interfaces/database.md)
- [retrieval](retrieval.md)
- [Backup and restore](../deployment/backup-and-restore.md)
- [Save the vectors](../guides/save-the-vectors.md)
