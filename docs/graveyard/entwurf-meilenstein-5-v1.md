# Meilenstein 5 — Geteilter Betrieb: Plan

*Entwurf 2026-10-04, zur Besprechung; nachgeführt 2026-11-16. Grundlage:
`taflux-konzept_verbessert.md` (§Meilenstein 5, §Rollenmodell,
§Zugriffskontrolle im Retrieval, §Warum PostgreSQL + pgvector, §Schreib- und
Merge-Workflow), `todo.md` §A und §B, der Code-Stand nach Meilenstein 4d.
Was entschieden ist, steht in §8 bei der Frage, mit Datum. Alles andere ist
Vorschlag. Was spätere Entscheide (ADRs) für diesen Meilenstein offen
lassen, steht in §10 — vor dem Bau lesen.*

*Nachgeführt 2026-11-16:* Seit diesem Entwurf ist vieles anders gebaut
worden, als er es plante (Datenbank, Indexdienst, Partitionierung; siehe
ADR 0003 bis 0008). Die Abschnitte unten sagen jeweils, was gebaut ist und
was noch Plan ist. Neu entschieden am 2026-11-16 (Gespräch mit dem Nutzer):
PGlite ist gestrichen (§3.3); Pfade haben keine Wirkung auf Berechtigung,
nur Bundles (§2; Includes seit 2026-11-18 entfallen, ADR 0017); die Anmeldung soll mit better-auth
gebaut werden (§5, Schritt 3); Leserkreis, Anmeldung und
Gruppenmitgliedschaft werden zusammen gebaut (§5, Schritt 3); die Zahl
«zurückgehalten» bleibt je Trust Space (§10).

## 0. Kurz

Meilenstein 5 macht aus taflux ein System für mehrere Menschen: echte
Identitäten, Berechtigung aus dem Verzeichnis des Kunden, ein geteilter Index in
PostgreSQL, Schreiben direkt auf `main` mit Prüfung «inzwischen geändert»
und Pull Requests nur für Änderungen von aussen (ADR 0019; bis 2026-11-18:
Branches und Pull Requests mit Merge durch den Repo-Owner, Merge als
Bestätigungsvorgang), ein zentraler Cloud-Zugang.

Vorgeschlagen sind **sieben Schritte**, jeder für sich lauffähig und getestet.
Zuerst die **Infrastruktur** (Datenbank, Testebenen, lokale Umgebung), dann der
**Index in PostgreSQL mit Suchraum je Anfrage**, erst danach Identität und
Rollen. Grund: Die Berechtigung sitzt laut Konzept *vor* der Suche, also muss
der Ort, an dem sie greift, zuerst stehen.

| # | Schritt | baut auf | Aufwand |
| --- | --- | --- | --- |
| 1 | Infrastruktur: PostgreSQL + pgvector, Testebenen, lokale Umgebung | — | laufend |
| 2 | Index in PostgreSQL, Suchraum je Anfrage, Abwehr in der Tiefe | 1 | laufend |
| 3 | Identität (OIDC), Gruppen, Entscheidungsstelle für Berechtigung | 2 | laufend |
| 4 | Rollen und Schreibfluss: direkt auf `main`, «inzwischen geändert», Pull Requests von aussen, Prüfidentität | 3 | laufend |
| 5 | Bundle-übergreifende Sichten, Prüf-Kaskade auch auf Merge-Commits | 2, 4 | laufend |
| 6 | Drei-Spalten-Prosa-Merge im Editor | 4 | laufend |
| 7 | Cloud-Gateway, zentrales Audit, Abnahme für den Pilotbetrieb | 3 | laufend |

Der Aufwand wird nicht mehr als feste Zahl geführt, sondern laufend nachgeführt.
Zur Arbeit gehören auch die Punkte, die im Konzept nicht vorkamen: Tests mit
echt laufendem PostgreSQL, die eigene Entscheidungsstelle für Berechtigung (§4)
und die Sperre für schreibende Endpunkte in gefilterten Räumen (§3.5).

**Stand 2026-11-18:**

| # | Stand |
| --- | --- |
| 1 | **Gebaut**, aber anders als in §6 geplant: PostgreSQL 18 mit pgvector und pg_search im Container, kein PGlite (§3). |
| 2 | **Teilweise gebaut.** Gebaut: Partition (Teiltabelle) je Bundle, Indexdienst, Suche nur in lesbaren Bundles, und dieselbe Einschränkung beim Lesen von Notizen, Abschnitten, Verweisen, Listen und im Baum (ADR 0010, ADR 0015; geprüft 2026-11-18, siehe §5, Schritt 3). Offen: Row-Level Security (RLS); Entwurf zur Besprechung: `docs/entwurf-rls.md` (2026-11-19). |
| 3 | **Teilweise gebaut.** Gebaut und getestet: Anmeldung über OIDC im Editor, Gruppen aus dem Token mit Frischeprüfung, Agenten-Tokens (Weg A), Dev-Login, Abmelden beim IdP. (Die Prüfung der Includes nach Gruppennamen war gebaut und ist mit ADR 0017 entfallen.) `authorize()` als Entscheidungsstelle (§4.3) **gebaut 2026-11-18** (ADR 0021, `docs/entwurf-authorize.md`): eine reine Funktion in `knowledge-store`, Ablehnungen im Audit-Log. Der Nur-Schreib-Endpunkt mit Quarantäne (b2) ist gebaut (bestätigt 2026-11-18, §3.5); eine Startsperre braucht es darum nicht. Offen: Vorführung (`docs/entwurf-anmeldung.md`, Block 7), Versuch mit Entra ID, Weg B für Apps. |
| 4 | **Teil 1 gebaut** (ADR 0014). **Teil 2 entschieden** (ADR 0019, ADR 0020, 2026-11-18). Gebaut: Prüfung «inzwischen geändert» beim Speichern, Umbenennen und Umwandeln von Abschnitten, bei Titel der Notiz, Achsen, Verschieben und Ablösen (Kanten bewusst nicht); Vier-Augen-Prinzip je Bundle; `last_change` nicht im Export. Zurückgestellt: Schutz von `main` in Forgejo und Pull Requests von aussen (`docs/further_dev/forgejo-und-pull-requests.md`). |
| 5–7 | Nicht angefangen. |

## 1. Ausgangslage

*Stand 2026-11-16, im Code nachgesehen. Die Fassung vom 2026-10-04
beschrieb den Stand nach Meilenstein 4d (nur SQLite, kein Suchraum); sie
ist hier ersetzt.*

Was steht:

- **Wahrheit in git**, der Suchindex ist daraus abgeleitet und jederzeit neu
  baubar (ADR 0003).
- **Zwei Umsetzungen des Index hinter einer Schnittstelle** (`IndexPort`,
  `packages/knowledge-store/src/index-port.ts`): SQLite im Arbeitsspeicher
  für Entwicklung und Tests (`packages/retrieval/src/sqlite-index.ts`) und
  PostgreSQL für den Betrieb im Container
  (`packages/retrieval/src/postgres-index.ts`). Umschalter
  `TAFLUX_INDEX=sqlite|postgres`. Beide erfüllen dieselben Contract Tests
  (`retrieval/test/index-contract.test.ts`), müssen aber nicht gleich
  ranken (ADR 0003).
- **Hybride Suche:** Full-Text Search mit BM25 über pg_search und Vector
  Search über pgvector, zusammengeführt mit Reciprocal Rank Fusion (RRF)
  (ADR 0004); Vektoren von Qwen3-Embedding, gekürzt gespeichert (MRL), mit
  optionalem Reranker (ADR 0005).
- **Eine Datenbank je Trust Space** (`taflux_closed`, `taflux_cloud`) mit
  eigenen Zugangsdaten (ADR 0003).
- **Ein Indexdienst** (`taflux-indexer`) liest nach jedem Commit den
  committeten Stand und schreibt als einziger in die Datenbanken. Die
  Endpunkte lesen nur (ADR 0007).
- **Partitionierung nach Bundle:** Die Tabelle `docs` hat eine Partition
  (Teiltabelle) je Bundle (ADR 0008).
- **Schreiben nacheinander:** eine Sperre je Repository (ADR 0006).
- **Bundles** mit Manifest (`.taflux.yaml`), stabiler Kennung
  (`bundle_id`), Leserkreis (`readers`) und Rollen (ADR 0014). Includes
  gibt es seit 2026-11-18 nicht mehr (ADR 0017). Gruppen stehen heute in
  `schema/roles.md`; Mitglieder sind die zwei Akteure `human` (Editor) und
  `agent`, die der Server setzt.
- **Suche nur in lesbaren Bundles** (gebaut 2026-11-16, §7): Die Suche
  verlangt die Liste der Bundles, die der Fragende lesen darf. Kanten in
  Bundles, die er nicht lesen darf, zählt sie nach Typ (ADR 0017,
  2026-11-18; bis dahin nannte sie nicht lesbare Includes).
- **Leserkreis bei allen Werkzeugen** (gebaut 2026-11-17, §7).
- **Personen und Dev-Login** (gebaut 2026-11-17, `entwurf-anmeldung.md`
  Blöcke 1 bis 3): Mit `TAFLUX_DEV_LOGIN=1` fragt eine Person mit ihren
  Gruppen; ohne Anmeldung wie bisher der Akteur.
