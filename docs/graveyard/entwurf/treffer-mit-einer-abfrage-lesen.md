# Entwurf: Treffer einer Suche mit einer Abfrage lesen

*Entwurf vom 2026-11-30, aus Schritt 7 der Arbeit an der Skalierung (Messung
bei 1 000 000 Notizen in 1 000 Bundles). Die drei Punkte in Abschnitt 5 am
2026-11-30 nach den Empfehlungen entschieden. Abgelöst durch
[ADR 0069](../../adr/0069-treffer-einer-suche-mit-einer-abfrage-lesen.md);
seither im Graveyard und nicht mehr nachgeführt.*

<a id="tfx-d2e8e96"></a>
## 1. Ausgangslage

Gemessen am 2026-11-30 mit `wegwerf-schreiben-bundles.test.ts`, zwei Bestände
mit je 1 000 Bundles: «klein» mit 11 000 Notizen, «gross» mit 1 000 000.

| | klein | gross |
| --- | --- | --- |
| eine Suche über alle 1 000 Bundles (`search_knowledge`) | 10,2 s | 16,5 s |
| dieselbe Suche, nur in einem Bundle | 5,0 s | 5,8 s |
| davon: Treffer einzeln lesen (`rowByKey`) | 5,0 s | 5,7 s |
| davon: Kanten der Treffer einzeln auflösen (`resolveEdges`) | 0,9 s | 1,2 s |

Mit 100 Bundles dauerte das Anlegen eines Abschnitts, das am Ende eine
solche Suche macht (`proposeStaleness`), 0,7 bis 0,9 s; mit 1 000 Bundles
8 bis 14 s.

Die Ursache liegt in taflux, nicht in PostgreSQL:

- Die Tabelle `docs` ist nach Bundle in Partitions (Teiltabellen) geteilt,
  eine je Bundle ([ADR 0008](../../adr/0008-partitionierung-nach-bundle.md)).
  Eine Abfrage, die das Bundle nennt (`bundle_id = …`), liest nur dessen
  Partition (Partition Pruning). Eine Abfrage ohne Bundle liest in allen.
- Nach den beiden Ranglisten (Volltext und Bedeutung) liest
  `PostgresVecIndex.runQuery` jeden Kandidaten mit einer eigenen Abfrage
  (`rowByKey`, `packages/retrieval/src/postgres-index.ts`, Aufruf in Zeile
  1532): `SELECT * FROM docs WHERE file=$1 AND section_id=$2`. Ohne Bundle
  sucht PostgreSQL jeden Kandidaten in allen 1 000 Partitions. Bei einigen
  Dutzend Kandidaten je Suche sind das zehntausende Zugriffe auf Indexe.
- Dasselbe Muster an zwei weiteren Stellen: `resolveEdges` (Titel und
  Zustand des anderen Endes jeder Kante, eine Abfrage je Kante) und `stage`
  (Inhaltsverzeichnis, eine Abfrage je Datei eines Treffers).
- Dieselbe Funktion `rowByKey` braucht auch `touchedRows` (Zeile 1983), das
  für die Einstufung einer Anfrage und für die Zahl der zurückgehaltenen
  Abschnitte die Treffer liest.

Die beiden Ranglisten selbst nennen die Bundles schon heute
(`bundle_id = ANY($4::text[])` in `bm25Keys`, ebenso in `vectorKeys`),
bei einer Person, die alles lesen darf, mit allen 1 000 Kennungen. Eine
Liste mit 1 000 Einträgen ist für PostgreSQL kein Problem (einige KB); sie
schränkt dann aber nichts ein, weil alle Partitions gemeint sind. Diese
beiden Teile (zusammen etwa 4 s im grossen Bestand) sind nicht Gegenstand
dieses Entwurfs (Abschnitt 4).

<a id="tfx-7b8ccf3"></a>
## 2. Vorschlag

**V1. Die Ranglisten liefern das Bundle mit.** `bm25Keys`, `vectorKeys`
(und für `touchedRows` `classifyFtsKeys`, `classifyVecKeys`) geben zu jedem
Treffer neben Datei und Abschnitt auch `bundle_id` zurück. Die Zeile kommt
ohnehin aus der Partition dieses Bundles; es kostet eine Spalte mehr.

**V2. Alle Kandidaten mit einer Abfrage lesen.** Statt `rowByKey` je
Kandidat liest eine neue Methode `rowsByKeys` alle Kandidaten einer Suche
auf einmal:

```sql
SELECT * FROM docs
 WHERE bundle_id = ANY($1::text[])          -- nur die Bundles der Kandidaten
   AND (file, section_id) IN (SELECT * FROM unnest($2::text[], $3::text[]))
```

