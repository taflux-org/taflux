# Roadmap to the end of 2026

What comes next, and in which order. A step is removed from this file as
soon as it is covered in an ADR or a commit. (only the reference to the ADR is kept)

How taflux works today is described in the [technical documentation](docs/technical/index.md); what is
missing before real use, in [Risks and open points](docs/technical/quality/risks.md).

## Where taflux stands

- Notes live in git. One index service reads the committed notes and writes one
  search database per trust space; the endpoints (editor, local agent,
  cloud agent) only read the databases.
- The search table has one partition per set of reader groups. A search combines
  word search (BM25) and search by meaning; agents' searches are reranked.
- Writes to a repository run one after the other and commit without git's
  index.
- Measured with 1 000 000 notes: the design holds, except for a person who
  may read very many bundles. A search over 1 000 readable bundles took
  about 9 seconds ([ADR 0070](docs/adr/0070-planungsgroesse-1-000-000-notizen-gemessen.md)). ADR 0071
  removed the cause; it has not been measured again
  ([Quality](docs/technical/quality/quality.md#what-has-changed-since-the-large-measurement)).

## Built

| Step | Decided in | Former number |
| --- | --- | --- |
| Partition the search by reader groups | [ADR 0071](docs/adr/0071-search-table-partitioned-by-reader-groups.md) | 1 |
| Edge lookups without reading every partition | [ADR 0074](docs/adr/0074-edge-ends-and-section-lookups-read-only-their-partitions.md) | 2 |
| Personal area | [ADR 0078](docs/adr/0078-my-area-a-bundle-read-by-one-person.md) | 5 |
| Limit the growth of file headers | [ADR 0082](docs/adr/0082-confirmation-list-keeps-only-entries-a-fixed-rule-selects.md) | 6 |
| Cloud endpoint on a host of its own: transfers over HTTPS | [ADR 0083](docs/adr/0083-cloud-endpoint-on-a-host-of-its-own-inside-fetches-over-https.md) | 3 |
| Edge suggestions by a language model | [ADR 0085](docs/adr/0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md) | 7 |

## Next steps

| # | Step | Why at this position |
| --- | --- | --- |
| 1 | Set up the hosts for the cloud endpoint | The code is built, but nobody has run it on two hosts yet. Needed for any deployment with a DMZ. |
| 2 | Protection zones: joint queries over separate knowledge bases | Decided in large part. It reuses the HTTPS transfers of ADR 0083. Medium. |

### 1. Set up the hosts for the cloud endpoint

Decided in [ADR 0084](docs/adr/0084-hosts-set-up-with-compose-cloud-init-and-scripts.md): one hardened Compose file
per host, cloud-init files and scripts. These files are not in this repository, and the setup has not been tested.
Described in [One server or several](docs/technical/deployment/one-or-several-servers.md).

### 2. Protection zones: separate knowledge bases, joint queries

**The joint search is NOT built yet.** Separate zones that know nothing of each
other are possible today. Described in
[Protection zone](docs/technical/glossary/protection-zone.md) and, from the point of view
of a company, in
[Company divisions with several zones](docs/technical/ux/usage-contexts/corporate-divisions-several-zones.md).
The details are in the [design](docs/entwurf/separate-repositories-joint-queries.md).

1. Throwaway test: does node-postgres pass a `search_path` in the
   connection URL? It decides how each source gets a schema of its own.
2. ADR, GitHub issues, build; a documented procedure for splitting an
   existing repository into zones.

## Smaller open items

The items with a link have a note in German with the effort and the best time:

| Item | Best time |
| --- | --- |
| [Contrast of the light grey text](docs/further_dev/kontrast-der-hellgrauen-schrift.md) | now |
| [Hints about maintenance promise too much](docs/further_dev/hinweistexte-zur-pflege.md) | now, at the latest before the first real users |
| [Retention period for the audit log](docs/further_dev/audit-log-aufbewahrungsfrist.md): 10 years | before real people use taflux |
| [Show all deliveries of the cloud endpoint](docs/further_dev/auslieferungen-vollstaendig-anzeigen.md) | before the cloud endpoint may search, together with the retention period |
| [Confirm only the text the person has seen](docs/further_dev/bestaetigen-was-man-gesehen-hat.md) | before several people or writing agents use taflux |
| [Consent for an embedding model at a provider](docs/further_dev/zustimmung-fuer-externes-embedding.md) | before such a model is used for the first time |
| Measure again: 100 bundles × 10 000 notes, next to the measurement with 1 000 000 notes (about 46 GB of disk) | before a very large knowledge base goes live |
| `/dev/shm` of the database container is 64 MB: building an HNSW index in parallel needs more. Check `shm_size` for full passes. | together with the measurement |

## Ideas, not planned

- **Named reader groups:** a set of groups is named once and assigned to
  bundles, instead of listing groups. Only if it turns out
  that subsets of groups create many partitions.
- **Archived bundles:** a flag that takes a bundle out of the search over
  all bundles; searching inside the bundle stays possible, and the flag can
  be removed again.
- **Compressed file system** (ZFS or Btrfs with lz4 or zstd) under
  PostgreSQL's data folder: PostgreSQL compresses only single large values,
  not tables and indexes.