- **Betrieb mit Compose** (`compose.yaml`, `docs/betrieb-container.md`):
  Eingang über rpxy, PostgreSQL, Sicherung.

Was fehlt:

- **Keine Anmeldung, keine Personen.** Wer «human» ist, weiss der Server
  nicht.
- **Keine Row-Level Security** in der Datenbank.
- **Kein Branch- und Merge-Fluss**; geschrieben wird auf einen Stand.
- ~~**Sperrpunkt aus dem Konzept:** Der Nur-Schreib-Endpunkt mit Quarantäne
  (Modus b2) ist nicht gebaut.~~ *Stand 2026-11-18:* b2 ist gebaut (§3.5);
  der Sperrpunkt ist erfüllt.
- **Offen in `todo.md` §B** («Vor der ersten Kundeninstallation mit zwei
  Räumen»): Entsiegeln ohne Grund, rollierender Prüflauf, Takt von
  `rebuild_index`, Bundle-Export je Vertrauensraum (§8, Frage 7).

## 2. Leitplanken aus dem Konzept

Diese Punkte sind entschieden und werden hier nicht neu verhandelt:

- **Git ist die Wahrheit, die Datenbank ein abgeleiteter Index.** Notfalls
  wird sie verworfen und deterministisch neu gebaut.
- **Berechtigung allein über den Bundle.** Leserkreis im Manifest, Gruppen aus
  dem Verzeichnisdienst des Kunden. *Keine zweite, gespiegelte
  Rechtebuchhaltung.*
- **Kein eigener Nutzerbestand.** Anmeldung über den Identitätsanbieter des
  Kunden (OIDC, wahlweise SAML).
- **Rollen je Bundle:** reader, maintainer, confirmer, dazu admin für das
  Repository (ADR 0014; bis 2026-11-18 stand hier «Repo-Owner, Contributor,
  Kuration, KI», ADR 0019).
- **Suchraum je Anfrage frisch aufgelöst:** die Bundles, die der Fragende
  lesen darf (ADR 0009; bis 2026-11-18 als `(eigenes Bundle ∪ eingeschlossene
  Bundles) ∩ Berechtigung` beschrieben, ADR 0017). Berechtigung **strukturell** («welchen Index sehe
  ich»), nicht filternd. Re-Ranking ist kein Sicherheitswerkzeug.
- **Bedrohungsmodell «sensibel, nicht hochsensibel»:** Datei- und Ordnernamen
  und die blosse Existenz gesperrter Information gelten nicht als Leck.
- **Die `secret`-Grenze bleibt dezentral** und läuft nicht über das
  Cloud-Gateway.
- **Ohne Faktenkonflikte:** deren Visualisierung kommt mit Meilenstein 10.
- **Berechtigung nur auf Bundle-Ebene** (bestätigt 2026-11-16). Bundles
  stehen nebeneinander, ohne Includes (entschieden 2026-11-18, ADR 0017);
  Zusammenhang über Bundle-Grenzen tragen Kanten zwischen Abschnitten. Die Pfade
  der Ordner haben keine Wirkung auf Berechtigung: keine Vererbung von
  oben nach unten, und Bundles liegen nicht ineinander (`bundles.ts`,
  Prüfung `tree_nested`). Die Roadmap sprach von «hierarchischen Pfaden mit
  Vererbung abwärts»; das gilt nicht mehr.

## 3. Infrastruktur

### 3.1 Datenbank: PostgreSQL 18 mit pgvector und pg_search — gebaut

*Geplant war PostgreSQL 17 mit pgvector. Gebaut ist PostgreSQL 18 mit
pgvector und pg_search, weil die Full-Text Search mit BM25 über pg_search
läuft und pg_search PostgreSQL 15 bis 18 unterstützt (ADR 0003, ADR 0004).
Das Abbild baut `docker/postgres/Dockerfile`.*

Begründung im Konzept: nicht Grösse, sondern **ein** konsistenter Stand für
viele Instanzen.

SQLite bleibt (ADR 0003): Wer taflux von Hand startet (Entwicklung, Tests),
bekommt den Index im Arbeitsspeicher.

### 3.2 Lokale Umgebung mit OrbStack

*Stand 2026-11-16: gebaut als `compose.yaml` im Repo, beschrieben in
`docs/betrieb-container.md`. Heute laufen dort Eingang (rpxy),
PostgreSQL, Indexdienst, Endpunkte und Sicherung. Die Tabelle unten ist
der ursprüngliche Plan; `pg` steht, `idp`, `git` und `gateway` fehlen
noch.*

Eine Compose-Datei im Repo, mit OrbStack auf macOS (ebenso mit Docker
Desktop oder Podman):

| Dienst | Image | wozu |
| --- | --- | --- |
| `pg` | `pgvector/pgvector:pg17` | Index, ab Schritt 2 |
| `idp` | Keycloak (oder Dex) | Anmeldung und Gruppen, ab Schritt 3 |
| `git` | Forgejo | Branches, Pull Requests, ab Schritt 4 (entschieden 2026-11-18, §8 Frage 3) |
| `gateway` | LiteLLM | Cloud-Zugang, ab Schritt 7 |

**Ollama bleibt auf dem Mac**, nicht im Container: Container auf macOS sehen
die GPU nicht, die Embeddings würden um ein Vielfaches langsamer. Container
erreichen den Host unter `host.docker.internal` (unter OrbStack zusätzlich
`host.orb.internal`).

### 3.3 Testebenen

*Entschieden 2026-11-16: **PGlite ist gestrichen.** Getestet wird auf
SQLite; produktiv läuft PostgreSQL im Container (`docs/betrieb-container.md`).
Die Fassung vom 2026-10-04 sah PGlite (PostgreSQL als WebAssembly im
Node-Prozess) als schnelle dritte Testebene vor. Grund für das Streichen:
Die Contract Tests gegen ein echtes PostgreSQL decken dasselbe ab, und eine
dritte Umsetzung wäre nur mehr zu pflegen.*

| Ebene | Datenbank | prüft |
| --- | --- | --- |
| Unit | keine | reine Funktionen: Liste lesbarer Bundles, Berechtigung, Abbildungen |
| Integration | SQLite im Arbeitsspeicher | Server, Werkzeuge, Index — der Normalfall in `pnpm test` |
| Contract Tests gegen PostgreSQL | echtes PostgreSQL mit pgvector und pg_search | derselbe `IndexPort`-Vertrag wie bei SQLite; laufen nur mit `TAFLUX_TEST_PG_URL`, sonst sichtbar übersprungen |
| Browser (Playwright) | SQLite | ganze App |

Wie man die Contract Tests mit einem eigenen PostgreSQL-Container laufen
lässt: [`TEST.md`](../TEST.md) §3.

Noch nicht gebaut: Tests mit **mehreren gleichzeitigen Verbindungen** gegen
PostgreSQL (RLS mit verschiedenen Personen, §7.3).

**Leck-Tests** (`test:leak`) laufen heute gegen SQLite. Gegen PostgreSQL
laufen sie noch nicht (§7.1, Punkt 7).

### 3.4 CI

PostgreSQL als Service-Container in der CI (gleiches Image wie lokal). Die
schnelle Ebene braucht keinen Container und läuft überall.

*Stand 2026-11-16: nicht gebaut.* Die Skripte `pnpm test:pg`, `db:up`,
`db:down` und `db:rebuild` gibt es nicht. Gestartet wird mit
`docker compose` (`docs/betrieb-container.md`), neu eingelesen über den
Indexdienst («Neu einlesen» im Editor).

### 3.5 Schreibende Endpunkte in gefilterten Räumen

*Stand 2026-11-18 (im Code nachgesehen, vom Nutzer bestätigt):* **b2 ist
gebaut.** Profil `write-only`: nur Anlegen, kein Lesen; Start nur mit `TAFLUX_CLIENT_ID`; jede Notiz kommt in Quarantäne mit Quittung und Adresse im Editor; drei Ausgänge Befreien, Bestätigen, Verfall; Obergrenze je Client; Ablauf `taflux-expire-quarantine`; Protokoll. Tests: `mcp-server/test/quarantine-*.test.ts`, `blindwrite-no-read.test.ts`, `m4b-profiles.test.ts`. Wann genau es gebaut wurde, steht in `todo.md` und den
Übergaben; der Entwurf hatte es nicht nachgeführt.

Damit entfällt die Startsperre unten; sie war nur als Überbrückung gedacht,
solange b2 fehlte.

*Ursprünglicher Vorschlag (2026-10-04):* Das Konzept sperrt schreibende
Endpunkte in gefilterten Räumen, solange b2 nicht gebaut ist. Vorschlag war,
in Schritt 3 eine **Startsperre** zu bauen — der Server startet nicht, wenn ein
schreibendes Profil in einem gefilterten Vertrauensraum konfiguriert ist. Der
Bau von b2 selbst sollte ausserhalb von Meilenstein 5 bleiben.

## 4. Zugriffskontrolle: RBAC oder regelbasiert?

### 4.1 Die zwei Begriffe

