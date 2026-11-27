# Entwurf: Cloud-Endpunkt ohne geschlossenen Bestand, ein Indexdienst für jeden Betrieb, Abschnittsverzeichnis für Server und Editor

> **Begriff (seit 2026-11-22):** Was hier **Abschnittsverzeichnis** heisst
> (im Code `catalog`, Tabellen `catalog.notes`, `catalog.sections`,
> `catalog.links`, `catalog.section_terms`), hiess bis 2026-11-23 auch in
> diesem Entwurf «Verzeichnis»; das klang nach Ordner im Dateisystem. Der
> Dateiname dieses Entwurfs bleibt, damit die Verweise darauf stimmen.

*Entwurf vom 2026-11-19, Fassung 3 am selben Tag. Fassung 4 vom 2026-11-20:
«Variante A/B» umbenannt in `write_only`/`read_write`; SQLite fällt ganz
weg (§1.3). Nichts davon ist gebaut.
**Stand 2026-11-21 (Abend):** gebaut und auf dem Mac des Nutzers sind die
Schritte 1 bis 13 (§7). Schritt 10 (Editor ohne Laden beim Start) ist in
§3.8 beschrieben, Entscheide 30 bis 37. *Stand 2026-11-22:* Schritt 14
(Doku ganz nachführen) ist erledigt: ADR 0024 bis 0032; alle Schritte
von §7 sind gebaut.
Nachgesehen im Code an diesem Tag. Ersetzt das Vorhaben «Notizen aus der
Datenbank lesen» (`todo.md` §R, [`entwurf/datenbank-und-skalierung.md`](datenbank-und-skalierung.md) §5 und
§10c, letzter Punkt).*

*Ausgangspunkt ist die Besprechung vom 2026-11-19. Der Nutzer hat zwei Ziele
genannt: Sicherheit (oberste Priorität) und Grösse. Seine Ideen: Der
Cloud-Endpunkt schreibt nur neue Dateien in einen eigenen Bereich, bekommt
keine Werkzeuge zur Verwaltung mehr, nur einen Link zum Editor, und liest die
Metadaten, ohne sie schreiben zu dürfen. Weiter hat er verlangt: SQLite für
Tests und Entwicklung zu behalten; den
Editor, der beim Start jede Notiz lädt, jetzt mitdenken; alles gemeinsam
umsetzen; nach dem Bau Doku, Meilenstein-5-Entwurf und Konzept ganz
nachführen. Am 2026-11-20 hat er den Wunsch, SQLite zu behalten,
zurückgenommen: SQLite fällt ganz weg (§1.3).*

## Für den Chat, der das baut

1. Zuerst [`arbeitsweise.md`](../arbeitsweise.md) lesen und sich daran halten.
2. Dann diesen Entwurf ganz, dann ADR 0003, 0007, 0009, 0010, 0019, 0020,
   0021, 0022, 0023.
3. **Vor dem Bau** dem Nutzer die Entscheide in §0.2 vorlegen, soweit er
   sie noch nicht bestätigt hat. Erst danach bauen. (Stand 2026-11-21:
   alle bestätigt; für Schritt 10 gelten die Entscheide 30 bis 32 und
   §3.8. Was dort nicht steht, wird vorgelegt.) Die Regeln in §8 und
   die Tabellen in §9 gelten für jeden Schritt; die Messung in §10 begründet,
   warum das Abschnittsverzeichnis nötig ist.
