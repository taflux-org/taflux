---
type: Decisions
title: "Decisions"
description: "All architecture decision records by topic, and important decisions that have none."
tags: [decisions, adr]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-27T08:00:00Z" }
x-doc-code:
  - docs/adr/README.md
---

# Decisions

The architecture decision records (ADRs) say why taflux is built the way it is. Each one
describes a single decision, with the options that were rejected. Most of the first 70 are in
German; this page gives their meaning in English.

An ADR is not rewritten. If a decision changes, a new ADR replaces the old one or a part of it.
The section «Status» in the ADR says so. **If an ADR and the source code differ, the source code
is right.**

## Knowledge and files

The files in Git are the truth. Everything else is a copy.

| ADR | Decision |
| --- | --- |
| [0068](../../adr/0068-okf-header-einzige-wahrheit.md) | The header of the note is the only place for the state of its sections. |
| [0096](../../adr/0096-taflux-writes-okf-v0-3-and-reads-what-others-write-in-it.md) | Notes follow OKF v0.3. |
| [0097](../../adr/0097-taflux-keys-x-taflux-state-and-x-taflux-source.md) | Data that only taflux needs has names of its own. |
| [0095](../../adr/0095-generated-only-on-a-change-of-content-file-verified-with-the-latest-time-per-actor.md) | When a change counts as new content. |
| [0082](../../adr/0082-confirmation-list-keeps-only-entries-a-fixed-rule-selects.md) | Which confirmations stay in the header. |
| [0098](../../adr/0098-links-follow-okf-v0-3-taflux-uri-unique-section-ids-export-for-in-house-use.md) | Links and addresses; the export is a copy for in-house use. |
| [0099](../../adr/0099-section-ids-start-with-four-hex-digits-and-are-checked-against-the-whole-base.md) | Section IDs start with four digits and are unique. |
| [0100](../../adr/0100-a-footnote-cites-a-source-entry-and-taflux-writes-its-definition-in-the-section.md) | Footnotes cite a source. |
| [0063](../../adr/0063-regel-fuer-neue-namen.md) | Names of new files and folders. |
| [0042](../../adr/0042-abgeleitete-dateien-aus-auszuegen.md) | Generated lists come from short extracts of each note. |

## Writing

One write at a time, completely or not at all.

| ADR | Decision |
| --- | --- |
| [0006](../../adr/0006-schreiben-nacheinander-sperre-je-repository.md) | One write lock per repository. |
| [0019](../../adr/0019-schreiben-im-team-direkt-auf-main.md) | taflux commits directly to `main`. |
| [0026](../../adr/0026-alles-oder-nichts-nicht-committete-aenderungen-bleiben-unberuehrt.md) | A write is all or nothing, and it never overwrites changes made outside taflux. |
| [0039](../../adr/0039-schreiben-wartet-nicht-auf-den-indexdienst.md) | A write does not wait for the index service. |
| [0062](../../adr/0062-commit-ohne-den-index-von-git.md) | Commits without the staging area of Git, because this is faster. |
| [0013](../../adr/0013-eingang-je-bundle.md) | One inbox per bundle. |
| [0017](../../adr/0017-keine-includes-kanten-ueber-bundle-grenzen.md) | Bundles do not contain each other. |
| [0088](../../adr/0088-notes-move-within-a-bundle-bundles-renamed-and-deleted-by-admins.md) | Moving notes, renaming and deleting bundles. |

## People, roles and sign-in

taflux always knows who is asking.

