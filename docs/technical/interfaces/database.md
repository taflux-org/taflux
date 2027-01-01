---
type: Interface
title: "Database tables"
description: "The tables of the search databases, for people who look into them or change the index service."
tags: [interface, postgresql, tables]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T00:30:00Z" }
x-doc-code:
  - packages/retrieval/src/postgres-index.ts
  - packages/retrieval/src/catalog.ts
  - packages/retrieval/src/embedding-cache.ts
  - packages/retrieval/src/edge-cache.ts
  - docker/postgres/roles.sh
---

# Database tables

The search databases are not an interface for other programs. The tables can change with
every version of taflux, and nothing may be written into them by hand. Whoever needs data
should use a [tool](mcp-tools.md) or read the files in Git.

This page helps when looking for an error.
[Search databases](../building-blocks/search-databases.md) explains what they are for.

![Three groups of tables: the search index with docs, edges and meta_files; the directory with notes, sections and links; the cache with embeddings and note_edges](../diagrams/svg/database-tables.svg)

## Search index

Both databases contain these tables, in the schema `public`:

| Table | One row for | Important columns |
| --- | --- | --- |
| `docs` | each section the [trust space](../glossary/trust-space.md) admits | `file`, `section_id`, `title`, `body`, `classification`, `validity`, `trust`, `tier`, `bundle_id`, `embedding` |
| `edges` | each edge between two sections | `src_id`, `rel`, `dst_id`, `state`, `note` |
| `meta_files` | each file with settings | `path`, `content`, `commit` |
| `bundle_reader_groups` | each bundle and its set of [reader groups](../glossary/reader-groups.md) | `bundle_id`, `readers_key` |
| `doc_files` | each file with at least one section in `docs` | `file`, `bundle_id` |
| `term_usage` | each word of the vocabulary in use | `kind`, `term`, `count` |
| `delivery_omissions` | each search whose left-out sections were counted; no query and no person | `delivery_id`, `withheld`, `unconfirmed` |
| `precedence_not_here` | each rule with an exception or contradiction that this database does not hold; only in the database of a filtering trust space, and never which one | `file`, `section_id`, `kind`, `count` |
| `taflux_meta` | the database itself; only one row | `version`, `indexed_commit`, `layout` (among others the embedding model) |

`docs` is divided by `readers_key`: all bundles with the same reader groups share one
partition. Each partition has an index for the word search and one for the vectors.

## Directory

Only `taflux_closed` contains the schema `catalog`:

| Table | One row for |
| --- | --- |
| `catalog.notes` | each note, with title, type, its version in Git (`blob`), its fingerprint and the sources an agent may see |
| `catalog.sections` | each section with its state, also in quarantine |
| `catalog.links` | each edge and each mention in a text |
| `catalog.section_terms` | each word of the vocabulary that a section uses |
| `catalog.bundle_checks` | the last check of each bundle |
| `catalog.repos` | the repository, with the commit that was read last |

## Cache

The schema `cache` is only for the index service. The other roles have no right to read it.

| Table | Content | Found by |
| --- | --- | --- |
| `cache.embeddings` | vectors | hash of the text, and the model |
| `cache.note_edges` | edges of a note | version of the file in Git |

## Useful queries

Which commit has been read? The two values should be equal, and equal to the newest commit in
Git:

```sql
SELECT indexed_commit FROM taflux_meta;
SELECT indexed_commit FROM catalog.repos WHERE repo_id = 'main';
```

How many sections of each level are in the database? In `taflux_cloud`, no level above the
one of its trust space may appear:

```sql
SELECT classification, count(*) FROM docs GROUP BY classification;
```

## When the tables change

The code knows the version of the tables it expects. If the version in the database is
different, an endpoint refuses to use it, and the index service builds the tables again from
Git. There are no scripts that convert old tables. The vectors stay in the cache, so they do
not have to be computed again.

## Decisions

- [ADR 0025](../../adr/0025-verzeichnis-und-suchindex-zwischenspeicher-wahrheit-in-git.md): the databases can be built again at any time
- [ADR 0071](../../adr/0071-search-table-partitioned-by-reader-groups.md): partitions by reader groups
- [ADR 0074](../../adr/0074-edge-ends-and-section-lookups-read-only-their-partitions.md): the table `doc_files`

## See also

- [Index service](../building-blocks/index-service.md)
- [retrieval](../building-blocks/retrieval.md)
- [Search databases](../building-blocks/search-databases.md)
