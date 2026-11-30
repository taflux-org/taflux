# ADR 0056 — Der Indexdienst rechnet die Arbeit je Notiz ab 500 Notizen in Worker-Threads und parst eine Notiz für die Begriffe nicht ein zweites Mal

## Status

Accepted, 2026-11-29, vom Nutzer so entschieden (Vorhaben 2 «Worker-Threads
für die Arbeit je Notiz», Gespräch vom 2026-11-29), unter der Bedingung, die
vor der Messung festgelegt wurde: Die Worker bleiben nur, wenn sie den vollen
Lauf gegenüber «nur kein zweites Parsen» um mindestens 25 % verkürzen und
dabei höchstens 1 GB mehr Speicher brauchen. Gemessen: 28 % und 823 MB
(Consequences).

## Context

Ein voller Lauf des Indexdienstes rechnet für jede Notiz dasselbe: Er parst
den Text (`parseDocument`), bestimmt die IDs der Abschnitte (für den Ort,
an dem eine Kante endet), für jeden Raum die Einträge und die Kanten ohne
ihr Ziel (`entriesForNote`, `unresolvedEdgesForNote`), für einen
filternden Raum die Begriffe (`termsOfNote`) und die Zeile fürs
Verzeichnis (`catalogNoteFor`). Diese Arbeit hängt bei jeder Notiz nur von
ihr selbst, ihrem Bundle und den Räumen ab, nicht von anderen Notizen. Bis
zu diesem Entscheid lief sie im Hauptprozess nacheinander, auf einem Kern.

Gemessen am 2026-11-29 (Mac des Nutzers, ein Raum, ein Bundle): Bei
100 000 Notizen kosten Parsen, Einträge und Kanten sowie die Zeilen fürs
Verzeichnis zusammen rund 180 s eines Laufs von 631 s; bei 10 000 Notizen
rund 15 von 32 s. Ohne vitest, so wie der Server läuft, kostet eine Notiz
etwa 28 % weniger als in den Lasttests (Messung im Container: 1,55 statt
2,15 ms je Notiz, davon rund 60 % Parsen).

Die Zählung der Begriffe eines filternden Raums parste im vollen Lauf jede
Notiz ein zweites Mal (`readView` in `termUsageFor`).

Hat eine Notiz kaputtes YAML im Kopf, wirft `parseDocument`, und der ganze
Lauf scheitert. Das gilt vor und nach diesem Entscheid.

### Out of Scope

- Das Schreiben in die Datenbank regelt dieser Entscheid nicht.
- Was mit einer Notiz geschieht, die sich nicht parsen lässt, regelt er
  nicht; sie bricht den Lauf ab wie vorher.

## Decision

1. **Kein zweites Parsen für die Begriffe**, mit und ohne Worker: Die
   Zählung der Begriffe nimmt den Text, den der Lauf schon geparst hat.
   Nur eine Fassung von vor dem Commit wird neu geparst; sie ist nicht
   gehalten.
2. **Was ein Worker rechnet:** für eine Notiz die IDs ihrer Abschnitte, für
   jeden Raum ihre Einträge und ihre Kanten ohne Ziel, die Begriffe und die
   Zeile fürs Verzeichnis. Er ruft dazu dieselben Funktionen auf wie der
   Hauptprozess. **Im Hauptprozess bleiben** das Auflösen der Kanten (das
   braucht die Orte aller Notizen), die zweite, unabhängige Prüfung vor dem
   Schreiben in einen filternden Raum (Absicherung 1, `cloudRowRefusal`),
   die Vektoren und das Schreiben.
3. **Wann:** wenn ein Lauf für mehr als 500 Notizen rechnet (voller Lauf,
   Lauf für ein grosses Bundle, ein Commit mit vielen Notizen). Darunter
   rechnet der Hauptprozess wie vorher; der Start der Threads lohnt sich
   dann nicht.
4. **Wie viele:** Kerne minus eins, höchstens 8; einstellbar mit
   `TAFLUX_INDEX_WORKERS` (0 schaltet sie ab). Die Obergrenze schützt den
   Speicher: jeder Worker lädt die Bibliotheken selbst.
5. **Gleiches Ergebnis:** Die Ergebnisse liegen nach Pfad bereit; wer sie
   braucht, liest sie in derselben Reihenfolge wie vorher. Meldet ein
   Worker für eine Notiz einen Fehler, rechnet der Hauptprozess diese Notiz
   selbst und scheitert damit genau wie vorher.
