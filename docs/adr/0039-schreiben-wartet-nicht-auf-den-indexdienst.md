# ADR 0039 — Ein Schreibaufruf wartet nicht auf den Lauf des Indexdienstes; der nächste Lesevorgang im selben Prozess wartet auf ihn. Ein Lauf fragt git seltener

## Status

Accepted, 2026-11-23. Ändert die Zusage aus
[`entwurf/cloud-endpunkt-und-verzeichnis.md`](../entwurf/cloud-endpunkt-und-verzeichnis.md) §1.3, Punkt 3 («der Durchgang
läuft, bevor das Schreiben antwortet») für den Indexdienst im eigenen
Prozess (`TAFLUX_INDEXER=inprocess`) und im Testprozess. Über HTTP ändert
sich nichts.

## Context

Seit 2026-11-20 wartete ein Schreibaufruf im eigenen Prozess, bis der
Indexdienst seinen Commit eingelesen hatte (`SystemGit.commit` →
`onCommit` → `changed()` → `Indexer.sync()`). So fand der nächste
Lesevorgang die Änderung sicher. Die Tests wurden dadurch langsamer
(`todo.md`, «Testdauer»).

Gemessen am 2026-11-23 im Container (2 Kerne), auf der Demo
«Ingenieurbüro», ein Schreibaufruf ohne andere Tests daneben, je fünf
Aufrufe in drei Durchgängen:

| Teil | Zeit |
| --- | --- |
| git beim Schreiben (5–6 Prozesse) | 83–114 ms |
| Warten auf den Lauf des Indexdienstes | 110–163 ms |
| übrige Arbeit des Werkzeugs | ~150 ms |
| Summe | 345–441 ms |

Ein kleiner Lauf startete 31 git-Prozesse (rund 85 von 113 ms):
18 einzelne `git show` für die 16 Bundle-Manifeste, `schema/roles.md` und
`schema/trust-spaces.md`; je viermal dasselbe `git diff` und dasselbe
`git cat-file -e` (zwei Trust Spaces, Ort der Abschnitte,
Abschnittsverzeichnis).

Was schon da war: Das Abschnittsverzeichnis gleicht seine Zeilen bei jeder
Frage mit git ab (`CatalogDirectory.since`); nur die Listen
(`find_sections`) zeigen die Zeilen, wie sie gespeichert sind, und warten
auf Wunsch auf einen Commit (`commit`/`fresh`). Über HTTP wartete ein
Schreibaufruf nie (`IndexerClient.changed`).

## Decision

1. **`changed()` wartet nicht.** Im eigenen Prozess und im Testprozess
   stösst ein Commit einen Lauf an und kehrt sofort zurück. Commits während
   eines Laufs nimmt **ein** weiterer Lauf mit; er liest bis HEAD
   (`indexer/pass-queue.ts`).
2. **Gelesen wird erst nach dem Lauf.** Die Schnittstelle `IndexService`
   bekommt `settled()`: «die Läufe, die dieser Prozess angestossen hat,
   sind fertig». Darauf warten:
   - jeder Aufruf am Suchindex, den die Werkzeuge lesen (`afterPasses` in
     `tools/context.ts`; `query`, `backlinks`, `outlinks`, `classify`,
     `countWithheld` …), aber nicht das Öffnen des Index;
   - die Listen des Abschnittsverzeichnisses (`lists()`); die übrigen
     Fragen an das Verzeichnis gleichen sich selbst mit git ab und warten
     nicht;
   - die Zählungen und `classify` des Indexdienstes, «Konsistenz prüfen».
   Über HTTP gibt `settled()` sofort zurück; dort bleibt alles wie bisher.
3. **Ein Lauf fragt git seltener.** Die Bundle-Karte liest auf einer
   Commit-Ansicht alle Manifeste und `schema/roles.md` mit einem Prozess
   (`git cat-file --batch`, `GitTreeFileSystem.prefetch`). Ob die Marke ein
   Commit ist und was sich seither geändert hat, fragt ein Lauf einmal und
   merkt es sich bis zum nächsten Lauf.
4. **«Alles neu lesen» wird erst nach dem Warten markiert**
   (`Indexer.sync({ full: true })`). Vorher konnte ein schon laufender Lauf
   die Marke verbrauchen, und der eigene Lauf meldete 0 Notizen. Das war
   auch vorher mit der Prüfung alle 10 s möglich; mit Punkt 1 trat es in
   einem Test auf.

## Considered Options

- **Wartestelle beim Öffnen des Index** statt bei jedem Aufruf. Nicht
  gewählt: Fast jeder Schreibweg öffnet den Index (`safeIndex`, 25 Stellen),
  die meisten nutzen ihn nicht. Jeder hätte auf den Lauf des Schreibaufrufs
  davor gewartet, und Punkt 1 hätte kaum etwas gebracht.
- **Zuerst die Schreibwege ohne Index-Parameter** («A» im Gespräch vom
  2026-11-23). Nicht nötig für die Zeit: Mit der Wartestelle beim Aufruf
  wartet nur, wer wirklich liest. Das Aufräumen bleibt in `todo.md`.
- **Ende des Laufs über PostgreSQL `LISTEN/NOTIFY` melden**, auch an andere
  Prozesse. Nicht nötig: Im selben Prozess genügt ein Promise; über
  Prozessgrenzen gilt weiter `waitFor` der Listen.
- **Nichts am Warten ändern, nur Punkt 3.** Spart rund die Hälfte des
  Laufs, nicht das Warten.

## Consequences

- Gemessen 2026-11-23, gleiche Messung wie oben, alter und neuer Stand
  gleich nacheinander: ein Schreibaufruf 407–494 ms vorher, 298–367 ms
  nachher; der erste Schreibaufruf eines Tests (mit dem ersten, ganzen Lauf)
  1 005–1 040 ms vorher, 706–783 ms nachher.
- Ganzer Lauf `pnpm test`: siehe Bericht zum Paket; der Gewinn ist kleiner
  als beim einzelnen Aufruf, weil die Läufe im Hintergrund den Tests
  daneben Rechenzeit nehmen.
- Ein Test, der eine Suchdatenbank selbst öffnet, wartet vorher
  (`testIndexHarness().settled(root)`, TEST.md §2). Neun Testdateien sind
  angepasst.
- Beendet sich ein Prozess mit eigenem Indexdienst, während ein Lauf
  läuft, holt der nächste Lauf (beim Start oder nach 10 s) den Commit
  nach. `InProcessIndexService.close` wartet auf ihn.
- Ein Lauf kann noch laufen, wenn ein Test seinen Ordner schon gelöscht
  hat. Er scheitert dann still; `GitTreeFileSystem.prefetch` hinterlässt
  dabei keine unbehandelten Fehler mehr.
- Stolperdrähte: `mcp-server/test/pass-after-write.test.ts` (Schreiben
  wartet nicht, Lesen wartet, Manifeste mit einem Prozess, ein `git diff`
  je kleinem Lauf).

## References

- `packages/mcp-server/src/indexer/pass-queue.ts`, `in-process.ts`,
  `test-harness.ts`, `deferred-counts.ts`, `client.ts`, `port.ts`,
  `indexer.ts` (`sync`, `hasCommit`, `diffSince`), `git-tree-fs.ts`;
  `tools/context.ts` (`afterPasses`); `server.ts` (`lazyDirectory`);
  `bundle-registry.ts` (`readBundleMap`).
- ADR 0024 (Listen aus dem Verzeichnis), ADR 0028 (kleiner Lauf),
  ADR 0029 (Leistungsziel).
