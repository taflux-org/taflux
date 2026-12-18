# Draft: Protection zones — separate knowledge bases, joint queries

*Draft of 2026-12-01, reworked on 2026-12-09 from a conversation with the
user: protection zones instead of one repository per department, one
indexer per zone, and the repository per bundle rejected (§6.13). Nothing
is built. All questions are decided; the decisions are listed in §9. A
decision would go into a new ADR. It touches
[ADR 0007](../adr/0007-indexdienst-ein-schreiber-endpunkte-lesen.md)
(one indexer writes, endpoints read),
[ADR 0008](../adr/0008-partitionierung-nach-bundle.md) (partitions per
bundle) and
[ADR 0031](../adr/0031-cloud-endpunkt-ohne-geschlossenen-bestand.md)
(cloud endpoint without closed knowledge, connections only from inside
out). The cloud endpoint on a host of its own is a separate draft:
[`cloud-endpoint-own-host.md`](cloud-endpoint-own-host.md).*

<a id="tfx-61807be"></a>
## 1. Why

Two goals:

1. **Security by separation.** Today one knowledge base holds everything,
   and the bundles' reader groups and the trust spaces' filters decide who
   sees what. A programming error in one of those checks, or a leak of one
   database password, can expose everything the process or the role can
   reach. If the notes of the management board (Geschäftsleitung, here
   «management») live in a repository of their own, read by an indexer of
   their own, and written into databases that no other endpoint has a
   password for, then an error elsewhere cannot reach them. The point is
   that the boundary is drawn by **credentials and hosts**, not by filter
   code.
2. **One view over several zones.** The management reads its own notes and
   those of the rest of the company through one endpoint.

<a id="tfx-b1aa563"></a>
### 1.1 Three levels of separation

| Level | How many | What separates it | Cost |
| --- | --- | --- | --- |
| **Protection zone** | 1 to 5, recommended 2 or 3 | its own git repository, indexer and PostgreSQL server: credentials and hosts | high, hence few |
| **Reader circle** | dozens, with personal areas hundreds | a partition of the search table, filters in taflux | almost none |
| **Bundle** | any | a folder with a manifest | none |

**Rule for operators:** an area gets a protection zone of its own when a
programming error or a stolen password must not expose it. Otherwise a
reader circle is enough. Inside a zone a reader circle is **filtered, not
protected**: whoever may clone the zone's repository reads every bundle in
it, with its history. Only the zone's administrators may clone; people work
through taflux.

