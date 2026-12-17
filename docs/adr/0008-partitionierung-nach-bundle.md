# ADR 0008 — Suchtabelle partitioniert nach Bundle

## Status

Accepted. Grundsatz 2026-11-11; Bauweise nach Versuch 2026-11-16.
Superseded by [ADR 0071](0071-search-table-partitioned-by-reader-circle.md)
(2026-12-11): partitioniert wird nach Leserkreis, nicht mehr nach Bundle.

## Context

Jede Wissensdatei gehört zu genau einem Bundle, und jedes Bundle hat einen
Leserkreis (wer es lesen darf). Eine Suche soll künftig nur die Bundles
durchsuchen, die die fragende Person lesen darf — auch bei einer Person in
vielen Gruppen in einer einzigen Abfrage, und ohne Treffer erst zu finden
und dann wegzufiltern.

Dafür eignet sich **Partitioning**: Postgres teilt die Tabelle `docs` intern
nach dem Wert der Spalte `bundle_id` in Partitions (Teiltabellen), eine je
Bundle. Nach aussen bleibt es eine Tabelle. Eine Abfrage mit
`bundle_id = ANY(…)` besucht nur die passenden Partitions (Partition
Pruning).

Offen war, ob sich das mit pg_search (ADR 0004) in der Community Edition
verträgt. Eine Seite der ParadeDB-Dokumentation nannte BM25-Indexe über
partitionierten Tabellen eine Enterprise-Funktion.

**Versuch am 2026-11-16** (PostgreSQL 18, pg_search 0.26.6 Community
Edition, pgvector 0.8.7):

- **BM25-Index auf der Haupttabelle** (`CREATE INDEX … ON docs USING bm25`):
  **geht.** Postgres legt ihn als Partitioned Index an und überträgt ihn auf
  jede Partition, auch auf eine, die später dazukommt. Eine Suche nur in
  Bundle a und b besucht nur deren Partitions, je mit eigenem ParadeDB-Scan.
- **BM25-Index je Partition, keiner auf der Haupttabelle:** **geht nicht**
  (Fehlermeldung «does not contain a `USING paradedb` index»).
- **HNSW-Index über Partitions:** geht; Postgres sucht je Partition im
  eigenen Index und führt die Ergebnisse zusammen (Merge Append).

### Out of Scope

- Zugriffsrechte je Person (Row-Level Security, RLS) regelt dieser
  Entscheid nicht. Er schafft nur die Aufteilung, auf der sie aufbauen kann.
- Woher ein Endpunkt weiss, welche Person fragt, regelt dieser Entscheid
  nicht.

## Decision

1. **Die Tabelle `docs` ist nach `bundle_id` partitioniert**, eine Partition
   je Bundle, dazu eine Partition für Abschnitte ausserhalb jedes Bundles
   (`bundle_id = ''`). Der BM25-Index und der HNSW-Index sind auf der
   Haupttabelle angelegt und gelten für jede Partition.
2. **Partitions entstehen beim Einlesen**, wenn der erste Abschnitt eines
   Bundles kommt. Ihr Name wird aus einem Hash der Bundle-ID gebildet
   (`docs_b_<16 Hex-Zeichen>`); die ID selbst wird nie Teil eines
   SQL-Bezeichners (identifier).

## Considered Options

**Eine Tabelle ohne Partitioning, Filter nach `bundle_id`, mit
`iterative_scan` von pgvector.** `iterative_scan` lässt den HNSW-Index so
lange weitersuchen, bis genug erlaubte Treffer beisammen sind. Funktioniert,
aber jede Suche läuft über alle Bundles.

**Eine eigene Tabelle je Bundle, Suche mit `UNION ALL`.** Gleich schnell:
Postgres macht bei Partitioning intern dasselbe (ein «Append» über die
passenden Partitions). Aber taflux müsste die Abfrage mit den
Tabellennamen selbst bauen und jede Änderung am Schema über alle Tabellen
führen. Bleibt die Ausweichlösung, falls Partitioning mit pg_search einmal
nicht mehr geht.

**Ein BM25-Index nur über einen Teil der Zeilen (Partial Index) je Bundle,
auf einer Tabelle.** pg_search benutzt je Tabelle nur einen BM25-Index,
den zuletzt angelegten.

## Consequences

- **BM25 rechnet je Partition.** Wie selten ein Wort ist (Inverse Document
  Frequency, IDF), bestimmt BM25 je Bundle. Ein Wort, das in Bundle A selten
  und in B häufig ist, zählt in A mehr. Weil Reciprocal Rank Fusion (RRF)
  nur die Ranks verwendet, wirkt sich das wenig aus; einzelne Reihenfolgen
  können sich verschieben.
- Solange keine Abfrage nach Bundles einschränkt, besucht jede Suche alle
  Partitions; der Gewinn entsteht erst mit einer Einschränkung.
- Leere Partitions gelöschter Bundles bleiben bis zum nächsten vollständigen
  Neuaufbau stehen; sie stören nicht.
- Hängt an einem Verhalten von pg_search, das die Dokumentation von
  ParadeDB zeitweise anders beschrieb. Ein Update von pg_search ist darum
  mit diesem Fall zu testen (`packages/mcp-server/test/indexer.test.ts`,
  «one partition per bundle»).

## References

- Code: `packages/retrieval/src/postgres-index.ts` (`initSchema`,
  `ensurePartitions`, Schemaversion 3)
- Tests: `packages/mcp-server/test/indexer.test.ts` (mit
  `TAFLUX_TEST_PG_URL`)
- Entwurf: [`entwurf/datenbank-und-skalierung.md`](../entwurf/datenbank-und-skalierung.md) §7, §10c
- ParadeDB, Partitioned Index:
  <https://docs.paradedb.com/api-reference/indexing/partitioned>
