# ADR 0062 — taflux committet ohne den Index von git und hält dabei dessen Sperre selbst

## Status

Accepted, 2026-11-30, vom Nutzer so entschieden (Stelle 1, Teil 4, Gespräch
vom 2026-11-30; allen drei Empfehlungen gefolgt). Grenze, vor der Messung
festgelegt: Der Commit ohne den Index braucht samt dem Nachtragen im Index
höchstens halb so lange wie der Weg mit `git commit`, bei 100 000 Dateien.
Gemessen: 90 statt 188 ms (Consequences).

## Context

Nach [ADR 0061](0061-den-baum-eines-commits-einmal-listen.md) wuchs bei
100 000 Notizen vor allem noch git mit dem Bestand: je Schreibvorgang
`git commit` 133 ms, `git status` und `git add` 31 ms mehr als im kleinen
Bestand. Hochgerechnet auf 1 000 000 Notizen wären das etwa 1,7 s.

`git commit -- <pfade>` baut für einen Commit einzelner Pfade einen
vorläufigen Index aus dem ganzen letzten Commit und schreibt danach den Index
von git (`.git/index`) neu. Beides wächst mit der Zahl aller Dateien.
`git status -- <pfad>` und `git add` lesen den ganzen Index.

Ein Commit lässt sich auch ohne den Index bauen: `git hash-object` legt den
Inhalt ab, `git mktree` baut die geänderten Ordner neu, `git commit-tree`
erstellt den Commit, `git update-ref` setzt den Branch. Danach stimmt der
Index aber nicht mehr mit dem neuen Commit überein. Weil ein Commit von Hand
vorgesehen ist (eine von Hand geänderte Notiz gilt erst mit ihrem Commit,
[ADR 0060](0060-bundle-karte-am-letzten-commit-und-git-fuer-viele-dateien.md)),
würde ein solcher Commit für die Dateien von taflux den alten Stand aus dem
Index committen und die Änderungen von taflux still zurücknehmen.

Gemessen am 2026-11-30 auf dem Mac des Nutzers, Kopie des Messbestands mit
100 000 Dateien, Median aus 7 Commits (Wegwerf-Skript):

| Weg | Teile | zusammen |
|---|---|---|
| mit `git commit` | `add` 18, `status` 19, `commit` 143, `log` 9 ms | 188 ms |
| ohne den Index | 7 git-Aufrufe zu je etwa 7 ms, `mktree` des Ordners (1 000 Dateien) 23 ms; dazu `update-index` für die geänderte Datei 13 ms | 90 ms |
| Prüfung «Datei = Commit» | `git status -- pfad` 18 ms; Hash der Datei gegen den Blob im letzten Commit 9 ms | |

Danach stimmten Index, Arbeitsbaum und letzter Commit überein.

Im Messtest kostete `git mktree` danach 43 ms je Schreibvorgang (der Ordner
des Bundles mit 1 000 Notizen und die Wurzel). Einzeln gemessen am
2026-11-30, Median ms:

| Einträge im Ordner | `git mktree` | Baum in Node gebaut + `git hash-object -t tree` |
|---|---|---|
| 115 (Wurzel) | 8,8 | 0,1 + 6,6 |
| 1 000 | 21,5 | 0,5 + 7,4 |
| 1 000 und Wurzel in einem Aufruf | – | 0,6 + 7,7 |
| 10 000 | 151,9 | 4,1 + 9,4 |
| 100 000 | 1 452 | 54 + 18,6 |

Ein git-Prozess ohne Arbeit kostet 6,6 ms. `mktree` braucht etwa 15 µs je
Eintrag; mit `--missing` (ohne Suche nach jedem Objekt) und mit
`core.fsync=none` gleich viel. Beide Wege ergeben dieselben IDs.

### Out of Scope

- Weniger git-Prozesse je Schreibvorgang (den letzten Commit direkt aus
  `.git` lesen, mehrere Bäume mit einem Aufruf lesen): ein eigener Schritt.
- Was im Indexdienst noch mit dem Bestand wächst (ADR 0061, Consequences).

## Decision

