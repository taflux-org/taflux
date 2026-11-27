# `delivery_omissions`: was nicht aus git kommt, wie es gesichert wird, Datenschutz

Stand 2026-11-27: Was nach einem Neuaufbau gilt, ist entschieden (siehe
«Sicherung»); gebaut ist nichts. Der Abschnitt «Was bei einem Neuaufbau
verloren geht» ist am selben Tag nach dem Code berichtigt. Aufgefallen bei der
Frage, ob sich die Datenbanken vollständig aus git neu aufbauen lassen
(ADR 0025: «jederzeit aus git neu aufzubauen»).

## Was die Tabelle ist

Jeder Suchindex eines filternden Raums (zum Beispiel `cloud`) hat eine
Tabelle `delivery_omissions` (`retrieval/src/postgres-index.ts`). Sie hält
je Auslieferung fest, wie viele Abschnitte der Endpunkt zurückgehalten hat:

| Spalte | Inhalt |
| --- | --- |
| `delivery_id` | `dlv-` und 12 zufällige Hex-Zeichen (`newDeliveryId`, `mcp-server/src/delivery.ts`) |
| `kind` | `confidentiality` oder `contradiction` |
| `withheld` | eine Zahl |
| `checked` | ob gezählt wurde |
| `at` | Zeitpunkt |

**Wer schreibt was wann wohin** (`mcp-server/src/indexer/deferred-counts.ts`):

1. Der Endpunkt des filternden Raums beantwortet eine Suche und schreibt
   je Frage eine Zeile in `count-requests.jsonl` im Audit-Ordner.
2. Der Indexdienst liest diese Datei alle 0,5 s, zählt in der
   geschlossenen Datenbank, schreibt die Kennungen der zurückgehaltenen
   Abschnitte ins Audit-Log (Datei) und **nur die Zahlen** in
   `delivery_omissions`.
3. Der Endpunkt wartet höchstens 2 s auf diese Zeile. Später liest
   `get_delivery_status` sie.

Die Zeilen entstehen also aus Anfragen zur Laufzeit, nicht aus den Notizen.
Ein Neuaufbau aus git erzeugt sie nicht.

## Was bei einem Neuaufbau verloren geht

**Nur wenn die Datenbank selbst verloren ist.** `rebuild_index` leert die
Tabelle nicht: Beim Neuaufbau verwirft der Server nur die Tabellen `docs`,
`edges`, `meta_files` und `term_usage` (`retrieval/src/postgres-index.ts`,
Zeilen 442–445). Fehlt aber die ganze Datenbank (zum Beispiel weil ihr
Docker-Volume gelöscht wurde) und baut der Server sie aus `./bundle` neu
auf, legt er `delivery_omissions` leer an (Zeile 556), und die Zahlen
früherer Auslieferungen sind weg. Am Wissen geht nichts verloren.

**Wo die Tabelle gelesen wird, und was ihr Fehlen bewirkt** (nach dem Code;
der dritte Punkt mit einem Wegwerf-Test belegt):

- Der Endpunkt des filternden Raums wartet nach einer Suche höchstens 2 s
  auf die Zahl (`indexer/deferred-counts.ts`, `ask`).
- `get_delivery_status` liest die Tabelle nur, wenn derselbe laufende
  Prozess die Auslieferung noch im Speicher hat und die Zahl in diesen
  2 s nicht kam (`tools/deliveries.ts`, ab Zeile 111). Fehlt die Zeile,
  meldet er «could not be determined».
- Kennt der Prozess die Auslieferung nicht (etwa nach einem Neustart),
  liest `get_delivery_status` das Audit-Log und nicht die Tabelle
  (`tools/deliveries.ts`, ab Zeile 73). Das Ergebnis meldet dann immer
  «geprüft» (`checked: true`, Zeile 94), auch wenn im Log keine Zeile zur
  Auslassung steht. Belegt mit einem Wegwerf-Test am 2026-11-27: Eine
  Auslieferung, für die nur die Zeile `delivery` im Log steht, meldet nach
  einem Neustart `checked: true` und `withheld: 0`. Das ist derselbe Fehler
  wie in `todo.md`, «Top 10 dringend», Punkt 6.
- `get_delivery_status` ist nur für Menschen registriert, nicht an
  Endpunkten für Modelle (`tools/deliveries.ts`, Zeile 61). Ob ein Mensch
  es im Betrieb mit Docker überhaupt am Endpunkt des filternden Raums
  aufruft, ist ungeprüft. Davon hängt ab, ob die Tabelle dort je gelesen
  wird.

## Sicherung: das Audit-Log ja, die Zahlen nicht

Nach [`betrieb-container.md`](../betrieb-container.md), «Was gesichert
wird»:

- **pgBackRest** sichert im Compose nur den Server `postgres` mit der
  Datenbank `taflux_closed` (`compose.yaml`: `archive_mode=on` nur dort).
  `delivery_omissions` gibt es aber nur im Index eines filternden Raums,
  im Compose also in `taflux_cloud` auf `postgres-cloud`. Diesen Server
  sichert pgBackRest nicht (Kommentar in `compose.yaml` beim Dienst
  `postgres-cloud`: «kein archive_mode»; geprüft am 2026-11-27). Ist diese
  Datenbank verloren, sind die Zahlen weg; weder pgBackRest noch ein
  **Neuaufbau aus `./bundle`** bringt sie zurück. Den Neuaufbau empfiehlt
  `betrieb-container.md` als den üblichen Weg («Meist unnötig: Fehlt der
  Index oder ist er beschädigt, genügt ein Neuaufbau»). Die
  Wiederherstellung mit pgBackRest ist noch nie geübt worden.
- **restic** sichert `./bundle`. Nach `mcp-server/src/audit.ts` liegt das
  Audit-Log unter `.taflux/audit/` im Bundle-Ordner und ist damit in der
  Sicherung, obwohl es nicht in git ist. Dort stehen die Kennungen der
  zurückgehaltenen Abschnitte; die Zahlen liessen sich daraus wieder
  zählen. **Geprüft am 2026-11-27:** Der letzte Restic-Snapshot enthält
  `/bundle/.taflux/audit/` mit allen Tagesdateien (2026-11-23 bis
  2026-11-27), wie es `docker/backup/backup.sh` vorsieht (`restic backup
  /bundle`, ohne Ausnahmen). Nicht gesichert ist das Docker-Volume
  `cloud-state` des Cloud-Endpunkts mit seinem eigenen Protokoll und den
  Zählanfragen (`count-requests.jsonl`, mit Anfragetexten).

Was nach einem Verlust der Datenbank gelten soll, war zu entscheiden:
   - die Zahlen sind verloren, und das steht in
     `betrieb-container.md`; oder
   - der Indexdienst zählt sie beim Neuaufbau aus dem Audit-Log nach; oder
   - vor einem Neuaufbau wird `delivery_omissions` mit `pg_dump -t`
     gesichert und danach zurückgespielt.

   **Entschieden (Nutzer, 2026-11-27): die erste Variante.** Sie steht in
   `betrieb-container.md`, «Sichern und Wiederherstellen». ADR 0025 bleibt
   unverändert, weil ein ADR inhaltlich nicht nachgeführt wird. Die Zahlen
   sind ein Nachweis für Menschen, kein Wissen, und das Audit-Log hält das
   Wichtigere fest.

## Datenschutz: personenbezogene Daten?

**In `delivery_omissions` selbst: nach dem Code keine.** Die Tabelle hat
keine Person, keinen Namen, keine Gruppe und keinen Text einer Anfrage. Die
Kennung ist zufällig und enthält nichts über die fragende Person. Das
Audit-Log hält nach `audit.ts` «Rollen, nicht Personen» fest (Profil und
Raum, nie wer gefragt hat). Über die Kennung liesse sich eine Zeile also
nur mit einer Auslieferung verbinden, nicht mit einer Person.

**Daneben aber schon:** Die Datei `count-requests.jsonl`, aus der die
Zahlen entstehen, enthält den **Text der Anfrage** (`query`, bis 4000
Zeichen). Ein Anfragetext kann Personendaten enthalten («Wie lange ist
Frau Muster krankgeschrieben?»). Dasselbe gilt für das Audit-Log
(`todo.md`, «Top 10 dringend», Punkt 5: ohne Aufbewahrungsfrist, mit
Anfragetexten). Ein Recht auf Löschen (DSGVO, Schweizer DSG; die genauen Artikel und
ob sie hier greifen, klärt eine Fachperson) beträfe darum diese Dateien,
nicht die Tabelle.

**Was nicht gesichert wird** (`betrieb-container.md`, «Was gesichert
wird», seit 2026-11-27): Das Volume `cloud-state` des Cloud-Endpunkts
hängt der Dienst `backup` nicht ein. Darin liegen sein Audit-Log mit den
Zeilen `delivery` (mit Anfragetext) und `count-requests.jsonl`. Sie
sichern hiesse: die Anfragetexte so lange aufbewahren, wie die Sicherung
reicht (bei Restic nach `RESTIC_KEEP_*`). Darum gehört die Frage, ob
`cloud-state` gesichert wird, zur Aufbewahrungsfrist unten und wird mit
ihr entschieden, nicht vorher (Nutzer, 2026-11-27).

Zu klären (rechtlich, nicht technisch):

1. Ob Anfragetexte in `count-requests.jsonl` und im Audit-Log
   Personendaten sein können. Empfehlung: ja annehmen.
2. Welche Aufbewahrungsfrist für beide gilt, und wer löscht.
3. Ob `delivery_omissions` ohne Personendaten ohne Frist bleiben darf.
   Empfehlung: ja, mit derselben Frist wie das Audit-Log, damit Zahl und
   Kennungen gleich lange da sind.