`$1` sind die Bundles der Kandidaten (aus V1), nicht alle lesbaren: Bei
einigen Dutzend Kandidaten sind das höchstens einige Dutzend Partitions,
gleich ob die Person 10 oder 1 000 Bundles lesen darf. Die Reihenfolge der
Rangliste bleibt die des Codes (die Zeilen werden nach dem Schlüssel
zugeordnet), nicht die der Datenbank.

**V3. Kanten: eine Abfrage je Aufruf.** `resolveEdges` liest Titel, Zustand
und Fingerabdruck aller anderen Enden einer Liste von Kanten mit einer
Abfrage statt einer je Kante. Die Tabelle `edges` kennt das Bundle des
anderen Endes nicht; diese Abfrage liest darum weiter in allen Partitions,
aber einmal je Aufruf statt einmal je Kante.

**V4. Inhaltsverzeichnis: eine Abfrage.** `stage` liest die Abschnitte aller
Dateien der Treffer mit einer Abfrage, mit den Bundles der Treffer
(`bundle_id = ANY(…)`).

**Was gleich bleibt:**

- Welche Zeilen eine Suche findet und zurückgibt. `runQuery` prüft das
  Bundle jeder Zeile weiter ein zweites Mal gegen die lesbaren Bundles.
- Der Stolperdraht-Test `bundle-filter-tripwire.test.ts` führt `rowByKey`,
  `resolveEdges` und `stage` als Abfragen, die das Bundle nicht nennen
  müssen, je mit Begründung. `rowsByKeys` und `stage` nennen das Bundle
  danach selbst; die Einträge werden angepasst, die Begründung von
  `resolveEdges` bleibt.

<a id="tfx-1ecc234"></a>
## 3. Test

Ein Stolperdraht-Test (`packages/retrieval/test/search-statements.test.ts`)
hält die Entscheidung fest: **Eine Suche stellt eine
feste Zahl von Abfragen an `docs`, gleich wie viele Kandidaten sie hat.**
Er zählt die Abfragen einer Suche mit 4 und mit 48 Kandidaten und verlangt
dieselbe Zahl; ebenso die Abfragen für die anderen Enden von 1 und von 20
Kanten. Im selben Test (beide Seiten der Regel, `arbeitsweise.md`,
Abschnitt «Umgang mit Tests»): Die Treffer sind dieselben wie mit dem
bisherigen Weg, und ein Kandidat aus einem nicht lesbaren Bundle kommt nicht
in die Treffer.

Danach dieselbe Messung wie in Abschnitt 1. Erwartet, nicht gemessen: Die
Suche über alle Bundles fällt im kleinen Bestand von 10 s auf deutlich unter
2 s; im grossen bleiben die beiden Ranglisten (etwa 4 s, Abschnitt 4).

<a id="tfx-38419e1"></a>
## 4. Nicht Teil dieses Entwurfs

- **Die beiden Ranglisten über 1 000 Partitions** (BM25 1,2 bis 1,8 s, HNSW
  0,1 bis 2,0 s je Suche): Jede Partition hat ihren eigenen BM25- und
  HNSW-Index, eine Suche über alle Bundles fragt 1 000 Indexe. Das ist eine
  Folge von ADR 0008. Auswege: ein gemeinsamer Index statt der Teilung nach
  Bundle, Binary Quantization (1 Bit je Zahl des Vektors), eine eigene
  Datenbank für Vektoren wie Qdrant. Entscheid erst nach einer Messung ohne
  die Einzelabfragen und mit dem echten Modell statt des Hashing-Embedders
  der Tests; als Befund in ADR 0068.
- **`lookupSection`** (wo ein Abschnitt liegt, beim Setzen einer Kante, eine
  Abfrage ohne Bundle, +0,2 s im grossen Bestand): einzelne Abfrage, kein
  Muster je Treffer.
- **Eine Spalte mit dem Bundle des anderen Endes in `edges`**: würde V3 auf
  wenige Partitions beschränken, ist aber eine Änderung am Schema; erst,
  wenn V3 nicht reicht.

<a id="tfx-07da6fd"></a>
## 5. Zu entscheiden

1. **V2 mit den Bundles der Kandidaten statt mit allen lesbaren Bundles?**
   Mit allen lesbaren (bis 1 000) ginge es auch, liest aber in allen ihren
   Partitions. **Empfehlung: die Bundles der Kandidaten.**
2. **V3 und V4 im selben Auftrag?** **Empfehlung: ja**, dasselbe Muster an
   derselben Stelle; zusammen etwa 1 s je Suche.
3. **`lookupSection` und die Spalte in `edges`**: **Empfehlung: nicht jetzt**
   (Abschnitt 4).
