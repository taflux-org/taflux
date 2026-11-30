# ADR 0027 — Eine Konsistenzprüfung vergleicht Suchindex und Verzeichnis mit git; sie meldet nur Zahlen und repariert nichts, von Hand und einmal im Monat

## Status

Accepted, 2026-11-21. Punkt 3 (einmal im Monat; der Knopf wartet auf das
Ergebnis) und für das Abschnittsverzeichnis Punkt 4 superseded by
[ADR 0064](0064-rollierende-konsistenzpruefung-je-bundle.md), 2026-11-30.

## Context

Suchindex und Verzeichnis sind Zwischenspeicher aus git (ADR 0025). Der
Abgleich über Prüfsummen findet eine geänderte Datei, aber keine falsche
Zeile zu einer gleichen Datei. Fehler im Wissensbestand selbst, etwa eine
Abschnitts-Id, die in einer Datei zweimal steht (von Hand kopiert), sind
selten und brauchen keinen Schutz im laufenden Betrieb, aber jemand soll
sie erfahren.

Es gibt schon einen nächtlichen Abgleich (Absicherung 2, entwurf §2.11). Er
prüft nur, ob ein filternder Vertrauensraum etwas hält, das er nicht halten
darf, und löscht es.

Rahmen: Antworten des Indexdienstes enthalten nur Zahlen und Stufen, nie
Text oder Abschnitts-Ids (ADR 0007). Ein Endpunkt eines filternden Raums
darf nicht in den geschlossenen Bereich fragen.

### Out of Scope

Das Reparieren regelt dieser Entscheid nicht; es bleibt «Index neu bauen»
(ADR 0025). Prüfregeln für den Inhalt (Widersprüche, veraltete Abschnitte)
regelt er nicht.

## Decision

1. Der Indexdienst vergleicht auf Anfrage, je an dem Commit, den jeder
   gelesen hat:
   - den Suchindex jedes Vertrauensraums mit dem, was ein ganzer Lauf aus git
     schreiben würde (er rechnet den Lauf, ohne zu schreiben): jede Zeile
     ohne ihren Vektor, ob ein Vektor da ist, jede Kante;
   - das Verzeichnis mit den Zeilen, die er aus jeder Notiz neu berechnet,
     Spalte für Spalte in der Datenbank (vorübergehende Kopie der Tabellen,
     zurückgerollt);
   - und zählt Abschnitts-Ids, die in einer Notiz zweimal stehen.
2. Die Antwort sind Zahlen (abweichende Notizen je Raum und im
   Verzeichnis, doppelte Ids). Welche Notizen es sind, steht im Protokoll
   des Indexdienstes.
3. Gestartet wird er von Hand (Werkzeug `check_consistency`, nur Menschen
   mit Rolle admin; Knopf «Konsistenz prüfen» in den Einstellungen) und
   einmal im Monat (am 1., zur Zeit des nächtlichen Abgleichs). Ein
   Endpunkt eines filternden Raums kann ihn nicht starten.
4. Er repariert nichts. Die Antwort nennt den Weg: «Index neu bauen» für
   die Zwischenspeicher, die Notiz selbst für eine doppelte Id.
5. Eine doppelte Id wird im laufenden Betrieb nicht abgefangen, nur
   gemeldet. Bis sie behoben ist, behält der Suchindex den späteren
   Abschnitt, das Verzeichnis den ersten.

## Considered Options

- **Selbst reparieren.** Verworfen: der Check soll zeigen, nicht
  verdecken; «Index neu bauen» gibt es schon.
- **Bei jedem Lauf prüfen.** Verworfen: kostet so viel wie ein ganzer Lauf.
- **Doppelte Ids beim Schreiben ablehnen.** Verworfen: der Fehler entsteht
  an taflux vorbei; ein abgelehnter Lauf würde den Suchindex für alle
  veralten lassen.
- **Abschnitts-Ids in der Antwort.** Verworfen: ADR 0007.

## Consequences

- Fehler der Zwischenspeicher und doppelte Ids werden spätestens nach einem
  Monat bemerkt, ohne dass jemand daran denken muss.
- Der Check kostet etwa so viel wie ein ganzer Lauf ohne das Schreiben.
- Weil er dieselbe Rechnung wie ein Lauf verwendet, prüft er nicht, ob die
  Rechnung selbst richtig ist; das tun die Tests.
- Neu zu entscheiden, wenn der Bestand so gross wird, dass ein Monat zu
  selten oder ein ganzer Lauf zu teuer ist.

## References

- `packages/mcp-server/src/indexer/indexer.ts` (`checkConsistency`),
  `indexer/service.ts` (`POST /check`, monatlich),
  `tools/administration.ts` (`check_consistency`).
- `packages/retrieval/src/postgres-index.ts` (`differingFiles`),
  `catalog.ts` (`differingNotes`).
- `packages/editor/src/panels/BundleActions.tsx`.
- Tests: `mcp-server/test/consistency-check.test.ts`,
  `editor/test/bundle-actions.test.tsx`.
