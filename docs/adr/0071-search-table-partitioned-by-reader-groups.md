# ADR 0071 — The search table is partitioned by reader groups, not by bundle

## Status

Accepted, 2026-12-11. All points decided by the user.
Point 9 leads to [ADR 0072](0072-narrowed-search-index-first-exact-up-to-a-limit.md). 
Supersedes [ADR 0008](0008-partitionierung-nach-bundle.md).

## Context

The search reads the table `docs` (ADR 0004). Since ADR 0008 this table is
partitioned by bundle. Partitioning means: PostgreSQL splits a table
internally by the value of one column into partitions (sub-tables). Each
bundle has its own partition, and each partition has its own BM25 index
(full-text search) and its own HNSW index (vector search). A search for a
person reads the partitions of every bundle the person may read.

The measurement with 1 000 000 notes in 1 000 bundles (ADR 0070, finding 1)
shows the cost of this: a search for a person who may read all 1 000
bundles takes about 6 to 9 seconds. The BM25 part alone takes 1.8 to 2.6 s,
the HNSW part up to 3.1 s. Rare words do not help: the time goes into
asking 1 000 indexes, not into the number of hits.

A micro-benchmark on the database alone
([`entwurf/mikro-benchmarks-datenbank.md`](../graveyard/entwurf/mikro-benchmarks-datenbank.md#tfx-3b9e2d4))
adds three facts:

- A search costs by the number of partitions it **reads**, not by the
  number of partitions that exist.
- With many partitions read, most of the time goes into planning the
  query, and planning grows faster than the number of partitions.
- A search that reads 5 to 20 partitions with up to 40 000 sections each
  stays below 0.25 s.

A bundle carries two things today:

- **who may read it:** `readers` in the manifest, a list of groups or
  `everyone`;
- **what it applies to:** a project or a topic, and the scope of rules
  (`scope: local` applies only inside the own bundle, ADR 0049).

Because of the second, every project gets its own bundle, even when the
same people read it. So a company quickly has hundreds of bundles but only
a few different reader groups. A set of reader groups is the set of groups named
in `readers`. The demo «Ingenieurbüro» has 18 bundles and 8 reader groups
(`packages/mcp-server/src/demo/fixture-ingenieurbuero.ts`). The user
estimates 150 to 300 reader groups for a company with 100 people, and 5
to 20 reader groups per person.

Two bundles with the same reader groups are readable by exactly the same
people: whether a person may read a bundle depends only on its `readers`
list and on the person's groups (`personMayRead`,
`packages/knowledge-store/src/bundles.ts`).

### Out of Scope

- This decision does not change who may read what. The bundle stays the
  only boundary of permission; the readable bundles are still worked out
  from the manifests on every request (ADR 0009).
- It does not regulate named reader groups (a set of reader groups named once and
  assigned to bundles).
- It does not regulate a personal area (a bundle that only one
  person may read) or how a person is written in `readers`.
- It does not regulate how the other ends of edges are looked up
  (ADR 0070, findings 2 and 3).
- It does not regulate archived bundles or their place in the search.
- It does not regulate Row-Level Security (ADR 0022, ADR 0032).
- It does not change the trust spaces: each trust space keeps its own
  database (ADR 0003).

## Decision

1. **The table `docs` is partitioned by reader groups.** A new column
   `readers_key` holds the reader groups of the section's bundle and is the
   partition key (`PARTITION BY LIST (readers_key)`). All bundles with the
   same reader groups share one partition. The BM25 index and the HNSW
   index stay declared once on the parent table; PostgreSQL creates them on
   every partition, as before (tried with pg_search 0.26.6 in ADR 0008).

2. **The key is the `readers` list of the manifest, not the people in it.**
   The groups are taken as written, without duplicates, sorted, and stored
   as a JSON array, for example `["administration","geschaeftsleitung"]`.
   So `[geschaeftsleitung, administration]` and
   `[administration, geschaeftsleitung]` give the same key. The groups are
   not resolved into people. Reason: with sign-in, taflux learns the groups
   of a person from the identity provider at each sign-in and never learns
   all members of a group (`Person.groups`). And where it does know the
   members, every person joining or leaving a group would move the rows of
   whole bundles into another partition.

3. **Files outside every bundle get the key `''`.** They exist only in a
   tree without any bundle (`readableBundlesFor`). A manifest's `readers`
   list is never empty, so no set of reader groups has the key `''`.

4. **The bundle stays in every query as a second condition.** Every query
   that reads sections keeps the condition `bundle_id = ANY(…)` with the
   readable bundles, as today (ADR 0009, ADR 0022), and adds
   `readers_key = ANY(…)`. The first decides what a person may see; the
   second decides which partitions PostgreSQL reads. If the key of a row is
   ever wrong, the search still shows the row only if the person may read
   its bundle (fail-closed: when in doubt, show nothing). The primary key
   becomes `(readers_key, bundle_id, file, section_id)`, because PostgreSQL
   requires the partition key in every unique key of a partitioned table.

5. **Which partitions a search reads.**
   The index service writes, in the same transaction as the sections, a
   small table `bundle_reader_groups (bundle_id, readers_key)`: the key under
   which the rows of each bundle are stored right now. A search takes the
   readable bundles (from the manifests, as today), reads their keys from
   this table, and passes these keys as a list to the query. Reason: the
   readable bundles change with the manifest at once, the stored rows only
   after the index service has read the changed bundle. A key worked out
   from the manifest would, in the time between, point to a partition in
   which the bundle's rows are not yet. The bundle would then be missing
   from every search of every reader until the index service has run.

6. **When the reader groups of a bundle change,** the index service reads
   this bundle again (ADR 0055). It deletes the bundle's rows and writes
   them with the new key; PostgreSQL puts them into the other partition. A
   partition that becomes empty stays until the next full rebuild; it does
   not disturb.

7. **Partitions are created when the first section of a set of reader groups
   arrives.** Their name is `docs_r_` followed by 16 hex digits of a hash
   of the key. Neither a group name nor a bundle id ever becomes part of an
   SQL identifier.

8. **The schema version of the search database goes up.** An existing
   database is dropped and built anew from git on the next start of the
   index service, as for every change of the schema (ADR 0025).

9. **A search narrowed to folders or other filters is decided in
   [ADR 0072](0072-narrowed-search-index-first-exact-up-to-a-limit.md).**
   A bundle is a folder with a manifest; a folder may also lie inside a
   bundle, so a folder is a part of a partition. Every search that is not
   narrowed reads whole partitions: all bundles of a partition are
   readable by the same people, and the condition on the bundle removes no
   row, except in the time between a change of `readers` and the index
   service's next run (point 5).

## Considered Options

**Keep one partition per bundle (ADR 0008).** Measured in ADR 0070: about
6 s and more per search for a person who may read 1 000 bundles. Rejected.

**Hash partitions with a fixed number** (`PARTITION BY HASH (bundle_id)`,
32 or 64 partitions). They mix bundles of different reader groups at
random. A search then has to drop rows of unreadable bundles after the
HNSW index has chosen its candidates, and loses hits without any error.
Rejected.

**Keep `bundle_id` as the key and give each partition the list of bundles
of one set of reader groups** (`FOR VALUES IN ('b1', 'b2', …)`). The micro-benchmark
measured this way, and the queries would stay as they are. But every new
bundle and every change of a set of reader groups needs the partition's bounds set
anew: the partition is detached and attached again with all its rows.
Rejected for the new column, by the user's decision.

**The set of people as the key.** taflux does not know the members of a
group when people sign in, and rows would move on every change of
membership (point 2). Rejected.

**One table without partitions, filtered by bundle, with pgvector's
iterative scan.** Every search reads the indexes of all bundles of the
trust space. Rejected already in ADR 0008.

**Work out the keys from the manifests at the time of the search** (the
draft's wording). Needs no table and no extra query. But in the time
between a change of `readers` and the index service's next run, the
bundle's rows lie under the old key and are not found (point 5). Rejected
by the user in favour of the table `bundle_reader_groups`.

**An exact vector search for small bundles** (without HNSW, over a B-tree
index on `bundle_id`). Rejected by the user for a new search inside one
bundle: one seldom searches in exactly one bundle, related sections are
linked by edges, and the hits show the words to search more precisely.
A search narrowed to folders: ADR 0072.

## Consequences

- **A person reads 5 to 20 partitions instead of one per readable bundle**
  (the user's estimate; the actual number depends on the customer's
  manifests). The time of a search then depends on the number of reader
  groups of the person, no longer on the number of bundles.
- **Subsets cost extra partitions.** If `gruppe_2` is part of `gruppe_1`,
  `[gruppe_1, gruppe_2]` and `[gruppe_1]` are read by the same people but
  are two keys and two partitions. Nothing becomes wrong; each extra
  partition costs about 0.3 to 0.5 ms of planning plus a little execution.
  It becomes expensive when a person reaches clearly more than 20 to 50
  partitions this way.
- **BM25 weighs words per set of reader groups.** How rare a word is (Inverse
  Document Frequency, IDF) is computed per partition, now per set of reader groups
  instead of per bundle. Reciprocal Rank Fusion (RRF) uses only the ranks,
  so the effect is small; single orders can shift.
- **Queries that do not know the reader groups read every partition:** the
  lookup of a section by its id, the other ends of edges, the counts of the
  most closed database. There are fewer partitions than today, so none of
  them gets slower.
- **The second condition on the bundle stays necessary.** Rows of a bundle
  whose reader groups have just changed lie, until the index service has
  run, in a partition together with bundles of their old reader groups.
- **Upgrading rebuilds the search databases** (point 8). The old tables
  are dropped when the index service starts with the new version, so the
  search finds nothing until the full pass has committed. With 1 000 000
  notes a full pass takes about 37 minutes (ADR 0070).
- **Depends on the same behaviour of pg_search as ADR 0008:** a BM25 index
  declared on a partitioned table. An update of pg_search must be tested
  with this case.
- **Revisit** when the counter shows that many people read clearly more
  than 20 to 50 partitions (then named reader groups).

## References

- Draft and the user's decisions:
  [`entwurf/leserkreis-partitionen.md`](../entwurf/leserkreis-partitionen.md)
- Measurement: [ADR 0070](0070-planungsgroesse-1-000-000-notizen-gemessen.md),
  finding 1; micro-benchmark:
  [`entwurf/mikro-benchmarks-datenbank.md`](../graveyard/entwurf/mikro-benchmarks-datenbank.md#tfx-3b9e2d4)
- Superseded: [ADR 0008](0008-partitionierung-nach-bundle.md)
- Code: `packages/retrieval/src/postgres-index.ts` (`initSchema`,
  `ensurePartitions`, `runQuery`, `bm25Keys`, `vectorKeys`,
  `narrowedVectorKeys`, `rowsByKeys`, `stage`);
  `packages/knowledge-store/src/bundles.ts` (`personMayRead`,
  `readableBundlesFor`)
- Tests: `packages/mcp-server/test/indexer.test.ts` (partitions);
  `packages/retrieval/test/bundle-filter-tripwire.test.ts` (every query
  keeps to the readable bundles)
- ParadeDB, partitioned index:
  <https://docs.paradedb.com/api-reference/indexing/partitioned>
