# Roadmap to the end of 2026

What comes next, and in which order. As soon as a step is built, it moves to
[Built](#built), with a link to the ADR, the note or the page that describes it.

How taflux works today is described in the [technical documentation](docs/technical/index.md); what is
missing before real use, in [Risks and open points](docs/technical/quality/risks.md). Known errors are
[below](#known-bugs-and-gaps).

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

### Bugs fixed

The numbers are not used again.

| # | What was wrong | How it is now | Why so |
| --- | --- | --- | --- |
| B9 | If somebody set a section to «superseded», the editor took the first other section of the note as the newer one, without asking and without showing it. The server did not check a newer section in another note. | A window asks which section applies now, also in other notes. The person chooses whether to set an edge as well; without the role maintainer at the new section, only without. The old section names the new one. The server refuses a section that does not exist, cannot be read or does not apply itself ([Validity](docs/technical/glossary/validity.md)). | [note](docs/further_dev/nachfolger-beim-abloesen-waehlen.md) |
| B10 | The form for a new edge offered «both apply, each in its own area», which the server always refuses. In the demo, it was even preselected. | The form no longer offers it. It only comes from resolving a contradiction ([Connect sections](docs/technical/ux/user-flows/connect-sections.md)). | [note](docs/further_dev/kantenart-beide-gelten.md) |

### Documentation written

| What | Pages |
| --- | --- |
| Guides | [Import existing documents](docs/technical/guides/import-existing-documents.md), [Change the code](docs/technical/guides/change-the-code.md) |
| User flows | [Manage bundles](docs/technical/ux/user-flows/manage-bundles.md), [Manage the vocabulary](docs/technical/ux/user-flows/manage-the-vocabulary.md), [Request an exception](docs/technical/ux/user-flows/request-an-exception.md), [Connect sections](docs/technical/ux/user-flows/connect-sections.md), [Move a note](docs/technical/ux/user-flows/move-a-note.md) |
| Glossary | [Contradiction](docs/technical/glossary/contradiction.md), [Exception](docs/technical/glossary/exception.md), [Quarantine](docs/technical/glossary/quarantine.md), [Validity](docs/technical/glossary/validity.md), [Vocabulary](docs/technical/glossary/vocabulary.md) |
| Corrected | which groups a bundle may name ([Settings in the knowledge base](docs/technical/interfaces/settings-files.md)); how an exception arises ([Edge](docs/technical/glossary/edge.md)); 18 links under «See also» that led in one direction only |

Two pages are still missing, because taflux cannot do these things yet: HTTPS (S4) and the models on Linux (O1).

## Next steps

| # | Step | Why at this position |
| --- | --- | --- |
| 0 | Fix the small things | Ten bugs and gaps, independent of each other. None needs a big decision, and all help at once. |
| 1 | Encrypted log of what an agent has received | Without it, nobody can say after an incident what went out and when. As soon as possible, in any case before real use. |
| 2 | Make the cloud endpoint ready: honest answers, HTTPS, hosts of its own | Before a cloud agent may search, its answers must say correctly what is missing. The transfers are built, but nobody has run them on two hosts yet. |
| 3 | Protection zones: joint queries over separate knowledge bases | Decided in large part. It reuses the HTTPS transfers of ADR 0083. Medium. |
| 4 | Only when needed | These gaps harm nobody today. Each one has an occasion that makes it due. |

The letters and numbers in brackets, for example (B3), refer to the tables in
[Known bugs and gaps](#known-bugs-and-gaps).

### 0. Fix the small things

In any order; each one is a commit of its own:

- correct the two hints that promise too much (B3)
- make the light grey text darker (B4)
- confirm only the text that was on the screen (B2)
- insist on HTTPS for the last address between two servers (S3)
- start the model servers automatically, and write the guide for Linux (O1)
- fix the versions of the images (O3)
- correct the text about imported sections that are held back (B5)
- refuse `log.md` at the import (B6)
- say after an import what was left out (B7)
- leave code blocks alone at the import (B8)

### 1. Encrypted log of what an agent has received

taflux records no searches ([ADR 0112](docs/adr/0112-the-audit-log-records-no-searches-and-nothing-git-already-holds.md)).
A new log records which sections an agent received, when and for whom, but not what was searched for. taflux can
only write it; reading needs a private key that is kept outside taflux. Off by default. Medium. The plan and the
open questions are in the [note](docs/further_dev/audit-verschluesselt-protokollieren.md) (in German).

1. Settle the open questions, ADR.
2. Build; a backup of its own with the same period.

### 2. Make the cloud endpoint ready

1. **Honest answers**, before the cloud endpoint may search (`cloud_access: read_write`): name the right reason for
   a left-out section (B1), and say that a rule has a hidden exception (S1).
2. **HTTPS** as a ready configuration (S4). If other computers get access earlier, this comes earlier too.
3. **Hosts of its own**, see below. Try it out on two servers.

The hosts are decided in [ADR 0084](docs/adr/0084-hosts-set-up-with-compose-cloud-init-and-scripts.md): one hardened Compose file
per host, cloud-init files and scripts. These files are not in this repository, and the setup has not been tested.
Described in [One server or several](docs/technical/deployment/one-or-several-servers.md).

### 3. Protection zones: separate knowledge bases, joint queries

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

### 4. Only when needed

| Occasion | What is due then |
| --- | --- |
| An embedding model at a provider is planned | consent in the knowledge base (S2) |
| A larger import is planned | a list of its own for imported sections (B5) |
| A team wants the four-eyes principle for edges and retiring | decide and build it (S5) |
| The size of the knowledge base is known | limits for memory and processor (O2) |
| A very large knowledge base goes live | shared memory for PostgreSQL (O4), together with a large measurement |

## Before the trial import

Before the technical documentation is imported into taflux as a trial, these points matter. The steps are in
[Import existing documents](docs/technical/guides/import-existing-documents.md).

- **Add types and tags to the vocabulary first.** Otherwise every section gets the type `unknown_type`, and each one
  has to be corrected by itself. Unknown tags are left out.
- **Links between the files lead nowhere afterwards.** They stay in the text, but a link inside taflux needs the ID
  of a section, and it only exists after the import.
- **The editor imports only one file at a time,** and images are not taken over. A command for a whole folder is only
  an [idea](docs/further_dev/okf-weitere-moeglichkeiten.md) (in German).
- **Leave out or rename `index.md` and `log.md`.** taflux refuses `index.md`; `log.md` disappears (B6).
- **Imported sections do not appear under «To review»** (B5). They are confirmed on the page of the note.

## Known bugs and gaps

As soon as an entry is fixed, it moves to [Bugs fixed](#bugs-fixed). «How to fix it» is a proposal, not a decision. «Step» says
where it belongs in [Next steps](#next-steps). The linked notes
(in German) contain the details and the effort.
What these gaps mean for someone who runs taflux today is in
[Risks and open points](docs/technical/quality/risks.md).

### Bugs

| # | What is wrong | What happens | How to fix it | Step |
| --- | --- | --- | --- | --- |
| B1 | **Wrong reason for a left-out section.** If the cloud endpoint leaves out a section, the answer always says «confidentiality». Often the section is not secret; nobody has confirmed it yet. | Laura thinks the section is secret and gives up. In fact, somebody would only have to confirm it. | Count two numbers instead of one: «level too high» and «only unconfirmed». For the second one, the answer says that somebody has to confirm the section. | [2](#2-make-the-cloud-endpoint-ready) |
| B2 | **Confirming a text nobody has seen.** «Confirm» does not say which text was on the screen. | An agent changes a number while Laura reads. She confirms, and now vouches for a number she has never seen. | The editor sends the checksum of the text it shows. If the stored text differs, the server refuses, and the editor shows the new text ([note](docs/further_dev/bestaetigen-was-man-gesehen-hat.md)). | [0](#0-fix-the-small-things) |
| B3 | **Two hints promise too much.** The editor says about `ai_curated` that machines maintain the section by themselves. Nothing does that yet. | Laura relies on it, and the section becomes outdated. | Change the two texts in four languages so that they say what is true today ([note](docs/further_dev/hinweistexte-zur-pflege.md)). | [0](#0-fix-the-small-things) |
| B4 | **Light grey text is hard to read.** Its contrast is 3.3 to 3.8; the accessibility guideline WCAG asks for 4.5. | People with weaker eyes, or in front of a projector, miss details. | Change one colour in `styles.css` from `#8b8271` to `#726a59`, then look at all views ([note](docs/further_dev/kontrast-der-hellgrauen-schrift.md)). | [0](#0-fix-the-small-things) |
| B5 | **Imported sections never appear under «To review».** The editor says they are held back until the search finds them. But it never tells the server what the search has found. | Laura imports 40 documents and waits for the sections to appear. They stay unconfirmed, and agents with a cloud model do not find them. | First correct the text in four languages. Then give imported sections a list of their own under «To review» ([note](docs/further_dev/importierte-abschnitte-pruefen.md)). | text: [0](#0-fix-the-small-things); list: [4](#4-only-when-needed) |
| B6 | **An imported `log.md` disappears.** The name is reserved, but the import accepts it and reports success. | The note is in the inbox folder, but in no list and no search. Nobody notices. | Refuse `log.md` with a clear message, and `index.md` with the same one. Today, `index.md` is refused with a message about its header. | [0](#0-fix-the-small-things) |
| B7 | **The editor does not say everything after an import.** It names only the tags that were left out. The server also reports an unknown type and the keys of the header that were left out. | Laura believes that the type and all keys have arrived. | Show both in the message after the import (`BundleActions.tsx`), in four languages. | [0](#0-fix-the-small-things) |
| B8 | **The import takes a line of code for a heading.** This happens if a code block before the first heading contains a line that starts with `#`. | An empty line is added inside the code block. The text is no longer exactly the one in the file. | Find the first heading in the parsed document instead of searching for `#` in the text (`import.ts`). | [0](#0-fix-the-small-things) |

### Gaps in security and privacy

| # | What is missing | What happens | How to fix it | Step |
| --- | --- | --- | --- | --- |
| S1 | **A hint about a hidden exception.** Example: the rule «keep documents for ten years» is internal, its exception for one client is secret. | The cloud agent finds the rule and answers «ten years». Neither the agent nor the person learns that an exception exists. | While reading the notes, the index service sees both. It writes a number next to the rule in the cloud database: «1 hidden exception», without title or place. The answer then says: «There is an exception you cannot see here. Ask with the local profile.» With `L0`, nothing is written ([note](docs/further_dev/hinweis-auf-verborgene-ausnahmen.md)). | [2](#2-make-the-cloud-endpoint-ready) |
| S2 | **Consent for an embedding model at a provider.** This model reads every section, also secret ones. For the other two models, the knowledge base must allow a provider; for this one, a changed address is enough. | Somebody enters the address of a provider, and all knowledge leaves the house. Git does not show who decided it. In Docker Compose, the services have no way to the internet, which prevents it. | As for the other two: whoever starts taflux says whether the model is in the house or at a provider (`TAFLUX_EMBED_LOCATION`). For a provider, `schema/trust-spaces.md` must contain `embedder: external`, otherwise taflux refuses to start ([note](docs/further_dev/zustimmung-fuer-externes-embedding.md)). | [4](#4-only-when-needed) |
| S3 | **A check for one address.** The index service asks the cloud endpoint to delete notes that were taken over. For this address (`TAFLUX_INBOX_REMOVE_<NAME>`), taflux does not insist on HTTPS, as it does for the others. | With two servers and `http://`, the secret token crosses the network in readable form. | Use the same check as for the other addresses. `http://` stays allowed for a service name in the same Docker network (a name without a dot), because `compose.yaml` uses one. | [0](#0-fix-the-small-things) |
| S4 | **A ready configuration for HTTPS.** The gateway rpxy is included, but only set up for `http://` on the same computer. | Everybody has to work it out alone. A mistake makes texts and tokens readable on the way. | Add a second set of files for rpxy with a host name and certificate files, a `compose.https.yaml` that uses them, and a guide: get a certificate, start, check. | [2](#2-make-the-cloud-endpoint-ready) |
| S5 | **Four-eyes principle for edges and retiring.** With `four_eyes: true`, nobody can confirm her own text. She can still accept her own edge or retire a section alone. | One person alone can take a rule out of force. | Edges: store who proposed the edge; the same person cannot accept it ([note](docs/further_dev/vier-augen-fuer-kanten.md)). Retiring: one person asks, another one agrees, as with exceptions today. Needs a decision first. | [4](#4-only-when-needed) |

### Gaps in operation

| # | What is missing | What happens | How to fix it | Step |
| --- | --- | --- | --- | --- |
| O1 | **Automatic start of the model servers.** The two models run outside Docker and are started by hand in a terminal. | After a restart of the computer, agents find nothing until somebody starts the models. | Add a script that starts both servers, and extend the guide: start it at login with `launchd` on macOS, or as a `systemd` service on Linux. A guide for the models on Linux is missing completely. | [0](#0-fix-the-small-things) |
| O2 | **Limits for memory and processor.** No service in `compose.yaml` has one. | One service, for example the database while it builds an index, can take all the memory. The others become slow or are stopped. | Measure with `docker stats` while a full knowledge base is read. Then set `mem_limit` and `cpus` for each service, with values that can be changed in `.env`. | [4](#4-only-when-needed) |
| O3 | **Fixed versions of the images.** `node:26` and `postgres:18` mean «the latest 26» and «the latest 18». | The same build can give a different result next month, and nobody notices why. | Write the full version and the checksum behind every image name (`postgres:18.x@sha256:…`). A tool such as Renovate suggests updates. | [0](#0-fix-the-small-things) |
| O4 | **Shared memory for PostgreSQL.** Docker gives the container 64 MB in `/dev/shm`. Building the search index with several processes needs more; taflux allows it 1 GB. | Reading a very large knowledge base for the first time could fail or be slow. Not tried. | Set `shm_size: 2gb` for the two PostgreSQL services in `compose.yaml` and check it with the next large measurement. | [4](#4-only-when-needed) |

### Never tried

| What | Step |
| --- | --- |
| HTTPS | [2](#2-make-the-cloud-endpoint-ready) |
| Two servers | [2](#2-make-the-cloud-endpoint-ready) |
| Restoring from S3; from a folder, it was practiced once | [4](#4-only-when-needed): before real use with a backup on S3 |
| Many people at the same time, many connections to PostgreSQL | [4](#4-only-when-needed): before a larger team |
| A model at a provider, for all three kinds of models | [4](#4-only-when-needed): before using one |
| The endpoint for a customer portal (`compose.portal.yaml`) | [4](#4-only-when-needed): before using it |
| The editor with a screen reader | [4](#4-only-when-needed): before somebody needs it |
| 100 bundles × 10 000 notes, next to the measurement with 1 000 000 notes (about 46 GB of disk) | [4](#4-only-when-needed): before a very large knowledge base goes live |

The browser tests do not run on GitHub, only by hand.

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
