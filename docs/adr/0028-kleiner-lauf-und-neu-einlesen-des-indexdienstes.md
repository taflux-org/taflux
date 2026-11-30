# ADR 0028 — Der Indexdienst schreibt nach einem Commit nur die geänderten Notizen; alles neu nur bei leerer Datenbank, Strukturänderung, neuer Formatnummer oder auf Anfrage

## Status

Accepted, 2026-11-21. Punkt 2, soweit er jede Änderung unter `schema/`
betrifft, superseded by ADR 0033.

## Context

Der Indexdienst (ADR 0007) liest Commits und schreibt Suchindex und
Verzeichnis. Er läuft beim eigenen Start, nach jedem Commit (gesammelt
nach etwa 2 s), alle 10 s zur Kontrolle und auf Anfrage.

Gemessen 2026-11-21 (Demo plus erzeugte Notizen, je 3 Abschnitte): ein
Lauf über alles brauchte bei 2 000 Notizen 53 s. Grösste Posten: ein
`git show` je Datei, jede Notiz einmal je Vertrauensraum und viermal fürs
Verzeichnis zerlegt, jede Zeile mit einer eigenen SQL-Anweisung.

Was ein ganzer Lauf bedeutet: beim allerersten Mal sagt der Editor «noch
nicht bereit» (ADR 0024); später sieht man den alten Stand, bis der Lauf
fertig ist. Eine Änderung in `schema/`, etwa ein neuer Begriff im
Vokabular, löst einen ganzen Lauf aus, weil sich damit Kanten und Arten
ändern können.

### Out of Scope

Wie Vektoren berechnet werden (ADR 0005) und wie gesucht wird (ADR 0004)
regelt dieser Entscheid nicht.

## Decision

1. **Kleiner Lauf.** Nach einem Commit schreibt der Indexdienst nur die
   Notizen, die sich seit seinem Marker geändert haben. Wo ein Kantenziel
   `bnd_…:sec-…` liegt, nimmt er aus dem Verzeichnis (Bundle, Id und Datei
   jedes Abschnitts am Commit, den das Verzeichnis gelesen hat), berichtigt
   durch die seither geänderten Notizen; er liest dafür nicht jede Notiz.
   Ohne brauchbares Verzeichnis liest er jede Notiz wie bei einem ganzen
   Lauf.
2. **Alles neu** liest er nur, wenn die Datenbank leer ist; wenn sich etwas
   unter `schema/`, an einem Manifest (`.taflux.yaml`) oder an der Datei
   der Vertrauensräume ändert; bei neuer Formatnummer (ADR 0025); und auf
   Anfrage («Index neu bauen», «Vektoren neu berechnen»).
3. **Einmal lesen, einmal zerlegen.** Ein Lauf liest alle Notizen eines
   Commits mit einem `git cat-file --batch` und zerlegt jede Notiz einmal,
   für alle Vertrauensräume, für den Ort der Abschnitte und fürs Verzeichnis.
4. **Viele Zeilen je Anweisung** in Verzeichnis und Suchindex. Das Ergebnis
   ist dasselbe wie Zeile für Zeile: bei gleichem Schlüssel gilt die
   spätere Zeile. Gebündelt wird, wo es mindestens Faktor 1,5 bringt
   (gemessen: Suchindex 1,7).
5. **Statistik.** Nach einem Lauf mit mindestens 200 Notizen ruft der
   Indexdienst `ANALYZE` auf, damit PostgreSQL gute Abfragepläne wählt
   (ohne: Prüfliste 1,7 s statt 0,06 s).

## Considered Options

- **Jeden Lauf über alles.** Verworfen: Kosten wachsen mit dem Bestand.
- **Zeile für Zeile schreiben (bisher).** Verworfen: Faktor 1,7 langsamer;
  die Zeit wächst mit dem Bestand.
- **Bei Änderungen im Vokabular nur die betroffenen Notizen.** Noch nicht
  entschieden: welche Kanten und Arten ein neuer Begriff ändert, weiss man
  erst nach dem Lesen. Ideen dazu stehen unter Consequences.

## Consequences

- Ganzer Lauf: 53 s → 10 s bei 2 000 Notizen (200: 6,6 s → 1,8 s).
- Kleiner Lauf (eine Notiz geändert): 3,0 s → 0,23 s bei 2 000 Notizen
  (200: 0,5 s → 0,19 s). Vorher las und zerlegte er jede Notiz, um
  Kantenziele aufzulösen.
- Ob das Verzeichnis die Kantenziele richtig liefert, prüft die
  Konsistenzprüfung mit: Sie rechnet die Kanten aus allen Notizen.
- Wer zwei Stunden das Vokabular pflegt, löst viele ganze Läufe aus.
  Mögliche Antworten, noch nicht entschieden: Neu-Einlesen pausieren;
  beim Speichern fragen «jetzt oder heute Nacht» (einmal gewählt, nicht
  erneut fragen); den Text der Notizen aus der Datenbank nehmen und das
  ganze Neu-Einlesen periodisch oder von Hand auslösen.
- Neu zu entscheiden ab etwa einer Million Abschnitte oder wenn ein
  ganzer Lauf im Alltag stört.

## References

- `packages/mcp-server/src/indexer/indexer.ts` (`passLocked`, `passFor`,
  `catalogPass`, `once`, `parseOnce`), `indexer/git-tree-fs.ts`
  (`prefetch`), `git-adapter.ts` (`showMany`).
- `packages/retrieval/src/postgres-index.ts` (`upsertMany`),
  `catalog.ts` (`insertNotes`, `ANALYZE`).
- Tests: `mcp-server/test/git-show-many.test.ts`,
  `consistency-check.test.ts`; Messung
  `mcp-server/test/load/editor-start.load.ts`.
