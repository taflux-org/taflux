# taflux — Begriffe Deutsch ↔ Englisch

Nachschlagewerk für die Begriffe der Oberfläche (`packages/editor/src/locales/{de-CH,en-US}.json`),
der Fachschicht (`packages/editor/src/lib/i18n.tsx`: `VALUE_LABEL`, `KEY_LABEL`, `AXIS_LABEL`, `KIND_LABEL`),
des Codes (`knowledge-store/src/types.ts`, `reasons.ts`, `mcp-server/src/tool-registry.ts`, Dateinamen, Tests),
von `.env.example` und der ADRs (`docs/adr/`). Ausführliche Definitionen: [`glossary.md`](glossary.md).

Spalten: **Deutsch** = Wort in `de-CH.json` bzw. in den ADRs; **Englisch** = Wort in `en-US.json`;
**Englisch (Alternative)** = Bezeichner im Code / Werkzeugname, wenn er abweicht.
Schlüssel wie `vp.title` sind i18n-Schlüssel. ⚠ markiert eine Inkonsistenz (Liste am Ende).

Stand: 2026-11-30, Commit `afbe98e`.

## 1. Struktur der Wissensbasis

| Deutsch | Alternative (deutsch) | Englisch | Englisch (Alternative) | Beschreibung / Verweise / ADR |
| --- | --- | --- | --- | --- |
| Wissensbasis | Wissensbestand ⚠ | Knowledge base | repo, bundle dir | `set.g.base`, `app.loading`; `ops.sev.knowledge` sagt «Wissensbestand» (I-12). `.env`: `TAFLUX_BUNDLE_DIR` |
| Repository | Repo | Repository | repo | Behälter von Bundles, selbst kein Bundle; `srv.repoRoot` «Repository-Wurzel», `schema/repo.md` = `RepoConfig` |
| Bundle | | Bundle | `bundle_id`, `bnd_…` | Englischer Begriff, feststehend; `bt.bundles`. ADR 0008, 0014, 0017 |
| Bundle-Wurzel | | Bundle root | | `mv.root`, `bt.root`, `bp.root` |
| Manifest | Bundle-Manifest | Manifest | `.taflux.yaml`, `BundleManifest` | ADR 0055, 0060 |
| Behälter | | Container | | Ordner ohne Manifest und ohne Notiz (`glossary.md` → Bundle) |
| Ordner | | Folder | `folder` | Suchschlüssel `ordner`/`folder` (`KEY_LABEL`) |
| Notiz | | Note | `note`, `NoteHeader` | Markdown-Datei; `page.note`, `nn.title` ⚠ I-1 |
| Abschnitt | | Section | `section`, `sec-…` | `tb.sectionShort`, `new.head`; Kernobjekt aller Achsen |
| Unterabschnitt | | Subsection | | `new.headChild`, `sec.addChild` |
| Überschrift | | Heading | `set_heading`, `promote_heading` | `he.label` |
| Ebene | | Level | `heading-level` | `he.level` |
| Titel | | Title | `set_note_title` | `he.title`, `fd.noteTitle` |
| Gliederung | | Outline | `toc` | `toc.button`; auch Kantenherkunft `rel.origin.structure` |
| Lage in der Notiz | | Place in the note | trail | `sec.trail` |
| Sidecar | Metadatei | Sidecar | `<notiz>.meta.yaml`, `meta-files` | Trägt Achsen je Abschnitt; im Code teils «Header» (ADR 0020) |
| Header | Kopf der Datei | Header | `header.ts`, `NoteHeader` | Frontmatter der Notiz (ADR 0020, 0036) |
| Arbeitsbaum | | Worktree | `worktree: true` | `glossary.md` → Arbeitsbaum-Werkzeug |
| Vorgaben (Datei) | | Defaults | `set_file_defaults`, `FileDefaults` | `fd.defaultsHead`, `fd.saved` |
| Verzeichnis | Abschnittsverzeichnis | Directory | `directory`, `catalog` ⚠ | ADR 0024, 0025, 0038; Code nennt es auch `catalog` (I-17) |
| Baumform | | Tree shape | `TreeFinding` | `bt.treeWarnings`; `TREE_FINDING_REASONS` |

