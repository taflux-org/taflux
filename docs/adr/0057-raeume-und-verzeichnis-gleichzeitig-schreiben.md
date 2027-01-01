# ADR 0057 — Der Indexdienst schreibt die Räume und das Verzeichnis gleichzeitig; ein Raum, der scheitert, hält die anderen nicht auf

## Status

Accepted, 2026-11-29, vom Nutzer so entschieden (Gespräch vom 2026-11-29),
unter Bedingungen, die vor der Messung festgelegt wurden: Es bleibt nur,
wenn es den vollen Lauf um mindestens 23 % verkürzt und höchstens 1 000 MB
mehr Speicher braucht. Gemessen: 39 % und 790 MB (Consequences).
Punkt 3 superseded by [ADR 0066](0066-kleiner-lauf-ohne-den-ganzen-baum.md),
2026-11-30: Die Grenze zählt die Notizen, die ein Lauf liest.
Punkte 1 und 3 für den vollen Lauf superseded by
[ADR 0067](0067-voller-lauf-in-portionen.md), 2026-11-30: Zuerst das
Verzeichnis, dann jede Portion in die offene Transaktion jedes Raums.
Punkt 1, soweit er sagt, wann das Verzeichnis geschrieben wird, superseded by
[ADR 0129](0129-the-directory-does-not-wait-for-the-vectors.md), 2026-12-31.

## Context

Ein Lauf des Indexdienstes schrieb die Räume nacheinander, der
geschlossenste zuerst, jeden in **einer** Transaktion über **eine**
Verbindung in seine eigene Datenbank, und danach das Verzeichnis. Eine
Transaktion nutzt in PostgreSQL einen Kern; der Rechner wartete.

Gemessen am 2026-11-29 auf dem Mac des Nutzers mit dem Indexdienst selbst
(`dist/bin/indexer.js`), nach ADR 0056, Demo plus 10 000 Notizen, zwei
Räume:

| Lauf | ganz | Suchindex `local` | Suchindex `cloud` | Verzeichnis | Kanten-Cache | Schreiben zusammen |
| --- | --- | --- | --- | --- | --- | --- |
| voller Lauf, leere Datenbanken | 29,3 s | 13,3 s | 8,6 s | 2,8 s | 1,4 s | 26,1 s (89 %) |
| «Neu einlesen» | 34,7 s | 14,2 s | 13,5 s | 3,0 s | 1,5 s | 32,2 s (93 %) |

Gleichzeitig geschrieben, bliebe bestenfalls die längste Phase: gespart
höchstens 44 % (voller Lauf) und 52 % («Neu einlesen»).

Die Reihenfolge der Räume hatte einen Grund: Mit einem echten Modell
berechnet der erste Raum die Vektoren und legt sie in den Vektor-Cache; die
anderen finden sie dort und berechnen keinen zweimal.

### Out of Scope

- Innerhalb eines Raums bleibt es bei einer Transaktion: Die Suche sieht
  nie einen halben Stand.
- Wie ein Raum seine Zeilen schreibt (Indizes, Anweisungen) regelt dieser
  Entscheid nicht.

## Decision

1. **Erst rechnen, dann schreiben.** Jeder Raum bestimmt seine Zeilen und
   seine Vektoren, einer nach dem anderen, der geschlossenste zuerst; die
   Vektoren legt er in den Vektor-Cache (`warmVectors`), ohne sie zu
   halten. Danach schreiben alle Räume gleichzeitig, jeder in seiner
   Transaktion, und das Verzeichnis zur selben Zeit. Beim Schreiben findet
   jeder Raum seine Vektoren im Cache.
2. **Ein Raum, der beim Schreiben scheitert, hält die anderen nicht auf.**
   Die anderen Räume und das Verzeichnis schreiben fertig; der Lauf
   scheitert danach mit dem Fehler, und der nächste Lauf liest den
   gescheiterten Raum neu ein (sein Marker blieb stehen). Vorher waren die
   Räume vor dem gescheiterten geschrieben, die danach nicht.
3. **Nur bis 25 000 Notizen im Repository** (`PARALLEL_WRITE_NOTES`).
   Die Zeilen aller Räume liegen bis zum Schreiben im Speicher; darüber
   rechnet und schreibt jeder Raum wie vorher, bevor der nächste beginnt.
   Die Zahl folgt aus der Messung (790 MB mehr bei 10 000 Notizen) und der
   Speichergrenze von Node.
