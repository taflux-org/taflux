# Draft: Separate knowledge bases, joint queries

*Draft of 2026-12-01: several repositories, each with its own indexer and
its own databases, and one endpoint that reads several of them. Nothing is
built. The questions in §6 are decided, each as recommended; the
decisions are listed in §9. A decision would go into a new ADR. It touches
[ADR 0007](../adr/0007-indexdienst-ein-schreiber-endpunkte-lesen.md)
(one indexer writes, endpoints read),
[ADR 0008](../adr/0008-partitionierung-nach-bundle.md) (partitions per
bundle) and
[ADR 0031](../adr/0031-cloud-endpunkt-ohne-geschlossenen-bestand.md)
(cloud endpoint without closed knowledge). The cloud endpoint on a host of
its own is a separate draft:
[`cloud-endpoint-own-host.md`](cloud-endpoint-own-host.md).*

<a id="tfx-61807be"></a>
## 1. Why

Two goals:

1. **Security by separation.** Today one knowledge base holds everything,
   and the bundles' reader groups and the trust spaces' filters decide who
   sees what. A programming error in one of those checks, or a leak of one
   database password, can expose everything the process or the role can
   reach. If the notes of the management board (Geschäftsleitung, here
   «board») live in a repository of their own, read by an indexer of their
   own, and written into databases that no other endpoint has a password
   for, then an error elsewhere cannot reach them. The point is that the
   boundary is drawn by **credentials and hosts**, not by filter code.
2. **A wider range of use.** A medium-sized company may have about ten git
   repositories. The head of development should reach seven of them through
   one endpoint, the board all ten, an ordinary employee two.

Example used in this draft:

| Audience | Repositories it reads |
| --- | --- |
| board | all 10, including `board` |
| dev-lead | 7 (`dev-a` … `dev-e`, `platform`, `company-handbook`) |
| developer_a | 3 (`dev-a`, `platform`, `company-handbook`) |
| staff | 2 (`company-handbook`, `platform`) |


**Out of scope:** the editor across several repositories (a person who
reviews notes of two repositories uses two editors for now, see §6.10);
one database shared by several indexers (§2.3); the cloud endpoint on a
host of its own (its own draft [cloud-endpoint-own-host.md](cloud-endpoint-own-host.md)).

<a id="tfx-62662e2"></a>
## 2. Starting point (checked 2026-12-01)

<a id="tfx-63789e5"></a>
### 2.1 One indexer, one repository, several spaces

- The indexer reads exactly one repository (`TAFLUX_BUNDLE_ROOT`,
  `packages/mcp-server/src/bin/indexer.ts` line 92) and writes one database
  per trust space (`TAFLUX_PG_URL_<NAME>`, lines 50–68). The first space is
  the most closed one; its database also holds the directory
  (`catalog`), the vector cache (schema `cache`) and the edge cache
  (`indexer/indexer.ts` lines 282–286, 452).
- An endpoint reads exactly one database (`TAFLUX_PG_URL`,
  `indexer/wiring.ts` line 134). A filtering endpoint without the folder
  reads the metadata (`schema/`, the bundle manifests) from the table
  `meta_files` of that database (`DbMetaFileSystem`,
  `inbox/cloud-endpoint.ts` line 47).

So «several indexers, each with its own repository and databases» works
today, side by side. «One endpoint over several of them» does not.

<a id="tfx-6566011"></a>
### 2.2 What ties a database to one repository

- The tables `docs` and `edges` name a section by its file path, without the
  repository (`retrieval/src/postgres-index.ts` lines 474–476, 525–529).
- A database remembers one indexed commit (`indexed_commit`, lines 442,
  770, 1017).
- The nightly comparison of a filtering database with git (Absicherung 2)
  deletes every row whose file is not in the indexer's own git
  (`indexer/indexer.ts` lines 2271 ff., reason «file not in git»).
- The directory has a column `repo_id` (`retrieval/src/catalog.ts`
  lines 117–132), but only `main` is ever entered (line 299).

<a id="tfx-6ae0eb1"></a>
### 2.3 Why not one database for all repositories

Two indexers writing the same database would overwrite each other's rows
(same paths), disagree on the indexed commit, and delete each other's rows
every night. Making that work means a repository column in `docs` and
`edges`, a commit per repository and a comparison per repository: the
largest change of all variants, and it puts several repositories back into
one place, against goal 1. Not pursued here.

