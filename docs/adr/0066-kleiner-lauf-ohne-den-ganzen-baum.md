# ADR 0066 — Ein kleiner Lauf liest nur die Dateien und Ordner, die er braucht, nicht den ganzen Baum des Commits

## Status

Accepted, 2026-11-30, vom Nutzer so entschieden (Teil 5 der Skalierung,
Gespräch vom 2026-11-30: Umfang A, B und C; für ADR 0057 Variante b). Löst
ab: aus [ADR 0057](0057-raeume-und-verzeichnis-gleichzeitig-schreiben.md)
Punkt 3 (die Grenze zählt die Notizen im Repository); aus
[ADR 0061](0061-den-baum-eines-commits-einmal-listen.md) Punkt 1 für den
kleinen Lauf. Grenze, vor der Messung festgelegt: Bei 100 000 Notizen in
100 Bundles dauert der Lauf nach einem Schreibvorgang höchstens 1,5-mal so
lange wie im kleinen Bestand (Ziel), Faktor 3 ist annehmbar; kein Teil
des kleinen Laufs wächst mehr mit der Zahl aller Dateien.

## Context

Gemessen am 2026-11-30 nach ADR 0064 (Wegwerf-Werkzeug, 100 000 Notizen in
100 Bundles gegen 1 990): Der Lauf nach einem Schreibvorgang dauerte im
grossen Bestand 275 bis 297 ms, im kleinen 153 bis 162 ms, etwa das
1,8-Fache. Am meisten wuchsen `passFor` (+52 ms), darin die Liste aller
Dateien des Commits (+22 ms) und `git ls-tree` (+12 ms), und `catalogPass`
(+11 ms).

Jeder Lauf listete jede Datei des Commits (`git ls-tree -r`, ADR 0061), auch
wenn er nur eine Notiz las. Gebraucht wurde die Liste für:

1. die Zahl der Notizen im Repository, die entschied, ob die Räume
   gleichzeitig schreiben (ADR 0057, bis 25 000);
2. die Bundle-Karte (die Manifeste `.taflux.yaml` in der Liste aller Pfade);
3. den Schlüssel des Kanten-Caches (ein Hash über `schema/`, dazu die
   Blob-ID jeder gelesenen Notiz und ihres Manifests);
4. die Liste aller Notizen, gebildet auch dort, wo sie niemand brauchte;
5. die Blob-IDs für den Abgleich des Abschnittsverzeichnisses (Regel 3).

Dazu listete die Prüfung je Bundle (ADR 0064) den ganzen Baum, je Raum und
für das Verzeichnis.

### Out of Scope

- Der volle Lauf, der erste Lauf eines Prozesses und ein Lauf nach einem
  geänderten Manifest: Sie lesen weiter jede Datei.
- Die Einheit «ausserhalb der Bundles» der Prüfung und «Bundle neu
  einlesen» für ein Bundle im obersten Ordner: Sie brauchen jede Datei.

## Decision

1. **Gezielt fragen (A).** Die Sicht auf einen Commit (`GitTreeFileSystem`)
   holt Blob-IDs für bestimmte Pfade und listet bestimmte Ordner mit
   `git ls-tree -r <commit> -- <pfade>` (`SystemGit.treeAtPaths`, mit
   `--literal-pathspecs`, je 500 Pfade). Ab 2 000 unbekannten Pfaden listet
   sie einmal den ganzen Commit. Ein kleiner Lauf fragt nur nach den
   Notizen, die er liest, ihren Manifesten und `schema/`; das Verzeichnis
   nur nach den Ordnern der Bundles, die der Lauf schrieb.
2. **Bundle-Karte vom letzten Lauf (B).** Der Indexdienst übernimmt sie,
   wenn zwischen den Commits kein Manifest und `schema/roles.md` nicht
   geändert wurden (`git diff`); sonst liest er sie aus dem Commit.
3. **Prüfung je Bundle (C)** listet nur den Ordner des Bundles.
4. **Gleichzeitig schreiben (Variante b):** Die Grenze von 25 000 Notizen
   (ADR 0057) gilt für die Notizen, die der Lauf liest: beim vollen Lauf,
   nach einem geänderten Manifest und bei «Bundle neu einlesen» alle, im
   kleinen Lauf die geänderten. Der Grund der Grenze bleibt: Bis zum
   Schreiben liegen die Zeilen der gelesenen Notizen im Speicher. Der
   Bericht eines Laufs sagt es (`together`).

## Considered Options

- **Die Grenze ganz entfernen.** Verworfen: Ein voller Lauf über mehr als
  25 000 Notizen hielte die Zeilen aller Räume im Speicher; hochgerechnet
  bei 1 000 000 Notizen ein Vielfaches dessen, was Node hat.
- **Die Zahl der Notizen aus dem Abschnittsverzeichnis.** Verworfen: Die
  Regel bliebe, aber eine Zählung über alle Notizen kostet bei 1 000 000
  geschätzt einige 10 ms je Lauf, für eine Zahl, die der Grund der Grenze
  nicht braucht.
- **Die Liste über mehrere Läufe behalten** (schon in ADR 0061 verworfen):
  Speicher, der mit den Dateien wächst.

## Consequences

- Ein kleiner Lauf startet kein `git ls-tree` über den ganzen Commit mehr;
  ein Test zählt es.
- Ein kleiner Lauf schreibt die Räume immer gleichzeitig, auch in einem
  Repository mit mehr als 25 000 Notizen.
- Gemessen am 2026-11-30 (Wegwerf-Werkzeug unter vitest, 100 000 Notizen
  in 100 Bundles gegen 1 990, Median über 4 Runden), Lauf nach einem
  Schreibvorgang, gross gegen klein:

  | Schreibvorgang | vorher | nachher |
  |---|---|---|
  | Abschnitt ändern | 283 gegen 162 ms (1,75×) | 156 gegen 140 ms (1,11×) |
  | Kante in anderes Bundle | 297 gegen 153 ms (1,94×) | 159 gegen 139 ms (1,14×) |
  | Notiz ablegen | 275 gegen 160 ms (1,72×) | 137 gegen 132 ms (1,04×) |

  Im Lauf wachsen «Dateien am Commit» (vorher +22 ms) und `git ls-tree`
  (vorher +12 ms) nicht mehr; `passFor` noch um 6 ms (vorher 52),
  `catalogPass` um 3 ms (vorher 11). Am meisten wächst danach das Schreiben
  in die Datenbank selbst (+7 ms).
- Nicht Teil dieses Entscheids, weiter gemessen: Die Antwort an den
  Schreibenden braucht im grossen Bestand etwa das 1,6-Fache, vor allem im
  Commit (`git update-index` +8 ms, `git hash-object` +7 ms); hochgerechnet
  auf 1 000 000 Notizen (nicht gemessen) etwa +0,2 s.

## References

- `packages/mcp-server/src/indexer/git-tree-fs.ts` (`blobsOf`, `listFiles`
  für einen Ordner, `WHOLE_LIST_FROM`), `git-adapter.ts` (`treeAtPaths`)
- `packages/mcp-server/src/indexer/indexer.ts`: `passFor`, `catalogPass`,
  `bundlesAt`, `notesThisPassReads`, `checkBundleLocked`
- Test: `packages/mcp-server/test/partial-tree.test.ts`