- **RBAC** (Role-Based Access Control): Rechte hängen an Rollen, Menschen
  bekommen Rollen. Gut für **Handlungen**: «darf mergen», «darf bestätigen»,
  «darf kuratieren». Schwach für **Daten**: Für jeden Leserkreis bräuchte es
  eine eigene Rolle, und die Zahl der Rollen wächst mit den Bundles.
- **Regelbasiert** (ABAC, Attribute-Based; verwandt: ReBAC,
  Relationship-Based): Eine Regel entscheidet über Merkmale von Mensch und
  Objekt — «Mitglied einer Gruppe, die im Leserkreis des Bundles steht»,
  «Klassifikation höchstens `confidential` in diesem Vertrauensraum». Gut für
  **Daten**, weil die Regel mit den Bundles mitwächst, ohne neue Rollen.

### 4.2 Empfehlung: beides, getrennt nach Frage — so wie es das Konzept schon will

| Frage | Mechanik | Quelle |
| --- | --- | --- |
| **Was darf ich sehen?** (Suchraum, Lesen, Verweise) | **Regel**: Gruppen des Menschen ∩ `readers` des Bundles | Manifest + Verzeichnisgruppen |
| **Was darf ich tun?** (ändern, mergen, bestätigen, verwalten) | **Rolle** je Bundle: maintainer, confirmer; admin für das Repository (ADR 0014, ADR 0019) | Manifest des Bundles, Gruppen aus dem IdP |
| **Welche Inhalte darf ein Modell sehen?** (Vertrauensraum, `secret`) | **Regel** wie heute (Meilenstein 4b) | Profil + Klassifikation |

Das ist kein Kompromiss, sondern die Trennung, die das Konzept schon trägt:
Daten über den Leserkreis (Regel), Handlungen über vier Rollen. Eine reine
RBAC-Lösung würde die «zweite, gespiegelte Rechtebuchhaltung» erzeugen, die das
Konzept ausschliesst.

### 4.3 Eine Entscheidungsstelle

Alle Prüfungen laufen durch **eine** Funktion (Policy Decision Point):

```ts
authorize(subject, action, resource): { allow: boolean; reason: string }
```

- **Nein ist der Normalfall** (deny by default). Was nicht ausdrücklich erlaubt
  ist, ist verboten.
- **Reine Funktion**, ohne Datenbank und Netz: die Gruppen des Menschen und die
  Manifeste kommen als Eingabe. Damit ist sie als Tabelle testbar, Zeile für
  Zeile, wie die Verlaufsregeln in 4d.
- **Jede Ablehnung hat einen Grund**, der ins Audit geht (nie zum Client, wenn
  er etwas über gesperrte Bundles verriete).
- **Aufrufer:** MCP-Werkzeuge, Editor-HTTP, Suchraum-Auflösung, Auslieferung.

**Eigenes kleines Modul oder fertige Maschine** (Cedar, OPA/Rego, Casbin)?
Empfehlung: **eigenes Modul**. Die Regelmenge ist klein und fachlich (Leserkreis,
vier Rollen, Vertrauensraum), eine fremde Policy-Sprache wäre mehr
zu lernen als zu prüfen. Die Schnittstelle folgt aber dem Muster
Principal/Action/Resource, damit ein Wechsel zu Cedar später ohne Umbau der
Aufrufer ginge.

### 4.3a OPA

**Was OPA ist.** Eine allgemeine Policy-Engine: Regeln in der Sprache Rego, die
Anwendung fragt «darf Subjekt X Handlung Y an Ressource Z?» und bekommt eine
Entscheidung (auch strukturierte Daten, nicht nur Ja/Nein).

**Data Filtering.** OPA kann mit partieller Auswertung aus einer Regel einen
SQL-Filter ableiten («WHERE abteilung = …»). Das ist aber genau das
*filternde* Muster, das das taflux Konzept für die Suche ausschliesst: Es soll
strukturell entschieden werden, welche Index-Räume überhaupt angefragt werden.
=> Nutzen von OPA nicht wirklich gross für taflux (für andere Systeme schon)

**Projektstand.** Im August 2025 wechselten die Gründer von OPA + weitere von
Styra zu Apple: Styra hat seine kommerziellen Produkte eingestellt
bzw. als Open Source freigegeben. OPA bleibt CNCF-Projekt, Governance und
Lizenz unverändert, die Liste der Maintainer ebenfalls - VORERST.

**Bewertung für taflux.**

*Dafür:*
- Regeln als eigenständiger, lesbarer Code mit eigenen Tests (`opa test`) —
  Sicherheitsleute beim Kunden können sie prüfen, ohne TypeScript zu lesen.
- Entscheidungsprotokolle fertig mitgeliefert — passt zum zentralen Audit
  (Schritt 7) und später zu den Quittungen (Meilenstein 7).
- Kunden mit bestehender OPA-Infrastruktur könnten taflux dort einhängen.

*Dagegen, für den heutigen Zuschnitt:*
- **Die Regelmenge ist klein und fest:** Gruppen ∩ Leserkreis, vier
  Rollen, Vertrauensraum. OPA spielt seine Stärke aus, wenn viele Dienste in
  verschiedenen Sprachen dieselben Regeln teilen — taflux ist **ein**
  Node-Dienst.
- **Das Konzept sieht bisher keine kundeneigenen Regeln vor:** 
  «Autorisiert wird über das Bundle», Kunden pflegen Gruppen, nicht Regeln. Der
  Hauptnutzen von OPA — Regeln von der Anwendung zu trennen, damit andere sie
  ändern — greift damit kaum.
- **Zusätzliche bewegliche Teile:** entweder ein Dienst mehr je Installation
  (REST) oder das `opa`-Programm im Bau plus ein wenig gepflegtes JS-SDK
  (WASM). Beides vergrössert die Fläche, die die Leck-Tests abdecken müssen.
- **Eine zweite Sprache im Repo** (Rego) für wenige Zeilen Logik.

**Prüfe Empfehlung.** Für Meilenstein 5 **kein OPA als Laufzeit-Abhängigkeit.** Die
eigene Entscheidungsstelle (§4.3) wird aber **OPA-kompatibel** zugeschnitten:

- Eingabe und Ausgabe in der Form, die OPA erwartet (`input` mit `subject`,
  `action`, `resource`; Ergebnis `{ allow, reason }` bzw. die Menge lesbarer
  Bundles), als JSON serialisierbar, ohne Funktionen oder Klassen.
- `authorize()` als austauschbare Schnittstelle (`PolicyDecisionPoint`), eine
  TypeScript-Umsetzung jetzt.
- Entscheidungsprotokoll im Audit mit denselben Feldern, die ein
  OPA-Entscheidungsprotokoll trägt (Zeitpunkt, Eingabe ohne Inhalte,
  Ergebnis, Regel-Version).
- Die Tabellentests der Entscheidungsstelle als Datendateien (Eingabe →
  erwartete Entscheidung), damit dieselben Fälle später auch gegen eine
  Rego-Fassung laufen können — eine Paritätsreihe wie bei den Datenbanken.

Damit behalten wir die Anbindung **OPA-Adapter** (REST oder WASM) offen und
spuren vor - nutzen gleichzeitig die Überlegungen, die zu OPA geführt haben.

### 4.4 Abwehr in der Tiefe

Die Suchraum-Auflösung (Regel) ist die Durchsetzung. Zusätzlich, als zweite
Linie im Index: **Row-Level-Security in PostgreSQL** — die Anwendung setzt je
Transaktion den aufgelösten Suchraum (`SET LOCAL taflux.bundles = …`), und die
Datenbank liefert ohne diese Angabe **nichts**. Ein vergessener Parameter im
Code führt so zu einem leeren Ergebnis, nicht zu einem Leck. (Schritt 2.)

**Was die Datenbank je Anfrage bekommt — die Möglichkeiten** (Abwägung
2026-11-16, auf Nachfrage des Nutzers). Entschieden ist Möglichkeit A schon
in `entwurf-datenbank-und-skalierung.md` §7 («Schranken»); hier steht,
warum die anderen nicht gewählt sind.

