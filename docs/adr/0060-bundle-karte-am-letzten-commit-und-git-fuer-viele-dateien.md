# ADR 0060 — Manifeste und Rollen gelten am letzten Commit; der Schreibvorgang listet nur sein Bundle; git für viele Dateien

## Status

Accepted, 2026-11-29, vom Nutzer so entschieden (Stelle 1, Teil 2
«Schreibseite und git», Gespräch vom 2026-11-29; Punkt 1 Variante A).
Grenze wie in ADR 0059: Bei 100 000 Notizen in 100 Bundles dauert ein
Schreibvorgang höchstens 1,5-mal so lange wie im kleinen Bestand (Ziel);
Faktor 3 ist noch annehmbar. Gemessen: siehe Consequences.

## Context

Nach ADR 0059 lag bei 100 000 Notizen der Rest eines Schreibvorgangs bis
zur Antwort fast ganz auf der Schreibseite des Servers und in git, je
Schreibvorgang («gross − klein», gemessen am 2026-11-29):

- die Manifeste suchen (`find` über alle Ordner, für die Bundle-Karte),
  mehrmals je Schreibvorgang: 270 ms;
- alle Dateien auflisten, damit die Prüfung vor dem Commit Sidecar-Dateien
  (`.meta.yaml`) findet: 176 ms;
- git (`commit`, `status`, `add`, `ls-tree`): rund 300 ms.

Hochgerechnet auf 1 000 000 Notizen wären das 7 s je Schreibvorgang.

Die Bundle-Karte (wer liest, ändert, bestätigt) kam bisher bei jedem
Aufruf von der Festplatte: Ein Manifest, das jemand von Hand änderte und
nicht committete, galt sofort, auch für die Leserechte. Eine von Hand
geänderte, nicht committete Notiz dagegen überschreibt taflux nicht, und
der Editor zeigt einen Hinweis (2026-11-21).

git, gemessen auf dem Mac des Nutzers mit 100 000 Dateien (git 2.54,
Median ms):

| Einstellung | status | add | commit | ls-tree |
|---|---|---|---|---|
| keine | 165 | 39 | 126 | 35 |
| `feature.manyFiles` | 106 | 27 | 112 | 36 |
| `core.fsmonitor` und `core.untrackedCache` | 49 | 46 | 50 | 35 |
| `feature.manyFiles` und `core.fsmonitor` | 41 | 40 | 41 | 35 |
| `core.splitIndex` | 141 | 21 | 110 | 35 |
| alle drei | git stürzt ab (`BUG: fsmonitor.c`) | | | |

`core.fsmonitor` gibt es nur auf macOS und Windows. taflux läuft im
Betrieb auf macOS und in Linux-Containern.

### Out of Scope

- Commits ohne den Index von git (`hash-object`, `mktree`,
  `commit-tree` nur für die geänderten Ordner): damit wüchse git nicht mehr
  mit der Zahl der Dateien. Aufwendiger; ein eigener Schritt, wenn der
  Bestand gegen 1 000 000 Notizen geht.
- Was im Indexdienst noch mit dem Bestand wächst (alle Dateien am Commit,
  die Blobs des Verzeichnisses; ADR 0059, Consequences).
- Ein Schreibvorgang in das Wurzel-Bundle oder in eine Datei ausserhalb
  jedes Bundles listet weiterhin den ganzen Ordner (Decision 2).

## Decision

1. **Die Bundle-Karte eines Repositorys ist die seines letzten
   Commits:** die Manifeste `.taflux.yaml` **und die Rollen in
   `schema/roles.md`**, beide so, wie sie committet sind. Beide zusammen
   bestimmen die Leserechte. Von Hand geändert, gelten sie erst mit ihrem
   Commit, wie eine von Hand geänderte Notiz.
   - Die Karte bleibt je Repository und Commit im Speicher. Für einen neuen
     Commit fragt taflux git nur, was sich seither geändert hat
     (`git diff --name-only`); gelesen wird sie nur neu, wenn ein Manifest
     oder die Rollen darunter sind.
   - Den Commit liest taflux direkt aus `.git` (ohne git-Prozess).
   - Ist der Ordner nicht die Spitze eines Repositorys mit einem Commit,
     kommt die Karte wie bisher von der Festplatte.