## 2. Achsen eines Abschnitts und ihre Werte

| Deutsch | Alternative (deutsch) | Englisch | Englisch (Alternative) | Beschreibung / Verweise / ADR |
| --- | --- | --- | --- | --- |
| Achsen | Governance-Achsen | Axes | axes | `panel.axes`, `help.axesHead` |
| Art | Typ ⚠ | Kind | Type ⚠, `kind`, `type` | `AXIS_LABEL.kind`; im Vokabular «Typ/Typen» (`KIND_LABEL`, `set.kinds`, `new.typeLabel`). `set.th.kind` ist in de-CH unübersetzt «Kind» (I-2) |
| Klassifizierung | Vertraulichkeit ⚠, Klasse, Sichtbarkeit (alt) | Classification | `classification`, visibility (alt) | `KEY_EXTRA_ALIASES`; `new.defaultLevel` sagt «Vertraulichkeit» (I-5) |
| öffentlich | | public | `public` | `VALUE_LABEL` |
| intern | | internal | `internal` | |
| vertraulich | | confidential | `confidential` | |
| geheim | | secret | `secret` | «verlässt das Haus nie» (`glossary.md`) |
| Gültigkeit | | Valid ⚠ | Validity, `validity` | `AXIS_LABEL` en «Valid», Schlüssel `validity` (I-6). Bewusst nicht `status` (OKF), `types.ts` |
| aktuell | | current | `current` | |
| abgelöst | | superseded | `superseded`, `supersede_note` | `rel.superseded`, `sec.superseded`; Verb «ablösen» `mv.sup.do` |
| stillgelegt | | retired | `retired` | |
| Verbindlichkeit | | Bindingness | `tier`, `Tier` ⚠ | Code `Tier`; `vp.defaultTier` «default tier» (I-7) |
| verbindlich | | binding | `binding` | |
| empfohlen | | recommended | `recommended` | |
| informativ | | informational | `informational` | |
| Pflege | Pflege durch Maschinen | Maintenance | care ⚠, `curation`, `curation_cap` | Code `Curation`; `fd.cap` «machine care» (I-8) |
| nur Mensch | `nur_mensch` | human only | `human_only` | Anzeigeform mit `_`, wird getippt (`docs/i18n.md` Fall C) |
| Mensch im Zweifel | `mensch_im_zweifel` | human on doubt | `human_on_doubt` | |
| KI-gepflegt | `ki_gepflegt` | AI curated | `ai_curated` | |
| Aufbewahrung | | Retention | `retention`, `Retention` | Werte `lesson`/`history`/`reference` ohne Anzeigeform in `VALUE_LABEL` (I-9); `srv.retention_while_current` |
| Vertrauen / Bestätigungsstand | Vertrauensgrad | Trust | `trust`, `Trust` | Abgeleitet, nicht gespeichert (`types.ts` Achse 3) |
| bestätigt | | confirmed | `confirmed` | |
| bestätigt, andere Fassung | `bestätigt_andere_fassung` | confirmed, other text | `confirmed_other_text` | Bestätigungsanker passt nicht (`reviewed_body_hash`) |
| nicht bestätigt | ungeprüft ⚠, offen (alt) | unconfirmed | `unconfirmed` | `del.unconfirmed` «Ungeprüft» (I-4); «offen» bis 2026-11-25 (`VALUE_EXTRA_ALIASES`) |
| Geltung | Geltung der Regeln | Rules hold | `scope`, `RuleScope` | `roles.th.scope`; ADR 0036, 0049 |
| gilt nur in diesem Bundle | lokal | only in this bundle | `local` | `roles.scopeLocal` |
| gilt übergreifend | | beyond this bundle | `shared` | `roles.scopeShared` |
| Offenlegungsstufe | | Disclosure level | `ModelDisclosure`, L0–L3 | `glossary.md`; am Vertrauensraum |

