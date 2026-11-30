# ADR 0068 — Planungsgrösse 1 000 000 Notizen, gemessen: der heutige Aufbau trägt sie, mit drei Befunden bei Personen, die sehr viele Bundles lesen dürfen

## Status

Accepted, 2026-11-30, vom Nutzer so entschieden (Schritt 7 der Arbeit an
der Skalierung). Die Grenzen unter «Decision», Punkt 1 legte der Nutzer
vor der Messung fest. Wo die Messung darüber lag, hat er die gemessenen
Werte angenommen.

## Context

Planungsgrösse für taflux sind 1 000 000 Notizen in etwa 1 000 Bundles.
Gemessen wurde bisher mit höchstens 100 000 Notizen in 100 Bundles
(ADR 0067). Was bei 1 000 000 geschieht, war hochgerechnet, nicht gemessen.

Für diese Arbeit gilt die Regel des Nutzers: **Jeder Teil, der
hochgerechnet auf 1 000 000 Notizen mehr als 0,5 s je Schreibvorgang
kostet, wird angegangen.**

Gemessen wurde am 2026-11-30 auf dem Mac des Nutzers, PostgreSQL in Docker
(OrbStack), mit zwei Wegwerf-Werkzeugen unter vitest. Wie, steht in
[`TEST.md`](../../TEST.md), Abschnitt «Messen: Planungsgrösse 1 000 000 Notizen».
Der Bestand: 1 000 Bundles (`bestand-000` bis `bestand-999`) mit je 1 000
Notizen, jede Notiz mit vier bestätigten Abschnitten aus Lorem ipsum, also
4 000 000 Abschnitte je Vertrauensraum, zwei Vertrauensräume. Vektoren aus
einem Hashing-Embedder mit 256 Zahlen statt des echten Modells.

### Out of Scope

- Das echte Modell für die Vektoren. Mit mehr Zahlen je Vektor werden die
  Vector Search und die Datenbank grösser; nicht gemessen.
- Mehrere Personen, die gleichzeitig schreiben oder suchen.
- Der Editor (ADR 0029, ADR 0035).
- Andere Rechner. Die Zeiten hängen vom Rechner ab; aussagekräftig ist der
  Vergleich zwischen den Beständen.

## Decision

1. **Der heutige Aufbau trägt 1 000 000 Notizen in 1 000 Bundles.** Diese
   Werte sind angenommen:

   | | Grenze vor der Messung | gemessen | |
   | --- | --- | --- | --- |
   | voller Lauf des Indexdienstes (ADR 0067) | höchstens 60 min | 37 min | eingehalten |
   | Speicher des Prozesses, Spitze RSS (Worker eingerechnet, sie sind Threads im selben Prozess) | höchstens 1,8 GB | 1,75 bis 2,1 GB | vom Nutzer angenommen |
   | beide Datenbanken zusammen | höchstens 45 GB | 38 GB | eingehalten |
   | `git status` über den ganzen Arbeitsbaum, auf der Kommandozeile | – | etwa 6 s | vom Nutzer angenommen |

   Der volle Lauf wächst linear mit der Zahl der Notizen: je 50 000
   Notizen etwa 37 s für das Abschnittsverzeichnis und 60 s für den
   Suchindex. Die Spitze des Speichers wächst nicht mit; sie blieb über
   den ganzen Lauf bei 1,75 bis 2,1 GB. Die Datenbanken wachsen linear.
2. **Drei Befunde fallen unter die Regel mit den 0,5 s** (unter
   «Consequences»). Alle drei treffen nur Personen, die sehr viele Bundles
   lesen dürfen, und alle drei wachsen mit der Zahl der Partitions von
   `docs` (ADR 0008), nicht mit der Zahl der Notizen in einem Bundle.
3. **Die Methode bleibt als Beschreibung erhalten**, nicht als Werkzeug:
   in `TEST.md`. Die Wegwerf-Werkzeuge werden nicht committet.

## Considered Options

- **Die Messung als bleibenden Test** (unter `test/load/`, wie
  `write.load.ts`): verworfen. Der Aufbau des Bestands dauert länger als
  eine Stunde und braucht etwa 46 GB (Datenbanken 38 GB, Repository etwa
  8 GB); ein solcher Test läuft nie nebenbei.
- **Die Befunde in einem eigenen Entwurf statt im ADR:** verworfen. Sie
  sind Ergebnis derselben Messung; der Entscheid, was davon angegangen
  wird, folgt aus ihnen.

## Consequences

### Gemessene Zahlen

**git** (Bestand mit 1 000 000 Dateien, auf der Kommandozeile):

| Vorgang | Dauer |
| --- | --- |
| `git add` aller Dateien (Aufbau) | 538 s |
| `git commit` (Aufbau) | 27 s |
| `git status`, ganzer Arbeitsbaum | etwa 6 s, vor und nach `git gc` gleich |
| `git gc`, das erste Mal | 11 min |
| `git gc`, schon gepackt | 3,5 s |
| Grösse von `.git` nach `git gc` | 443 MB |
| `git clone` | 11 s |
| `git checkout` | 70 s |

