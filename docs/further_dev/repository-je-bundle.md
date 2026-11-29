# Ein git-Repository je Bundle (oder je Leserkreis)

Stand 2026-11-29: Idee, nicht entschieden, nicht gebaut. Anlass waren die
Messungen der Schreibdauer bei sehr grossen Beständen (unten). Diese Notiz
hält fest, warum es sich lohnen könnte, was es kosten würde und welche
Schritte schon vorher helfen, ohne das Repository zu teilen.

## Wie es heute ist

Alle Bundles liegen in **einem** git-Repository (`TAFLUX_BUNDLE_ROOT`). Ein
Bundle ist ein Ordner mit einem Manifest (`.taflux.yaml`). Ein
Indexdienst liest dieses Repository und schreibt je Suchraum eine
Datenbank ([ADR 0003](../adr/0003-suchindex-in-postgres-je-raum-eine-datenbank.md),
[ADR 0007](../adr/0007-indexdienst-ein-schreiber-endpunkte-lesen.md)); darin ist die
Suchtabelle nach Bundle aufgeteilt
([ADR 0008](../adr/0008-partitionierung-nach-bundle.md)). In ein Repository
schreibt immer nur ein Vorgang zur Zeit
([ADR 0006](../adr/0006-schreiben-nacheinander-sperre-je-repository.md)).

Eine Teilung ist im Code schon vorgesehen: Hat ein Bundle einen engeren
Leserkreis als ein anderes im selben Repository, meldet taflux eine Warnung
(`repoScopeWarnings`, `packages/knowledge-store/src/bundles.ts`): Der
Leserkreis gilt nur in taflux, nicht in git; wer das Repository klonen
darf, liest beide Bundles samt Geschichte. Die Warnung rät, das engere
Bundle in ein eigenes Repository zu schneiden. Wie das geht, ist nirgends
beschrieben.

## Warum es sich lohnen könnte

### 1. Der Leserkreis gälte auch in git

Heute liest jede Person, die das Repository klonen, sichern oder auf dem
Server ansehen kann, alle Bundles. Mit einem Repository je Leserkreis zöge
git dieselbe Grenze wie taflux: für Backups, für Personen mit Zugang zum
Server und für eine spätere Zusammenarbeit über Forgejo
([`forgejo-und-pull-requests.md`](forgejo-und-pull-requests.md)).

### 2. Was mit der Grösse wächst, wüchse mit dem Bundle, nicht mit allem

Gemessen am 2026-11-29 mit Throwaway Tests: die Demo «Ingenieurbüro» plus
ein Bundle mit 100 000 Notizen zu je vier Abschnitten, ein Suchraum, auf
dem Mac des Nutzers.

| Was | 100 000 Notizen | wächst mit |
| --- | --- | --- |
| `git add` und `git commit` einer einzigen Datei | 0,49 s | dem Repository |
| alle Dateien auflisten (Prüfung vor jedem Commit, `fs.listFiles(".")`) | 0,35–0,65 s | dem Repository |
| wo jeder Abschnitt liegt (`sectionPlaces`, jeder kleine Lauf) | 0,33 s | dem Repository |
| die Einträge des Kanten-Caches lesen, wenn eine ID ihren Ort ändert ([ADR 0054](../adr/0054-nur-kanten-auf-abschnitte-mit-neuem-ort-neu-schreiben.md)) | 1,16 s | dem Repository |
| ein Text ändern, ganz (ohne Indexdienst) | 0,98–1,25 s | |
| kleiner Lauf nach einer Textänderung | 0,97 s | |
| erster voller Lauf | 1 158 s (19 min) | stärker als das Repository |

Bei 10 000 Notizen antwortete ein Text ändern über den Server nach 0,15–0,2 s
und war nach weiteren 0,25 s eingelesen (`write.load.ts`). Eine Firma mit 50 Bundles zu je 10 000 Notizen
hätte heute ein Repository mit 500 000 Notizen; jeder Commit und jeder
volle Lauf richtete sich nach dieser Zahl, nicht nach dem Bundle.

Die Einstellungen von git für grosse Repositories (`feature.manyFiles`,
`core.fsmonitor`) brachten beim Commit 9 % bzw. 20 %; `core.fsmonitor` gibt
es eingebaut nur auf macOS und Windows, im Betrieb läuft taflux unter Linux.
Sie ersetzen die Teilung nicht.