## 3. Kanten, Relationen, Vorrang

| Deutsch | Alternative (deutsch) | Englisch | Englisch (Alternative) | Beschreibung / Verweise / ADR |
| --- | --- | --- | --- | --- |
| Kante | Relation ⚠, Verknüpfung ⚠ | Relation | Edge, Link ⚠, `edge` | `sec.edgesLabel` «Edges», `rel.add` «Add relation»→«Kante», `ep.title` «Links to confirm»→«Verknüpfungen» (I-3). ADR 0017, 0046, 0048, 0053 |
| Kuratierte Kanten | | Curated edges | `set_relation` | `rel.curated` |
| Kantentyp | Art der Kante | Kind of edge | relation term | `rel.type`; Vokabularsorte `relation` |
| Relation (Vokabular) | Relationen | Relation | `relation` | `KIND_LABEL`, `set.relations` |
| Gegenrichtung | | Reverse name | `reverse` | `vp.reverseLabel`; ADR 0044 |
| Kantenvorschlag | Vorschlag | Proposal | `proposed`, `EdgeState` | `sec.edgeProposed`; ADR 0048 |
| Verknüpfung bestätigen | | Confirm link | `settle_relation` | `rel.confirmEdge`, `ep.*`; ADR 0048 |
| ins Leere | | dangling | | `rel.dangling` |
| eingehend | | incoming | inward | `rel.incoming`, `rel.inward` «Eingehende Erwähnungen» |
| Erwähnungen | Verweise | Mentions | links, `referrers` | `rel.mentions`; Code `resolve_referrers`, `move-references` |
| Ähnlich (Index) | ähnlich nach Bedeutung | Similar | `similar` | `rel.similar`, `list.similar` |
| Zusammenhang | | Related | `note_context` | `rel.title`; `rb.context` «Ganzer Zusammenhang» |
| widerspricht | Widerspruch | contradiction | `contradiction` | Rolle; Kantenname `widerspricht`; `fr-CH` fehlt in `VALUE_LABEL` (I-10) |
| ausnahme_von | Ausnahme | exception | `exception` | Entsteht nur beim Auflösen (ADR 0018, 0047, 0050) |
| verfeinert | fasst genauer | refinement | `refinement` | ADR 0018; `prec.refines` |
| ersetzt | abgelöst durch | supersedes | `supersedes`, `superseded_by` | Demo-Vokabular |
| anders_geregelt_in | anders geregelt | ruled differently | `parallel` | ADR 0036; `prec.parallel`, `hid.parallel` |
| Vorrang | gilt dort vor | precedence | `precedence`, `takes precedence` | `prec.*`, `hidden-precedence` |
| Widerspruch auflösen | Auflösen | Resolve | `resolve_contradiction` | `rel.resolveTitle` |
| Notiz zur Kante | | Note on the relation | `set_relation_note` | `rel.noteEditHead` ⚠ «Notiz» = Freitext, nicht Datei (I-1) |
| Kanten-Cache | | Edge cache | `edge-cache` | ADR 0053, 0055 |
| Bundle-Grenze | | bundle boundary | cross-bundle | ADR 0036, 0046, 0047 |

## 4. Prüfung und Bestätigung