2. **Die Prüfung auf Sidecar-Dateien sieht nur die Bundles, die der
   Schreibvorgang ändert.** Sie ist eine Prüfung des Formats, keine der
   Sicherheit; eine Sidecar-Datei anderswo ist nicht die Folge dieses
   Schreibvorgangs, und die Konsistenzprüfung liest jede Datei.
3. **git:** Beim Start setzt der Server im Repository
   `feature.manyFiles=true`, und mit `TAFLUX_GIT_FSMONITOR=true` auch
   `core.fsmonitor=true` (für macOS), jeweils nur, wo das Repository keinen
   eigenen Wert hat. Nie `core.splitIndex`.

## Considered Options

- **B: Die Festplatte bleibt massgebend**, mit kleineren Massnahmen (die
  Karte einmal je Schreibvorgang lesen). Verworfen am 2026-11-29: Die Suche
  über alle Ordner bliebe und wüchse weiter mit dem Bestand.
- **Die Karte über Änderungszeiten der Ordner behalten.** Schon am
  2026-11-22 verworfen (fs-adapter.ts, `listNamed`): ein Zwischenspeicher
  an der Prüfung der Leserechte, mit eigenen Fehlerfällen.
- **`core.splitIndex`**: spart beim Schreiben des Index, stürzt aber mit
  `core.fsmonitor` ab (git 2.43 im Container, 2.54 auf dem Mac).

## Consequences

- Wer ein Manifest oder die Rollen von Hand ändert, muss committen, damit
  die Änderung gilt. Über taflux geänderte Manifeste (Bundle anlegen,
  Leser ändern) sind immer committet.
- Ein Repository, das taflux einmal gestartet hat, behält
  `feature.manyFiles` (unter anderem Index-Format 4). Wer das nicht will,
  setzt den Wert im Repository selbst; taflux lässt ihn dann.
- Gemessen am 2026-11-29 auf dem Mac des Nutzers (Throwaway Test unter
  vitest, 100 000 Notizen in 100 Bundles, nach ADR 0059; `core.fsmonitor`
  nicht gesetzt, also wie unter Linux). «gross − klein», ms je
  Schreibvorgang bis zur Antwort, vorher → nachher:

  | Teil | vorher | nachher |
  |---|---|---|
  | Manifeste suchen | 270 | 0 (sucht nicht mehr) |
  | Dateien für die Prüfung auf Sidecar-Dateien | 176 | 0 |
  | `git status` | 50 | 24 |
  | `git add` | 25 | 10 |
  | `git commit` | 177 | 144 |

  Bis zur Antwort, Median im grossen Bestand (im kleinen):

  | Schreibvorgang | vorher | nachher |
  |---|---|---|
  | Abschnitt ändern | 851 | 265 (81) |
  | Abschnitt anlegen | 1 982 | 1 326 (734) |
  | Kante in anderes Bundle | 1 328 | 599 (169) |
  | neue Notiz | 1 999 | 1 469 (710) |
  | Notiz ablegen | 1 007 | 505 (164) |

  Faktor 1,8 bis 3,5 gegen den kleinen Bestand; der kleine Lauf danach
  Faktor 2,8. Damit liegt die Grenze (Faktor 3) knapp nicht überall. Was
  noch mit dem Bestand wächst, je Schreibvorgang zusammen rund 0,4 s bei
  100 000 Notizen: `git commit` (der Index wird ganz geschrieben), `git
  ls-tree` über alles, die Blobs des Verzeichnisses, `catalogPass`, das
  Lesen der Notizen (Out of Scope).