<a id="tfx-6d58a74"></a>
### 2.4 Database roles and names

- One writing role, `taflux_indexer`, owns every search database
  (`docker/postgres/roles.sh` line 30). Two indexers with that role could
  each write the other's databases.
- The reading role is named like its database (`roles.sh` lines 42–43), and
  only the two names `taflux_closed` and `taflux_cloud` are accepted
  (`roles.sh` lines 44–48, `init-spaces.sh` lines 27–32).
- The rights of the reading role are set by the indexer in the schema
  `public` only, for the role named like the current database
  (`READER_RIGHTS_SQL`, `postgres-index.ts` line 2318 ff.); `roles.sh`
  grants `USAGE` on `public` only (lines 74–76).

<a id="tfx-71edf27"></a>
### 2.5 Ids across repositories

- A bundle id is `bnd_` plus 6 random hex digits, unique only within its
  repository (`knowledge-store/src/bundles.ts` lines 268–273). Across ten
  repositories two bundles can get the same id.
- A section id `sec-…` is unique within its note; a section is addressed by
  file and id.
- An edge target is `sec-…` or `bnd_…:sec-…` (`knowledge-store/src/gate.ts`
  lines 297, 387): there is no way to name another repository.

<a id="tfx-767ab75"></a>
## 3. Target picture

- **Per repository:** its own git, its own editor backend, its own indexer,
  its own most closed database, its own **writing role**. The indexer of
  `board` runs on a host the other indexers cannot reach.
- **Per audience:** one filtering trust space of the same name in every
  repository the audience reads (`board`, `dev-lead`, `staff`). The indexer
  of each repository writes the admitted sections of its repository for
  that audience (§4 says where).
- **Per audience one endpoint** with a list of sources: for each repository
  it reads, where its data lie and with which reading role. It asks every
  source, merges the hits (§6.4), and answers.

```
 repo dev-a ── indexer dev-a ──┬─▶ dev-lead / dev-a ─┐
 repo dev-b ── indexer dev-b ──┼─▶ dev-lead / dev-b ─┼─▶ endpoint dev-lead
  …                            │        …            │
 repo board ── indexer board ──┴─▶ board / board ────┴─▶ endpoint board
                 (only on the board host)                (reads all 10)
```

What this buys, and what not:

| Threat | Today | Target |
| --- | --- | --- |
| a filter error in one indexer | can put any note of the one repository into a filtering database | can put only notes of **its** repository into a database |
| an error in the `staff` endpoint | reads what its database holds | the same, but its database holds nothing of `board`, and it has no password for `board`'s data |
| a leaked password of a reading role | that space's database | that audience's data, from the repositories it reads |
| a person with access to git (admin of `dev-a`) | the whole history of everything | the history of `dev-a` |
| an error in the joint endpoint of `board` | — | mixes data within the board's own audience; no leak to others |
| superuser of a shared PostgreSQL server | everything on it | everything on it: hence one server per protection zone (§6.1) |

<a id="tfx-7aeacea"></a>
## 4. Where an audience's data lie

The user asked to check two schemas. A schema in PostgreSQL is a namespace
inside one database: two schemas can hold tables of the same name, and a
role sees a schema only with `USAGE` on it.

- **S1. One database per (repository, audience).** `dev-lead` reads 7
  databases. *In code:* nothing new for the indexer; `roles.sh` and
  `init-spaces.sh` must accept other names than `taflux_closed` and
  `taflux_cloud`, and one writing role per indexer. *Count:* 10 repositories
  × 3 audiences = up to 30 filtering databases plus 10 most closed ones.
- **S2. One database per audience, one schema per repository in it.**
  `dev-lead` is one database with seven schemas `dev_a` … `company_handbook`. The
  writing role of indexer `dev-a` owns schema `dev_a` and nothing else; the
  reading role `dev_lead` has `USAGE` and `SELECT` on all seven.
  *In code:* the tables of a filtering database are all unqualified (`docs`,
  `edges`, `taflux_meta`, `meta_files`, `term_usage`, `delivery_omissions`);
  the fixed schemas `catalog` and `cache` live only in the most closed
  database (§2.1), which stays per repository. So the indexer can write
  into a schema by its `search_path` (the list of schemas PostgreSQL looks
  in for an unqualified name), set in the connection URL
  (`?options=-c%20search_path%3Ddev_a,public`; `public` stays in the list,
  because the extensions `vector` and `pg_search` live there). Simpler
  still: if the schema has the same name as the writing role, the default
  `search_path` (`"$user", public`) finds it without any option. What has
  to change: `READER_RIGHTS_SQL` (it revokes in `public` and names the role
  after the database, §2.4) and `roles.sh` (it grants `USAGE` on `public`
  only). Whether `node-postgres` passes `options` in the URL needs one
  throwaway test.