| Deutsch | Alternative (deutsch) | Englisch | Englisch (Alternative) | Beschreibung / Verweise / ADR |
| --- | --- | --- | --- | --- |
| Prüfung | Prüfen | Review | `review` | `home.startReview`, `ctx.review` «Zur Prüfung» |
| bestätigen | | Confirm | Mark reviewed ⚠, `confirm_section` | `sec.confirm`; aber `sec.confirmed` «Marked reviewed», `md.saveConfirm` «Save + Mark reviewed» (I-11) |
| Bestätigung | | Confirmation | `confirmation`, `classification_confirmed_at` | `glossary.md` → Klassifizierungs-Bestaetigung |
| Bestätigungsanker | | Confirmation anchor | `reviewed_body_hash` | `glossary.md` |
| Zuletzt geprüft | | Last reviewed | `last_reviewed` | `AXIS_LABEL.lastReviewed`, `dash.recent` |
| Geprüft | | Reviewed | `reviewed` | Suchschlüssel `geprüft` |
| Prüfdurchgang | | Review run | session | `session.region`, `proc.review` |
| Prüfstapel | | Review stack | | `toast.recall` |
| Prüfwarteschlange | Wiedervorlage | Review queue | `list_review_queue` | Nur in Doku; UI kennt das Wort nicht (I-13) |
| Prüfgrund | | Reason for review | `reason`, `ReviewReason` | `panel.reason`; `REVIEW_REASONS` → `rq.<kennung>` |
| Prüfzyklus | Rollierender Prüfzyklus | Review cycle | `run_review_cycle` | `set.cycle.title`; ADR 0023, 0038; `.env` `TAFLUX_REVIEW_CYCLE*` |
| Prüfrhythmus | | Review cadence | | `set.review` (Einstellungsgruppe) ⚠ neben Prüfintervall (I-14) |
| Prüfintervall | Prüfung alle … | Review interval | `review_interval`, `interval` | `fd.interval`, `set.th.interval` |
| Stichtag | vor Stichtag | Cut-off | `stale` | `rb.tag.stale`; `VALUE_LABEL` it «scaduto», fr «périmé» (I-15) |
| nie geprüft | | never reviewed | `never` | `cat.never`, `rb.tag.never` |
| andere Fassung | Text geändert | Text changed | `outdated` | `rb.tag.outdated` |
| Maschine fragt | Agent schlägt vor | Agent proposes | `asked`, `proposal` | `cat.asked`, `rb.tag.asked` |
| zurückgezogen | | Withdrawn | `withdrawn` | `cat.withdrawn` |
| wiedereröffnet | | Reopened | `reopened`, `ReopenReason` | ADR 0048 |
| Anhebungsvorschlag | Vorschlag | Proposed change | `proposed_changes`, `propose_change` | `glossary.md` |
| Gewähren / Ablehnen | | Grant / Refuse | | `ask.grant`, `ask.refuse` |
| Vier-Augen-Prinzip | | Four-eyes principle | `four_eyes` | `roles.th.fourEyes`; ADR 0020, 0050 |

## 5. Ausnahmen und Widersprüche über Bundle-Grenzen

| Deutsch | Alternative (deutsch) | Englisch | Englisch (Alternative) | Beschreibung / Verweise / ADR |
| --- | --- | --- | --- | --- |
| Widerspruch | | Contradiction | `contradiction` | `oc.head`; ADR 0036, 0037 |
| Offener Widerspruch | | Open contradiction | `list_open_contradictions` | `oc.count`, `sec.blockedHiddenHead` |
| Verborgener Widerspruch | | Hidden contradiction | `contradiction-hidden` | ADR 0037; `hid.*` |
| Ausnahme beantragen | Antrag | Request an exception | `request_exception` | `exc.requestHead`; ADR 0047 |
| Antrag | | Request | `requested` | `exc.requestSubmit` «Send the request»→«Antrag stellen» |
| Genehmigen | Genehmigung | Approve | `approved`, `decide_exception` | `exr.approve` |
| Ablehnen | abgelehnt | Reject | `rejected` | `exr.reject` |
| erloschen | | lapsed | `lapsed`, `list_lapsed_exceptions` | `hid.exceptionLapsed` |
| Begründung | | Reason | `reason`, `note` | `exc.reason` «Reason (required)»; ⚠ «Reason» auch für Prüfgrund (I-16) |
| Regel | | Rule | rule | `exc.rule`, `exr.rule` |

## 6. Eingang, Quarantäne, an taflux vorbei

