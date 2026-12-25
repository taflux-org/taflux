# Aufbewahrungsfrist für das Audit-Log

Stand: nicht gebaut, nicht entschieden. Die rechtlichen Fragen stehen in
[`delivery-omissions-sichern-und-datenschutz.md`](delivery-omissions-sichern-und-datenschutz.md),
Abschnitt «Datenschutz».

| | |
| --- | --- |
| **Aufwand** | mittel: das Löschen selbst ist klein, das Vorbild besteht; dazu kommen der Cloud-Endpunkt, die Sicherung, Tests und ein ADR |
| **Bester Zeitpunkt** | vor dem ersten Betrieb mit echten Personen |
| **Zu entscheiden** | die Frist, und ob ohne Einstellung gelöscht wird |

## Was heute gilt

`.taflux/audit/` enthält für jeden Tag eine Datei. Sie wird nie gelöscht. In
den Zeilen `delivery` steht der **Text jeder Suchanfrage**. Er kann
Personendaten enthalten («Wie lange ist Frau Muster krankgeschrieben?»).

Das Personen-Protokoll in `.taflux/audit/person/` hat eine Frist: 12 Monate,
einstellbar mit `audit_person_retention_months`.

**Wer es merkt:** zuerst niemand. Nach Jahren liegt ein Verzeichnis mit
allen Fragen aller Mitarbeitenden da, auch in jeder Sicherung.

## Vorschlag

Ein Schlüssel `audit_retention_months` in `schema/repo.md`, gelöscht wird wie
beim Personen-Protokoll: höchstens einmal am Tag, ganze Tagesdateien
(`prune` in `packages/mcp-server/src/audit.ts`).

**Ohne den Schlüssel wird nichts gelöscht**, wie heute. Sonst verlöre eine
bestehende Installation nach einem Update ihr Protokoll. Neue
Wissensbasen bekommen den Schlüssel von Anfang an.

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
- **`get_delivery_status`** kennt gelöschte Auslieferungen nicht mehr. Er
  muss dann «unbekannt» sagen.

## Was zu tun wäre

1. Frist und Vorgabe entscheiden, rechtlich abklären, ADR schreiben.
2. Schlüssel lesen, löschen, Test auf beiden Seiten der Grenze: Eine Datei
   am letzten erlaubten Tag bleibt, eine ältere verschwindet.
3. Dasselbe für `cloud-state` und `count-requests.jsonl`.
4. [Audit log](../technical/crosscutting/audit-log.md) und
   [Risks](../technical/quality/risks.md) nachführen.

Dabei gleich beheben: Nach einem Neustart meldet `get_delivery_status`
immer «geprüft», auch wenn nie gezählt wurde
([Beleg](delivery-omissions-sichern-und-datenschutz.md)). Es ist dieselbe
Stelle im Code.