- **S3. One database per repository, one schema per audience.** The reading
  roles of `staff` and `board` would connect to the same database and be
  separated only by grants. That is the weakest separation between
  audiences, the one that matters most.

Separation compared: separate servers > separate databases on one server
> schemas in one database. In S2 the schemas separate repositories **within
one audience**, whose reader may read all of them anyway; what has to stay
apart there is only the writing side (indexer `dev-a` must not write
`dev_b`), and schema ownership does that. The boundary between audiences
stays a database boundary, and for `board` a server boundary.

**Recommendation: S2 for an audience that reads many repositories, with one
PostgreSQL server per protection zone** (the `board` databases on a server
of their own). S1 is the fallback if the throwaway test on `search_path`
fails.

<a id="tfx-7f54ba6"></a>
## 5. What stays as it is

- Within one repository nothing changes: bundles, reader groups, trust
  spaces, quarantine, takeover, the nightly comparison, the rolling check.
- The indexer still reads one repository. It writes more targets (one per
  audience that reads its repository), as it writes several spaces today.
- An endpoint over **one** source behaves exactly as today.

<a id="tfx-9aa110e"></a>
## 6. Open questions

Each has at least two approaches and a recommendation. Gaps are allowed
where noted.

<a id="tfx-9b0b0ef"></a>
### 6.1 Storage layout

See §4. **Recommendation: S2, one server per protection zone.**

<a id="tfx-aa1298e"></a>
### 6.2 Metadata from several sources

An endpoint needs the metadata for several jobs: the vocabulary (types,
tags, relations, synonyms) to read filters like `type: decision`, the trust
spaces to know its own ceiling, the bundle manifests for the reader groups
and the names of bundles. Today it reads them from `meta_files` of its one
database. With seven sources there are seven copies, and they can differ.

- **M1. Metadata per repository, used per repository.** Each hit is
  judged with the metadata of its own source; a filter `type: decision` is
  translated per source with that source's vocabulary (a synonym in one
  repository may be a type of its own in another). `list_vocabulary`
  answers per repository. *Cost:* every tool that reads the vocabulary must
  know the source; an agent sees seven vocabularies.
- **M2. One shared vocabulary for all repositories.** The folder `schema/`
  (vocabulary, trust spaces) comes from one place: a repository of its own
  (`taflux-schema`) that the others include, for example as a git
  submodule, or that a deployment copies into each. Each indexer writes a
  hash of its `schema/` into `taflux_meta`; the joint endpoint refuses a
  source whose hash differs from the others (fail-closed: it would
  otherwise read filters with the wrong vocabulary). *Cost:* the vocabulary
  is changed in one place for the whole company; a repository cannot add a
  term alone.
- **M3. Merge at the endpoint.** The union of all terms; a term defined
  differently in two repositories is shown qualified by repository
  (`dev-a:decision`). *Cost:* rules for every conflict; the most code.

Bundle manifests are a different matter: they belong to one repository by
nature (they describe its folders), so they stay per repository under every
variant.

**Recommendation: M2 for `schema/`** (vocabulary and trust spaces are a
company decision, and the ceiling of an audience must mean the same in
every repository), **manifests per repository.** M1 as the fallback for a
repository that must keep its own vocabulary.

<a id="tfx-ac96a85"></a>
### 6.3 Addressing: which repository does a hit come from?

A hit today is `file` + `section_id`. With several sources the same path
can exist in two repositories, and bundle ids can collide (§2.5). An agent
that asks for a hit's full text later (`get_section` and others) must name
the repository.

- **A1. A field `repo` in every result and in every tool that takes a
  file.** *Cost:* a change to the tool schemas in `tools.ts`, which
  `arbeitsweise.md` §7 lists as safety-critical (every input field is a
  promise to the caller); it needs the user's explicit consent.
