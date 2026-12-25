# ADR 0074 — Edge ends and section lookups read only their partitions

## Status

Accepted, 2026-12-11, decided by the user (roadmap 2026-12, step 2). The
user chose a lookup table over bundle columns in `edges` (Considered Options,
B), after the gap described there came up.

## Context

Since ADR 0071 the search table `docs` is partitioned by reader groups. A
statement that names the reader groups (`readers_key = ANY(…)`) reads only their
partitions; one that does not reads every partition, one index probe each.

Three places did not name them, because they do not know where the section
they look for lies:

1. `resolveEdges` (title, state and fingerprint of the far ends of the edges
   of a hit, for `outlinks` and `backlinks`) asked `docs` by file and section
   id. At 1 000 bundles this cost about 0.4 s per search (ADR 0070,
   finding 2).
2. `lookupSection` (where a section id lies, for `set_relation` and every
   other resolution of a `bnd_…:sec-…` address) asked `docs` by section id
   alone: 185 ms at 1 000 bundles (ADR 0070, finding 3).
3. `HELD_FAR_END` (in a filtering space: does this database hold the other
   end of an edge?) asked `docs` by file and section id inside an `EXISTS`.

ADR 0070 also left about 1 s of `set_relation` at 1 000 bundles unexplained.
A timing log per stage (`TAFLUX_TIMING`, `packages/mcp-server/src/timing.ts`)
was built for it and run in the demo «Ingenieurbüro» (about 10 000 sections,
8 reader groups): `set_relation` took 81 to 182 ms there, the largest stages
being the commit (27 to 51 ms) and the derived files (12 to 43 ms). With 8
reader groups the demo cannot show what grows with 1 000 bundles; the log makes a
later measurement at that size attributable.

### Out of Scope

- The write path of the index service (`DELETE FROM docs WHERE file = ANY(…)`,
  `pruneEdgesToMissing`): it reads every partition too, but runs once per
  commit, not per search. The table below could serve it later.
- The waiting of the editor after its own write (`fresh`, up to 5 s until the
  index service has read the commit): 1.5 to 2.2 s in the demo, a separate
  question.

## Decision

1. **A table `doc_files (file, bundle_id)`** in every search database: one
   row per file that has sections in `docs`, with its bundle. The index
   service writes it in the same transaction as the sections (`insertRows`),
   and deletes the row of a file with no section left (`applyChanges`,
   `remove`, `purgeSections`, a full pass). Like `bundle_reader_groups`, it never
   names a file whose rows are not committed, and a space holds only paths of
   files whose sections it holds.
2. **The far ends of edges** (`resolveEdges`): first the bundles of the far
   files from `doc_files` and their reader groups from `bundle_reader_groups`, one small
   statement; then `docs` with `readers_key = ANY(…) AND bundle_id = ANY(…)`
   and the pairs as before. A file without a row there is not held: its ends
   are dangling, as before. The fingerprint of the asked section is read the
   same way.
3. **`lookupSection(sectionId, bundleId?)`**: with the bundle (an address
   across files carries it, ADR 0017), the reader groups of that bundle from
   `bundle_reader_groups`, then only their partitions. Without it, as before.
4. **«Both ends held» in a filtering space** is no longer an `EXISTS` in the
   edge query (`HELD_FAR_END`, gone). The asked section is checked first, in
   the partitions of its bundle; the far ends are those `resolveEdges` finds
   (point 2), and an end it does not find is left out instead of shown as
   dangling. Written as `EXISTS` through `doc_files` and `bundle_reader_groups`,
   PostgreSQL still asked every partition: it joined the subquery as a whole
   instead of per edge, so no partition could be left out while the plan
   ran. A test runs the statements again with `EXPLAIN ANALYZE` and asserts
   which partitions were read, here and for points 2 and 3.
5. **Schema version 7**: an older database is built again.
6. **The timing log stays**, off by default: `TAFLUX_TIMING=set_relation`
   (or a comma-separated list, or `all`) writes one line per call with the
   time of each stage.

## Considered Options

- **A — Columns `src_bundle`, `dst_bundle` in `edges`** (the first
  recommendation): no extra statement. Rejected: when a manifest makes a
  folder a bundle of its own, the index service reads only that bundle's
  notes again (ADR 0055); the edges of other notes pointing into it would keep
  the old bundle, and their far ends would show as dangling until a full
  pass.
- **B — `doc_files` (chosen):** always as current as the sections; one small
  extra statement per search; the edges and their cache stay as they are.
- **C — `readers_key` in `edges`:** saves `bundle_reader_groups`, but a changed
  `readers` would rewrite every edge of the bundle, and it has the gap of A.
- **D — the section directory (`catalog.sections`)** for `lookupSection`:
  exists only in the most closed database; the cloud endpoint has none.

## Consequences

- A search reads the far ends of its edges from the partitions of their
  bundles only; `set_relation` and every address resolution with a bundle
  read one bundle's partitions.
- The far-end statement now names bundles. It still does not filter by the
  readable bundles: which far ends a person may see is decided where the
  edges are given out (ADR 0010, ADR 0017), as before.
- One more table to keep right: a file missing from `doc_files` would show
  its ends as dangling. The consistency check compares the sections with git;
  a later step can compare `doc_files` with `docs` as well.
- Writes cost one more statement per batch of sections (an upsert into
  `doc_files`).

## References

- [ADR 0069](0069-treffer-einer-suche-mit-einer-abfrage-lesen.md) (the far
  ends in one statement), [ADR 0070](0070-planungsgroesse-1-000-000-notizen-gemessen.md)
  (findings 2 and 3), [ADR 0071](0071-search-table-partitioned-by-reader-groups.md)
  (partitions by reader groups, `bundle_reader_groups`)
- [roadmap-2026-12.md](../../roadmap-2026-12.md), step 2
