# ADR 0069 — Eine Suche liest ihre Treffer, deren Inhaltsverzeichnis und die anderen Enden ihrer Kanten mit je einer Abfrage

## Status

Accepted, 2026-11-30, vom Nutzer nach den Empfehlungen entschieden
(Schritt 7 der Arbeit an der Skalierung, Messung bei 1 000 000 Notizen in
1 000 Bundles). Die Zahlen dazu stehen in
[ADR 0070](0070-planungsgroesse-1-000-000-notizen-gemessen.md).

## Context

Die Tabelle `docs` ist nach Bundle in Partitions (Teiltabellen) geteilt,
eine je Bundle ([ADR 0008](0008-partitionierung-nach-bundle.md)). Eine
Abfrage, die das Bundle nennt (`bundle_id = ANY(…)`), liest nur dessen
Partitions (Partition Pruning). Eine Abfrage ohne Bundle liest in allen.

Eine Suche (`PostgresVecIndex.runQuery`) bildet zuerst zwei Ranglisten,
eine aus der Full-Text Search (BM25) und eine aus der Vector Search (HNSW).
Beide nennen die lesbaren Bundles. Danach las sie drei Dinge mit einer
eigenen Abfrage je Stück, ohne das Bundle zu nennen:

- jeden Kandidaten (`rowByKey`, `SELECT * FROM docs WHERE file = $1 AND
  section_id = $2`), auch in `touchedRows`, das für die Einstufung einer
  Anfrage und für die Zahl der zurückgehaltenen Abschnitte die Treffer
  liest;
- das Inhaltsverzeichnis jeder Datei eines Treffers (`stage`);
- Titel, Zustand und Fingerabdruck des anderen Endes jeder Kante
  (`resolveEdges`).

Bei einigen Dutzend Kandidaten und 1 000 Partitions waren das zehntausende
Zugriffe auf Indexe je Suche. Gemessen am 2026-11-30
(`wegwerf-schreiben-bundles.test.ts`, 1 000 Bundles; «klein» 11 000
Notizen, «gross» 1 000 000), Median in ms:

| | klein | gross |
| --- | --- | --- |
| Suche über alle 1 000 Bundles (`search_knowledge`) | 10 192 | 16 514 |
| dieselbe Suche, nur in einem Bundle | 5 047 | 5 757 |
| davon: Kandidaten einzeln lesen (`rowByKey`) | 4 969 | 5 661 |
| davon: andere Enden der Kanten (`resolveEdges`) | 880 | 1 164 |
| Abschnitt anlegen (`create_section`) | 8 240 | 13 646 |

Auch das Anlegen eines Abschnitts war betroffen: Nach dem Commit sucht
`proposeStaleness` den ähnlichsten bestehenden Abschnitt, mit einer solchen
Suche über alle Bundles, die die Person lesen darf.

### Out of Scope

- **Die beiden Ranglisten selbst** über viele Partitions (bei 1 000
  lesbaren Bundles BM25 1,8 bis 2,6 s, HNSW 0,2 bis 3,1 s je Suche): ein
  Befund in ADR 0070.
- **`lookupSection`** (wo ein Abschnitt liegt, beim Setzen einer Kante):
  eine einzelne Abfrage ohne Bundle, kein Muster je Treffer; ebenfalls ein
  Befund in ADR 0070.
- **Eine Spalte mit dem Bundle des anderen Endes in `edges`.** Sie würde
  `resolveEdges` auf wenige Partitions beschränken, ist aber eine Änderung
  am Schema.

## Decision

1. **Die Ranglisten liefern das Bundle mit.** `bm25Keys` und `vectorKeys`
   (dazu `exactVectorKeys`, und über `classifyFtsKeys` und
   `classifyVecKeys` auch `touchedRows`) geben zu jedem Treffer neben Datei
   und Abschnitt `bundle_id` zurück, gesammelt in einer Map je Suche
   (`bundleOf`). Die Zeile kommt ohnehin aus der Partition dieses Bundles.
2. **Alle Kandidaten mit einer Abfrage** (`rowsByKeys`, ersetzt
   `rowByKey`):

   ```sql
   SELECT * FROM docs
    WHERE bundle_id = ANY($1::text[])
      AND (file, section_id) IN (SELECT * FROM unnest($2::text[], $3::text[]))
   ```

   `$1` sind die Bundles der Kandidaten, nicht alle lesbaren. Bei einigen
   Dutzend Kandidaten liest die Abfrage höchstens einige Dutzend Partitions,
   gleich ob die Person 10 oder 1 000 Bundles lesen darf. Ein Kandidat ohne
   bekanntes Bundle wird nicht gelesen (fail-closed). Die Reihenfolge bleibt
   die der Rangliste; der Code ordnet die Zeilen über Datei und Abschnitt zu.
