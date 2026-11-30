# ADR 0004 — Hybrid Search: Full-Text Search mit pg_search (BM25), Vector Search mit pgvector

## Status

Accepted. pg_search 2026-11-15; pgvector bleibt neben pg_search 2026-11-16.

## Context

taflux sucht auf zwei Wegen zugleich (Hybrid Search):

- **Full-Text Search (FTS, Wortsuche)** findet Abschnitte, in denen die
  gesuchten Wörter vorkommen. «Bahn erste Klasse» findet «Bahn» und
  «Klasse».
- **Vector Search (semantische Suche)** vergleicht Bedeutungen: Ein
  Embedding-Modell verwandelt Anfrage und Abschnitte in Vektoren
  (Zahlenreihen), und gesucht wird nach ähnlichen Vektoren. So findet
  «Zugfahrt» auch «Bahnreise», ohne gemeinsames Wort.

Reciprocal Rank Fusion (RRF) kombiniert die beiden Ergebnislisten mithilfe
der jeweiligen Ranks (Platzierungen) zu einem einzigen Ranking
(Reihenfolge), mit der Konstante k = 60. Auf diesem Ranking beruht auch, ob
ein Abschnitt von einer Frage «berührt» ist (`classify`) und wie viele
Abschnitte ein Vertrauensraum zurückhält. Die Suche entscheidet damit über die
Disclosure (was ein Modell erfährt) mit, nicht nur über die Bequemlichkeit.

Bis 2026-11-15 lief die Full-Text Search in Postgres über das eingebaute
`tsvector` mit `ts_rank`. Das ist kein BM25 (Okapi BM25, das übliche Mass
der Full-Text Search: Seltene Wörter zählen mehr, lange Texte werden
ausgeglichen).

### Out of Scope

- Welches Embedding-Modell, wie die Vektoren gespeichert und in welchen
  Schritten sie verglichen werden, und das Reranking: ADR 0005.
- Wie Wörter für die Full-Text Search zerlegt werden (Tokenizer, Stemming):
  Dieser Entscheid nimmt die Vorgabe von pg_search.

## Decision

1. **Full-Text Search mit pg_search (ParadeDB), BM25.** Der Index umfasst
   Titel, Abschnitts-ID und Text. Deshalb PostgreSQL 18 (ADR 0003).
2. **Vector Search mit pgvector.** Spalte vom Typ `halfvec`, Index HNSW
   (Hierarchical Navigable Small World, ein Graph-Verfahren, das nahe
   Vektoren schnell findet, ohne alle zu vergleichen), Abstand: Cosine
   Distance.
3. **pgvector bleibt neben pg_search.** pg_search übernimmt in taflux nur die
   Full-Text Search. Der eigene Vektorindex von ParadeDB ist Beta und
   indexiert Spalten vom Typ `vector` aus pgvector; pgvector fiele also nicht
   weg. pg_search setzt pgvector sogar voraus: Ohne
   `CREATE EXTENSION vector` vorher scheitert `CREATE EXTENSION pg_search`
   (beobachtet 2026-11-16).
4. **pg_search wird aus den Quellen gebaut** (Lizenz AGPL-3.0); Lizenztext
   und Quellarchiv liegen im Abbild (`/usr/share/doc/pg_search/`).

## Considered Options

**`tsvector` mit `ts_rank` behalten.** Kein BM25; das Ranking der Full-Text
Search wäre schwächer und damit auch, was als «berührt» gilt.

**Nur Full-Text Search, ohne Vector Search.** Wer andere Wörter benutzt als
die Notiz, fände sie nicht; «berührt» und die Zählung zurückgehaltener
Abschnitte hingen nur an gleichen Wörtern.

**Vektorindex von pg_search statt pgvector.** Beta; ob er `halfvec` und einen
verkürzten Index (ADR 0005) kann, ist nicht dokumentiert; den Datentyp von
pgvector braucht er ohnehin.

## Consequences

- Das Postgres-Abbild baut zwei Erweiterungen aus den Quellen (pgvector,
  pg_search); `shared_preload_libraries = pg_search`.
- Mit dem Standard-Tokenizer von pg_search, der Text an Leerzeichen und
  Satzzeichen trennt, findet die Full-Text Search deutsche Zusammensetzungen
  nicht: «Bahn» findet «Bahnreisen» nicht (Versuch 2026-11-16). Solche
  Treffer liefert nur die Vector Search.
- Weil RRF nur Ranks verwendet, nicht die Scores selbst, ändert ein anderes
  Score-Verfahren der Full-Text Search die Bedeutung des Schwellenwerts für
  schwache Treffer nicht.
- Die AGPL-Lizenz von pg_search verlangt, den Quellcode bereitzustellen;
  darum liegt das Quellarchiv im Abbild.

## References

- Code: `packages/retrieval/src/postgres-index.ts` (`query`,
  `textRankList`, `vecRankList`), `packages/retrieval/src/rrf.ts`;
  `docker/postgres/Dockerfile`
- Entwurf: [`entwurf/datenbank-und-skalierung.md`](../entwurf/datenbank-und-skalierung.md) §10b
- ParadeDB, Vector Search (Beta):
  <https://www.paradedb.com/docs/documentation/vector/overview.md>
