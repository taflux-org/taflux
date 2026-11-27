# Entwurf: Auslöser für den rollierenden Prüfzyklus, Takt für den Index

*Entwurf vom 2026-11-19. Betrifft `todo.md` §B, die zwei offenen Punkte
vor der ersten Kundeninstallation mit zwei Trust Spaces. Nachgesehen im Code
an diesem Tag.*

*Entschieden und gebaut am selben Tag nach den Empfehlungen, mit einer
Abweichung: Das Werkzeug `run_review_cycle` (§1.6, Punkt 4) kam gleich mit,
nicht später. Der Entscheid steht in ADR 0023; der Text unten ist der
Stand der Besprechung.*

## 0. Kurz

| Frage | Empfehlung |
| --- | --- |
| Wer löst den rollierenden Prüfzyklus aus? | Der Server des Editors, einmal täglich in der Nacht, unter derselben Schreibsperre wie jeder Schreibvorgang. Kein Cron ausserhalb. |
| Wie viele Abschnitte öffnet ein Lauf? | So viele, dass je **Bundle** höchstens N Abschnitte offen sind, die der Zyklus geöffnet hat und noch niemand wieder bestätigt hat (Vorgabe N = 10). Das ist die Rückkopplung aus dem Konzept; gebaut ist heute nur eine feste Zahl je Lauf. |
| Welcher Takt für `rebuild_index`? | Keiner. Mit PostgreSQL und Indexdienst (die Vorgabe im Compose) ist er schon heute unnötig. Für SQLite: Vor einer Suche fragt der Server git nach dem neuesten Commit. Ist er neu, liest der Server die seither geänderten Notizen in seinen Index ein. |

<a id="tfx-02c21e4"></a>
## 1. Der rollierende Prüfzyklus

### 1.1 Was es gibt (nachgesehen 2026-11-19)

- `selectDue` (`knowledge-store/src/lifecycle.ts`) findet die überfälligen
  Abschnitte: bestätigt, `stale_after` in der Vergangenheit. Die ältesten
  zuerst.
- `reviewCycleOp` (`mcp-server/src/operations/runs.ts`) öffnet davon
  höchstens `cap` wieder (`reopened: { reason: interval }`), ein Commit je
  Datei, Autor `process:taflux-review-cycle`. Ein wiedereröffneter
  Abschnitt gilt als unbestätigt und verlässt damit den Cloud-Index, bis
  jemand ihn wieder bestätigt.
- Aufgerufen wird `reviewCycleOp` heute nur beim Erzeugen der Demo
  (`demo/generate.ts`). Es gibt kein Werkzeug, keinen Befehl und keinen
  Zeitplan.

### 1.2 Was das Konzept verlangt und was fehlt

Das Konzept (Abschnitt «Veraltung: ereignisgesteuert, quellgesteuert,
rollierend») verlangt eine **Rückkopplung**: Ein Lauf öffnet so viele der
ältesten Abschnitte, dass der offene Prüfbestand eine Obergrenze nicht
überschreitet. Wird wenig geprüft, pausiert der Zyklus; sonst würde mit der
Zeit alles unbestätigt und der Cloud-Index leer.

**Befund:** Gebaut ist eine feste Zahl je Lauf (`cap`), keine Obergrenze des
offenen Bestands. Liefe der Zyklus täglich mit `cap = 20` und niemand prüft,
wären nach einem Monat 600 Abschnitte offen und aus der Cloud verschwunden.
Genau das soll die Rückkopplung verhindern.

### 1.3 Beispiel

Angenommen, ein Bundle `vorlagen` hat 40 bestätigte Abschnitte mit
`review_interval: 3M`, und im März laufen 25 davon ab (Zahlen erfunden).

- **Heute gebaut, täglich gestartet mit `cap = 10`:** Am ersten Tag öffnet
  der Lauf 10, am zweiten 10 weitere, am dritten die letzten 5. Prüft
  niemand, sind alle 25 nach drei Tagen aus der Cloud.
- **Empfohlen, Obergrenze 10 je Bundle:** Am ersten Tag öffnet der Lauf 10.
  Am zweiten Tag sind noch 10 offen, also öffnet er keinen. Bestätigt
  jemand 4, öffnet der nächste Lauf 4 neue. Der offene Bestand bleibt bei
  10, und die Cloud verliert höchstens 10 Abschnitte dieses Bundles auf
  einmal.

### 1.4 Wer den Lauf startet