3. **Inhaltsverzeichnis mit einer Abfrage.** `stage` liest die Abschnitte
   aller Dateien der Treffer auf einmal, mit den Bundles der Treffer.
4. **Andere Enden der Kanten mit einer Abfrage je Aufruf.** `resolveEdges`
   liest alle anderen Enden einer Liste von Kanten auf einmal. Die Tabelle
   `edges` kennt das Bundle des anderen Endes nicht; diese Abfrage liest
   darum weiter in allen Partitions, aber einmal je Aufruf statt einmal je
   Kante.
5. **Was gleich bleibt:** welche Zeilen eine Suche findet und zurückgibt.
   `runQuery` prüft das Bundle jeder Zeile weiter ein zweites Mal gegen die
   lesbaren Bundles.
6. **Ein Stolperdraht-Test hält die Regel fest**
   (`packages/retrieval/test/search-statements.test.ts`): Eine Suche stellt
   eine feste Zahl von Abfragen an `docs`, gleich wie viele Kandidaten sie
   hat (geprüft mit 4 und 48 Kandidaten); ebenso das Auflösen der Kanten
   (1 und 20 Kanten). Jede Abfrage der Suche nennt `bundle_id = ANY`; kein
   Treffer und kein Eintrag im Inhaltsverzeichnis kommt aus einem nicht
   lesbaren Bundle. Im Stolperdraht-Test der Bundle-Filter
   (`bundle-filter-tripwire.test.ts`) stehen `rowByKey` und `stage` nicht
   mehr auf der Liste der Ausnahmen; `resolveEdges` bleibt mit seiner
   Begründung.

## Considered Options

- **Die Kandidaten mit allen lesbaren Bundles lesen** statt mit denen der
  Kandidaten: verworfen. Es ginge (eine Liste mit 1 000 Kennungen ist für
  PostgreSQL kein Problem), liest aber in allen 1 000 Partitions.
- **Die Spalte mit dem Bundle des anderen Endes in `edges`**: zurückgestellt
  (Out of Scope), erst wenn Punkt 4 nicht reicht.

## Consequences

- Gemessen nach dem Bau am 2026-11-30 (dasselbe Wegwerf-Werkzeug, dieselben
  Bestände), Median in ms:

  | | vorher klein / gross | nachher klein / gross |
  | --- | --- | --- |
  | Suche, ein Bundle | 5 047 / 5 757 | 10 / 19 |
  | Suche, alle 1 000 Bundles | 10 192 / 16 514 | 3 725 / 9 346 |
  | Abschnitt anlegen | 8 240 / 13 646 | 3 136 / 8 292 |
  | Kandidaten lesen (je Suche) | 4 969 / 5 661 | 3 / 5 |
  | Inhaltsverzeichnis (je Suche) | 98 / 89 | 1 / 1 |
  | andere Enden der Kanten (je Suche) | 880 / 1 164 | 277 / 278 |

  Was bei einer Suche über alle 1 000 Bundles bleibt, sind die beiden
  Ranglisten (ADR 0070).
- Die Zeit einer Suche hängt jetzt vor allem davon ab, wie viele Bundles
  die Person lesen darf, nicht mehr davon, wie viele Kandidaten die Suche
  hat.
- `resolveEdges` liest weiter in allen Partitions, einmal je Aufruf.

## References

- Entwurf: [`treffer-mit-einer-abfrage-lesen.md`](../graveyard/entwurf/treffer-mit-einer-abfrage-lesen.md)
  (im Graveyard)
- `packages/retrieval/src/postgres-index.ts`: `runQuery`, `rowsByKeys`,
  `touchedRows`, `stage`, `resolveEdges`, `bm25Keys`, `vectorKeys`,
  `exactVectorKeys`
- Tests: `packages/retrieval/test/search-statements.test.ts`,
  `bundle-filter-tripwire.test.ts`
- [ADR 0008](0008-partitionierung-nach-bundle.md) (Partitioning nach Bundle),
  [ADR 0070](0070-planungsgroesse-1-000-000-notizen-gemessen.md) (Messung)
