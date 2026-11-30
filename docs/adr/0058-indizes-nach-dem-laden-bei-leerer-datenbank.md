# ADR 0058 — In eine leere Datenbank lädt der Indexdienst ohne die teuren Indizes und baut sie am Ende derselben Transaktion

## Status

Accepted, 2026-11-29, vom Nutzer so entschieden (Vorhaben 3 «Indizes nach
dem Laden bauen, nur bei leerer Datenbank», Gespräch vom 2026-11-29), unter
der Bedingung, die vor der Messung festgelegt wurde: mindestens 15 %
schneller beim ersten vollen Lauf, die anderen Läufe unverändert. Gemessen:
40 % (Consequences).

## Context

Die Tabelle `docs` eines Raums trägt einen BM25-Index (pg_search, die
Wortsuche) und einen HNSW-Index (pgvector, die Suche nach Bedeutung), die
Tabelle `edges` zwei Indizes für die Kanten. Beim Schreiben pflegt
PostgreSQL sie Zeile für Zeile. Gemessen am 2026-11-29 (Throwaway Test,
10 000 Notizen, ein Raum): den Suchindex schreiben 11,8 s; dieselbe Ladung
ohne die vier Indizes 3,0 s, die vier danach bauen 1,3 s (BM25 0,1 s, HNSW
1,1 s, Kanten 0,1 s), zusammen 4,3 s. Fast die ganze Zeit geht also in die
Pflege der Indizes Zeile für Zeile.

Einen Index zu entfernen sperrt die Tabelle: Jede Suche wartet bis zum
Commit. Bei einer Datenbank mit Inhalt sucht die Suche während eines
vollen Laufs auf dem alten Stand weiter; das soll so bleiben.

### Out of Scope

- Einen vollen Lauf in eine Datenbank mit Inhalt («Neu einlesen», eine
  Änderung unter `schema/`) regelt dieser Entscheid nicht; er schreibt wie
  vorher.

## Decision

1. **Nur bei leerer Datenbank:** kein gelesener Commit (`taflux_meta`)
   und keine Zeile in `docs`. Das ist die Einrichtung oder ein neuer Raum.
2. **In derselben Transaktion** wie die Zeilen: die Indizes BM25
   (`docs_bm25`), HNSW (`docs_embedding`) und die Kanten-Indizes
   (`edges_dst`, `edges_src`) entfernen, laden, mit gewöhnlichem
   `CREATE INDEX` neu bauen, genau so, wie sie vorher definiert waren
   (`pg_get_indexdef`). Der Primärschlüssel, der eindeutige Schlüssel der
   Kanten und die kleinen Indizes bleiben; das Schreiben braucht sie.
3. **`maintenance_work_mem` 1 GB**, nur für diese Transaktion
   (`SET LOCAL`); mit diesem Wert gemessen. PostgreSQL belegt ihn nur, wenn
   der Bau ihn braucht.

## Considered Options

- **Die grosse Variante** (Zeilen in eine neue Partition ohne Indizes
  laden, Indizes bauen, Partition einhängen, alte entfernen), auch für
  Datenbanken mit Inhalt. Verworfen am 2026-11-29: Tausch von Partitionen,
  eigene Lösung für die Kanten, Leserechte auf jeder neuen Partition, und
  der Kern hinge an einem kaum dokumentierten Verhalten von pg_search beim
  Einhängen.
- **Die Indizes nach dem Commit bauen.** Verworfen: Bis dahin stünden
  Zeilen ohne BM25-Index in der Tabelle, und eine Wortsuche schlüge fehl.

## Consequences

- Gemessen am 2026-11-29 auf dem Mac des Nutzers mit dem Indexdienst
  selbst (`dist/bin/indexer.js`), nach ADR 0056 und 0057, Demo plus 10 000
  Notizen, zwei Räume, je 3 Läufe, Median:

  | | erster voller Lauf | Lauf für ein Bundle | «Neu einlesen» |
  | --- | --- | --- | --- |
  | vorher | 18,6 s | 22,7 s | 19,6 s |
  | Indizes nach dem Laden | 11,1 s | 22,2 s | 20,0 s |

  Nur die leere Datenbank ändert sich; die anderen Läufe sind die
  Gegenprobe. Beide schrieben dieselben Zeilen (Prüfsumme je Tabelle).
- Der Abfrageplan einer Wortsuche kann sich ändern: Nach dem Bau am Stück
  wählte PostgreSQL im Test den eigenen Scan von pg_search (`Custom Scan
  (ParadeDB Base Scan)`) statt eines Index-Scans über denselben BM25-Index.
- Während die leere Datenbank geladen wird, wartet jede Suche dieses Raums
  bis zum Commit, statt sofort «nichts gefunden» zu bekommen.
- Neu zu entscheiden, wenn sich die Indizes einer leeren Datenbank nicht
  mehr in einer Transaktion bauen lassen (etwa eine Fassung von pg_search,
  die das nicht erlaubt), oder wenn auch volle Läufe mit Inhalt so schnell
  werden sollen.

## References

- `packages/retrieval/src/postgres-index.ts` (`applyChanges`,
  `BULK_INDEXES`, `dropBulkIndexes`).
- Test: `packages/retrieval/test/bulk-index-build.test.ts`.
- [ADR 0057](0057-raeume-und-verzeichnis-gleichzeitig-schreiben.md).