| | Was die Datenbank bekommt | Vorteile | Nachteile |
| --- | --- | --- | --- |
| **A** (gewählt) | die Liste der erlaubten Bundle-IDs, mit `SET LOCAL` in der Transaktion | Die Datenbank kennt keine Gruppen. Die Regel steht an einer Stelle im Code. Eine Änderung an Gruppe → Bundle wirkt ab der nächsten Anfrage, ohne Neuaufbau des Index. SQLite filtert mit derselben Liste. | Rechnet die Anwendung die Liste falsch aus, gehorcht die Datenbank. RLS fängt nur einen **vergessenen** Filter ab, keine falsche Berechnung. Diese fangen die Tabellentests der einen Berechnungsfunktion ab. |
| **B** | die Gruppen der Person; der Indexdienst pflegt eine Tabelle `bundle_readers` aus den Manifesten | Die Datenbank rechnet unabhängig nach und fängt auch einen Rechenfehler der Anwendung ab. | Eine zweite Kopie der Leserkreise («gespiegelte Rechtebuchhaltung», vom Konzept ausgeschlossen). Sie ist bis zum nächsten Einlesen veraltet (2 Sekunden bis 5 Minuten). Die Logik der Includes stünde zweimal da, in TypeScript und in SQL. |
| **C** | die Kennung der Person; die Datenbank kennt Person → Gruppen (Abgleich mit dem IdP) und Gruppe → Bundles (aus den Manifesten) | Die Datenbank rechnet selbst; Abfragen wie «wer darf Bundle X lesen?» gehen in SQL; Protokoll je Person in der Datenbank. | Zwei abgeglichene Kopien statt einer (Personen/Gruppen vom IdP, Leserkreise aus git), je Trust-Space-Datenbank; beide veralten bis zum nächsten Abgleich. JWT und Datenbank können sich widersprechen (wer gilt?). Eine falsche Person-Kennung ist so fatal wie eine falsche Liste. Vom Konzept bisher ausgeschlossen («kein eigener Benutzerbestand»); auf Nachfrage des Nutzers 2026-11-16 neu abgewogen, Empfehlung bleibt A. |
| **D** | eine PostgreSQL-Rolle je Gruppe (`SET ROLE`), Rechte je Partition | Klassische Rechte der Datenbank, ohne RLS. | Rollen müssen zur Laufzeit angelegt werden (braucht Administratorrechte); Probleme mit dem Connection Pool; Rollen gelten im ganzen Datenbankserver, über alle Datenbanken. |
| **E** | nichts, nur der Filter in der Anwendung | am einfachsten | Ein vergessener Filter ist ein Leck. Seit 2026-11-16 der Stand, bis RLS gebaut ist; der Typ des Parameters (§7.1) macht das Vergessen zum Fehler beim Bauen. |

### 4.5 Woher die Gruppen kommen — Vorschlag, nicht entschieden

*Neu 2026-11-16.* Vorstellung des Nutzers: Eine Person meldet sich an und
bekommt ein JWT (JSON Web Token, ein signierter Ausweis). Sie schickt es
mit jeder Anfrage mit. Darin steht, welchen Gruppen sie angehört. Welche
Gruppe welches Bundle lesen darf, steht in einer taflux-Policy, die ein
Administrator in den Einstellungen bearbeitet.

Die Grundidee passt. Diese Punkte sind zu klären (Fragen 10 bis 13 in §8):

1. **Zwei Orte für dieselbe Regel.** Heute steht der Leserkreis als
   Pflichtfeld `readers` im Manifest jedes Bundles. (Bis 2026-11-18 prüfte
   der Commit-Gate damit auch die Includes; ADR 0017.) Eine zweite Zuordnung Gruppe → Bundle in den Einstellungen wäre
   eine zweite Rechtebuchhaltung; weichen beide voneinander ab, ist
   unklar, welche gilt.
   *Vorschlag:* Der Leserkreis bleibt nur im Manifest. Die Einstellungen
   bearbeiten ihn dort: Die Oberfläche schreibt das Manifest und macht
   einen Commit mit dem Administrator als Autor. So bleibt die Historie in
   git, und der Leserkreis zieht mit dem Bundle um.
2. **Gruppennamen aus dem Identity Provider (IdP).** Microsoft Entra ID
   schickt Gruppen als GUIDs (lange Kennungen), nicht als Namen. Hat eine
   Person sehr viele Gruppen (bei Entra über 200), stehen gar keine im
   Token; taflux müsste sie über Microsoft Graph nachfragen
   (Erweiterung beschrieben in `further_dev/microsoft-graph-gruppen.md`).
   Erster Kunde (Stand 2026-11-17): unklar, wahrscheinlich Entra ID oder
   Keycloak.
   *Nutzer 2026-11-16:* eher ein Import aus dem IdP, und taflux kann
   selbst IdP spielen (better-auth). *Abwägung:* taflux als «Broker»:
   Anmeldung beim IdP des Kunden (oder, ohne Kunden-IdP, bei Keycloak im
   Container), danach stellt taflux selbst ein kurzes JWT mit den
   taflux-Gruppen aus. Alle Teile von taflux vertrauen dann nur diesem
   einen Token-Format, egal welcher IdP dahinter steht. Das MCP-Plugin
   braucht taflux ohnehin als Authorization Server (Punkt 4). Ein
   regelmässiger Import aller Personen und Gruppen (SCIM oder Microsoft
   Graph) ist erst nötig, wenn taflux Gruppen kennen muss, ohne dass
   jemand angemeldet ist (z. B. eine Auswahlliste in den Einstellungen).
   *Vorschlag:* `schema/roles.md` wird zur taflux-Policy. Dort steht,
   welche IdP-Gruppe welcher taflux-Gruppe entspricht und welche Gruppe
   welche Rolle hat (heute: maintainer, confirmer, admin; ADR 0014). Bearbeitet in den
   Einstellungen, gespeichert in git.
3. **Ein JWT veraltet.** Die Gruppen darin gelten, bis es abläuft. Wer im
   IdP aus einer Gruppe entfernt wird, behält den Zugriff bis dahin.
   *Vorschlag:* kurze Lebensdauer (10 Minuten) mit Erneuerung beim IdP.
4. **Wer ist «der Agent»?** Ein MCP-Client hat keinen Browser für die
   Anmeldung. better-auth kann taflux zum OAuth-Server für MCP-Clients
   machen (MCP-Plugin): Der Agent bekommt ein JWT im Namen der Person, die
   ihn verbunden hat, und sieht nie mehr als sie.
   So machen es MCP-Hosts wie LibreChat oder Claude: Der MCP-Server
   antwortet auf eine Anfrage ohne Token mit 401 und nennt seinen
   Authorization Server. Die Host-App (nicht das Modell) öffnet einmal ein
   Browserfenster, die Person meldet sich an, die App erhält ein Access
   Token und ein Refresh Token und schickt das Access Token bei jeder
   MCP-Anfrage mit. Läuft es ab, erneuert die App es ohne die Person. Ein
   Agent ganz ohne Person (z. B. ein nächtlicher Job) braucht entweder den
   Device Flow (Anmeldung einmal über einen Code auf einem anderen Gerät)
   oder ein eigenes Dienstkonto mit eigenen Gruppen.
   *Vorschlag:* Person («wer») und Akteur («Mensch selbst oder sein
   Agent») getrennt halten. Der Akteur bleibt `human` oder `agent`; die
   Prüfung der Zustandswechsel (`assertStateTransition`) behält ihre zwei
   Akteur-Spalten (arbeitsweise §6).
5. **better-auth speichert Benutzer und Sessions in eigenen Tabellen.**
   Das ist kein eigener Benutzerbestand im Sinn des Konzepts, solange es
   keine Passwörter gibt, nur eine Kopie dessen, was der IdP liefert. Die
   Anmeldung mit E-Mail und Passwort bleibt abgeschaltet.
6. **`everyone` heisst heute «jeder bekannte Akteur»** (`agent`, `human`;
   `RoleRegistry` in `bundles.ts`). Mit Anmeldung muss es «jede
   angemeldete Person» heissen; ein Test hält den heutigen Stand fest und
   ist dann bewusst umzuschreiben (`knowledge-store/test/readable-bundles.test.ts`).

## 5. Die Schritte

### Schritt 1 — Infrastruktur *(Detail in §6)*

PostgreSQL 17 + pgvector lokal und in der CI, Testebenen, Migrationen, ein
PostgreSQL-Index hinter `IndexPort` mit Paritätsreihe. Noch ohne Berechtigung
und ohne Suchraum.

### Schritt 2 — Index mit Suchraum je Anfrage *(Detail in §7)*

Der Suchraum wird Pflichtparameter jeder Anfrage. Ein Index-Raum je Bundle,
strukturell getrennt; Row-Level-Security als zweite Linie; Leck-Tests gegen
PostgreSQL. Die Berechtigung kommt noch aus der heutigen Konfiguration (zwei
Akteure), die Schnittstelle ist aber die endgültige.

### Schritt 3 — Identität, Leserkreis und Entscheidungsstelle

*Stand 2026-11-18: teilweise gebaut, Einzelheiten in §0.*

*Bauplan für die Anmeldung (2026-11-17, zur Besprechung):
`entwurf-anmeldung.md`.*

*Entschieden 2026-11-16:* **Leserkreis, Anmeldung (OIDC) und
Gruppenmitgliedschaft werden zusammen gebaut**, nicht nacheinander. Für
die Anmeldung soll **better-auth** dienen, wenn möglich. Vorgearbeitet ist
die Suche (§7): Sie nimmt schon heute nur Bundles, die der Fragende lesen
darf; mit der Anmeldung ändert sich nur, woher die Gruppen kommen.

*Einschätzung better-auth (2026-11-16, nach der Dokumentation, nicht
ausprobiert):* Das Generic-OAuth-Plugin meldet Personen bei einem
OIDC-Anbieter an (Keycloak, Entra ID, Okta u. a.), mit PKCE und Prüfung
des Ausstellers. Das MCP-Plugin macht taflux zum OAuth-Server für
MCP-Clients und stellt ihnen JWTs im Namen der angemeldeten Person aus.
Ungeprüft: ob beides ohne Umwege mit dem Express-Server und einer
Datenbank je Trust Space läuft. Vor dem Bau klären.