| Deutsch | Alternative (deutsch) | Englisch | Englisch (Alternative) | Beschreibung / Verweise / ADR |
| --- | --- | --- | --- | --- |
| Eingang | Eingangs-Repo | Inbox | `inbox`, `list_inbox` | `bt.inbox`; ADR 0013, 0063; `.env` `TAFLUX_INBOX_TOKEN` |
| Einordnen | | File | `file_note`, `inbox-filing` | `if.title` «File the inbox»; ⚠ `fd.open` «File…» → «Datei…» (I-18) |
| Ziel | Ziel-Bundle, Zielordner | Destination | `target_bundle` | `bp.dest`, `if.chooseFirst` |
| Quarantäne | | Quarantine | `quarantine`, `list_quarantine` | `ctx.quarantine` |
| Freigeben | Befreien ⚠ | Release | `free_section` ⚠ | `quar.release`, `home.startQuar`; Kommentar in `QuarantinePanel.tsx` «Befreien ≠ Bestätigen» (I-25) |
| Verwerfen | | Discard | reject | `quar.discard`, `ep.reject` (Englisch «Discard», Schlüssel `reject`) |
| Übernehmen | | Take over | `apply_proposal`, takeover | `quar.proposalApply` |
| eingegangen | | arrived | `arrived` | Suchschlüssel `eingegangen` |
| blind geschrieben | | blind write | `blindwrite` | `quar.noFile`, `mark.blindBy` |
| an taflux vorbei | | past taflux | unaddressed | `un.mark`; `adopt_unaddressed_sections`, ADR 0026 |
| Herkunft (Client) | | Source | `SourceTaflux`, `SectionOrigin` | `quar.unknownSource` «unbekannter Client» |

## 7. Rollen, Anmeldung, Nachvollziehbarkeit

| Deutsch | Alternative (deutsch) | Englisch | Englisch (Alternative) | Beschreibung / Verweise / ADR |
| --- | --- | --- | --- | --- |
| Rollen je Bundle | | Roles per bundle | `set_bundle_roles` | `set.people`; ADR 0014 |
| Lesergruppen | Leserkreis, lesend | Reader groups | `readers`, reader circle | `bt.readersLabel`, `oc.role.reader`; ADR 0010 (Leserkreis) |
| ändern dürfen | ändernd | maintainers | `maintainers` | `roles.th.maintainers` lässt den englischen Namen auch in de-CH stehen (I-19) |
| bestätigen dürfen | bestätigend | confirmers | `confirmers` | `roles.th.confirmers` |
| admin | Admin | admin | `admins` | `schema/repo.md`; ADR 0015, 0065 schreibt «Admin»/«admins» gemischt |
| Zuständig | Besitzer | Owner | `owner` | Verantwortliche Person/Gruppe einer Datei (`fd.owner`) |
| Gruppe | | Group | `groups` | aus dem IdP; `signin.who` |
| Anmelden / Abmelden | | Sign in / Sign out | `sign-in`, OIDC | ADR 0011, 0051 |
| Einzelperson | Modus «Einzelperson» | Single person | `TAFLUX_SINGLE_PERSON_*` | ADR 0016, 0051 |
| Identity Provider | IdP | Identity Provider | `TAFLUX_OIDC_*` | ADR 0011, 0012 |
| im Auftrag | | on behalf of | `agent-tokens`, acting rights | ADR 0011, 0051 |
| Akteur | | Actor | `Actor` (`agent`/`human`) | `glossary.md`; `TAFLUX_ACTOR` |
| Agent | Maschine ⚠ | Agent | `agent`, machine | `mg.proposal`, aber `cat.asked` «A machine is asking» (I-20) |
| Nachvollziehbarkeit | | Accountability | `get_accountability` | `set.accountability` |
| Git-Autor | | Git author | `git_author`, `GitAuthorMode` | `.env` `TAFLUX_GIT_AUTHOR_*` |
| Pseudonym | Kennung der Person | Pseudonym | `pseudonym`, `person-ids` | `set.acc.git.pseudonym` |
| Protokoll | Audit-Log | Log | `audit`, `audit_person` | `set.acc.auditT` «Person im Protokoll» |
| Aufbewahrung (Monate) | | Kept for months | retention ⚠ | `set.acc.keepT`; gleiches deutsches Wort wie Achse Aufbewahrung (I-9) |

