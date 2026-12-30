# taflux — Begriffe Deutsch ↔ Englisch

Nachschlagewerk für die Begriffe der Oberfläche (`packages/editor/src/locales/{de-CH,en-US}.json`),
der taflux-Begriffe im Editor (`packages/editor/src/lib/i18n.tsx`: `VALUE_LABEL`, `KEY_LABEL`, `AXIS_LABEL`, `KIND_LABEL`),
des Codes (`knowledge-store/src/types.ts`, `reasons.ts`, `mcp-server/src/tool-registry.ts`, Dateinamen, Tests),
von `.env.example` und der ADRs (`docs/adr/`). Ausführliche Definitionen (englisch): [Glossar der technischen Dokumentation](technical/index.md#glossary);
wo die früheren deutschen Einträge stehen: [`glossary.md`](glossary.md).

Spalten: **Deutsch** = Wort in `de-CH.json` bzw. in den ADRs; **Englisch** = Wort in `en-US.json`;
**Englisch (Alternative)** = Bezeichner im Code / Werkzeugname, wenn er abweicht.
Schlüssel wie `vp.title` sind i18n-Schlüssel. ⚠ markiert eine Inkonsistenz, die noch offen ist (Liste am Ende,
mit Stand je Eintrag).


## 1. Struktur der Wissensbasis

| Deutsch | Alternative (deutsch) | Englisch | Englisch (Alternative) | Beschreibung / Verweise / ADR |
| --- | --- | --- | --- | --- |
| Wissensbasis | | Knowledge base | repo, bundle dir | `set.g.base`, `app.loading`, `ops.sev.knowledge` (I-12). `.env`: `TAFLUX_BUNDLE_DIR` |
| Repository | Repo | Repository | repo | Behälter von Bundles, selbst kein Bundle; `srv.repoRoot` «Repository-Wurzel», `schema/repo.md` = `RepoConfig` |
| Bundle | | Bundle | `bundle_id`, `bnd_…` | Englischer Begriff, feststehend; `bt.bundles`. ADR 0008, 0014, 0017 |
| Bundle-Wurzel | | Bundle root | | `mv.root`, `bt.root`, `bp.root` |
| Manifest | Bundle-Manifest | Manifest | `.taflux.yaml`, `BundleManifest` | ADR 0055, 0060 |
| Behälter | | Container | | Ordner ohne Manifest und ohne Notiz (`glossary.md` → Bundle) |
| Ordner | | Folder | `folder` | Suchschlüssel `ordner`/`folder` (`KEY_LABEL`) |
| Notiz | | Note | `note`, `NoteHeader` | Markdown-Datei; `page.note`, `nn.title`. Der Freitext an einer Kante heisst «Bemerkung» (E-1) |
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
| Verzeichnis | Abschnittsverzeichnis | Directory | `directory`, `catalog` | ADR 0024, 0025, 0038; im Code und im Schema der Datenbank heisst dasselbe `catalog` (I-17) |
| Baumform | | Tree shape | `TreeFinding` | `bt.treeWarnings`; `TREE_FINDING_REASONS` |

## 2. Achsen eines Abschnitts und ihre Werte

| Deutsch | Alternative (deutsch) | Englisch | Englisch (Alternative) | Beschreibung / Verweise / ADR |
| --- | --- | --- | --- | --- |
| Achsen | Governance-Achsen | Axes | axes | `panel.axes`, `help.axesHead` |
| Art | Typ | Kind | Type, `kind`, `type` | `AXIS_LABEL.kind`, `set.th.kind` (I-2); im Vokabular heisst die Sorte «Typ/Typen» (`KIND_LABEL`, `set.kinds`, `new.typeLabel`). fr «Type», it «Tipo» |
| Klassifizierung | Klasse, Sichtbarkeit (alt) | Classification | `classification`, visibility (alt) | `KEY_EXTRA_ALIASES`; `new.defaultLevel`, `new.inherits` (I-5) |
| öffentlich | | public | `public` | `VALUE_LABEL` |
| intern | | internal | `internal` | |
| vertraulich | | confidential | `confidential` | |
| geheim | | secret | `secret` | «verlässt das Haus nie» (`glossary.md`) |
| Gültigkeit | | Validity | `validity` | `AXIS_LABEL` (I-6). Bewusst nicht `status` (OKF), `types.ts` |
| aktuell | | current | `current` | |
| abgelöst | | superseded | `superseded`, `supersede_note` | `rel.superseded`, `sec.superseded`; Verb «ablösen» `mv.sup.do` |
| stillgelegt | | retired | `retired` | |
| Verbindlichkeit | | Bindingness | `tier`, `Tier` | `tier`/`Tier` nur im Code und als Schlüssel im Header, Kommentar in `types.ts`; `vp.defaultTier` (I-7) |
| verbindlich | | binding | `binding` | |
| empfohlen | | recommended | `recommended` | |
| informativ | | informational | `informational` | |
| Pflege | Pflege durch Maschinen | Maintenance | `curation`, `curation_cap` | Code `Curation`; `fd.cap`, `fd.capAt` (I-8) |
| nur Mensch | `nur_mensch` | human only | `human_only` | Anzeigeform mit `_`, wird getippt ([Add a value of taflux](technical/guides/translate-the-editor.md#add-a-value-of-taflux)) |
| Mensch im Zweifel | `mensch_im_zweifel` | human on doubt | `human_on_doubt` | |
| KI-gepflegt | `ki_gepflegt` | AI curated | `ai_curated` | |
| Aufbewahrung | | Retention | `retention`, `Retention` | Werte `lesson`/`history`/`reference` vorerst ohne Anzeigeform in `VALUE_LABEL` (E-5); `srv.retention_while_current` |
| Vertrauen / Bestätigungsstand | Vertrauensgrad | Trust | `trust`, `Trust` | Abgeleitet, nicht gespeichert (`types.ts` Achse 3) |
| bestätigt | | confirmed | `confirmed` | |
| bestätigt, andere Fassung | `bestätigt_andere_fassung` | confirmed, other text | `confirmed_other_text` | Bestätigungsanker passt nicht mehr zum Text |
| nicht bestätigt | offen (alt) | unconfirmed | `unconfirmed` | I-4; alte Form «offen» findet weiter (`VALUE_EXTRA_ALIASES`) |
| Geltung | Geltung der Regeln | Rules hold | `scope`, `RuleScope` | `roles.th.scope`; ADR 0036, 0049 |
| gilt nur in diesem Bundle | lokal | only in this bundle | `local` | `roles.scopeLocal` |
| gilt übergreifend | | beyond this bundle | `shared` | `roles.scopeShared` |
| Offenlegungsstufe | | Disclosure level | `ModelDisclosure`, L0–L3 | `glossary.md`; am Vertrauensraum |

## 3. Kanten, Relationen, Vorrang

| Deutsch | Alternative (deutsch) | Englisch | Englisch (Alternative) | Beschreibung / Verweise / ADR |
| --- | --- | --- | --- | --- |
| Kante | | Edge | `edge`, Werkzeuge `*_relation` | `sec.edgesLabel` «Kanten», `ep.title` «Kanten zu bestätigen». «Relation» nur für die Sorte im Vokabular, «Link» nur für Hyperlinks (E-2). ADR 0017, 0046, 0048, 0053 |
| Kuratierte Kanten | | Curated edges | `set_relation` | `rel.curated` |
| Kantentyp | Art der Kante | Kind of edge | relation term | `rel.type`; Vokabularsorte `relation` |
| Relation (Vokabular) | Relationen | Relation | `relation` | `KIND_LABEL`, `set.relations` |
| Gegenrichtung | | Reverse name | `reverse` | `vp.reverseLabel`; ADR 0044 |
| Kantenvorschlag | Vorschlag | Proposal | `proposed`, `EdgeState` | `sec.edgeProposed`; ADR 0048 |
| Kante bestätigen | | Confirm edge | `settle_relation` | `rel.confirmEdge`, `ep.*`; ADR 0048 |
| ins Leere | | dangling | | `rel.dangling` |
| eingehend | | incoming | inward | `rel.incoming`, `rel.inward` «Eingehende Erwähnungen» |
| Erwähnungen | Verweise | Mentions | links, `referrers` | `rel.mentions`; Code `resolve_referrers`, `move-references` |
| Ähnlich (Index) | ähnlich nach Bedeutung | Similar | `similar` | `rel.similar` |
| Zusammenhang | | Related | `note_context` | `rel.title`; `rb.context` «Ganzer Zusammenhang» |
| widerspricht | Widerspruch | contradiction | `contradiction` | Rolle; Kantenname `widerspricht`; `VALUE_LABEL` in allen vier Sprachen (I-10) |
| ausnahme_von | Ausnahme | exception | `exception` | Entsteht nur beim Auflösen (ADR 0018, 0047, 0050) |
| verfeinert | fasst genauer | refinement | `refinement` | ADR 0018; `prec.refines` |
| ersetzt | abgelöst durch | supersedes | `supersedes`, `superseded_by` | Demo-Vokabular |
| anders_geregelt_in | anders geregelt | ruled differently | `parallel` | ADR 0036; `prec.parallel`, `hid.parallel` |
| Vorrang | gilt dort vor | precedence | `precedence`, `takes precedence` | `prec.*`, `hidden-precedence` |
| Widerspruch auflösen | Auflösen | Resolve | `resolve_contradiction` | `rel.resolveTitle` |
| Bemerkung zur Kante | | Remark on the edge | `set_relation_note` | `rel.noteEditHead`; fr «Remarque», it «Osservazione» (E-1) |
| Kanten-Cache | | Edge cache | `edge-cache` | ADR 0053, 0055 |
| Bundle-Grenze | | bundle boundary | cross-bundle | ADR 0036, 0046, 0047 |

## 4. Prüfung und Bestätigung

| Deutsch | Alternative (deutsch) | Englisch | Englisch (Alternative) | Beschreibung / Verweise / ADR |
| --- | --- | --- | --- | --- |
| Prüfung | Prüfen | Review | `review` | `home.startReview`, `ctx.review` «Zur Prüfung» |
| bestätigen | | Confirm | `confirm_section` | `sec.confirm`, `sec.confirmed` «Confirmed», `md.saveConfirm` «Save + confirm» (I-11) |
| Bestätigung | | Confirmation | `confirmation`, `classification_confirmed_at` | `glossary.md` → Klassifizierungs-Bestaetigung |
| Bestätigungsanker | | Confirmation anchor | `hash` in `VerifiedEntry` | sha256 über den Text beim Bestätigen (`anchorHash`, `derive.ts`); `glossary.md` |
| Zuletzt geprüft | | Last reviewed | `last_reviewed` | abgeleitet aus `verified`, nicht gespeichert (`derive.ts`); `AXIS_LABEL.lastReviewed`, `dash.recent` |
| Geprüft | | Reviewed | `reviewed` | Suchschlüssel `geprüft` |
| Prüfdurchgang | | Review run | session | `session.region`, `proc.review` |
| Prüfstapel | | Review stack | | `toast.recall` |
| Prüfwarteschlange | | Review queue | `list_review_queue` | Nur in Doku; UI kennt das Wort nicht (E-3) |
| Prüfgrund | | Reason for review | `reason`, `ReviewReason` | `panel.reason`; `REVIEW_REASONS` → `rq.<kennung>` |
| Prüfzyklus | Rollierender Prüfzyklus | Review cycle | `run_review_cycle` | `set.cycle.title`; ADR 0023, 0038; `.env` `TAFLUX_REVIEW_CYCLE*` |
| Prüfrhythmus | | Review cadence | | `set.review`: Name der Einstellungsgruppe; das Feld darin heisst Prüfintervall (I-14) |
| Prüfintervall | Prüfung alle … | Review interval | `review_interval`, `interval` | `fd.interval`, `set.th.interval` |
| Stichtag | vor Stichtag | Cut-off | `stale` | `rb.tag.stale`; `VALUE_LABEL` de `vor_stichtag`, it `prima_del_riferimento`, fr `avant_la_référence`; alt `scaduto`, `périmé` (I-15) |
| nie geprüft | | never reviewed | `never` | `cat.never`, `rb.tag.never` |
| andere Fassung | Text geändert | Text changed | `outdated` | `rb.tag.outdated` |
| Ein Agent fragt | Agent schlägt vor, Maschine fragt (alt) | An agent is asking | `asked`, `proposal` | `cat.asked`, `rb.tag.asked`; Suchwert `agent_fragt`, alt `maschine_fragt` (I-20) |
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
| Begründung | | Justification | `reason`, `note` | `exc.reason` «Justification (required)»; «Reason» bleibt für den Prüfgrund (I-16) |
| Regel | | Rule | rule | `exc.rule`, `exr.rule` |

## 6. Eingang, Quarantäne, an taflux vorbei

| Deutsch | Alternative (deutsch) | Englisch | Englisch (Alternative) | Beschreibung / Verweise / ADR |
| --- | --- | --- | --- | --- |
| Eingang | Eingangs-Repo | Inbox | `inbox`, `list_inbox` | `bt.inbox`; ADR 0013, 0063; `.env` `TAFLUX_INBOX_TOKEN` |
| Einordnen | | File | `file_note`, `inbox-filing` | `if.title` «File the inbox»; daneben `fd.open` «File settings…» / «Titel und Vorgaben der Datei…» (I-18) |
| Ziel | Ziel-Bundle, Zielordner | Destination | `target_bundle` | `bp.dest`, `if.chooseFirst` |
| Quarantäne | | Quarantine | `quarantine`, `list_quarantine` | `ctx.quarantine` |
| Freigeben | Befreien (nur in Kommentaren) | Release | `free_section` | `quar.release`, `home.startQuar`; die Kommentare bei `free_section` und in `QuarantinePanel.tsx` nennen das Wort der Oberfläche (I-25) |
| Verwerfen | | Discard | reject | `quar.discard`, `ep.reject` (Englisch «Discard», Schlüssel `reject`) |
| Übernehmen | | Take over | `apply_proposal`, takeover | `quar.proposalApply` |
| eingegangen | | arrived | `arrived` | Suchschlüssel `eingegangen` |
| blind geschrieben | | blind write | `blindwrite` | `quar.noFile`, `mark.blindBy` |
| an taflux vorbei | | outside taflux | unaddressed | `un.mark`; `adopt_unaddressed_sections`, ADR 0026 |
| Herkunft (Client) | | Source | `SourceTaflux`, `SectionOrigin` | `quar.unknownSource` «unbekannter Client» |

## 7. Rollen, Anmeldung, Nachvollziehbarkeit

| Deutsch | Alternative (deutsch) | Englisch | Englisch (Alternative) | Beschreibung / Verweise / ADR |
| --- | --- | --- | --- | --- |
| Rollen je Bundle | | Roles per bundle | `set_bundle_roles` | `set.bundles` «Bundles und Rollen»; ADR 0014, ADR 0102 |
| Lesergruppen | Leserkreis, lesend | Reader groups | `readers`, `readerGroups` | `bt.readersLabel`, `oc.role.reader`; ADR 0010 (Leserkreis) |
| ändern dürfen | ändernd | maintainers | `maintainers` | `roles.th.maintainers` «maintainers – dürfen ändern»: der englische Name ist der Schlüssel in `.taflux.yaml`, der getippt wird (I-19) |
| bestätigen dürfen | bestätigend | confirmers | `confirmers` | `roles.th.confirmers` |
| admin | Admin | admin | `admins` | `schema/repo.md`; ADR 0015, 0065 schreibt «Admin»/«admins» gemischt |
| Zuständig | Besitzer | Owner | `owner` | Verantwortliche Person/Gruppe einer Datei (`fd.owner`) |
| Gruppe | | Group | `groups` | aus dem IdP; `signin.who` |
| Anmelden / Abmelden | | Sign in / Sign out | `sign-in`, OIDC | ADR 0011, 0051 |
| Einzelperson | Modus «Einzelperson» | Single person | `TAFLUX_SINGLE_PERSON_*` | ADR 0016, 0051 |
| Mein Bereich | persönlicher Bereich | My area | personal area, `person:<id>` | `ctx.myArea`, `create_my_area`, `delete_my_area`, `list_unused_areas`; ADR 0078, ADR 0124 |
| Identity Provider | IdP | Identity Provider | `TAFLUX_OIDC_*` | ADR 0011, 0012 |
| im Auftrag | | on behalf of | `agent-tokens`, acting rights | ADR 0011, 0051 |
| Akteur | | Actor | `Actor` (`agent`/`human`) | `glossary.md`; `TAFLUX_ACTOR` |
| Agent | Maschine (alt) | Agent | `agent`, machine | `mg.proposal`, `cat.asked` (I-20) |
| Nachvollziehbarkeit | | Accountability | `get_accountability` | `set.accountability` |
| Git-Autor | | Git author | `git_author`, `GitAuthorMode` | `.env` `TAFLUX_GIT_AUTHOR_*` |
| Pseudonym | Kennung der Person | Pseudonym | `pseudonym`, `person-ids` | `set.acc.git.pseudonym` |
| Protokoll | Audit-Log | Log | `audit`, `audit_person` | `set.acc.auditT` «Person im Protokoll» |
| Aufbewahrungsdauer | | Kept for how many months | | `set.acc.keepT`, Monate im Protokoll; nicht die Achse Aufbewahrung (I-9) |

## 8. Suche, Index, Auslieferung

| Deutsch | Alternative (deutsch)          | Englisch | Englisch (Alternative) | Beschreibung / Verweise / ADR |
| --- |--------------------------------| --- | --- | --- |
| Suche | Suchen                         | Search | `find_sections` (Editor), `search_knowledge` (Agent) | ADR 0040: Suche im Editor ist keine Auslieferung |
| Suche nach Bedeutung | Bedeutungssuche, Vektorsuche, semantische Suche | Search by meaning | `find-sections-meaning`, `semantic` | `list.searchingMeaning`; Block der Ergebnisliste «Bedeutungssuche» `list.similarHeading`; ADR 0040, 0041 |
| Wortsuche | Volltext                       | Word search, Full-text search | FTS, `pg_search` | `.env` `TAFLUX_FTS_*`; Block der Ergebnisliste «Wortsuche» `list.wordsHeading`; ADR 0004 |
| Treffer |                                | Match / Hit | `hit`, `QueryHit` | `list.count`, `hit.region` |
| Filter | Eingrenzen                     | Filter / Narrow down | `filter` | `sug.filters`, `panel.narrow` |
| Ausdruck / Auswahl |                                | Expressions / Pickers | advanced / simple | `mode.toAdvanced` |
| Ansicht |                                | View | views | `panel.views`, `app.viewPick` |
| Kontext |                                | Context | `ctx` | `panel.inContext` |
| Zwischenspeicher der Suche |                                | Search cache | `search-cache` | `set.find.cacheT` |
| Suchindex | Index                          | Search index | `index`, `search-index` | `rel.origin.index`; ADR 0003, 0025 |
| Index neu bauen | Neubau                         | Rebuild index | `rebuild_index` | `ba.rebuild`, Meldung danach `ba.reindexed` «Index neu gebaut» (I-21) |
| Neu einlesen |                                | Read again | reindex | `bm.reindex`: ein Bundle; ADR 0028, 0033, 0064 (I-21) |
| Vektoren neu berechnen |                                | Compute vectors anew | `recompute_vectors` | `bm.reembed` |
| Kleiner Lauf / voller Lauf | Lauf                           | small / full pass | `pass`, `runs`, `bundle-pass` | ADR 0028, 0054, 0059, 0066; voller Lauf in Portionen (`FULL_PASS_PORTION`): ADR 0067 |
| Indexdienst |                                | Indexer | `indexer` | ADR 0007 (I-22) |
| Konsistenzprüfung |                                | Consistency check | `check_consistency` | ganze Wissensbasis, von Hand; ADR 0027 (I-22) |
| Rollierende Konsistenzprüfung | Prüfung je Bundle             | Rolling check | `check_bundle`, `rolling-check`, `bundle_checks` | ein Bundle nach dem anderen; `bm.*`, `.env` `TAFLUX_INDEXER_CHECK_CYCLE_DAYS`; ADR 0064 |
| Reranker |                                | Reranker | `reranker` | ADR 0005, 0041, 0045; `.env` `TAFLUX_RERANK*` |
| Vertrauensraum | Raum | Trust space | `TrustSpace`, `trust-spaces.md` | ADRs und `glossary.md` «Vertrauensraum»; in der Oberfläche «Raum» (E-4) |
| Schutzzone | Zone | Protection zone | – | eigene Installation mit eigenen Servern und Passwörtern; kein Name im Code; [Protection zone](technical/glossary/protection-zone.md) |
| Geschlossenster Raum |                                | most closed space | `local`, most closed database | `glossary.md`; Code-Kommentare «most closed» |
| Filternder Raum |                                | filtering space | `isFilteringSpace` | |
| Cloud-Endpunkt |                                | Cloud endpoint | `cloud-endpoint` | ADR 0031; `.env` `TAFLUX_CLOUD_PROFILE` |
| Profil |                                | Profile | `write-only`/`read-write` | `.env` `TAFLUX_CLOUD_PROFILE` mit Bindestrich; passt zu `cloud_access: write_only`/`read_write` beim Vertrauensraum (`CloudAccess`, Unterstrich). `.env.example` erklärt beide nebeneinander (I-24) |
| Auslieferung |                                | Delivery | `delivery-finding.ts` | Antwort auf die Suche eines Agenten; wird nicht aufgezeichnet (ADR 0112) |
| Auslassung |                                | Omission | `OmissionSubject`, withheld | `glossary.md` |
| Frage | Anfrage                        | Query | `query` | |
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
| Betriebsmeldungen | | Operational notices | `OperationalNotice`, `list_operational_notices` | ADR 0065; `ops.*`, Einstellung `operational_notices`; nicht `onNotice` (Hinweis im Achsenpanel) |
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
| Name einer neuen Datei | | New file name | `isAllowedName`, `suggestName` | Kleinbuchstaben, Ziffern, `-`, `_`; ä → ae; ADR 0063 |

## Inkonsistenzen

Stand je Eintrag: **aufgelöst** = Texte, Code und Kommentare sind angepasst; **festgehalten** = keine
Inkonsistenz, der Unterschied ist gewollt und oben beschrieben. Die Entscheide zu E-1 bis E-5 stehen im
Abschnitt «Auflösen der Inkonsistenzen».

| Nr. | Fundstelle | Befund | Stand |
| --- | --- | --- | --- |
| I-1 | `md.promote`, `rel.inwardHint`, `rel.note*` | EN «Create as new **note**», «**notes** that link here», obwohl Abschnitte gemeint sind. Zudem heisst «Notiz» die Datei und der Freitext an einer Kante. | aufgelöst: «Create as new section», «sections that link here». Freitext an der Kante: «Bemerkung» (E-1) |
| I-2 | `set.th.kind` | de-CH, fr-CH, it-CH zeigten «Kind» unübersetzt. | aufgelöst: «Art», «Type», «Tipo» wie `AXIS_LABEL` |
| I-3 | `rel.*`, `sec.edgesLabel`, `ep.*`, `md.link` | Ein Begriff, mehrere Wörter: Relation / Edge / Link / Kante / Verknüpfung; «Link» ist zugleich Hyperlink. | aufgelöst (E-2) |
| I-4 | `del.unconfirmed` | «Ungeprüft», der Wert heisst sonst «nicht bestätigt». | aufgelöst: «Nicht bestätigt», «Non confirmé», «Non confermato» |
| I-5 | `new.defaultLevel`, `new.inherits` | «Vertraulichkeit», die Achse heisst «Klassifizierung». | aufgelöst, in allen vier Sprachen |
| I-6 | `AXIS_LABEL.validity` (en) | «Valid» statt «Validity». | aufgelöst |
| I-7 | `vp.defaultTier`, `types.ts` | EN «tier» / Code `Tier`, Oberfläche «Bindingness». | aufgelöst: «default bindingness», Kommentar in `types.ts` |
| I-8 | `fd.cap`, `fd.capAt`, `srv.defaults_cap_invalid` | EN «care», die Achse heisst «Maintenance». | aufgelöst: «maintenance»; Code bleibt `curation` |
| I-9 | `VALUE_LABEL`, `set.acc.keepT` | Achse `retention` (`lesson`/`history`/`reference`) ohne Anzeigeform; «Aufbewahrung» auch für die Monate im Protokoll. | aufgelöst: «Aufbewahrungsdauer in Monaten». Anzeigeform der drei Werte: festgehalten (E-5) |
| I-10 | `VALUE_LABEL["fr-CH"]` | `contradiction` fehlte. | aufgelöst |
| I-11 | `sec.confirmed`, `md.saveConfirm` | EN «Mark reviewed» neben «Confirm». | aufgelöst: «Confirmed», «Save + confirm» |
| I-12 | `ops.sev.knowledge` | «Wissensbestand» neben «Wissensbasis». | aufgelöst: «Wissensbasis» |
| I-13 | `glossary.md` | «Prüfwarteschlange» und «Wiedervorlage» für dieselbe Sache; Oberfläche: «Zur Prüfung», «Prüfstapel». | aufgelöst (E-3) |
| I-14 | `set.review`, `fd.interval` | «Prüfrhythmus» neben «Prüfintervall». | festgehalten: Gruppe und Feld |
| I-15 | `VALUE_LABEL.stale` | de «vor_stichtag», it «scaduto» (abgelaufen), fr «périmé». | aufgelöst: `prima_del_riferimento`, `avant_la_référence`; alte Formen finden weiter |
| I-16 | `exc.reason`, `panel.reason` | EN «Reason» für Begründung und Prüfgrund. | aufgelöst: «Justification (required)» |
| I-17 | Code `catalog` vs. ADR «Verzeichnis» (`directory`) | Zwei englische Wörter für das Abschnittsverzeichnis. | festgehalten: dieselbe Sache |
| I-18 | `fd.open` vs. `if.*` | EN «File…» = Einstellungen der Datei, «File» = einordnen. | aufgelöst: «File settings…» |
| I-19 | `roles.th.*`, `oc.role.*` | de-CH zeigt `readers/maintainers/confirmers` englisch, anderswo «lesend/ändernd/bestätigend». | festgehalten: Schlüssel in `.taflux.yaml` |
| I-20 | `cat.asked`, `VALUE_LABEL.asked` | «Maschine» neben «Agent». | aufgelöst: «Agent»; alte Formen finden weiter |
| I-21 | `ba.reindexed`, `bm.reindex`, `ba.rebuild` | «neu indexiert», «neu eingelesen», «neu gebaut» für ähnliche Vorgänge. | aufgelöst: `ba.reindexed` ist die Meldung nach «Index neu bauen» und heisst jetzt so |
| I-22 | ADR 0005–0007, 0025–0028, 0033, 0053–0057 | «Index-Service», «Konsistenz-Check» statt «Indexdienst», «Konsistenzprüfung». | aufgelöst in den ADRs und `adr/README.md`; Konzept und ältere Entwürfe nicht geändert |
| I-23 | ADRs vs. `glossary.md` vs. Oberfläche | «Trust Space» (ADRs) / «Vertrauensraum» (Glossar) / «Raum» (Oberfläche). | aufgelöst (E-4) |
| I-24 | `.env.example` vs. `trust-spaces.ts` | `read-write`/`write-only` (Profil) vs. `read_write`/`write_only` (`cloud_access`). | festgehalten: zwei Einstellungen; vereinheitlichen würde bestehende `.env` brechen |
| I-25 | `free_section`, `QuarantinePanel.tsx` | Werkzeug «free», Kommentar «Befreien», Oberfläche «Release/Freigeben». | aufgelöst: Kommentare nennen das Wort der Oberfläche |
| I-26 | Test-Dateinamen | `wegwerf-pruefen-bundle`, `wegwerf-schreiben-bundles` deutsch zwischen englischen Namen; `m4b-*` nach Meilensteinen benannt. | festgehalten: «wegwerf» verlangt `arbeitsweise.md`, die Dateien werden nicht committet; `m4b-*` ist Geschichte |
| I-27 | ADR 0004–0006 | Titel mit englischen Fachwörtern (Hybrid Search, Write Lock, Two-Pass Retrieval), spätere ADRs deutsch. | festgehalten: `arbeitsweise.md` §9, englischer Fachbegriff zuerst |

## Auflösen der Inkonsistenzen

E-1 bis E-4 sind in Texten, Tests und ADRs umgesetzt; E-5 hält fest, dass vorerst nichts zu tun ist.

| Nr. | zu | Entscheid |
| --- | --- | --- |
| E-1 | I-1 | Der Freitext an einer Kante heisst DE «Bemerkung», EN «Remark» (fr/it entsprechend), damit «Notiz» nur die Datei meint. Betrifft die Schlüssel `rel.note*` und ihre Tests. Der Werkzeugname `set_relation_note` bleibt. |
| E-2 | I-3 | Überall DE «Kante», EN «edge». «Relation» bleibt nur für die Sorte im Vokabular (Kantentyp, `KIND_LABEL`, `set.relations`), «Link» nur für Hyperlinks. «Verknüpfung» fällt weg, auch in `ep.*`. Viele Texte und Tests, darum ein eigener Schritt. |
| E-3 | I-13 | In der Doku heisst es «Prüfwarteschlange» (review queue), passend zu `list_review_queue`; «Wiedervorlage» fällt weg (`glossary.md`). Der Knopf «Zur Prüfung» in der Oberfläche bleibt. |
| E-4 | I-23 | Im deutschen Text heisst es «Vertrauensraum» (etwa 58 Stellen «Trust Space» in den ADRs); die Oberfläche darf kurz «Raum» sagen. «Trust Space» ist ein Begriff von taflux, kein geläufiger Fachbegriff; die Regel «englischer Fachbegriff zuerst» (`arbeitsweise.md` §9) greift darum nicht. Im Code bleiben `TrustSpace` und `trust-spaces.md`. |
| E-5 | I-9 | Die Werte `lesson`, `history`, `reference` der Achse Aufbewahrung bekommen vorerst keine Anzeigeform in `VALUE_LABEL`. Sie kommt, sobald die Oberfläche die Werte irgendwo anzeigt. |