4. Gebaut wird in der Reihenfolge von §7, mit allen fünf Prüfungen nach
   jedem Schritt ([`arbeitsweise.md`, «Ablauf eines Auftrags und die Prüfungen»](../arbeitsweise.md#tfx-dd2025c)) und dem Lasttest, wo Lesen oder
   Schreiben sich ändert.
5. Sicherheitskritische Stellen ([`arbeitsweise.md`, «Sicherheitskritische Stellen»](../arbeitsweise.md#tfx-4f13e81)) nur nach
   ausdrücklicher Bestätigung; sie sind in §7 markiert.

## 0. Kurz

### 0.1 Die drei Teile

| # | Teil | Was danach gilt |
| --- | --- | --- |
| A | **Ein Indexdienst für jeden Betrieb** | Nur der Indexdienst schreibt Suchdatenbanken. Kein Endpunkt baut oder ändert einen Index. SQLite fällt ganz weg: Tests, Entwicklung und Betrieb laufen nur mit PostgreSQL. In Tests läuft derselbe Indexdienst im Testprozess. |
| B | **Cloud-Endpunkt ohne geschlossenen Bestand** | Der Cloud-Container bekommt den Ordner mit den Notizen nicht mehr. Er hat nur: bei `read_write` seine Datenbank (nur lesen, darin auch die Metadaten), ein eigenes Eingangs-Repo (lesen und schreiben), ein Volume für seine Protokolle. Bestehende Abschnitte ändert der Cloud-Agent nur über einen Vorschlag, den ein Mensch im Editor übernimmt. |
| C | **Abschnittsverzeichnis für Server und Editor** | In der Datenbank des geschlossenen Trust Space steht ein Abschnittsverzeichnis aller Abschnitte, mit Zustand, Kanten, Begriffen und Text. Der Indexdienst schreibt es. Die Abläufe des Servers fragen es, statt alle Dateien zu lesen; der Editor fragt den Server seitenweise, statt beim Start jede Notiz zu laden. |

### 0.2 Entscheide

| # | Entscheid | Stand |
| --- | --- | --- |
| 1 | Cloud-Agent ändert bestehende Abschnitte nur über einen Vorschlag | entschieden 2026-11-19 |
| 2 | Eingangsbereich als eigenes git-Repo, von Anfang an | entschieden 2026-11-19 |
| 3 | Alles gemeinsam umsetzen, Doku danach ganz nachführen | entschieden 2026-11-19 |
| 4 | SQLite fällt ganz weg, beim Suchindex und bei der Anmeldung; Tests, Entwicklung und Betrieb nur mit PostgreSQL (§1.3). Ersetzt «SQLite bleibt für Tests, Entwicklung und eine Person allein» | entschieden 2026-11-20 |
| 5 | Metadaten als Tabelle in der Datenbank jedes Trust Space, vom Indexdienst geschrieben (§2.4) | Empfehlung, vom Nutzer angenommen; gebaut in Schritt 5 |
| 6 | Abschnittsverzeichnis in der Datenbank des geschlossenen Trust Space, nicht im Arbeitsspeicher (§3) | Empfehlung, vom Nutzer angenommen; gebaut in Schritt 6 |
| 7 | Die offenen Fragen in §6 | Empfehlungen, vom Nutzer angenommen; Frage 7 gebaut in Schritt 7, Frage 6 gilt für Schritt 10 |
| 8 | git ist die einzige Wahrheit; die Datenbank ist nur Zwischenspeicher und Schicht für die Grösse, mit festen Regeln (§8) | Ziel des Nutzers 2026-11-19; Regeln **Empfehlung**, zu bestätigen |
| 9 | Zwischenspeicher der Vektoren in eigenem Schema `cache`, damit er das Wegwerfen des Index überlebt (§9.3) | Idee des Nutzers 2026-11-19; **Empfehlung** |
| 10 | Text nur einmal in der Datenbank: zurückgestellt, [`further_dev/text-nur-einmal-in-der-datenbank.md`](../further_dev/text-nur-einmal-in-der-datenbank.md) | entschieden 2026-11-19 |
| 11 | Tabellen, Spalten und Fremdschlüssel nach §9; als SQL in §9.5 | **Empfehlung**, Grundlage für die weitere Diskussion |
| 12 | Zählung der Begriffe: Die Anzeige darf einige Sekunden alt sein und sagt das; ein Entscheid (Begriff entfernen, umbenennen, zusammenlegen) zählt im Moment des Entscheids genau. Ein Klick auf die Zahl zeigt die Stellen. Keine Notiz je Begriff, keine Grössenklassen (§9.4) | Ideen des Nutzers 2026-11-19; entschieden 2026-11-19 |
| 13 | Zugriff der Cloud einstellbar: `write_only` (nur schreiben, Voreinstellung) oder `read_write` (lesen und schreiben auf gefiltertem Bestand) (§2.10) | entschieden 2026-11-19 |
| 14 | Bei `read_write`: Text der zugelassenen Abschnitte in der Datenbank `cloud`, mit Absicherung 1 (zweite Prüfung beim Schreiben) und 2 (Abgleich jede Nacht), beide im Indexdienst (§2.11) | entschieden 2026-11-19 |
| 15 | Nur Verbindungen von innen nach aussen; eigener PostgreSQL-Server für die Datenbank `cloud` (§2.12) | entschieden 2026-11-19 |
| 16 | Getrennte Docker-Netze («DMZ zum Testen») schon jetzt im Compose (§2.12) | **Empfehlung**; der Nutzer stellt es zur Disposition, Verschieben ist möglich |
| 17 | Ohne PostgreSQL scheitern die Tests mit klarer Meldung; kein Ausweichen auf SQLite, kein stilles Überspringen. Für die Entwicklung startet `compose.dev.yaml` den PostgreSQL (§1.3) | entschieden 2026-11-20 |
| 18 | CI: Abbild `docker/postgres` in der GitHub Container Registry (GHCR); neu gebaut nur, wenn sich `docker/postgres` ändert (§1.3) | entschieden 2026-11-20 |
| 19 | Eine Person allein ohne Docker: entfällt. Der Modus «Einzelperson» (ADR 0016, ohne Identity Provider) bleibt (§1.3) | entschieden 2026-11-20 |
| 20 | Ohne Compose läuft der Indexdienst im Prozess des Servers (`TAFLUX_INDEXER=inprocess`): nur im geschlossensten Trust Space, nur mit dessen Datenbank; eine Sperre in PostgreSQL lässt einen Durchgang zugleich zu (§1.4) | entschieden 2026-11-20 |
| 21 | Die Prüfstufe des Dockerfiles läuft auf dem PostgreSQL-Abbild und startet PostgreSQL selbst; ein Abbild entsteht weiterhin nur nach bestandenen Tests und Leckversuchen (§1.4) | entschieden 2026-11-20 |
| 22 | Kanten zu nicht zugelassenen Abschnitten kommen nicht in die Datenbank `cloud`: Absicherung 1 prüft auch jede Kante vor dem Schreiben, Absicherung 2 gleicht auch die Kanten ab; dazu ein Test, der eine solche Kante erzwingt. Gebaut in Schritt 12 (§1.4, Befund 3) | entschieden 2026-11-20 |
| 23 | Die befreite Datei entfernt der Cloud-Endpunkt aus dem Eingangs-Repo, auf Aufruf des Servers des Editors (innen → aussen, eigene Route mit Token). Im geschlossenen Bereich führt nie jemand git im Eingangs-Repo aus; gelesen wird es nur mit `git fetch` in eine eigene Kopie (§2.5) | entschieden 2026-11-20 |
| 24 | Zählung ohne Aufruf nach innen: Der Cloud-Endpunkt schreibt jede Anfrage in sein Protokoll (aussen); der Indexdienst liest es von innen, zählt, schreibt die Kennungen ins Audit-Log innen und nur die Zahlen in die Datenbank `cloud`; der Cloud-Endpunkt wartet höchstens 2 s darauf, sonst ein fester Hinweis, abrufbar später mit `get_delivery_status`. `disclosure` (L0–L2) behält seine Bedeutung (§2.12) | entschieden 2026-11-20 (Vorschlag des Nutzers, ausgearbeitet) |
| 25 | Ändert Entscheid 23: Den Aufruf zum Löschen macht der **Indexdienst**, nicht der Server des Editors. Er sieht die Kennung der Datei im Commit des Haupt-Repos und ruft den Cloud-Endpunkt mit Token auf (innen → aussen). Grund: Der Editor hängt nur im Netz innen (Schritt 13); am Netz `dmz` wäre er für den Cloud-Container erreichbar, im Ein-Personen-Modus mit den Rechten der Person | entschieden 2026-11-20 |
| 26 | Der Server des Editors übernimmt jede neue Datei aus dem Eingangs-Repo **selbst** ins Haupt-Repo, weiter in Quarantäne. Befreien, Bestätigen, Verwerfen, Obergrenze, Verfall und Link mit Token laufen wie beim Nur-Schreib-Endpunkt. Folge: Auch eine verworfene Notiz steht in der git-Geschichte des Haupt-Repos | entschieden 2026-11-20 |
| 27 | Das Abschnittsverzeichnis (Teil C) liest **nur das Haupt-Repo**, nicht das Eingangs-Repo: Nach Entscheid 26 steht jede Datei aus der Cloud nach etwa 10 s ohnehin im Haupt-Repo. `catalog.repos` und `repo_id` bleiben, mit dem einzigen Wert `main`, für «ein Repo je Bundle» später. Der Indexdienst liest so nie, was die Cloud geschrieben hat, bevor es im Haupt-Repo steht | entschieden 2026-11-20 |
| 28 | Teil C wird **nach jedem Schritt** (6, 7, 10) zurückgeschrieben, jeweils nach allen fünf Prüfungen | entschieden 2026-11-20 |
| 29 | `proposal_for` bleibt `datei#sec-…` (so gebaut in Schritt 9; der Cloud-Endpunkt kennt bei `write_only` keine Bundles). §9.2 ist entsprechend zu lesen; das Abschnittsverzeichnis speichert den Wert, wie er in der Notiz steht | entschieden 2026-11-20 |
| 30 | Schritt 10 in fünf Stufen (§3.8); zurückgeschrieben wird **einmal**, am Ende von Schritt 10, nach allen Prüfungen. Ändert Entscheid 28 für Schritt 10. Gebaut von einem neuen Chat | entschieden 2026-11-21 |
| 31 | Die Listen des Editors kommen seitenweise vom Server, je 100 Zeilen; die nächsten zeigt ein Knopf «Weitere laden» (sichtbar neu). Die Gesamtzahl kommt vom Server | entschieden 2026-11-21 |
| 32 | Ist das Abschnittsverzeichnis nicht brauchbar (noch kein erster Durchgang, Datenbank weg), meldet `find_sections` einen Fehler; der Editor zeigt einen Hinweis und versucht es später wieder. Anders als die Abläufe des Servers in Schritt 7 liest das Werkzeug dann **nicht** alle Dateien | entschieden 2026-11-21 |
| 33 | Wortsuche über das Abschnittsverzeichnis mit ausdrücklicher ICU-Collation (`und-x-icu`) und NFC auf beiden Seiten; deutsche und französische Sonderzeichen müssen in jeder Schreibweise gefunden werden. Fehlende Einstufung und Verbindlichkeit zeigt der Editor wie der Server (`secret`, `informational`); «zuletzt bestätigt» ist das späteste Datum (Befunde §3.8) | entschieden 2026-11-21 |
| 34 | Was nicht in git committet ist, steht in keiner Liste des Editors (Regel §8); bisher zeigte `list_notes` auch Dateien, die nur auf der Platte lagen. Eine geöffnete Notiz liest der Server weiterhin von der Platte | entschieden 2026-11-21 |
| 35 | Kanten und Erwähnungen der offenen Notiz über ein neues Werkzeug `note_context` (nur für Menschen; nimmt Datei **oder** Abschnitts-Id, liefert die Notiz wie `read_note` und dazu, was andere Notizen über sie speichern), eine Anfrage je Öffnen; `read_note` bleibt unverändert | entschieden 2026-11-21 |
| 36 | Kantenziel wählen über `find_sections` mit eigener Suche (`target_words`), genau nach der bisherigen Regel `findTargets`: Titel des Abschnitts, Titel der Notiz, Ordnerpfad, Id; nicht der Text | entschieden 2026-11-21 |
| 37 | Ein Prüfdurchgang, der das Ende der geladenen Einträge erreicht, lädt die nächsten nach und geht weiter | entschieden 2026-11-21 |

## 1. Teil A: Ein Indexdienst für jeden Betrieb

### 1.1 Lage heute

- **Mit PostgreSQL** (Vorgabe im Compose): Der Indexdienst
  (`mcp-server/src/indexer/`) liest jeden Commit und schreibt die
  Datenbanken aller Trust Spaces. Die Endpunkte lesen nur (ADR 0007).
- **Mit SQLite** (Tests, Entwicklung, eine Person allein): Jeder Endpunkt
  baut seinen Index selbst, aus dem ganzen Ordner
  (`buildIndexFromBundle`, `mcp-server/src/tools/context.ts`). Er trägt
  seine eigenen Änderungen selbst ein (`reindexNote` in den Schreibwegen)
  und fragt seit ADR 0023 vor einer Suche git nach Commits anderer Prozesse
  (Punkte 9 bis 11). Ein Cloud-Endpunkt mit SQLite baut dazu einen
  Hilfsindex des geschlossenen Bereichs in seinem Speicher, für die
  Zählungen «zurückgehalten».

Ohne Ordner kann ein Cloud-Endpunkt mit SQLite seinen Index nicht mehr
bauen. Darum der Befund.

### 1.2 Die Möglichkeiten

| | (a) Cloud nur mit PostgreSQL | (b) Indexdienst auch für SQLite | **(c) SQLite ganz entfernen** (gewählt) |
| --- | --- | --- | --- |
| Tests, Entwicklung | wie heute, ausser Cloud-Endpunkt | Indexdienst läuft im Testprozess; Endpunkte öffnen den Index nur lesend | jeder Testlauf braucht PostgreSQL mit pg_search und pgvector |
| eine Person allein | nur mit Docker und PostgreSQL | mit oder ohne Docker | nur mit Docker und PostgreSQL |
| Wege, einen Index zu schreiben | zwei (Indexdienst; jeder Endpunkt selbst) | **einer** (Indexdienst) | einer |
| fällt weg | nichts | Selbstbau der Endpunkte, `reindexNote` in den Schreibwegen, Fragen an git und `ownCommit` (ADR 0023, Punkte 9–11), Hilfsindex im Cloud-Endpunkt | wie (b), dazu die SQLite-Umsetzung (`retrieval/src/sqlite-index.ts`, 967 Zeilen) und die doppelten Vertragstests |
| kommt dazu | eine Startsperre | SQLite im Indexdienst | PostgreSQL in jedem Testlauf, in der CI und bei jeder Entwicklung |
| Aufwand | klein | mittel | gross, vor allem die Tests (heute rund 1700, fast alle mit SQLite im Speicher) |

<a id="tfx-23ede69"></a>
### 1.3 Entscheid: (c) SQLite ganz entfernen

*Entschieden 2026-11-20 (Entscheid 4). Fassung 3 empfahl (b): SQLite
behalten, aber nur noch der Indexdienst schreibt.*

**Warum:**

- Solange es zwei Umsetzungen gibt, prüfen die meisten Tests eine, die im
  Betrieb nicht läuft. Die beiden unterscheiden sich gerade dort, wo es um
  Sicherheit geht: Leserechte (die Leserollen aus ADR 0022) gibt es nur in
  PostgreSQL. Die Suche ordnet die Treffer in PostgreSQL mit BM25
  (`pg_search`) und pgvector, in SQLite mit FTS5 und sqlite-vec.
- Ohne `TAFLUX_TEST_PG_URL` hat ein Testlauf bisher 138 Tests übersprungen
  (`TEST.md`, Abschnitt «Was ohne PostgreSQL übersprungen wird»), auch den
  zweiten Durchgang der Leckversuche. Die CI lief ganz ohne PostgreSQL.
- Teil C müsste sonst zweimal gebaut werden: mit `pg_trgm` in PostgreSQL,
  mit einer FTS5-Tabelle und `ATTACH` in SQLite.

**Was danach gilt:**

- Tests, Entwicklung und Betrieb laufen nur mit PostgreSQL aus dem Abbild
  `docker/postgres`.
- Fehlt PostgreSQL, scheitert der Test mit einer klaren Meldung. Kein
  Ausweichen auf SQLite, kein stilles Überspringen. Die heutige Vorgabe
  `TAFLUX_INDEX=sqlite` (`operations/search-index.ts`, Zeile 318) fällt weg.
- Die Anmeldung über OpenID Connect (OIDC, Anmeldung beim Identity Provider
  der Kundin) legt ihre Daten nur noch in PostgreSQL ab (`taflux_auth`). Die
  Datei `auth.sqlite` (`auth/oidc.ts`; `server.ts`, Zeile 240) fällt weg.
- Der Modus «Einzelperson» (ADR 0016: eine Person arbeitet ohne Identity
  Provider, sie steht in der Einstellung des Servers) bleibt. Er braucht
  keine Datenbank für die Anmeldung (`readSinglePerson`, `server.ts`), aber
  einen PostgreSQL für den Index, also Docker. Einen Weg ohne Docker gibt
  es nicht mehr.
- Für die Entwicklung startet `compose.dev.yaml` einen PostgreSQL aus dem
  Abbild, erreichbar nur unter `127.0.0.1:55432`. Er ersetzt den Befehl
  `docker run …` in `TEST.md`.
- In der CI baut ein eigener Lauf das Abbild nur, wenn sich `docker/postgres`
  ändert, und legt es in der GitHub Container Registry (GHCR, Speicher für
  Abbilder bei GitHub) ab. Die Testläufe laden es fertig herunter.

**Was dazu gebaut wird:**

1. **`compose.dev.yaml`**, und `TEST.md` darauf umstellen. Klein.
2. **Jeder Test bekommt seine eigene Datenbank**, als Kopie einer Vorlage
   (`CREATE DATABASE … TEMPLATE`), in der Erweiterungen und Tabellen schon
   angelegt sind. *Empfehlung:* eine Datenbank je Test, nicht ein Schema je
   Test, weil die Leserollen je Datenbank gelten (ADR 0022). Klein bis
   mittel.
3. **Der Indexdienst kann im Testprozess laufen.** Nach einem Commit läuft
   der Durchgang dann sofort und vollständig, bevor das Schreiben antwortet.
   So finden Tests eine Änderung gleich nach dem Schreiben, wie heute.
   Mittel. *Nachgeführt 2026-11-23 (ADR 0039):* Das Schreiben wartet nicht
   mehr auf den Durchgang; der nächste Lesevorgang wartet auf ihn. Tests
   finden ihre Änderung weiterhin beim nächsten Lesen.
4. **Weg damit:** `retrieval/src/sqlite-index.ts` (967 Zeilen), die
   SQLite-Fälle der Vertragstests, `auth.sqlite`, die Pakete `better-sqlite3`
   und sqlite-vec; dazu der Selbstbau der Endpunkte, `reindexNote` in den
   Schreibwegen, die Fragen an git vor einer Suche und `ownCommit`
   (ADR 0023, Punkte 9–11; ADR 0023 wird in diesen Punkten ersetzt) und der
   Hilfsindex im Cloud-Endpunkt. Gross, weil rund 1700 Tests (Zahl aus
   Fassung 3, nicht neu gezählt) heute SQLite im Arbeitsspeicher nutzen.
5. **CI mit PostgreSQL**, Abbild aus GHCR. Klein bis mittel.

**Gemessen am 2026-11-20** in der Arbeitsumgebung (2 Kerne, Abbild
`taflux-pg-test:amd64` aus `docker/postgres`: PostgreSQL 18.7, pgvector
0.8.7, `pg_search` 0.26.6, `pg_trgm` 1.6). Vorlage mit drei Erweiterungen,
zwei Tabellen und einem BM25-Index; je 30 Durchgänge, jeweils mit dem Start
von `psql`, also eher zu hoch:

| Vorgang | Dauer je Durchgang |
| --- | --- |
| Datenbank aus der Vorlage anlegen | 0,06–0,07 s |
| Datenbank löschen | 0,06 s |
| zum Vergleich: Schema mit Tabelle und BM25-Index anlegen | 0,03 s |

Bei 1700 Tests hintereinander sind das rund 3,5 Minuten für Anlegen und
Löschen; Vitest verteilt die Tests auf die Kerne, mit 2 Kernen etwa die
Hälfte. Wie viel der ganze Testlauf langsamer wird, zeigt erst der Umbau.

**Grösse insgesamt:** gross. Danach ist ADR 0023 in den Punkten 9 bis 11
überholt; der Prüfzyklus (Punkte 1 bis 7) bleibt.

### 1.4 Beim Bau von Teil A entschieden und gefunden (2026-11-20)

**Entscheid 20: Wo der Indexdienst ohne Compose läuft.** Der lokale Agent
über stdio und das Editor-Backend beim Entwickeln brauchen einen Index,
ohne dass ein Indexdienst-Container läuft. Entschieden: im Prozess des
Servers, mit derselben Klasse `Indexer` wie im Container
(`indexer/in-process.ts`, Verdrahtung in `indexer/wiring.ts`). Zwei
Gegenmittel:

- Der Server startet damit nur im geschlossensten Trust Space und bekommt
  nur dessen Datenbank. Grund: Der Prozess hat ein Schreibkonto. Dürfte er
  auch die Datenbank eines filternden Trust Space schreiben, könnte ein
  übernommener lokaler Prozess geheime Abschnitte dorthin schreiben, wo die
  Cloud liest. Mit einem filternden Trust Space gibt es nur den getrennten
  Container.
- Laufen Editor und lokaler Agent zugleich, hat jeder einen Indexdienst auf
  derselben Datenbank. Eine Sperre in PostgreSQL (Advisory Lock auf der
  Datenbank des geschlossensten Trust Space) lässt immer nur einen
  Durchgang zu, auch im Container.

Verworfen: immer der Dienst aus Compose. Er hätte für stdio einen Port auf
`127.0.0.1` gebraucht, den es heute nicht gibt, und beim Entwickeln einen
laufenden Container.

**Entscheid 21: Prüfung im Docker-Bau.** Die Stufe `verify` des
Dockerfiles lässt ein Abbild nur entstehen, wenn alle Tests und die
Leckversuche bestanden sind ([`arbeitsweise.md`, «Umgang mit Tests»](../arbeitsweise.md#tfx-277dd97)). Ohne SQLite
brauchen sie PostgreSQL. Entschieden: Die Stufe baut auf dem Abbild aus
`docker/postgres` auf (benannter Baukontext `pg`; Compose:
`additional_contexts: { pg: "service:postgres" }`), und
`docker/verify-with-pg.sh` startet PostgreSQL im selben Schritt wie die
Tests. Verworfen: die Tests aus dem Bau nehmen (bricht die Regel).

**Befunde beim Bau, und was jetzt gilt:**

1. *`backlinks` zeigte Kanten zu einem Abschnitt in Quarantäne.* Was
   passiert ist: Der Indexdienst speichert seit 2026-11-16 Kanten auch dann,
   wenn ein Ende nicht in der Datenbank liegt, und blendet sie beim Lesen
   aus. Geprüft wurde dabei nur das andere Ende. Fragte jemand mit der
   Kennung eines Abschnitts in Quarantäne nach `backlinks`, bekam er alle
   Kanten, die darauf zeigen. Wer es merkt: niemand im Alltag; gefunden,
   als `quarantine-fullindex.test.ts` von SQLite (das solche Kanten nie
   speicherte) auf den Indexdienst umzog. Was jetzt gilt: Eine Kante wird
   nur gelesen, wenn beide Enden in der Datenbank liegen
   (`postgres-index.ts`, `backlinks`, `outlinks`). Gebaut nach
   [`arbeitsweise.md`, «Nachfragen statt raten»](../arbeitsweise.md#tfx-937a6aa), Ausnahme «sichere Variante».
2. *«Neu einlesen» am Cloud-Endpunkt nannte die Grösse jedes Trust Space.*
   Was passiert ist: Hinter dem Indexdienst (seit 2026-11-16) gab
   `rebuild_index` an jedem Endpunkt die Zahl der Abschnitte aller Trust
   Spaces zurück, auch des geschlossenen, und die Zahl der Vektoren über
   alle. Wer es merkt: ein Mensch am Cloud-Endpunkt. Was jetzt gilt: Ein
   filternder Endpunkt erfährt nur die Zahl seines eigenen Trust Space.
3. *Die Datenbank `cloud` enthält Kanten zu Abschnitten, die sie nicht
   zulässt.* Was passiert ist: Aus demselben Grund wie in Befund 1
   speichert der Indexdienst in der Datenbank `cloud` auch Kanten, deren
   Ziel ein nicht zugelassener Abschnitt ist: dessen Kennung, Datei und die
   Art der Kante, kein Text. Gelesen wird so eine Kante nie (Befund 1).
   Wer es merkt: wer die Datenbank `cloud` direkt liest, etwa nach einem
   Einbruch. In der Demo «Ingenieurbüro» gibt es keine solche Kante
   (gemessen 2026-11-20); ein Test, der eine erzwingt, fehlt. Was jetzt
   gilt: unverändert bis Schritt 12. **Entschieden 2026-11-20
   (Entscheid 22):** in Schritt 12 beheben. Absicherung 1 prüft dann auch
   jede Kante vor dem Schreiben in die Datenbank `cloud`, Absicherung 2
   gleicht auch die Kanten ab, und ein Test erzwingt eine solche Kante.
4. *Der Indexdienst fragte git bei jeder Zählung und jedem `classify`.*
   Jetzt nimmt er die Regeln der Trust Spaces aus dem letzten Durchgang,
   also vom selben Commit wie die Zeilen in den Datenbanken.
5. *`compose.portal.yaml` hätte nicht gestartet.* Der Endpunkt, der nur
   schreibt, hatte `TAFLUX_INDEXER_URL` ohne `TAFLUX_INDEX=postgres`; der
   Server verweigerte damit schon vor diesem Umbau den Start. Jetzt braucht
   ein Endpunkt mit Profil `write-only` hinter dem Indexdienst keine
   Datenbank und bekommt keine Zugangsdaten einer Suchdatenbank.
6. *Die Anmeldung über OIDC braucht eine eigene Datenbank `taflux_auth`.*
   `docker/postgres/roles.sh` legt sie an, wenn `TAFLUX_PG_AUTH_PASSWORD`
   gesetzt ist; `compose.idp.yaml` und die Anleitungen 03 und 04 setzen es.
   Bestehende Datenbanken: `roles.sh` von Hand laufen lassen
   ([`betrieb-container.md`](../betrieb-container.md)).

## 2. Teil B: Cloud-Endpunkt ohne geschlossenen Bestand

### 2.1 Lage heute

**Was der Cloud-Endpunkt anbietet** (abgefragt mit `offers()`,
`tool-registry.ts`, Trust Space `cloud`):

| Wer | Werkzeuge |
| --- | --- |
| Agent | `search_knowledge`, `list_vocabulary`, `list_bundles`, `propose_vocabulary_term`, `write_section`, `create_section` |
| Mensch | dazu `get_delivery_status`, `list_deliveries`, `describe_vocabulary_term`, `import_note`, `rebuild_index`, `reset_knowledge`, `set_bundle_roles`, `get_accountability`, `add_vocabulary_term`, `remove_vocabulary_term` |

Werkzeuge, die eine Datei über ihren Pfad lesen (`read_note`, `list_notes`,
`read_section`, Prüfliste und andere), bietet er nicht an
(`worktree: true`, `tool-registry.ts`, Zeilen 107–114).

**Was der Cloud-Container auf der Platte hat:** den ganzen Ordner, lesend
und schreibend (`compose.yaml`, Dienst `taflux-cloud`), mit jeder Notiz,
jedem geheimen Abschnitt, der git-Geschichte in `.git` und dem Audit-Log in
`.taflux/audit`.

**Wozu er ihn braucht:**

1. **Schreiben:** `write_section` und `create_section` lesen die Datei,
   ändern sie und committen. In einer Datei können Abschnitte verschiedener
   Klassifizierung stehen.
2. **Metadaten:** `schema/vocabulary.md`, `schema/trust-spaces.md`,
   `schema/roles.md`, `schema/repo.md`, Manifeste (`.taflux.yaml`). Ohne
   Manifeste und Rollen weiss der Server nicht, welche Bundles eine Person
   lesen darf (`readableBundlesFor`).
3. **Protokolle:** Audit-Log und Ablehnungen in `.taflux/audit` (`audit.ts`,
   `AUDIT_DIR`).
4. **Suchindex mit SQLite:** siehe Teil A.

<a id="tfx-68df271"></a>
### 2.2 Was danach im Cloud-Container liegt

| Ort | Inhalt | Zugriff | wer füllt es |
| --- | --- | --- | --- |
| Datenbank des Trust Space `cloud` (PostgreSQL `taflux_cloud`) | zugelassene Abschnitte, Kanten, Metadaten (§2.4) | nur lesen | Indexdienst |
| `/inbox` | Eingangs-Repo des Trust Space `cloud` | lesen und schreiben | Cloud-Endpunkt |
| `/state` | eigene Protokolle | lesen und schreiben | Cloud-Endpunkt |

Nicht mehr eingehängt: `/bundle`.

Das gilt für `read_write`. Bei `write_only` (Voreinstellung, §2.10) fällt auch
die Datenbank weg: Im Container liegen nur `/inbox` und `/state`.

<a id="tfx-9ebd009"></a>
### 2.3 Werkzeuge am Cloud-Endpunkt

Die Tabelle gilt für `read_write`. Bei `write_only` (Voreinstellung) bleiben
nur die schreibenden Werkzeuge und die eigenen Auslieferungen (§2.10).

| Werkzeug | künftig | Grund |
| --- | --- | --- |
| `search_knowledge` | bleibt | liest die eigene Datenbank |
| `list_vocabulary`, `propose_vocabulary_term` | bleiben | lesen das Vokabular aus der Datenbank; `propose_vocabulary_term` schreibt nichts (`operations/vocabulary.ts`, Zeile 57) |
| `list_bundles` | bleibt | liest die Manifeste aus der Datenbank; der Agent braucht die Namen, um ein Ziel-Bundle vorzuschlagen |
| `create_section` | ändert sich | schreibt nur noch eine neue Datei ins Eingangs-Repo (§2.5) |
| `write_section` | entfällt | ersetzt durch `propose_change` |
| `propose_change` | neu | Vorschlag zu einem bestehenden Abschnitt (§2.6) |
| `get_delivery_status`, `list_deliveries` | bleiben | eigene Auslieferungen, aus `/state` und dem Speicher des Prozesses |
| Werkzeuge zur Verwaltung | entfallen | stattdessen ein Link zum Editor in der Beschreibung des Endpunkts und in jeder Ablehnung (`editorBaseUrl`, `http.ts`, Zeile 65) |

Die Regel kommt an die eine Stelle, die über Werkzeuge entscheidet
(`offers()` in `tool-registry.ts`): In einem filternden Trust Space keine
Werkzeuge, die bestehende Dateien ändern, und keine Werkzeuge zur
Verwaltung. **Sicherheitskritisch** ([`arbeitsweise.md`, «Sicherheitskritische Stellen»](../arbeitsweise.md#tfx-4f13e81)).

<a id="tfx-4e06a1b"></a>
### 2.4 Metadaten: als Tabelle in der Datenbank des Trust Space

*Befund aus Fassung 1:* Der Cloud-Endpunkt braucht mehr Metadaten als
Vokabular und Trust Spaces, nämlich auch Manifeste und Rollen, sonst kann er
die lesbaren Bundles einer Person nicht bestimmen. Fassung 1 schlug eine
Kopie in einen eigenen Ordner vor.

**Empfehlung jetzt: eine Tabelle `meta_files` (Pfad, Inhalt) in der
Datenbank jedes Trust Space,** geschrieben vom Indexdienst in derselben
Transaktion wie die Abschnitte.

- **Ein Weg nach aussen statt zwei:** Der Cloud-Container bekommt alles
  Gelesene aus seiner Datenbank. Kein zusätzliches Volume, keine
  zusätzliche Kopie.
- **Immer zusammenpassend:** Metadaten und Abschnitte stammen aus demselben
  Commit. Bei einer Kopie in einen Ordner könnte der Leserkreis eines
  Bundles schon neu sein, die Abschnitte noch alt, oder umgekehrt.
- **Kaum Umbau im Server:** Eine Umsetzung von `FileSystemPort`, die nur
  liest und aus `meta_files` liest, ersetzt im Cloud-Endpunkt das
  Dateisystem für diese Pfade. `loadVocabulary`, `loadBundleMap`,
  `loadTrustSpaces` und die Rollen laufen unverändert.
- **Rechte:** Die Leserollen lesen `meta_files` wie `docs` (ADR 0022,
  `READER_RIGHTS_SQL`; Liste dort ergänzen).

**Was in `meta_files` steht, nach fester Liste:**

| Pfad | wozu |
| --- | --- |
| `schema/vocabulary.md` | Begriffe prüfen und vorschlagen |
| `schema/trust-spaces.md` | die eigenen Grenzen |
| `schema/roles.md` | Gruppen → lesbare Bundles |
| `*/.taflux.yaml` (Manifeste) | Bundle-ID, Pfad, Leserkreis, Rollen |
| `schema/repo.md`, **neu erzeugt** mit nur `quarantine_expiry_days` und `quarantine_quota_per_client` | Grenze je Agent, Verfall |

Nicht darin: der Rest von `schema/repo.md` (zum Beispiel `admins`),
Notizen, Audit-Log, `.git`. **Test:** Nach einem Durchgang stehen in
`meta_files` genau die Pfade der Liste. Gegenprobe: Eine Notiz unter
`schema/` und das Feld `admins` kommen nicht hinein.

Datei- und Ordnernamen gelten nach dem Bedrohungsmodell nicht als Leck
(Meilenstein-5-Entwurf §2). Die Manifeste nennen Bundles und Gruppen, keine
Inhalte.

<a id="tfx-8e619be"></a>
### 2.5 Das Eingangs-Repo

- **Ein eigenes git-Repo je filternden Trust Space,** heute eines:
  `inbox-cloud`. Grund: Zum Committen braucht ein Server den Ordner `.git`,
  und darin steckt die Geschichte aller Dateien des Repos. Ein Bundle im
  Haupt-Repo würde den Cloud-Container nicht vom geschlossenen Bestand
  trennen.
- **Was darin steht:** nur Dateien, die der Cloud-Endpunkt angelegt hat;
  jede neue Notiz und jeder Vorschlag eine eigene Datei. Jeder Abschnitt
  steht in Quarantäne, mit dem Agenten als Absender (`quarantine.by`), wie
  heute beim Nur-Schreib-Endpunkt (b2). Grenze je Agent
  (`quarantine_quota_per_client`) und Verfall (`quarantine_expiry_days`,
  `taflux-expire-quarantine`) gelten auch hier. Die Grenze zählt der
  Cloud-Endpunkt in seinem Eingangs-Repo selbst; das Repo ist durch die
  Grenze klein.
- **Ziel:** `target_bundle` bleibt eine Angabe des Agenten
  (`proposed_location`). Entscheiden tut ein Mensch.
- **Wer es sonst liest:** der Indexdienst (für das Abschnittsverzeichnis, Teil C) und
  der Server des Editors (zum Befreien und Übernehmen). Beide hängen es
  zusätzlich zum Haupt-Repo ein.
- **Das Eingangs-Repo nicht direkt mit git bearbeiten.** Was dort liegt,
  hat die Cloud geschrieben, also eine Seite, der wir weniger trauen. Auch
  der Ordner `.git` könnte bei einem Einbruch verändert sein. Bestimmte
  Einstellungen in `.git/config` lassen git beim Lesen Befehle ausführen
  (zum Beispiel `core.fsmonitor` bei `git status`). Darum holen Indexdienst
  und Server des Editors die Commits mit `git fetch` in eine eigene Kopie im
  geschlossenen Bereich und arbeiten nur dort. *Beim Bau zu belegen:* dass
  `git fetch` aus einem fremden Repo keine Einstellungen dieses Repos
  ausführt (Git-Dokumentation, Abschnitt «SECURITY» in `git help git`),
  und ein Test mit einem präparierten `.git/config`.
- **Befreien** im Editor: Die Notiz kommt ins Haupt-Repo, in das gewählte
  Bundle, und verschwindet aus dem Eingangs-Repo. Zwei Commits in zwei
  Repos:
  1. Commit im Haupt-Repo: Notiz anlegen, mit Kennung der Datei im
     Eingangs-Repo in der Meldung.
  2. Commit im Eingangs-Repo: Datei entfernen, mit dem Commit aus Schritt 1
     in der Meldung.

  *Entschieden 2026-11-20 (Entscheid 23):* Schritt 2 macht nicht der
  Server des Editors, sondern der Cloud-Endpunkt. Der Server des Editors
  ruft ihn dafür auf (Richtung innen → aussen, §2.12), über eine eigene
  Route mit Token; der Cloud-Endpunkt löscht die Datei und committet in
  seinem eigenen Repo. Grund: Sonst müsste der Server des Editors git im
  Eingangs-Repo ausführen (Commit oder `git push`), und dort laufen
  Einstellungen und Hooks, die die Cloud schreiben kann. Das widersprach
  dem Punkt oben («nicht direkt mit git bearbeiten»).

  *Geändert 2026-11-20 (Entscheide 25 und 26):* Den Aufruf macht der
  Indexdienst, und Schritt 1 macht der Server des Editors von selbst, mit
  der Notiz weiter in Quarantäne (§2.13).

  Scheitert Schritt 2, steht die Notiz in beiden. Beim nächsten Durchgang
  findet der Indexdienst die Kennung im Haupt-Repo und meldet es; der Editor
  holt Schritt 2 nach. Schritt 1 wird nie doppelt gemacht. Das ist die
  kleinste Form des Verschiebens über Repos aus
  [`entwurf/datenbank-und-skalierung.md`](datenbank-und-skalierung.md) §8.
- **Suche:** Inhalt in Quarantäne kommt in keinen Suchindex, wie heute.

### 2.6 Vorschläge zu bestehenden Abschnitten

- **Werkzeug `propose_change`:** Abschnitt (`bnd_…:sec-…`), neuer Text,
  Grund, und der Fingerabdruck des Texts, den der Agent im Suchtreffer
  gesehen hat (wie `base_fingerprint`, ADR 0019).
- **Ablage:** eine Datei im Eingangs-Repo mit `proposal_for: bnd_…:sec-…`
  im Kopf, in Quarantäne wie in §2.5.
- **Im Editor:** In der Prüfliste steht der Vorschlag beim Abschnitt.
  Vorschlag und heutiger Text nebeneinander, dazu «Übernehmen» und
  «Verwerfen». Das ist die kleine Form; der Merge in drei Spalten
  (Meilenstein 5, Schritt 6) ersetzt sie später.
- **Übernehmen** schreibt den Text in den Abschnitt im Haupt-Repo, mit der
  Prüfung «inzwischen geändert» (ADR 0019), und entfernt danach die Datei im
  Eingangs-Repo (zwei Commits wie in §2.5).
- **Danach** ist der Abschnitt unbestätigt, wie nach jeder Änderung, und
  verlässt die Cloud, bis ihn jemand bestätigt.

Was der Cloud-Agent verliert: Er ändert bestehende Abschnitte nicht mehr
direkt. Was er schon heute nicht konnte: einen geänderten Abschnitt in der
Cloud halten. Nach `write_section` war der Abschnitt unbestätigt und aus der
Cloud verschwunden, bis ein Mensch bestätigte. Der Mensch schaut künftig vor
der Änderung hin statt danach.

<a id="tfx-1482647"></a>
### 2.7 Eigene Protokolle

Audit-Log und Ablehnungen des Cloud-Endpunkts kommen in ein eigenes Volume
(`/state`). Der Server des Editors liest sie dort, wenn ein Mensch sie
ansieht; das zentrale Audit (Meilenstein 5, Schritt 7) sammelt sie später.

<a id="tfx-ccf96e4"></a>
### 2.8 Start nur ohne geschlossenen Bestand

Ein Server in einem filternden Trust Space startet nicht,

- wenn er einen Ordner mit Haupt-Repo bekommt (erkennbar an einem Manifest
  eines Bundles oder an `schema/`), oder
- wenn er in seinem Eingangs-Repo eine Datei findet, die nicht von einem
  Cloud-Endpunkt stammt (kein `quarantine.by`).

Eine falsche Einstellung im Compose verhindert so den Start, statt still den
geschlossenen Bestand in den Container zu holen. **Sicherheitskritisch.**

### 2.9 Tests, die das Ziel beweisen

- Ein Cloud-Endpunkt mit nur Datenbank, `/inbox` und `/state` beantwortet
  jedes seiner Werkzeuge.
- Leckversuch (`test:leak`): Der Cloud-Endpunkt hat keinen Pfad, über den er
  eine Datei des Haupt-Repos öffnen könnte.
- `meta_files` enthält genau die Liste (§2.4).
- `propose_change`, «Übernehmen», «Verwerfen», mit «inzwischen geändert».
- Befreien über zwei Repos, auch wenn Schritt 2 scheitert.
- Start verweigert (§2.8), beide Fälle.
- `write_only`: Container ohne Datenbank beantwortet `create_section` und
  `propose_change`; jedes lesende Werkzeug fehlt in der Liste der Werkzeuge.
- `read_write`: Absicherung 1 und 2 (§2.11) mit einem absichtlich falschen
  Filter.
- Eingangs-Repo mit präpariertem `.git/config` (§2.5): nichts wird
  ausgeführt.

### 2.10 Zugriff der Cloud einstellbar: `write_only` und `read_write`

*Entschieden 2026-11-19 (Entscheid 13).* Die zwei Möglichkeiten heissen
wie die Werte des Felds `cloud_access` in `schema/trust-spaces.md` (unten).
Bis 2026-11-20 hiessen sie «Variante A» und «Variante B»; umbenannt, weil
«B» auch Teil B dieses Entwurfs bezeichnet.

| | `write_only`: nur schreiben (**Voreinstellung**) | `read_write`: lesen und schreiben |
| --- | --- | --- |
| Im Container | `/inbox`, `/state`, Anmeldedaten | dazu die Datenbank `cloud` (nur lesen) |
| Werkzeuge | `create_section`, `propose_change`, `get_delivery_status`, `list_deliveries` | dazu `search_knowledge`, `list_vocabulary`, `propose_vocabulary_term`, `list_bundles` (§2.3) |
| Bei einem Einbruch sichtbar | nur was Cloud-Agenten selbst geschrieben haben | dazu alle zugelassenen Abschnitte |

**Beispiel `write_only`:** Anna sagt ihrem Agenten in der Cloud: «Halte fest:
Die Firma X zahlt neu nach 60 Tagen.» Der Agent ruft `create_section` auf.
Die Notiz landet im Eingangs-Repo, in Quarantäne. Anna bekommt eine
Quittung mit einem Link zum Editor. Ein Mensch im geschlossenen Bereich
prüft und übernimmt.

**Was `write_only` nicht kann:**

- Nicht suchen, keine Doppel erkennen. Steht «Firma X zahlt nach 60 Tagen»
  schon im Bestand, sieht das erst der Mensch beim Übernehmen.
- Keine Begriffe prüfen. Der Agent kennt das Vokabular nicht; Typ und Tags
  prüft der Mensch beim Übernehmen. Das Vokabular gehört nicht in die Cloud,
  weil Begriffe selbst etwas verraten können (ein Tag «Lohnband»).
- `propose_change` nur mit einer ID, die Anna kennt (etwa aus einem Link im
  Editor). Ob es die ID gibt, prüft der Mensch.

**Grundlage, die es schon gibt:** das Profil `write_only`
(`knowledge-store/src/policy.ts`, Zeilen 62 und 226–228). Es sperrt jedes
lesende Werkzeug und jede Änderung an Bestehendem. Heute läuft der
Cloud-Endpunkt mit `TAFLUX_PROFILE: read-write` (`compose.yaml`,
Zeile 168).

**Wo die Einstellung steht** (zwei Stellen, die zusammenpassen müssen):

1. In `schema/trust-spaces.md`, je Trust Space: `cloud_access: write_only`
   oder `read_write`; fehlt das Feld, gilt `write_only`. In git, unter dem
   Vier-Augen-Prinzip. Der Indexdienst schreibt die Datenbank `cloud` nur
   bei `read_write`; beim Wechsel auf `write_only` leert er sie.
2. Am Container `TAFLUX_PROFILE`. Der Cloud-Endpunkt startet nicht, wenn
   bei `write_only` eine Datenbank angegeben ist, wenn bei `read_write` die
   Datenbank fehlt, oder wenn das Profil nicht zu `trust-spaces.md` passt.
   Bei `write_only` kennt er `trust-spaces.md` nicht; dort prüft der
   Indexdienst und schreibt nichts, was der Container lesen könnte. Die
   Prüfung im Container beschränkt sich auf «keine Datenbank angegeben».

**Sicherheitskritisch** ([`arbeitsweise.md`, «Sicherheitskritische Stellen»](../arbeitsweise.md#tfx-4f13e81)): Zulassung
(`trust-spaces.md`), Werkzeuge, Startsperre.

<a id="tfx-191c58d"></a>
### 2.11 `read_write`: Absicherungen

*Entschieden 2026-11-19 (Entscheid 14).* Bei `read_write` steht der Text der
zugelassenen Abschnitte in der Datenbank `cloud`. Ohne Text kann der
Cloud-Agent nichts lesen; ohne Verbindung in den geschlossenen Bereich
gibt es keine andere Quelle.

**Drei Arten von Leck, an einem Beispiel.** Der Trust Space `cloud` lässt
nur «öffentlich» und «intern» zu, und nur mit bestätigter Stufe.
Abschnitt B, «Lohnband Senior: 120 000–140 000», ist vertraulich.

| Art | Beispiel | Gegenmittel |
| --- | --- | --- |
| L1: Fehler im Filter beim Schreiben | ein Fehler im Code lässt B in die Datenbank `cloud` | Absicherung 1 und 2 |
| L2: falsche Einstufung durch einen Menschen | jemand stuft B als «intern» ein und bestätigt | keine Technik; Vier-Augen-Prinzip bei der Einstufung. Absicherung 2 entfernt B in der Nacht nach der Korrektur |
| L3: falsche Person beim Lesen | Abschnitt C steht zu Recht in der Cloud, aber nur Team Verkauf darf das Bundle lesen; ein Fehler in einer Abfrage zeigt C Petra | Pflichtangabe der lesbaren Bundles (ADR 0009), Stolperdraht-Test (ADR 0022), `test:leak`; später RLS (`further_dev/rls.md`) |

Ohne Text in der Datenbank wäre L1 nicht behoben: Titel, Wörter der Suche
und Vektor von B stünden trotzdem dort, und aus dem Vektor lässt sich Text
teilweise zurückgewinnen (§9.3).

**Absicherung 1: zweite Prüfung beim Schreiben.** Unmittelbar bevor eine
Zeile in die Datenbank `cloud` geht, prüft eine zweite, getrennt
geschriebene Funktion nur: Stufe bestätigt? Stufe zugelassen? Bundle im
Trust Space? Wenn nein: nicht schreiben, Meldung im Betriebsprotokoll. Ein
Fehler müsste in beiden Funktionen zugleich stecken. Die zweite Funktion
ruft `spaceAdmits` (`knowledge-store/src/trust-spaces.ts`, Zeile 171)
bewusst **nicht** auf.

**Absicherung 2: Abgleich jede Nacht.** Der Indexdienst (im geschlossenen
Bereich) vergleicht jede Zeile der Datenbank `cloud` mit der Datei in git
und mit Absicherung 1. Unzulässige Zeilen löscht er und meldet sie. Der
Cloud-Container ist daran nicht beteiligt und sieht git nie.

**Restrisiko, festzuhalten im ADR:** L2, bis die Einstufung korrigiert ist;
L1 höchstens einen Tag, und nur wenn beide Prüfungen denselben Fehler
haben.

<a id="tfx-9a4acd9"></a>
### 2.12 Verbindungen nur von innen nach aussen

*Entschieden 2026-11-19 (Entscheid 15).* Ziel: Den Cloud-Endpunkt samt
seiner Datenbank später in eine DMZ (eigenes Netz zwischen Internet und
geschlossenem Bereich) stellen zu können, ohne Umbau.

**Heute widerspricht dem zweierlei:**

1. Die Datenbanken `taflux_cloud` und `taflux_closed` liegen auf demselben
   PostgreSQL-Server (`compose.yaml`, Zeilen 93, 180, 293). Die Leserolle
   `taflux_cloud` hat keine Rechte auf `taflux_closed`; ein Fehler in
   PostgreSQL selbst, der mehr Rechte gibt, öffnete aber beides.
2. Der Cloud-Container ruft den Indexdienst auf (`compose.yaml`, ab
   Zeile 170, «Weg zum Indexdienst»): Er meldet Commits und fragt nach der
   Zahl der zurückgehaltenen Abschnitte.

**Danach:**

- **Eigener PostgreSQL-Server für die Datenbank `cloud`** (nur bei
  `read_write`). Ohne Sicherung: Der Inhalt ist abgeleitet; der Indexdienst
  baut ihn neu.
- **Der Indexdienst schreibt von innen in die Datenbank `cloud`.**
- **Der Cloud-Container ruft niemanden im geschlossenen Bereich auf.**
  Neue Commits im Eingangs-Repo findet der Indexdienst durch Nachschauen
  (§6, Frage 8). *Zurückgehaltene Abschnitte, entschieden 2026-11-20
  (Entscheid 24, Vorschlag des Nutzers, ausgearbeitet):*
  1. Der Cloud-Endpunkt beantwortet die Suche und schreibt die Anfrage in
     sein eigenes Protokoll (aussen; heute im Ordner der Protokolle, ab
     Schritt 11 in `/state`).
  2. Der Indexdienst liest dieses Protokoll von innen (Vorgabe alle
     0,5 s), zählt in der geschlossenen Datenbank, schreibt die Kennungen
     ins Audit-Log innen und **nur die Zahlen** in die Tabelle
     `delivery_omissions` der Datenbank `cloud`.
  3. Der Cloud-Endpunkt wartet höchstens 2 s auf diese Zeile in seiner
     eigenen Datenbank. Ist sie da, sieht das Modell wie bisher, was
     `disclosure` (L0–L2) erlaubt. Sonst gilt «nicht geprüft», mit dem
     Hinweis, dass `get_delivery_status` die Zahl später zeigt.
  Verworfen: das Audit-Log aus der Cloud lesen (es liegt innen und nennt
  Kennungen); gar nicht mehr zählen; eine Ausnahme für diesen Aufruf.
  Folge: `/classify` am Cloud-Endpunkt antwortet immer mit der
  geschlossensten Stufe; ein Gate fragt dafür den lokalen Endpunkt.
- **Das Eingangs-Repo** holt der Indexdienst mit `git fetch` (§2.5).

**Getrennte Docker-Netze zum Testen (Entscheid 16, Empfehlung, kann
verschoben werden):**

| Netz | darin | Eigenschaft |
| --- | --- | --- |
| `inside` | Server des Editors, lokaler Endpunkt, Indexdienst, PostgreSQL geschlossen | `internal: true`: kein Weg ins Internet |
| `dmz` | Cloud-Endpunkt, PostgreSQL `cloud`, Proxy nach aussen | |

- Der Indexdienst hängt an beiden Netzen. Seine HTTP-Schnittstelle hört nur
  auf der Adresse im Netz `inside` (heute `TAFLUX_INDEXER_HOST: 0.0.0.0`,
  das hörte auch im Netz `dmz`).
- Das Eingangs-Repo liegt auf einem Volume, das der Cloud-Endpunkt schreibt
  und der Indexdienst nur lesend einhängt; gelesen wird mit `git fetch`
  (§2.5). In einer echten DMZ auf getrennten Rechnern holt der Indexdienst
  es über SSH von innen.
- Ein Prüfskript beweist die Trennung: Aus dem Cloud-Container scheitern
  Verbindungen zum PostgreSQL geschlossen, zum Indexdienst und zum Server
  des Editors.

**Was es kostet:** ein Dienst und ein Volume mehr (PostgreSQL `cloud`), zwei
Netze statt einem, eine Adresse für den Indexdienst, ein Prüfskript. Das ist
klein, weil der Indexdienst ohnehin schon von innen in die Datenbank `cloud`
schreibt. Was nicht dazugehört: Firewall und getrennte Rechner für den
echten Betrieb; das ist Sache des Betriebs und wird in
[`betrieb-container.md`](../betrieb-container.md) beschrieben.

**Empfehlung:** jetzt bauen, als Schritt 13 gleich nach Schritt 11 (§7). Ohne die getrennten
Netze lässt sich «der Cloud-Container erreicht nichts im Innern» nicht
prüfen; mit ihnen beweist es ein Test.

### 2.13 Beim Bau von Teil B entschieden und gefunden (2026-11-20)

**Schritt 5 (`meta_files`), gebaut.** Die Tabelle steht in jeder
Datenbank; der Indexdienst schreibt sie in derselben Transaktion wie die
Abschnitte, bei jeder Änderung an `schema/` oder an einem Manifest und
einmal in eine Datenbank, die noch keine hat. Die Liste steht in
`indexer/meta-files.ts`. Die Leserollen lesen sie (`READER_RIGHTS_SQL`).
`MetaFileSystem` liest nur aus dieser Tabelle; Vokabular, Bundles, Rollen
und Trust Spaces ergeben damit dasselbe wie aus dem Ordner (Test).
*Noch nicht:* Der Cloud-Endpunkt liest seine Metadaten weiter aus dem
Ordner. Er bekommt `MetaFileSystem` in Schritt 11, wenn er den Ordner
verliert; vorher hätte er zwei Quellen für dieselben Angaben.

**Schritt 12 (Absicherungen), gebaut vor Schritt 8.** Er hängt nicht vom
Eingangs-Repo ab und schliesst Befund 3 aus §1.4 (Entscheid 22).

- *Absicherung 1* (`indexer/cloud-guard.ts`): Jede Zeile für die Datenbank
  eines filternden Trust Space geht vorher durch eine zweite, getrennt
  geschriebene Prüfung, ohne `spaceAdmits`. Eine abgewiesene Zeile wird
  nicht geschrieben und steht im Betriebsprotokoll. Kanten, deren eines
  Ende die Datenbank nicht hält, werden in derselben Transaktion
  gelöscht.
- *Abweichung vom Entwurf:* Die Prüfung «Bundle im Trust Space?» gibt es
  nicht, weil ein Trust Space keine Bundles nennt, nur eine höchste Stufe.
  An ihrer Stelle prüft Absicherung 1 die zweite Regel jedes filternden
  Trust Space: Ein Mensch hat den Text bestätigt (`trust_admits_cloud`).
- *Kanten kommen zurück:* Lässt die Cloud einen Abschnitt neu zu, werden
  die Kanten aller Notizen neu berechnet, damit auch Kanten aus
  unveränderten Notizen wieder auf ihn zeigen. Das liest jede Notiz; mit
  dem Abschnittsverzeichnis aus Teil C nur noch die Notizen, die auf ihn zeigen.
- *Absicherung 2* (`Indexer.reconcile`): Jede Nacht, Vorgabe 03:30
  (`TAFLUX_INDEXER_RECONCILE_AT`), vergleicht der Indexdienst jede Zeile
  jeder filternden Datenbank mit der Datei in git, beim Commit, aus dem
  die Datenbank gefüllt ist. Massgebend ist der Zustand aus der Datei,
  geprüft mit Absicherung 1. Unzulässige Zeilen löscht er samt Kanten und
  schreibt sie ins Betriebsprotokoll.
- *Tests* (`cloud-guards.test.ts`): eine erzwungene Kante zu einem
  geheimen Abschnitt, auch aus einer unveränderten Notiz; ein absichtlich
  kaputter erster Filter; eine Zeile, die an beiden Filtern vorbei in die
  Datenbank geschrieben wurde.

**Entscheid 23** (Wer entfernt die befreite Datei aus dem Eingangs-Repo):
siehe §2.5.

**Schritt 8 (Eingangs-Repo), gebaut nach Entscheiden 25 und 26.**

- *Cloud-Endpunkt* (`inbox/inbox-repo.ts`, `TAFLUX_INBOX_DIR`):
  `create_section` schreibt jede neue Notiz in Quarantäne ins Eingangs-Repo
  (`git init` beim ersten Start), Absender ist der Name des Trust Space.
  Eine wartende Notiz wird nicht ergänzt (`inbox_note_exists`).
  Metadaten liest er aus dem Haupt-Repo (ab Schritt 11 aus `meta_files`)
  und schreibt sie nie. Nur am Agenten-Endpunkt eines filternden Trust
  Space, sonst startet er nicht.
- *Route* `POST /inbox/remove` (nur mit `TAFLUX_INBOX_TOKEN`, sonst kein
  Start): löscht die Datei und committet mit
  `Taflux-Main-Commit: <commit>`. Nur die übernommene Fassung (Prüfung
  der Blob-Kennung); eine fehlende Datei ist «absent», kein Fehler.
- *Server des Editors* (`inbox/takeover.ts`, `TAFLUX_INBOX_SOURCES`,
  `TAFLUX_INBOX_COPY_DIR`): holt alle 10 s mit `git fetch` (file://) in
  eine eigene leere Kopie und liest nur dort. Er glaubt dem Zustand der
  Datei nichts: neue Kennungen der Abschnitte, Absender = Name des
  Eingangs, Ankunft jetzt, unbestätigt, `human_only`. Übernommen werden nur
  Text, Titel, Typ (wenn im Vokabular), Stufe, Token und vorgeschlagener
  Ort. Nur Dateien in einem Eingangs-Ordner; jeder Abschnitt muss in
  Quarantäne sein; über der Obergrenze wartet die Datei. Der Commit trägt
  `Taflux-Inbox: <name>:<pfad> <blob>`.
- *Indexdienst* (`inbox/remover.ts`, `TAFLUX_INBOX_REMOVE_<NAME>`,
  `TAFLUX_INBOX_TOKEN_<NAME>`): findet diese Commits und ruft die Route.
  Er wertet nur den Statuscode aus, liest keine Antwort, gibt nach 5 s auf
  und fragt in der nächsten Runde wieder.
- *Belegt* (`inbox-repo.test.ts`): `git fetch` aus einem Eingangs-Repo mit
  `core.fsmonitor`, `uploadpack.packObjectsHook` und Hooks führt nichts
  aus. Gegenprobe: Ein `git status` im Eingangs-Repo führte das Skript aus,
  und der Test schlug an.
- *Compose:* Volumes `inbox-cloud` (Cloud schreibt, Editor nur lesend) und
  `inbox-copy`. Neuer Schlüssel `TAFLUX_INBOX_TOKEN` in `.env`.
- *Noch nicht:* Der Indexdienst liest das Eingangs-Repo erst mit Teil C.
  (`write_section` am Cloud-Endpunkt ist mit Schritt 11 weggefallen.)

**Schritt 9 (`propose_change`), gebaut.**

- *Cloud-Endpunkt:* `propose_change` (Abschnitt als `file` und
  `section_id`, neuer Text, gesehener Text `base_body`, Grund) schreibt
  eine eigene Notiz ins Eingangs-Repo: der neue Text als einziger
  Abschnitt, in Quarantäne. Im Kopf stehen `proposal_for`
  (`datei#sec-…`), `proposal_base` (sha256 des gesehenen Texts, nicht der
  Text selbst) und `proposal_reason` (eine Zeile, höchstens 500 Zeichen).
  Ohne Eingangs-Repo lehnt das Werkzeug ab.
- *Übernahme:* wie jede Notiz des Eingangs (Schritt 8); die drei Werte
  bleiben nur, wenn sie wohlgeformt sind, sonst wird die Notiz nicht
  übernommen.
- *Editor:* Der Vorschlag steht unter **Quarantäne**, nicht in der
  Prüfliste wie im Entwurf: Dort landet er ohnehin, und die Ansicht hat
  schon «Verwerfen». Heutiger Text und Vorschlag nebeneinander, beide als
  reiner Text; «Übernehmen» (`apply_proposal`, nur ein Mensch, Rolle
  maintainer auf beiden Notizen) statt «Freigeben». Den heutigen Text
  sieht nur, wer die Ziel-Notiz lesen darf.
- *Prüfung «inzwischen geändert»* (ADR 0019): Weicht der heutige Text vom
  gesehenen ab, ist «Übernehmen» gesperrt und der Server lehnt mit
  `section_changed` ab.
- *Tests:* `inbox-repo.test.ts` (Vorschlag, Übernehmen, geänderter
  Abschnitt, kein Übernehmen durch einen Agenten),
  `quarantine-panel.test.tsx` (Ansicht).
- `write_section` ist am Cloud-Endpunkt seit Schritt 11 weg.

**Schritt 11 (Cloud-Endpunkt ohne Ordner), gebaut.**

- *Werkzeuge* (`policy.ts`, `offer`; Liste in `tool-registry.ts`,
  Feld `in_filtering`): In einem filternden oder ungeklärten Trust Space
  gilt eine Erlaubnisliste. Ein Werkzeug ohne Eintrag wird dort nicht
  angeboten, auch ein künftiges. Mit `write_only`: `create_section`,
  `propose_change`. Mit `read_write` dazu `search_knowledge`,
  `list_vocabulary`, `list_bundles`, `propose_vocabulary_term`. Für
  Menschen dazu `get_delivery_status` und `list_deliveries` (nur
  `read_write`, siehe unten). `write_section` und alle Werkzeuge zur
  Verwaltung entfallen dort; `propose_change` gibt es nur dort. Fälle in
  `policy-cases/offer.json`.
- *`cloud_access`* in `schema/trust-spaces.md` (`cloudAccessOf`): fehlt
  das Feld oder ist es unleserlich, gilt `write_only`. Der Indexdienst
  schreibt dann nichts in die Datenbank des Trust Space und leert sie
  (Abschnitte, Kanten, `meta_files`) beim Wechsel.
- *Ohne Ordner* (`inbox/cloud-endpoint.ts`): erkannt an
  `TAFLUX_INBOX_DIR`. Er braucht `TAFLUX_STATE_DIR` (Protokolle,
  Zählanfragen). Metadaten liest er bei `read_write` aus `meta_files`
  (höchstens 5 s alt), bei `write_only` gar keine. Sein Trust Space gilt
  ohne Lesen als filternd.
- *Startsperre* (§2.8, §2.10), vor dem Öffnen des Ports, zusammen mit
  den Fehlermeldungen: `TAFLUX_BUNDLE_ROOT` gesetzt; Eingangs- oder
  Zustandsordner mit `schema/` oder einem Manifest; eine Notiz im
  Eingangs-Repo mit einem Abschnitt ausserhalb der Quarantäne;
  `write_only` mit `TAFLUX_PG_URL`; `read_write` ohne; `read_write`,
  während die Datenbank nicht `cloud_access: read_write` sagt (oder noch
  leer ist).
- *`/classify`* ohne Ordner: Antwort 503, der Cloud-Endpunkt kennt nicht
  einmal den Namen des geschlossensten Trust Space. Ein Gate fragt den
  lokalen Endpunkt; ein gescheiterter Aufruf heisst «geschlossenster
  Trust Space» (Betriebshandbuch §4a).
- *Compose:* `taflux-cloud` ohne `/bundle`, mit Volume `cloud-state`
  (`/state`); der Indexdienst hängt es nur lesend ein und liest dort die
  Zählanfragen. Voreinstellung `write-only`; `read-write` über
  `TAFLUX_CLOUD_PROFILE` und `TAFLUX_CLOUD_PG_URL` in `.env`.
- *Tests:* `cloud-folderless.test.ts` (Startsperren, Werkzeuge beider
  Arten, Lesen aus der Datenbank, kein Weg ins Haupt-Repo),
  `cloud-guards.test.ts` (Wechsel auf `write_only` leert die Datenbank;
  Gegenprobe ohne die Regel schlägt an). `cloud-guards`, `inbox-repo`
  und `cloud-folderless` laufen auch in `test:leak`.
- *Abweichung:* `get_delivery_status` und `list_deliveries` gibt es bei
  `write_only` nicht, anders als in §2.10. Ohne Suche entstehen keine
  Auslieferungen, und das Profil `write_only` sperrt jedes lesende
  Werkzeug; eine Ausnahme dafür hätte die Regel aufgeweicht, ohne etwas
  zu zeigen.
- *Demo «Ingenieurbüro»:* `cloud_access: read_write`, damit sie die Suche
  in der Cloud weiter zeigt. Die Tests mit einem Trust Space `cloud`
  setzen es ebenso.
- *Beim Testen gefunden:* Der Leser der Metadaten (`DbMetaFileSystem`)
  hatte keinen Fehler-Empfänger an seinen Verbindungen. Schliesst der
  Server eine ruhende Verbindung (Neustart von `postgres-cloud`), hätte
  Node den ganzen Cloud-Endpunkt beendet. Behoben wie in
  `postgres-index.ts`.
- *Nicht ausprobiert:* der Stack mit den Abbildern (Mac).

**Entscheid 24 (Zählung über das Protokoll), gebaut.** Ablauf siehe
§2.12.

- *Cloud-Endpunkt* (`indexer/deferred-counts.ts`, `DeferredCountService`):
  Ein filternder Trust Space bekommt diesen Dienst statt eines Wegs zum
  Indexdienst. Er hängt eine Zeile an `.taflux/audit/count-requests.jsonl`
  und schaut alle 0,5 s in `delivery_omissions` seiner eigenen Datenbank,
  höchstens 2 s lang. Die Zeile nennt Lieferung, Art, Trust Space,
  Anfrage und die Treffer der Lieferung, nie eine zurückgehaltene
  Kennung.
- *Startsperre:* Mit `TAFLUX_INDEXER_URL` oder `TAFLUX_INDEXER=inprocess`
  startet der Endpunkt eines filternden Trust Space nicht. In
  `compose.yaml` hat `taflux-cloud` diese Angaben nicht mehr und hängt
  nicht mehr vom Indexdienst ab.
- *Indexdienst* (`CountAnswerer` in `bin/indexer.ts`): liest je Trust
  Space die Datei aus `TAFLUX_COUNT_REQUESTS_<NAME>` ab der zuletzt
  gelesenen Stelle (höchstens 1 MB je Runde), prüft jede Zeile auf Form
  und Grösse, zählt und schreibt nur die Zahl.
- *Nicht mehr am Cloud-Endpunkt:* «neu einlesen» (`rebuild_index`) wird
  abgewiesen, ohne einen Trust Space oder eine Zahl zu nennen.
  `/classify` antwortet immer mit der geschlossensten Stufe und
  `fail_closed: true`; ein Gate fragt den lokalen Endpunkt.
- *Nachholen:* `get_delivery_status` zeigt eine Zahl, die erst nach der
  Lieferung kam.
- *Tests:* `index-backend.test.ts` (Startsperre, Weg über das
  Protokoll), `m4b-classify.test.ts` (Cloud-Endpunkt antwortet
  geschlossen), `m4b-trust-spaces.test.ts` (`rebuild_index` abgewiesen);
  die Lieferungen und Leckversuche laufen über den neuen Weg.
- Seit Schritt 11 liegt die Datei in `/state` des Cloud-Endpunkts.

**Schritt 13 (Netze und eigener PostgreSQL), gebaut in `compose.yaml`.**

- *Netze:* Das Netz «inside» heisst weiter `taflux`, damit die
  Ergänzungsdateien (`compose.idp.yaml`, `compose.portal.yaml`, die IdP)
  passen. Neu ist `dmz`, ebenfalls ohne Weg nach draussen. Darin:
  `taflux-cloud`, `postgres-cloud`, `gateway-cloud`.
- *Indexdienst:* an beiden Netzen; hört nur auf einer festen Adresse innen
  (`TAFLUX_INDEXER_INSIDE_IP`, Vorgabe `172.30.10.10` in
  `TAFLUX_INSIDE_SUBNET`, Vorgabe `172.30.10.0/24`). Eine feste Adresse,
  weil ein Name in einem Container mit zwei Netzen nicht eindeutig ist.
- *Ebenfalls an beiden Netzen:* die Modell-Brücke (der Cloud-Endpunkt
  braucht die Vektoren seiner Anfragen) und mit Anmeldung der IdP (der
  Cloud-Endpunkt prüft die Tokens). Beide reichen nur ihre eigenen
  Anfragen weiter. Das steht nicht im Entwurf; ohne sie sucht und
  anmeldet der Cloud-Endpunkt nicht.
- *PostgreSQL:* `postgres-cloud` ist dasselbe Abbild, ohne Sicherung und
  ohne WAL-Archiv. `TAFLUX_PG_DATABASES` sagt `init-spaces.sh` und
  `roles.sh`, welche Datenbanken ein Server hält (Vorgabe beide, wie
  bisher). Rollen gibt es nur für diese.
- *Prüfskript:* `docker/check-separation.sh` (Aufruf in
  `betrieb-container.md` §3).
- *Ausprobiert hier* mit dem PostgreSQL-Abbild statt der taflux-Abbilder:
  Aus `dmz` sind der geschlossene PostgreSQL, der Indexdienst (Name und
  feste Adresse) und ein Dienst innen nicht erreichbar, `postgres-cloud`
  schon; von innen umgekehrt. Die Rollen lesen bzw. schreiben wie
  vorgesehen; `roles.sh` ist wiederholbar. *Nicht ausprobiert:* der ganze
  Stack mit den taflux-Abbildern und das Prüfskript selbst; das geht nur
  auf dem Mac.
- *Bestehende Installation:* Die alte `taflux_cloud` im Dienst `postgres`
  wird nicht mehr geschrieben und kann gelöscht werden
  (`betrieb-container.md` §7).
- *Noch nicht:* Das Eingangs-Repo auf einem eigenen Volume (Schritt 8) und
  der Cloud-Endpunkt ohne den Ordner `/bundle` (Schritt 11). Bis dahin hat
  er die vollen Dateien auf der Platte, wie bisher.

## 3. Teil C: Abschnittsverzeichnis für Server und Editor

### 3.1 Lage heute

**Abläufe des Servers, die bei jedem Aufruf alle Dateien lesen**
(`listFiles(".")` in `mcp-server/src`):

| Ablauf | Datei | wozu |
| --- | --- | --- |
| Verweis → Datei | `operations/search-index.ts` (`sectionLocator`) | in welcher Datei liegt `bnd_…:sec-…`? |
| Prüfliste | `operations/review-queue.ts` | alle offenen Abschnitte |
| Quarantäne zählen | `operations/create-section.ts` (`enumerateQuarantined`), `operations/quarantine-list.ts` | Grenze je Agent, bei jedem neuen Abschnitt eines Agenten |
| Begriffe | `operations/vocabulary.ts` (3 Stellen) | Verwendung zählen; umbenennen, zusammenlegen |
| Verschieben | `operations/inbox.ts` | Verweise auf die Notiz umschreiben |
| Ablösen | `operations/supersede-note.ts` | alle vergebenen IDs |
| Widersprüche | `operations/contradictions.ts` | offene Widersprüche |
| Prüfzyklus | `operations/runs.ts` | überfällige Abschnitte |
| Zustand | `operations/section-state.ts` | Widersprüche zu einem Abschnitt auflösen |
| Übersicht Bundles | `operations/bundles.ts` | Notizen je Bundle |
| Zurücksetzen | `operations/reset-knowledge.ts` | alles löschen |
| Bundles laden, Schreibprüfung | `bundle-registry.ts`, `operations/write-path.ts` | nur Dateinamen, ohne Inhalt (billig) |

Gemessen: `list_notes` 0,5 Sekunden bei 300 Notizen
([`entwurf/datenbank-und-skalierung.md`](datenbank-und-skalierung.md) §3); bei 250 000 Notizen Minuten.

**Der Editor lädt beim Start jede Notiz** (`editor/src/lib/corpus.ts`,
`loadCorpus`: `list_notes`, dann `read_note` je Notiz) und rechnet alles im
Browser: Ergebnisliste und Suche (Wörter in Titel, Text und ID, dazu Filter
nach Achsen; `editor/src/lib/query.ts`), Ordnerbaum, Notizen ohne Bundle,
Kanten zu einem Abschnitt in beide Richtungen, Erwähnungen, Widersprüche,
Vorrang-Angaben (`edgeBriefs`, `incomingMentions`,
`contradictedSectionIds`, `precedenceBriefs`), Zeilen der Prüfliste. Der
Kommentar in `corpus.ts` sagt selbst: gut für eine Person, nicht für einen
Bestand in der Grösse von Meilenstein 5.

**Was der Suchindex nicht hat:** Abschnitte in Quarantäne (sie kommen in
keinen Index, `operations/search-index.ts`, Zeilen 442–447), Prüfintervall,
Datum der Bestätigung, Grund der Wiedereröffnung, verwendete Begriffe,
Reihenfolge der Abschnitte, Kopf der Notiz.

### 3.2 Empfehlung: Abschnittsverzeichnis in der Datenbank des geschlossenen Trust Space

Fassung 1 schlug vor, das Abschnittsverzeichnis zuerst im Arbeitsspeicher jedes
Servers zu führen. Mit dem Editor ändert sich das: Er braucht für Suche und
Listen den **Text** aller Abschnitte. Im Arbeitsspeicher wären das bei
250 000 Notizen mit je 6 Abschnitten von rund 1 KB etwa 1,5 GB je Server.

**Empfehlung:** Das Abschnittsverzeichnis sind Tabellen in der Datenbank des
geschlossenen Trust Space, geschrieben vom Indexdienst beim selben Durchgang
wie der Suchindex (Teil A).

- **Nur im geschlossenen Trust Space.** Der Cloud-Endpunkt braucht kein
  Abschnittsverzeichnis; seine Grenze je Agent zählt er im kleinen Eingangs-Repo
  (§2.5).
- **Getrennt vom Suchindex** (`docs`), weil es auch enthält, was nicht
  gesucht werden darf: Abschnitte in Quarantäne, aus dem Haupt-Repo (b2)
  und aus dem Eingangs-Repo. Die Suche liest `docs`, die Listen lesen das
  Abschnittsverzeichnis. Der Text steht damit zweimal in der geschlossenen Datenbank;
  das ist der Preis für die klare Trennung. Den Text nur einmal abzulegen
  ist zurückgestellt ([`further_dev/text-nur-einmal-in-der-datenbank.md`](../further_dev/text-nur-einmal-in-der-datenbank.md)).
- **Leserkreise wie bei der Suche:** Jede Abfrage an das Abschnittsverzeichnis nimmt
  die lesbaren Bundles der Person als Pflichtangabe (ADR 0009). Der
  Stolperdraht-Test (ADR 0022) prüft auch diese Abfragen.

Das ist nicht «Notizen aus der Datenbank lesen» in der alten Form: Eine
Notiz öffnen, ändern und speichern geht weiter über die Datei. Aus der
Datenbank kommen Listen, Zählungen, Suche und Zuordnungen.

### 3.3 Was im Abschnittsverzeichnis steht

Tabellen, Spalten und Fremdschlüssel: §9.2. Kurz:

- je Notiz: Repo, Pfad, Bundle, Titel, Kennung des Inhalts in git (blob),
  Commit;
- je Abschnitt: ID (zugleich die Nachschlagetabelle «Abschnitt → Datei»),
  Reihenfolge, Ebene, Titel, Text, Zustand, was aus Kopf und Text folgt,
  Quarantäne, Wiedereröffnung, Prüfintervall, letzte Bestätigung,
  `last_change`;
- je Kante und Verweis: Quelle, Ziel, Art, Zustand;
- je Begriff: wo er verwendet wird.

Nicht gespeichert wird, was von der Uhrzeit abhängt («Prüfung fällig»); das
rechnet die Abfrage ([`entwurf/datenbank-und-skalierung.md`](datenbank-und-skalierung.md) §5).

**Wortsuche im Editor:** Der Editor sucht heute Wörter als Teil des Texts
(«Bahn» findet «Bahnreisen»). Dafür bekommt das Abschnittsverzeichnis einen Index über
Buchstabenfolgen (trigram) mit der Erweiterung `pg_trgm`. Geprüft am
2026-11-20: `pg_trgm` 1.6 ist im Abbild `docker/postgres` enthalten und
lässt sich anlegen.

<a id="tfx-f3ec6f1"></a>
### 3.4 Was die Abläufe des Servers danach tun

Wo ein Ablauf den **genau aktuellen** Stand braucht (eindeutige IDs,
Begriff umbenennen, Verweise umschreiben), fragt er das Abschnittsverzeichnis und liest
dazu die Dateien, die sich seit dem Merker geändert haben
(`git diff --name-status <Merker> HEAD`). Beides zusammen ist exakt, auch
wenn der Indexdienst den neuesten Commit noch nicht gelesen hat. `git grep`
bleibt die Rückfallebene, wenn das Abschnittsverzeichnis nicht erreichbar ist (§10).

| Ablauf | fragt das Abschnittsverzeichnis | öffnet danach |
| --- | --- | --- |
| Verweis → Datei | Abschnitt-ID → Datei; nicht gefunden: Dateien seit dem Merker, dann `git grep` | nichts |
| Prüfliste | offene Abschnitte, seitenweise | nichts |
| Quarantäne zählen, auflisten | Abschnitte mit Absender | nichts |
| Begriffe zählen (`list_vocabulary`, bei **jedem** Aufruf; der Editor ruft es an fünf Stellen auf, nur zwei zeigen die Zahl, §9.4) | Verwendung aus `term_usage` | nichts |
| Begriff entfernen (nur erlaubt, wenn nicht verwendet) | Stellen mit dem Begriff, dazu die Dateien seit dem Merker | nichts |
| Begriff umbenennen, zusammenlegen | Dateien mit dem Begriff | nur diese |
| Verschieben | Dateien mit Verweisen auf die Notiz | nur diese |
| Ablösen | vergebene IDs, dazu die Dateien seit dem Merker | nur diese |
| Widersprüche, Prüfzyklus, Zustand | Abschnitte mit dem gesuchten Zustand | nur Dateien, die geändert werden |
| Übersicht Bundles | Notizen je Bundle | nichts |
| `list_notes` | seitenweise | nichts |
| Zurücksetzen | unverändert | alle (selten, nur admin) |

<a id="tfx-da39d2f"></a>
### 3.5 Was der Editor danach tut

- **Kein Laden beim Start.** Der Editor fragt den Server, wenn er etwas
  anzeigt.
- **Neues Werkzeug für die Ergebnisliste** (Arbeitstitel `find_sections`,
  nur für Menschen): Wörter, Filter nach Achsen und Ordner, wie die
  Abfragesprache des Editors (`query.ts`), dazu Seite und Seitengrösse. Es
  liefert je Treffer die Zeile der Liste samt Markierungen und
  Vorrang-Angaben (heute im Browser gerechnet: `precedenceBriefs`,
  `contradictedSectionIds`). Die Zahl der Kanten in nicht lesbare Bundles
  kommt mit, wie heute `precedence_hidden`.
- **Ordnerbaum, Notizen ohne Bundle, Prüfliste:** je eine Abfrage an den
  Server, seitenweise.
- **Notiz öffnen:** `read_note` wie heute. Kanten in beide Richtungen und
  Erwähnungen zu dieser Notiz liefert der Server dazu (heute `edgeBriefs`,
  `incomingMentions` über alle Notizen im Browser).
- **Nach dem eigenen Speichern:** Das Schreiben antwortet mit dem Commit.
  Der Editor zeigt die gespeicherte Notiz sofort aus der Antwort (wie heute
  `reloadNote`). Für Listen gibt er den Commit mit; der Server wartet höchstens
  einige Sekunden, bis der Indexdienst diesen Commit gelesen hat (Merker
  `indexed_commit`, Schnittstelle `/status` des Indexdienstes,
  `indexer/service.ts`, Zeile 175), und antwortet dann. So sieht eine Person
  ihre eigene Änderung in jeder Liste, ohne dass das Schreiben warten muss.
- **Umbau in Stufen:** Der Editor bekommt eine Schicht, die die heutigen
  Funktionen von `corpus.ts` über den Server beantwortet. Die Panels bleiben,
  wie sie sind, bis eine Funktion nach der anderen umgestellt ist; die
  e2e-Tests laufen nach jeder Stufe.

<a id="tfx-3aff65d"></a>
### 3.6 Messen

Lasttest (`test:load`) vor und nach dem Umbau, mit dem heutigen kleinen
Bestand und mit einem künstlichen von 20 000 Notizen; dazu die Zeit bis zur
ersten Anzeige im Editor. Erwartung: Prüfliste, Quarantäne-Zählung,
`list_notes` und erste Anzeige im Editor hängen danach nicht mehr von der
Zahl der Notizen ab.

### 3.7 Beim Bau von Teil C entschieden und gefunden (2026-11-20)

Entscheide 27 bis 29 (Tabelle oben): nur das Haupt-Repo im Abschnittsverzeichnis,
zurückschreiben nach jedem Schritt, `proposal_for` als `datei#sec-…`.

**Schritt 6 (Abschnittsverzeichnis), gebaut.**

- *Schema* (`retrieval/src/catalog.ts`, `CATALOG_SCHEMA_SQL`): wie §9.5,
  Schema `catalog` mit `repos`, `notes`, `sections`, `links`,
  `section_terms`, Wortsuche über `pg_trgm`. Nur in der Datenbank des
  geschlossensten Trust Space; in `repos` nur `main` (Entscheid 27).
  `term_usage` kommt mit Schritt 7 (Tabelle §7).
- *Schreiben* (`indexer/indexer.ts`, `catalogPass`; Zeilen aus
  `indexer/catalog-rows.ts`): im selben Durchgang wie der Suchindex, aber
  in eigener Transaktion mit eigenem Merker
  (`catalog.repos.indexed_commit`). Scheitert das Abschnittsverzeichnis, bleibt der
  Suchindex geschrieben; der nächste Durchgang holt nach. Eine Änderung an
  `schema/` oder einem Manifest liest alles neu (die Bundles können sich
  verschoben haben).
- *Kanten:* gespeicherte Kanten als `edge`, Verweise im Text als
  `reference`. Die Kanten aus der Gliederung (Eltern, Kinder, Geschwister)
  stehen nicht drin; sie folgen aus den Überschriften und zeigt niemand
  absichtlich.
- *Begriffe:* Typ der Notiz und Tags (ohne Abschnitt), Typ jedes
  Abschnitts, Art jeder gespeicherten Kante.
- *Regel 3* (§8): Nach jedem Durchgang, der nicht alles gelesen hat, und
  beim ersten Durchgang des Prozesses vergleicht der Indexdienst
  `git ls-tree` mit `catalog.notes.blob` und liest jede abweichende Datei
  neu; Notizen, die es in git nicht mehr gibt, löscht er.
- *Doppelte Abschnitt-ID:* Die erste bleibt, das Betriebsprotokoll nennt
  das Doppel, der Durchgang läuft weiter.
- *Lesen:* jede Abfrage verlangt die lesbaren Bundles (leer heisst: nichts).
  Der Stolperdraht-Test zählt die Tabellen des Abschnittsverzeichnisses jetzt mit;
  ohne Filter ist nur `blobs` erlaubt (für Regel 3, nur im Indexdienst).
  Gegenprobe: Ein Filter entfernt, und der Test schlug an.
- *Rechte:* Die Leserolle der Datenbank liest die fünf Tabellen, beim
  Anlegen gesetzt (`CATALOG_READER_RIGHTS_SQL`); schreiben kann sie nicht.
- *Beim Bau gefunden:* Die Aufrufe von git hatten die Vorgabe von Node,
  höchstens 1 MB Ausgabe. `git ls-tree` eines grossen Bestands ist mehr;
  jetzt 512 MB.
- *Tests:* `retrieval/test/catalog.test.ts` (Rechte, Bundle-Filter,
  Quarantäne, «wer zeigt hierher», Wortsuche, Löschen mit allen Zeilen),
  `mcp-server/test/catalog-pass.test.ts` (Quarantäne drin, nur in der
  geschlossenen Datenbank, Stück für Stück gleich wie neu aufgebaut,
  Regel 3 mit Gegenprobe, Doppel).
- *Noch nicht:* Kein Ablauf liest das Abschnittsverzeichnis; das ist Schritt 7.
  Geschrieben wird Zeile für Zeile; bei einem grossen Bestand ist der erste
  Durchgang darum langsam. Messen mit Schritt 7 (§3.6), dann bündeln.

**Schritt 7, erster Teil (Abläufe auf das Abschnittsverzeichnis), gebaut 2026-11-21.**

- *Grundsatz* (`mcp-server/src/directory.ts`): Das Abschnittsverzeichnis sagt,
  *welche* Dateien ein Ablauf lesen muss; gelesen und entschieden wird an
  der Datei (§8, Regel 4). Dazu kommen immer die Dateien, die sich seit dem
  Merker des Abschnittsverzeichnisses geändert haben (`git diff <Merker> HEAD`), und
  ohne die seither gelöschten. So ist das Ergebnis genau, auch wenn der
  Indexdienst den neuesten Commit noch nicht gelesen hat. Ist das
  Abschnittsverzeichnis nicht brauchbar (keine Datenbank, kein Merker, Merker in git
  unbekannt), liest der Ablauf wie bisher alle Dateien: nie falsch,
  höchstens langsam.
- *Umgestellt:* Quarantäne-Liste und Zählung je Absender (Obergrenze, auch
  bei der Übernahme aus dem Eingangs-Repo); Prüfliste; Zählung der Begriffe
  (`list_vocabulary`, «Begriff entfernen nur bei 0»).
- *Prüfliste:* braucht zwei Spalten mehr als §9.5, `has_proposals` und
  `origin` (entschieden vom Nutzer 2026-11-21). Neue Fassung der Zeilen
  (`CATALOG_LAYOUT` 2): Ein Abschnittsverzeichnis aus Schritt 6 wird beim ersten
  Durchgang ganz neu gelesen.
- *Begriffe, Abweichung von §9.4:* gezählt **genau** aus
  `catalog.section_terms` und den seit dem Merker geänderten Dateien, nicht
  aus einer Tabelle `term_usage` mit Stand. Genau ist hier billig, und eine
  Zahl mit Stand braucht es dann nicht. Die Begriffe im Abschnittsverzeichnis folgen
  genau der bisherigen Zählung in den Dateien; ein Test hält beide auf der
  Demo gleich, auch wenn das Abschnittsverzeichnis hinterherhinkt.
- *Noch nicht umgestellt im ersten Teil:* siehe zweiter Teil unten.
- *Messung* (`test:load`, 2 Kerne, 2026-11-21; «vorher» ist der Stand
  nach Schritt 6, in einer Kopie gemessen; p50, ein bzw. acht gleichzeitige
  Aufrufe):

  | Aufruf | Bestand | vorher | nachher |
  | --- | --- | --- | --- |
  | `list_review_queue` ×1 | klein (Demo) | 118 ms | 98 ms |
  | `list_review_queue` ×8 | klein | 734 ms | 557 ms |
  | `list_review_queue` ×1 | gross (+300 Notizen) | 964 ms | 97 ms |
  | `list_review_queue` ×8 | gross | 7077 ms | 572 ms |
  | `list_notes` ×1 | gross | 667 ms | 1021 ms |
  | Schreiben, acht Notizen | gross | 35,3 s | 35,9 s |

  Die Prüfliste hängt danach nicht mehr von der Grösse des Bestands ab.
  `list_notes` ist nicht umgestellt; der Unterschied dort ist Streuung
  zwischen zwei Läufen. Schreiben ist unverändert langsam beim grossen
  Bestand; das liegt nicht am Abschnittsverzeichnis (todo.md).
- *Tests:* `test/directory.test.ts` (nur genannte Dateien werden
  geöffnet; genau trotz Commit von Hand; ohne Abschnittsverzeichnis wie bisher;
  Prüfliste gleich wie über alle Dateien; Zählung gleich wie über alle
  Dateien). Gegenprobe: Ohne die seit dem Merker geänderten Dateien schlug
  der Test an.

**Schritt 7, zweiter Teil, gebaut 2026-11-21.**

- *Umgestellt* (Grundsatz wie im ersten Teil: das Abschnittsverzeichnis nennt die
  Dateien, dazu die seit dem Merker geänderten; ohne Abschnittsverzeichnis alle):
  - Begriff umbenennen und zusammenlegen: nur die Notizen, die den Begriff
    verwenden (`catalog.section_terms`). Eine abgeleitete Art von Kante
    zählt das Abschnittsverzeichnis nicht (wie die Zählung); dafür liest der Ablauf
    weiter alle Dateien.
  - Verschieben aus dem Eingang (Verweise nachführen), Widersprüche
    auflisten, Vorschläge beim Bestätigen erledigen: nur die Notizen, die
    auf einen der Abschnitte zeigen (`catalog.links`).
  - Ablösen (`supersede_note`): die schon vergebenen Abschnitts-Ids aus dem
    Abschnittsverzeichnis, dazu die der geänderten Dateien. Nur Ids, nie ein Titel.
  - Neue Abfragen im Abschnittsverzeichnis: `pathsWithTerm`, `pathsLinkingTo`,
    `sectionIds`; jede gibt nur Pfade oder Ids zurück
    und steht mit Begründung in der Liste des Stolperdraht-Tests.
  - Tiefe Abläufe finden das Abschnittsverzeichnis über ihr Dateisystem
    (`registerDirectory`, `filesToRead`), damit nicht jeder Aufrufer es
    weiterreichen muss.
- *`term_usage` für filternde Trust Spaces* (§6 Frage 7, §9.4): Der
  Indexdienst schreibt die Tabelle in die Datenbank jedes filternden Trust
  Space, in derselben Transaktion wie die Abschnitte. Gezählt wird jeder
  Begriff eines zugelassenen Abschnitts, dazu Typ und Tags der Notiz, wenn
  mindestens einer ihrer Abschnitte zugelassen ist; eine Notiz, die der
  Trust Space gar nicht sieht, zählt nie. Bei jedem Commit nur die
  geänderten Notizen: ihr Anteil beim Merker wird abgezogen, der neue
  dazugezählt. Bei einem vollen Durchgang (Änderung an `schema/`, an einem
  Manifest) wird alles neu gezählt, ebenso einmal in einer Datenbank ohne
  Zahlen. Die Leserolle darf `term_usage` lesen. Der Cloud-Endpunkt bei
  `read_write` zeigt diese Zahlen in `list_vocabulary`; bei `write_only`
  liest er keine Datenbank und zeigt weiter 0.
- *Bewusst nicht umgestellt:*
  - Übersicht der Bundles: liest keine Notiz, nur die Liste der Dateinamen
    und die Manifeste. Da gibt es nichts zu sparen.
  - Prüfzyklus (`run_review_cycle`): läuft im Hintergrund und braucht fast
    jede bestätigte Notiz. Umstellen hiesse, die Regel «fällig» im
    Abschnittsverzeichnis nachzubauen; dafür ist der Gewinn zu klein (todo.md).
  - `list_notes` seitenweise: braucht einen Titel je Datei, den das
    Abschnittsverzeichnis heute anders bildet, und ändert die Schnittstelle des
    Werkzeugs. Eigener Schritt, wenn eine Messung es verlangt (todo.md).
- *Tests:* `test/directory.test.ts` (Umbenennen und Zusammenlegen ergeben
  mit und ohne Abschnittsverzeichnis dieselben Stellen, für jeden Begriff der Demo;
  jede Notiz, die auf einen Abschnitt zeigt, wird gelesen; die Ids sind
  dieselben wie über alle Dateien; alles auch nach einem Commit von Hand).
  `test/cloud-folderless.test.ts` (Zählung nur über das Zugelassene; folgt
  jedem Commit; gleich wie volle Zählung; eine gelöschte Notiz wird
  abgezogen). Gegenproben: Abfrage ohne Treffer, Ids der geänderten
  Dateien weggelassen, Abziehen weggelassen, Filter weggelassen — jedes
  Mal schlug ein Test an.

<a id="tfx-7e36fe2"></a>
### 3.8 Schritt 10: vorbereitet und gebaut 2026-11-21

Entscheide 30 bis 32 (Tabelle oben). Für das Warten auf den eigenen Commit
gilt §6 Frage 6: höchstens 5 Sekunden, danach die Antwort mit dem Stand,
den der Server hat, und dem Hinweis, dass er noch nicht nachgeführt ist.

**Die fünf Stufen.** Nach jeder Stufe laufen alle Prüfungen samt e2e;
zurückgeschrieben wird erst nach Stufe 5 (Entscheid 30).

1. **Werkzeug `find_sections`** am Server, nur für Menschen: Wörter,
   Filter nach Achsen und Ordner, Ansicht (`all`, `current`, `review`,
   `quarantine`), Seite zu 100 Zeilen, Gesamtzahl. Je Zeile die Angaben
   von `Row` (`editor/src/lib/corpus.ts`), dazu die Markierungen
   `contradicted` und `exception` und die Vorrang-Angaben
   (`precedenceBriefs`), mit der Zahl der Kanten in nicht lesbare Bundles
   wie heute `precedence_hidden`. Nur über Bundles, die die Person lesen
   darf (Pflichtangabe, wie jede Abfrage des Abschnittsverzeichnisses). Ohne
   brauchbares Abschnittsverzeichnis: Fehler (Entscheid 32). Mit einem Commit als
   Angabe wartet es nach §6 Frage 6.
2. **Ergebnisliste und Prüfliste** im Editor über `find_sections`, mit
   dem Knopf «Weitere laden» (Entscheid 31). Die übrigen Teile lesen noch
   die geladenen Notizen.
3. **Ordnerbaum, Notizen ohne Bundle, Zahlen** (`folderTree`,
   `unaddressedNotes`, `totalNotes`): je eine Abfrage an den Server.
4. **Notiz öffnen:** `read_note` wie heute; Kanten in beide Richtungen und
   Erwähnungen zu dieser Notiz liefert der Server dazu (heute `edgeBriefs`,
   `incomingMentions`, `contradictedSectionIds` über alle Notizen im
   Browser). Die Auswahl eines Kantenziels (`NotePanel`, `RelationsPanel`:
   «Sections a new edge may be pointed at, found by title») über
   `find_sections`.
5. **Kein Laden beim Start mehr** (`loadCorpus` in `use-editor-data.ts`
   entfällt; `reloadNote` nach dem Speichern wird zur Anzeige aus der
   Antwort). Messen nach §3.6: Lasttest und Zeit bis zur ersten Anzeige,
   klein und mit 20 000 Notizen.

**Was heute am geladenen Bestand hängt** (gezählt 2026-11-21): `App.tsx`
ruft `rowsOf`, `reviewRows`, `folderTree`, `unaddressedNotes`,
`edgeBriefs`, `incomingMentions`, `contradictedSectionIds` und
`precedenceBriefs` auf und sucht an rund 15 weiteren Stellen in
`corpus.notes` (Titel, Reihenfolge der Abschnitte, `outsideBundles`,
Besitzer einer Kante). Dazu `NotePanel.tsx`, `ResultList.tsx`,
`RelationsPanel.tsx`, `lib/edges.ts`, `lib/use-route.ts`.

**Gefunden beim Vorbereiten, vor dem Bau zu klären:**

- Die Wortsuche des Editors (`wordHits`, `lib/query.ts`) sucht jedes Wort
  als Teilstück, ohne Gross und Klein, in Titel, Text und Abschnitts-Id;
  die Id auch als `sec-…` und `#sec-…`. `catalog.sections` hat Titel und
  Text; die Suche kann also über das Abschnittsverzeichnis laufen. Sie muss genau so
  treffen; ein Test hält beide gleich.
- **Vorgaben weichen ab.** Fehlt ein Wert, nimmt das Abschnittsverzeichnis
  (`indexer/catalog-rows.ts`) andere Vorgaben als `axisValue` im Editor:
  Art `state.type ?? Typ der Notiz` (Editor: leer), Einstufung `secret`
  (Editor: `internal`), Verbindlichkeit `informational` (Editor:
  `recommended`). Zuerst prüfen, ob `read_note` dem Editor überhaupt je
  einen fehlenden Wert liefert; sonst die Abweichung vorlegen.
- **«Zuletzt bestätigt»:** Der Editor nimmt `last_reviewed`, das späteste
  Datum aller Bestätigungen durch Menschen (`knowledge-store/src/derive.ts`).
  Das Abschnittsverzeichnis speichert in `verified_at` die **letzte Zeile** der
  Liste. Steht die Liste nicht nach Zeit geordnet, ist das nicht dasselbe.
  Für den Filter `confirmed` ist der Wert aus `derive.ts` massgebend.

**Gebaut 2026-11-21 (alle fünf Stufen; Entscheide 33 bis 37).**

- *Grundsatz:* Jedes neue Werkzeug liefert, was der Editor vorher im
  Browser aus allen Notizen rechnete. Ein Test lässt beide Wege auf der
  Demo laufen und hält sie gleich: `editor/test/find-sections.integration.
  test.ts`. Die alte Rechnung (`rowsOf`, `reviewRows`, `applyQuery`,
  `edgeBriefs`, `incomingMentions`, `precedenceBriefs`, `folderTree`) bleibt
  im Editor als Massstab; die App ruft sie für Listen nicht mehr auf. Die
  Editor-Tests mit kleinen Test-Adaptern bekommen die Werkzeuge über
  dieselbe alte Rechnung (`editor/test/support/reference-lists.ts`).
- *Stufe 1, `find_sections`* (`mcp-server/src/operations/find-sections.ts`,
  `retrieval/src/catalog.ts` `findSections`): Ansichten `all`, `current`,
  `review`, `quarantine`; Wörter, alle Filter des Editors, 100 Zeilen je
  Seite, Gesamtzahl, Markierungen «Widerspruch» und «Ausnahme», die Zeilen
  zum Vorrang samt der Zahl der Kanten in nicht lesbare Bundles. Die
  Prüfliste nimmt die Einträge von `list_review_queue` und ordnet sie wie
  `reviewRows`, Titel nach der Sprache der Oberfläche (`Intl.Collator`).
  Mit `commit` oder `fresh` (nach dem eigenen Schreiben: der neueste
  Commit) wartet es höchstens 5 s, sonst `behind`.
- *Sonderzeichen (Entscheid 33):* Der Text wird für die Suche in der
  Datenbank mit `lower(normalize(…, NFC) COLLATE "und-x-icu")` verglichen,
  das Suchwort im Server und im Editor mit `normalize("NFC").toLowerCase()`.
  Geprüft mit ä ö ü ß ẞ é è ê ç œ « », zusammengesetzt und zerlegt
  gespeichert, und auf einer Datenbank, die mit der Locale `C` angelegt ist
  (dort ändert `lower()` ohne Collation «Ä» nicht). Auch das «İ» ist jetzt
  in beiden gleich. Sortiert wird nach Datei mit derselben ICU-Collation,
  wie `localeCompare` im Browser.
- *Abschnittsverzeichnis, Fassung der Zeilen 3* (`CATALOG_LAYOUT`): `verified_at` und
  neu `last_reviewed` (Text) sind das späteste Datum einer Bestätigung
  durch Menschen; der Titel einer Notiz wird wie bei `list_notes` gebildet,
  dazu `own_title`; `unaddressed` (Abschnitte ohne Id) je Notiz; bei Kanten
  `note` (Begründung) und `ord` (Reihenfolge in der Datei). Ein Abschnittsverzeichnis
  einer älteren Fassung ist für die Listen nicht brauchbar, bis der
  Indexdienst es neu gelesen hat.
- *Stufe 2:* Ergebnisliste und Prüfliste über `find_sections`
  (`editor/src/lib/use-found-rows.ts`), Knopf «Weitere laden (… übrig)»,
  Hinweis «Die Liste ist noch nicht bereit …» mit neuer Anfrage alle 5 s,
  Hinweis, wenn der Server noch nicht nachgeführt ist. Gefunden beim Bau:
  Während eine neue Antwort unterwegs ist, stehen noch die Zeilen der
  alten Suche da; «ein Treffer öffnet ihn» wartet darum auf die Antwort zur
  abgeschickten Suche (`current`).
- *Stufe 3, `directory_overview`:* Zahl der Notizen, Notizen je Ordner (der
  Editor baut daraus den Baum), die eigenen Arten der Abschnitte, Notizen
  mit fremdem Text, die drei zuletzt bestätigten Abschnitte.
- *Stufe 4, `note_context`* (`operations/note-context.ts`): Notiz nach
  Datei oder Abschnitts-Id, Kanten in beide Richtungen, Erwähnungen von
  aussen (nur `](…sec-…)`, wie im Editor), Widersprüche. Eine Notiz, die
  über eine Id gefunden wird, prüft das Werkzeug selbst gegen den
  Leserkreis, bevor es sie liest. Kantenziel über `find_sections`
  `target_words`. Ein Prüfdurchgang lädt am Ende weitere Einträge nach
  (immer ab der ersten Seite, weil bestätigte Einträge die Liste
  verlassen). Der Link zurück nennt den Titel einer Notiz, die in dieser
  Sitzung geöffnet war.
- *Stufe 5:* `useEditorData` liest beim Start keine Notiz mehr; ein Test
  hält fest, dass weder `list_notes` noch `read_note` gefragt werden, wenn
  die Liste erscheint.
- *Sichtbar neu:* «Weitere laden»; die Hinweise oben; die Prüfliste zeigt
  bei einer Notiz ohne eigenen Titel «ohne Titel» wie die übrigen Listen
  (vorher nur den Pfad).
- *Messung* (§3.6; `mcp-server/test/load/editor-start.load.ts`, Server
  im Testprozess, 2 Kerne, 2026-11-21). «Vorher» ist, was der Editor beim
  Start tat: `list_notes`, dann `read_note` für jede Notiz, acht
  gleichzeitig. «Nachher» ist, was er jetzt für die erste Anzeige fragt:
  eine Seite `find_sections` und `directory_overview`, gleichzeitig.

  | Bestand (Demo plus erzeugte Notizen, je 3 Abschnitte) | vorher | nachher |
  | --- | --- | --- |
  | Demo allein | 0,5 s | 0,23 s |
  | + 2 000 Notizen (6 018 Abschnitte) | 141 s | 2,1 s |
  | + 20 000 Notizen (60 018 Abschnitte) | 4 591 s (76 min) | 2,4 s |

  Die erste Anzeige hängt danach kaum noch von der Grösse ab. Eine Notiz
  öffnen (`note_context`) dauert bei 20 000 Notizen 0,5 s. Der erste
  Durchgang des Indexdienstes über 20 000 Notizen dauerte 641 s (Zeile für
  Zeile geschrieben, todo.md).
- *Befund aus der Messung, nicht behoben:* Die Prüfliste
  (`find_sections` Ansicht `review`, ebenso `list_review_queue`, das der
  Editor beim Start für die Zahl der wartenden Abschnitte fragt) braucht
  bei 20 000 Notizen 77 s, bei 2 000 Notizen 8,7 s. Grund: Sie liest jede
  Datei, die das Abschnittsverzeichnis als Kandidaten nennt (Schritt 7), und im
  erzeugten Bestand ist jeder Abschnitt unbestätigt. Siehe todo.md.
- *Nachtrag 2026-11-21: jeder Schritt unter 100 ms bei 2 000 Notizen*
  (Ziel und Entscheide mit dem Nutzer, 2026-11-21). Gemessen mit
  `editor-start.load.ts`, jeder Schritt dreimal, bei 200, 1 000 und
  2 000 Notizen (mehr bringt keine neue Erkenntnis).
  - *Prüfgründe im Abschnittsverzeichnis* (`CATALOG_LAYOUT` 4, Spalte
    `catalog.sections.review`): Der Indexdienst speichert je Abschnitt,
    was die Prüfliste zeigt (`reviewFactsOfFile`, review-queue.ts). Die
    Liste liest danach nur noch die Notizen im Eingang und die Dateien,
    die seit dem Marker geändert wurden. Vorher las sie jede Datei mit
    einem Kandidaten: `list_review_queue` bei 2 000 Notizen 5,1 s, jetzt
    85–101 ms (sie gibt alle 6 000 Einträge auf einmal zurück).
  - *Statistik nach grossen Läufen:* Nach einem Lauf mit mindestens 200
    Notizen ruft der Indexdienst `ANALYZE` auf (0,15 s). Ohne das wählte
    PostgreSQL nach dem ersten Lauf einen schlechten Plan: die Ansicht
    `review` brauchte 1,7 s statt 0,06 s. Frühere Messungen sahen das
    nicht, weil der Schritt «vorher» eine Minute lief und Autovacuum die
    Statistik in dieser Zeit nachführte.
  - *Ansicht `review` in der Datenbank sortiert und geteilt:* eine Abfrage
    (`findSections` mit `waiting` und `reviewOrder`), wenn das
    Abschnittsverzeichnis den neuesten Commit gelesen hat; sonst wie bisher (Liste
    mit den geänderten Dateien von der Platte, in JavaScript sortiert).
    Die Titel ordnet die ICU-Sortierung der Anzeigesprache
    (`de-CH-x-icu` usw., `collationFor`), vorher `Intl.Collator`; der
    Vergleich mit der alten Rechnung auf der Demo ist gleich geblieben.
  - *Editor:* lädt die ganze Prüfliste nicht mehr beim Start und nach dem
    Speichern. Die Zahlen der Startseite (wartende Abschnitte, genau;
    zurückgehaltene Importe; Notizen im Eingang) gibt `directory_overview`
    mit `since`, die wartenden Abschnitte der offenen Notiz `note_context`
    (`review`). Ein Prüfdurchgang fragt nach jedem Neuladen, welche seiner
    Einträge noch warten (`find_sections` mit `sections`, je 100). Das
    Fenster «Einordnen» lädt seine Liste weiter selbst.
  - *Kleiner:* Die Manifeste der Bundles werden gesucht, nicht mehr aus der
    Liste aller Dateien gefiltert (`listNamed`); Marker, Format und HEAD
    werden gleichzeitig gefragt.
  - *Konsistenz* (Rückfrage des Nutzers): Der Marker wird vor den Zeilen
    gelesen, sonst könnte ein Lauf fehlen. «Neu einlesen»
    (`rebuild_index`) liest jetzt auch das Abschnittsverzeichnis ganz neu ein: Der
    Vergleich mit git findet eine geänderte Datei, aber keine falschen
    Zeilen zu einer gleichen Datei. Ein Test hält die gespeicherten
    Prüfgründe für jeden Fall fest (`review-facts-layout.test.ts`); ändert
    sich ihre Berechnung, schlägt er fehl und verlangt ein höheres
    `CATALOG_LAYOUT`.
  - *Datei an taflux vorbei geändert, nicht committet* (entschieden
    2026-11-21): `note_context` meldet `uncommitted`, der Editor zeigt es
    oben in der Notiz. Jeder schreibende Aufruf prüft vor dem ersten
    Schreiben oder Löschen jeder Datei mit `git status`, ob sie dem letzten
    Commit entspricht (`withWriteScope`, fs-adapter.ts). Sonst wird nichts
    geschrieben (`uncommitted_change`), und schon geschriebene Dateien des
    Aufrufs werden zurückgesetzt: alles oder nichts. Vorher wurde eine
    solche Änderung beim nächsten Speichern ungesehen mitcommittet. Folge:
    Auch «Aufnehmen» von Text ohne Kennung verlangt, dass dieser Text
    committet ist.
  - *Gemessen bei 2 000 Notizen* (nach dem ersten Aufruf):

    | Schritt | Zeit |
    | --- | --- |
    | Startseite: `find_sections` und `directory_overview` | 61–95 ms (erster Aufruf 113 ms) |
    | Suche mit einem Wort | 55–71 ms |
    | Ansicht `review`, eine Seite | 60–68 ms |
    | Seite plus Prüfung ihrer 100 Einträge (zwei Aufrufe) | 94–96 ms |
    | `note_context` | 45–48 ms (einmal 115 ms) |
    | `list_review_queue` ganz | 85–101 ms |

    Bei 200 Notizen liegt alles bei 20–68 ms, bei 1 000 bei 39–71 ms.
  - *Erster Durchgang des Indexdienstes* (2026-11-21): 53 s → 17 s bei
    2 000 Notizen (200: 6,6 s → 2,6 s; 1 000: 27 s → 10 s). Gebaut: alle
    Notizen eines Commits mit einem `git cat-file --batch` statt einem
    `git show` je Datei (`showMany`, `GitTreeFileSystem.prefetch`); jede
    Notiz einmal je Durchgang zerlegt, für alle Räume, den Ort der
    Abschnitte und das Abschnittsverzeichnis (vorher viermal fürs Abschnittsverzeichnis und
    einmal je Raum); das Abschnittsverzeichnis schreibt viele Zeilen je Anweisung
    (`insertNotes`), ebenso der Suchindex (`upsertMany`, entschieden mit
    dem Nutzer: bündeln ab Faktor 1,5; gemessen 1,7: 17 s → 10 s bei
    2 000 Notizen; 200 Notizen 1,8 s, 1 000 Notizen 5,0 s). Ein kleiner
    Lauf (eine Notiz geändert) brauchte bei 2 000 Notizen 3,0 s, weil er
    für die Kantenziele `bnd_…:sec-…` jede Notiz las und zerlegte; seit
    2026-11-22 nimmt er den Ort jedes Abschnitts aus dem Abschnittsverzeichnis,
    berichtigt durch die seither geänderten Notizen: 0,23 s
    (`locatorFromDirectory`, Test in `consistency-check.test.ts` mit
    Gegenproben). Bei gleichem Schlüssel gilt wie Zeile für Zeile die
    spätere Zeile.
  - *Konsistenz-Check* (entschieden 2026-11-21, `check_consistency`,
    Knopf «Konsistenz prüfen» in den Einstellungen, einmal im Monat
    automatisch): vergleicht Suchindex jedes Raums und Abschnittsverzeichnis mit dem,
    was ein ganzer Lauf aus git schreiben würde, und zählt doppelte
    Abschnitts-Ids. Nur Zahlen in der Antwort, die Notizen im Protokoll;
    repariert nichts («Index neu bauen» repariert). Der Test dazu ist
    zugleich der Vergleich «gebündelt gleich Zeile für Zeile» auf der Demo,
    mit Gegenproben.
- *Gegenproben:* 30 absichtlich eingebaute Fehler, jeder mit gültigem SQL.
  Vier sah der Vergleich zuerst nicht, weil die Demo die Fälle nicht hat
  (Widerspruch aus dem Archiv, Kante zu Abgelöstem, eigene Art fehlt,
  zurückgezogene Bestätigung, Erwähnungen). Der Test schreibt dafür von
  Hand Notizen dazu; dabei fand er eine echte Abweichung (Reihenfolge der
  Prüfliste unter einem Filter), behoben.

## 4. Wie die drei Teile zusammenhängen

- Teil A ist die Grundlage: Danach schreibt nur der Indexdienst in eine
  Datenbank, und es gibt nur PostgreSQL. Sonst hätte das Abschnittsverzeichnis zwei
  Schreiber und zwei Umsetzungen (Teil C).
- Teil B braucht aus Teil C nur wenig: Die Prüfliste zeigt Quarantäne und
  Vorschläge aus dem Eingangs-Repo über das Abschnittsverzeichnis.
- Teil C braucht aus Teil B das Eingangs-Repo als zweite Quelle des
  Indexdienstes.

## 5. Was sich für wen ändert

| Wer | Was sich ändert |
| --- | --- |
| Cloud-Agent | kein `write_section` mehr, stattdessen `propose_change`; neue Notizen landen in Quarantäne im Eingangs-Repo |
| Mensch im Editor | Prüfliste zeigt Vorschläge aus der Cloud mit «Übernehmen» und «Verwerfen»; Editor startet ohne Wartezeit, auch bei grossem Bestand |
| admin | keine Verwaltung mehr über den Cloud-Endpunkt, nur im Editor |
| Betrieb | neues Volume `/state` und ein Eingangs-Repo; Cloud-Container ohne `/bundle`; ohne Docker und PostgreSQL läuft taflux nicht mehr, auch nicht für eine Person allein; der Modus «Einzelperson» bleibt |
| Entwicklung, Tests | nur PostgreSQL (`compose.dev.yaml`); ohne PostgreSQL scheitern die Tests; Indexdienst läuft im Testprozess; Endpunkte schreiben nie in einen Index |

<a id="tfx-30dad5a"></a>
## 6. Offene Fragen, mit Empfehlung

1. **Wer gilt beim Übernehmen eines Vorschlags als Verfasser**
   (`last_change`, ADR 0020)? *Empfehlung:* die Person, die übernimmt. Sie
   hat entschieden, dass dieser Text gilt. Bestätigen muss danach eine
   andere Person.
2. **Ein Vorschlag für mehrere Abschnitte?** *Empfehlung:* nein, einer je
   Abschnitt. Mehrere Vorschläge zur selben Notiz stehen nebeneinander.
3. **Vorschlag zu einem inzwischen geänderten Abschnitt?** *Empfehlung:*
   bleibt; der Editor zeigt «inzwischen geändert» mit beiden Fassungen. Er
   verfällt nach `quarantine_expiry_days` wie jede Quarantäne.
4. **Agenten im geschlossenen Bereich** (lokaler Agent): unverändert?
   *Empfehlung:* ja. Die Grenze, um die es hier geht, ist die zum
   filternden Trust Space.
5. **Eine Person allein ohne Docker?** *Entschieden 2026-11-20:* entfällt.
   Ohne SQLite braucht jeder Betrieb einen PostgreSQL, also Docker (§1.3).
   Der Modus «Einzelperson» bleibt. Fassung 3 empfahl, den Indexdienst dafür
   im Server des Editors laufen zu lassen.
6. **Wie lange wartet eine Liste auf den eigenen Commit** (§3.5)?
   *Empfehlung:* höchstens 5 Sekunden; danach antwortet der Server mit dem
   Stand, den er hat, und sagt dazu, dass er noch nicht nachgeführt ist.
7. **Zählung der Begriffe am Cloud-Endpunkt:** `list_vocabulary` liefert
   heute die Verwendung über alle Dateien. *Empfehlung:* je Trust Space
   gezählt, nur über das, was er zulässt, vom Indexdienst in
   `term_usage` geschrieben (§9.1). Wie bei «zurückgehalten» zählt jeder
   Trust Space für sich (entschieden 2026-11-16, ADR 0007).
8. **Nachschau des Indexdienstes:** alle 10 Sekunden statt alle 5 Minuten?
   *Empfehlung:* ja. Sie ist eine Frage an git nach dem neuesten Commit
   (gemessen 0,00 s bei 250 000 Dateien, §10). Commits von aussen erscheinen
   dann nach höchstens etwa 10 Sekunden.
9. **SQLite ganz entfernen** (§1.2 c)? *Entschieden 2026-11-20:* ja, jetzt,
   mit Teil A (§1.3). Fassung 3 empfahl, erst nach Teil A zu entscheiden.

## 7. Reihenfolge des Baus

Gemeinsam umgesetzt, in Schritten, die je für sich geprüft und
zurückgeschrieben werden. «Sicherheitskritisch» heisst: nur nach
ausdrücklicher Bestätigung ([`arbeitsweise.md`, «Sicherheitskritische Stellen»](../arbeitsweise.md#tfx-4f13e81)).

| # | Schritt | Teil | Grösse |
| --- | --- | --- | --- |
| 1 | `compose.dev.yaml`; eigene Datenbank je Test aus einer Vorlage; ohne PostgreSQL scheitern die Tests; CI mit PostgreSQL, Abbild aus GHCR; `TEST.md` umstellen (§1.3) | A | klein bis mittel |
| 2 | Zwischenspeicher der Vektoren in eigenes Schema `cache` (§9.3); Test «neu aufgebaut = Stück für Stück eingelesen» (§8, Regel 1) | A | klein |
| 3 | Indexdienst im Testprozess; Nachschau alle 10 Sekunden | A | mittel |
| 4 | SQLite entfernen: `sqlite-index.ts`, SQLite-Fälle der Vertragstests, `auth.sqlite`, Pakete; Selbstbau, `reindexNote` in Schreibwegen, Fragen an git und `ownCommit` entfernen; Tests auf PostgreSQL umstellen | A | gross |
| 5 | `meta_files` in jeder Datenbank, mit Liste und Test; Dateisystem aus `meta_files` für filternde Trust Spaces; Leserechte ergänzen (**sicherheitskritisch**: Offenlegung, ADR 0022) | B | klein bis mittel |
| 6 | Abschnittsverzeichnis-Tabellen nach §9.2, vom Indexdienst geschrieben; Abfragen mit lesbaren Bundles als Pflichtangabe; Stolperdraht-Test auf die Tabellen des Abschnittsverzeichnisses erweitert; Prüflauf auf Abweichungen (§8, Regel 3) (**sicherheitskritisch**: Leserkreis) | C | mittel bis gross |
| 7 | Abläufe des Servers auf das Abschnittsverzeichnis umstellen (§3.4); Zählung der Begriffe aus `term_usage` mit Stand, Entscheide genau (§9.4); Messung | C | mittel |
| 8 | Eingangs-Repo; `create_section` dorthin; Befreien über zwei Repos; Indexdienst liest das Eingangs-Repo | B | mittel |
| 9 | `propose_change`; «Übernehmen» und «Verwerfen» im Editor | B | mittel |
| 10 | Editor: Schicht über den Server, Funktionen von `corpus.ts` eine nach der anderen umstellen; Warten auf den eigenen Commit; Messung (§3.5, §3.6) | C | gross |
| 11 | Cloud-Endpunkt beschneiden (§2.3), `write_only` als Voreinstellung, Einstellung in `trust-spaces.md` und am Container, eigene Protokolle in `/state`, Container ohne `/bundle`, Start verweigern (§2.8, §2.10); Eingangs-Repo nur über `git fetch` (§2.5); Leckversuche (**sicherheitskritisch**: Werkzeuge, Zulassung, Grenze) | B | mittel |
| 12 | `read_write`: Absicherung 1 und 2 im Indexdienst, für Abschnitte und für Kanten (Entscheid 22); Test mit absichtlich falschem Filter und Test, der eine Kante zu einem nicht zugelassenen Abschnitt erzwingt (§2.11, §1.4 Befund 3) (**sicherheitskritisch**: Offenlegung) | B | klein bis mittel |
| 13 | Nur Verbindungen von innen nach aussen: eigener PostgreSQL-Server `cloud`, kein Aufruf des Cloud-Containers nach innen, Netze `inside` und `dmz`, Prüfskript (§2.12) | B | klein |
| 14 | Doku ganz nachführen: neuer ADR für Teile A bis C (ersetzt ADR 0023 Punkte 9–11; Status dort nachtragen), ADR 0022 (Anlass zum Neuentscheid), ADR 0016 (Einzelperson braucht jetzt PostgreSQL, also Docker), [`entwurf/pruefzyklus-und-indextakt.md`](pruefzyklus-und-indextakt.md) (§2.3 «Betrieb mit SQLite» entfällt), Meilenstein-5-Entwurf, Konzept, `todo.md`, `betrieb-container.md`, `INSTALL.md`, `TEST.md`, [`entwurf/datenbank-und-skalierung.md`](datenbank-und-skalierung.md) (§5, §10c) | alle | mittel |

Bis Schritt 11 gebaut ist, liegt im Cloud-Container weiter der ganze
Bestand. Das steht als offenes Risiko in `todo.md` §R.

**Stand 2026-11-21 (Abend):** gebaut sind 1 bis 13. Offen: 14.

<a id="tfx-be51de3"></a>
## 8. Regeln: git ist die Wahrheit, die Datenbank nur Zwischenspeicher

Der Nutzer hat am 2026-11-19 festgehalten: Inhalte in git und in
PostgreSQL doppelt zu halten, ist als Zwischenspeicher und als Schicht für
die Grösse in Ordnung, nicht als zweite Wahrheit. Daraus folgen fünf
Regeln. Sie gelten für jede Tabelle in §9.

1. **Nur git ist die Wahrheit.** Alles in der Datenbank ist abgeleitet und
   darf jederzeit gelöscht werden. Ein Test beweist: Neu aufgebaut ergibt
   dieselben Zeilen wie Stück für Stück eingelesen. *Befund 2026-11-19:*
   `indexer.test.ts` prüft beide Wege einzeln, aber nicht ihre Gleichheit.
2. **Nichts steht nur in der Datenbank.** Keine Eingabe einer Person, keine
   Einstellung, kein Protokoll. Wer etwas speichern will, schreibt eine
   Datei und committet. Das Audit-Log bleibt in Dateien.
3. **Jede Zeile weiss, woher sie stammt.** Jede Notiz im Abschnittsverzeichnis trägt
   die Kennung, unter der git ihren Inhalt ablegt (blob), und den Commit.
   Ein Prüflauf vergleicht `git ls-tree -r HEAD` (gemessen 0,08 s bei
   250 000 Dateien, §10) mit `catalog.notes.blob` und liest jede abweichende
   Datei neu ein. Er läuft nach jedem Durchgang des Indexdienstes, der
   nicht alles gelesen hat, und bei dessen Start.
4. **Entscheide, die etwas ändern, fallen an der Datei.** Die Datenbank sagt,
   *welche* Dateien betroffen sind; vor dem Schreiben prüft der Server die
   Datei selbst (wie «inzwischen geändert», ADR 0019). Wo der genau aktuelle
   Stand nötig ist, kommen die Dateien seit dem Merker dazu (§3.4).
5. **Anzeigen dürfen kurz alt sein und sagen es.** Liegt der Merker hinter
   dem neuesten Commit, zeigt der Editor «wird nachgeführt».

**Wiederherstellung**, wenn die Datenbank kaputt ist: Tabellen des Index und
des Abschnittsverzeichnisses löschen und den Indexdienst starten; er liest alles neu
(fehlt der Merker oder kennt git den gemerkten Commit nicht mehr, liest er
alles, `indexer/indexer.ts`, Zeilen 215–219). Ist der Zwischenspeicher der
Vektoren noch da (§9.3), rechnet das Modell nur Vektoren für Text, den es
noch nicht gesehen hat. Ist auch er weg, und gibt es keine Sicherung
(pgBackRest), rechnet es alle neu; das dauert bei 1,5 Mio. Abschnitten ohne
GPU Stunden.

**Änderungen von aussen** (Commit von Hand, Merge): Der Indexdienst liest
den committeten Stand. Was sich zwischen Merker und neuestem Commit
geändert hat, liefert `git diff --name-status`, mit oder ohne Merge
dazwischen. Ist der gemerkte Commit nach einem Umschreiben der Geschichte
weg, liest er alles. Geändert, aber nicht committet, sieht er nicht; dafür
gilt weiter die Betriebsregel «nur der taflux-Server schreibt ins
Repository» (ADR 0014, Punkt 8).

<a id="tfx-fbeb052"></a>
## 9. Was in der Datenbank steht

### 9.1 Übersicht

| Schema | in welcher Datenbank | Tabellen | wer liest |
| --- | --- | --- | --- |
| `public` | jede (je Trust Space) | `taflux_meta`, `docs` (je Bundle eine Partition), `edges`, **neu** `meta_files`, **neu** `term_usage` | Leserolle dieses Trust Space |
| `catalog` | nur geschlossener Trust Space | **neu** `repos`, `notes`, `sections`, `links`, `section_terms` | Leserolle des geschlossenen Trust Space |
| `cache` | nur geschlossener Trust Space | `embeddings` (heute in `public`, wird verschoben) | nur der Indexdienst |

Schreiben darf in jeder Datenbank nur der Indexdienst. Die Leserollen
bekommen ihre Rechte nach `READER_RIGHTS_SQL` (ADR 0022); die Liste dort
wird um `meta_files`, `term_usage` und das Schema `catalog` ergänzt, `cache`
bleibt gesperrt.

Die Datenbank `cloud` gibt es nur bei `read_write` (§2.10), auf einem eigenen
PostgreSQL-Server (§2.12).

Spalten, die schon heute so heissen, behalten ihren Namen, damit der
Stolperdraht-Test (ADR 0022) und die Rechte nicht umgebaut werden müssen.

### 9.2 Tabellen und Spalten

**Bestehend, unverändert** (`retrieval/src/postgres-index.ts`, Zeilen
256–350):

- `taflux_meta`: eine Zeile; `version`, `dimension`, `layout`,
  `indexed_commit` (Merker «gelesen bis Commit X» für das Haupt-Repo).
- `docs`: Suchindex; Schlüssel (`bundle_id`, `file`, `section_id`); Text,
  Zustand, Vektor; je Bundle eine Partition.
- `edges`: Kanten zwischen Abschnitten dieser Datenbank; eindeutig
  (`src_file`, `src_id`, `rel`, `dst_file`, `dst_id`).

**Neu in jeder Datenbank (`public`):**

`meta_files` — Metadaten für Endpunkte ohne Ordner (§2.4)

| Spalte | Typ | Bedeutung |
| --- | --- | --- |
| `path` | text, **Schlüssel** | Pfad im Haupt-Repo, nur aus der festen Liste in §2.4 |
| `content` | text, nicht leer | Inhalt; bei `schema/repo.md` neu erzeugt, nur zwei Felder |
| `commit` | text, nicht leer | Commit, aus dem der Inhalt stammt |

`term_usage` — Verwendung der Begriffe, gezählt über das, was dieser Trust
Space zulässt (§6, Frage 7)

| Spalte | Typ | Bedeutung |
| --- | --- | --- |
| `kind` | text | Art des Begriffs (Typ, Tag, Art einer Kante …) |
| `term` | text | Begriff |
| `count` | integer, ≥ 0 | Zahl der Verwendungen |
| | | **Schlüssel** (`kind`, `term`) |

**Neu im geschlossenen Trust Space (`catalog`):**

`catalog.repos` — die gelesenen git-Repos

| Spalte | Typ | Bedeutung |
| --- | --- | --- |
| `repo_id` | text, **Schlüssel** | `main` oder `inbox-<trust space>`; später je Bundle eines (Repo pro Bundle) |
| `kind` | text, `main` oder `inbox` | Art |
| `trust_space` | text, leer bei `main` | zu welchem Trust Space ein Eingangs-Repo gehört |
| `indexed_commit` | text, leer bis zum ersten Durchgang | Merker für dieses Repo |

`catalog.notes` — je Datei eine Zeile

| Spalte | Typ | Bedeutung |
| --- | --- | --- |
| `note_id` | bigserial, **Schlüssel** | interne Nummer |
| `repo_id` | text, **Fremdschlüssel** → `repos.repo_id`, beim Löschen mitlöschen | in welchem Repo |
| `path` | text | Pfad im Repo; **eindeutig** zusammen mit `repo_id` |
| `bundle_id` | text, `''` ausserhalb jedes Bundles | Bundle |
| `title` | text | Titel der Notiz |
| `type` | text, kann leer sein | Typ im Kopf der Notiz |
| `proposal_for` | text, kann leer sein | bei einem Vorschlag: `bnd_…:sec-…` (§2.6) |
| `blob` | text | Kennung des Inhalts in git (Regel 3) |
| `commit` | text | Commit, bei dem die Datei gelesen wurde |

`catalog.sections` — je Abschnitt eine Zeile; zugleich die
Nachschlagetabelle «Abschnitt → Datei»

| Spalte | Typ | Bedeutung |
| --- | --- | --- |
| `note_id` | bigint, **Fremdschlüssel** → `notes.note_id`, beim Löschen mitlöschen | Notiz |
| `section_id` | text | ID des Abschnitts; **Schlüssel** zusammen mit `note_id`; eigener Index über `section_id` allein |
| `bundle_id` | text | wie bei der Notiz; hier wiederholt, damit jede Abfrage die Pflichtangabe der lesbaren Bundles direkt prüfen kann (ADR 0009, Stolperdraht-Test) |
| `position` | integer | Reihenfolge in der Notiz |
| `depth` | integer | Ebene der Überschrift |
| `title` | text | Überschrift |
| `body` | text | Text, für Listen und Wortsuche (Index über Buchstabenfolgen) |
| `validity`, `classification`, `classification_confirmed`, `type`, `tier` | wie in `docs` | Zustand |
| `trust`, `okf` | text | was aus Kopf und Text folgt (bestätigt ja/nein, OKF-Stufe) |
| `fingerprint` | text | Fingerabdruck des Abschnitts (ADR 0019, 0020) |
| `quarantine_by`, `quarantine_at` | text, Zeitpunkt; leer ohne Quarantäne | Absender und Zeitpunkt der Quarantäne |
| `reopened_reason`, `reopened_at` | text, Zeitpunkt; kann leer sein | letzte Wiedereröffnung |
| `review_interval` | text, kann leer sein | gültiges Prüfintervall |
| `verified_at`, `verified_by` | Zeitpunkt, text; kann leer sein | letzte Bestätigung durch einen Menschen |
| `last_change_by`, `last_change_at`, `last_change_hash` | kann leer sein | `last_change` (ADR 0020) |

Doppelte Abschnitt-IDs sind ein Fehler im Bestand. Der Schlüssel enthält
darum `note_id`, damit der Indexdienst bei einem Doppel nicht abbricht; er
meldet es im Betriebsprotokoll.

`catalog.links` — Kanten und Verweise, je Richtung abfragbar

| Spalte | Typ | Bedeutung |
| --- | --- | --- |
| `note_id` | bigint, **Fremdschlüssel** → `notes.note_id`, beim Löschen mitlöschen | Notiz der Quelle |
| `src_section_id` | text | Abschnitt der Quelle |
| `kind` | text, `edge` oder `reference` | Kante oder Verweis im Text |
| `rel`, `state`, `origin` | text, kann leer sein | Art, Zustand (vorgeschlagen, bestätigt), Herkunft der Kante |
| `dst_bundle_id` | text, kann leer sein | Bundle des Ziels |
| `dst_section_id` | text | Abschnitt des Ziels |

Kein Fremdschlüssel auf das Ziel: Es kann in einem anderen Repo liegen,
noch nicht gelesen sein oder fehlen. Ein Index über `dst_section_id`
beantwortet «wer zeigt hierher».

`catalog.section_terms` — wo Begriffe verwendet werden

| Spalte | Typ | Bedeutung |
| --- | --- | --- |
| `note_id` | bigint, **Fremdschlüssel** → `notes.note_id`, beim Löschen mitlöschen | Notiz |
| `section_id` | text, leer für den Kopf der Notiz | Abschnitt |
| `kind` | text | Art des Begriffs |
| `term` | text | Begriff; Index über (`kind`, `term`) |

<a id="tfx-96d76fc"></a>
### 9.3 Zwischenspeicher der Vektoren

*Idee des Nutzers 2026-11-19:* ein Zwischenspeicher der Vektoren mit einer
Prüfsumme als Schlüssel, damit neues Einlesen schneller geht.

**Den gibt es schon,** seit dem 2026-11-16 (`retrieval/src/embedding-cache.ts`,
Tabelle `embeddings`): Schlüssel ist die Prüfsumme genau des Texts, der ans
Modell geht, dazu Modell und Version der Aufbereitung. Er überlebt heute
schon einen Umbau des Index: Ändert sich die Version des Schemas, löscht der
Code `docs` und `edges`, nicht `embeddings` (`postgres-index.ts`, Zeilen
283–285).

**Was die Idee verbessert:** Mit eigenem Schema `cache` lässt sich der ganze Index samt Abschnittsverzeichnis
wegwerfen («Schema `public` und `catalog` löschen»), ohne die Vektoren zu
verlieren. Kein Widerspruch. Zwei Bedingungen:

- **Nur im geschlossenen Trust Space.** Die Vektoren stammen auch aus
  geheimem Text, und aus Vektoren lässt sich Text teilweise zurückgewinnen.
  Keine Leserolle bekommt Rechte darauf (heute schon so, ADR 0022).
  Was das heisst, steht unten unter «Was ein Vektor verrät».

**Was ein Vektor verrät** (Frage des Nutzers 2026-11-19: «nur Zuordnung zu
einer ID, kein Leck?»). Eine Zeile des Zwischenspeichers hat drei Teile:

| Teil | verrät | Warum |
| --- | --- | --- |
| Prüfsumme (SHA-256) des Texts | fast nichts | Aus der Prüfsumme lässt sich der Text nicht berechnen. Ausnahme: Wer einen kurzen Text errät («Lohnband Senior: 120 000»), kann prüfen, ob die Prüfsumme passt. |
| Modell, Version | nichts | |
| Vektor (z. B. 1024 Zahlen) | **Bedeutung, teils Wortlaut** | Der Vektor ist kein Zufallswert wie eine ID, sondern beschreibt den Inhalt. Morris u. a., «Text Embeddings Reveal (Almost) As Much As Text» (EMNLP 2023, Verfahren Vec2Text), gewinnen kurze Texte aus Vektoren weitgehend zurück, auch Namen aus Krankenakten. Kurze Texte sind leichter, gröbere Zahlen schwerer. |

**Folgerung:** Im geschlossenen Trust Space ist das Risiko nicht grösser als
heute, denn wer diese Datenbank lesen darf, darf auch den Text lesen. Die
Regel «nur im geschlossenen Trust Space» verbietet nur eines: einen
gemeinsamen Zwischenspeicher in eine Datenbank zu legen, die auch ein
filternder Trust Space liest. Dort stünden Vektoren von Abschnitten, deren
Text er nicht sehen darf. Der Index des Trust Space `cloud` hat seine eigenen
Vektoren nur für zugelassene Abschnitte (Spalte in `docs`), wie heute.
- **Gegen den Verlust des ganzen Servers** hilft nur die Sicherung
  (pgBackRest). Ein eigenes Schema schützt vor dem Wegwerfen des Index,
  nicht vor einer kaputten Platte.

### 9.4 Zählung der Begriffe

*Ideen des Nutzers 2026-11-19:* (1) Stehen die Begriffe im Kopf der Datei,
muss `git grep` den Text nicht lesen. (2) `list_vocabulary` gibt nur
Grössenklassen zurück («mehr als 10», «mehr als 100», «mehr als 1000»); ein
Klick auf die Zahl sucht diesen Begriff. (3) Je Begriff eine Notiz, deren
Zahl jede Nacht um 03:00 nachgeführt wird. Gedanke dahinter: Die genaue Zahl
braucht man selten.

**Wo die Begriffe heute stehen:** schon im Kopf der Datei (YAML zwischen
`---`). Typ und Tags der Notiz, Typ jedes Abschnitts und die Art jeder Kante
stehen dort (`knowledge-store/src/header.ts`, `noteStateOf`, Zeile 653); die
Zählung liest nur den Kopf (`mcp-server/src/operations/vocabulary.ts`,
`countVocabularyUsage`, Zeile 203). Der künstliche Bestand der Messung in
§10 ist gleich gebaut.

**Spart es etwas, nur den Kopf zu lesen?** Gemessen am 2026-11-19, neuer
künstlicher Bestand wie in §10 (250 000 Dateien, 3,9 GB, Kopf etwa 1 KB,
Text etwa 6 KB), 2 Kerne:

| Lesen | kalt | warm |
| --- | --- | --- |
| `git grep -l` über alle Dateien | 11,8 s | 1,4 s |
| `git grep -l -m1` (hört je Datei beim ersten Treffer auf) | – | 1,3 s |
| kleines Programm, liest nur den Kopf | 22,8 s | 2,4 s |
| dasselbe Programm, liest die ganze Datei | 21,5 s | 3,5 s |

Kalt kostet das **Öffnen** der 250 000 Dateien, nicht die Menge der
Buchstaben: Nur den Kopf zu lesen ist kalt nicht schneller, warm etwa ein
Drittel. Idee (1) trifft also schon zu, ändert aber die Grössenordnung nicht.
Sekunden bleiben Sekunden.

**Wann braucht man die genaue Zahl?** Der Nutzer hat recht: fast nie.

| Zweck | braucht | Woher |
| --- | --- | --- |
| Anzeige in der Liste der Begriffe (Editor: Begriffe, Einstellungen) | ungefähr und darf alt sein | `term_usage`, mit Angabe des Stands (Commit, Zeit) |
| Begriff entfernen; erlaubt nur bei 0 Verwendungen (`removeVocabularyTermOp`, Zeile 420, zählt heute dafür alles neu) | **genau 0 oder nicht** | im Moment des Entscheids: `section_terms` und die Dateien seit dem Merker (§3.4); Regel 4 in §8 |
| Umbenennen, Zusammenlegen | **genaue Liste der Stellen** | ebenso; die Vorschau zeigt sie heute schon |
| Auswahl eines Begriffs (neuer Abschnitt, Art einer Kante) | keine Zahl | – |

Heute ruft der Editor `list_vocabulary` an **fünf** Stellen auf
(`CreateSection.tsx` Zeile 122, `NotePanel.tsx` Zeile 1955, `lib/edges.ts`
Zeile 34, `VocabularyPanel.tsx` Zeile 215, `SettingsModal.tsx` Zeile 389).
Nur die zwei letzten zeigen die Zahl; bei den drei anderen wird bei jedem
Aufruf umsonst über alle Dateien gezählt.

**Empfehlung:**

- **Anzeige aus `term_usage`, genau gezählt, aber mit Stand.** Mit dem
  Abschnittsverzeichnis kostet die genaue Zahl nichts mehr: Der Indexdienst ändert
  `term_usage` bei jedem Commit nur um die Begriffe der geänderten Abschnitte.
  Grössenklassen sparen dann keine Arbeit; sie würden nur verbergen, ob ein
  Begriff 0-mal oder 1-mal verwendet wird, und genau das will man beim
  Aufräumen wissen. Liegt der Stand hinter `HEAD`, steht neben der Zahl
  «Stand vor n Sekunden» (Regel 5 in §8).
- **Entscheide zählen genau, im Moment des Entscheids** (Tabelle oben). Das
  bleibt wie heute, nur schneller.
- **Ein Klick auf die Zahl zeigt die Stellen** (Idee des Nutzers):
  seitenweise aus `catalog.section_terms`, je Stelle ein Sprung zum
  Abschnitt, nur in lesbaren Bundles. Im Editor gibt es die Stellen heute
  nur in der Vorschau von Umbenennen und Zusammenlegen
  (`VocabularyPanel.tsx`, Zeile 705); neu auch ohne Vorschau.
- **Keine Notiz je Begriff mit Zahl, nachts nachgeführt.** Gründe:
  (a) git hält, was Menschen schreiben und entscheiden. Eine Zahl, die aus
  git berechnet ist, wäre dort bis zur nächsten Nacht falsch, und niemand
  sähe es ihr an. (b) Jede Nacht ein Commit über viele Dateien; der Indexdienst liest
  sie alle neu, die Geschichte wird unübersichtlich, und wer gleichzeitig die
  Beschreibung eines Begriffs ändert, bekommt «inzwischen geändert».
  (c) **Leck:** Eine Zahl über den ganzen Bestand in einer Notiz verrät einem
  filternden Trust Space, wie oft ein Begriff in Bundles steht, die er nicht
  sehen darf («Lohnband: 37»). Darum zählt `term_usage` je Trust Space
  (§6, Frage 7).
- **Bis das Abschnittsverzeichnis gebaut ist** (Schritte 6 und 7 in §7) zählt
  `list_vocabulary` wie heute. Ein neuer Parameter «ohne Zahl» würde die drei
  unnötigen Zählungen sofort sparen. Er ändert aber das Schema eines
  Werkzeugs (**sicherheitskritisch**, [`arbeitsweise.md`, «Sicherheitskritische Stellen»](../arbeitsweise.md#tfx-4f13e81)) und ist nach
  Schritt 7 überflüssig. *Empfehlung:* nicht bauen; der heutige Bestand ist
  klein genug.

### 9.5 Schema als SQL, mit Kommentaren

*Verlangt vom Nutzer 2026-11-19, als Grundlage für die weitere Diskussion.*
Das ist ein **Vorschlag**, kein gebauter Code. Geschrieben für PostgreSQL. Bestehende Tabellen sind nur so
weit gezeigt, wie es zum Verständnis nötig ist; ihre Definition bleibt im
Code (`retrieval/src/postgres-index.ts`, Zeilen 256–350;
`retrieval/src/embedding-cache.ts`, Zeilen 69–78).

Gegenüber den Tabellen in §9.2 kommen dazu: in `catalog.sections` die
Spalten `superseded_by`, `classification_confirmed_at`, `curation`, `owner`
und `agent_rewrite_of`; in `catalog.links` und `catalog.section_terms` die
Spalte `bundle_id` der Quelle. Wo §9.2 und §9.5 sich unterscheiden, gilt
§9.5.

**Fünf Grundsätze, die im SQL sichtbar sind:**

1. **Keine Prüfung der Werte aus den Dateien** (kein `CHECK` auf
   `validity`, `classification` …). Die Datenbank ist abgeleitet (§8,
   Regel 1). Eine Datei mit einem falschen Wert steht trotzdem in git; der
   Indexdienst muss sie aufnehmen und den Fehler im Betriebsprotokoll melden,
   statt am `CHECK` zu scheitern und den ganzen Durchgang abzubrechen. Die
   Prüfung der Werte bleibt dort, wo heute: beim Schreiben
   (`runCommitGate`).
2. **Fremdschlüssel nur nach oben** (Abschnitt → Notiz → Repo), mit
   `ON DELETE CASCADE`. Löscht der Indexdienst eine Notiz, verschwinden ihre
   Abschnitte, Kanten und Begriffe mit. Kein Fremdschlüssel auf das Ziel
   einer Kante (§9.2).
3. **`bundle_id` in jeder Tabelle, die Abschnitte liefert,** nie leer
   (`''` ausserhalb jedes Bundles), damit jede Abfrage die lesbaren Bundles
   direkt filtern kann (ADR 0009) und der Stolperdraht-Test (ADR 0022) sie
   findet.
4. **Leer heisst `NULL`,** ausser bei `bundle_id` (wie heute in `docs`).
5. **Schreiben nur der Indexdienst.** Leserollen bekommen `SELECT` auf
   benannte Tabellen, nie auf `cache`.

```sql
-- =====================================================================
-- Schema public: in JEDER Datenbank (eine je Trust Space).
-- Bestehend: taflux_meta, docs (je Bundle eine Partition), edges.
-- Neu: meta_files, term_usage.
-- =====================================================================

-- Bestehend, nur zur Erinnerung. Eine Zeile.
-- indexed_commit: Merker «gelesen bis Commit X» für das Haupt-Repo.
-- Endpunkte lesen ihn, um zu sagen, wie alt ihre Antwort ist (§8, Regel 5).
--   taflux_meta(only_row, version, dimension, layout, indexed_commit)

-- Neu. Die Metadaten, die ein Endpunkt ohne Ordner braucht (§2.4).
-- Nur Dateien aus der festen Liste in §2.4; der Indexdienst schreibt keine
-- andere. Ein Test vergleicht die Liste mit dem, was die Werkzeuge lesen.
CREATE TABLE meta_files (
  path    text PRIMARY KEY,   -- Pfad im Haupt-Repo, z. B. 'schema/vocabulary.md'
  content text NOT NULL,      -- Inhalt; 'schema/repo.md' neu erzeugt, nur zwei Felder
  commit  text NOT NULL       -- Commit, aus dem der Inhalt stammt
);

-- Neu. Verwendung der Begriffe, gezählt NUR über die Abschnitte, die dieser
-- Trust Space zulässt (§6, Frage 7; §9.4). Darum hier und nicht im
-- Abschnittsverzeichnis: Eine Zahl über den ganzen Bestand verriete einem filternden
-- Trust Space, wie oft ein Begriff in Bundles steht, die er nicht sehen darf.
-- Der Indexdienst ändert die Zahlen bei jedem Commit nur um die Begriffe der
-- geänderten Abschnitte. Fehlt eine Zeile, ist die Zahl 0.
CREATE TABLE term_usage (
  kind  text    NOT NULL,     -- 'type', 'tag' oder 'relation'
  term  text    NOT NULL,     -- Begriff, so wie im Vokabular
  count integer NOT NULL CHECK (count > 0),
                              -- CHECK hier erlaubt: die Zahl berechnet der
                              -- Indexdienst selbst, sie kommt aus keiner Datei.
                              -- 0 wird gelöscht, nicht gespeichert.
  PRIMARY KEY (kind, term)
);

-- =====================================================================
-- Schema catalog: NUR in der Datenbank des geschlossenen Trust Space.
-- Das Abschnittsverzeichnis aller Abschnitte, für die Abläufe des Servers (§3.4)
-- und den Editor (§3.5). Inhalt ist vollständig aus git ableitbar (§8).
-- =====================================================================
CREATE SCHEMA catalog;

-- Die gelesenen git-Repos. Heute 'main' und je Trust Space mit Agent ein
-- Eingangs-Repo; später vielleicht ein Repo je Bundle.
CREATE TABLE catalog.repos (
  repo_id        text PRIMARY KEY,           -- 'main', 'inbox-cloud', …
  kind           text NOT NULL,              -- 'main' oder 'inbox'
  trust_space    text,                       -- bei 'inbox': zu welchem Trust Space;
                                             -- bei 'main': NULL
  indexed_commit text                        -- Merker für dieses Repo; NULL bis
                                             -- zum ersten Durchgang
);

-- Je Datei eine Zeile.
CREATE TABLE catalog.notes (
  note_id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                                             -- interne Nummer; nur für die
                                             -- Verbindung der Tabellen, nie
                                             -- nach aussen gegeben
  repo_id      text NOT NULL REFERENCES catalog.repos ON DELETE CASCADE,
  path         text NOT NULL,                -- Pfad im Repo
  bundle_id    text NOT NULL DEFAULT '',     -- '' ausserhalb jedes Bundles
  title        text NOT NULL,                -- erste Überschrift
  type         text,                         -- Typ im Kopf der Notiz
  proposal_for text,                         -- nur bei einem Vorschlag (§2.6):
                                             -- 'bnd_…:sec-…' des Abschnitts,
                                             -- den er ändern will
  blob         text NOT NULL,                -- Kennung des Inhalts in git
                                             -- (git ls-tree). Prüflauf auf
                                             -- Abweichungen: §8, Regel 3
  commit       text NOT NULL,                -- Commit, bei dem gelesen
  UNIQUE (repo_id, path)
);
CREATE INDEX notes_bundle   ON catalog.notes (bundle_id);
CREATE INDEX notes_proposal ON catalog.notes (proposal_for)
  WHERE proposal_for IS NOT NULL;           -- «gibt es schon einen Vorschlag
                                             -- zu diesem Abschnitt?» (§6, Frage 2)

-- Je Abschnitt eine Zeile. Zugleich die Nachschlagetabelle
-- «Abschnitt-ID → Datei» (über note_id → notes.path).
-- Die Spalten des Zustands sind eine Abschrift des Kopfs der Datei.
-- Nicht abgeschrieben, weil kein Ablauf danach sucht: sources, monitor,
-- frame, ai_review, proposed_changes, retention. Wer sie braucht, liest
-- die Datei.
CREATE TABLE catalog.sections (
  note_id        bigint NOT NULL REFERENCES catalog.notes ON DELETE CASCADE,
  section_id     text   NOT NULL,            -- 'sec-…'
  bundle_id      text   NOT NULL,            -- wie bei der Notiz, hier
                                             -- wiederholt (Grundsatz 3)
  position       integer NOT NULL,           -- Reihenfolge in der Notiz, ab 0
  depth          integer NOT NULL,           -- Ebene der Überschrift (2 = '##')
  title          text    NOT NULL,           -- Überschrift ohne Marke {#sec-…}
  body           text    NOT NULL,           -- Text ohne Überschrift; für Listen,
                                             -- Vorschau und Wortsuche

  -- Zustand (Kopf der Datei, taflux.sections[])
  type           text,                       -- Typ des Abschnitts
  validity       text NOT NULL,              -- 'current' | 'superseded' | 'retired'
  superseded_by  text,                       -- bei 'superseded': 'sec-…' oder
                                             -- 'bnd_…:sec-…' (Vorrang, Ablösen)
  tier           text NOT NULL,              -- 'binding' | 'recommended' | 'informational'
  classification text NOT NULL,              -- 'public' | 'internal' | 'confidential' | 'secret'
  classification_confirmed_at timestamptz,   -- NULL: Stufe noch geraten;
                                             -- filternde Trust Spaces lassen
                                             -- den Abschnitt dann weg
  curation       text NOT NULL,              -- 'human_only' | 'human_on_doubt' | 'ai_curated'
  owner          text,                       -- Rolle oder Team; NULL: aus defaults
  review_interval text,                      -- gültiges Intervall, schon aus
                                             -- Abschnitt, defaults, Typ aufgelöst

  -- Abgeleitet beim Lesen (wie heute in docs)
  trust          text NOT NULL,              -- 'confirmed' | 'confirmed_other_text' | 'unconfirmed'
  okf            text NOT NULL,              -- 'unverified' | 'machine-confirmed' | 'human-reviewed'
  fingerprint    text NOT NULL,              -- Fingerabdruck des Texts (ADR 0019, 0020)

  -- Ereignisse (je das letzte; die ganze Liste steht in der Datei)
  quarantine_by   text,                      -- Absender; NULL ohne Quarantäne
  quarantine_at   timestamptz,
  reopened_reason text,                      -- 'interval' | 'source' | … | 'request'
  reopened_at     timestamptz,
  verified_by     text,                      -- letzte Bestätigung, 'human:…'
  verified_at     timestamptz,
  last_change_by   text,                     -- last_change (ADR 0020)
  last_change_at   timestamptz,
  last_change_hash text,
  agent_rewrite_of text,                     -- Feld 'previous': Commit, dessen
                                             -- Text ein Agent ersetzt hat, bis
                                             -- ein Mensch verglichen hat

  PRIMARY KEY (note_id, section_id)
  -- Nicht (section_id) allein: Doppelte IDs sind ein Fehler im Bestand.
  -- Mit note_id im Schlüssel nimmt der Indexdienst beide auf und meldet
  -- das Doppel, statt abzubrechen (§9.2).
);
-- Abschnitt-ID → Datei; auch «ist diese ID schon vergeben?» (Ablösen)
CREATE INDEX sections_id      ON catalog.sections (section_id);
-- Listen im Editor und Prüfliste: immer zuerst nach Bundle gefiltert
CREATE INDEX sections_bundle  ON catalog.sections (bundle_id, validity, trust);
-- Quarantäne zählen und auflisten (§3.4)
CREATE INDEX sections_quar    ON catalog.sections (quarantine_by, quarantine_at)
  WHERE quarantine_by IS NOT NULL;
-- Prüfzyklus: fällige Abschnitte (ADR 0023)
CREATE INDEX sections_due     ON catalog.sections (bundle_id, verified_at)
  WHERE validity = 'current';
-- Wortsuche als Teil des Worts («Bahn» findet «Bahnreisen», §3.3).
-- Braucht pg_trgm; zu prüfen, ob im Abbild docker/postgres enthalten.
CREATE INDEX sections_words   ON catalog.sections
  USING gin ((title || ' ' || body) gin_trgm_ops);

-- Kanten (Kopf der Datei) und Verweise (im Text), je Richtung abfragbar.
CREATE TABLE catalog.links (
  note_id        bigint NOT NULL REFERENCES catalog.notes ON DELETE CASCADE,
                                             -- Notiz der Quelle
  src_section_id text   NOT NULL,            -- Abschnitt der Quelle
  src_bundle_id  text   NOT NULL,            -- Bundle der Quelle (Grundsatz 3)
  kind           text   NOT NULL,            -- 'edge' (Kopf) oder 'reference' (Text)
  rel            text,                       -- Art der Kante, z. B. 'refines';
                                             -- bei 'reference' NULL
  state          text,                       -- 'proposed' | 'confirmed' | 'removed'
  origin         text,                       -- 'structure' | 'text' | 'stored'
  dst_bundle_id  text,                       -- Bundle des Ziels; NULL: im
                                             -- selben Bundle oder unbekannt
  dst_section_id text   NOT NULL             -- Abschnitt des Ziels
  -- Kein Fremdschlüssel auf das Ziel: es kann in einem anderen Repo liegen,
  -- noch nicht gelesen sein oder fehlen (dann ist es ein toter Verweis,
  -- den eine Abfrage finden soll, nicht die Datenbank verhindern).
  -- Kein Schlüssel: dieselbe Kante zweimal im Kopf ist ein Fehler im
  -- Bestand, den der Indexdienst meldet, nicht verschluckt.
);
-- «Wer zeigt hierher?» (Verschieben, Ablösen, Vorrang)
CREATE INDEX links_dst ON catalog.links (dst_section_id);
-- «Wohin zeigt dieser Abschnitt?»
CREATE INDEX links_src ON catalog.links (note_id, src_section_id);

-- Wo welcher Begriff verwendet wird. Grundlage für term_usage, für
-- «Klick auf die Zahl zeigt die Stellen» und für Umbenennen und
-- Zusammenlegen (§9.4).
CREATE TABLE catalog.section_terms (
  note_id    bigint NOT NULL REFERENCES catalog.notes ON DELETE CASCADE,
  section_id text,                           -- NULL: Kopf der Notiz (Typ, Tags
                                             -- der Datei)
  bundle_id  text NOT NULL,                  -- Grundsatz 3
  kind       text NOT NULL,                  -- 'type', 'tag' oder 'relation'
  term       text NOT NULL
);
CREATE INDEX section_terms_term ON catalog.section_terms (kind, term, bundle_id);
CREATE INDEX section_terms_note ON catalog.section_terms (note_id);

-- =====================================================================
-- Schema cache: NUR in der Datenbank des geschlossenen Trust Space.
-- Überlebt das Löschen von public und catalog (§9.3).
-- =====================================================================
CREATE SCHEMA cache;

-- Heute als public.embeddings; wird verschoben, sonst unverändert.
CREATE TABLE cache.embeddings (
  input_hash   text    NOT NULL,             -- SHA-256 genau des Texts, der
                                             -- ans Modell geht
  model        text    NOT NULL,             -- Name des Modells / Länge der Vektoren
  prep_version integer NOT NULL,             -- Version der Aufbereitung des Texts
  vector       halfvec NOT NULL,             -- verrät Bedeutung, teils Wortlaut
                                             -- (§9.3): nie für Leserollen
  PRIMARY KEY (input_hash, model, prep_version)
);
-- Kein Löschen alter Zeilen geplant. Wächst mit jeder Fassung jedes
-- Abschnitts; bei Bedarf ein Aufräumlauf «nicht mehr verwendet seit …».

-- =====================================================================
-- Rechte. <reader> ist die Leserolle der Datenbank (heute: Name der
-- Datenbank, READER_RIGHTS_SQL in postgres-index.ts, Zeile 1214).
-- Die Liste ist bewusst aufgezählt, nicht «alle Tabellen» (ADR 0022).
-- =====================================================================
REVOKE ALL ON ALL TABLES IN SCHEMA public  FROM <reader>;
GRANT  SELECT ON docs, edges, taflux_meta, meta_files, term_usage TO <reader>;

-- nur im geschlossenen Trust Space:
GRANT  USAGE  ON SCHEMA catalog TO <reader>;
GRANT  SELECT ON catalog.repos, catalog.notes, catalog.sections,
                 catalog.links, catalog.section_terms TO <reader>;
REVOKE ALL    ON SCHEMA cache FROM <reader>;  -- nur der Indexdienst
```

*Geprüft am 2026-11-19:* Das SQL läuft ohne Fehler auf PostgreSQL 16 mit
pgvector 0.8 und `pg_trgm` in der Arbeitsumgebung (die bestehenden Tabellen
als Platzhalter). Eine Probe bestätigt das Mitlöschen: Repo gelöscht →
Notiz und Abschnitt weg.

*Geprüft am 2026-11-20 im Abbild `docker/postgres`* (PostgreSQL 18.7,
pgvector 0.8.7, `pg_trgm` 1.6; bestehende Tabellen wieder als Platzhalter,
`<reader>` als Rolle `taflux_reader`): Das SQL läuft ohne Fehler. Die
Wortsuche findet «Bahnreisen» mit «Bahn». Repo gelöscht → Notiz und
Abschnitt weg. Die Leserolle liest `catalog.sections` und `meta_files`; auf
`cache.embeddings` bekommt sie «permission denied».

**Wer welche Tabelle braucht:**

| Tabelle | Indexdienst | Server des Editors | Cloud-Endpunkt | Editor (über den Server) |
| --- | --- | --- | --- | --- |
| `docs`, `edges` | schreibt | sucht | sucht (eigene Datenbank) | Suche |
| `meta_files` | schreibt | – (hat den Ordner) | liest | – |
| `term_usage` | schreibt | liest | liest (eigene Zahl) | Liste der Begriffe |
| `catalog.*` | schreibt | liest | **kein Zugang** | Listen, Prüfliste, Stellen |
| `cache.embeddings` | liest, schreibt | – | – | – |

**Offene Punkte für die Diskussion:**

1. **`catalog.sections` je Bundle aufteilen** (wie `docs`)? *Empfehlung:*
   nicht am Anfang. Die Indizes beginnen mit `bundle_id`; aufteilen erst,
   wenn eine Messung es verlangt.
2. **Text doppelt** (`docs.body` und `catalog.sections.body`, im
   geschlossenen Trust Space): bewusst, zurückgestellt in
   [`further_dev/text-nur-einmal-in-der-datenbank.md`](../further_dev/text-nur-einmal-in-der-datenbank.md).
3. **Geschichte** (alle Bestätigungen, alle Wiedereröffnungen): nur das
   jeweils letzte Ereignis steht im Abschnittsverzeichnis. *Empfehlung:* so lassen;
   die Geschichte steht in der Datei und in git.
4. **Aufräumen im Zwischenspeicher der Vektoren:** *Empfehlung:* erst bauen,
   wenn die Grösse stört; dann Spalte `last_used_at`.
5. **Namen:** `agent_rewrite_of` statt des Feldnamens `previous` aus der
   Datei, weil `previous` allein in einer Tabelle nichts sagt. Alle anderen
   Spalten heissen wie im Kopf der Datei oder wie heute in `docs`.

<a id="tfx-15f5023"></a>
## 10. Messung: `git grep` bei 250 000 Dateien

*Gemessen am 2026-11-19 in der Arbeitsumgebung (2 Kerne, Linux, git 2.43).
Künstlicher Bestand: 100 Bundles zu 2 500 Notizen, je 6 Abschnitte mit
150 Wörtern, Kopf mit Typ und Tags, ein Verweis je Abschnitt; 250 000
Dateien, 2,3 GB Text, ein Commit, `feature.manyFiles`. «Kalt» heisst: der
Dateicache des Betriebssystems geleert.*

| Frage | Bereich | Dauer | Treffer |
| --- | --- | --- | --- |
| Begriff (Tag) | alle Dateien, Arbeitsbaum, kalt | 11,4 s | 24 959 Dateien |
| Begriff (Tag) | alle Dateien, Arbeitsbaum, warm | 1,7 s | 24 959 Dateien |
| Begriff (Tag) | alle Dateien, committeter Stand (`HEAD`) | 9,4–19,5 s | 24 959 Dateien |
| Begriff (Tag) | ein Bundle (2 500 Dateien), kalt | 0,18 s | 255 Dateien |
| Begriff (Tag) | ein Bundle, warm | 0,05 s | 255 Dateien |
| eine Abschnitt-ID | alle Dateien, Arbeitsbaum, warm | 1,7 s | 1 Datei |
| eine Abschnitt-ID | alle Dateien, `HEAD` | 9,3 s | 1 Datei |
| alle vergebenen IDs | alle Dateien, Arbeitsbaum, warm | 3,9 s | 1,5 Mio. |
| Verweise in ein Bundle | alle Dateien, Arbeitsbaum, warm | 1,5 s | 14 624 |
| `git ls-tree -r HEAD` (Kennungen aller Dateien) | alle | 0,08 s | 250 000 |
| `git rev-parse HEAD` | – | 0,00 s | – |

**Was daraus folgt:**

- **Je Bundle spart es zwei Grössenordnungen** (0,05 statt 1,7 s warm).
  Das hilft aber nur bei Fragen, die in einem Bundle bleiben. Begriffe gelten
  für alle Bundles, Abschnitt-IDs sind über alle eindeutig, Verweise kommen
  aus jedem Bundle. Für diese Fragen muss `git grep` alle Dateien lesen, auch
  mit einem Repo je Bundle; dann eben in 100 Repos nacheinander oder
  nebeneinander, mit derselben Menge Arbeit.
- **Über alle Dateien** dauert es 2 bis 12 Sekunden im Arbeitsbaum, 9 bis
  20 Sekunden über den committeten Stand. Für `list_vocabulary`, das bei
  jedem Aufruf zählt, ist das zu langsam. Darum das Abschnittsverzeichnis mit
  `section_terms` und `term_usage` (§9.2).
- **`git grep` bleibt Rückfallebene,** nicht Hauptweg: für den Fall, dass
  das Abschnittsverzeichnis nicht erreichbar ist, und für Abläufe, die selten sind und
  einige Sekunden vertragen.
- **Nur den Kopf der Dateien zu lesen,** wo die Begriffe stehen, ändert die
  Grössenordnung nicht: kalt kostet das Öffnen der Dateien (§9.4).
- **`git ls-tree` ist billig** (0,08 s): Der Prüflauf auf Abweichungen
  (§8, Regel 3) kostet fast nichts.
- Ein Server mit mehr Kernen ist schneller; `git grep` nutzt alle Kerne. Die
  Verhältnisse gelten trotzdem.
