# Roadmap to the end of 2026

What comes next, and in which order. A step is removed from this file as
soon as it is covered in an ADR or a commit. (only the reference to the ADR is kept)

How taflux works today is described in the [technical documentation](docs/technical/index.md); what is
missing before real use, in [Risks and open points](docs/technical/quality/risks.md).

## Where taflux stands

- Notes live in git. One indexer reads the committed notes and writes one
  search database per trust space; the endpoints (editor, local agent,
  cloud agent) only read.
- The search table has one partition per set of reader groups (ADR 0071). A search combines
  full-text search (BM25) and vector search; agents' searches are reranked.
- Writes to a repository run one after the other and commit without git's
  index.
- Measured with 1 000 000 notes: the design holds, except for a person who
  may read very many bundles. A search over 1 000 readable bundles took
  about 6 seconds. ADR 0071 removed the cause; it has not been measured again
  ([Quality](docs/technical/quality/quality.md#what-has-changed-since-the-large-measurement)).

## Next steps

| # | Step | Why at this position |
| --- | --- | --- |
| 1 | Partition the search by reader groups | The largest measured problem. Steps 2, 4 and 5 build on the new search table; done first, nothing in them is built twice. |
| 2 | Edge lookups without reading every partition | Same cause as step 1. Built before step 1, its fix (a bundle column) would be replaced by the reader groups. |
| 3 | Cloud endpoint on a host of its own | Decided, small, independent of step 1. Needed for any deployment with a DMZ. It replaces two shared files by HTTPS transfers. |
| 4 | Protection zones: separate knowledge bases, joint queries | Decided in large part. It changes the indexer and the endpoints that steps 1 to 3 change first, and reuses the HTTPS transfers of step 3. Medium. |
| 5 | Personal area | A feature on top of step 1, with no gain in security; therefore after the deployment steps. |
| 6 | Limit the growth of file headers | Becomes a problem only after years of confirmations. It changes the check before each commit, a safety-critical place. |
| 7 | Edge suggestions by a language model | Replaces the staleness proposals of ADR 0079 and 0080; suggestions with their type, accepted or rejected by people. |

### 1. Partition the search by reader groups

Decided in [ADR 0071](docs/adr/0071-search-table-partitioned-by-reader-groups.md)  and built.

### 2. Edge lookups without reading every partition

Decided in [ADR 0074](docs/adr/0074-edge-ends-and-section-lookups-read-only-their-partitions.md) and built.

### 3. Cloud endpoint on a host of its own

Decided in [ADR 0083](docs/adr/0083-cloud-endpoint-on-a-host-of-its-own-inside-fetches-over-https.md)
(transfers over HTTPS, no model for a write-only endpoint) and
[ADR 0084](docs/adr/0084-hosts-set-up-with-compose-cloud-init-and-scripts.md)
(setting up the hosts). Built: the scripts, cloud-init files and
hardened Compose files of ADR 0084. Not tested yet. Described in
[One server or several](docs/technical/deployment/one-or-several-servers.md).

### 4. Protection zones: separate knowledge bases, joint queries

**The joint search is NOT built yet.** Separate zones that know nothing of each
other are possible today. Described in
[Protection zone](docs/technical/glossary/protection-zone.md) and, from the point of view
of a company, in
[Company divisions with several zones](docs/technical/ux/usage-contexts/corporate-divisions-several-zones.md).
The details are in the [design](docs/entwurf/separate-repositories-joint-queries.md).

A company runs one to five protection zones (recommended two or three),
for example «management» and «non-management». Each zone has its own git
repository, indexer, editor and PostgreSQL server, so that a programming
error or a stolen password in one zone cannot reach another. Inside a zone,
reader groups separate the people; they are filtered, not protected. The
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

Decided in [ADR 0078](docs/adr/0078-my-area-a-bundle-read-by-one-person.md) and built.

### 6. Limit the growth of file headers

Decided in [ADR 0082](docs/adr/0082-confirmation-list-keeps-only-entries-a-fixed-rule-selects.md) and built.

### 7. Edge suggestions by a language model

Decided in [ADR 0085](docs/adr/0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md) and built. Described in
[Suggester](docs/technical/building-blocks/suggester.md).

## Smaller open items

- **Baseline measurement:** 100 bundles × 10 000 notes, as a further data
  point next to the 1 000 000-note measurement (about 46 GB of disk). Best
  before step 1.
- **`/dev/shm` of the database container is 64 MB:** building an HNSW
  index in parallel needs more. Check `shm_size` for full passes.

## Ideas, not planned

- **Named reader groups:** a set of groups is named once and assigned to
  bundles, instead of listing groups. Only if the count from step 1 shows
  that subsets of groups create many partitions.
- **Archived bundles:** a flag that takes a bundle out of the search over
  all bundles; searching inside the bundle stays possible, and the flag can
  be removed again.
- **Compressed file system** (ZFS or Btrfs with lz4 or zstd) under
  PostgreSQL's data folder: PostgreSQL compresses only single large values,
  not tables and indexes.
