# Meilenstein 5 — Geteilter Betrieb (Version 2)

*Version 2 vom 2026-11-19, neu geschrieben nach dem Stand von Code und
Entscheiden an diesem Tag. Version 1 (Entwurf 2026-10-04, nachgeführt bis
2026-11-19) liegt in [`graveyard/entwurf-meilenstein-5-v1.md`](../graveyard/entwurf-meilenstein-5-v1.md). Was aus
ihr nicht übernommen wurde und warum, steht in §8.*

*So ist dieses Dokument zu lesen: §1 sagt je Schritt, was gebaut ist und
was offen bleibt. Was entschieden ist, steht in einem ADR (`docs/adr/`), und
hier steht nur der Verweis. Was nicht entschieden ist, steht in §4, mit
Empfehlung. Was zum Betrieb gehört, steht in [`betrieb-container.md`](../betrieb-container.md)
und `INSTALL.md`, nicht hier ([`arbeitsweise.md`, «Entscheide (ADR) und wohin Offenes gehört»](../arbeitsweise.md#tfx-b613b6e)).*

## 0. Kurz

Meilenstein 5 macht aus taflux ein System für mehrere Menschen:

- echte Personen über einen Identity Provider (IdP, die Stelle, bei der man
  sich anmeldet und die sagt, in welchen Gruppen jemand ist);
- Berechtigung je Bundle (lesen, ändern, bestätigen, verwalten);
- ein geteilter Suchindex in PostgreSQL;
- Schreiben im Team;
- ein zentraler Zugang zu Cloud-Modellen.

| # | Schritt | Stand 2026-11-19 |
| --- | --- | --- |
| 1 | Infrastruktur: PostgreSQL, Testebenen, Compose | **gebaut** |
| 2 | Suchindex mit Suchraum je Anfrage | **gebaut**; Row-Level Security zurückgestellt (ADR 0022) |
| 3 | Personen, Gruppen, Entscheidungsstelle | **grösstenteils gebaut**; offen: Entra ID, Anmeldeserver für Apps, Vorführung nie gelaufen |
| 4 | Rollen und Schreiben im Team | **gebaut**; zurückgestellt: Forgejo, Pull Requests von aussen |
| 5 | Über Bundle-Grenzen: Sichten, Prüf-Kaskade | nicht angefangen, **gross** |
| 6 | Merge in drei Spalten | wartet mit Forgejo |
| 7 | Cloud-Gateway, zentrales Audit, Abnahme für den Pilotbetrieb | nicht angefangen, **gross** |

Der Aufwand wird nicht als feste Zahl geführt, sondern laufend nachgeführt.

## 1. Die Schritte: gebaut und offen

### Schritt 1 — Infrastruktur

**Gebaut** (ADR 0003 bis 0008):

- PostgreSQL 18 mit pgvector (Vector Search, semantische Suche) und
  pg_search (Full-Text Search mit BM25) im Container. Das Abbild baut
  `docker/postgres/Dockerfile`.
- Eine Datenbank je Trust Space (`taflux_closed`, `taflux_cloud`), mit
  eigenen Zugangsdaten (ADR 0003).
- Hybrid Search: Reciprocal Rank Fusion (RRF) führt die Ergebnislisten
  beider Suchen zusammen (ADR 0004). Vektoren von Qwen3-Embedding, gekürzt
  gespeichert, mit optionalem Reranker (ADR 0005).
- Ein Indexdienst (`taflux-indexer`) liest den committeten Stand und
  schreibt als einziger in die Datenbanken. Die Endpunkte lesen nur
  (ADR 0007).
- Die Tabelle `docs` hat eine Partition (Teiltabelle) je Bundle (ADR 0008).
- Schreibvorgänge nacheinander, ein Write Lock je Repository (ADR 0006).
- ~~SQLite bleibt für Entwicklung und Tests (ADR 0003).~~ *Seit
  2026-11-20:* SQLite ist entfernt; alle Tests laufen gegen PostgreSQL und
  scheitern ohne `TAFLUX_TEST_PG_URL` mit klarer Meldung (`TEST.md`,
  docs/entwurf/cloud-endpunkt-und-verzeichnis.md §1.3).
- *Seit 2026-11-21:* Die Listen des Editors kommen aus dem Abschnittsverzeichnis
  (ADR 0024); Abschnittsverzeichnis und Suchindex sind Zwischenspeicher aus git
  (ADR 0025); Schreiben ist alles oder nichts und lässt nicht committete
  Änderungen unberührt (ADR 0026); ein Konsistenz-Check meldet
  Abweichungen (ADR 0027).
- Betrieb mit Docker Compose (`compose.yaml`, [`betrieb-container.md`](../betrieb-container.md)):
  Eingang über rpxy (ADR 0002), PostgreSQL, Indexdienst, Endpunkte,
  Sicherung. Vier Anleitungen in `docs/getting-started-demo/`.
- CI (`.github/workflows/ci.yml`): Bau, `typecheck`, `lint`, `test`,
  `test:leak`.

**Offen:**

- ~~Die Leck-Tests (`test:leak`) laufen nur gegen SQLite.~~ *Gebaut
  2026-11-19:* Mit `TAFLUX_TEST_PG_URL` laufen sie ein zweites Mal gegen
  PostgreSQL (`TEST.md` §2).
- Die CI startet kein PostgreSQL; die Contract Tests dafür werden dort
  übersprungen. *Klein.*
- Messwerte gibt es nur aus dem Lasttest
  (`pnpm --filter @taflux/mcp-server test:load`), nicht als festgehaltene
  Grundlinie mit Datum. *Klein.*

### Schritt 2 — Suchindex mit Suchraum je Anfrage

**Gebaut:**

- Die Suche verlangt die Liste der lesbaren Bundles als Pflichtangabe
  (`ReadableBundles`). Ohne sie lässt sich der Code nicht bauen. Die Liste
  erzeugt nur `readableBundlesFor`, bei jeder Anfrage neu. Gefiltert wird
  vor dem Ranking, in beiden Suchen (ADR 0009).
- Kanten in Bundles, die man nicht lesen darf: Die Suche und die Liste der
  Kanten nennen nur Zahl und Art (ADR 0017).
- Ein Test meldet jede Abfrage an den Suchindex, die nicht nach Bundles
  filtert und nicht begründet auf seiner Liste steht
  (`retrieval/test/bundle-filter-tripwire.test.ts`, ADR 0022).
- Die Leserollen der Datenbank lesen nur `docs`, `edges` und `taflux_meta`,
  keine Partition und nicht den Vektor-Zwischenspeicher (ADR 0022).

**Zurückgestellt:** Row-Level Security (RLS), eine Regel in PostgreSQL
selbst, die Zeilen fremder Bundles auch bei vergessenem Filter zurückhält
(ADR 0022, [`further_dev/rls.md`](../further_dev/rls.md)). Das Restrisiko ist bewusst getragen
und in ADR 0022 beschrieben: was betroffen wäre und was nicht.

### Schritt 3 — Personen, Gruppen, Entscheidungsstelle

**Gebaut** (Bauplan und Ergebnisse der Versuche: [`entwurf/anmeldung.md`](anmeldung.md)):

- Der Editor meldet Personen beim IdP des Kunden an (OpenID Connect, OIDC),
  über better-auth (ADR 0011). Gruppen kommen aus dem Token, mit Prüfung,
  wie frisch es ist. Das Token lebt 10 Minuten und wird erneuert.
- Agenten melden sich mit einem Token desselben IdP an, im Auftrag der
  Person, die sie verbunden hat (Weg A, ADR 0012).
- Dev-Login für Entwicklung und Tests (`TAFLUX_DEV_LOGIN=1`). Er
  verweigert den Start, wenn zugleich ein IdP eingerichtet ist.
- Einzelperson ohne IdP: die Person steht in der Konfiguration des Servers
  (ADR 0016).
- Der Leserkreis gilt an jedem Werkzeug, nicht nur in der Suche (ADR 0010).
  Gesperrte Bundles sind in Übersichten unsichtbar (ADR 0015). Am
  2026-11-18 mit einem Wegwerf-Test auf der Demo nachgeprüft.
- Eine Entscheidungsstelle für Berechtigungen: `authorize()`, eine reine
  Funktion in `knowledge-store`. Die Fälle stehen als Datendateien, jede
  Ablehnung kommt ins Audit-Log (ADR 0021, [`entwurf/authorize.md`](authorize.md)).
- Der Nur-Schreib-Endpunkt mit Quarantäne (b2) für Programme, die nichts
  lesen dürfen, mit drei Ausgängen: Befreien, Bestätigen, Verfall.

**Offen:**

- **Entra ID ausprobieren.** Versucht sind Keycloak und Rauthy
  ([`entwurf/anmeldung.md`](anmeldung.md), Block 4). Bei Entra ID kommen Gruppen als
  Kennungen statt Namen, und ab etwa 200 Gruppen gar nicht mehr im Token
  (§4, Frage 1). *Klein, sobald ein Testmandant da ist.*
- **Anmeldeserver für Apps** (Weg B): better-auth als Authorization Server
  für MCP-Apps, falls ein IdP Apps nicht ohne Administrator aufnehmen kann.
  *Mittel, nur bei Bedarf.*
- **Vorführung** ([`entwurf/anmeldung.md`](anmeldung.md), Block 7): Die Anleitungen mit
  Rauthy und Keycloak sind geschrieben
  (`docs/getting-started-demo/03-…`, `04-…`), aber nie gelaufen. *Klein:
  einmal durchspielen.* *Verschoben 2026-11-19:* Der Versuch blieb bei den
  Modellen auf dem Mac stehen (`00-vorbereitung.md`); sie liessen sich über
  die langsame Verbindung nicht herunterladen. Nachgebessert wurde dabei
  der Schritt zum Schlüssel der Modelle in `00-vorbereitung.md`.

### Schritt 4 — Rollen und Schreiben im Team

**Gebaut:**

- Rollen je Bundle: reader, maintainer, confirmer; admin für das
  Repository. Alle als Gruppen aus dem IdP (ADR 0014). Bestätigen nur mit
  angemeldeter Person.
- Alles, was durch taflux geht, kommt direkt auf `main` (ADR 0019).
- Speichern prüft, ob jemand inzwischen geändert hat: beim Text, bei
  Überschrift und Ebene, beim Umwandeln, beim Titel der Notiz, bei den
  Achsen, beim Verschieben und Ablösen einer Notiz. Kanten bewusst nicht
  (ADR 0019, Punkt 5).
- Vier-Augen-Prinzip je Bundle: Wer den Inhalt zuletzt geändert hat
  (`last_change` im Header, mit Prüfsumme), bestätigt nicht. Ist der
  Verfasser nicht sicher bekannt, lehnt taflux jede Bestätigung ab
  (ADR 0020). `last_change` geht nicht in den Export.

**Zurückgestellt:** Forgejo im Compose, Schutz von `main`, Pull Requests
von aussen. Bis dahin werden Änderungen von aussen von Hand gemacht und
danach neu indexiert ([`further_dev/forgejo-und-pull-requests.md`](../further_dev/forgejo-und-pull-requests.md)).
Bis dahin gilt die Betriebsregel: Nur der taflux-Server schreibt ins
Repository (ADR 0014, Punkt 8; `INSTALL.md`, «Betriebsregel»).

**Offen, klein:**

- ~~Vorrang-Angaben in der Ergebnisliste des Editors.~~ *Gebaut
  2026-11-19:* Unter einem Treffer steht eine kurze Zeile je Art, etwa
  «Ausnahme dazu: *Titel* (gilt dort vor)» oder «… 1 weitere Kante in
  einem Bundle, das du nicht lesen darfst» (`todo.md`, Abschnitt zu den
  Vorrang-Angaben). Die zweite Zeile gibt es seit 2026-11-23 nicht mehr
  in der Liste, sondern in der geöffneten Notiz (ADR 0037).
- ~~Die Werkzeuge über den ganzen Bestand (`resolve_referrers`) verlangen
  keine Rolle.~~ *Gebaut 2026-11-19:* `resolve_referrers` verlangt admin
  (§4, Frage 4).

### Schritt 5 — Über Bundle-Grenzen hinweg

**Offen, gross:**

- Sichten über mehrere Bundles als Abfrage zur Laufzeit statt als erzeugte
  Datei. Das Verzeichnis der Verweise (Referrer-Register) steht seit
  Meilenstein 4.
- Prüf-Kaskade: taflux sucht im ganzen sichtbaren Bestand nach
  Widersprüchen, die harten zuerst.
- Die Kuration, also wenige Personen, die über Bundle-Grenzen lesen
  dürfen, um solche Widersprüche aufzulösen, gehört hierher. Zurückgestellt
  mit Fragen in [`further_dev/kuration.md`](../further_dev/kuration.md).

### Schritt 6 — Merge in drei Spalten

Seit ADR 0019 entsteht ein Merge nur noch bei einem Pull Request von
aussen. Der Schritt wartet deshalb mit Forgejo. Ausgangspunkt:
`packages/editor/src/panels/MergeView.tsx` zeigt schon drei Spalten
(Original, Vorschlag, Ergebnis). Es fehlen der gemeinsame Vorgänger
beider Fassungen und ein Vorschlag eines Sprachmodells. Ein unverändert
übernommener Vorschlag bleibt unbestätigt.

### Schritt 7 — Cloud-Gateway, zentrales Audit, Abnahme für den Pilotbetrieb

**Offen, gross:**

- **Cloud-Gateway:** LiteLLM beim Kunden, ein einziger Schlüssel für den
  Cloud-Anbieter, Regeln für Rollen und Budget aus `authorize()`. Die
  Grenze für `secret` bleibt ausserhalb.
- **Voraussetzung:** Der Cloud-Endpunkt liest Notizen heute aus Dateien
  (`todo.md` §R). Erst wenn `read_note`, `list_notes` und die Prüfliste aus
  der Datenbank lesen, braucht der Cloud-Container den Ordner nicht mehr.
  **Dann ist RLS neu zu entscheiden** (ADR 0022).
- **Zentrales Audit:** Anmeldungen, Ablehnungen (gibt es schon lokal,
  ADR 0021), Bestätigungen, Merges an einer Stelle.
- **Abnahme für einen Pilotbetrieb** mit zwei Trust Spaces. Die zwei
  offenen Punkte aus `todo.md` §B (Auslöser für den Prüflauf, Takt für
  `rebuild_index`) sind seit 2026-11-19 gebaut (ADR 0023).

<a id="tfx-f2b74b4"></a>
## 2. Leitplanken

Entschieden und hier nicht neu verhandelt:

- **Git ist die Wahrheit.** Die Datenbank ist ein abgeleiteter Index und
  wird notfalls verworfen und neu gebaut (ADR 0003).
- **Berechtigung nur über das Bundle.** Leserkreis und Rollen stehen im
  Manifest; Gruppen kommen aus dem IdP. Keine zweite Kopie der Rechte, kein
  eigener Benutzerbestand mit Passwörtern.
- **Pfade haben keine Wirkung auf Berechtigung.** Keine Vererbung, Bundles
  liegen nicht ineinander, keine Includes (ADR 0017). Zusammenhang über
  Bundle-Grenzen tragen Kanten.
- **Der Suchraum wird je Anfrage frisch bestimmt.** Die Berechtigung legt
  fest, welche Teile des Index überhaupt gefragt werden, statt Ergebnisse
  nachträglich auszublenden. Reranking ist kein Sicherheitswerkzeug.
- **Bedrohungsmodell «sensibel, nicht hochsensibel»:** Datei- und
  Ordnernamen und die blosse Existenz gesperrter Information gelten nicht
  als Leck.
- **Die Grenze für `secret` bleibt dezentral** und läuft nicht über das
  Cloud-Gateway.
- **Ein Akteur ist Mensch oder Agent,** die Person ist eine eigene Angabe.
  Die Prüfung der Zustandswechsel (`assertStateTransition`) hat genau zwei
  Spalten für Akteure ([`arbeitsweise.md`, «Sicherheitskritische Stellen»](../arbeitsweise.md#tfx-4f13e81)).

## 3. Reihenfolge der offenen Arbeit (Empfehlung)

1. **Klein und sofort nützlich:** Vorrang-Angaben im Editor (gebaut
   2026-11-19), Vorführung einmal durchspielen (verschoben 2026-11-19,
   siehe Schritt 3). *Erledigt 2026-11-19:* admin für
   `resolve_referrers`, Leck-Tests gegen PostgreSQL.
2. ~~**`todo.md` §B:** Auslöser für den Prüflauf, Takt für `rebuild_index`.~~
   *Gebaut 2026-11-19* (ADR 0023).
3. ~~**Notizen aus der Datenbank lesen** (`todo.md` §R), danach RLS neu
   entscheiden.~~ *Verworfen 2026-11-19;* ersetzt durch den Entwurf
   [`entwurf/cloud-endpunkt-und-verzeichnis.md`](cloud-endpunkt-und-verzeichnis.md) (zur Besprechung). Der Rest
   dieses Dokuments wird nach dessen Bau nachgeführt.
4. **Schritt 7:** Cloud-Gateway, zentrales Audit, Abnahme.
5. **Schritt 5:** Sichten und Prüf-Kaskade, mit der Kuration.
6. **Bei Bedarf:** Entra ID, Weg B, Forgejo mit Schritt 6.

<a id="tfx-cd7de77"></a>
## 4. Offene Fragen

1. **Gruppen bei Entra ID:** aus dem Token oder über die Schnittstelle von
   Microsoft (Graph)? Ab etwa 200 Gruppen stehen sie nicht mehr im Token.
   *Empfehlung:* beim Kunden «nur der App zugewiesene Gruppen» einstellen;
   Graph erst, wenn das nicht reicht
   ([`further_dev/microsoft-graph-gruppen.md`](../further_dev/microsoft-graph-gruppen.md)). Welcher IdP beim ersten
   Kunden gesetzt ist, ist unbekannt.
2. **`todo.md` §B:** in Schritt 7 aufnehmen oder als eigenen Block vor dem
   Pilotbetrieb führen? *Erledigt 2026-11-19:* als eigener Block gebaut
   (ADR 0023).
3. **Kysely** (typisierte SQL-Abfragen in TypeScript) für neue Tabellen?
   *Empfehlung:* für neue Tabellen ja, wenn die Notizen aus der Datenbank
   gelesen werden (§3, Punkt 3); die Abfragen des Suchindex bleiben rohes
   SQL, weil sie aus Operatoren von pg_search und pgvector bestehen.
4. **Werkzeuge über den ganzen Bestand** (`resolve_referrers`): admin
   verlangen? *Entschieden und gebaut 2026-11-19:* ja. Es sieht über alle
   Bundles, also auch über Leserkreise hinweg (`mcp-server/src/roles.ts`,
   Test in `roles.test.ts`).
5. **Eigene Regeln der Kunden** (OPA)? *Entschieden für jetzt:* nein
   (ADR 0021). Neu zu entscheiden, wenn ein Kunde es verlangt.

## 5. Eingänge aus anderen Entscheiden

Was ADRs diesem Meilenstein ausdrücklich überlassen. Vor dem Bau eines
Schritts lesen ([`arbeitsweise.md`, «Entscheide (ADR) und wohin Offenes gehört»](../arbeitsweise.md#tfx-b613b6e)).

- **ADR 0023 (Prüfzyklus, Index ohne Takt):** neu entscheiden, wenn eine
  Installation ohne Server des Editors läuft (dann startet niemand den
  Prüfzyklus).
- **ADR 0022 (RLS zurückgestellt):** neu entscheiden, wenn ein Endpunkt
  Notizen aus der Datenbank liest oder ein Kunde RLS verlangt. Befunde für
  diesen Fall: [`further_dev/rls.md`](../further_dev/rls.md) §3.
- **ADR 0019 (Schreiben im Team):** Forgejo, Schutz von `main`, Pull
  Requests von aussen; Fragen mit Vorschlägen in
  [`further_dev/forgejo-und-pull-requests.md`](../further_dev/forgejo-und-pull-requests.md).
- **ADR 0020 (Vier-Augen-Prinzip):** Wer bei einem Pull Request von aussen
  als Verfasser gilt, ist offen (dieselbe Datei, Frage 4).
- **ADR 0021 (`authorize()`):** Das Cloud-Gateway (Schritt 7) nimmt seine
  Regeln von dort. Das Filtern von Listen nach Leserkreis bleibt ausserhalb.
- **ADR 0007 (Indexdienst):** Die Zählungen «zurückgehalten» zählen je
  Trust Space, nicht je Person (entschieden 2026-11-16). Nur der Branch
  `main` kommt in den Index (entschieden 2026-11-18).
- **ADR 0003:** eine Datenbank je Trust Space. Bei mehr als zwei Trust
  Spaces neu abwägen (Datenbank oder Schema je Trust Space).
- **ADR 0011, 0012 (Anmeldung):** Weg B und Entra ID siehe Schritt 3.

## 6. Nicht in Meilenstein 5

- Faktenkonflikte im Merge (Meilenstein 10).
- Need-to-know auf Existenzebene (ein anderes Bedrohungsmodell).
- Hash-verkettete Quittungen mit externem Anker (Meilenstein 7).
- Rollen für einzelne Personen statt Gruppen
  ([`further_dev/rollen-fuer-einzelne-personen.md`](../further_dev/rollen-fuer-einzelne-personen.md)).
- Suche nur in einem gewählten Bundle
  ([`further_dev/suchraum-herkunft.md`](../further_dev/suchraum-herkunft.md)).

## 7. Tests: was es gibt

| Ebene | Datenbank | prüft |
| --- | --- | --- |
| Unit | keine | reine Funktionen, darunter `authorize()` als Tabelle |
| Integration | PostgreSQL (`TAFLUX_TEST_PG_URL`, seit 2026-11-20; vorher SQLite) | Server, Werkzeuge, Index, Indexdienst, Abschnittsverzeichnis, Rechte der Leserollen; der Normalfall in `pnpm test` |
| Wirkungstest | PostgreSQL | `test:leak`: Leckversuche, deren Erfolg ein Fehlschlag ist; Baubedingung im `Dockerfile` |
| Browser | Playwright | der Editor |
| Last | PostgreSQL | `test:load` und `editor-start.load.ts` (Messregel: 200, 1 000, 2 000 Notizen, jeder Schritt dreimal; ADR 0029) |

Wie man alles laufen lässt, auch mit PostgreSQL: `TEST.md`.

## 8. Was aus Version 1 nicht übernommen wurde

Version 1 liegt unverändert in [`graveyard/entwurf-meilenstein-5-v1.md`](../graveyard/entwurf-meilenstein-5-v1.md).
Nicht übernommen:

| Inhalt in Version 1 | Warum nicht hier |
| --- | --- |
| §1 «Ausgangslage» vom 2026-11-16 | ersetzt durch §1 dieser Version |
| §3.2 Tabelle der geplanten Dienste (Keycloak, Forgejo, LiteLLM im Compose) | Keycloak und Rauthy liegen als eigene Compose-Dateien vor; Forgejo zurückgestellt; LiteLLM in Schritt 7 |
| §3.3 PGlite als dritte Testebene | am 2026-11-16 gestrichen; Tabelle der Testebenen in §7 |
| §3.4 Skripte `db:up`, `test:pg` | nie gebaut, nicht mehr geplant; Start mit Compose, Anleitung in `TEST.md` |
| §3.5 Startsperre für schreibende Endpunkte | entfällt, b2 ist gebaut |
| §4.1, §4.2 Erklärung RBAC und regelbasiert | umgesetzt: Rollen je Bundle (ADR 0014), Leserkreis als Regel (ADR 0010); der Unterschied steht in ADR 0021 |
| §4.3, §4.3a Entscheidungsstelle und OPA | gebaut; Begründung in [`entwurf/authorize.md`](authorize.md) und ADR 0021 |
| §4.4 Tabelle der Möglichkeiten A bis E für RLS | A war gewählt; RLS ist zurückgestellt (ADR 0022); die Tabelle steht in Version 1 und ist in `further_dev/rls.md` zusammengefasst |
| §4.5 «Woher die Gruppen kommen», Punkte 1 bis 6 | entschieden (ADR 0011, 0012; Leserkreis nur im Manifest); `everyone` heisst seit 2026-11-17 «jede Person, die fragt» (Test `readable-bundles.test.ts`) |
| §5 Schritt 1 und 2 als Plan, §6 und §7 «im Detail» (Migrationen, `SqlClient`, Paritätsreihe über drei Umsetzungen, HNSW-Parameter, Messplan) | anders gebaut (ADR 0003 bis 0009); die Abweichungen sind in Version 1 §6 aufgezählt |
| §5 Schritt 4 «Teil 2» mit Branch je Vorgang | ersetzt durch ADR 0019 |
| §8 Fragen 1 bis 3, 5, 6, 8, 10 bis 15 | entschieden; die Entscheide stehen in den ADRs und in Version 1 §8 mit Datum |
| §8 Frage 2 (Rollen aus dem Git-Host) | verworfen in ADR 0014 |
| §8 Frage 7 (todo §B) | als Frage 2 in §4 übernommen |
| §8 Frage 9 (OPA) | als Frage 5 in §4, entschieden für jetzt |
| §8 Frage 16 (Kysely) | als Frage 3 in §4 übernommen |
| §10 Punkte zu RLS (je Person, Rollen ohne Besitzrechte, mit Liste der lesbaren Bundles) | zurückgestellt (ADR 0022), Befunde in `further_dev/rls.md` |
| §10 «Write Lock und Branches» | entfällt mit ADR 0019 |
| Zeitangaben «Stand …», «Nachgeführt …», Durchgestrichenes | Geschichte; steht in Version 1 und in git |