`git status` liest dabei vor allem die Angaben jeder Datei des
Arbeitsbaums (lstat). taflux selbst ruft `git status` nur mit einzelnen
Pfaden auf (`SystemGit.commitWithIndex`, `isCommitted`), nicht für den
ganzen Arbeitsbaum.

**Schreiben und Suchen** (`wegwerf-schreiben-bundles.test.ts`, nach
ADR 0069, Median in ms). «klein»: `bestand-000` mit 1 000 Notizen, jedes
andere Bundle mit 10; «gross»: jedes Bundle mit 1 000. Die Suchen laufen
für eine Person, die alle Bundles lesen darf.

| | 1 000 Bundles, klein (11 000 Notizen) | 1 000 Bundles, gross (1 000 000) | 100 Bundles, klein (1 990) | 100 Bundles, gross (100 000) |
| --- | --- | --- | --- | --- |
| Abschnitt anlegen (`create_section`) | 3 136 | 8 292 | 359 | 532 |
| neue Notiz (`create_section`) | 3 056 | 7 978 | 336 | 464 |
| Kante in anderes Bundle (`set_relation`) | 235 | 1 415 | 152 | 289 |
| Suche über alle Bundles (`search_knowledge`) | 3 725 | 9 346 | 178 | 300 |
| Suche «Entrauchung», alle Bundles | 3 963 | 8 577 | 165 | 241 |
| Suche «Lorem ipsum 7001», alle Bundles | 3 915 | 8 925 | 172 | 311 |
| Suche in einem Bundle (`PostgresVecIndex.query`) | 10 | 19 | 10 | 9 |

Mit 100 lesbaren Bundles bleibt jede Suche und jeder Schreibvorgang unter
0,6 s. Gemessen ist das im Bestand mit 100 000 Notizen. Für eine Person,
die im Bestand mit 1 000 000 Notizen 100 Bundles lesen darf, ist ein
ähnlicher Wert zu erwarten, weil die Zeit an der Zahl der gelesenen
Partitions hängt; gemessen ist es nicht.

### Befund 1: Die beiden Ranglisten einer Suche über viele Partitions

Eine Suche bildet zwei Ranglisten: eine aus der Full-Text Search mit BM25
(pg_search) und eine aus der Vector Search mit HNSW (pgvector). Jede
Partition von `docs` hat ihren eigenen BM25- und HNSW-Index (ADR 0008).
Eine Suche über 1 000 lesbare Bundles fragt also 1 000 Indexe je Rangliste.
Kosten je Suche, in ms:

| | 1 000 Bundles, klein | 1 000 Bundles, gross | 100 Bundles, klein | 100 Bundles, gross |
| --- | --- | --- | --- | --- |
| BM25 (`bm25Keys`) | 1 800 | 2 600 | 55 | 115 |
| HNSW (`vectorKeys`) | 200 | 3 100 | 7 | 16 |

- Seltene Wörter helfen nicht: «Entrauchung» und «Lorem ipsum 7001» dauern
  so lange wie ein Wort, das überall steht. Die Zeit geht in das Fragen der
  vielen Indexe, nicht in die Menge der Treffer.
- Auch Schreibvorgänge zahlen es: `create_section` sucht nach dem Commit
  den ähnlichsten bestehenden Abschnitt (`proposeStaleness`), über alle
  Bundles, die die Person lesen darf.
