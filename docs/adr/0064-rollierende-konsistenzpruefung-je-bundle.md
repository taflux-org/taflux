# ADR 0064 — Die Konsistenzprüfung läuft rollierend je Bundle; Regel 3 vergleicht nach einem kleinen Lauf nur die geschriebenen Bundles

## Status

Accepted, 2026-11-30, vom Nutzer so entschieden (Stelle 2 der Skalierung;
Richtung im Gespräch vom 2026-11-29, die fünf offenen Punkte am 2026-11-30
nach den Empfehlungen). Löst ab: aus
[ADR 0027](0027-konsistenz-check-meldet-repariert-nicht.md) die Prüfung
über alle Notizen einmal im Monat und den Knopf, der auf ihr Ergebnis
wartet (Punkt 3), und für das Abschnittsverzeichnis «repariert nichts»
(Punkt 4); aus
[ADR 0025](0025-verzeichnis-und-suchindex-zwischenspeicher-wahrheit-in-git.md)
den Vergleich aller Dateien nach jedem kleinen Lauf (Punkt 2). Grenze, vor
der Messung festgelegt: Bei 100 000 Notizen in 100 Bundles ist ein Bundle
mit 1 000 Notizen in höchstens 5 s geprüft, mit höchstens 1 GB mehr
Speicher.

## Context

Planungsgrösse ist 1 000 000 Notizen in etwa 1 000 Bundles. Zwei Teile des
Indexdienstes arbeiteten über alle Notizen:

- Die Konsistenzprüfung (ADR 0027) rechnete einmal im Monat und auf Knopfdruck
  einen ganzen Lauf über alle Notizen und verglich. Bei 100 000 Notizen
  brauchte sie bis 6,1 GB Speicher; bei 1 000 000 würde sie Stunden
  dauern, und der Knopf wartete so lange auf die Antwort.
- Regel 3 (ADR 0025, Punkt 2) verglich nach jedem kleinen Lauf die
  Prüfsumme jeder Datei im Abschnittsverzeichnis mit git: etwa 80 ms mehr je
  Lauf bei 100 000 Notizen, geschätzt 0,55 s bei 1 000 000.

Die Einzelheiten stehen im Entwurf
[`graveyard/entwurf/rollierende-konsistenzpruefung.md`](../graveyard/entwurf/rollierende-konsistenzpruefung.md).

### Out of Scope

- Der nächtliche Abgleich der filternden Räume (Absicherung 2): bleibt
  täglich, denn er hält eine Sicherheitszusage (höchstens ein Tag).
- Der rollierende Prüfzyklus für Inhalte (ADR 0023): ein anderer Vorgang.
- Ein ganzer Lauf ohne den Baum aller Dateien und der volle Lauf in
  Portionen.

## Decision

1. **Prüfung je Bundle.** Der Indexdienst prüft ein Bundle B, indem er aus
   git neu berechnet und vergleicht: in jedem Vertrauensraum die Zeilen von B
   und die Kanten, die in B beginnen (die Ziele der Kanten aus dem
   Abschnittsverzeichnis), im Abschnittsverzeichnis die Einträge der Notizen
   von B, dazu zählt er doppelte Abschnitts-Ids. Jeder Raum wird an dem
   Commit geprüft, den er gelesen hat. Eine Einheit `''` umfasst die
   Notizen ausserhalb jedes Bundles und Zeilen eines Bundles, das es nicht
   mehr gibt.
2. **Takt.** Ein Umlauf über alle Einheiten dauert höchstens 7 Tage
   (`TAFLUX_INDEXER_CHECK_CYCLE_DAYS`, 0 schaltet ab), gleichmässig
   verteilt, mindestens eine Minute auseinander. Zuerst kommt eine nie
   geprüfte Einheit, sonst die am längsten nicht geprüfte. So im Container
   wie im Prozess des Endpunkts. Die monatliche Prüfung über alle Notizen
   entfällt.
3. **Reparatur.** Abweichende Notizen im Abschnittsverzeichnis liest die
   Prüfung neu ein, wie es Regel 3 bisher tat. Den Suchindex repariert sie
   nicht: Die Meldung nennt «Bundle neu einlesen» als Weg.
4. **Regel 3 eingeschränkt.** Nach einem kleinen Lauf vergleicht der
   Indexdienst nur die Notizen der Bundles, in die dieser Lauf geschrieben
   hat. Beim ersten Lauf eines Prozesses vergleicht er weiter alle.
