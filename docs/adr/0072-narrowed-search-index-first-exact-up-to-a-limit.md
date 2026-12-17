# ADR 0072 — A search narrowed to folders asks the vector index first, compares one by one up to a limit, and says when it did not; agents may name up to five folders

## Status

Accepted, 2026-12-11, decided by the user in the discussion of
[ADR 0071](0071-search-table-partitioned-by-reader-circle.md), point 9.
Replaces Entscheid 4 of the draft
[`entwurf/leserkreis-partitionen.md`](../entwurf/leserkreis-partitionen.md#tfx-a72eecf)
(a search inside one bundle through the HNSW index, with the question
«Detaillierter suchen» as the way out).

## Context

A search has two parts ([ADR 0004](0004-hybride-suche-pg-search-und-pgvector.md)).
- The **FTS** (full-text search, BM25, pg_search) finds sections by their words.
- The **Vector Search** (semantic search) finds sections by meaning:
  each section has a vector, a list of numbers that stands for its meaning,
  and the search looks for the sections whose vector lies nearest to the vector
  of the request.

There are two ways to find the nearest sections:

- **Exact:** the server computes the distance between the request and
  every section in question, sorts them and keeps the nearest. Complete,
  but the work grows with the number of sections.
- **HNSW index:** the index is a graph in which similar sections are
  linked. The search moves through it towards the request and computes the
  distance for a small part of the sections only. Fast, but now and then a
  section that belongs among the nearest is missed.

A search can be **narrowed**: the editor's filters (a folder, a type, a
state, …) let only some sections through. A bundle is a folder with a
manifest; a folder may also lie inside a bundle.

Before this decision, the server read the list of the sections the filters
let through from the directory and gave it to both parts of the search as
pairs of file and section id. The vector search compared the request with
each of them: complete, but a filter such as «confirmed only» lets through
nearly every section, at the planned size hundreds of thousands, and each
was compared.

Since ADR 0071 a folder is a part of its partition, which also holds the
other bundles of the same reader circle. Two things follow:

- **The HNSW index alone loses sections.** It hands back the sections of the
  whole partition nearest to the request, and the narrowing removes those
  outside the folder. For a small folder, or for a request about something
  far from the folder, few or none are left, without any error. pgvector
  (0.8 and later) can read on in the index until enough sections pass the
  narrowing (iterative scan, `hnsw.iterative_scan`), but it stops after
  `hnsw.max_scan_tuples` sections (20 000 unless set).
- **The full-text search lost sections as well.** pg_search keeps its best
  `limit` hits (50) inside its own scan. It takes into that scan only
  conditions on single columns, such as `bundle_id = ANY(…)`. The list of
  pairs it could not take in: PostgreSQL applied it only after pg_search had
  kept the best 50 of the whole partition. A section of a small folder got
  lost behind 50 better ones of another bundle (seen in
  `find-sections-meaning.test.ts` after ADR 0071 was built; the plan showed
  50 rows from pg_search and 0 after the narrowing).

Agents could not narrow at all: `search_knowledge` took only the request,
the mode and the number of hits. Asked for «a summary on fire regulations
from the bundle Brandschutz», an agent got hits from every bundle the person
may read; hits from other folders took places in the list and room in the
client's context.

### Out of Scope

- Who may read what. A narrowing only narrows; the readable bundles are
  still worked out from the manifests on every request (ADR 0009).
- Which filters the editor offers.
- How the hits are ranked after both parts (RRF, the reranker).

## Decision

1. **A narrowing reaches both parts of the search as section ids.** The
   server reads once, per search, the ids of the sections that the
   narrowing and the other conditions (validity, trust, readable bundles)
   let through (`narrowedIds`, `packages/retrieval/src/postgres-index.ts`).
   Both parts get them as the condition `id = ANY(…)`. For the full-text
   search this is a condition on one column, which pg_search takes into its
   own scan: it keeps its best hits among the sections let through, and is
   complete for every narrowing.

2. **The vector part goes in these steps** (`narrowedVectorKeys`):
   1. The number of ids from point 1 decides how many sections the index
      must find: as many as the search wants (50; with the shortened search
      vector 200), or all of them when there are fewer.
   2. The server asks the HNSW index, with the iterative scan switched on,
      for the nearest sections among these ids. The index reads on until it
      has found enough, or until it has read `maxScanTuples` sections. For
      this one statement, reading the whole partition and sorting are
      switched off (`enable_seqscan`, `enable_sort`), so the planner takes
      the index whatever it estimates; the final sort of the candidates
      found still runs.
   3. Found enough: done.
   4. Found too few, and at most `exactLimit` sections let through, or the
      caller asked for `thorough`: the request is compared with every one
      of them (exact, complete).
   5. Found too few, and more than `exactLimit` let through: the sections
      found are the result, and the answer says so (`vector_incomplete` from
      the index and in the answer to an agent, `meaning_incomplete` to the
      editor). Nothing is started and cut off; the number is known before
      step 2.