| ADR | Decision |
| --- | --- |
| [0011](../../adr/0011-anmeldung-beim-idp-agent-im-auftrag.md) | Sign-in at the identity provider; an agent acts on behalf of a person. |
| [0012](../../adr/0012-agenten-tokens-des-idp-direkt-pruefen.md) | The endpoint checks tokens itself. |
| [0016](../../adr/0016-einzelperson-ohne-idp.md) | A mode for one single person. |
| [0051](../../adr/0051-immer-eine-bekannte-person.md) | taflux runs only with a known person. |
| [0014](../../adr/0014-rollen-je-bundle.md) | Roles per bundle. |
| [0021](../../adr/0021-eine-entscheidungsstelle-authorize.md) | One function decides about permissions. |
| [0010](../../adr/0010-leserkreis-an-der-werkzeuggrenze.md) | [Reader groups](../glossary/reader-groups.md) are checked before every tool. |
| [0015](../../adr/0015-gesperrte-bundles-unsichtbar.md) | Closed bundles are invisible. |
| [0020](../../adr/0020-vier-augen-prinzip-zuletzt-geaendert-von.md) | Four-eyes principle. |
| [0125](../../adr/0125-to-review-holds-what-the-person-can-settle.md) | «To review» holds what the person can settle. |
| [0078](../../adr/0078-my-area-a-bundle-read-by-one-person.md) | «My area» for one person. |
| [0124](../../adr/0124-my-area-is-chosen-among-the-bundles-and-deleted-by-its-person.md) | «My area» stands among the bundles; the person deletes it herself. |
| [0022](../../adr/0022-row-level-security-zurueckgestellt.md) | No row-level security in the database. |
| [0032](../../adr/0032-row-level-security-weiter-zurueckgestellt.md) | This stays so, although the editor reads from the database. |
| [0110](../../adr/0110-the-text-an-agent-replaced-is-shown-to-people-only.md) | No agent reads text from the Git history. |
| [0112](../../adr/0112-the-audit-log-records-no-searches-and-nothing-git-already-holds.md) | The audit log records no searches, and nothing that Git already holds. |
| [0113](../../adr/0113-encrypted-log-of-the-sections-an-agent-received.md) | An encrypted log records which sections an agent received; taflux cannot read it. |

## Confidentiality and trust spaces

What a model must not see is not in its database.

| ADR | Decision |
| --- | --- |
| [0003](../../adr/0003-suchindex-in-postgres-je-raum-eine-datenbank.md) | PostgreSQL, one database per [trust space](../glossary/trust-space.md). |
| [0031](../../adr/0031-cloud-endpunkt-ohne-geschlossenen-bestand.md) | The cloud endpoint has no closed knowledge. |
| [0128](../../adr/0128-for-an-agent-a-section-in-quarantine-does-not-exist.md) | For an agent, a section in quarantine does not exist. |
| [0083](../../adr/0083-cloud-endpoint-on-a-host-of-its-own-inside-fetches-over-https.md) | The cloud endpoint can run on a server of its own. |
| [0111](../../adr/0111-edge-suggestions-by-a-model-at-a-provider-only-for-the-whole-closed-trust-space.md) | A language model at a provider only if it may see everything. |
| [0114](../../adr/0114-the-cloud-agent-learns-that-a-rule-has-an-exception-it-cannot-see.md) | The cloud agent learns that a rule has an exception it cannot see. |

## Search

Words and meaning together.

