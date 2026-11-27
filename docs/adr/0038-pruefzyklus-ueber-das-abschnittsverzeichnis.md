# ADR 0038 — Der Prüfzyklus liest nur die Dateien, die das Abschnittsverzeichnis als möglicherweise fällig nennt; dafür speichert es die letzte gültige Bestätigung

## Status

Accepted, 2026-11-23.

## Context

Der rollierende Prüfzyklus (ADR 0023, `reviewCycleOp` in
`packages/mcp-server/src/operations/runs.ts`) öffnet überfällige
Abschnitte wieder zur Prüfung. Bis 2026-11-23 las er dafür jede Datei und
zerlegte sie, während er die Schreibsperre hielt (Write Lock: solange er
läuft, schreibt niemand sonst). Gemessen im Container bei 2 000 Notizen:
2,6–3,2 s je Lauf.

Was `selectDue` (`packages/knowledge-store/src/lifecycle.ts`) dafür
braucht, nachgesehen am 2026-11-23:

- Ein Abschnitt ist fällig, wenn seine letzte **gültige** Bestätigung plus
  sein Prüfintervall vorbei ist. Gültig heisst: für den heutigen Text, nach
  dem letzten Wiedereröffnen, von einem Menschen **oder** von einem
  internen Lauf (`process:`). Das Prüfintervall ist das eigene des
  Abschnitts oder seiner Notiz, sonst die Vorgabe der Art aus dem
  Vokabular.
- Je Bundle zählt `selectDue` die Abschnitte, die der Zyklus früher wieder
  geöffnet hat und die niemand seither bestätigt hat; diese begrenzen, wie
  viele der Lauf neu öffnet.
- Das Abschnittsverzeichnis hatte nur `verified_at`: die letzte Bestätigung
  durch einen **Menschen**, auch die eines älteren Texts. Ein Abschnitt,
  den nur ein interner Lauf bestätigt hat, war darüber nicht zu finden.
- Das Abschnittsverzeichnis speichert nur das eigene Prüfintervall, nicht
  die Vorgabe der Art (ADR 0034).

### Out of Scope

Was ein Lauf wieder öffnet und wie viele: unverändert (ADR 0023,
`selectDue`). Wann der Zyklus läuft: unverändert.

## Decision

1. Neue Spalte `catalog.sections.last_valid_at`: die letzte Bestätigung,
   die für den heutigen Text gilt, durch einen Menschen oder einen
   internen Lauf, genau wie `deriveSection` sie nimmt. Sie hängt nicht vom
   Vokabular ab; ADR 0034 gilt weiter.
2. Das Format des Abschnittsverzeichnisses wird 7 (`CATALOG_LAYOUT`). Der
   Indexdienst liest es nach dem Update einmal ganz neu ein (ADR 0025).
3. Der Prüfzyklus fragt das Abschnittsverzeichnis nach den Dateien
   (`dueCandidatePaths`), die einen Abschnitt enthalten, der fällig sein
   **kann**: nicht stillgelegt, und `last_valid_at` liegt vor einer Grenze,
   oder der Zyklus hat ihn wieder geöffnet. Die Grenze ist «jetzt» minus
   das kürzeste Prüfintervall, das vorkommt (eigene Intervalle aus dem
   Abschnittsverzeichnis und die Vorgaben aus dem Vokabular), knapp
   gerechnet (ein Monat als 28 Tage, ein Jahr als 365) und mit einem Tag
   Reserve (`dueCutoff`).
4. Dazu kommen wie bei den anderen Abläufen alle Dateien, die seit dem
   letzten Lauf des Indexdienstes geändert wurden (`narrow`). Nur diese
   Dateien werden gelesen; `selectDue` entscheidet darauf unverändert.
5. Ist das Abschnittsverzeichnis nicht brauchbar oder hat es ein anderes
   Format, liest der Zyklus jede Datei wie bisher.

## Considered Options

- **Fälligkeit ganz in der Datenbank rechnen.** Verworfen: Das wiederholt
  die Regeln von `deriveSection` und `addInterval` in SQL; jede spätere
  Änderung dort müsste an zwei Orten gleich nachgeführt werden.
- **Nur `verified_at` nehmen, ohne neue Spalte.** Verworfen: übersieht
  Abschnitte, die nur ein interner Lauf bestätigt hat, und nach einer
  Rückkehr zu einem früher bestätigten Text auch solche, die ein Mensch
  bestätigt hat. Der Zyklus würde sie still nicht mehr öffnen.
- **Die Vorgabe der Art im Abschnittsverzeichnis speichern.** Verworfen
  durch ADR 0034.

## Consequences

- Gemessen im Container (Demo plus erzeugte Notizen, `dry_run`, gleiche
  fällige Abschnitte): bei 2 000 Notizen 2,6–3,2 s → 62–101 ms, bei
  20 000 Notizen 28–32 s → 119–189 ms (gemessen, während daneben die
  Testsuite lief).
- Die Abfrage nennt mit Absicht eher zu viele Dateien als zu wenige: eine
  Datei zu viel wird umsonst gelesen, eine zu wenig hiesse, ein fälliger
  Abschnitt bleibt still bestätigt.
- Nach dem Update braucht der Indexdienst einmal einen ganzen Lauf über das
  Abschnittsverzeichnis (bei 20 000 Notizen rund 2 Minuten).
- Neu zu entscheiden, wenn sich ändert, welche Bestätigungen für die
  Fälligkeit zählen (`deriveSection`): dann ändert sich die Bedeutung von
  `last_valid_at`, und das Format steigt wieder.

## References

- `packages/retrieval/src/catalog.ts` (`last_valid_at`, `CATALOG_LAYOUT`
  7, `dueCandidatePaths`, `ownReviewIntervals`),
  `packages/mcp-server/src/indexer/catalog-rows.ts` (`lastValidOf`),
  `src/operations/runs.ts` (`reviewCycleOp`, `dueCutoff`).
- Test: `mcp-server/test/review-cycle-directory.test.ts` (gleiches Ergebnis
  wie jede Datei lesen, an vier Daten und vier Grenzen, auch nach einem
  Commit, den das Abschnittsverzeichnis noch nicht gelesen hat; je ein Fall
  in eigener Datei; Gegenproben: mit `verified_at` statt `last_valid_at`
  und ohne die wieder geöffneten Abschnitte schlägt er fehl).
- ADR 0023 (Prüfzyklus), ADR 0025 (Zwischenspeicher aus git), ADR 0034.