- Anmeldung über OIDC (Authorization Code mit PKCE) für den Editor; für MCP
  über HTTP Tokens desselben Anbieters. Sitzungen serverseitig, Cookie
  `HttpOnly`, `Secure`, `SameSite=Lax`.
- Woher die Gruppen kommen und wo die Zuordnung Gruppe → Bundle steht:
  Vorschlag in §4.5, offen (§8, Fragen 10 bis 13).
- Der Leserkreis gilt danach überall, wo Inhalte hinausgehen: Suche (steht),
  Lesen einer Notiz, Liste der Notizen, Verweise, Auflösung von
  Abschnitts-Adressen, Baum im Editor. **Gebaut** (ADR 0010: Prüfung an
  der Werkzeuggrenze für jedes Werkzeug; ADR 0015: gesperrte Bundles im
  Baum unsichtbar). *Geprüft 2026-11-18* mit einem Wegwerf-Test auf der
  Demo «Ingenieurbüro»: Eine Person ohne Leserecht für `personal` (Petra,
  administration) rief als Mensch und als Agent jedes lesende Werkzeug
  ohne Pflichteingabe und jedes mit einer Datei als Eingabe auf, für jede
  Notiz, die sie sieht, und für `personal/loehne.md`. Keine Antwort
  enthielt Titel, Text oder Abschnitts-ID aus `personal`; die Gegenprobe
  mit Martin (geschaeftsleitung) fand sie. Dauerhafte Tests:
  `mcp-server/test/reader-circle-tools.test.ts`,
  `reader-circle-search.test.ts`. Bis 2026-11-18 stand im Abschnitt «Stand»
  zu Schritt 2 fälschlich, dies sei offen.
- **Was jemand nicht lesen darf, wird angezeigt, nicht verschwiegen**
  (Wunsch des Nutzers 2026-11-17; seit 2026-11-18 ohne Includes,
  ADR 0017): Führt eine Kante in ein Bundle, das jemand nicht lesen darf,
  sieht er Zahl und Typ, nie Adresse, Titel oder Notiz. Beispiel:
  `entwurf-demo-ingenieurbuero.md`, Szenario 4. *Bis 2026-11-18* zeigte
  die Suche nicht lesbare Includes mit Name und Pfad, und Includes wurden
  nach Gruppennamen geprüft (`assertInclusionsLegal`); beides entfällt
  mit den Includes.
- **Wer in einem Bundle bestätigen darf** (entschieden 2026-11-17, gebaut
  mit Schritt 4): ein Feld `maintainers` im Manifest neben `readers`
  (`entwurf-demo-ingenieurbuero.md` §8).
- **Gruppen** aus dem Token (Claim) oder, wenn der Anbieter dort nicht alle
  liefert, über seine Schnittstelle (§8, Frage 4). Zwischenspeicher mit kurzer
  Lebensdauer; abgelaufen heisst: neu auflösen, nicht weiter erlauben.
- `authorize()` als Entscheidungsstelle (§4.3), OPA-kompatibel zugeschnitten
  (§4.3a), mit Tabellentests als Datendateien. **Gebaut 2026-11-18**
  (ADR 0021).
- **An- und Abmelden löschen den Sitzungsspeicher** des Editors
  (`clearNavRecords`, Zusage aus 4d).
- ~~Startsperre für schreibende Endpunkte in gefilterten Räumen (§3.5).~~
  Entfällt: b2 ist gebaut (Stand 2026-11-18).
- Lokal: Keycloak im Container mit Testbenutzern und -gruppen; in Tests ein
  Schein-Anbieter im Prozess.

### Schritt 4 — Rollen und Schreibfluss

*Stand 2026-11-18:* **Teil 1 gebaut** (ADR 0014, Bauplan
`docs/entwurf-rollen.md`): Rollen je Bundle (reader, maintainer,
confirmer) und admin für das Repository, alle als Gruppen aus dem IdP;
die Prüfidentität ist die angemeldete Person, `operator` ist ausgebaut.

**Teil 2 entschieden** (ADR 0019, mit dem Nutzer am 2026-11-18):

- **Alles, was durch taflux geht, kommt direkt auf `main`.** Kein Branch je
  Person, keiner je Vorgang. Der taflux-Server prüft Rolle und Commit-Gate
  vor jedem Commit; der Write Lock ordnet die Schreibvorgänge.
- **«Inzwischen geändert»:** `write_section` nimmt den Ausgangstext
  (`base_body`) und schreibt nichts, wenn der gespeicherte Abschnitt nicht
  mehr damit übereinstimmt. Der Editor zeigt dann beide Fassungen.
  Ebenso beim Umbenennen oder Verschieben einer Überschrift (`set_heading`,
  `base_title` und `base_level`) und beim Umwandeln einer Überschrift im
  Text in einen neuen Abschnitt (`promote_heading`, `base_body`).
  **Gebaut 2026-11-18.**
- **`main` geschützt:** In Forgejo darf nur das Dienstkonto des
  taflux-Servers auf `main` pushen. Ersetzt die Betriebsregel aus ADR 0014,
  Punkt 8 (bis dahin steht sie in `INSTALL.md`).
- **Pull Requests nur für Änderungen von aussen.** Mergen darf, wer in jedem
  berührten Bundle maintainer ist. Der taflux-Server führt den Merge aus,
  unter dem Write Lock und durch das Commit-Gate. Ein Pull Request bringt
  keine Bestätigung mit.
- **Rollen:** «Contributor» ist der maintainer; «Repo-Owner» ist aufgeteilt
  auf maintainer, confirmer und admin. Die Kuration ist zurückgestellt
  (`docs/further_dev/kuration.md`). Das Konzept ist angeglichen
  (Abschnitte «Rollenmodell», «Schreib- und Merge-Workflow»).
- **Vier-Augen-Prinzip:** über den Schalter `four_eyes` je Bundle, nicht über
  den Merge. Wer zuletzt geändert hat, steht im Header (`last_change`, mit
  Prüfsumme; ADR 0020). **Gebaut 2026-11-18.**

**Zurückgestellt** (entschieden 2026-11-18): Forgejo im Compose-Verbund, der
Schutz von `main` und Pull Requests von aussen. Bis dahin werden Änderungen
von aussen von Hand gemacht und danach neu indexiert. Ablauf und offene
Fragen: `docs/further_dev/forgejo-und-pull-requests.md`.

*(Bis 2026-11-18 stand hier der Plan aus dem Konzept: Contributor arbeiten auf
eigenem Branch, reichen Pull Requests ein, Merge allein durch den Repo-Owner,
Branch-Protection «up to date before merge», erst der Merge löst Commit-Gate
und Neuindizierung aus. Mit ADR 0019 verworfen; die Begründung steht dort.)*

**Nach Teil 2: Vorrang-Angaben in der Ergebnisliste des Editors**
(entschieden 2026-11-18, ADR 0017 und 0018). Die Suche liefert sie schon
(`precedence`, `precedence_hidden`), heute sieht sie nur das Modell. Der
Editor zeigt unter einem Treffer eine kurze Zeile je Art: «Ausnahme dazu:
*Titel* (gilt dort vor)», «Ist Ausnahme zu: *Titel*», «Widerspruch offen
mit *Titel*», «Genauer gefasst in: *Titel*» bzw. «Fasst genauer: *Titel*»,
und «… weitere Kante in einem Bundle, das du nicht lesen darfst». Ein
Klick auf den Titel öffnet die andere Notiz. Höchstens eine Zeile je Art.
Grund: Wer in der Liste die allgemeine Regel sieht, soll dort schon
erfahren, dass sie nicht das letzte Wort ist.

### Schritt 5 — Über Grenzen hinweg

- Bundle-übergreifende Sichten als Abfrage zur Laufzeit statt als erzeugte
  Datei; das Referrer-Register steht seit Meilenstein 4.
- **Prüf-Kaskade** über den sichtbaren Bestand, priorisiert nach Härte — auch
  auf Merge-Commits, wo zwei unabhängige Stände erstmals zusammentreffen.

### Schritt 6 — Drei-Spalten-Prosa-Merge

*Ausgangspunkt (gelesen 2026-11-16):* `packages/editor/src/panels/MergeView.tsx`
zeigt schon drei Spalten — Original, Vorschlag des Agenten, Ergebnis — und
übernimmt absatzweise; nur das Ergebnis ist editierbar. Es fehlen die
Basis (der gemeinsame Vorgänger von «meins» und «deins», statt nur «alt
gegen neu») und der LLM-Vorschlag.

Abschnittsweise: Basis, «meins», «deins», darunter ein LLM-Vorschlag; die
sechs Achsen sichtbar. Basis (a) oder (b) wählen erlaubt die Bestätigung im
selben Vorgang; der unveränderte LLM-Vorschlag (c) bleibt `unconfirmed`. Eine
eigene Seite mit Adresse im Seitenmodell aus 4d.

### Schritt 7 — Cloud-Gateway, Audit, Pilot-Abnahme

- LiteLLM beim Kunden, der *eine* Key, Rollen- und Budgetregeln aus
  `authorize()`; die `secret`-Grenze bleibt ausserhalb.
- Zentrales Audit der Anmeldungen, Ablehnungen, Merges, Bestätigungen.
- Abnahme für einen Pilotbetrieb mit zwei Räumen, inklusive der Punkte aus
  `todo.md` §B (§8, Frage 7).