| ADR | Decision |
| --- | --- |
| [0004](../../adr/0004-hybride-suche-pg-search-und-pgvector.md) | Word search and vector search combined. |
| [0005](../../adr/0005-vektoren-qwen3-mrl-halfvec-reranker.md) | The models, and shortened vectors. |
| [0009](../../adr/0009-suche-nur-in-lesbaren-bundles.md) | The search only looks into readable bundles. |
| [0041](../../adr/0041-reranker-kopf-aus-beiden-armen.md) | What the reranker reads. |
| [0045](../../adr/0045-reranker-4b-nur-fuer-agenten.md) | The reranker only for agents. |
| [0130](../../adr/0130-agents-read-several-sections-with-their-edges-in-one-call-from-the-search-index.md) | Agents read several sections with their edges in one call. |
| [0131](../../adr/0131-a-search-returns-excerpts-and-at-most-one-whole-text.md) | A search returns excerpts and at most one whole text. |
| [0132](../../adr/0132-an-agent-changes-a-section-only-with-the-checksum-of-the-text-it-read.md) | An agent changes a section only with the checksum of the text it read. |
| [0133](../../adr/0133-agents-learn-about-notes-and-edges-from-the-database.md) | Agents learn about notes and edges from the database. |
| [0134](../../adr/0134-a-search-follows-the-edges-of-its-first-hits-itself.md) | A search follows the edges of its first hits itself. |
| [0135](../../adr/0135-every-section-an-agent-gets-has-a-link-into-the-editor.md) | Every section an agent gets has a link into the editor. |
| [0136](../../adr/0136-the-data-of-an-answer-does-not-repeat-its-text-for-agents.md) | The data of an answer does not repeat its text for agents. |
| [0040](../../adr/0040-suche-nach-bedeutung-im-editor.md) | Search by meaning in the editor. |
| [0069](../../adr/0069-treffer-einer-suche-mit-einer-abfrage-lesen.md) | All hits are read with one query. |
| [0071](../../adr/0071-search-table-partitioned-by-reader-groups.md) | The search table is divided by reader groups. |
| [0072](../../adr/0072-narrowed-search-index-first-exact-up-to-a-limit.md) | How a search in one folder works. |
| [0073](../../adr/0073-word-search-reads-the-note-title.md) | The word search also reads the title of the note. |
| [0074](../../adr/0074-edge-ends-and-section-lookups-read-only-their-partitions.md) | Looking up edges and sections quickly. |
| [0075](../../adr/0075-similar-sections-in-the-editor-without-reranker-and-delivery.md) | Similar sections in the editor. |
| [0076](../../adr/0076-word-search-finds-word-beginnings.md) | The word search finds beginnings of words. |

## Index service

One service writes the databases, and it can always start again from Git.

| ADR | Decision |
| --- | --- |
| [0007](../../adr/0007-indexdienst-ein-schreiber-endpunkte-lesen.md) | One index service writes, the endpoints only read. |
| [0025](../../adr/0025-verzeichnis-und-suchindex-zwischenspeicher-wahrheit-in-git.md) | The databases are copies of Git. |
| [0030](../../adr/0030-ein-indexdienst-fuer-jeden-betrieb-sqlite-entfernt.md) | PostgreSQL in every installation. |
| [0028](../../adr/0028-kleiner-lauf-und-neu-einlesen-des-indexdienstes.md) | After a commit, only changed notes are read. |
| [0033](../../adr/0033-neu-einlesen-nur-wo-eine-aenderung-wirkt.md) | What a change of settings triggers. |
| [0034](../../adr/0034-vokabular-wirkt-nur-auf-die-metadaten-kopie.md) | What a change of the vocabulary triggers. |
| [0055](../../adr/0055-voller-lauf-je-bundle-bei-einer-manifest-aenderung.md) | What a change of a bundle triggers. |
| [0027](../../adr/0027-konsistenz-check-meldet-repariert-nicht.md) | A check compares the databases with Git. |
| [0064](../../adr/0064-rollierende-konsistenzpruefung-je-bundle.md) | This check runs bundle by bundle. |
| [0077](../../adr/0077-index-service-reads-an-announced-commit-at-once.md) | An announced commit is read at once. |
| [0053](../../adr/0053-kanten-je-notiz-im-cache-der-geschlossensten-datenbank.md) | Edges are cached. |
| [0054](../../adr/0054-nur-kanten-auf-abschnitte-mit-neuem-ort-neu-schreiben.md) | Only affected edges are written again. |
| [0056](../../adr/0056-worker-threads-fuer-die-arbeit-je-notiz.md) | Work is spread over several threads. |
| [0057](../../adr/0057-raeume-und-verzeichnis-gleichzeitig-schreiben.md) | The databases of the trust spaces are written at the same time. |
| [0058](../../adr/0058-indizes-nach-dem-laden-bei-leerer-datenbank.md) | Indexes are built after loading. |
| [0059](../../adr/0059-kleiner-lauf-nur-ueber-die-betroffenen-notizen.md) | A small pass touches only affected notes. |
| [0060](../../adr/0060-bundle-karte-am-letzten-commit-und-git-fuer-viele-dateien.md) | Settings count as of the last commit. |
| [0061](../../adr/0061-den-baum-eines-commits-einmal-listen.md) | The file tree is listed only once. |
| [0066](../../adr/0066-kleiner-lauf-ohne-den-ganzen-baum.md) | A small pass does not list the whole tree. |
| [0067](../../adr/0067-voller-lauf-in-portionen.md) | A full pass works in portions. |
| [0129](../../adr/0129-the-directory-does-not-wait-for-the-vectors.md) | The directory does not wait for the vectors. |

