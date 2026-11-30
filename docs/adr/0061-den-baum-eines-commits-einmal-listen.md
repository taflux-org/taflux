# ADR 0061 — Den Baum eines Commits einmal je Lauf listen; ein Schreibvorgang listet nur den Ordner seines Bundles

## Status

Accepted, 2026-11-30, vom Nutzer so entschieden (Stelle 1, Teil 3
«Indexdienst», Gespräch vom 2026-11-29). Grenze, vor der Messung
festgelegt: «gross − klein» sinkt um mindestens 0,15 s je Schreibvorgang
(Antwort und Lauf des Indexdienstes danach). Gemessen: siehe Consequences.
Punkt 1 für den kleinen Lauf superseded by
[ADR 0066](0066-kleiner-lauf-ohne-den-ganzen-baum.md), 2026-11-30: Er
liest nur die Dateien und Ordner, die er braucht.

## Context

Nach [ADR 0060](0060-bundle-karte-am-letzten-commit-und-git-fuer-viele-dateien.md)
wuchsen bei 100 000 Notizen in 100 Bundles je Schreibvorgang noch rund
0,4 s mit dem Bestand («gross − klein», Antwort + Lauf, gemessen am
2026-11-29). Davon betrafen das Listen des ganzen Baums mit `git ls-tree -r`
und das Lesen der Notizen (`prefetch`) zusammen 168 ms.

Im Code zeigte sich, woher das kam:

- Ein kleiner Lauf des Indexdienstes listete den Baum desselben Commits
  zwei- bis dreimal: einmal für die Pfade (`listTree`), einmal für die
  Blob-IDs (`blobsAt`) und noch einmal in jedem `showMany` mit 50 oder mehr
  Pfaden. Das sind zum Beispiel die Manifeste, wenn es mehr als 50 Bundles
  gibt.
- Das Lesen der Notizen wuchs darum mit dem Bestand. Die Vermutung vom
  2026-11-29, es liege an den 100 000 losen Objekten des Tests, war falsch.
- Wenn ein Schreibvorgang `index.md` oder die Liste der Verweise eines
  Bundles neu schreibt, holt er die Blob-IDs dieses Bundles (`blobsUnder`).
  Dafür listete er den ganzen Baum und filterte danach.
- `GitTreeFileSystem.listFiles` sortierte bei jedem Aufruf alle Pfade neu,
  und der Indexdienst ruft es mehrmals je Lauf auf.
- Die Ausgabe von `git ls-tree` wurde mit einem regulären Ausdruck je Zeile
  ausgewertet. Gemessen am 2026-11-30 bei 100 000 Dateien (Wegwerf-Skript,
  ausserhalb von vitest): mit dem regulären Ausdruck 31 ms, mit `indexOf`
  12 ms, gleiches Ergebnis. Das Sortieren kostet 2,4 ms, weil git die Pfade
  schon sortiert liefert. `git ls-tree` selbst kostet 31 ms.

### Out of Scope

- **Der Abgleich des Verzeichnisses mit git nach jedem kleinen Lauf**
  ([ADR 0025](0025-verzeichnis-und-suchindex-zwischenspeicher-wahrheit-in-git.md),
  «Regel 3»): Er liest alle Blobs des Verzeichnisses und braucht dafür die
  Liste des ganzen Baums. Ihn auf die geschriebenen Bundles einzuschränken
  wäre ein eigener Entscheid, zusammen mit der rollierenden Prüfung je
  Bundle.
- **Was am Index von git hängt:** `git commit`, `git status` (die Prüfung,
  ob eine Datei committet ist) und `git add`. Sie lesen oder schreiben den
  ganzen Index; ein Commit ohne den Index ist ein eigener Schritt.
- **Eine Liste des Baums über mehrere Läufe behalten** (siehe Considered
  Options).

## Decision

1. **Eine Liste des Baums je Sicht auf einen Commit.** `SystemGit.treeAt`
   liefert aus einem `git ls-tree -r` die Pfade und die Blob-IDs.
   `GitTreeFileSystem` fragt git einmal und nutzt die Liste für
   `listFiles`, für `blobs()` und für jedes `prefetch`. Der Indexdienst
   holt die Blob-IDs aus dieser Sicht, auch für den Commit, den er zuletzt
   gelesen hat (geänderte Manifeste), und in der Konsistenzprüfung. Ein
   Commit ändert sich nie; die Liste kann darum nicht veralten. Sie lebt so
   lange wie die Sicht, also einen Lauf.
2. **`blobsUnder` listet nur den Ordner des Bundles.** git bekommt den
   Ordner nach `--` genannt und listet nur dessen Teilbaum. Der Name gilt
   wörtlich (`GIT_LITERAL_PATHSPECS=1`): Ein Ordner `a*` listet nicht `ab/`.
   Der Filter auf den Ordner bleibt danach als zweite Sicherung.