## 6. Schritt 1 im Detail — Infrastruktur

*Stand 2026-11-16: Schritt 1 ist gebaut, aber nicht so wie hier geplant.
Was tatsächlich gebaut ist, steht in ADR 0003 bis 0008 und in
`entwurf-datenbank-und-skalierung.md` §10a bis §10c. Die wichtigsten
Unterschiede zum Plan unten:*

- *PostgreSQL 18 mit pg_search statt 17 (§3.1).*
- *Kein PGlite und kein `SqlClient` mit zwei Treibern (§3.3, gestrichen
  2026-11-16); der Postgres-Index spricht direkt mit `pg` (node-postgres).*
- *Keine nummerierten Migrationen: Weicht die Version des Schemas ab
  (`taflux_meta`), wird der Index verworfen und neu gebaut. Das ist
  erlaubt, weil er aus git ableitbar ist (ADR 0003).*
- *Keine Skripte `db:up`, `test:pg` (§3.4).*
- *Die Messungen aus §6.4 sind nicht als solche dokumentiert. Lesezahlen
  unter Last stehen in `uebergabe-2026-11-09-schreiben-und-last.md` und im
  Lasttest (`pnpm --filter @taflux/mcp-server test:load`).*

*Der ursprüngliche Plan bleibt unten stehen, damit die Abweichungen
nachvollziehbar sind.*

**Ziel:** Ein PostgreSQL-Index, der dasselbe kann wie der SQLite-Index, lokal
mit einem Befehl startbar, in drei Testebenen geprüft. Noch kein Suchraum,
keine Berechtigung, kein Umbau der Aufrufer.

### 6.1 Arbeiten

1. **Compose und Skripte.** `docker-compose.yml` mit Dienst `pg`
   (`pgvector/pgvector:pg17`, Gesundheitsprüfung, benanntes Volume, Port nur
   auf `127.0.0.1`). Skripte `db:up`, `db:down`, `db:reset`, `test:pg`.
   Zugangsdaten aus `.env` (Vorlage `.env.example`, nie eingecheckt).
2. **Datenbank-Zugriff hinter einer kleinen Schnittstelle.**
   `SqlClient { query(text, params); transaction(fn) }` mit zwei
   Umsetzungen: `pg` (node-postgres, Pool) für echtes PostgreSQL, PGlite für
   die schnelle Ebene. Beide Treiber sprechen dieselbe SQL; Unterschiede
   (Transaktionen, Erweiterung laden) sitzen in der Umsetzung, nicht im Index.
3. **Migrationen.** Nummerierte SQL-Dateien (`migrations/001_init.sql` …) und
   ein kleiner Läufer mit Versionstabelle. Kein ORM: das Schema ist klein und
   der Index jederzeit neu baubar. Jede Migration läuft vorwärts; rückwärts
   heisst «verwerfen und neu bauen».
4. **Schema, erste Fassung** (ohne Suchraum, das kommt in Schritt 2):
   Abschnitte (Datei, Abschnitts-Kennung, Titel, Tiefe, Text, Zustand,
   Embedding `vector(768)`, Volltext `tsvector`), Kanten, Ladeprotokoll der
   Neuindizierung. Volltext mit der Konfiguration `simple` (ohne Wortstämme,
   damit Deutsch und Englisch gleich behandelt werden) und **gewichtet wie
   heute**: Titel und Abschnitts-Kennung wiegen mehr als der Text
   (`setweight` A gegen B; heute FTS5 über title, id, body,
   `sqlite-index.ts:36`). Rangfolgen nachmessen (§6.4).
5. **`PgVectorIndex implements IndexPort`** in `packages/retrieval`, neben
   `SqliteVecIndex`: upsert, remove, rebuild, query (Vektor + Volltext,
   zusammengeführt mit dem vorhandenen `reciprocalRankFusion`), Kanten,
   `lookupSection`, `classify`, `countWithheld`.
6. **Paritätsreihe.** Die bestehenden Index-Tests werden über alle drei
   Umsetzungen geführt (SQLite, PGlite, PostgreSQL), mit `HashingEmbedder`.
7. **CI:** Service-Container, `test:pg` als eigener Job; die schnelle Ebene im
   bestehenden Job.
8. **Dokumentation:** `docs/betrieb-lokal.md` (OrbStack, Ollama auf dem Host,
   `host.docker.internal`, Neuaufbau des Index).

### 6.2 Entscheidungen in diesem Schritt

- Treiber `pg` (node-postgres) für den Betrieb — verbreitet, Pool, keine
  native Kompilierung nötig.
- Vektorindex **HNSW** (`vector_cosine_ops`); Parameter zuerst Standard,
  nachgemessen in §6.4.
- PGlite nur in Tests (§3.3).

### 6.3 Tests

- Paritätsreihe grün auf allen drei Umsetzungen.
- **Neuaufbau deterministisch:** zweimal aus demselben Git-Stand gebaut →
  gleiche Zeilen, gleiche Treffer.
- Migrationen: frische Datenbank → aktuelle Version; zweimal laufen lassen
  ändert nichts.
- Ein Rauchtest: `db:up`, Index aus dem Testkorpus bauen, eine Suche.

### 6.4 Messen statt annehmen

- Treffergleichheit SQLite gegen PostgreSQL auf dem Testkorpus (Top-10-Überlappung).
- Antwortzeit p50/p95 einer Suche bei 1 000 und 10 000 Abschnitten.
- Dauer eines vollständigen Neuaufbaus.

### 6.5 Abnahme

`pnpm db:up && pnpm test:pg` grün; Paritätsreihe grün auf drei Umsetzungen;
alle bisherigen Prüfungen unverändert grün; Messwerte aus §6.4 dokumentiert.

### 6.6 Risiken

- **Volltext unterscheidet sich** zwischen SQLite-FTS und PostgreSQL. Folge:
  andere Rangfolgen. Gegenmittel: Paritätsreihe mit Toleranz auf
  Rangfolge, aber nicht auf Treffermenge; Abweichungen einzeln begründen.
- **PGlite und `pg` verhalten sich in Randfällen verschieden** (Transaktionen,
  Typen). Gegenmittel: dieselbe Reihe auch gegen echtes PostgreSQL; im Zweifel
  zählt PostgreSQL.

## 7. Schritt 2 im Detail — Suchraum je Anfrage

*Stand 2026-11-16:*

- **Stand 2026-11-18:** Gebaut ist die Liste `ReadableBundles` (ADR 0009). Eine Suche nur in einem Projekt (mit Herkunft) ist nicht eingeplant, siehe `docs/further_dev/suchraum-herkunft.md`.
- **Gebaut: Die Suche verlangt die Liste der lesbaren Bundles.**
  `IndexPort.query` hat die Pflichtangabe `bundles` vom Typ
  `ReadableBundles`. Einen solchen Wert erzeugt nur `readableBundlesFor`
  (`knowledge-store/src/bundles.ts`), aus den Manifesten und dem
  Fragenden, bei jeder Anfrage neu. Eine Suche ohne die Liste, mit einer
  Liste von Hand oder mit einem nachgebauten Objekt lässt sich nicht
  bauen (Typfehler; Test `knowledge-store/test/readable-bundles.test.ts`).
  SQLite und PostgreSQL filtern in beiden Suchzweigen (Text und Vektor)
  **vor** dem Ranking; ein zweiter Filter danach fängt einen Fehler in
  einem Zweig ab. In PostgreSQL besucht die Abfrage nur die Partitions
  der erlaubten Bundles.
- **Aufrufer:** die Suche (`search_knowledge`) und der Vorschlag «dieser
  Abschnitt ist vielleicht veraltet» beim Anlegen eines Abschnitts. Beide
  nehmen den Akteur (`agent` oder `human`) als Fragenden. Hinweise auf
  Ausnahmen und Widersprüche bei einem Treffer lassen eine Gegenseite aus,
  die der Fragende nicht lesen darf (wie bei einer Gegenseite, die der
  Trust Space nicht zulässt).
- **Dateien ausserhalb jedes Bundles** findet die Suche nur in einem Baum
  ohne jedes Bundle. Sobald es ein Bundle gibt, findet sie sie nicht mehr.
  Das sagte die Meldung `tree_no_bundle` schon («reaches no index»); der
  Index nahm solche Dateien aber auf, und die Suche lieferte sie.
- **Kanten in nicht lesbare Bundles** (gebaut 2026-11-18, ADR 0017):
  Die Liste der Kanten eines Abschnitts (`not_readable`) und die
  Suchtreffer (`precedence_hidden`) nennen Zahl und Typ, nichts sonst; der
  Editor zeigt die Zahl unter den Kanten. *Bis 2026-11-18* nannte die Suche
  nicht lesbare Includes (`unreadable_includes`); Includes sind entfallen.
- **Suche in einem gewählten Bundle:** gibt es nicht; kein Werkzeug fragt
  heute so (`docs/further_dev/suchraum-herkunft.md`).