Example used in this draft (picture in
[§3](#tfx-767ab75)):

| Zone | Repository | People | Reads |
| --- | --- | --- | --- |
| management | `management` | CEO | `management`, and `non-management` through the fetched copy, read-only |
| non-management | `non-management` (bundles `dev-a` … `dev-e`, `platform`, `company-handbook`, …) | developers, staff | `non-management`, separated by reader circles |

**Out of scope:** an editor across zones (§6.10); several indexers writing
the same tables (§2.3); the cloud endpoint on a host of its own (its own
draft [cloud-endpoint-own-host.md](cloud-endpoint-own-host.md)); a
repository per bundle (rejected, §6.13).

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

So «one zone with its own indexer and databases» works today. «An indexer
that also reads the repository of another zone» does not.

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
### 2.3 Why not one set of tables for two repositories

Two repositories written into the same tables would overwrite each other's
rows (same paths), disagree on the indexed commit, and delete each other's
rows every night. Making that work means a repository column in `docs` and
`edges`, a commit per repository and a comparison per repository. A schema
per repository (§4) avoids all three: each schema has its own tables, its
own indexed commit and its own nightly comparison.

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
  repository (`knowledge-store/src/bundles.ts` lines 268–273). Across two
  repositories two bundles can get the same id.
- A section id `sec-…` is unique in the whole base of one repository
  (ADR 0099); a section is addressed by file and id.
- An edge target is `sec-…` or `taflux://bnd_…/sec-…` (ADR 0098;
  `knowledge-store/src/gate.ts`, `refOfStored`): there is no way to name
  another repository.

<a id="tfx-767ab75"></a>
## 3. Target picture

![Two protection zones: per zone its own git, indexer, editor and databases; the management indexer fetches the non-management git](bilder/scenarios/scenario-4-notitle.svg)

- **Per zone:** its own git, editor backend, indexer, most closed database
  («all») and writing role, on hosts of the zone.
- **Per zone, the same build:** on the zone's server one endpoint for the
  local AI (Ollama) and the editor, reading the database «all»; for the
  cloud AI (Claude) an endpoint on a host of its own with a filtered
  database. A zone that fetches another zone differs only in two things:
  its indexer also fetches that zone's git, and its database «all» holds
  the fetched copy in a schema of its own (§6.14).
- **Across zones:** the indexer of a zone **may** fetch the git repository
  of another zone, read-only (`git fetch`), if the people of its zone may
  read that zone's notes anyway. The connection is opened by the fetching
  zone. The fetched notes go into the fetching zone's **filtered**
  databases, in a schema of their own (§4), and, unfiltered, into a schema
  of their own in its database «all» (§6.14). The local AI of the zone
  reads that copy; the editor of the zone shows only the zone itself
  (§6.10).
- **One client, one endpoint, one zone.** A person's AI client is given the
  endpoint of exactly one zone, and people of a zone work only in that
  zone. An agent holding endpoints of two zones would be a path between
  them: it could read a note of the management and write it into the other
  zone, and no filter in taflux would notice.
- **Model server:** in the demo one model server outside the zones, used by
  every indexer and endpoint. It sees every text it embeds, and the
  endpoints of a zone open connections to it; both are a documented
  exception to ADR 0031. A customer who cannot accept this runs one model
  server per zone.

```
 zone management                       zone non-management
 git ── indexer ──┬─▶ all (editor)      git ── indexer ──┬─▶ all (editor, Ollama)
        ▲         └─▶ filtered:          │                └─▶ filtered (Claude)
        │             schema management  │
        │             schema non_mgmt    │
        └──────── git fetch, opened from management ─────┘
```

When the indexer reads:

- **Own repository:** after each commit, as today. The endpoints of the
  zone report the commit to their indexer (`/changed`); this stays inside
  the zone.
- **Fetched repository:** nobody in the other zone may open a connection
  into the fetching zone, so nobody reports. The indexer fetches at the
  interval in which it already checks for commits past taflux (every
  10 s), and does nothing else in between.

What this buys, and what not:

| Threat | Today (one repository) | Target |
| --- | --- | --- |
| a filter error in the indexer of `non-management` | can put any note of the company into a filtering database | can put only notes of `non-management` into a database |
| a filter error inside one zone | — | can show notes of one reader circle to another reader circle of the **same** zone |
| a leaked password of a reading role | that space's database | that zone's space database, with the copies it fetched |
| a person with access to git | the whole history of everything | the history of one zone |
| an error in the endpoint of `management` | — | mixes data within the management's own view; no leak to others |
| an agent with endpoints of two zones | — | not possible: a person has an account and an endpoint in one zone only (§6.10) |
| superuser of a shared PostgreSQL server | everything on it | everything on it: hence one server per zone |
| the model server | sees every text | sees every text (exception above) |

<a id="tfx-7aeacea"></a>
## 4. Where a zone's data lie

A schema in PostgreSQL is a namespace inside one database: two schemas can
hold tables of the same name, and a role sees a schema only with `USAGE`
on it.

- **S1. One database per (source repository, trust space).** The
  management's Claude endpoint reads two databases.
- **S2. One database per (zone, trust space), one schema per source
  repository in it.** The management's Claude database has the schemas
  `management` and `non_management`; its reading role has `USAGE` and
  `SELECT` on both. Both schemas are written by the management's indexer.
  *In code:* the tables of a filtering database are all unqualified
  (`docs`, `edges`, `taflux_meta`, `meta_files`, `term_usage`,
  `delivery_omissions`), so the indexer can write into a schema by its
  `search_path` (the list of schemas PostgreSQL looks in for an
  unqualified name), set per connection
  (`?options=-c%20search_path%3Dnon_management,public`; `public` stays in
  the list, because the extensions `vector` and `pg_search` live there).
  What has to change: `READER_RIGHTS_SQL` (it revokes in `public` and names
  the role after the database, §2.4) and `roles.sh` (it grants `USAGE` on
  `public` only). Whether `node-postgres` passes `options` in the URL needs
  one throwaway test.
- **S3. One database per repository, one schema per audience.** Rejected:
  the reading roles of two zones would connect to the same database and be
  separated only by grants.

**Recommendation: S2, one PostgreSQL server per zone.** S1 is the fallback
if the throwaway test on `search_path` fails.

<a id="tfx-7f54ba6"></a>
## 5. What stays as it is

- Within one repository nothing changes: bundles, reader groups, trust
  spaces, quarantine, takeover, the nightly comparison, the rolling check.
- A zone that fetches nothing works exactly as today.
- The reader circles of a fetched repository apply unchanged: the CEO sees
  a bundle of `non-management` only if one of her groups is in its
  `readers`.

<a id="tfx-9aa110e"></a>
## 6. Questions

Each has at least two approaches and a recommendation.

<a id="tfx-9b0b0ef"></a>
### 6.1 Storage layout

See §4. **Decided: S2, one PostgreSQL server per zone.**

<a id="tfx-aa1298e"></a>
### 6.2 Metadata from several sources

An endpoint needs the metadata for several jobs: the vocabulary (types,
tags, relations, synonyms) to read filters like `type: decision`, the trust
spaces to know its own ceiling, the bundle manifests for the reader groups
and the names of bundles. With two sources there are two copies, and they
can differ.

- **M1. Metadata per repository, used per repository.** *Cost:* every tool
  that reads the vocabulary must know the source.
- **M2. One shared vocabulary for all zones.** The folder `schema/`
  (vocabulary, trust spaces) comes from one place, for example a
  repository `taflux-schema` that each zone includes. The indexer writes a
  hash of each source's `schema/` into `taflux_meta`; the endpoint refuses
  a source whose hash differs (fail-closed: it would otherwise read filters
  with the wrong vocabulary). *Cost:* a zone cannot add a term alone.
- **M3. Merge at the endpoint.** *Cost:* rules for every conflict.

Bundle manifests belong to one repository by nature and stay per
repository under every variant.

**Decided: M2 for `schema/`, manifests per repository.**

<a id="tfx-ac96a85"></a>
### 6.3 Addressing: which zone does a hit come from?

A hit today is `file` + `section_id`. With two sources the same path can
exist in both, and bundle ids can collide (§2.5).

- **A1. A field `repo` in every result and in every tool that takes a
  file.** *Cost:* a change to the tool schemas in `tools.ts`, which
  `arbeitsweise.md` §7 lists as safety-critical.
- **A2. The repository as a prefix of the path** (`@non-management/projects/x.md`).
  New names allow only lowercase letters, digits, `-` and `_` (ADR 0063),
  so a new folder cannot start with `@`; whether an existing folder does
  must be checked first. Every tool strips and checks the prefix in one
  place before any read; a prefix of a repository the endpoint does not
  read is refused (fail-closed). Every tool that writes refuses a prefix
  other than the endpoint's own zone (fail-closed): fetched sources are
  read-only.

**Decided: A2**; the tool schemas stay unchanged.

<a id="tfx-fcf693f"></a>
### 6.4 Merging the hit lists

Scores of two schemas are not comparable: BM25 depends on the word
statistics of each corpus.

- **R1. Per schema the usual search without reranking, then Reciprocal
  Rank Fusion (RRF, combines ranked lists by their ranks only) over the
  schemas, then one reranking of the merged head.**
- **R2. Per schema the full search with reranking, then sort by the
  reranker score.** *Cost:* one reranker call per schema.
- **R3. Round robin.** *Cost:* a weak source gets as many places as a
  strong one.

**Decided: R1.**

<a id="tfx-c56f5a5"></a>
### 6.5 Trust spaces across zones

- **T1. Defined once in the shared `schema/` (M2), the same ceiling for
  every source.**
- **T2. Per repository, checked for existence.** *Cost:* definitions kept
  in line by hand.
- **T3. Name shared, ceiling per repository.** *Cost:* one more file.

**Decided: T1.** T3 when a real case needs a different ceiling per zone.

<a id="tfx-ccfaa96"></a>
### 6.6 Into which zone does a new note go?

Today a filtering endpoint writes new notes into its own inbox repository,
and the editor backend fetches them from there (ADR 0031). Decided was
**N1**: the caller names the target repository, and the editor backend of
each repository fetches only the inboxes meant for it.

With zones, N1 has a gap: for a note of the management meant for
`non-management`, the editor backend of `non-management` would have to
fetch from an endpoint in the management zone, a connection from the
weaker into the stronger zone.

- **N1'. The endpoint writes new notes only into its own zone.** To write
  into `non-management`, a person uses an endpoint of that zone.
- **N1''. The management pushes the note into an inbox in
  `non-management`** (connection from the stronger zone outward). *Cost:*
  an inbox in `non-management` that an endpoint of another zone writes;
  new code on both sides.

**Decided: N1'.** An endpoint writes only into its own zone. No new
transport is needed, and no connection runs from the weaker into the
stronger zone. Whoever finds an error in a note of another zone reports it
through other channels (§6.10).

<a id="tfx-cdc4967"></a>
### 6.7 Edges across two zones

**Decided: E1, none.** An edge ends at the repository boundary; a mention
of a section elsewhere is plain text. Contradictions across zones are not
detected.

<a id="tfx-d8331bd"></a>
### 6.8 What the endpoint withheld, counted

A filtering endpoint reports how many sections its space withheld (the
count requests, `indexer/deferred-counts.ts`). With one indexer per zone,
the indexer of the management answers for both schemas, provided it holds
a closed copy of the fetched repository (§6.14).

**Decided: W1, one total.** It says no more than today.

<a id="tfx-d951191"></a>
### 6.9 A source is not current

The fetch of `non-management` fails, or its schema is down.

- **F1. Answer with the other source and say so.**
- **F2. Refuse the whole search.**

**Decided: F1.**

<a id="tfx-eeea059"></a>
### 6.10 People in the editor

**Decided: P1, one editor per zone.** The editor of the management shows
only the management's own notes. The editor and the local AI (Ollama)
share one endpoint, which reads the database «all» with one reading role;
so the database cannot keep the fetched copy from the editor. The endpoint
does it in code: a request of the editor reads only the zone's own schema,
a request of the local AI reads both. An error there would show the CEO, in
the editor, notes he may read anyway: a broken rule of the interface, not a
leak. Writing into another zone stays refused in every case (§6.3). How the
endpoint tells the editor's requests from the local AI's is settled in the
build. Rejected: two endpoint processes with two reading roles (the
database would separate, but a second process and role for a rule of the
interface do not pay); the editor showing the fetched notes read-only (new
work in the editor). People of the management have no account
in `non-management`: they work only in their own zone and report errors in
notes of `non-management` through other channels (for example by mail to
those responsible). Only this enforces «one client, one endpoint, one zone»
(§3) technically; a rule for operators alone could not prevent a person
with accounts in both zones from adding both endpoints to her client.

<a id="tfx-f0af07c"></a>
### 6.11 Where the indexers run

- **(a) All indexers in the best-protected zone, one process per zone.**
- **(b) The same, one process for all zones.**
- **(c) One indexer in each zone**, which may fetch other zones' git.

**Decided: (c).** One indexer per zone keeps the architecture easy to
understand, and errors show up in the zone where they happen.

<a id="tfx-978acb8"></a>
### 6.12 Model server

**Decided: one model server outside the zones** in the demo, a documented
exception to ADR 0031 (§3). One model server per zone is the documented
option for customers who need it.

<a id="tfx-ef3b608"></a>
### 6.13 One repository per bundle (rejected)

Considered and rejected. A repository per bundle needs an indexer and
databases per bundle, or one indexer that reads every bundle again, which
undoes goal 1. Reader circles and personal areas would make dozens of them,
beyond what operations and budget allow. Its other costs: a write across
two bundles (superseding into another bundle, moving a note with its
references) is no longer one commit; moving a note loses its history in
the old repository; nested bundles cannot be mapped to repositories. Its
measured reason, slow writes in large repositories, is solved differently
(ADR 0060, 0061, 0062). Protection zones keep its one real benefit, a
boundary in git, where it matters.

**Gap that stays:** how an existing repository is split into zones (for
example, the management's bundles moved into a new repository with their
history). The code already warns when a bundle has a narrower reader circle
than another in the same repository (`repoScopeWarnings`,
`knowledge-store/src/bundles.ts`); the procedure is described nowhere. It
belongs to the build, as a documented operator procedure.

<a id="tfx-1c0e5d2"></a>
### 6.14 Where the closed copy of a fetched repository lies

The indexer of the management needs the fetched notes not only in its
filtered databases but also in a closed form: for its directory, its edge
and vector caches, and to count what a space withheld (§6.8).

- **(a) In the management's database «all», in a schema of its own**,
  read by the local AI and not shown by the editor (§6.10).
- **(b) Nowhere:** no closed copy; counts for the fetched source are «not
  checked».

**Decided: (a).** The counts stay complete, the indexer needs no special
path for its bookkeeping, and the management's editor still shows only the
management (§6.10). It exposes nothing new: the fetched git copy already
lies complete in the management zone.

<a id="tfx-f7738dd"></a>
## 7. What changes

**Code:**

1. Indexer: a list of sources (its own repository and fetched ones), a
   bare copy per fetched repository, fetched at the poll interval; per
   source its own schema, indexed commit and nightly comparison; the
   directory uses `repo_id`.
2. Endpoint: several schemas in its one database, search per schema,
   merge (§6.4), the repository prefix in each hit and the check that
   refuses an unread repository (§6.3).
3. Metadata: the `schema/` hash in `taflux_meta` and the endpoint's check
   (§6.2).
4. S2: `READER_RIGHTS_SQL` per schema and per configured reading role;
   `roles.sh` and `init-spaces.sh` for free names, one writing role per
   indexer, `USAGE` per schema.
5. Tests, among them: the endpoint of `non-management` cannot read a
   schema of `management` even with a path naming it (and **does** read
   its own, in the same test, `arbeitsweise.md` §5); a writing tool on the
   endpoint of `management` refuses a path `@non-management/…` (and writes
   a path of its own zone, in the same test); a search of the editor of
   `management` finds no hit in `@non-management/…`, and the same search
   through the local AI of `management` does find it (same test); the
   indexer of
   `non-management` cannot write a database of `management`; a source with
   a different `schema/` hash is refused; the leak tests (`pnpm test:leak`)
   with two zones.

**Operations:** per zone one indexer, editor backend and PostgreSQL server;
the roles and databases per §4; the shared `schema/`; the model server
outside the zones; the procedure for splitting a repository (§6.13).

<a id="tfx-f7fae74"></a>
## 8. Effort (estimated, not measured)

Medium. The bulk is the indexer reading a second source and the endpoint
searching several schemas. The database side under S2 is small (rights and
roles).

<a id="tfx-f9eec89"></a>
## 9. Decisions

1. **Zones (§1.1).** One to five protection zones, recommended two or
   three. A zone of its own for what an error or a stolen password must not
   expose; otherwise a reader circle, filtered and not protected.
2. **Storage (§4, §6.1).** S2, one database per zone and trust space with
   one schema per source repository, one PostgreSQL server per zone; S1 if
   the `search_path` test fails.
3. **Metadata (§6.2).** M2, one shared `schema/`, checked by hash;
   manifests per repository.
4. **Addressing (§6.3).** A2, the repository as a path prefix `@<repo>/`;
   the tool schemas stay unchanged.
5. **Merging (§6.4).** R1, RRF over the schemas, one reranking.
6. **Trust spaces (§6.5).** T1, one definition in the shared `schema/`.
7. **Target zone of a new note (§6.6).** N1', only the endpoint's own
   zone; writing tools refuse paths of another zone; one client, one
   endpoint, one zone (§3).
8. **Edges across zones (§6.7).** E1, none.
9. **Counts (§6.8).** W1, one total.
10. **A source not current (§6.9).** F1, answer and say which.
11. **Editor (§6.10).** P1, one editor per zone; the editor shows only its
    own zone (the shared endpoint decides in code), the local AI also reads
    the fetched copy; people of the management have no account in another
    zone.
12. **Indexers (§6.11).** One per zone, which may fetch other zones' git;
    the fetching zone opens the connection; polling at the existing
    interval only for fetched sources.
13. **Model server (§6.12).** Outside the zones in the demo; per zone as an
    option.
14. **Repository per bundle (§6.13).** Rejected.
15. **Closed copy of a fetched repository (§6.14).** (a), a schema of its
    own in the fetching zone's database «all», read by the local AI, not
    shown by the editor.
