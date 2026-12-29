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
| Compose files for the cloud endpoint on a server of its own, only for writing or also for reading. [Guide](docs/technical/guides/run-the-cloud-endpoint-on-its-own-server.md); tried out between a Mac and a virtual machine | [ADR 0116](docs/adr/0116-compose-files-for-the-cloud-endpoint-on-a-server-of-its-own.md) | part of 2 in this roadmap |
| Agents that sign in at the cloud endpoint on its own server, with the identity provider on a third one. [Guide](docs/technical/guides/sign-in-with-two-servers.md); [tried out](docs/technical/guides/run-the-cloud-endpoint-on-its-own-server.md#what-has-been-tested) with Rauthy on three separate machines on one Mac | [ADR 0117](docs/adr/0117-identity-provider-on-a-server-of-its-own-reached-through-a-forwarder.md) | part of 2 in this roadmap |
| A server for the identity provider at Infomaniak, set up by one script: cloud-init, Docker without root, a firewall and a certificate from Let's Encrypt. [Guide](docs/technical/guides/install-for-production.md#at-infomaniak); tried out up to the sign-in of the administrator | [ADR 0121](docs/adr/0121-the-server-of-the-identity-provider-is-replaced-its-accounts-are-on-a-volume.md) | part of 2 in this roadmap |
| Scripts for the inside server at Infomaniak: build the images, create, start, extend, stop, and bring a new version. Only for a private demo, because its address changes. [Guide](docs/technical/guides/install-for-production.md#the-inside-server-for-a-private-demo); tried out at Infomaniak: creating, signing in, searching, stopping, starting | [ADR 0122](docs/adr/0122-the-inside-server-at-infomaniak-gets-new-addresses-and-ready-images.md) | part of 2 in this roadmap |
| Edge suggestions by a language model | [ADR 0085](docs/adr/0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md) | 7 |
| Encrypted log of what an agent has received: off by default, only at the local endpoint, never the query, deleted after 90 days, with a backup of its own. [How to switch it on and open it](docs/technical/guides/record-what-agents-receive.md); [tried out](docs/technical/quality/try-out-an-agent.md) with Docker Compose, not with a backup on S3 | [ADR 0113](docs/adr/0113-encrypted-log-of-the-sections-an-agent-received.md) | 1 in this roadmap |

### Bugs fixed

The numbers are not used again.

| # | What was wrong | How it is now | Why so |
| --- | --- | --- | --- |
| B1 | If the cloud endpoint left out a section, the answer always said «confidentiality». Often the section was not secret; nobody had confirmed it yet. | The answer gives two numbers: too confidential, and only not confirmed yet. For the second one it says that somebody has to confirm the section. `L1` and `L0` say as little as before ([Disclosure level](docs/technical/glossary/disclosure-level.md)). | whoever reads «confidentiality» gives up, although a confirmation would be enough |
| B2 | «Confirm» did not say which text was on the screen. If an agent changed a number while somebody was reading, she vouched for a number she had never seen. | The server sends a checksum of title and text with every section, and the editor returns it. If the section is different by then, nothing is confirmed, and the editor shows the new version ([Confirm a section](docs/technical/ux/user-flows/confirm-a-section.md)). | [note](docs/further_dev/bestaetigen-was-man-gesehen-hat.md) |
| B3 | The editor said about «AI curated» that machines maintain the section by themselves, and about «human on doubt» that a person decides in doubt. Nothing does either. | Both hints say what is true today: agents may change the text, then a person confirms it again ([Maintenance](docs/technical/glossary/maintenance.md)). | [note](docs/further_dev/hinweistexte-zur-pflege.md) |
| B4 | Light grey text had a contrast of 3.3 to 3.8; the guideline WCAG asks for 4.5. | The grey is darker and reaches 4.6 to 5.3 on the main backgrounds. A test checks it ([Design system](docs/technical/ux/design-system.md#accessibility)). | [note](docs/further_dev/kontrast-der-hellgrauen-schrift.md) |
| B5, text | The editor said that imported sections are held back until the search finds them. That never happens. | The text says that they are not listed and can be confirmed at the note. The list of their own is [still missing](#bugs). | [note](docs/further_dev/importierte-abschnitte-pruefen.md) |
| B6 | The import accepted `log.md` and reported success, but the note was in no list and no search. A new note with the title «Log» or «Index» disappeared in the same way. | taflux refuses `log.md` and `index.md` for every new note and suggests another name ([Import existing documents](docs/technical/guides/import-existing-documents.md)). | such a note could never be found |
| B7 | After an import, the editor named only the tags that were left out, for three seconds. | A list names an unknown type, tags, keys of the header and sources that were left out. It stays until the person closes it. | whoever misses the message believes that everything has arrived |
| B8 | The import took a line of code that starts with `#` for a heading and added an empty line inside the code block. | The first heading comes from the parsed document. Code arrives exactly as in the file. | the text must not change |
| B9 | If somebody set a section to «superseded», the editor took the first other section of the note as the newer one, without asking and without showing it. The server did not check a newer section in another note. | A window asks which section applies now, also in other notes. The person chooses whether to set an edge as well; without the role maintainer at the new section, only without. The old section names the new one. The server refuses a section that does not exist, cannot be read or does not apply itself ([Validity](docs/technical/glossary/validity.md)). | [note](docs/further_dev/nachfolger-beim-abloesen-waehlen.md) |
| B10 | The form for a new edge offered «both apply, each in its own area», which the server always refuses. In the demo, it was even preselected. | The form no longer offers it. It only comes from resolving a contradiction ([Connect sections](docs/technical/ux/user-flows/connect-sections.md)). | [note](docs/further_dev/kantenart-beide-gelten.md) |
| B11 | If the editor started before the identity provider was ready, everybody who was signed in already counted as signed out after 10 minutes at the latest. This lasted until somebody signed in anew. | While refreshing the groups, the editor asks the identity provider for its addresses again ([Sign-in](docs/technical/runtime/sign-in.md#people-in-the-editor)). | Docker Compose starts all services at the same time |
| B12 | In «Bundles and roles», an admin saved one bundle and opened the form of another while it was still being saved. When it was saved, the second form closed too, and what had been typed in it was lost. | Saving, renaming, deleting and creating close only the form they came from ([Manage bundles](docs/technical/ux/user-flows/manage-bundles.md)). | nobody should lose what they typed because of something else they did |
| B13 | After a click in the text of a section and then on «Edit», the clicked line moved, in a trial by about 300 pixels. The editor kept the line in its place, but the app then moved the section to the middle of the window. | The line stays where it was, to within about 10 pixels. A click on the title or the pen still brings the section to the middle. | whoever clicks at a word wants to write there; the title and the pen name no word, so the whole section is shown |
| B14 | After a search, an agent learns how many sections were left out. The number also included bundles the person may not read: at the cloud endpoint, and at the local endpoint in a search for confirmed sections only (`strict`). Text, title and place stayed hidden, but by asking many questions somebody could find out which topics exist there. | taflux counts only in the bundles the person may read. An endpoint that does not say which ones they are gets no number ([Disclosure level](docs/technical/glossary/disclosure-level.md)). | [ADR 0009](docs/adr/0009-suche-nur-in-lesbaren-bundles.md), point 8, had decided it so; the code did not do it |
| B15 | A cloud endpoint without the folder of the knowledge base did not start as soon as it was also allowed to read. No test had started it as a finished program. | It starts, and a test starts the built program. | found while trying out two servers |
| B16 | The same endpoint ignored `disclosure` and always used `L2`. With `L0`, an agent would still have learned how many sections were left out, and why. Because of B15, this never happened in practice. | The endpoint reads the level from its database for every answer. If it cannot, it says nothing (`L0`). A lowered level also holds in a running session ([Disclosure level](docs/technical/glossary/disclosure-level.md)). | [ADR 0116](docs/adr/0116-compose-files-for-the-cloud-endpoint-on-a-server-of-its-own.md), point 8 |
| B17 | A note from the cloud endpoint always arrived in the general inbox, although the agent had named a project. Its people did not see it. In a knowledge base without the bundle `inbox`, the note did not arrive at all, although the agent had been told that it was stored. | The note waits in the inbox of the bundle that the agent named. Without a target, it goes to the general inbox, which every new knowledge base now has. If the bundle `inbox` is missing, a note without a target keeps waiting at the cloud endpoint ([Quarantine](docs/technical/runtime/quarantine.md#from-the-cloud-endpoint-to-the-main-repository)). | [ADR 0118](docs/adr/0118-a-note-from-a-cloud-endpoint-waits-in-the-inbox-of-its-target-bundle.md) |
| B18 | «Release and confirm» in the quarantine confirmed only the text, not the classification, which was not even shown. The section was back under «To review» at once, and the cloud agent never found it. | The classification is shown and confirmed together with the text. A red box says before the click that agents with a cloud model can then receive the text. Every other button that confirms sections says it in one line ([Release a text from quarantine](docs/technical/ux/user-flows/release-from-quarantine.md)). | a confirmation is what lets a text out, so the person must see it |

### Gaps closed

The numbers are not used again.

| # | What was missing | How it is now | Why so |
| --- | --- | --- | --- |
| S1 | Example: the rule «keep documents for ten years» is internal, its exception for one client is secret. The cloud agent found the rule and answered «ten years». Neither the agent nor the person learned that an exception exists. | The answer says at the rule: «1 exception to this rule that this endpoint does not have. Ask under the local profile.» With `L1` it says only that there may be one, with `L0` nothing. The cloud database never holds which one ([ADR 0114](docs/adr/0114-the-cloud-agent-learns-that-a-rule-has-an-exception-it-cannot-see.md)). | The hint appears also for a person who may not read the exception, as at the local endpoint; otherwise it would be missing in the typical case |
| S2 | Whoever entered the address of a provider for the embedding model sent all knowledge there, also secret sections. Git did not show who had decided it. | taflux sends nothing to a provider without `embedder: external` in the knowledge base, and asks before every request. A model declared as local cannot have an address on the internet ([Models](docs/technical/crosscutting/models.md#consent)). | [ADR 0120](docs/adr/0120-embedding-model-at-a-provider-needs-a-consent-and-local-refuses-the-internet.md) |
| S3 | The index service asks the cloud endpoint to delete notes that were taken over. For this address (`TAFLUX_INBOX_REMOVE_<NAME>`), taflux did not insist on HTTPS. With two servers, the secret token could cross the network in readable form. | With `http://` to another computer, the index service does not start, and says so before it reads the knowledge base; the address for the count requests is now checked that early too. `http://` stays allowed to the same computer and to a name without a dot ([One server or several](docs/technical/deployment/one-or-several-servers.md#settings-for-two-servers)). | `compose.yaml` calls the service `taflux-cloud` with `http://` in the same Docker network |
| S4 | The gateway rpxy was included, but only set up for `http://` on the same computer. Everybody had to work out HTTPS alone, and a mistake would have made texts and tokens readable on the way. | `compose.https.yaml` switches the three gateways to HTTPS, `compose.rauthy-https.yaml` also Rauthy. `.env` chooses HTTP/2 or HTTP/3 and opens each gateway for other computers ([Set up HTTPS](docs/technical/guides/set-up-https.md), [ADR 0115](docs/adr/0115-https-for-the-gateways-in-a-compose-file-of-its-own.md)). Tried out on a Mac with Docker, for one person and with Rauthy. | It also works for one person without an identity provider. An identity provider outside Docker needs [a way of its own](docs/technical/guides/connect-an-identity-provider.md#an-identity-provider-outside-docker), which depends on the company |
| O1 | The model servers were started by hand in a terminal. After a restart of the computer, agents found nothing until somebody did that. A guide for Linux was missing. | `scripts/models.sh install` starts all three models now and after every restart, with `launchd` on macOS and `systemd` on Linux; `stop` frees their memory in between ([Mac](docs/technical/guides/run-the-models-on-a-mac.md#automatically), [Linux](docs/technical/guides/run-the-models-on-linux.md)). **The part for Linux has not been tested.** | A container on a Mac cannot use the graphics processor, so the models run outside Docker |
| O3 | `node:26` and `postgres:18` meant «the latest 26» and «the latest 18». The same build could give a different result next month, and nobody would have noticed why. | Every image of another project has its full version and a checksum, and a test checks it. `scripts/images.sh` names newer images ([Update the dependencies](docs/technical/guides/update-the-dependencies.md)). At the same time, rpxy, static-web-server, Keycloak and Rauthy were updated. | A script instead of a tool such as Renovate: that one needs access to the repository, and taflux is not in use yet. Packages of Debian and the Rust compiler are still not fixed |

### Documentation written

| What | Pages |
| --- | --- |
| Guides | [Import existing documents](docs/technical/guides/import-existing-documents.md), [Change the code](docs/technical/guides/change-the-code.md) |
| User flows | [Manage bundles](docs/technical/ux/user-flows/manage-bundles.md), [Manage the vocabulary](docs/technical/ux/user-flows/manage-the-vocabulary.md), [Request an exception](docs/technical/ux/user-flows/request-an-exception.md), [Connect sections](docs/technical/ux/user-flows/connect-sections.md), [Move a note](docs/technical/ux/user-flows/move-a-note.md) |
| Glossary | [Contradiction](docs/technical/glossary/contradiction.md), [Exception](docs/technical/glossary/exception.md), [Quarantine](docs/technical/glossary/quarantine.md), [Validity](docs/technical/glossary/validity.md), [Vocabulary](docs/technical/glossary/vocabulary.md) |
| Corrected | which groups a bundle may name ([Settings in the knowledge base](docs/technical/interfaces/settings-files.md)); how an exception arises ([Edge](docs/technical/glossary/edge.md)); 18 links under «See also» that led in one direction only; seven of the [risks](docs/technical/quality/risks.md), which sounded worse than they are: for example, a test has long been checking the limit for a match, on which confidentiality depends |

## Next steps

Step 1, the encrypted log, is [built](#built). The other numbers stay as they are, because other places refer to them.

| # | Step | Why at this position |
| --- | --- | --- |
| 2 | Make the cloud endpoint ready: hosts of its own | The honest answers, HTTPS and the Compose files are built and tried out, also with agents that sign in. The identity provider runs at Infomaniak. The inside server runs there too, as a private demo. Missing: the cloud endpoint. |
| 3 | Protection zones: joint queries over separate knowledge bases | Decided in large part. It reuses the HTTPS transfers of ADR 0083. Medium. |
| 4 | Only when needed | These gaps harm nobody today. Each one has an occasion that makes it due. |

The letters and numbers in brackets, for example (B3), refer to the tables in
[Known bugs and gaps](#known-bugs-and-gaps).

### 2. Make the cloud endpoint ready

1. **Honest answers** are [built](#built): the right reason for a left-out section (B1), and the hint that a rule has a
   hidden exception (S1).
2. **HTTPS** as a ready configuration is [built](#gaps-closed) (S4).
3. **Compose files for two servers** are [built](#built) and tried out.
4. **Agents that sign in** at the other server are [built](#built) and tried out.
5. **Servers at Infomaniak**, with cloud-init, Docker without root and a firewall: those for the identity provider
   and the inside server are [built](#built). Missing are the cloud endpoint, a fixed address for production, and the
   backups on S3.

When the endpoint may search, look again at whether it should record what agents receive
([ADR 0113](docs/adr/0113-encrypted-log-of-the-sections-an-agent-received.md), point 1).

The hosts are decided in [ADR 0084](docs/adr/0084-hosts-set-up-with-compose-cloud-init-and-scripts.md): one hardened Compose file
per host, cloud-init files and scripts. The Compose files exist; the scripts exist for the identity provider and the inside server.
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
- **`index.md` and `log.md` need another name.** taflux refuses both.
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
| B5 | **Imported sections have no list of their own.** «To review» only says how many there are. | Laura imports 40 documents and has to open every note to confirm it. What she misses stays unconfirmed, and agents with a cloud model do not find it. | Give imported sections a list of their own under «To review» ([note](docs/further_dev/importierte-abschnitte-pruefen.md)). | [4](#4-only-when-needed) |

### Gaps in security and privacy

| # | What is missing | What happens | How to fix it | Step |
| --- | --- | --- | --- | --- |
| S5 | **Four-eyes principle for edges and retiring.** With `four_eyes: true`, nobody can confirm her own text. She can still accept her own edge or retire a section alone. | One person alone can take a rule out of force. | Edges: store who proposed the edge; the same person cannot accept it ([note](docs/further_dev/vier-augen-fuer-kanten.md)). Retiring: one person asks, another one agrees, as with exceptions today. Needs a decision first. | [4](#4-only-when-needed) |

### Gaps in operation

| # | What is missing | What happens | How to fix it | Step |
| --- | --- | --- | --- | --- |
| O2 | **Limits for memory and processor.** No service in `compose.yaml` has one. | One service, for example the database while it builds an index, can take all the memory. The others become slow or are stopped. | Measure with `docker stats` while a full knowledge base is read. Then set `mem_limit` and `cpus` for each service, with values that can be changed in `.env`. | [4](#4-only-when-needed) |
| O4 | **Shared memory for PostgreSQL.** Docker gives the container 64 MB in `/dev/shm`. Building the search index with several processes needs more; taflux allows it 1 GB. | Reading a very large knowledge base for the first time could fail or be slow. Not tried. | Set `shm_size: 2gb` for the two PostgreSQL services in `compose.yaml` and check it with the next large measurement. | [4](#4-only-when-needed) |

### Never tried

| What | Step |
| --- | --- |
| HTTPS from another computer, and on Linux ([guide](docs/technical/guides/set-up-https.md)) | [2](#2-make-the-cloud-endpoint-ready) |
| The cloud endpoint on a real server at a provider. At the identity provider there: replacing the server, renewing the certificate, and a start after it has switched itself off | [2](#2-make-the-cloud-endpoint-ready) |
| The models on Linux ([guide](docs/technical/guides/run-the-models-on-linux.md), `compose.linux.yaml`) | when taflux moves to the private cloud |
| Restoring from S3, and the backup of the encrypted log there; from a folder, restoring was practiced once | [4](#4-only-when-needed): before real use with a backup on S3 |
| Many people at the same time, many connections to PostgreSQL | [4](#4-only-when-needed): before a larger team |
| A language model at a provider. Embedding model and reranker were [tried](docs/technical/crosscutting/models.md#set-up-a-provider) without Docker | [4](#4-only-when-needed): before using one |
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