| Möglichkeit | Bewertung |
| --- | --- |
| **(a) Der Server des Editors, mit eigenem Zeitgeber** | **Empfohlen.** Er schreibt ohnehin ins Repository (Betriebsregel: nur der taflux-Server schreibt). Er hält die Schreibsperre (ADR 0006), sodass der Lauf nie mit einem Speichern einer Person zusammenstösst. Es braucht keinen weiteren Dienst und keine weiteren Zugangsdaten. |
| (b) Ein Cron-Dienst im Compose, der einen Befehl `taflux review-cycle` aufruft | Ein weiterer Container mit Schreibzugriff auf den Ordner, ein weiterer Prozess, der die Sperrdatei kennen muss. Mehr Teile für dasselbe Ergebnis. |
| (c) Der Indexdienst, der ohnehin alle 5 Minuten nachsieht | Abgelehnt: Der Indexdienst liest nur (ADR 0007). Liesse man ihn ins Repository schreiben, verlöre er genau die Eigenschaft, für die er gebaut wurde. |
| (d) Nur von Hand, über ein Werkzeug für admin | Zu wenig allein: Ein Zyklus, den man vergessen kann, findet stille Veraltung nicht. Als Ergänzung sinnvoll (§1.6, Punkt 4). |

<a id="tfx-def55e5"></a>
### 1.5 Bessere Idee: Obergrenze je Bundle statt für das ganze Repository

Seit ADR 0014 hat jedes Bundle eigene Bestätigende (confirmer). Mit **einer**
Obergrenze für das ganze Repository würde ein Team, das nicht prüft, den
Zyklus für alle anderen anhalten: Das Bundle `personal` füllt die
Obergrenze, und in `vorlagen` öffnet sich nichts mehr, obwohl dort fleissig
geprüft wird.

Mit einer Obergrenze **je Bundle** regelt jedes Team seinen eigenen Umlauf.
Prüft die Geschäftsleitung nicht, pausiert nur `personal`, und das sieht
man dort.

Gezählt wird, was der Zyklus selbst geöffnet hat und noch niemand wieder
bestätigt hat (`reopened.reason: interval`, jünger als die letzte
Bestätigung). Nicht gezählt werden neue, nie geprüfte Abschnitte und
Importe: Sonst hielte ein grosser Import den Zyklus monatelang an, und die
Rückkopplung soll den Zyklus an das Prüfen binden, nicht an das Schreiben.

### 1.6 Empfehlung im Einzelnen

1. **Rückkopplung bauen:** `selectDue` bekommt die Obergrenze je Bundle und
   zählt den offenen Bestand selbst (rein, testbar als Tabelle). Vorgabe
   10, einstellbar mit `TAFLUX_REVIEW_CYCLE_CAP`.
2. **Zeitgeber im Server des Editors:** einmal täglich um 03:00 Ortszeit des
   Servers. Ein- und ausgeschaltet mit `TAFLUX_REVIEW_CYCLE=on`. Im Compose
   nur beim Dienst `taflux-editor` eingeschaltet, sonst aus, damit nie zwei
   Prozesse den Zyklus laufen lassen. Ein verpasster Lauf (Server aus) wird
   nicht nachgeholt; am nächsten Tag ist die Lage dieselbe.
3. **Jeder Lauf ist eine Zeile im Audit-Log**, auch ein Lauf, der nichts
   öffnet («geprüft, nichts fällig» ist eine andere Aussage als «nicht
   gelaufen»).