## 8. Suche, Index, Auslieferung

| Deutsch | Alternative (deutsch)          | Englisch | Englisch (Alternative) | Beschreibung / Verweise / ADR |
| --- |--------------------------------| --- | --- | --- |
| Suche | Suchen                         | Search | `find_sections` (Editor), `search_knowledge` (Agent) | ADR 0040: Suche im Editor ist keine Auslieferung |
| Suche nach Bedeutung | Vektorsuche, semantische Suche | Search by meaning | `find-sections-meaning`, `semantic` | `list.searchingMeaning`; ADR 0040, 0041 |
| Wortsuche | Volltext                       | Full-text search | FTS, `pg_search` | `.env` `TAFLUX_FTS_*`; ADR 0004 |
| Treffer |                                | Match / Hit | `hit`, `QueryHit` | `list.count`, `hit.region` |
| Filter | Eingrenzen                     | Filter / Narrow down | `filter` | `sug.filters`, `panel.narrow` |
| Ausdruck / Auswahl |                                | Expressions / Pickers | advanced / simple | `mode.toAdvanced` |
| Ansicht |                                | View | views | `panel.views`, `app.viewPick` |
| Kontext |                                | Context | `ctx` | `panel.inContext` |
| Zwischenspeicher der Suche |                                | Search cache | `search-cache` | `set.find.cacheT` |
| Suchindex | Index                          | Search index | `index`, `search-index` | `rel.origin.index`; ADR 0003, 0025 |
| Index neu bauen | Neubau                         | Rebuild index | `rebuild_index` | `ba.rebuild` |
| Neu einlesen | neu indexiert ⚠               | Read again / Reindex | reindex, `check_bundle` | `bm.reindex` vs. `ba.reindexed` «Reindexed» (I-21); ADR 0028, 0033 |
| Vektoren neu berechnen |                                | Compute vectors anew | `recompute_vectors` | `bm.reembed` |
| Kleiner Lauf / voller Lauf | Lauf                           | small / full pass | `pass`, `runs`, `bundle-pass` | ADR 0028, 0054, 0059, 0066 |
| Indexdienst | Index-Service ⚠               | Indexer | `indexer` | ADR 0007 «Index-Service», sonst «Indexdienst» (I-22) |
| Konsistenzprüfung | Konsistenz-Check ⚠            | Consistency check | `check_consistency`, `rolling-check` | ADR 0027 vs. 0064 (I-22) |
| Reranker |                                | Reranker | `reranker` | ADR 0005, 0041, 0045; `.env` `TAFLUX_RERANK*` |
| Vertrauensraum | Raum, Trust Space ⚠           | Trust space | `TrustSpace`, `trust-spaces.md` | ADRs schreiben «Trust Space» (58×), `glossary.md` «Vertrauensraum»; UI `del.space` «Raum» (I-23) |
| Geschlossenster Raum |                                | most closed space | `local`, most closed database | `glossary.md`; Code-Kommentare «most closed» |
| Filternder Raum |                                | filtering space | `isFilteringSpace` | |
| Cloud-Endpunkt |                                | Cloud endpoint | `cloud-endpoint` | ADR 0031; `.env` `TAFLUX_CLOUD_PROFILE` |
| Profil |                                | Profile | `read-write`/`read-only`/`write-only` | `.env` ⚠ Bindestrich, Code `read_write` (I-24) |
| Auslieferung |                                | Delivery | `delivery_id`, `list_deliveries` | `set.delivery`, `del.title` |
| Auslassung |                                | Omission | `OmissionSubject`, withheld | `glossary.md`; `further_dev/delivery-omissions…` |
| Frage | Anfrage                        | Query | `query` | `del.query` |
| Werkzeug |                                | Tool | `tool-registry` | ADR 0010 |

## 9. Vokabular