6. **Die Worker-Datei** ist ein eigener Einstieg des Builds
   (`dist/indexer/note-worker.js`). Ohne sie, etwa unter vitest, wo es nur
   TypeScript gibt, rechnet der Hauptprozess. Ein eigener kleiner Pool,
   ohne neue Abhängigkeit.
7. **Tests:** Die automatischen Tests rechnen im Hauptprozess. Ein einziger
   Stolperdraht-Test startet die Worker aus `dist/` mit der Demo und prüft,
   dass die Konsistenzprüfung danach keine Abweichung findet. Die gründliche
   Prüfung (mehrere tausend Notizen, Zeilen mit und ohne Worker gleich)
   macht ein Throwaway Test vor dem Commit (Nutzer, 2026-11-29: in CI nur
   das Minimum).

## Considered Options

- **Nur kein zweites Parsen, ohne Worker** (rund 10 Zeilen statt rund 350).
  Gemessen und gegen die Worker abgewogen (Consequences). Verworfen, weil
  die Worker die vor der Messung gesetzte Bedingung erfüllten; knapp.
- **Nur das Parsen in Worker.** Verworfen: Den geparsten Baum
  zurückzuschicken kostet fast so viel wie das Parsen.
- **Kindprozesse statt Threads.** Teurer im Start, sonst gleich. Verworfen.
- **Eine Bibliothek für den Pool** (etwa piscina). Verworfen: eine neue
  Abhängigkeit für rund 60 Zeilen.
- **Alle Tests mit Workern.** Verworfen: langsamer, und beide Wege rufen
  dieselben Funktionen auf.

## Consequences

- Gemessen am 2026-11-29 auf dem Mac des Nutzers (8 Worker), mit dem
  Indexdienst selbst (`dist/bin/indexer.js`, ohne vitest), Demo plus 10 000
  Notizen, zwei Räume (`local`, `cloud`), je 3 Läufe, Median:

  | Fassung | voller Lauf | Lauf für ein Bundle¹ | «Neu einlesen» | Speicher höchstens |
  | --- | --- | --- | --- | --- |
  | vorher (`e6788c8`) | 44,6 s | 55,6 s | 44,6 s | 1 482 MB |
  | kein zweites Parsen | 39,6 s | 46,6 s | 42,7 s | 773 MB |
  | dazu Worker | 28,6 s | 35,9 s | 31,8 s | 1 596 MB |

  ¹ 10 000 Notizen, Leser geändert; ab Commit, mit 2 s Wartezeit des
  Dienstes. Der Speicher schwankte ohne Worker stark (738–1 527 MB), je
  nachdem, wann Node aufräumt. Alle Fassungen schrieben dieselben Zeilen
  (Prüfsumme je Tabelle).

  Eine erste Messung unter vitest hatte Faktor 2 gezeigt: Der Hauptprozess
  lud dort die langsameren Entwicklungsfassungen der Bibliotheken, die
  Worker die aus `dist/`. Messungen der Rechenzeit gehören darum an den
  Indexdienst selbst, nicht an vitest.
- Der Rest eines vollen Laufs ist Schreiben in PostgreSQL: je Raum eine
  Transaktion über eine Verbindung, die Räume nacheinander. Daran ändern
  die Worker nichts.
- Mehr Speicher für die Worker, weniger im Hauptprozess: Die geparsten
  Bäume bleiben in den Workern, der Hauptprozess bekommt nur Ergebnisse.
- **Abwägung, bewusst getragen:** Die Arbeit je Notiz läuft auf zwei Wegen
  (Worker und Hauptprozess). Beide rufen dieselbe Funktion
  (`computeNote`); die automatischen Tests prüfen den Weg über die Worker
  nur mit der Demo.
- Neu zu entscheiden, wenn die Arbeit je Notiz von anderen Notizen abhängt.

## References

- `packages/mcp-server/src/indexer/note-work.ts` (`computeNote`),
  `packages/mcp-server/src/indexer/note-pool.ts`,
  `packages/mcp-server/src/indexer/note-worker.ts`,
  `packages/mcp-server/src/indexer/indexer.ts`.
- Test: `packages/mcp-server/test/note-workers.test.ts`.
- [ADR 0053](0053-kanten-je-notiz-im-cache-der-geschlossensten-datenbank.md),
  [ADR 0055](0055-voller-lauf-je-bundle-bei-einer-manifest-aenderung.md).
