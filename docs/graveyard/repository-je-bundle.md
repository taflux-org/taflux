# Ein git-Repository je Bundle (oder je Leserkreis)

**ACHTUNG: Abglöst** durch "Protection zones: separate knowledge bases, joint queries"
in [separate-repositories-joint-queries.md](../entwurf/separate-repositories-joint-queries.md).

## Ehemals (nun veraltet - nicht mehr nachgeführt)

Stand: Idee, nicht entschieden, nicht gebaut. Anlass waren die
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

Gemessen mit Throwaway Tests: die Demo «Ingenieurbüro» plus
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
- **Gemeinsame Dateien:** `schema/` (Vokabular, Rollen, Vertrauensräume,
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
späteren Teilung ohnehin nötig. Sie helfen nur, wenn ein grosser Bestand
auf mehrere Bundles verteilt ist, etwa ein Archiv-Bundle neben dem
laufenden. Einem einzelnen Bundle mit 100 000 Notizen helfen sie nicht.
Geordnet danach, wie oft sie wirken (mit dem Nutzer
besprochen):

1. **Die Arbeit jedes Schreibvorgangs auf das Bundle beschränken.**
   Wirkt bei jedem Schreiben. Nur die Dateien des Bundles auflisten und
   `git ls-tree` nur über den Ordner des Bundles (`blobsUnder` liest heute
   das ganze Repository und filtert danach). Gewinn bei 100 000 Notizen
   in anderen Bundles: `listFiles` (0,35–0,65 s) und `sectionPlaces`
   (0,33 s) richteten sich nach dem Bundle. Der Commit selbst (0,49 s)
   bleibt. Offen: ob die Prüfung vor dem Commit nur das Bundle sehen darf.
2. **Kanten zuerst im Bundle, dann über die Grenze** (Vorschlag des
   Nutzers). Wirkt bei jedem Schreiben, das einen Ort ändert: neue,
   verschobene und gelöschte Notizen. Kanten über Bundle-Grenzen sind
   selten, gerade in grossen Bundles. Ändert eine ID in Bundle X ihren Ort,
   genügten die Einträge des Kanten-Caches von X und eine kleine Tabelle
   der Kanten aus anderen Bundles nach X, mit der Ziel-ID als Spalte.
   Heute liest der Lauf den Cache des ganzen Repositorys (1,16 s bei
   1,8 Mio. Kanten;
   [ADR 0053](../adr/0053-kanten-je-notiz-im-cache-der-geschlossensten-datenbank.md),
   [ADR 0054](../adr/0054-nur-kanten-auf-abschnitte-mit-neuem-ort-neu-schreiben.md)).
3. **Der volle Lauf je Bundle.** Wirkt selten, dann aber stark: Heute
   liest der Indexdienst bei jedem Anlass alles neu, bei 100 000 Notizen
   über Minuten, in denen die Suche den alten Stand zeigt. Mit einem
   Lauf je Bundle kostete es nur noch das eine Bundle. Anlässe:
   - Das Manifest eines Bundles ändert sich, auch beim Anlegen eines
     neuen Bundles (`changesStructure`,
     [ADR 0028](../adr/0028-kleiner-lauf-und-neu-einlesen-des-indexdienstes.md),
     [ADR 0033](../adr/0033-neu-einlesen-nur-wo-eine-aenderung-wirkt.md)).
   - **«Neu einlesen» für Bundle X** (Vorschlag des Nutzers): wenn der
     Konsistenz-Check Abweichungen nur in X findet. Dafür müsste er die
     betroffenen Bundles nennen.
   - **«Vektoren neu berechnen» für Bundle X** (Vorschlag des Nutzers).
     Der Vektor-Cache ist nach dem Hash des Texts geordnet, nicht nach
     Bundle: Vergessen werden die Vektoren der Texte von X. Steht derselbe
     Text auch anderswo, wird sein Vektor ebenfalls neu berechnet, mit
     demselben Ergebnis. Ein Wechsel des Modells betrifft ohnehin alles,
     denn das Modell ist Teil des Schlüssels.

   Was ein Lauf für Bundle X tun muss: in jedem Raum die Zeilen von X neu
   schreiben (die Partition von X in der Suchtabelle, die
   Verzeichniszeilen und die Einträge des Kanten-Caches von X); Kanten aus
   X gehen mit diesen Zeilen mit. Kanten aus anderen Bundles nach X setzt
   er neu, wo eine ID ihren Ort gewechselt hat, wie der kleine Lauf seit
   ADR 0054. Bei «Neu einlesen» gilt dabei jede ID von X als geändert,
   denn misstraut wird auch den Orten.

   **Zusatz: die Tree-id je Bundle.** In git hat jeder Ordner eine
   Tree-id, einen Hash über alles darin; ändert sich eine Datei im Bundle,
   ändert sich die id, auch bei einer Änderung an taflux vorbei. Merkt
   sich der Indexdienst je Bundle und Raum die Tree-id, für die er die
   Zeilen zuletzt vollständig geschrieben hat, kann ein abgebrochener
   Lauf dort weitermachen, wo er stand. Die Tree-ids aller Bundles liefert
   ein `git ls-tree` (bei 10 000 Dateien 15 ms). Eine Einstellung
   «archiviert» oder ein Datum der letzten Speicherung braucht es dafür
   nicht. Die Tree-id wird in derselben Transaktion gespeichert wie die
   Zeilen. Zum Schlüssel gehört, was von ausserhalb wirkt, wie beim
   Kanten-Cache: `schema/`, die Vertrauensräume und die Formatnummern.

   Der volle Lauf über alle Bundles bliebe für eine leere Datenbank, eine
   Änderung unter `schema/` (ausser `vocabulary.md` und `roles.md`) oder
   an den Vertrauensräumen, eine Formatänderung und «Neu einlesen» für
   alles.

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