| Deutsch | Alternative (deutsch) | Englisch | Englisch (Alternative) | Beschreibung / Verweise / ADR |
| --- | --- | --- | --- | --- |
| Vokabular | | Vocabulary | `Vocabulary`, `list_vocabulary` | `vp.title`; ADR 0034 |
| Begriff | | Term | `term` | `vp.addLabel` |
| Typen | Typ | Types | `type`, `KIND_LABEL` | `set.kinds`; Bundles, Typen, Tags als Sorten (`kind`) |
| Tag | Schlagwort | Tag | `tag` | Doku: «Schlagworte» (Demo-Vokabular) |
| Synonym | | Synonym | `synonyms` | `vp.dropSyn` |
| kuratiert | | curated | | `ax.notCurated` |
| aufnehmen | | Add | `add_vocabulary_term` | `vp.addBtn` |
| zusammenführen | | Merge | `merge_vocabulary_terms` | `vp.mergeLabel`; ⚠ auch Text-Merge `mg.*` |
| umbenennen | | Rename | `rename_vocabulary_term` | |
| beschreiben | | Describe | `describe_vocabulary_term` | |

## 10. Betrieb, Verwaltung (Einstellungen, `.env.example`)

| Deutsch | Alternative (deutsch) | Englisch | Englisch (Alternative) | Beschreibung / Verweise / ADR |
| --- | --- | --- | --- | --- |
| Einstellungen | | Settings | `SettingsModal` | `app.settings` |
| Betrieb | | Operations | ops | `set.g.ops` |
| Betriebsmeldungen | | Operational notices | `list_operational_notices` | ADR 0065; `ops.*` |
| Bericht | | Report | | `ops.report` |
| Erledigt | | Done | `mark_operational_notice_done` | `ops.markDone` |
| Import | Importieren | Import | `import_note` | `ba.import` |
| Zurücksetzen | | Reset | `reset_knowledge` | Freigabephrase `DELETE ALL KNOWLEDGE` |
| Sicherung | | Backup | `BACKUP_*`, restic | `.env.example` |
| Schnappschuss | | Snapshot | restic | `.env.example` |
| Schlüssel | | Key / Token / Secret | `*_TOKEN`, `*_SECRET`, `*_API_KEY` | `.env.example` mischt «Schluessel» für alle drei |
| Netz innen / DMZ | | inside / dmz | `TAFLUX_INSIDE_SUBNET` | `.env.example` |
| Leistungsziel | | Performance target | `*.load.test` | ADR 0029, 0035 |
| Schreibsperre | Sperre je Repository | Write lock | `write-lock` | ADR 0006, 0062 |
| Commit | committen | Commit | git | ADR 0019, 0062 |

## Inkonsistenzen