- **Gebaut 2026-11-17: Leserkreis bei allen Werkzeugen** (Variante A,
  entschieden am selben Tag). Jedes Werkzeug sagt in der Liste der
  Werkzeuge, welche Eingaben Wissen bezeichnen (Datei, Bundle oder
  Abschnitts-Adresse); sie werden vor dem Werkzeug geprüft. Abweisung mit
  `bundle_not_readable` («nicht lesbar», nicht «nicht gefunden»).
  Schreiben in ein nicht lesbares Bundle wird bis zu den Rollen
  (Schritt 4) ebenso abgewiesen. Listen über mehrere Bundles filtern ihre
  Antwort. Ausnahmen: Dateien ausserhalb jedes Bundles (haben keinen
  Leserkreis) und die Werkzeuge über den ganzen Bestand, die nur für
  Menschen sind (`docs/todo.md` §S).
- **Offen:** Row-Level Security (Punkt 4 unten; Möglichkeiten in §4.4),
  Leck-Tests gegen PostgreSQL (Punkt 7).
- **Gebaut schon vorher:** eine Partition je Bundle (ADR 0008), das
  Einlesen je geänderter Datei durch den Indexdienst (ADR 0007).

**Ziel:** Keine Anfrage an den Index ohne lesbare Bundles, und gesperrtes
Wissen gelangt nie in die Kandidaten — weder durch einen vergessenen Filter im
Code noch durch einen Fehler in der Vektorsuche.

### 7.1 Arbeiten

1. **Lesbare Bundles als Pflichtparameter** (gebaut, ADR 0009). `IndexPort.query` verlangt `bundles` vom Typ `ReadableBundles` — **ohne Standardwert**. Dasselbe gilt für `lookupSection`, `backlinks`, `outlinks`, `classify`, `countWithheld`.
2. **Erzeugung der Liste** `readableBundlesFor(…)`: aus den Manifesten und dem Fragenden, bei jeder Anfrage neu. Reine Funktion, mit Tabellentests (gebaut, `readable-bundles.test.ts`).
3. **Ein Index-Raum je Bundle, strukturell:** Tabellen nach `bundle_id`
   **partitioniert** (`PARTITION BY LIST`), adressiert über die stabile
   Bundle-Kennung, nicht den Pfad. Jede Partition hat ihren eigenen
   HNSW-Index. Eine Abfrage nennt ihre Bundles (`bundle_id = ANY(…)`), der
   Planer liest nur deren Partitionen.
   *Warum Partitionen und nicht eine Tabelle mit Filter:* Bei einer
   Vektorsuche über HNSW mit nachträglichem Filter kann der Index Kandidaten
   aus fremden Bundles holen und danach zu wenige eigene liefern — schlechte
   Treffer und, schlimmer, fremdes Wissen im Kandidatenraum, genau das, was
   das Konzept ausschliesst. Partitionen trennen schon vor der Suche.
4. **Row-Level-Security als zweite Linie** (§4.4): Rolle der Anwendung ohne
   `BYPASSRLS`; Policy `bundle_id = ANY(current_setting('taflux.bundles'))`;
   die Liste lesbarer Bundles wird je Transaktion mit `SET LOCAL` gesetzt. Ohne Setzen: leeres
   Ergebnis.
5. **Neuindizierung** je Bundle: ein Bundle neu bauen, ohne die anderen
   anzufassen; Umzug eines Bundles (anderer Pfad, gleiche Kennung) löst keinen
   Neuaufbau aus.
6. **Aufrufer umstellen:** MCP-Werkzeuge, Editor-Suche, Auslieferung,
   `classify` bekommen die Liste lesbarer Bundles von `readableBundlesFor`.
7. **Leck-Tests gegen PostgreSQL:** `test:leak` läuft gegen beide Speicher.

### 7.2 Entscheidungen in diesem Schritt

- Partitionierung nach Bundle (Empfehlung, oben begründet). Rückfall, falls die
  Zahl der Bundles sehr gross würde (Hunderte): eine Tabelle mit den
  iterativen Index-Scans von pgvector 0.8 — erst messen, dann wechseln.
- Ein Bundle mit Leserkreis, der niemanden mehr enthält, ist ein leerer
  Suchraum, kein Fehler.
- Das Setzen der Liste lesbarer Bundles geschieht an **einer** Stelle (Transaktions-Hülle im
  `SqlClient`), nicht verteilt im Code.

### 7.3 Tests

- **Tabellentests** für `readableBundlesFor`: lesbare und nicht lesbare
  Bundles je Person, leerer Leserkreis (gebaut,
  `readable-bundles.test.ts`).
- **Typ-Test:** Ein Aufruf von `query` ohne `bundles` kompiliert nicht
  (gebaut).
- **Row-Level-Security** (echtes PostgreSQL, mehrere Verbindungen): Abfrage
  ohne gesetzte Liste → 0 Zeilen; zwei gleichzeitige Sitzungen mit
  verschiedenen Listen sehen nur ihre eigenen Bundles.
- **Kandidatenraum:** Eine Suche, deren beste Treffer im gesperrten Bundle
  lägen, liefert nur Treffer aus erlaubten Bundles — und die Zahl der
  Kandidaten ist dabei vollständig (kein «zu wenig wegen Filter»).
- **Leck-Tests** (heute 92) grün gegen beide Speicher.
- Gegenprobe für jeden neuen Test (Sicherung entfernen → rot).

### 7.4 Abnahme

Kein Index-Aufruf ohne lesbare Bundles (Typ und Test); Row-Level-Security liefert
ohne Liste nichts; Leck-Tests grün gegen PostgreSQL; Messwerte aus §6.4
nicht schlechter als 20 %.

### 7.5 Risiken

- **Viele kleine Partitionen** kosten Planungszeit. Gegenmittel: messen
  (§6.4); Rückfall wie in §7.2.
- **Umstellung der Aufrufer** berührt viele Stellen. Gegenmittel: der
  Pflichtparameter macht jede vergessene Stelle zum Typfehler, nicht zum Leck.

## 8. Offene Fragen

1. **SQLite behalten?** *Entschieden (ADR 0003; bestätigt 2026-11-16):*
   ja. Tests und Entwicklung auf SQLite, Betrieb auf PostgreSQL im
   Container. Beide erfüllen denselben Vertrag, müssen aber nicht gleich
   ranken.
2. **Woher kommen die Rollen?** Das Konzept koppelt sie an «bestehende
   Git-Rechte». Möglich: (a) aus dem Git-Host (Repo-Rechte), (b) aus Gruppen
   des Identitätsanbieters über eine Zuordnung in der Konfiguration. *Empfehlung:*
   (b), eine Quelle für Gruppen und Rollen; (a) nur, wenn ein Git-Host
   ohnehin führend ist.
3. **Welcher Git-Host für Pull Requests?** Ein vorhandener des Kunden (GitHub,
   GitLab, Bitbucket), ein mitgelieferter (Gitea/Forgejo im Container), oder
   ein eigener schlanker Fluss auf einem nackten Repository ohne Host?
   Entscheidet Aufwand und Umfang von Schritt 4 stark.
   **Entschieden 2026-11-18:** Forgejo im Container.
4. **Gruppen aus dem Token oder aus der Schnittstelle des Anbieters?** Tokens
   tragen bei vielen Mitgliedschaften nicht alle Gruppen (Entra ID kürzt ab
   einer Grenze). Welcher Anbieter ist beim ersten Kunden gesetzt?
5. **SAML im ersten Wurf?** *Empfehlung:* nur OIDC; SAML, wenn ein Kunde es
   verlangt. *Entschieden 2026-11-16:* OIDC, wenn möglich mit better-auth.
6. **b2 (Nur-Schreib-Endpunkt mit Quarantäne) in Meilenstein 5?**
   *Empfehlung:* nein, aber die Startsperre (§3.5) in Schritt 3.
   *Stand 2026-11-18:* Hinfällig, b2 ist bereits gebaut (§3.5).
7. **`todo.md` §B vor dem Pilot:** in Schritt 7 aufnehmen oder als eigenen
   Vor-Pilot-Block führen?
8. **Lokal OrbStack, im Betrieb?** Docker/Compose beim Kunden, Kubernetes, oder
   offen lassen? Für Meilenstein 5 reicht Compose; die Frage betrifft erst den
   Pilot. *Stand 2026-11-16:* Compose ist gebaut (`docs/betrieb-container.md`).
9. **Sollen Kunden die Berechtigungsregeln selbst prüfen oder ändern können,
   oder taflux an ihre bestehende OPA-Infrastruktur hängen?** Wenn ja, lohnt
   OPA (§4.3a) — als WASM im Prozess oder als Sidecar. Wenn nein, bleibt es
   bei der eigenen, OPA-kompatiblen Entscheidungsstelle. *Empfehlung:* jetzt
   nein, Schnittstelle offen halten.

10. **Wo steht der Leserkreis?** *Entschieden 2026-11-16:* nur im
    Manifest jedes Bundles (`readers`, Pflichtfeld). Die Einstellungen im
    Editor lesen und schreiben ihn dort; jede Änderung ist ein Commit. Keine
    zweite Zuordnung Gruppe → Bundle ausserhalb der Manifeste (§4.5,
    Punkt 1).