## Review, edges and contradictions

People judge; taflux only points something out.

| ADR | Decision |
| --- | --- |
| [0023](../../adr/0023-pruefzyklus-im-editor-server-index-ohne-takt.md) | The review cycle and its limit. |
| [0038](../../adr/0038-pruefzyklus-ueber-das-abschnittsverzeichnis.md) | How overdue sections are found. |
| [0081](../../adr/0081-review-interval-of-a-type-set-by-an-admin.md) | Administrators set the review intervals. |
| [0018](../../adr/0018-kante-verfeinert-ausnahme-nur-aus-widerspruch.md) | The edges «refines» and «exception to». |
| [0044](../../adr/0044-jede-relation-hat-eine-gegenrichtung.md) | Every edge has a name for the other direction. |
| [0036](../../adr/0036-widersprueche-ueber-bundle-grenzen.md) | Contradictions across bundles. |
| [0037](../../adr/0037-verborgene-widersprueche-sichtbar-machen.md) | How hidden contradictions become visible. |
| [0046](../../adr/0046-kanten-ueber-bundle-grenzen-nennen-schreiben-bestaetigen.md) | Edges into bundles someone cannot read. |
| [0047](../../adr/0047-ausnahme-ueber-bundle-grenzen-antrag-und-genehmigung.md) | Exceptions across bundles need an approval. |
| [0048](../../adr/0048-kante-oeffnet-keinen-abschnitt-vorschlag-urteil-an-texte-gebunden.md) | An edge is a proposal until a person decides. |
| [0049](../../adr/0049-projektregel-blockiert-keine-firmenregel-geltung-nur-am-bundle.md) | Where the rules of a bundle hold. |
| [0050](../../adr/0050-ausnahme-durch-aufloesen-bei-vier-augen-nur-antrag.md) | Exceptions with the four-eyes principle. |
| [0079](../../adr/0079-staleness-search-after-the-answer-for-people.md) | An agent learns if a new section may replace an older one. |
| [0085](../../adr/0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md) | A language model suggests edges. |
| [0086](../../adr/0086-between-two-local-bundles-only-related-and-terms-with-a-role-are-protected.md) | Which edges are allowed between bundles. |
| [0087](../../adr/0087-edge-suggestions-every-type-either-direction-what-set-relation-takes-best-five.md) | What the suggester may suggest. |

## Editor

| ADR | Decision |
| --- | --- |
| [0001](../../adr/0001-mehrsprachigkeit-ohne-i18n-bibliothek.md) | Several languages without a library. |
| [0024](../../adr/0024-editor-listen-vom-server-aus-dem-verzeichnis.md) | Lists come from the server, page by page. |
| [0043](../../adr/0043-im-suchpanel-waehlt-nur-die-tastatur.md) | Only the keyboard selects in the search panel. |
| [0093](../../adr/0093-one-folder-tree-for-every-place-ark-tree-view-inbox-left-out.md) | One folder tree everywhere. |
| [0094](../../adr/0094-app-shell-split-into-src-shell-without-a-change-of-behaviour.md) | How the code of the editor is divided. |
| [0101](../../adr/0101-explorer-shows-bundles-folders-and-notes-in-a-navigation-drawer.md) | The explorer. |
| [0102](../../adr/0102-explorer-with-favourites-and-a-list-view-bundles-and-roles-in-one-table.md) | Favourites, and bundles with roles in one table. |
| [0103](../../adr/0103-the-search-field-shows-the-place-as-a-symbol-and-the-list-names-it.md) | The search field shows where it searches. |
| [0104](../../adr/0104-the-view-stands-in-the-search-field-and-the-list-is-as-wide-as-the-field.md) | The width of the list. |
| [0105](../../adr/0105-views-below-the-field-one-search-panel-and-a-list-in-three-steps.md) | The views, the search panel and the size of the list. |
| [0106](../../adr/0106-in-l-a-match-names-the-section-it-stands-below.md) | Where a match is shown in the large list. |
| [0107](../../adr/0107-explorer-docks-beside-the-list-and-shows-folders-before-notes.md) | The explorer beside the list. |
| [0108](../../adr/0108-in-the-explorer-tab-leads-from-a-row-to-its-symbols.md) | The Tab key in the explorer. |
| [0109](../../adr/0109-each-search-and-each-folder-found-is-a-step-in-the-browser-history.md) | A search is a step in the browser history. |

