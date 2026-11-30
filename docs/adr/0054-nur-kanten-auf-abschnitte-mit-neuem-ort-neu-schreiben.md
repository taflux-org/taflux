# ADR 0054 — Ein kleiner Lauf schreibt von anderen Notizen nur die Kanten neu, die auf einen Abschnitt zeigen, dessen Ort sich geändert hat; das gilt bei jedem Lauf

## Status

Accepted, 2026-11-28, vom Nutzer so entschieden (Möglichkeit B im Gespräch
vom 2026-11-28). Löst [ADR 0053](0053-kanten-je-notiz-im-cache-der-geschlossensten-datenbank.md),
Punkt 4, im Teil ab, der das Schreiben betrifft: Dort wurden die Kanten
aller Notizen neu geschrieben.

## Context

Eine Kante auf `bnd_…:sec-…` nennt ihr Ziel nur mit der ID des Abschnitts.
In welcher Datei das Ziel liegt, bestimmt der Indexdienst bei jedem Lauf
(`resolveEdges`). Die Tabelle `edges` jeder Suchdatenbank speichert die
Datei dazu.

Nach ADR 0053 nahm ein kleiner Lauf nach einer neuen, verschobenen oder
gelöschten Notiz die Kanten aller anderen Notizen aus dem Cache. Er löschte
dann alle Kanten der Datenbank und schrieb sie neu (`applyChanges` mit
`edgeFiles`). Gemessen am 2026-11-28 mit einem Throwaway Test (Demo plus
10 000 Notizen, zwei Suchräume):

| Teil | Zeit |
| --- | --- |
| kleiner Lauf nach einer neuen Notiz, ganz | 7,6–8,3 s |
| davon: alle Kanten neu schreiben, je Suchraum rund 180 000 Zeilen | 3,4 s + 3,3 s |
| nur die Kanten, die auf die neue Notiz zeigen | 0,01 s je Suchraum (0 Zeilen) |
| Einträge aus dem Cache lesen | 0,13 s + 0,11 s |
| kleiner Lauf nach einer Textänderung | 0,58 s |

Ein Lauf, der nur bestehende Notizen ändert, schrieb dagegen nur deren
eigene Kanten neu. Wanderte dabei ein Abschnitt samt ID in eine andere
Notiz oder verschwand er, blieben die Kanten anderer Notizen auf ihn mit der
alten Datei in `edges` stehen. Ein voller Lauf schreibt sie mit der neuen
Datei oder gar nicht. Beim Lesen blendet der Index Kanten aus, deren Ziel er
nicht hat; bei einem verschobenen Abschnitt fehlte darum die Kante bei
seinem neuen Ort. Solche Zeilen standen bis zum nächsten Lauf mit einer
neuen, verschobenen oder gelöschten Notiz in der Tabelle, und die
Konsistenzprüfung (ADR 0027) meldete sie als Abweichung. Die Regel, dass
die kleinen Läufe dasselbe schreiben wie ein voller Lauf (Regel 1), galt
darum nicht nach jedem Lauf.

### Out of Scope

- Zeilen, die vor diesem Entscheid schon veraltet in einer Datenbank
  stehen, regelt er nicht; sie gehen mit «Neu einlesen».
- Kanten mit einer Datei als Ziel (`/pfad.md#sec-…`, eine Kante in
  derselben Notiz) regelt er nicht: Ihr Ziel bestimmt der Indexdienst nicht
  neu, sondern übernimmt die Datei, wie sie geschrieben ist.
- Den vollen Lauf regelt er nicht.

## Decision

1. **Ein kleiner Lauf bestimmt die IDs, deren Ort sich geändert haben
   kann** (`idsWhosePlaceChanged`):
   - alle IDs einer neuen, gelöschten oder umbenannten Notiz, vor und nach
     dem Commit;
   - die IDs, die in eine geänderte Notiz hinzukamen oder aus ihr
     verschwanden;
   - in einem filternden Raum die IDs der Abschnitte, die er zum ersten Mal
     zulässt (Kanten auf sie hat er entfernt, solange er sie nicht zuliess;
     Absicherung 1).
   Eine ID, die in derselben Notiz bleibt, behält ihren Ort. Die Fassung
   vor dem Commit liest der Lauf mit einem git-Prozess je Suchraum für
   alle geänderten Notizen.
2. **Nur wenn es solche IDs gibt,** nimmt er die Kanten aller anderen
   Notizen aus dem Cache (ADR 0053), wählt die aus, deren Ziel eine dieser
   IDs ist, und bestimmt ihre Ziele neu.
3. **Er schreibt nur diese Kanten neu:** In der Datenbank löscht er jede
   Zeile, deren Ziel eine dieser IDs ist, und schreibt die neu bestimmten
   (`applyChanges` mit `retarget`). Alle anderen Zeilen bleiben, wie sie
   sind. Die eigenen Kanten der geänderten Notizen schreibt er wie bisher.
