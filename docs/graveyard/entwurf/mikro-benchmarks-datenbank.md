
# Entwurf: Micro-Benchmark der Datenbank, Partitions nach Leserkreis

*Entwurf vom 2026-11-30. Folgt auf
[ADR 0070](../../adr/0070-planungsgroesse-1-000-000-notizen-gemessen.md),
«Befund 1: Die beiden Ranglisten einer Suche über viele Partitions». Noch
nichts gemessen. Am 2026-11-30 mit dem Nutzer umgestellt: statt die
Varianten aus ADR 0070 in voller Grösse zu bauen (Stunden), ein kleiner
Micro-Benchmark (Minuten) zur Frage, ob Partitions nach Leserkreis die
Suche tragen ([Verworfen](#tfx-eb4b0ec)). Das Ergebnis steht hier; was
daraus folgt, in [`entwurf/leserkreis-partitionen.md`](../../entwurf/leserkreis-partitionen.md).*

Ein Micro-Benchmark (Messung eines einzelnen Teils, losgelöst vom Rest des
Systems) misst hier nur die SQL-Abfragen der Suche, direkt gegen
PostgreSQL, ohne Server und ohne Indexdienst.

<a id="tfx-20f677f"></a>
## 1. Das Problem

Eine Suche bildet zwei Ranglisten: eine aus der Full-Text Search (FTS,
Volltextsuche) mit BM25 (Bewertung der Treffer nach Häufigkeit und
Seltenheit der Wörter, Extension pg_search) und eine aus der Vector Search
(semantische Suche) über einen HNSW-Index (Hierarchical Navigable Small
World, ein Index für die nächsten Nachbarn eines Vektors, Extension
pgvector).

Die Tabelle `docs` ist nach Bundle partitioniert (Partitioning: PostgreSQL
teilt eine Tabelle intern nach einem Spaltenwert in Partitions, also
Teiltabellen; [ADR 0008](../../adr/0008-partitionierung-nach-bundle.md)). Jede
Partition hat ihren eigenen BM25- und HNSW-Index. Wer 1 000 Bundles lesen
darf, lässt also bei jeder Suche 1 000 BM25-Indexe und 1 000 HNSW-Indexe
abfragen.

Gemessen am 2026-11-30 (ADR 0070), Zeit je Suche in ms:

| | 1 000 Bundles, klein (11 000 Notizen) | 1 000 Bundles, gross (1 000 000) | 100 Bundles, klein (1 990) | 100 Bundles, gross (100 000) |
| --- | --- | --- | --- | --- |
| BM25 (`bm25Keys`) | 1 800 | 2 600 | 55 | 115 |
| HNSW (`vectorKeys`) | 200 | 3 100 | 7 | 16 |
| Suche in einem Bundle | 10 | 19 | 10 | 9 |

Seltene Wörter («Entrauchung», «Lorem ipsum 7001») kosten gleich viel wie
häufige.

**Die Kosten je Partition sind nicht fest.** BM25 aus ADR 0070,
umgerechnet auf eine Partition:

| Partitions | Abschnitte je Partition (etwa) | je Partition |
| --- | --- | --- |
| 100 | 80 | 0,55 ms |
| 100 | 4 000 | 1,15 ms |
| 1 000 | 44 | 1,8 ms |
| 1 000 | 4 000 | 2,6 ms |

Bei 1 000 Partitions kostet jede einzelne mehr als doppelt so viel wie
bei 100 (kleine 3,3-mal, grosse 2,3-mal). Der Micro-Benchmark
(Abschnitt 9) zeigt, woher das kommt:

- **Partitions, die eine Abfrage nicht fragt, kosten nichts.** Mit 940
  abgehängten Partitions sind die Zeiten gleich.
- **Das Planen je gefragter Partition wächst** mit ihrer Zahl: 0,28 ms bei
  5, 0,45 ms bei 20, 0,49 ms bei 100, 1,6 ms bei 1 000 (Planning Time der
  BM25-Abfrage). Bei 1 000 sind das 1,6 s.
- **Das Ausführen wächst bei sehr vielen Partitions ebenfalls.** Bis 100
  fällt eine kleine Partition kaum ins Gewicht: 80 Partitions mit je 100
  Abschnitten neben 20 grossen kosten 4 ms mehr beim Ausführen (und 40 ms
  mehr beim Planen). Bei 1 000 dauert das Ausführen der BM25-Abfrage
  dagegen 1,4 s, etwa fünfmal so lange wie dieselben 60 grossen Partitions,
  in Gruppen zu 20 gemessen, zusammen (etwa 0,23 s); bei HNSW 105 statt
  etwa 20 ms. Die Ursache dafür ist nicht belegt. Möglich sind der Start
  von 1 000 Scans, das Zusammenführen der Teilergebnisse (Merge Append) und
  der Cache: BM25 las dabei 161 000 Blöcke nicht aus dem Cache von
  PostgreSQL, bei den 20 grössten Partitions allein 100 000.
- **Die Grösse zählt beim Ausführen nach der Zahl der passenden
  Abschnitte.** Ein Wort, das fast überall steht, kostet bei 20 Partitions
  mit je 1 000 Abschnitten 6,7 ms, mit je 40 000 Abschnitten 129 ms; ein
  seltenes Wort 2,8 und 25 ms. Dass in ADR 0070 50-mal mehr Abschnitte eine
  Partition nur 1,5- bis 2-mal teurer machten, lag am festen Aufwand je
  Partition, vor allem am Planen, der den Rest überdeckte.

<a id="tfx-929b97c"></a>
## 2. Die Abfragen heute

Alles in `../../../packages/retrieval/src/postgres-index.ts`:

- **Tabelle:** `docs … PARTITION BY LIST (bundle_id)` (Zeile 494), eine
  Partition je Bundle, angelegt in `ensurePartitions` (Zeile 658).
  Primärschlüssel `(bundle_id, file, section_id)`. Spalte `embedding
  halfvec(dim)` (Zeile 492).
- **BM25-Index:** `USING bm25 (id, title, section_id, body)` (Zeile 515;
  mit Stoppwörtern oder Stemmer die Form in Zeile 513). `bundle_id` ist
  nicht im Index.
- **HNSW-Index:** `USING hnsw ((subvector(embedding, 1, c)::halfvec(c))
  halfvec_cosine_ops)` (Zeile 522; Ausdruck aus `coarseExpr`, Zeile 2272).
- **BM25-Rangliste** (`bm25Keys`, ab Zeile 1688):

  ```sql
  SELECT file, section_id, bundle_id FROM docs
   WHERE (title ||| $1::pdb.boost(5) OR section_id ||| $1::pdb.boost(5) OR body ||| $2::text)
     AND validity = 'current' AND <Bedingung Vertrauen>
     AND bundle_id = ANY($4::text[])
   ORDER BY pdb.score(id) DESC, id
   LIMIT $3
  ```

  `<Bedingung Vertrauen>` ist `trust = 'confirmed'` oder `trust <> ''`
  (`trustCondition`, Zeile 2214). `LIMIT` ist `poolSize`, Vorgabe 50
  (Zeile 354).
- **HNSW-Rangliste** (`vectorKeys`, ab Zeile 1816) hat zwei Formen
  (`isTwoPass`, `../../../packages/retrieval/src/vectors.ts`, Zeile 98):
  - **ein Durchgang** (Zeile 1854), wenn der Suchvektor nicht verkürzt ist:
    `ORDER BY <Ausdruck des Index> <=> $1 LIMIT $2`, mit derselben
    Bedingung auf `validity`, Vertrauen und `bundle_id = ANY(…)`. **Diese
    Form lief in der Messung von ADR 0070:** Der Hashing-Embedder hat
    256 Zahlen, und `TAFLUX_VECTOR_COARSE_DIMENSION` war nicht gesetzt, also
    ist der Suchvektor so lang wie der volle Vektor.
  - **zwei Durchgänge** (Zeile 1836), wenn der Suchvektor kürzer ist als
    der volle (Matryoshka Representation Learning, MRL: ein Modell, dessen
    Vektoren man kürzen darf): innen die `LIMIT × oversample` nächsten nach
    dem kurzen Vektor über den Index, aussen neu sortiert nach dem vollen
    Vektor.
- **Exakter Weg ohne Index** (`exactVectorKeys`, Zeile 1778): liest alle
  erlaubten Zeilen und sortiert nach dem Abstand. Heute nur für die Filter
  des Editors.
- `hnsw.iterative_scan` ist heute nicht eingeschaltet. Nötig ist es heute
  nicht: Jede Partition, die eine Suche liest, enthält nur Zeilen aus
  lesbaren Bundles.

Versionen (`../../../docker/postgres/Dockerfile`, Zeilen 31 bis 35): PostgreSQL 18,
pgvector 0.8.7 (Iterative Scan gibt es ab 0.8.0), pg_search 0.26.6.

Das Werkzeug übernimmt die SQL-Texte samt Parametern aus dem Code, indem es
sie mitschneidet (Umhüllung von `pg.Client.prototype.query`), und baut sie
nicht von Hand nach. Es ändert an ihnen nichts.

**Beide Formen der Vector Search werden gemessen** (Entscheid des Nutzers,
2026-11-30). Die Form mit zwei Durchgängen läuft mit einem Suchvektor aus
den ersten 128 der 256 Zahlen und einem zusätzlichen HNSW-Index auf diesem
Ausdruck. Einschränkung: Die künstlichen Vektoren sind nicht für gekürzte
Vektoren gebaut (wie ein Modell mit Matryoshka Representation Learning,
MRL); der erste Durchgang ordnet darum schlechter als mit einem echten
MRL-Modell. Die Zeiten sind aussagekräftig, der Recall dieser Form ist eher
zu tief.

<a id="tfx-fc6395f"></a>
## 3. Die Idee: Partitions nach Leserkreis

Das Bundle trägt heute zwei Dinge: wer lesen darf (`readers` im Manifest)
und wofür es gilt (Projekt, Thema, Geltung der Regeln nach ADR 0049).
Darum bekommt jedes Projekt ein eigenes Bundle, auch wenn dieselben
Menschen es lesen; dazu kommen private Bundles. So entstehen schnell
hunderte Bundles.

**Idee** (Nutzer, 2026-11-30, s. [`entwurf/leserkreis-partitionen.md`](../../entwurf/leserkreis-partitionen.md)): Die Tabelle `docs` wird nicht mehr je Bundle
partitioniert, sondern je Leserkreis (die sortierte Liste `readers`). Alle
Bundles mit demselben Leserkreis liegen in einer Partition. Für Menschen
ändert sich nichts. Schätzung des Nutzers für eine Firma mit 100 Personen,
je Person ein privater Kreis und 10 Gruppen: 150 bis 300 Leserkreise.
Eine Person ist in etwa 5 bis 20 davon.

Was das bewirkt:

- Eine globale Suche fragt nur die Partitions der Leserkreise, in denen die
  Person ist, also 5 bis 20 statt aller lesbaren Bundles.
- Jede Zeile einer solchen Partition darf die Person lesen. Die Indexe
  filtern nichts nachträglich weg; es fehlen keine Treffer.
- Neu ist die Suche in **einem** Bundle: Sie filtert innerhalb der
  Partition nach `bundle_id`. Ein HNSW-Index liefert dann zuerst die
  nächsten Nachbarn aller Bundles der Partition und filtert danach; ohne
  Iterative Scan (pgvector sucht weiter, bis genug erlaubte Treffer
  beisammen sind) können Treffer fehlen. Ausweg für kleine Bundles: der
  exakte Weg ohne HNSW über einen B-Tree-Index auf `bundle_id`.
- Ändert sich der Leserkreis eines Bundles, wandern seine Zeilen in eine
  andere Partition.

Ergänzend, aber nicht Teil der Messung: archivierte Bundles (= neues Flag am bundle), Ordner oder
Dokumente fallen aus der Suche. Das macht jede Partition kleiner, ändert
aber nicht die Zahl der Partitions.

<a id="tfx-5d0dc8f"></a>
## 4. Daten

Künstlich erzeugt, in PostgreSQL selbst mit wenigen Befehlen über ganze
Mengen (`INSERT … SELECT … FROM generate_series(…)`), damit der Aufbau
Minuten statt Stunden dauert:

| Partitions | Abschnitte je Partition | Bundles je Partition |
| --- | --- | --- |
| 0–19 (G1) | 1 000 | 10 zu je 100 |
| 20–39 (G2) | 10 000 | 10 zu je 1 000 |
| 40–59 (G3) | 40 000 | 10 zu je 4 000 |
| 60–999 | 100 | 1 (Kopien von Partition 60) |

Zusammen etwa 1 114 000 Abschnitte. Die Partitions 60 bis 999 werden nie
allein gefragt; sie stehen für die übrigen Leserkreise. Eine Partition mit
10 Bundles wird als Partition von `docs` mit 10 Werten von `bundle_id`
angelegt (`FOR VALUES IN (…)`); so laufen die Abfragen des Codes
unverändert.

- **Vektoren** mit 256 Zahlen, gruppiert: Jedes Bundle hat einen eigenen
  Schwerpunkt; ein Abschnitt bekommt diesen Schwerpunkt plus zwei kleine
  Abweichungen aus zwei Vorräten zu je 1 000 Zufallsvektoren. So sind keine
  zwei Vektoren gleich, und Bundles in derselben Partition liegen an
  verschiedenen Orten, wie Themen verschiedener Projekte.
- **Texte** aus Lorem ipsum, kombiniert aus einem Vorrat von 1 000 Sätzen;
  «Entrauchung» steht in jedem 5 000. Abschnitt, die Zahl 7001 in jedem
  10 000.
- **Schema und Indexe sind die des Codes**: Das Werkzeug zeichnet die
  Befehle auf, die `PostgresVecIndex` beim Anlegen einer leeren Datenbank
  sendet, und führt sie aus; die Indexe auf `docs` erst, wenn die Zeilen
  da sind (ein Index, der in einem Durchgang über fertige Zeilen entsteht,
  ist viel schneller gebaut). Dazu kommt nur ein B-Tree-Index auf
  `bundle_id` für die Suche in einem Bundle.
- **Erhalten bleibt** die Datenbank `taflux_w_mikro_leserkreis`; ein
  zweiter Lauf misst nur. Eine Tabelle `mikro_aufbau` darin hält fest, dass
  der Aufbau fertig ist, mit der Dauer jedes Schritts.

<a id="tfx-7dc5b31"></a>
## 5. Was gemessen wird

Abfragen wie der Code sie sendet (mitgeschnitten, nicht nachgebaut),
beide Formen der Vector Search (siehe Abschnitt 2), je 20 Abfragen nach
einigen zum Aufwärmen:

1. **Globale Suche über 5, 10 und 20 Partitions**, je in G1, G2 und G3:
   Zeit (Median, Höchstwert), Zahl der Treffer, Recall der Vector Search
   (Anteil der Treffer des exakten Wegs, die auch der Index findet).
2. **Zum Vergleich über 100 Partitions** (G3 und 80 kleine) **und über alle
   1 000**: der heutige Fall, eine Partition je lesbarem Bundle.
3. **Planen und Ausführen getrennt** (`EXPLAIN (ANALYZE, BUFFERS)`):
   Planning Time, Execution Time, Zahl der Partitions im Plan, Blöcke aus
   dem Cache (Hit) und von der Platte (Read).
4. **Zählen Partitions, die niemand fragt?** Dieselben Abfragen wie in 1,
   einmal mit allen 1 000 Partitions, einmal mit den 940 kleinen
   abgehängt (`DETACH PARTITION`, danach wieder angehängt).
5. **Suche in einem Bundle** in einer Partition mit 10 Bundles, je in G1,
   G2 und G3: Abfrage wie der Code, dann mit Iterative Scan
   (`relaxed_order`, `strict_order`), dazu der exakte Weg. Die Hälfte der
   Vektoren stammt aus dem Bundle selbst, die andere aus seinen Nachbarn in
   derselben Partition; das ist der schwierige Fall, weil die nächsten
   Nachbarn dann in fremden Bundles liegen.

<a id="tfx-20e6115"></a>
## 6. Werkzeug

Ein Throwaway Test (Wegwerf-Test, wird nicht committet und danach
gelöscht): `packages/retrieval/test/wegwerf-mikro-db.test.ts`. Er spricht
mit `pg` direkt mit PostgreSQL. Er läuft auf dem Mac des Nutzers, gegen die
Test-Datenbank aus `../../../compose.dev.yaml`, und schreibt seine Tabellen nach
`/tmp/taflux-mikro-db/`. Umgebungsvariablen: `TAFLUX_MIKRO=1` (sonst
übersprungen), `TAFLUX_MIKRO_FORMEN` (`ein,zwei`), `TAFLUX_MIKRO_NEU=1`
(Datenbank neu bauen).

Die HNSW-Indexe entstehen ohne parallele Worker
(`max_parallel_maintenance_workers = 0`): Ein paralleler Aufbau legt den
Graphen in Shared Memory ab, und `/dev/shm` des Containers ist 64 MB gross,
weil `../../../compose.dev.yaml` kein `shm_size` setzt.

<a id="tfx-0042c49"></a>
## 7. Entscheide (Nutzer, 2026-11-30)

1. **Grenzen:** Richtwerte, best effort; besprochen wird anhand der
   Messung. Richtwert aus ADR 0070: eine Suche höchstens 0,5 s.
2. **Form der Vector Search:** nichts einschränken; beide Formen werden
   gemessen.
3. **Nichts neu bauen, was eine Minute oder länger dauert**; die
   Datenbank des Benchmarks bleibt zwischen den Läufen erhalten.
4. **Micro-Benchmark statt Bau in voller Grösse**: 1 000 Partitions,
   gefragt werden 5 bis 20; die gefragten mit 1 000, 10 000 und 40 000
   Abschnitten.

<a id="tfx-eb4b0ec"></a>
## 8. Verworfen: Varianten in voller Grösse

Zuerst geplant waren Messungen auf einer Kopie des Bestands aus ADR 0070
(4 000 000 Abschnitte): A heute, B Hash-Partitions (32, 64), C eine flache
Tabelle mit `bundle_id` im BM25-Index, D A und C nebeneinander, E mehr
Speicher für PostgreSQL (`shared_buffers`). Verworfen, weil allein der Bau
der Tabellen und Indexe für B und C mehrere Stunden gedauert hätte. Die
Hash-Partitions (B) haben zudem einen Nachteil, den Partitions nach
Leserkreis nicht haben: Sie mischen zufällig Bundles verschiedener
Leserkreise, und die Indexe filtern fremde Zeilen erst nach der Suche weg.

<a id="tfx-3b9e2d4"></a>
## 9. Ergebnis

Gemessen am 2026-11-30 auf dem Mac des Nutzers (PostgreSQL 18 in Docker,
`shared_buffers` 128 MB, `hnsw.ef_search` 40), zwei Läufe: Messung und
Nachlauf. Aufbau der Datenbank einmalig 4 Minuten (davon 3,7 für die
beiden HNSW-Indexe), danach je Lauf 1 bis 3 Minuten.

**1. Globale Suche über wenige Partitions** (Median, BM25 und HNSW
zusammen, Form mit einem Durchgang):

| gefragte Partitions | G1 (je 1 000 Abschnitte) | G2 (je 10 000) | G3 (je 40 000) |
| --- | --- | --- | --- |
| 5 | 5 ms | 16 ms | 44 ms |
| 10 | 10 ms | 38 ms | 85 ms |
| 20 | 26 ms | 84 ms | 165 ms |

Zum Vergleich über alle 1 000 Partitions (eine je lesbarem Bundle, wie
heute): BM25 2 950 ms, HNSW 486 ms. Der Richtwert von 0,5 s ist bei 5 bis
20 Partitions überall eingehalten, auch bei 800 000 lesbaren Abschnitten.

**2. Partitions, die eine Abfrage nicht fragt, kosten nichts.** Mit 940
abgehängten Partitions sind die Zeiten gleich (G3, 20 Partitions: BM25 148
statt 153 ms, HNSW 12 statt 12 ms, Planen 8,9 statt 9,5 ms).

**3. Bei vielen Partitions kostet vor allem das Planen** (Planning Time
der BM25-Abfrage):

| gefragte Partitions | 5 | 10 | 20 | 100 | 1 000 |
| --- | --- | --- | --- | --- | --- |
| Planen | 1,4 ms | 3,3 ms | 9,1 ms | 49 ms | 1 610 ms |
| je Partition | 0,28 ms | 0,33 ms | 0,45 ms | 0,49 ms | 1,6 ms |

Das Planen wächst schneller als die Zahl der Partitions; bei 1 000 ist es
mehr als die Hälfte der Zeit (BM25 1,6 von 3,0 s, HNSW 0,44 von 0,49 s).
Auch das Ausführen wächst dort stärker als die Summe der einzelnen
Partitions (Abschnitt 1). Beides zusammen erklärt Befund 1 aus ADR 0070.

**4. BM25 kostet je passendem Abschnitt.** G3, 20 Partitions (800 000
Abschnitte): ein Wort, das fast überall steht («dolor»), 140 ms; ein
seltenes («Entrauchung»), 35 ms. Hochgerechnet etwa 0,16 ms je 1 000
passende Abschnitte; ein Wort, das in 3 000 000 lesbaren Abschnitten
steht, käme allein auf etwa 0,5 s. Das hängt nicht an den Partitions,
sondern an der Zahl der Treffer. BM25 liest dabei bis zu 100 000 Blöcke
nicht aus dem Cache von PostgreSQL (128 MB, Indexe 4,7 GB).

**5. Vector Search: `hnsw.ef_search = 40` begrenzt den Recall auf 0,8.**
Recall (Anteil der Treffer des exakten Wegs, die der Index findet) der 16
Vektoren von Abschnitten, Form mit einem Durchgang:

| ef_search | G1 | G2 | G3 | Zeit G3, 20 Partitions |
| --- | --- | --- | --- | --- |
| 40 (Vorgabe, heute) | 1,00 | 0,80 | 0,75–0,80 | 12 ms |
| 100 | 1,00 | 0,99 | 0,92–0,99 | 13 ms |
| 200 | 1,00 | 0,99 | 0,92–0,99 | 18 ms |

Ein HNSW-Index liefert je Abfrage höchstens `ef_search` Kandidaten; die
Abfrage will 50 (`poolSize`). Liegen die nächsten Nachbarn alle in einer
Partition, kommen höchstens 40 davon. Das gilt auch für den heutigen
Aufbau, unabhängig von der Aufteilung nach Leserkreis. In G3 mit 5 und 10
Partitions fand eine einzelne Abfrage auch mit `ef_search` 200 keinen der
richtigen Treffer (Recall 0). Vermutung: Die künstlichen Gruppen liegen
weit auseinander, und der Graph des Index verbindet sie schlecht; mit
echten Vektoren nicht geprüft.

Nicht aussagekräftig: der Recall der vier Textabfragen (der Vektor aus dem
Hashing-Embedder hat nur wenige Zahlen ungleich 0, fast alle Abstände sind
gleich) und der Recall der Form mit zwei Durchgängen (die künstlichen
Vektoren sind nicht für gekürzte Vektoren gebaut).

**6. Suche in einem Bundle innerhalb einer Partition mit 10 Bundles:** Über
HNSW, so wie der Code fragt, bekommt die Suche im Bundle mit 4 000
Abschnitten bei manchen Abfragen 0 Treffer, auch mit Iterative Scan. Der
exakte Weg ohne HNSW kostet 0,5 bis 1,7 ms und ist vollständig.