3. **Die Pfade werden einmal je Sicht sortiert**, nicht bei jedem Aufruf von
   `listFiles`. Jeder Aufruf bekommt eine eigene Kopie.
4. **Die Ausgabe von `git ls-tree` wird mit `indexOf` ausgewertet.** Der Pfad
   ist alles nach dem ersten Tabulator und darf jedes Zeichen enthalten. Als
   Blob gilt ein Eintrag mit dem Typ `blob` und einer ID von 40 Zeichen
   (SHA-1) oder 64 Zeichen (SHA-256).

## Considered Options

- **Die Liste in `SystemGit` über mehrere Läufe behalten**, je Commit.
  Verworfen: Sie bliebe zwischen den Läufen im Speicher, und ihr Speicher
  wächst mit der Zahl der Dateien. Je Lauf einmal zu listen kostet bei
  100 000 Notizen etwa 30 ms.
- **Das Sortieren überspringen, wenn git schon sortiert liefert.**
  Verworfen: Es spart weniger als 1 ms und braucht eine eigene Prüfung.
- **Im Lauf nur die Blob-IDs der geänderten Dateien holen**, statt den
  ganzen Baum zu listen. Nicht gebaut: Solange der Abgleich nach jedem Lauf
  (Regel 3) alle Blobs vergleicht, braucht der Lauf die Liste ohnehin.

## Consequences

- Ein kleiner Lauf startet ein `git ls-tree` über den ganzen Baum statt zwei
  bis drei. Ein Schreibvorgang listet für die abgeleiteten Dateien nur
  noch den Ordner seines Bundles; im Wurzel-Bundle ist das weiterhin der
  ganze Baum.
- Gemessen am 2026-11-30 auf dem Mac des Nutzers (Throwaway Test unter
  vitest, 100 000 Notizen in 100 Bundles, `core.fsmonitor` nicht gesetzt).
  «gross − klein», ms je Schreibvorgang, Antwort + Lauf, vorher → nachher:

  | Teil | vorher | nachher |
  |---|---|---|
  | `git ls-tree` | 54 + 39 | 7 + 12 |
  | Notizen lesen (`prefetch`) | 30 + 45 | 1 + 3 |
  | Dateien am Commit (`listFiles`, enthält das Warten auf `ls-tree`) | nicht einzeln gemessen | 14 + 21 |

  Bis zur Antwort, Median im grossen Bestand (im kleinen):

  | Schreibvorgang | vorher | nachher | «gross − klein» vorher → nachher |
  |---|---|---|---|
  | Abschnitt ändern | 265 (81) | 242 (83) | 184 → 159 |
  | Abschnitt anlegen | 1 326 (734) | 1 107 (695) | 592 → 412 |
  | Kante in anderes Bundle | 599 (169) | 408 (169) | 430 → 239 |
  | neue Notiz | 1 469 (710) | 1 068 (675) | 759 → 393 |
  | Notiz ablegen | 505 (164) | 336 (158) | 341 → 178 |

  Der Lauf danach dauert im grossen Bestand etwa 0,3 s statt 0,5 s, im
  kleinen 0,15 s (der Wert vorher ist der gerundete vom 2026-11-29). Bis
  zur Antwort allein sinkt «gross − klein» bei vier von fünf
  Schreibvorgängen um mehr als 0,15 s; mit dem kürzeren Lauf zusammen bei
  allen fünf, bei «Abschnitt ändern» knapp. Zwischen zwei Läufen der Messung schwanken die Zahlen um einige
  zehn Millisekunden.
- Faktor gross gegen klein bis zur Antwort jetzt 1,6 bis 2,9 (vorher 1,8 bis
  3,5), der Lauf danach Faktor 2,0 bis 2,2. Die Grenze (Faktor 3) gilt
  damit überall, das Ziel (Faktor 1,5) nirgends.
- Was noch mit dem Bestand wächst, je Schreibvorgang zusammen rund 0,3 s:
  `git commit` (133 ms), `git status` und `git add` (31 ms), der Abgleich
  des Verzeichnisses mit git (`catalogPass` mit den Blobs des Verzeichnisses,
  54 ms), das eine `git ls-tree` je Lauf mit seiner Auswertung (Out of
  Scope).

## References

- `packages/mcp-server/src/git-adapter.ts`: `treeAt`, `parseLsTree`,
  `blobsUnder`, `showMany`
- `packages/mcp-server/src/indexer/git-tree-fs.ts`
- `packages/mcp-server/src/indexer/indexer.ts`: `passFor`, `catalogPass`,
  `notesWhoseBundleChanged`, Konsistenzprüfung
- Test: `packages/mcp-server/test/git-show-many.test.ts`, «one listing of
  the tree»
- [ADR 0059](0059-kleiner-lauf-nur-ueber-die-betroffenen-notizen.md),
  [ADR 0060](0060-bundle-karte-am-letzten-commit-und-git-fuer-viele-dateien.md)