1. **Der Commit ohne den Index.** taflux legt den Inhalt jeder geänderten
   Datei mit `git hash-object -w` ab, mit denselben Filtern wie `git add`.
   Es liest die Ordner auf dem Weg zu jeder Änderung aus dem letzten Commit
   (`git ls-tree`) und lässt alle anderen, wie sie sind. Die neuen Bäume
   baut taflux selbst im Format von git (je Eintrag Modus, Name, Null-Byte,
   ID; sortiert nach den Bytes des Namens, ein Ordner, als endete sein Name
   mit `/`). Alle Bäume eines Commits schreibt ein einziger Aufruf
   `git hash-object -w -t tree`, der jeden Baum vor dem Schreiben prüft wie
   `git fsck`. taflux vergleicht die IDs, die git zurückgibt, mit den selbst
   berechneten. Lehnt git einen Baum ab oder weicht eine ID ab, scheitert der
   Schreibvorgang nicht: taflux committet ihn mit `git commit`, ebenso alle
   späteren in diesem Repository bis zum nächsten Start, und schreibt den
   Grund einmal ins Betriebsprotokoll. Ob das git auf dem Rechner Bäume
   überhaupt prüft, fragt taflux einmal je Repository und Prozess mit einem
   falsch sortierten Baum, den git ablehnen muss; tut es das nicht,
   committet taflux mit `git commit`. Ein Ordner, der leer
   wird, verschwindet, wie bei `git commit`. Den letzten Commit liest taflux
   direkt aus `.git` (wie die Bundle-Karte, ADR 0060), sonst mit
   `git rev-parse`. Die Nachricht
   bereinigt taflux so, wie `git commit -m` es tut (Leerzeichen am
   Zeilenende, mehrere Leerzeilen); Autor, Committer und Datum sind dieselben
   wie bisher.
2. **Die Sperre hält taflux selbst.** taflux legt `.git/index.lock` an, nach
   der Regel von git: Die Datei darf noch nicht existieren. Darin trägt es
   in einer Kopie des Index nur die geänderten Dateien nach (`git
   update-index --index-info` mit `GIT_INDEX_FILE`). Dann setzt es den
   Branch mit `update-ref`, mit dem alten Commit als Bedingung, und ersetzt
   den Index durch die Kopie; damit ist auch die Sperre aufgehoben. Ein
   Commit von Hand während dieser Zeit scheitert an der Sperre, wie heute
   während `git commit`. Eine Sperre eines anderen Prozesses entfernt taflux
   nie; es wartet wie bisher etwa 1,5 s und meldet dann dieselbe Fehlermeldung
   wie git.
3. **Wo `git commit` mehr tut, committet taflux wie bisher mit ihm.**
   - Hooks für Commits (`pre-commit`, `prepare-commit-msg`, `commit-msg`,
     `post-commit`), die ausführbar sind: geprüft bei jedem Commit;
   - `commit.gpgSign`, ein eigener Wert für `commit.cleanup` oder für
     `i18n.commitEncoding`: gelesen einmal je Repository und Prozess.

   Der Grund steht einmal im Betriebsprotokoll. Ebenso wie bisher committen:
   der erste Commit eines Repositorys, ein Repository ohne Index, ein Pfad,
   der keine gewöhnliche Datei ist (Ordner, Symlink, Submodul), ein Pfad mit
   Zeilenumbruch oder einem Teil `.`, `..` oder `.git`, ein Ordner mit einem
   Namen, der kein gültiges UTF-8 ist, ein Pfad in einer anderen
   Unicode-Form als NFC, eine neue Datei, deren Name sich bei
   `core.ignoreCase` nur in der Gross- und Kleinschreibung von einer
   vorhandenen im selben Ordner unterscheidet, ein Pfad, den es weder
   auf der Platte noch im letzten Commit gibt, und eine neue Datei, die
   `.gitignore` nennt. Für diese Fälle gibt `git add` wie bisher seine eigene
   Fehlermeldung.
4. **Das Housekeeping von git** (`git maintenance run --auto`: Es packt die
   losen Objekte, wenn es viele sind) startet taflux nach jedem Commit ohne
   den Index selbst, wie `git commit` es tut, und wartet nicht darauf. Mit
   `maintenance.auto=false` nicht.
5. **Die Prüfung, ob die Datei auf der Platte die committete ist**
   (`isCommitted`; in der Prüfung vor dem Schreiben, im Vier-Augen-Prinzip
   und im Hinweis des Editors): Hat der Inhalt der Datei genau den Blob, den
   der letzte Commit für sie hat, gilt sie als committet. Sonst entscheidet
   wie bisher `git status`.

## Considered Options

- **Den Index asynchron nach dem Commit nachtragen.** Verworfen: Das
  Nachtragen kostet 13 ms bei 100 000 Notizen, geschätzt etwa 0,1 s bei
  1 000 000. Dafür bliebe ein Zeitfenster, in dem ein Commit von Hand die
  Änderung von taflux zurücknimmt, und nach einem Absturz dazwischen bliebe
  der Index falsch.
- **Ohne eigene Sperre, nur mit der Bedingung bei `update-ref`.**
  Verworfen: In den rund 90 ms könnte ein Commit von Hand die Änderung von
  taflux zurücknehmen oder unter dem Namen der Person committen, die von Hand
  committet; dann fehlte die Autorenschaft, die taflux festhält.
- **Den Index gar nicht nachtragen.** Verworfen aus demselben Grund: Jeder
  spätere Commit von Hand nähme die Änderungen von taflux zurück.
- **`core.splitIndex`**, damit git nur einen kleinen Teil des Index schreibt:
  schon in ADR 0060 verworfen (git stürzt mit `core.fsmonitor` ab).
