# Roadmap to the end of 2026

What comes next, and in which order. A step is removed from this file as
soon as it is covered in an ADR or a commit. (only the reference to the ADR is kept)

## Where taflux stands

- Notes live in git. One indexer reads the committed notes and writes one
  search database per trust space; the endpoints (editor, local agent,
  cloud agent) only read.
- The search table has one partition per reader circle (ADR 0071). A search combines
  full-text search (BM25) and vector search; agents' searches are reranked.
- Writes to a repository run one after the other and commit without git's
  index.
- Measured with 1 000 000 notes: the design holds, except for a person who
  may read very many bundles. A search over 1 000 readable bundles takes
  about 6 seconds.

## Next steps

| # | Step | Why at this position |
| --- | --- | --- |
| 1 | Partition the search by reader circle | The largest measured problem. Steps 2, 4 and 5 build on the new search table; done first, nothing in them is built twice. |
| 2 | Edge lookups without reading every partition | Same cause as step 1. Built before step 1, its fix (a bundle column) would be replaced by the reader circle. |
| 3 | Cloud endpoint on a host of its own | Decided, small, independent of step 1. Needed for any deployment with a DMZ. It replaces two shared files by HTTPS transfers. |
| 4 | Protection zones: separate knowledge bases, joint queries | Decided in large part. It changes the indexer and the endpoints that steps 1 to 3 change first, and reuses the HTTPS transfers of step 3. Medium. |
| 5 | Personal area | A feature on top of step 1, with no gain in security; therefore after the deployment steps. |
| 6 | Limit the growth of file headers | Becomes a problem only after years of confirmations. It changes the check before each commit, a safety-critical place. |

### 1. Partition the search by reader circle

Decided in [ADR 0071](docs/adr/0071-search-table-partitioned-by-reader-circle.md).

### 2. Edge lookups without reading every partition

Decided in [ADR 0074](docs/adr/0074-edge-ends-and-section-lookups-read-only-their-partitions.md).
Open: about 1 s of `set_relation` at 1 000 bundles is still unexplained; the
timing log (`TAFLUX_TIMING`) makes a measurement at that size attributable.

### 3. Cloud endpoint on a host of its own

The cloud endpoint, its database and its gateway move to a separate host
in a DMZ. The firewall allows only connections opened from inside. Decided:

- The endpoint hands out the new commits of its inbox as a `git bundle`
  file over HTTPS with a token; the editor backend checks the file with
  `git bundle verify` before it fetches from it. No SSH daemon on the DMZ
  host.
- The indexer pulls the count requests (how many sections a search
  withheld) over HTTPS. The endpoint's database stays read-only.
- The endpoint checks tokens against an identity provider it reaches
  outward. TLS on every connection.
- A model server on the DMZ host only for endpoints that read. First a
  throwaway test: does a write-only endpoint call the model at all?
- One trust space per DMZ endpoint.
- Proof of separation: a probe from the DMZ host against the inside, and a
  check of the exported firewall rules.

Next: ADR, GitHub issues, build; rollout with Ansible.

### 4. Protection zones: separate knowledge bases, joint queries

A company runs one to five protection zones (recommended two or three),
for example «management» and «non-management». Each zone has its own git
repository, indexer, editor and PostgreSQL server, so that a programming
error or a stolen password in one zone cannot reach another. Inside a zone,
reader circles separate the people; they are filtered, not protected. The
indexer of a zone may fetch the git repository of another zone (the
fetching zone opens the connection) and writes those notes into its own
filtered databases; the management's AI endpoints then search both zones.
In the demo one model server outside the zones serves all of them.

A person's AI client gets the endpoint of one zone only, and an endpoint
writes only into its own zone: an agent with endpoints of two zones would
carry notes from one into the other.

1. Throwaway test: does node-postgres pass a `search_path` in the
   connection URL? It decides how each source gets a schema of its own.
2. ADR, GitHub issues, build; a documented procedure for splitting an
   existing repository into zones.

### 5. Personal area

A bundle whose reader circle is one person, shown as «My area» in the
editor. Only that person sees it, but it is not protected: whoever may
clone the zone's repository can read it. Sharing means moving a note into a
bundle with a larger circle. Decided: a person appears in `readers` as
`person:<id>` with the identity provider's immutable id; the area is
created only when the person asks for it; an agent acting for the person
sees it. When nobody has signed in as its only reader for N days (default
365), the operator sees it in a list and decides. The change to the check
of who may read is presented on its own before building.

### 6. Limit the growth of file headers

Each confirmation adds an entry to the section's line in the header, and
the check before a commit lets this list only grow. With 100 people over
five years that makes hundreds of entries per section. Decided rule: keep
the newest entry of each person, the newest five and the oldest human
entries, and only the newest machine entry. The check before a commit
recomputes exactly this list; the full list stays in the git history.
First measure without a time limit.

## Smaller open items

- **Baseline measurement:** 100 bundles × 10 000 notes, as a further data
  point next to the 1 000 000-note measurement (about 46 GB of disk). Best
  before step 1.
- **Load test leaves servers running:** `write.load.ts` starts the server
  through `node_modules/.bin/tsx` and stops only that launcher. Start the
  server with `node --import tsx`; check other tests that start servers
  the same way.
- **PostgreSQL cache:** `shared_buffers` is not set (default 128 MB). In
  the micro-benchmark BM25 read up to 100 000 blocks from outside it.
  Measure what a larger value brings.
- **`/dev/shm` of the database container is 64 MB:** building an HNSW
  index in parallel needs more. Check `shm_size` for full passes.
- **Very common words in BM25:** a word in nearly every section costs
  140 ms at 800 000 readable sections. Document in the operations handbook
  whether stop words (`TAFLUX_FTS_STOPWORDS`) catch such words.
- **Waiting after one's own write in the editor:** after setting an edge,
  two `find_sections` and one `directory_overview` took 1.5 to 2.2 s each in
  the demo «Ingenieurbüro» (timing log, ADR 0074). They ask with `fresh` and
  wait until the index service has read the new commit (up to 5 s). Find out
  where those seconds go (the pass, or the waiting) and whether the editor
  needs to wait for all three.
- **Similar sections in the panel «Zusammenhang»:** `RelationsPanel.tsx` asks
  `search_knowledge`, the agents' search with reranker: 2.4 to 4.6 s per
  opened section in the demo. The editor's own search goes without the
  reranker (ADR 0045); check whether this list should too, and whether the
  call is a delivery that belongs in the log of deliveries (ADR 0040).
- **Word beginnings in the word search:** a search word of 5 letters or
  more also finds the words that begin with it, through pg_search
  `fuzzy(0, t)`, weighted lower than an exact hit. «absturz» then finds
  «Absturzsicherung», «brandschutz» finds «Brandschutzpläne».
- **Nightly git maintenance:** today git packs its objects after commits on
  its own (`git maintenance run --auto`), in the middle of the work. A
  nightly run (commit-graph with path filters, incremental repack) with
  automatic maintenance switched off.
- **Translate the design of step 1 into English.**

## Ideas, not planned

- **Named reader circles:** a circle is named once and assigned to
  bundles, instead of listing groups. Only if the count from step 1 shows
  that subsets of groups create many partitions.
- **Archived bundles:** a flag that takes a bundle out of the search over
  all bundles; searching inside the bundle stays possible, and the flag can
  be removed again.
- **Compressed file system** (ZFS or Btrfs with lz4 or zstd) under
  PostgreSQL's data folder: PostgreSQL compresses only single large values,
  not tables and indexes.
