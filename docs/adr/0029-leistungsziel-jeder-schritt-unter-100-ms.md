# ADR 0029 — Leistungsziel: jeder Schritt im Editor unter 100 ms bei 2 000 Notizen; gerechnet wird in der Datenbank

## Status

Accepted, 2026-11-21. Punkt 1 für die Prüf-Ansicht mit mehr als 1 000
wartenden Abschnitten superseded by ADR 0035.

## Context

Nach ADR 0024 kamen die Listen vom Server, aber einzelne Schritte blieben
bei 2 000 Notizen langsam: die Prüf-Ansicht 1,7 s (Statistik fehlte), dann
130–150 ms (alle 6 000 wartenden Zeilen in JavaScript gebaut und sortiert,
um 100 zu zeigen), das Öffnen einer Notiz bis 0,5 s. Unter etwa 100 ms
wirkt eine Antwort sofort.

### Out of Scope

Den ganzen Lauf des Indexdienstes (ADR 0028) und die Suche der Agenten
regelt dieser Entscheid nicht.

## Decision

1. Ziel: jeder Aufruf, den der Editor für einen Schritt macht, antwortet
   bei 2 000 Notizen unter 100 ms.
2. Gefiltert, gezählt, sortiert und geteilt wird in der Datenbank, mit
   einer Abfrage, wo möglich; der Server baut nur die Zeilen der Seite.
   Was viele Zeilen in JavaScript bräuchte, wird nicht dort gerechnet.
3. Was ein Aufruf mehrmals bräuchte, holt er einmal (die Bundle-Karte je
   Aufruf, Fragen an Datenbank und git gleichzeitig).
4. Gemessen wird bei 200, 1 000 und 2 000 Notizen, jeder Schritt dreimal
   (`editor-start.load.ts`). Ursachen sucht man zuerst bei 200 Notizen mit
   wenigen Durchläufen; mehr Notizen bringen keine neue Erkenntnis.

## Considered Options

- **Zahlen und Listen begrenzen statt schneller rechnen.** Verworfen, wo
  die Rechnung in der Datenbank schnell genug ist (genaue Zahlen, ADR 0024).
- **Zwischenspeicher im Server zwischen Aufrufen.** Verworfen: Rechte und
  Bundle-Karte werden bei jedem Aufruf neu bestimmt (ADR 0010).

## Consequences

- Gemessen 2026-11-21 bei 2 000 Notizen: Startseite 58–78 ms, Wortsuche
  55–72 ms, Prüf-Ansicht 57–63 ms, Notiz öffnen 50–56 ms.
- Sortieren in der Datenbank nutzt deren ICU-Sortierung statt der des
  Browsers; in seltenen Fällen kann die Reihenfolge leicht abweichen.
- `list_review_queue` gibt weiter alle Einträge zurück (bei 2 000 Notizen
  78–81 ms); der Editor fragt es nur im Fenster «Einordnen».
- Neu zu entscheiden, wenn ein Schritt bei 2 000 Notizen über 100 ms
  braucht oder der übliche Bestand deutlich grösser wird.

## References

- [`entwurf/cloud-endpunkt-und-verzeichnis.md`](../graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md) §3.8, Nachtrag.
- `packages/retrieval/src/catalog.ts` (`findSections` mit `waiting` und
  `reviewOrder`, `reviewCounts`), `packages/mcp-server/src/operations/
  find-sections.ts` (`reviewPageInDb`), `bundle-registry.ts`
  (`withBundleMapOnce`, `listNamed`).
- Messung: `mcp-server/test/load/editor-start.load.ts`.