5. **Sperre.** Die Prüfung eines Bundles hält dieselbe Sperre wie ein Lauf.
6. **Knöpfe und Werkzeuge**, alle nur für die Rolle admin:
   `check_consistency` startet einen Umlauf jetzt und antwortet sofort;
   `check_bundle` prüft ein Bundle und antwortet mit den Zahlen;
   `rebuild_index` mit `bundle` liest nur dieses Bundle neu ein;
   `recompute_vectors` vergisst die Vektoren der Abschnitte eines Bundles
   und liest es neu ein. `list_bundles` zeigt Admins je Bundle das letzte
   Ergebnis. Im Editor: «Prüfen…» bei jedem Bundle, nur für Admins.
7. **Gespeichert** wird das letzte Ergebnis je Einheit in
   `catalog.bundle_checks` (Datum, Commit, Zahlen), Schlüssel Bundle-ID.

## Considered Options

- **Weiter einmal im Monat alles.** Verworfen: wächst mit dem Bestand an
  Zeit und Speicher, und ein Fehler bleibt bis zu einem Monat unbemerkt.
- **Prüfung ohne Sperre**, jeder Fund danach nochmals geprüft. Verworfen:
  mehr Code für einen Fall, der höchstens alle 10 Minuten einige Sekunden
  dauert.
- **Regel 3 ganz weglassen.** Verworfen: Ein Fehler in einem gerade
  geschriebenen Bundle soll beim nächsten Lauf behoben sein, nicht erst
  beim nächsten Umlauf.
- **Die Prüfung repariert nichts, auch das Abschnittsverzeichnis nicht.**
  Verworfen: Ohne Regel 3 für die übrigen Bundles bliebe eine Abweichung
  dort bestehen, bis ein Admin von Hand neu einliest.
- **Der Umlauf in den nächtlichen Abgleich gelegt.** Verworfen: Die
  Sicherheitszusage des Abgleichs (ein Tag) würde schwächer.

## Consequences

- Jeder Fehler der Zwischenspeicher ist innerhalb eines Umlaufs gefunden
  (höchstens 7 Tage), ohne dass jemand daran denkt; ein Fehler in einem
  Bundle, in das geschrieben wird, beim nächsten Lauf.
- Ein kleiner Lauf vergleicht nicht mehr alle Notizen.
- Ein kleiner Lauf nach einem Schreibvorgang kann bis zur Dauer einer
  Prüfung warten; die Antwort an den Schreibenden wartet nicht.
- Die Prüfung über alle Notizen (`checkConsistency`) bleibt im Code und
  dient den Tests als Vergleich, ob ein Lauf richtig schreibt.
- Gemessen am 2026-11-30 (Throwaway Test unter vitest, gleichzeitig mit
  den anderen Testdateien; 100 000 Notizen in 100 Bundles, zwei Räume): je
  Bundle mit 1 000 Notizen 3,7 bis 4,3 s und höchstens 175 MB mehr
  Speicher; die Einheit ausserhalb der Bundles 0,7 s. Keine Abweichung.
  Die Prüfung über alle Notizen brauchte dort bis 6,1 GB. Hochgerechnet
  auf 1 000 000 Notizen (nicht gemessen): etwa 1 s mehr, weil die Prüfung
  je Raum und für das Abschnittsverzeichnis den ganzen Baum eines Commits
  listet; ein Lauf ohne den ganzen Baum senkt das.
- Bei 1 000 Bundles hält die Prüfung etwa alle 10 Minuten rund 4 s lang die
  Sperre der Läufe.

## References

- `packages/mcp-server/src/indexer/indexer.ts`: `checkUnits`,
  `nextCheckUnit`, `checkBundle`, `bundleChecks`, `catalogPass` (Regel 3),
  `sync` mit `bundles` und `forgetVectors`, `reembed`
- `packages/mcp-server/src/indexer/rolling-check.ts`, `service.ts`,
  `in-process.ts`, `wiring.ts`, `port.ts`, `client.ts`
- `packages/retrieval/src/postgres-index.ts` (`differingFilesOf`),
  `catalog.ts` (`differingNotesOf`, `blobsOf`, `bundle_checks`),
  `embedding-cache.ts` (`forgetInputs`)
- `packages/mcp-server/src/tools/administration.ts`, `tools/overview.ts`
- `packages/editor/src/panels/BundleMaintenance.tsx`, `BundleTree.tsx`,
  `BundleActions.tsx`
- Tests: `packages/mcp-server/test/rolling-check.test.ts`,
  `consistency-check.test.ts`, `packages/editor/test/bundle-maintenance.test.tsx`