3. **Two settings,** because every customer's knowledge base differs:
   `TAFLUX_VECTOR_MAX_SCAN_TUPLES` (default 20 000, pgvector's own) and
   `TAFLUX_VECTOR_EXACT_LIMIT` (default 20 000, the same, so a search not
   asked to be thorough handles at most about twice that many sections).
   Both values are estimates, not measured.

4. **The editor asks when something may be missing.** In two cases the
   list, or the empty page in its place, shows a question with a button:
   when the answer says `meaning_incomplete`, and when a search by meaning
   with filters shows nothing at all (decided by the user after a test in
   the demo: «Grundwasserspiegel ordner:brandschutz» had compared every
   section of the folder, none was near enough to be shown, and the person
   still wanted to see the nearest). Texts: de-CH «Ist das Gesuchte nicht dabei?» / «Gründlicher suchen»,
   en-US «Not what you were looking for?» / «Search more thoroughly», it-CH
   «Non trovi quello che cerchi?» / «Cerca in modo più approfondito», fr-CH
   «Ce que tu cherches n’y est pas ?» / «Chercher plus en profondeur». The
   button sends the same query again with `thorough`: every section the
   filters let through is compared, and if the list would still show
   nothing, it shows the sections nearest by meaning also below the bound
   for hits by meaning only (cosine 0.35), under «Bedeutungssuche».
   A new word or filter searches the usual way again. `find_sections` gets
   the input `thorough` (editor only).

5. **Agents may narrow to up to five folders.** `search_knowledge` gets the
   inputs `folders` (1 to 5 paths from the repository root; a section counts
   when its file lies in one of them) and `thorough`. Slashes at the start
   and end of a folder are ignored, duplicates dropped, and a folder name
   ends at a slash: `klein` does not take in `kleiner/`. The answer says
   `vector_incomplete`, with a line in the text that tells the agent to ask
   again with `thorough: true`. A folder the person may not read finds
   nothing, exactly like a folder that does not exist, so the answer tells
   nothing about it. The tool's entry in the table of reader checks stays as
   it is (no input checked before the tool, output filtered), like the
   `prefix` of `list_notes`: the folders choose within what the person may
   read and open nothing.

## Considered Options

**Always the exact way for a narrowed search** (as before). Complete, but a
filter that lets through hundreds of thousands of sections compares every
one, in every search with that filter. Rejected.

**HNSW only, and a button that repeats the search with the iterative scan**
(the draft, Entscheid 4). A small folder would come back nearly empty until
the person presses the button, and she cannot tell when to press it.
Rejected.

**The exact way at once for a small narrowing** (below a number N of
sections). It would save only the index pass that finds too few, which costs
milliseconds, and needs one more setting. Rejected by the user.

**No limit for the exact comparison.** A filter that does not fit the request
(the folder «Statik», the request «Kantine Menüplan») would compare every
section of a large folder, for nothing. Rejected; the person or agent
decides instead.

**A time limit for the exact comparison** (`statement_timeout`). Hits would
be missing without anyone being told. Rejected.

**More hits from the full-text search** (a higher `limit` for pg_search). It
would only move the gap: with one more better section in another bundle the
sought one would be lost again. Rejected in favour of point 1.

**One folder for agents** (`folder`). Rejected by the user in favour of up to
five.

**The folder names in the vectors** (HNSW over folder and file names). A
folder is a condition on the path, not a meaning; in the vector it would
move every section of a folder named «Brandschutz» closer to every request
about fire. Rejected.

## Consequences

- A narrowed search is fast for large folders and complete for small ones.
  Unasked, it reads at most `maxScanTuples` sections in the index and
  compares at most `exactLimit` sections one by one; its worst case is a
  folder of just under `exactLimit` sections and a request far from it.
  Above that limit, every section is compared only when the person presses
  «Gründlicher suchen» or the agent asks with `thorough`; that search costs
  what every narrowed search cost before, plus one pass through the index.
- The full-text search is complete for every narrowing. The vector part of a
  narrowed search may now, like a search without narrowing, miss a section
  the HNSW index does not reach; before, it was always complete.
- The person in the editor and the agent learn when the search by meaning
  may be incomplete, and decide themselves whether to search more
  thoroughly.
- An agent's client receives fewer hits from folders the person did not
  ask about.
- Reading the ids costs one statement per narrowed search; for a filter that
  lets through hundreds of thousands of sections, the list of ids is that
  long, as the list of pairs was before.
- The planner switches for one statement depend on how PostgreSQL and
  pgvector weigh plans. An update of either must keep the test of the
  narrowed search green (`narrowed-vector-search.test.ts`).
- **Revisit** when the exact comparison at the limit proves too slow, or when
  pgvector searches a filtered HNSW index completely on its own.

## References

- Code: `packages/retrieval/src/postgres-index.ts` (`narrowedIds`,
  `narrowedVectorKeys`, `bm25Keys`, `narrowingSql`),
  `packages/mcp-server/src/operations/search-index.ts` (`folderPrefixes`,
  `configuredVectorTuning`), `packages/mcp-server/src/tools/notes.ts`
  (`search_knowledge`), `packages/mcp-server/src/tools/lists.ts` and
  `packages/mcp-server/src/operations/find-sections.ts` (`thorough`,
  `meaning_incomplete`), `packages/editor/src/lib/use-found-rows.ts`,
  `packages/editor/src/panels/ResultList.tsx`,
  `packages/editor/src/locales/*.json`
- Tests: `packages/retrieval/test/narrowed-vector-search.test.ts`,
  `packages/mcp-server/test/search-knowledge-folders.test.ts`,
  `packages/mcp-server/test/find-sections-meaning.test.ts`,
  `packages/editor/test/use-found-rows-meaning.test.ts`,
  `packages/editor/test/thorough-search.test.tsx`
- Settings: [`INSTALL.md`](../../INSTALL.md), «Wo der Suchindex liegt»
- pgvector, iterative index scans:
  <https://github.com/pgvector/pgvector#iterative-index-scans>
