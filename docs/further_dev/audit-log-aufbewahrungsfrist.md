# Aufbewahrungsfrist für das Audit-Log

Stand: nicht gebaut. **Entschieden am 2026-12-25: die Frist ist 10 Jahre.** Die
rechtlichen Fragen stehen in
[`delivery-omissions-sichern-und-datenschutz.md`](delivery-omissions-sichern-und-datenschutz.md),
Abschnitt «Datenschutz».

| | |
| --- | --- |
| **Aufwand** | mittel: das Löschen selbst ist klein, das Vorbild besteht; dazu kommen der Cloud-Endpunkt, die Sicherung, Tests und ein ADR |
| **Bester Zeitpunkt** | vor dem ersten Betrieb mit echten Personen |
| **Zu entscheiden** | ob der Text der Anfragen ebenfalls 10 Jahre bleibt, und ob ohne Einstellung gelöscht wird |

## Was heute gilt

`.taflux/audit/` enthält für jeden Tag eine Datei. Sie wird nie gelöscht. In
den Zeilen `delivery` steht der **Text jeder Suchanfrage**. Er kann
Personendaten enthalten («Wie lange ist Frau Muster krankgeschrieben?»).

Das Personen-Protokoll in `.taflux/audit/person/` hat eine Frist: 12 Monate,
einstellbar mit `audit_person_retention_months`.

**Wer es merkt:** zuerst niemand. Nach Jahren liegt ein Verzeichnis mit
allen Fragen aller Mitarbeitenden da, auch in jeder Sicherung.

## Vorschlag

Ein Schlüssel `audit_retention_months` in `schema/repo.md`, für 10 Jahre
also `120`. Gelöscht wird wie
beim Personen-Protokoll: höchstens einmal am Tag, ganze Tagesdateien
(`prune` in `packages/mcp-server/src/audit.ts`).

**Ohne den Schlüssel wird nichts gelöscht**, wie heute. Sonst verlöre eine
bestehende Installation nach einem Update ihr Protokoll. Neue
Wissensbasen bekommen den Schlüssel mit `120` von Anfang an.

## Zu klären: gilt die Frist auch für den Text der Anfragen?

10 Jahre sind für einen Nachweis üblich: was wurde ausgeliefert, was wurde
abgelehnt. Der Text einer Anfrage kann aber Personendaten enthalten. Dafür
braucht eine so lange Frist einen Grund. Ob es ihn gibt, muss eine Fachperson
für Datenschutz beurteilen.

**Möglicher Mittelweg:** Nach 12 Monaten entfernt taflux nur den Text der
Anfrage. Zeit, Vertrauensraum und Zahlen bleiben 10 Jahre. Das ist etwas mehr
Arbeit, weil Dateien umgeschrieben statt nur gelöscht werden.

## Was es schwierig macht

- **Der Cloud-Endpunkt** hat ein eigenes Protokoll im Volume `cloud-state`
  und keinen Zugriff auf den Ordner mit `schema/repo.md`. Er braucht die
  Frist auf einem anderen Weg, zum Beispiel über `.env`.
- **`count-requests.jsonl`** enthält ebenfalls Anfragen, ist aber eine
  einzige Datei. Der Indexdienst merkt sich nur im Speicher, bis wohin er
  sie gelesen hat. Kürzen darf man sie nur so, dass er keine Zeile
  überspringt.
- **Die Sicherung** behält gelöschte Dateien, bis ihre eigene Frist
  abläuft (Vorgabe: 8 Wochen). Die wirkliche Frist ist die Summe.
- **Der Platz:** 10 Jahre sind rund 3650 Dateien. Die Sicherung nimmt sie
  jede Stunde mit, speichert unveränderte aber nur einmal.
- **`get_delivery_status`** kennt gelöschte Auslieferungen nicht mehr. Er
  muss dann «unbekannt» sagen.

## Was zu tun wäre

1. Den Umgang mit dem Text der Anfragen rechtlich abklären, ADR schreiben.
2. Schlüssel lesen, löschen, Test auf beiden Seiten der Grenze: Eine Datei
   am letzten erlaubten Tag bleibt, eine ältere verschwindet.
3. Dasselbe für `cloud-state` und `count-requests.jsonl`.
4. [Audit log](../technical/crosscutting/audit-log.md) und
   [Risks](../technical/quality/risks.md) nachführen.

Am besten zusammen mit
[Auslieferungen vollständig anzeigen](auslieferungen-vollstaendig-anzeigen.md):
Beides ändert dieselben Protokolle.