## Performance

| ADR | Decision |
| --- | --- |
| [0029](../../adr/0029-leistungsziel-jeder-schritt-unter-100-ms.md) | Every step in the editor takes less than 100 ms. |
| [0035](../../adr/0035-leistung-bei-grossem-bestand.md) | Limits for a large knowledge base. |
| [0070](../../adr/0070-planungsgroesse-1-000-000-notizen-gemessen.md) | Measured with 1,000,000 notes. |

## Operation and tools

| ADR | Decision |
| --- | --- |
| [0002](../../adr/0002-eingang-rpxy.md) | rpxy as the gateway. |
| [0084](../../adr/0084-hosts-set-up-with-compose-cloud-init-and-scripts.md) | How servers are set up. |
| [0065](../../adr/0065-betriebsmeldungen-mit-bericht.md) | Messages for administrators. |
| [0052](../../adr/0052-apache-2-0-fuer-das-ganze-repository.md) | Apache License 2.0. |
| [0089](../../adr/0089-node-26-pnpm-installed-by-npm-on-debian-bookworm.md) | Node.js 26. |
| [0123](../../adr/0123-the-taflux-image-builds-on-debian-trixie.md) | The taflux image builds on Debian trixie. |
| [0126](../../adr/0126-the-added-compose-files-stand-in-docker-compose.md) | Where the Compose files are. |
| [0127](../../adr/0127-one-version-in-one-place-semantic-versioning-with-alpha-and-beta.md) | How versions are numbered. |
| [0090](../../adr/0090-tsdown-builds-the-packages-instead-of-tsup.md) | tsdown builds the packages. |
| [0091](../../adr/0091-biome-lints-instead-of-eslint-no-formatter-yet-typescript-7-only.md) | Biome checks the code. |
| [0092](../../adr/0092-biome-formats-the-code-two-spaces-width-120-imports-sorted.md) | Biome formats the code. |

## Replaced completely

| ADR | Replaced by | What it said |
| --- | --- | --- |
| [0008](../../adr/0008-partitionierung-nach-bundle.md) | [0071](../../adr/0071-search-table-partitioned-by-reader-groups.md) | The search table was divided by bundle. |
| [0080](../../adr/0080-list-recently-created-and-maybe-outdated.md) | [0085](../../adr/0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md) | A list of notes that could be outdated. |

Other ADRs are replaced only in part.

## Decisions without an ADR

These decisions shape taflux, but no ADR explains them. Whoever wants to change one of them does
not find the reasons in one place:

| Decision | Where it can be found today |
| --- | --- |
| Agents connect through the Model Context Protocol, and also the editor uses these tools | source code |
| Knowledge is stored as files in Git, and not in a database | assumed by many ADRs |
| Four levels of classification, and a person must confirm the level | concept, source code |
| Only a person may confirm | concept, several ADRs |
| [Protection zones](../glossary/protection-zone.md) as separate installations | [design](../../entwurf/separate-repositories-joint-queries.md) and roadmap |
| The embedding model needs [no consent](../crosscutting/models.md) for a provider | nowhere |

## See also

- [Solution strategy](../introduction/solution-strategy.md): the most important ideas together
- [Risks and open points](../quality/risks.md)