11. **Woher kommen Personen und Gruppen?** *Entschieden 2026-11-17:*
    - Der Editor ist ein gewöhnlicher OIDC-Client (Relying Party) des IdP
      des Kunden: Der IdP stellt die Tokens aus, taflux prüft sie und legt
      eine Session an. Kein eigener Anmeldeserver dafür.
    - Für Agenten über MCP zuerst prüfen, ob die Tokens des IdP direkt
      reichen (Keycloak kann Apps ohne Administrator aufnehmen, Dynamic
      Client Registration; Entra ID nach heutigem Wissen nicht). Das
      MCP-Plugin von better-auth nur dort, wo der IdP das nicht kann.
      Vor dem Bau ein kleiner Versuch gegen Keycloak und einen
      Entra-Testmandanten.
    - Gruppen kommen aus dem Token. Heissen sie im IdP gleich wie in
      taflux, braucht es keine Zuordnung; sonst (Entra ID: Kennungen statt
      Namen) übersetzt `schema/roles.md`.
    - Entwicklung und Tests: ein Dev-Login in taflux (Person aus einer
      Liste wählen), nur mit `TAFLUX_DEV_LOGIN=1`, und er verweigert den
      Start, wenn zugleich ein echter IdP eingerichtet ist. Vorführung
      des echten Anmeldeablaufs: Rauthy im Container, mit einem Skript
      gefüllt. Kein eigener IdP, kein Keycloak für die Demo. Vor dem Bau
      prüfen, ob Rauthy Gruppen ins Token schreibt.
    - Demo-Daten: `entwurf-demo-ingenieurbuero.md`.
12. **Lebensdauer des JWT.** *Entschieden 2026-11-16:* 10 Minuten, mit
    Erneuerung.
13. **Wie meldet sich ein Agent an?** *Entschieden 2026-11-17:* über das
    MCP-Plugin von better-auth, im Namen der Person, die ihn verbunden
    hat; Dienstkonten erst bei Bedarf. Ausgeführt mit Szenario in
    `entwurf-agent-im-auftrag.md`; dort stehen auch die offenen
    Einzelfragen (Autor in git u. a.).
14. **better-auth speichert Benutzer und Sessions in eigenen Tabellen.**
    *Entschieden 2026-11-16:* zulässig, ohne Anmeldung mit Passwort
    (§4.5, Punkt 5).
15. **Was bekommt die Datenbank für RLS?** *Entschieden (bestätigt
    2026-11-17):* Möglichkeit A, die Liste der erlaubten Bundle-IDs
    (§4.4). Möglichkeit C (Kennung der Person) wurde auf Wunsch des
    Nutzers nochmals abgewogen und verworfen.
16. **Kysely** (typisierte SQL-Abfragen in TypeScript) für den Zugriff auf
    die Datenbank? Vom Nutzer am 2026-11-16 zur Prüfung gestellt. Offen.
    *Empfehlung:* Kysely für neue Tabellen (Anmeldung über better-auth,
    das selbst Kysely verwendet; Protokoll; Notizen aus der Datenbank
    lesen) und für die eine Transaktions-Hülle mit `SET LOCAL`. Die
    Abfragen des Suchindex bleiben rohes SQL: Sie bestehen grösstenteils
    aus Operatoren von pg_search und pgvector, die Kysely ohnehin nur als
    rohes SQL durchreicht.

## 9. Nicht in Meilenstein 5

- Faktenkonflikte im Merge (Meilenstein 10).
- ~~Nur-Schreib-Endpunkt mit Quarantäne, b2 (eigener Umfang; §8, Frage 6).~~
  Schon gebaut (Stand 2026-11-18, §3.5).
- Need-to-know auf Existenzebene (anderes Bedrohungsmodell).
- Hash-verkettete Quittungen mit externem Anker (Meilenstein 7).

## 10. Eingänge aus anderen Entscheiden

Was Architekturentscheide nach diesem Entwurf ausdrücklich Meilenstein 5
überlassen. Die ADRs selbst halten nur den Entscheid fest; hier steht, was
beim Bau zu tun oder zu klären ist. Ob die Punkte §1–§9 dieses Entwurfs
noch zum heutigen Code passen, ist damit nicht geprüft.

- **Row-Level Security (RLS) je Person auf der partitionierten Tabelle
  `docs`** (ADR 0008, ADR 0003). Die Grundlage steht: Spalte `bundle_id`,
  eine Partition je Bundle; eine Abfrage mit `bundle_id = ANY(…)` besucht
  nur die passenden Partitions. Zu bauen: die Policy auf der
  Haupttabelle (sie gilt für alle Partitions) und der Test, dass eine
  Person nur die Bundles ihres Leserkreises findet, auch bei vielen
  Gruppen in einer Abfrage. **Offen:** Woher weiss ein Endpunkt, welche
  Person fragt, und wie kommt das in die Datenbank-Sitzung?
  *Stand 2026-11-16:* Die Person kommt mit ihrem JWT (§4.5); in die
  Datenbank-Sitzung kommt nach Möglichkeit A die Liste ihrer lesbaren
  Bundles, nicht die Person (§4.4, §8 Frage 15). Den Filter in der
  Anwendung gibt es schon (§7).
- **Rollen der Endpunkte ohne Besitzrechte** (ADR 0007). Die Endpunkte
  lesen mit `taflux_closed` bzw. `taflux_cloud`; Besitzer der Tabellen ist
  `taflux_indexer`. RLS wirkt nur auf Rollen, denen die Tabelle nicht
  gehört — für die Endpunkte also ohne `FORCE ROW LEVEL SECURITY`. Die
  Person je Anfrage käme mit `SET LOCAL` in einer Transaktion in die
  Sitzung, damit sie nicht an einer Verbindung im Pool hängen bleibt. Der
  Index-Service als Besitzer liest alles; das ist gewollt.
- **Zählungen des Index-Service je Person** (ADR 0007, Decision 7).
  `/withheld`, `/precedence` und `/classify` rechnen heute je Trust Space.
  Zu klären: Zählt «zurückgehalten» künftig auch, was die fragende Person
  nicht lesen darf, oder bleibt es bei dem, was der Trust Space
  zurückhält?
  *Entschieden 2026-11-16:* Es bleibt bei dem, was der Trust Space
  zurückhält. Was eine Person nicht lesen darf, liegt gar nicht in ihrem
  Suchraum und wird darum auch nicht gezählt.
- **Welcher Branch in den Index kommt** (ADR 0007, dieser Entwurf
  Schritt 4). Der Index-Service liest den committeten Stand des
  ausgecheckten Branch. Mit Branches und Pull Requests ist zu entscheiden,
  **Entschieden 2026-11-18:** Nur der Branch `main` des Wissens-Repos geht in den Index. Offene Pull Requests gehen daher nicht in den Index. Das Wissens-Repo liegt in Forgejo, in einem eigenen git-Repository ausserhalb des taflux-Programmordners.
- ~~**Write Lock und Branches**~~ (ADR 0006, dieser Entwurf Schritt 4).
  *Entfällt mit ADR 0019 (2026-11-18):* Alles, was durch taflux geht, kommt
  auf `main`; es bleibt bei einer Arbeitskopie und einem Write Lock. Die
  Frage war, ob jeder Branch eine eigene Arbeitskopie (git worktree) braucht.
- **Schreiben im Team** (ADR 0019, ADR 0020). Zurückgestellt: Schutz von
  `main` in Forgejo und Pull Requests von aussen
  (`docs/further_dev/forgejo-und-pull-requests.md`). Die Prüfung
  «inzwischen geändert» gibt es beim Speichern, Umbenennen und Umwandeln;
  die übrigen schreibenden Werkzeuge prüfen sie nicht (`todo.md` §V).
- **Eine Datenbank je Trust Space oder ein Schema je Trust Space**
  (ADR 0003). Bei zwei Trust Spaces ist die eigene Datenbank gewählt. Beim
  Bau neu abwägen, falls es mehr Trust Spaces werden.
- **Row-Level Security mit der Liste der lesbaren Bundles** (ADR 0009,
  Punkt 6). Die Anwendung filtert schon; die Policy in der Datenbank und
  der Test mit mehreren gleichzeitigen Verbindungen fehlen.
- **Werkzeuge über den ganzen Bestand** (ADR 0010, `repo_wide`) prüfen
  keinen Leserkreis und sind nur für Menschen. Mit den Rollen (Schritt 4)
  sollten sie eine Rolle verlangen.
- **Anmeldung** (ADR 0011): Editor als OIDC-Client mit better-auth,
  Dev-Login, Rauthy für die Vorführung, Agent im Auftrag einer Person,
  `everyone` als «jede angemeldete Person» (die Prüfung der Includes nach
  Gruppennamen ist mit ADR 0017 entfallen). Vor dem Bau zu prüfen: ob die Tokens von Keycloak und
  Entra ID für MCP-Apps direkt reichen, und ob Rauthy Gruppen ins Token
  schreibt.
- **Der Cloud-Endpunkt liest Notizen noch aus Dateien** (`todo.md` §R,
  ADR 0007 Out of Scope). Für Schritt 7 (Cloud-Gateway) wichtig: Erst wenn
  `read_note`, `list_notes` und die Prüfliste aus der Datenbank lesen,
  braucht der Cloud-Container den Ordner nicht mehr.
