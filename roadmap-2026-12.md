# Roadmap Dezember 2026: Skalierung auf 1 000 000 Notizen

Stand 2026-11-30. Was aus der Messung der Planungsgrösse
([ADR 0070](docs/adr/0070-planungsgroesse-1-000-000-notizen-gemessen.md))
und dem Micro-Benchmark
([`docs/entwurf/mikro-benchmarks-datenbank.md`](docs/entwurf/mikro-benchmarks-datenbank.md))
folgt, in der Reihenfolge, die der Nutzer am 2026-11-30 festgelegt hat.
Erledigtes wird hier gelöscht, sobald es in einem ADR oder Commit steht.

## Reihenfolge

### 1. Entwurf «Partitions nach Leserkreis»

[`docs/entwurf/leserkreis-partitionen.md`](docs/entwurf/leserkreis-partitionen.md).
Die Tabelle `docs` wird nach Leserkreis partitioniert statt nach Bundle;
eine Person fragt dann 5 bis 20 Partitions statt aller lesbaren Bundles.
Geschrieben am 2026-11-30. **Nächster Schritt:** der Nutzer entscheidet die
zehn offenen Fragen im Entwurf.

### 2. `hnsw.ef_search` mindestens so gross wie die Rangliste

Gilt schon heute: Ein HNSW-Index liefert je Abfrage höchstens
`hnsw.ef_search` Kandidaten (Vorgabe 40, taflux setzt den Wert nirgends);
die Rangliste der Vector Search will 50 (`poolSize`). Liegen die besten
Treffer in einer Partition, fehlt ein Fünftel davon (gemessen Recall 0,80;
mit 100 sind es 0,99, 1 bis 2 ms mehr). Einzelheiten:
[`leserkreis-partitionen.md`, Abschnitt 7](docs/entwurf/leserkreis-partitionen.md#tfx-8239069).

Eigener kleiner Auftrag:

1. Baseline der fünf Prüfungen (`bash scripts/pruefungen.sh`).
2. `PostgresVecIndex` setzt bei jeder neuen Verbindung seines Pools
   `hnsw.ef_search` auf das Doppelte von `poolSize`, mindestens 100, mit
   Kommentar, warum.
3. Stolperdraht-Test in `packages/retrieval/test/`: ein Bundle mit 60
   Abschnitten; die Rangliste der Vector Search liefert 50 Treffer (mit
   der Vorgabe 40 wird er rot).
4. Die fünf Prüfungen, Commit.

### 3. ADR «Partitions nach Leserkreis» und Bau

Nach den Entscheiden zu Schritt 1: ein ADR, der
[ADR 0008](docs/adr/0008-partitionierung-nach-bundle.md) ablöst, und die
Änderung am Konzept (der Leserkreis statt des Bundles als Index-Raum), die
dem Nutzer vorgelegt wird. Im Bau zuerst die Prüfung mit echten Vektoren
([Abschnitt 9 des Entwurfs](docs/entwurf/leserkreis-partitionen.md#tfx-460e7d9)):
Demo «Ingenieurbüro» mit dem echten Modell, Recall über 50 und über 10
Treffer, die eine Abfrage mit Recall 0 aus dem Micro-Benchmark, Bauweise
a) gegen b), Zähler der Leserkreise.

### 4. Persönlicher Bereich

Ein Bundle mit einem Leserkreis aus genau einer Person: gefiltert, nicht
geschützt; Teilen heisst Verschieben in ein Bundle mit grösserem
Leserkreis. Hängt an Schritt 3. Offene Punkte (Schreibweise der Person in
`readers`, wann der Bereich entsteht, Name in der Oberfläche, Agenten,
Austritt einer Person):
[Abschnitt 6 des Entwurfs](docs/entwurf/leserkreis-partitionen.md#tfx-8eff40c).

### 5. Entwurf «Partitions nach Leserkreis» ins Englische übersetzen

[`docs/entwurf/leserkreis-partitionen.md`](docs/entwurf/leserkreis-partitionen.md)
ins Englische übersetzen; die Wortwahl folgt
[`docs/glossar-de-en.md`](docs/glossar-de-en.md).

### 6. Zwei Entwürfe umsetzen

Betrifft (den Entwurf «Partitions nach Leserkreis» decken die Schritte 1
und 3 ab):

- «Separate knowledge bases, joint queries»
  ([`docs/entwurf/separate-repositories-joint-queries.md`](docs/entwurf/separate-repositories-joint-queries.md));
- «The cloud endpoint on a host of its own, in a DMZ»
  ([`docs/entwurf/cloud-endpoint-own-host.md`](docs/entwurf/cloud-endpoint-own-host.md)).

Je Entwurf:

1. den Entwurf finalisieren (die offenen Fragen entscheiden);
2. die ADRs schreiben;
3. GitHub Issues anlegen, die auf diese ADRs verweisen;
4. implementieren.

## Danach oder daneben offen

- **Befund 2 und 3 aus ADR 0070** (die anderen Enden der Kanten in allen
  Partitions; Kante in ein anderes Bundle ohne Angabe des Bundles): hängen
  an der Zahl der Partitions; nach Schritt 3 neu ansehen.
- **Messung 100 Bundles × 10 000 Notizen** (vom Nutzer gewünscht, als
  weiterer Befund für ADR 0070): Befehle in der Übergabe
  `docs/uebergabe/2026-11-30-skalierung-teil6.md`, etwa 46 GB Platz.
- **Fehler in `packages/mcp-server/test/load/write.load.ts`:** Der Test
  startet den Server über `node_modules/.bin/tsx` und beendet nur diesen
  Startprozess; der Server selbst läuft weiter (16 solche Server gefunden,
  vom Nutzer beendet). Empfehlung, nicht entschieden: Server direkt mit
  `node --import tsx` starten; andere Tests, die Server so starten,
  mitprüfen.
- **`shared_buffers`** (der Cache von PostgreSQL) ist in `compose.yaml` und
  `compose.dev.yaml` nicht gesetzt (Vorgabe 128 MB). Im Micro-Benchmark las
  BM25 bis zu 100 000 Blöcke nicht aus diesem Cache. Für den Betrieb
  messen, wie viel ein grösserer Wert bringt
- **`shm_size` in `compose.dev.yaml`:** `/dev/shm` des Containers ist 64 MB.
  Ein paralleler Bau eines HNSW-Index braucht mehr; darum baut der
  Micro-Benchmark ohne parallele Worker. Für den Betrieb (voller Lauf)
  prüfen.
- **BM25 kostet je passendem Abschnitt:** Ein Wort, das in fast jedem
  Abschnitt steht, kostet bei 800 000 lesbaren Abschnitten 140 ms, bei
  etwa 3 000 000 geschätzt 0,5 s. Dokumentieren 
  (in Betriebsanleitung eventuell "Potenzielle Probleme" oder woanders),
  ob die Stoppwörter mit `TAFLUX_FTS_*` im Betrieb solche Wörter abfangen.

## Ideen, nicht geplant

Gehören nach `docs/further_dev/`, wenn sie dort einen eigenen Text bekommen.

- **Benannte Leserkreise:** ein Leserkreis wird einmal benannt und Bundles
  zugewiesen, statt Gruppen aufzuzählen. Nur nötig, wenn der Zähler zeigt,
  dass Teilmengen von Gruppen viele Partitions erzeugen.
- **Archivierte Bundles** (Idee des Nutzers): ein Flag, das ein Bundle aus
  der globalen Suche nimmt; im Bundle selbst bleibt die Suche möglich, und
  das Flag lässt sich zurücknehmen. Abgelöste Abschnitte sind schon heute
  aus der Suche eines Agenten ausgenommen (`validity = 'current'`).
- **Komprimiertes Dateisystem** (ZFS oder Btrfs mit `lz4` oder `zstd`) unter
  dem Datenordner von PostgreSQL im Betrieb: PostgreSQL selbst komprimiert
  nur einzelne grosse Werte, nicht Tabellen und Indexe.

## Aufräumen
- …