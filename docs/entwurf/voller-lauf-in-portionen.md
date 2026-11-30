# Entwurf: Der volle Lauf in Portionen

*Entwurf vom 2026-11-30, Stelle 3 der Arbeit an der Skalierung. Die sechs
Punkte am 2026-11-30 nach den Empfehlungen entschieden. Der Entscheid steht
in [ADR 0067](../adr/0067-voller-lauf-in-portionen.md).*

## 1. Ausgangslage

Ein voller Lauf des Indexdienstes liest jede Notiz neu: nach «Index neu
bauen», nach einer geänderten Datei der Vertrauensräume oder unter
`schema/` (ausser Vokabular, Rollen und Einstellungen des Repositorys) und
in eine neue, leere Datenbank. Er hielt bis zum Schluss alles im Speicher.

Drei Messungen am 2026-11-30 mit dem Wegwerf-Werkzeug
`wegwerf-voller-lauf.test.ts` (100 077 Notizen in 100 Bundles, zwei Räume,
Kopien der behaltenen Datenbanken, Vektoren aus dem Cache):

| Messung | Dauer | Spitze RSS | Spitze Heap |
|---|---|---|---|
| 1, ohne Worker (unter vitest findet der Dienst das Skript der Worker nicht) | 643 s | 5,1 GB | 4,8 GB |
| 2, ohne Worker, Zeit je Teil | 664 s | 4,7 GB | 4,1 GB |
| 3, mit Workern aus `dist/`, wie im Betrieb, Zeit je SQL-Befehl | 388 s | 5,6 GB | 5,7 GB |

Wohin die Zeit in Messung 3 ging (beide Räume zusammen, eingeschlossen,
was ein Teil aufruft):

| Teil | Zeit |
|---|---|
| `INSERT INTO docs` (die Indexe der Suche bleiben stehen) | 128 s |
| `INSERT INTO edges` | 88 s |
| `DELETE FROM docs WHERE file = ANY(…)`, direkt nach dem Leeren der Tabelle | 34 s |
| Verzeichnis schreiben | 30 s |
| Worker | 27 s |
| Kanten-Cache schreiben | 26 s |
| Vektoren aus dem Cache | 11 s |
| Notizen aus git lesen | 9 s |

Verlauf des Speichers in Messung 3: nach dem Lesen aus git 0,35 GB Heap,
nach den Workern 2,8 GB, mit Zeilen und Vektoren des ersten Raums 4,9 GB.

## 2. Was den Speicher füllte

- der Text jeder Notiz (Cache von `GitTreeFileSystem`),
- die Ergebnisse der Worker für jede Notiz und jeden Raum,
- je Raum die Zeilen aller Notizen und die Vektoren aller Abschnitte,
- für die Ziele der Kanten die Kennungen aller Abschnitte
  (`sectionLocator`).

## 3. Wege für die Ziele der Kanten

Eine Kante kann auf jeden Abschnitt zeigen. Wer eine Portion schreibt,
muss wissen, wo die Ziele ihrer Kanten liegen.

- **A, gewählt:** zuerst das Verzeichnis auf den Commit bringen, dann die
  Räume; die Ziele schlägt der Lauf je Portion im Verzeichnis nach, wie der
  kleine Lauf (ADR 0059). Der Speicher wächst nicht; jede Notiz wird
  zweimal gelesen und ausgerechnet (geschätzt +36 s bei 100 000 Notizen).
- B: zuerst alle Kennungen sammeln. Die Liste wächst mit; bei 1 000 000
  Notizen geschätzt einige hundert MB.
- C: die Kanten aller Notizen bis zum Schluss halten. Wächst ebenso.

## 4. Die Dauer

Ein voller Lauf ist selten. Er dauert lang, schadet aber nicht, solange er
durchläuft. Gestrichen wird nur das überflüssige `DELETE` (34 s). Die
Indexe der Suche bei einer gefüllten Datenbank zu umgehen, ginge nur, indem
man sie entfernt (jede Suche wartet bis zum Commit) oder in eine zweite
Tabelle schreibt und tauscht (nahe am ausgeschlossenen Blue-Green-Muster).
Beides lohnt sich für einen seltenen Vorgang nicht.

## 5. Prüfung

- `packages/mcp-server/test/full-pass-portions.test.ts`: in Portionen von 3
  Notizen findet die Konsistenzprüfung (die weiter alles auf einmal
  rechnet) keine Abweichung, und Zählung der Begriffe und Metadaten-Kopie
  sind gleich wie mit einer Portion; scheitert das Verzeichnis, beginnt der
  Lauf nicht, die Räume bleiben leer, die Betriebsmeldung steht da.
- `parallel-writes.test.ts`: ein Raum, der in der zweiten Portion
  scheitert, rollt ganz zurück; der andere Raum und das Verzeichnis sind
  geschrieben.
- `packages/retrieval/test/full-write.test.ts`: Portionen in einer
  Transaktion, alter Stand für Lesende bis zum Commit, `abort`.
- Messung wie oben, Ziel: höchstens 1,5 GB RSS, nicht länger als 388 s.