- **A2. The repository as a prefix of the path** (`@dev-a/projects/x.md`).
  New names allow only lowercase letters, digits, `-` and `_` (ADR 0063),
  so a new folder cannot start with `@`; whether an existing folder in some
  repository does must be checked before the prefix is called unambiguous. *Cost:* no new field, but every tool must strip and check the
  prefix, and an agent can build a path to a repository its endpoint does
  not read; that must be refused (fail-closed) in one place before any
  read.

**Recommendation: A2**, with the check in one place before every tool, and
a test that a prefix of an unread repository is refused. It changes no
input schema. If the user prefers an explicit field, A1.

<a id="tfx-fcf693f"></a>
### 6.4 Merging the hit lists

Today the endpoint fuses the full-text and the vector hits of one database
with Reciprocal Rank Fusion (RRF, combines ranked lists by their ranks only,
`retrieval/src/rrf.ts`, `RRF_K = 60`) and reranks the head (ADR 0041).
Scores of two databases are not comparable: BM25 depends on the word
statistics of each corpus.

- **R1. Per source the usual search without reranking, then RRF over the
  sources, then one reranking of the merged head.** The reranker scores
  question and text directly, so its scores are comparable across sources.
- **R2. Per source the full search with reranking, then sort by the
  reranker score.** *Cost:* one reranker call per source (seven times the
  load for `dev-lead`).
- **R3. Round robin:** the best of each source in turn. *Cost:* a weak
  repository gets as many places as a strong one.

**Recommendation: R1.** The question is embedded once (all sources use the
same model, as today every space must), the sources are asked in parallel.

<a id="tfx-c56f5a5"></a>
### 6.5 Trust spaces across repositories

An audience is a trust space defined in each repository it reads. Its
ceiling (the highest classification it admits) may differ per repository:
`board` may admit `confidential` from `board` and `internal` from
`dev-a`. Today a trust space filters by classification and confirmation
only, not by bundle (`knowledge-store/src/trust-spaces.ts` lines 65,
183–193).

- **T1. Defined in the shared `schema/` (M2), the same ceiling
  everywhere.** Simple; but no per-repository ceiling.
- **T2. Defined per repository; the joint endpoint only checks that the
  space exists in every source** and that the name matches. *Cost:* a
  person must keep ten definitions in line.
- **T3. Name and existence shared (M2), ceiling per repository** in a
  small file of the repository (`schema/space-ceilings.md`). *Cost:* one
  more file and its parser.

**Recommendation: T1 to start**; T3 when a real case needs a different
ceiling per repository.

<a id="tfx-ccfaa96"></a>
### 6.6 Into which repository does a new note go?

A filtering endpoint writes new notes into an inbox repository; the editor
backend of the main repository takes them over (ADR 0031). With several
repositories behind one endpoint, someone must say which one. The user
knows this better than an algorithm.

- **N1. The caller says it.** `create_section` takes the target
  repository, in the form chosen in §6.3 (with A2 as the prefix of
  `target_bundle`, for example `@dev-a/projects`). One inbox repository per
  (endpoint, repository); the editor backend of `dev-a` lists only the
  inboxes meant for `dev-a` in `TAFLUX_INBOX_SOURCES`, so it never sees a
  note meant for `board`. Without a target the call is refused, with the
  list of repositories the endpoint may write into.
- **N2. One joint inbox; a person files the note into a repository** when
  releasing it from quarantine. *Cost:* an editor that sees the joint inbox
  and can write into several repositories (out of scope, §1); until filing,
  the note sits where people of several repositories can see it.
- **N3. A default repository per endpoint** (for `board`: `board`).
  *Cost:* notes meant elsewhere land in the wrong repository and must be
  moved by hand across repositories.

**Recommendation: N1**, with no default: a missing target is refused, not
guessed.

<a id="tfx-cdc4967"></a>
### 6.7 Edges across two repositories

An edge (`supersedes`, `contradiction`, …) between sections of two
repositories. A gap is acceptable here.

- **E1. Not supported.** An edge ends at the repository boundary; a
  mention of a section elsewhere is plain text. The commit gate keeps
  refusing a target with a repository in it (§2.5). Contradictions across
  repositories are not detected.
- **E2. Allowed, not kept consistent.** An edge may name
  `@dev-a/bnd_…:sec-…`; nobody checks that the target exists, nobody
  repairs it when the target moves; a dangling edge is shown as dangling
  (the editor knows the state already) and fixed by hand. The nightly
  comparison ignores it.
