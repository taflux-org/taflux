# ADR 0059 — Der kleine Lauf fragt nur nach den Notizen und Abschnitten, die ein Schreibvorgang betrifft

## Status

Accepted, 2026-11-29, vom Nutzer so entschieden (Stelle 1 «Schreiben und
kleiner Lauf je Bundle», Gespräch vom 2026-11-29). Grenze, vor der Messung
festgelegt: Bei 100 000 Notizen in 100 Bundles dauert ein Schreibvorgang
höchstens 1,5-mal so lange wie im kleinen Bestand (Ziel); Faktor 3 ist
noch annehmbar. Gemessen: siehe Consequences.

## Context

Planungsgrösse ist 1 000 000 Notizen in etwa 1 000 Bundles. Gemessen am
2026-11-29 (Throwaway Test, 100 000 Notizen in 100 Bundles gegen 1 990
Notizen in 100 Bundles, 5 Schreibvorgänge in je 4 Runden): Ein
Schreibvorgang brauchte 1 bis 7 s bis zur Antwort und bis zu 5 s, bis der
kleine Lauf fertig war; im kleinen Bestand 0,1 bis 1 s. Zwischen 10 000
und 100 000 Notizen wuchs fast jeder Teil etwa linear. Der Grund: Der
kleine Lauf arbeitete über **alle** Notizen, obwohl ein Schreibvorgang nur
wenige betrifft. Die grössten Teile, je Schreibvorgang bei 100 000
Notizen (Antwort und Lauf zusammen):

- die Kanten aller anderen Notizen aus dem Kanten-Cache lesen, sobald eine
  ID ihren Ort ändert (ADR 0054): 1,3 s;
- in einem Raum mit Filter jede Kante prüfen, ob ihre Enden noch da sind
  (`pruneEdgesToMissing`): der grösste Teil von «Suchindex schreiben»,
  1,3 s;
- den Ort jedes Abschnitts aus dem Verzeichnis lesen (`sectionPlaces`),
  um die Ziele der Kanten zu finden: 0,5 s;
- alle Zeilen des Raums lesen (`storedSections`), um neu zugelassene
  Abschnitte zu finden oder nur um zu wissen, ob er leer ist: 0,3 s.

Daneben: Jedes Löschen der Kanten auf eine gewanderte ID las die ganze
Tabelle `edges`, weil kein Index mit `dst_id` beginnt.

### Out of Scope

- Die Schreibseite des Servers (Manifeste suchen, alle Dateien für die
  Prüfung vor dem Commit auflisten) und git (`commit`, `status`,
  `ls-tree`): eigene Schritte, danach getrennt gemessen.
- Konsistenzprüfung, «Neu einlesen» und Vektoren je Bundle: Stelle 2.

## Decision

1. **Kanten neu setzen nur für die Notizen, die eine Kante auf die
   gewanderte ID haben können:** Das Verzeichnis nennt sie
   (`pathsWithEdgesTo`): die Notizen mit einem Verweis oder einer Kante
   auf die ID (`catalog.links`, auch wenn das Ziel noch fehlt) und die
   Notizen, die einen Abschnitt mit dieser ID halten (ihre Gliederung gibt
   Kanten auf ihn). Nur wenn das Verzeichnis auf demselben Commit steht wie
   der Raum. Jede andere Notiz ist seit diesem Commit unverändert und
   zeigt auf keine dieser IDs. Kann das Verzeichnis nicht antworten, alle
   Notizen wie bisher.
2. **Ziele der Kanten nur nachschlagen, wenn sie gebraucht werden:** Der
   Locator aus dem Verzeichnis fragt nach den IDs der Kanten, die der Lauf
   gerade auflöst (`sectionPlacesOf`), statt vorher alle Orte zu lesen.
   Die Antwort bleibt dieselbe: Notizen, die seit dem Commit des
   Verzeichnisses geändert sind oder deren Bundle sich geändert hat,
   werden aus git gelesen; bei einer ID in mehreren Dateien gewinnt die
   letzte in Pfad-Reihenfolge.
3. **Kanten ohne Enden nur unter den Kanten suchen, die sich ändern
   konnten:** jene, die in einer geschriebenen oder entfernten Datei
   beginnen oder enden, und jene, die neu auf eine gewanderte ID zeigen.
   Nur diese Zeilen von `docs` und `edges` hat der Lauf geändert. Ein
   voller Lauf prüft weiterhin alle.
4. **Nur die Zeilen der geschriebenen Notizen lesen**
   (`storedSectionsOf`, mit Bundle-Filter), und für «ist der Raum leer?»
   eine einzige Zeile (`hasSections`).
5. **Ein Index auf `edges (dst_id)`**, beim Laden einer leeren Datenbank
   wie die anderen Kanten-Indizes erst am Ende gebaut (ADR 0058).

## Considered Options

- **Den Code in Rust schreiben.** Verworfen am 2026-11-29: Die Arbeit je
  Notiz würde vielleicht 2- bis 5-mal schneller, bliebe aber Arbeit über
  alle 1 000 000 Notizen; ein grosser Teil der Zeit liegt in PostgreSQL
  und in der Übertragung. Je Bundle sinkt sie auf ein Tausendstel. Dazu
  käme eine zweite Sprache mit eigener Build-Kette.
- **Eine eigene Tabelle «wer zeigt auf welche ID» je Raum.** Nicht nötig:
  Das Verzeichnis hat sie schon (`catalog.links`), gefüllt aus derselben
  Funktion wie die Kanten (`edgesOfSection`).

## Consequences

- Was der Lauf liest, hängt von den geschriebenen Notizen ab, nicht von
  der Grösse des Bestands, solange das Verzeichnis auf dem Commit des
  Raums steht. Das ist nach jedem Lauf der Fall, der beide schreibt.
- Lässt der kleine Lauf etwas aus, das er hätte setzen müssen, findet die
  Konsistenzprüfung es (ADR 0027), und «Neu einlesen» repariert es.
- Gemessen am 2026-11-29 auf dem Mac des Nutzers (Throwaway Test unter
  vitest, 5 Schreibvorgänge in 4 Runden; «gross − klein», ms je
  Schreibvorgang bei 100 000 Notizen in 100 Bundles, vorher → nachher):

  | Teil | Antwort | Lauf |
  |---|---|---|
  | Kanten-Cache lesen | 856 → 0 | 423 → 0 |
  | Suchindex schreiben | 559 → −6 | 784 → −2 |
  | `locatorFromDirectory` und `sectionPlaces` | 334 → 2 | 525 → 3 |
  | `idsWhosePlaceChanged` und `storedSections` | 288 → 1 | 429 → 2 |
  | der ganze Lauf des Indexdienstes (`passFor`) | 1 968 → 88 | 1 936 → 144 |

  Bis der kleine Lauf fertig ist, dauert es jetzt 0,5 bis 0,6 s statt
  2,7 bis 5,2 s (im kleinen Bestand 0,2 s, Faktor 3). Bis zur Antwort
  0,9 bis 2 s statt 0,8 bis 6,7 s; dort liegt der Rest in der Schreibseite
  des Servers und in git (Out of Scope), zusammen rund 1 s. Die Grenze
  dieses Entscheids (Faktor 3 annehmbar) hält der Lauf; für die Antwort
  folgen die Schritte aus Out of Scope.
- Was im Indexdienst noch mit dem Bestand wächst, ist klein: alle Dateien
  am Commit (`git ls-tree`), die Blobs des Verzeichnisses und das Lesen
  der Notizen, zusammen etwa 0,15 s bei 100 000 Notizen.