- **Die Bäume mit `git mktree` bauen**, einen Prozess je Ordner. So gebaut
  bis zur Messung vom 2026-11-30, dann ersetzt: etwa 15 µs je Eintrag, ein
  Ordner mit 10 000 Notizen kostete 152 ms je Schreibvorgang (Context).
- **Alle Objekte selbst in `.git/objects` schreiben**, ganz ohne git-Prozess.
  Verworfen: Das hiesse, das Schreiben von git nachzubauen (Komprimierung,
  Filter, Rechte, `core.fsync`, Alternates). Beim Bauen der Bäume rechnet
  taflux nur den Inhalt; schreiben und prüfen tut git.
- **`git fast-import`** für Inhalt, Bäume und Commit in einem Prozess.
  Verworfen: Jeder Commit legte ein eigenes Pack an; ab 50 Packs packt git
  das ganze Repository neu.
- **`git write-tree` auf der Kopie des Index** statt die Bäume zu bauen.
  Verworfen: Es committete auch, was jemand von Hand gestaged hat.

## Consequences

- Der Commit wächst nur noch mit den Ordnern, die er ändert, und mit dem
  Nachtragen im Index (einmal lesen und schreiben, ohne Aufbau aus dem
  ganzen Commit). Ein Ordner mit 10 000 Notizen kostet zum Bauen des Baums
  etwa 14 ms, einer mit 100 000 etwa 73 ms. Empfohlen bleiben höchstens
  etwa 100 Notizen je Ordner, mit Unterordnern im Bundle.
- Gemessen am 2026-11-30 auf dem Mac des Nutzers (Throwaway Test unter
  vitest, 100 000 Notizen in 100 Bundles, nach ADR 0061). Der Commit kostet
  im kleinen Bestand 63 ms (mit `git commit` etwa 70 ms), im grossen 91 ms.
  Bis zur Antwort, Median im grossen Bestand (im kleinen), vorher → nachher:

  | Schreibvorgang | vorher | nachher |
  |---|---|---|
  | Abschnitt ändern | 242 (83) | 153 (87) |
  | Abschnitt anlegen | 1 107 (695) | 889 (712) |
  | Kante in anderes Bundle | 408 (169) | 282 (167) |
  | neue Notiz | 1 068 (675) | 871 (693) |
  | Notiz ablegen | 336 (158) | 199 (178) |

  Faktor gross gegen klein bis zur Antwort 1,1 bis 1,8 (vorher 1,6 bis
  2,9). Was im Commit noch mit dem Bestand wächst: `update-index` (11 ms)
  und `hash-object` (6 ms). Der Lauf danach ist unverändert (ADR 0061).
- Ein Grenzfall der Prüfung «Datei = Commit» ändert sich: Hat jemand von
  Hand eine andere Fassung gestaged (`git add`) und die Datei auf der Platte
  wieder auf den Stand des Commits gebracht, schreibt taflux jetzt. Bisher
  verweigerte es den Schreibvorgang. Die gestagte Fassung verschwindet dann
  aus dem Index; in git bleibt sie als Objekt.
- Was jemand anderes gestaged hat, bleibt gestaged, wie bei
  `git commit -- <pfade>`.
- Die Einträge, die taflux im Index nachträgt, haben keine Angaben aus dem
  Dateisystem (Zeit, Grösse). Das nächste `git status` liest diese Dateien
  darum einmal und vergleicht ihren Inhalt.
- Ein Absturz von taflux mitten in einem Commit hinterlässt, was ein Absturz
  von `git commit` im selben Moment hinterlässt: die Sperre
  `.git/index.lock`, Objekte, auf die nichts zeigt, und, wenn der Branch
  schon gesetzt war, einen Index, der die letzte Änderung noch nicht kennt
  (die fertige Fassung liegt in der Sperre). Nichts Committetes geht
  verloren; der Indexdienst liest nur Commits. Solange die Sperre liegt,
  scheitern Schreibvorgänge mit einer Meldung. Reparatur für beide Fälle,
  wenn kein taflux und kein git mehr läuft: `rm .git/index.lock`, dann
  `git reset -q` (Index = letzter Commit, die Dateien bleiben). Was danach
  `git status` zeigt, wurde nicht mehr committet (`INSTALL.md`).

## References

- `packages/mcp-server/src/git-adapter.ts`: `commit`, `commitWithoutIndex`,
  `buildCommitTree`, `treeObject`, `writeTrees`, `commitWithIndexBecause`,
  `cleanMessage`, `isCommitted`, `headFromDotGit`
- Test: `packages/mcp-server/test/git-commit-without-index.test.ts`
- `INSTALL.md` (Hooks, Signatur, Sperre)
- [ADR 0019](0019-schreiben-im-team-direkt-auf-main.md) (Prüfung «Datei = Commit»)