- **E3. Fully kept**, as within a repository. *Cost:* every indexer must
  read the other repositories' directories: against goal 1.

**Recommendation: E1 now.** E2 later if a real need appears.

<a id="tfx-d8331bd"></a>
### 6.8 What the endpoint withheld, counted

A filtering endpoint reports how many sections its space withheld
(the count requests, `indexer/deferred-counts.ts`). With seven sources there
are seven indexers to count.

- **W1. One request per source**, each indexer answers into its own
  database or schema; the endpoint adds up the answers and waits at most
  2 s for all of them; a missing answer makes the whole count «not
  checked».
- **W2. Counts per repository in the answer** («dev-a: 3 withheld,
  dev-b: not checked»). *Cost:* longer answers; it tells the agent which
  repositories hold something it may not see, which may itself say too
  much.

**Recommendation: W1.** It says no more than today.

<a id="tfx-d951191"></a>
### 6.9 A source does not answer

One of seven databases is down.

- **F1. Answer with the other six and say so** («dev-c was not searched»).
- **F2. Refuse the whole search.**

**Recommendation: F1.** No data leaks either way; F1 keeps the endpoint
useful and does not hide the gap.

<a id="tfx-eeea059"></a>
### 6.10 People in the editor

The editor works on one repository (its backend has one
`TAFLUX_BUNDLE_ROOT`). A board member who reviews notes of `board` and
`dev-a` uses two editors.

- **P1. One editor per repository**, linked from a start page. No code.
- **P2. An editor over several repositories.** A project of its own.

**Recommendation: P1** for now; P2 is not part of this draft.

<a id="tfx-f7738dd"></a>
## 7. What changes

**Code:**

1. Endpoint: a list of sources instead of one `TAFLUX_PG_URL`
   (for example `TAFLUX_PG_URL_<REPO>` per source), parallel search,
   merge (§6.4), the repository in each hit (§6.3), the check that refuses
   an unread repository.
2. Metadata: the `schema/` hash in `taflux_meta` and the endpoint's check
   (§6.2 M2).
3. `create_section` on a joint endpoint: the target repository (§6.6 N1).
4. S2 only: `READER_RIGHTS_SQL` per schema and per configured reading role;
   `roles.sh` and `init-spaces.sh` for free names, one writing role per
   indexer, `USAGE` per schema.
5. Tests, among them: the `staff` endpoint cannot read a schema of `board`
   even with a path naming it (and **does** read its own, in the same test,
   `arbeitsweise.md` §5); indexer `dev-a` cannot write schema `dev_b`; a
   source with a different `schema/` hash is refused; the leak tests
   (`pnpm test:leak`) with two repositories.

**Operations:** one indexer and one editor backend per repository, the
roles and databases per §4, a server for the `board` zone, the shared
`schema/` repository (M2).

<a id="tfx-f7fae74"></a>
## 8. Effort (estimated, not measured)

Medium to large. The endpoint changes (sources, merge, addressing, target
repository) are the bulk; the database side under S2 is small (rights and
roles). Edges across repositories (E1) and a multi-repository editor (P1)
add nothing. The tool schemas need the user's consent if §6.3 picks A1.

<a id="tfx-f9eec89"></a>
## 9. Decisions

1. **Storage (§4, §6.1).** Decided as recommended: **S2**, one database per
   audience with one schema per repository, one PostgreSQL server per
   protection zone; S1 if the `search_path` test fails.
2. **Metadata (§6.2).** Decided as recommended: **M2**, one shared `schema/` for
   all repositories, checked by hash; manifests per repository.
3. **Addressing (§6.3).** Decided as recommended: **A2**, the repository as a path
   prefix `@<repo>/`, checked in one place; the tool schemas stay
   unchanged (A1, a new field, is not chosen).
4. **Merging (§6.4).** Decided as recommended: **R1**, RRF over the sources, one
   reranking.
5. **Trust spaces (§6.5).** Decided as recommended: **T1**, one definition in the
   shared `schema/`.
6. **Target repository of a new note (§6.6).** Decided as recommended: **N1**, the
   caller names it; without it the call is refused.
7. **Edges across repositories (§6.7).** Decided as recommended: **E1**, none.
8. **Counts (§6.8).** Decided as recommended: **W1**, one total.
9. **A source down (§6.9).** Decided as recommended: **F1**, answer and say which
   was missing.
10. **Editor (§6.10).** Decided as recommended: **P1**, one editor per repository.