## Was es kosten würde

- **Ein Schreibvorgang über mehrere Bundles ist kein einzelner Commit
  mehr.** Ablösen in ein anderes Bundle (`supersede_note`) und das
  Verschieben einer Notiz in ein anderes Bundle, bei dem taflux die Verweise
  in anderen Bundles mitnimmt, schreiben heute mehrere Bundles in einem
  Commit: alles oder nichts
  ([ADR 0026](../adr/0026-alles-oder-nichts-nicht-committete-aenderungen-bleiben-unberuehrt.md)).
  Über mehrere Repositories bräuchte das eine eigene Reihenfolge mit
  Wiederaufnahme nach einem Abbruch.
- **Verschieben in ein anderes Bundle** würde Löschen in einem Repository
  und Anlegen in einem anderen; die Geschichte der Notiz bliebe im alten.
- **Gemeinsame Dateien:** `schema/` (Vokabular, Rollen, Trust Spaces,
  `repo.md`) gilt heute für alle Bundles. Es bräuchte ein eigenes Repository
  dafür, und jede Änderung dort beträfe alle anderen.
- **Bundles in Bundles** (ein Bundle als Unterordner eines anderen) liessen
  sich nicht einfach als getrennte Repositories abbilden.
- **Der Indexdienst** beobachtete viele Repositories, mit einer Marke
  «eingelesen bis Commit X» je Repository statt einer.
- **Betrieb:** viele Repositories sichern, wiederherstellen und
  berechtigen statt eines.

Was schon passt: Eine Kante über eine Bundle-Grenze nennt ihr Ziel mit der
ID des Bundles (`bnd_…:sec-…`), nicht mit einem Pfad
([ADR 0017](../adr/0017-keine-includes-kanten-ueber-bundle-grenzen.md)). Sie
bliebe gültig, wenn das Ziel in einem anderen Repository liegt. Der Eingang
liegt schon je Bundle ([ADR 0013](../adr/0013-eingang-je-bundle.md)).

## Was vorher hilft, ohne das Repository zu teilen

Diese Schritte nehmen einen Teil des Nutzens vorweg und wären bei einer
späteren Teilung ohnehin nötig:

1. **Der volle Lauf nur für das betroffene Bundle.** Ändert sich das
   Manifest eines Bundles, liest der Indexdienst heute alles neu
   (`changesStructure`, [ADR 0028](../adr/0028-kleiner-lauf-und-neu-einlesen-des-indexdienstes.md),
   [ADR 0033](../adr/0033-neu-einlesen-nur-wo-eine-aenderung-wirkt.md)). Nötig wäre
   nur dieses Bundle und die Kanten, die hinein- oder hinausführen.
2. **Kanten zuerst im Bundle, dann über die Grenze** (Vorschlag des Nutzers,
   2026-11-29). Kanten über Bundle-Grenzen sind selten, gerade in grossen
   Bundles. Ändert eine ID in Bundle X ihren Ort, genügten die Einträge des
   Kanten-Caches von X und eine kleine Tabelle der Kanten aus anderen
   Bundles nach X, mit der Ziel-ID als Spalte. Heute liest der Lauf den
   Cache des ganzen Repositorys
   ([ADR 0053](../adr/0053-kanten-je-notiz-im-cache-der-geschlossensten-datenbank.md),
   ADR 0054).
3. **Die Arbeit jedes Schreibvorgangs auf das Bundle beschränken:** nur die
   Dateien des Bundles auflisten (falls die Prüfung vor dem Commit das
   zulässt) und `git ls-tree` nur über den Ordner des Bundles
   (`blobsUnder` liest heute das ganze Repository und filtert danach).

## Offene Fragen

- Wie gross werden Bestände im Betrieb, und wie viele Bundles hat eine
  Firma? Davon hängt ab, ob die Schritte oben genügen.
- Wie selten sind Kanten über Bundle-Grenzen in echten Beständen? In der
  Demo gibt es einige; gezählt sind sie nicht.
- Ein Repository je Bundle oder je Leserkreis? Je Leserkreis hiesse
  weniger Repositories und dieselbe Grenze in git; je Bundle das kleinste
  Wachstum.
- Wo läge `schema/`, und wie erführen die anderen Repositories von einer
  Änderung dort?
