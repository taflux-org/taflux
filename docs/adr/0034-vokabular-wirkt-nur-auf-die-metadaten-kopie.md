# ADR 0034 — Eine Änderung an Vokabular, Rollen oder Einstellungen schreibt nur die Metadaten-Kopie für die Cloud neu; das Abschnittsverzeichnis speichert nur eigene Prüfintervalle

## Status

Accepted, 2026-11-22. Supersedes ADR 0033, Punkt 1 (die Zeile zu
`schema/vocabulary.md`).

## Context

Nach ADR 0033 las der Indexdienst nach einer Änderung an
`schema/vocabulary.md` das ganze Abschnittsverzeichnis neu: alle Notizen
aus git lesen und zerlegen, alle Zeilen in `catalog.*` löschen und neu
schreiben. Gemessen bei 2 000 Notizen: 4,8 s, auch wenn sich nur eine
Beschreibung oder ein Synonym änderte.

Nachgesehen (2026-11-22):

- Vom Vokabular hängt im Abschnittsverzeichnis genau eine Spalte ab:
  `catalog.sections.review_interval`. Hatte ein Abschnitt kein eigenes
  Prüfintervall (weder im Abschnitt noch in der Notiz), stand dort das der
  Art aus dem Vokabular (`default_review_interval`, etwa `6M` für
  `guideline`).
- Diese Spalte liest heute niemand: keine Liste, kein Werkzeug, nicht der
  Editor.
- Im Verzeichnis steht nicht, woher ein Wert kam. Ein Update «alle
  `guideline` auf `3M`» träfe darum auch Abschnitte mit eigenem Intervall.
- Die Kopie der Dateien `schema/vocabulary.md`, `schema/roles.md`,
  `schema/trust-spaces.md`, `schema/repo.md` (zwei Felder) und der
  Manifeste in der Tabelle `meta_files` liest nur ein Endpunkt ohne Ordner
  (ADR 0031). Sie wurde aber in jede Datenbank geschrieben, auch in die des
  geschlossensten Raums, wo die Endpunkte den Ordner haben.

### Out of Scope

Wann ein Abschnitt zur Prüfung fällig ist (Prüfzyklus, ADR 0023) regelt
dieser Entscheid nicht; wer das über das Abschnittsverzeichnis rechnet,
nimmt die Vorgabe der Art bei der Abfrage aus dem Vokabular dazu.

## Decision

1. `catalog.sections.review_interval` enthält nur das eigene Prüfintervall
   des Abschnitts oder seiner Notiz, nie die Vorgabe der Art aus dem
   Vokabular. Wer die Vorgabe braucht, nimmt sie bei der Abfrage dazu, wie
   die Rollen der Kantenarten.
2. Eine Änderung an `schema/vocabulary.md`, `schema/roles.md` oder
   `schema/repo.md` schreibt nur die Metadaten-Kopie neu; der Suchindex und
   das Abschnittsverzeichnis machen einen kleinen Lauf.
3. Die Metadaten-Kopie (`meta_files`) steht nur noch in den Datenbanken der
   Räume, deren Endpunkte keinen Ordner haben (heute `cloud`), nicht in der
   des geschlossensten Raums. Eine Kopie von früher dort wird einmal
   geleert.
4. Das Format des Abschnittsverzeichnisses wird 5 (`CATALOG_LAYOUT`): die
   Bedeutung der Spalte hat sich geändert; der Indexdienst liest es einmal
   ganz neu ein (ADR 0025).
5. Begriff: was bisher «Verzeichnis» hiess (`catalog.*`), heisst in neuen
   Texten «Abschnittsverzeichnis».

## Considered Options

- **Nur die Notizen der Arten neu lesen, deren Prüfintervall sich
  geändert hat** (ADR 0033 verfeinert). Verworfen: braucht den Vergleich
  zweier Vokabular-Stände und liest trotzdem Notizen neu, für eine Spalte,
  die niemand liest.
- **Ein Update der Spalte je Art.** Nicht möglich ohne zu wissen, woher der
  Wert kam (siehe Context).

## Consequences

- Gemessen 2026-11-22 (Demo plus erzeugte Notizen): ein Lauf nach einer
  Änderung am Vokabular 4,8 s → 0,25 s bei 2 000 Notizen (200: 0,68 s →
  0,18 s), so schnell wie ein kleiner Lauf nach einer geänderten Notiz.
- Wer das Prüfintervall eines Abschnitts aus dem Abschnittsverzeichnis
  liest, muss die Vorgabe der Art selbst ergänzen.
- Neu zu entscheiden, wenn eine Spalte des Abschnittsverzeichnisses oder
  eine Zeile des Suchindex doch vom Vokabular abhängen soll; dann gehört
  `vocabulary.md` wieder zu «alles neu».

## References

- `packages/mcp-server/src/indexer/catalog-rows.ts` (`catalogNoteFor`),
  `src/indexer/indexer.ts` (`passFor`, Metadaten-Kopie),
  `src/operations/search-index.ts` (`structureEffect`),
  `packages/retrieval/src/catalog.ts` (`CATALOG_LAYOUT` 5).
- Tests: `mcp-server/test/consistency-check.test.ts` («a change to the
  vocabulary or the roles writes only the copy for the cloud», mit
  Gegenproben), `test/indexer.test.ts` (meta_files).