4. **Ein Werkzeug für admin, `run_review_cycle`**, mit `dry_run`: zeigt, was
   ein Lauf jetzt öffnen würde, und startet ihn auf Wunsch sofort. Nützlich
   beim Einrichten, um das Intervall zu besprechen (Konzept: «gehört in das
   Einrichtungsgespräch»). Neues Werkzeug = sicherheitskritische Stelle
   ([`arbeitsweise.md`, «Sicherheitskritische Stellen»](../arbeitsweise.md#tfx-4f13e81)), darum hier zur Bestätigung.
5. **Die Warteschlange** (`list_review_queue`) bleibt, wie sie ist: Was der
   Zyklus öffnet, ist unbestätigt und steht deshalb ohnehin darin, unter
   «Wiedereröffnet». Der Stichtag `since` bleibt für die Frage «was ist seit
   Datum X nicht mehr bestätigt»; er ist keine Frist und muss nicht gegen
   `stale_after` getauscht werden.

**Grösse:** mittel, eine Runde. Punkt 4 kann später kommen.

## 2. Takt für `rebuild_index`

### 2.1 Was die Frage war

`todo.md` §B und `betrieb-container.md` §11: «Ein inkrementeller
Schreibvorgang aktualisiert nur den Index seines eigenen Raums; die Indizes
der anderen Dienste sind bis zum nächsten `rebuild_index` veraltet.» Wer
wann `rebuild_index` aufruft, hatte niemand festgelegt.

### 2.2 Befund: Mit PostgreSQL ist die Frage schon gelöst

Seit dem Indexdienst (ADR 0007, 2026-11-16) gilt im Compose-Betrieb:

- Jeder Schreibvorgang meldet seinen Commit an den Indexdienst
  (`POST /changed`). Der liest etwa 2 Sekunden später den neuen Stand und
  aktualisiert **alle** Trust Spaces, jeden in seiner eigenen Datenbank
  (`indexer/indexer.ts`, `pass` und `passFor`).
- Zusätzlich sieht er alle 5 Minuten selbst nach, für Commits, die an
  taflux vorbei entstanden sind.
- Die Endpunkte lesen nur und schreiben nie in einen Index.

Damit ist kein Index länger als einige Sekunden veraltet, und die Vorfrage
«darf ein Dienst in den Index eines Raums schreiben, den er nicht lesen
darf?» stellt sich nicht: Nur der Indexdienst schreibt, und er darf alles
lesen. `todo.md` §B und `betrieb-container.md` §11 beschreiben den Stand
vor dem 2026-11-16.

### 2.3 Was bleibt: Betrieb mit SQLite

> **Entfallen seit 2026-11-20.** SQLite gibt es nicht mehr; jeder Betrieb
> hat PostgreSQL und einen Indexdienst, der allein schreibt
> ([`entwurf/cloud-endpunkt-und-verzeichnis.md`](cloud-endpunkt-und-verzeichnis.md) §1.3, ADR 0007, 0028). Der
> Rest dieses Abschnitts und Punkt 4 in §3 beschreiben den Stand davor.

Ohne PostgreSQL baut jeder Prozess seinen eigenen Index in SQLite, beim
ersten Gebrauch aus dem Ordner. Danach schreibt er nur die Änderungen in
seinen Index, die er selbst gemacht hat. Beispiel: Andrea ändert im Editor
einen Abschnitt. Der Index des Editors kennt den neuen Text, der Index des
lokalen Agenten nicht; der Agent findet bis zu einem Neustart oder
`rebuild_index` den alten Text.

| Möglichkeit | Bewertung |
| --- | --- |
| (a) Takt festlegen, z. B. `rebuild_index` stündlich | Bis zu einer Stunde veraltet; ein ganzer Neuaufbau kostet bei grossen Beständen Minuten. |
| **(b) Jeder Prozess fragt vor der Suche git nach neuen Commits** | **Empfohlen.** Vor einer Suche fragt der Server git nach dem neuesten Commit (`HEAD`). Ist es derselbe, den sein Index zuletzt gelesen hat, sucht er sofort. Ist er neu, fragt er git, welche Dateien sich seither geändert haben (`git diff` zwischen den zwei Commits), liest nur diese neu in seinen Index ein und sucht dann; so arbeitet auch der Indexdienst. Kosten: ein Aufruf von git, wenige Millisekunden. Jeder Prozess schreibt nur in seinen eigenen Index. |
| (c) Mehrere Trust Spaces nur mit PostgreSQL erlauben | Als Regel richtig (§2.4), löst aber den Fall «Editor und lokaler Agent im selben Raum, beide mit SQLite» nicht. |

### 2.4 Empfehlung im Einzelnen

1. **Vor einer Suche fragt der Server git nach neuen Commits und liest
   geänderte Notizen ein** (§2.3 b). Dann gibt es keinen Takt mehr, weder
   mit PostgreSQL noch mit SQLite. **Grösse:** klein bis mittel.
2. **Doku:** Zwei Trust Spaces in einer Kundeninstallation nur mit
   PostgreSQL und Indexdienst (`INSTALL.md`, `betrieb-container.md`). SQLite
   bleibt für Entwicklung, Tests und die Einzelperson (ADR 0016).
3. `todo.md` §B und `betrieb-container.md` §11 nachführen.

### 2.5 Nebenbefund: Kommentar in `compose.yaml` stimmt nicht

Der Kommentar beim Dienst `taflux-editor` sagt, der Weg zurück auf SQLite
sei «die zwei Zeilen `TAFLUX_INDEX` und `TAFLUX_PG_URL` entfernen und
`depends_on` streichen — mehr ist es nicht». Der Dienst bekommt aber auch
`TAFLUX_INDEXER_URL` (über `*indexer-client`), und mit dieser Angabe ohne
`TAFLUX_INDEX=postgres` verweigert der Server den Start
(`indexer/client.ts`, `indexerClientFromEnv`). *Empfehlung:* den Kommentar
um «und `*indexer-client` aus der Liste nehmen» ergänzen. Nicht ausprobiert;
gefunden beim Lesen.

## 3. Was zu entscheiden ist

1. Zyklus im Server des Editors, täglich 03:00, mit Obergrenze **je Bundle**
   (§1.4 a, §1.5)?
2. Gezählt nur, was der Zyklus selbst geöffnet hat (§1.5)?
3. Werkzeug `run_review_cycle` für admin, jetzt oder später (§1.6, Punkt 4)?
4. Mit SQLite fragt der Server vor einer Suche git nach neuen Commits und
   liest geänderte Notizen ein (§2.3 b); zwei Trust Spaces nur mit
   PostgreSQL (§2.4, Punkt 2)?
5. Kommentar in `compose.yaml` korrigieren (§2.5)?