| Nr. | Fundstelle | Befund | Vorschlag |
| --- | --- | --- | --- |
| I-1 | `md.promote`, `rel.inwardHint`, `rel.noteEditHead` | «Create as new **note**» → «neuen **Abschnitt**»; «**notes** that link here» → «**Abschnitte**, …». Zudem «Notiz» = Datei und = Freitext an Kante. | EN «section» verwenden; Freitext «Bemerkung» o. ä. |
| I-2 | `set.th.kind` | de-CH «Kind» (unübersetzt); sonst «Art» bzw. «Typ». | «Art» oder «Sorte» |
| I-3 | `rel.*`, `sec.edgesLabel`, `ep.*`, `md.link` | Ein Begriff, vier Wörter: Relation / Edge / Link / Kante / Verknüpfung; «Link» zugleich Hyperlink. | DE «Kante», EN «edge» durchgehend |
| I-4 | `del.unconfirmed` | «Ungeprüft», Wert heisst sonst «nicht bestätigt». | «Nicht bestätigt» |
| I-5 | `new.defaultLevel` | «Vertraulichkeit», Achse heisst «Klassifizierung». | angleichen |
| I-6 | `AXIS_LABEL.validity` (en) | «Valid», Schlüssel/sonst «Validity». | «Validity» |
| I-7 | `vp.defaultTier`, `types.ts` | EN «tier»/Code `Tier` vs. UI «Bindingness». | Kommentar in `types.ts` mit Verweis |
| I-8 | `fd.cap`, `fd.capAt`, `srv.defaults_cap_invalid`, Code `curation` | EN «care» vs. Achse «Maintenance»; Code `curation`. | «maintenance» in EN-Texten |
| I-9 | `VALUE_LABEL`, `set.acc.keepT` | Achse `retention` (`lesson`/`history`/`reference`) ohne Anzeigeform; «Aufbewahrung» auch für Protokoll-Monate. | Werte in `VALUE_LABEL` ergänzen; Protokoll: «Aufbewahrungsdauer» |
| I-10 | `VALUE_LABEL["fr-CH"]` | `contradiction` fehlt (de/it vorhanden). | `contradiction: "contradiction"` ergänzen |
| I-11 | `sec.confirmed`, `md.saveConfirm` | EN «Mark reviewed» vs. «Confirm» (DE beides «bestätigen»). | EN «Confirm(ed)» |
| I-12 | `ops.sev.knowledge` | «Wissensbestand» vs. «Wissensbasis». | ggf. beabsichtigt (Inhalt vs. System) – prüfen |
| I-13 | `glossary.md` | «Prüfwarteschlange» und «Wiedervorlage» für dieselbe Sache; UI: «Zur Prüfung», «Prüfstapel». | einen Begriff festlegen |
| I-14 | `set.review` vs. `fd.interval` | «Prüfrhythmus» (Gruppe) neben «Prüfintervall» (Feld). | klären, ob verschieden |
| I-15 | `VALUE_LABEL.stale` | de «vor_stichtag», it «scaduto» (abgelaufen), fr «périmé». | Bedeutung angleichen |
| I-16 | `exc.reason`, `panel.reason` | EN «Reason» für Begründung und Prüfgrund. | «Justification» o. ä. für Antrag |
| I-17 | Code `catalog-*` vs. ADR «Verzeichnis» (`directory`) | Zwei englische Wörter für das Abschnittsverzeichnis. | im Code-Kommentar verknüpfen |
| I-18 | `fd.open` vs. `if.*` | EN «File…» = Datei-Dialog, «File» = einordnen. | `fd.open`: «File settings…» |
| I-19 | `roles.th.*`, `oc.role.*` | de-CH zeigt `readers/maintainers/confirmers` englisch, an anderer Stelle «lesend/ändernd/bestätigend». | bewusst? Dann im Glossar festhalten |
| I-20 | `cat.asked`, `VALUE_LABEL.asked` | «Maschine» vs. «Agent». | «Agent» |
| I-21 | `ba.reindexed`, `bm.reindex`, `ba.rebuild` | «neu indexiert», «neu eingelesen», «neu gebaut» für ähnliche Vorgänge. | Unterschied dokumentieren |
| I-22 | ADR 0007, 0027 | «Index-Service», «Konsistenz-Check» statt «Indexdienst», «Konsistenzprüfung». | ADR-Titel angleichen |
| I-23 | ADRs vs. `glossary.md` vs. UI | «Trust Space» (ADRs) / «Vertrauensraum» (Glossar) / «Raum» (UI). | einen deutschen Begriff wählen |
| I-24 | `.env.example` vs. `tool-registry.ts` | `read-write`/`write-only` (Profil) vs. `read_write`/`write_only` (`CloudAccess`, Registry). | Schreibweise vereinheitlichen oder Kommentar |
| I-25 | `free_section`, `QuarantinePanel.tsx` | Werkzeug «free», Kommentar «Befreien», UI «Release/Freigeben». | Kommentar im Werkzeug |
| I-26 | Test-Dateinamen | `wegwerf-pruefen-bundle`, `wegwerf-schreiben-bundles` deutsch zwischen englischen Namen; `m4b-*` nach Meilensteinen benannt. | ggf. umbenennen |
| I-27 | ADR 0004–0006 | Titel mit englischen Fachwörtern (Hybrid Search, Write Lock, Two-Pass Retrieval), spätere ADRs deutsch. | Schreibweise festlegen |