- Auswege, nicht geprüft und nicht entschieden; den Entscheid trifft eine
  Messung auf demselben Bestand, für Personen, die 1, 100 und 1 000 Bundles
  lesen dürfen, mit Zeit und Zahl der Treffer. In der Reihenfolge, in der
  sie zu prüfen sind:
  1. **Hash-Partitionen mit fester Zahl** (32 oder 64 statt einer
     Partition je Bundle, `PARTITION BY HASH (bundle_id)`): Wer alle
     Bundles lesen darf, fragt 32 oder 64 Indexe statt 1 000. Wer ein
     Bundle lesen darf, liest weiter nur eine Partition (Partition Pruning
     geht auch bei Hash-Partitionen), teilt sie aber mit etwa 31 anderen
     Bundles: Bei 1 000 000 Notizen liegen dort etwa 125 000 Abschnitte,
     davon etwa 4 000 aus diesem Bundle. Daraus folgt:
     - Der Vektor-Index filtert fremde Zeilen erst nach der Suche weg. Ohne
       Iterative Scan von pgvector (`hnsw.iterative_scan`, ab pgvector
       0.8.0; heute nicht eingeschaltet) kämen stillschweigend weniger
       Treffer. Auch der Iterative Scan hört bei `hnsw.max_scan_tuples`
       auf (Vorgabe 20 000); liegt das Thema der Frage nahe bei einem
       fremden Bundle derselben Partition, kann er dort enden. Für wenige
       lesbare Zeilen darum der exakte Weg (`exactVectorKeys`) über einen
       B-Tree-Index auf `bundle_id`.
     - BM25 rechnet je Partition (ADR 0008), dann für eine zufällige
       Mischung von Bundles statt je Bundle.
     - Die Zahl der Partitions ist fest; sie zu ändern heisst, alles neu
       zu schreiben (neue Schemaversion, voller Lauf).
     - Partitions entstehen nicht mehr je neuem Bundle.
  2. **Zusätzlich eine flache Tabelle mit einem globalen BM25- und
     HNSW-Index**, nur für Personen mit vielen lesbaren Bundles; die
     Partitions je Bundle bleiben für die übrigen. Eine Materialized View
     geht dafür nicht: `REFRESH MATERIALIZED VIEW` rechnet die ganze Sicht
     neu, auch mit `CONCURRENTLY`, und dazwischen fände die Suche neue
     Abschnitte nicht (ADR 0039). Es braucht eine zweite Tabelle, in
     derselben Transaktion geschrieben wie `docs`. Kosten: etwa doppelter
     Platz; der volle Lauf geschätzt etwa 1,5-mal so lang, weil jeder
     Abschnitt zweimal in einen HNSW-Index kommt; zwei Vektor-Indexe
     teilen sich den Arbeitsspeicher von PostgreSQL; zwei Suchwege mit
     einer Schwelle, ab wie vielen Bundles der globale gilt, und je nach
     Weg eine andere Reihenfolge der Treffer.
  3. **Eine einzige flache Tabelle** mit einem ParadeDB-Index, der
     `bundle_id` enthält, und einem HNSW-Index mit Iterative Scan. Laut
     Dokumentation von ParadeDB kann der Index Filter selbst anwenden;
     offen ist, ob er es bei taflux' Abfragen tut (mit `EXPLAIN` zu
     prüfen; eine Textspalte braucht dafür den Tokenizer `literal`). Wer
     nur ein Bundle lesen darf, sucht dann unter allen Abschnitten (1 : 1 000);
     das ist der Fall, für den ADR 0008 die Partitions gewählt hat.
  4. **Binary Quantization** (1 Bit je Zahl des Vektors) für den ersten
     Durchgang der Vector Search: macht jeden HNSW-Index kleiner, ändert
     aber nichts an der Zahl der Indexe.
  5. **Eine eigene Datenbank für Vektoren**, zum Beispiel Qdrant: Filter
     nach Bundle in einem Index; dafür ein weiterer Dienst im Betrieb.
- Als erster Schritt der Messung trennt `EXPLAIN (ANALYZE)` die Zeit für
  das Planen (dort wirkt die Liste der Bundles) von der für das Ausführen
  (dort wirken die vielen Indexe).

### Befund 2: Die anderen Enden der Kanten in allen Partitions

`outlinks` und `backlinks` kosten bei 1 000 Bundles je etwa 0,4 s je Suche
(100 Bundles: 30 bis 40 ms). Darin steckt die eine Abfrage von
`resolveEdges` je Aufruf (277 ms, ADR 0069, Punkt 4). Sie liest in allen
Partitions, weil die Tabelle `edges` das Bundle des anderen Endes nicht
kennt. Ausweg: eine Spalte mit diesem Bundle in `edges`.

### Befund 3: Kante in ein anderes Bundle

`set_relation` dauert bei 1 000 Bundles im grossen Bestand 1 415 ms, im
kleinen 235 ms (100 Bundles: 289 und 152 ms). Belegt ist davon ein Teil:

- `lookupSection` (wo der Abschnitt liegt, auf den die Kante zeigt) fragt
  `docs` ohne Bundle (`WHERE section_id = $1 ORDER BY file LIMIT 1`) und
  liest darum in allen Partitions: 185 ms bei 1 000 Bundles, 17 ms bei 100.
- Der Commit: 131 ms mehr im grossen Bestand.

Etwa 1 s ist ungeklärt. Die Messung zählt die Teile über alle Arten von
Schreibvorgängen zusammen und kann sie diesem einen nicht zuordnen. Der
Nutzer vermutet ebenfalls die Partitions; das passt dazu, dass die Zeit
mit der Zahl der Bundles wächst, ist aber nicht belegt. Möglicher Ausweg
für `lookupSection`: zuerst im Abschnittsverzeichnis nachsehen
(`catalog.sections` hat einen Index auf `section_id` und kennt das
Bundle), dann nur in dieser Partition lesen; nicht geprüft.

## References

- Methode: [`TEST.md`](../../TEST.md), Abschnitt «Messen: Planungsgrösse 1 000 000 Notizen»
- [ADR 0008](0008-partitionierung-nach-bundle.md) (Partitioning nach Bundle),
  [ADR 0067](0067-voller-lauf-in-portionen.md) (voller Lauf in Portionen),
  [ADR 0069](0069-treffer-einer-suche-mit-einer-abfrage-lesen.md) (Treffer
  mit einer Abfrage lesen)
- `packages/retrieval/src/postgres-index.ts`: `bm25Keys`, `vectorKeys`,
  `resolveEdges`, `lookupSection`
- pgvector, Iterative Index Scans (Vorgabe `hnsw.max_scan_tuples`):
  <https://docs.pgedge.com/pgvector/v0-8-0/iterative-index-scans/>
- ParadeDB, Architektur (Filter im Index):
  <https://www.paradedb.com/docs/concepts/architecture>