4. Die Konsistenzprüfung rechnet wie vorher, ohne zu schreiben.

## Considered Options

- **Nur das Verzeichnis neben den Räumen schreiben.** Wenig Code, spart
  höchstens die Zeit des Verzeichnisses: 10 % beim vollen Lauf, 9 % bei
  «Neu einlesen». Die vor der Messung gesetzte Schwelle (10 %) knapp nicht
  erreicht; verworfen.
- **Die Vektoren aller Räume halten statt sie im Cache abzulegen.** Spart
  ein zweites Nachsehen im Cache, braucht aber mit einem echten Modell
  (bis 4 096 Dimensionen) für zehntausende Abschnitte Gigabytes.
  Verworfen.
- **Innerhalb eines Raums über mehrere Verbindungen schreiben.** Ginge
  nur ohne die eine Transaktion; die Suche könnte einen halben Stand
  sehen. Verworfen.

## Consequences

- Gemessen am 2026-11-29 auf dem Mac des Nutzers mit dem Indexdienst
  selbst, Demo plus 10 000 Notizen, zwei Räume, je 3 Läufe, Median:

  | | voller Lauf | Lauf für ein Bundle¹ | «Neu einlesen» | Speicher höchstens |
  | --- | --- | --- | --- | --- |
  | nacheinander (ADR 0056) | 29,5 s | 35,9 s | 30,8 s | 1 639 MB |
  | gleichzeitig | 18,0 s | 22,2 s | 19,2 s | 2 429 MB |

  ¹ 10 000 Notizen, Leser geändert; ab Commit, mit 2 s Wartezeit des
  Dienstes. Beide schrieben dieselben Zeilen (Prüfsumme je Tabelle).
- Die Zeilen aller Räume sind zur selben Zeit im Speicher (vorher die
  eines Raums nach dem anderen); darum die Grenze von 25 000 Notizen.
- Nachgemessen am 2026-11-29, woraus der Speicher eines vollen Laufs
  besteht (Demo plus 10 000 Notizen, zwei Räume, nach erzwungenem
  Aufräumen, also was der Lauf wirklich hält): Die Worker (ADR 0056)
  kosten fest etwa 600 MB. Gerechnet und gehalten, vor dem Schreiben,
  sind es etwa 250–290 MB, beim Schreiben kurz etwa 250 MB mehr (vor
  allem das Verzeichnis); beides wächst mit der Zahl der Notizen. Die
  Ergebnisse der Worker bleiben für den ganzen Lauf, auch wenn die Räume
  nacheinander schreiben: Der Mehrverbrauch von 790 MB oben war vermutlich
  nicht aufgeräumter Müll der gleichzeitigen Schreibbefehle, nicht das
  Halten der Zeilen. Die Grenze von 25 000 Notizen ist darum vorsichtig,
  aber nicht genau begründet. Hochgerechnet (nicht gemessen) hielte ein
  Lauf bei 100 000 Notizen 5–6 GB, mit und ohne gleichzeitiges Schreiben;
  das liegt über der Voreinstellung von Node. Abhilfe dann: Node mehr
  Speicher geben (`--max-old-space-size`) oder in Portionen schreiben.
- Nach einem gescheiterten Raum sind die anderen auf dem neuen Stand, der
  gescheiterte auf dem alten, bis zum nächsten Lauf.
- Neu zu entscheiden, wenn ein Raum seine Zeilen in Portionen innerhalb
  seiner Transaktion schreibt (der Speicher hinge dann nicht mehr an der
  Zahl der Notizen), wenn ein Raum aus den Zeilen eines anderen liest,
  oder wenn die Datenbanken nicht mehr unabhängig voneinander schreiben
  können (etwa alle Räume in einer Datenbank).

## References

- `packages/mcp-server/src/indexer/indexer.ts` (`passLocked`, `passFor`
  mit `defer`), `packages/retrieval/src/postgres-index.ts` (`warmVectors`).
- Test: `packages/mcp-server/test/parallel-writes.test.ts`.
- [ADR 0056](0056-worker-threads-fuer-die-arbeit-je-notiz.md).