4. **Das gilt bei jedem kleinen Lauf,** auch bei einem, der nur bestehende
   Notizen ändert. Damit gleichen die Kanten nach jedem Lauf denen eines
   vollen Laufs (Regel 1), und es veralten keine Zeilen mehr.

## Considered Options

- **A — die Kanten aller Notizen berechnen, die gespeicherten lesen und nur
  den Unterschied schreiben.** In der Datenbank stünde dasselbe wie vor
  diesem Entscheid, mit wenig neuem Code. Nicht gewählt: Der Lauf hätte bei
  jeder neuen Notiz in jedem Raum alle rund 180 000 Zeilen gelesen
  (geschätzt 0,3–0,6 s je Raum, nicht gemessen), und Läufe, die nur
  bestehende Notizen ändern, liessen weiter Zeilen veralten.
- **C — wie Punkt 1 bis 3, aber nur nach einer neuen, verschobenen oder
  gelöschten Notiz.** Am einfachsten. Verworfen: Zeilen, die ein früherer
  Lauf veralten liess, blieben dann für immer stehen; bis zu diesem
  Entscheid räumte sie der nächste solche Lauf wenigstens weg.
- **Die Kanten auf die geänderten IDs in der Tabelle `edges` suchen statt im
  Cache.** Verworfen: Eine Kante, deren Ziel es nicht gab, steht nicht in
  `edges`; nur der Cache kennt sie.

## Consequences

- Ein kleiner Lauf nach einer neuen, verschobenen oder gelöschten Notiz
  schreibt meist keine Kante anderer Notizen: Auf eine neue Notiz zeigt
  fast nie etwas. Gemessen am 2026-11-29 mit demselben Throwaway Test wie
  oben (Demo plus 10 000 Notizen, zwei Räume):

  | kleiner Lauf nach … | vorher (ADR 0053) | nachher |
  | --- | --- | --- |
  | Text geändert, gleiche IDs | 580 ms | 598 ms |
  | ID in eine andere Notiz verschoben | nicht gemessen¹ | 824 ms |
  | neuer Notiz | 7 574–8 306 ms | 726–751 ms |
  | umbenannter Notiz | nicht gemessen² | 800 ms |
  | gelöschter Notiz | nicht gemessen² | 771 ms |
  | voller Lauf (zum Vergleich) | 70 371 ms | 69 706 ms |

  ¹ Vorher schrieb dieser Lauf keine Kanten anderer Notizen; er liess dafür
  Zeilen veralten. ² Vorher derselbe Weg wie nach einer neuen Notiz.

  Über den Server mit `write.load.ts` (grosser Bestand, ein Raum): eine neue
  Notiz anlegen antwortet nach 0,59–0,73 s statt 4,0–4,5 s; nach dem
  Ablegen einer Notiz hat das Verzeichnis sie nach 0,35–0,38 s statt
  3,7–3,9 s. Es bleiben die Grundlast des Laufs und das Lesen des Caches.
- Jeder kleine Lauf liest die geänderten Notizen zusätzlich in der Fassung
  vor dem Commit, mit einem git-Prozess je Suchraum. Ändert sich dabei keine
  ID, liest er den Cache nicht.
- Ein kleiner Lauf, in dem eine ID verschwindet oder wandert, liest den
  Cache (gemessen 0,1 s je Raum bei 10 000 Notizen) und schreibt die
  Kanten auf diese ID neu. Vor diesem Entscheid kostete er nichts davon und
  liess dafür Zeilen veralten.
- **Abwägung, bewusst getragen:** Die Bestimmung der IDs ist eine zweite
  Stelle, an der der Ort eines Abschnitts zählt, neben `locate`. Übersieht
  sie einen Fall, stimmen Zeilen nicht, bis jemand «Neu einlesen» drückt;
  die Konsistenzprüfung findet sie. Der Stolperdraht-Test
  `mcp-server/test/edge-cache.test.ts` («after each kind of change the edges
  equal a full pass») prüft nach jeder Art von Änderung einzeln, dass die
  Konsistenzprüfung keine Abweichung findet: Text geändert, ID in eine
  andere Notiz verschoben, ID entfernt, Notiz neu, umbenannt, gelöscht.
- Neu zu entscheiden, wenn der Ort eines Abschnitts von etwas anderem
  abhängt als davon, in welcher Datei seine ID steht.

## References

- `packages/mcp-server/src/indexer/indexer.ts` (`passFor`,
  `idsWhosePlaceChanged`), `packages/retrieval/src/postgres-index.ts`
  (`applyChanges`, `retarget`), `packages/retrieval/src/entries.ts`
  (`resolveEdges`).
- Tests: `packages/mcp-server/test/edge-cache.test.ts`; Messung:
  `packages/mcp-server/test/load/write.load.ts`.
- [ADR 0027](0027-konsistenz-check-meldet-repariert-nicht.md),
  [ADR 0028](0028-kleiner-lauf-und-neu-einlesen-des-indexdienstes.md),
  [ADR 0053](0053-kanten-je-notiz-im-cache-der-geschlossensten-datenbank.md).
