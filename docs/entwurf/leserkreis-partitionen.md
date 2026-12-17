# Entwurf: Partitions nach Leserkreis

*Entwurf vom 2026-11-30, aus dem Gespräch mit dem Nutzer. Folgt auf
[ADR 0070](../adr/0070-planungsgroesse-1-000-000-notizen-gemessen.md),
«Befund 1: Die beiden Ranglisten einer Suche über viele Partitions», und
auf den Micro-Benchmark in
[`../graveyard/entwurf/mikro-benchmarks-datenbank.md`](../graveyard/entwurf/mikro-benchmarks-datenbank.md#tfx-3b9e2d4).
Nichts gebaut. Die Fragen am Ende sind entschieden. Die Entscheide kommen danach in einen ADR, der
[ADR 0008](../adr/0008-partitionierung-nach-bundle.md) ablösen würde.*

<a id="tfx-f785909"></a>
## 1. Ausgangslage

Die Tabelle `docs`, in der die Suche liest, ist heute nach Bundle
partitioniert (Partitioning: PostgreSQL teilt eine Tabelle intern nach
einem Spaltenwert in Partitions, also Teiltabellen; ADR 0008). Eine Suche
fragt in jeder Partition, deren Bundle die Person lesen darf, einen
BM25-Index (Volltextsuche) und einen HNSW-Index (Vector Search). Wer
1 000 Bundles lesen darf, wartet bei 1 000 000 Notizen 5,7 s auf eine
Suche (ADR 0070).

Der Micro-Benchmark (Ergebnis in
[`../graveyard/entwurf/mikro-benchmarks-datenbank.md`](../graveyard/entwurf/mikro-benchmarks-datenbank.md#tfx-3b9e2d4))
zeigt:

- Eine Suche kostet nach der Zahl der Partitions, die sie **fragt**, nicht
  nach der Zahl, die es gibt.
- Bei vielen gefragten Partitions kostet vor allem das Planen der Abfrage;
  es wächst schneller als die Zahl der Partitions.
- Fragt eine Suche 5 bis 20 Partitions mit je bis zu 40 000 Abschnitten,
  bleibt sie unter 0,25 s (Richtwert 0,5 s).

Die Zahl der Partitions je Suche muss also klein bleiben, auch wenn eine
Person sehr viele Bundles lesen darf.

<a id="tfx-480b51b"></a>
## 2. Die Idee

Das Bundle trägt heute zwei Dinge:

- **wer lesen darf**: `readers` im Manifest, eine Liste von Gruppen oder
  `everyone`;
- **wofür es gilt**: Projekt, Thema, und seit ADR 0049 die Geltung von
  Regeln (`scope: local` gilt nur im eigenen Bundle).

Wegen des zweiten bekommt jedes Projekt ein eigenes Bundle, auch wenn
dieselben Menschen es lesen. So entstehen schnell hunderte Bundles mit
wenigen verschiedenen Leserkreisen.

**Vorschlag:** Die Tabelle `docs` wird nach Leserkreis partitioniert, nicht
nach Bundle. Alle Bundles mit demselben Leserkreis liegen in einer
Partition. Für die Menschen ändert sich nichts: Bundles bleiben
Berechtigung, Geltung und Ablage. Eine Person fragt nur die Partitions der
Leserkreise, in denen sie ist; nach Schätzung des Nutzers 5 bis 20, auch in
einer Firma mit 100 Personen und 150 bis 300 Leserkreisen.

Bei einer globalen Suche darf die Person jede Zeile in jeder gefragten
Partition lesen. Kein Index filtert fremde Zeilen nachträglich weg; es
fehlen keine Treffer. Das unterscheidet die Idee von Hash-Partitions
(`PARTITION BY HASH`), die Bundles verschiedener Leserkreise zufällig
mischen.

<a id="tfx-b3c282e"></a>
## 3. Der Schlüssel der Partition

**Vorschlag:** die sortierte Liste `readers` des Bundles, so wie sie im
Manifest steht, ohne Auflösung in Personen.

Warum nicht die Menge der Personen: Die Gruppen einer angemeldeten Person
kommen bei jeder Anmeldung aus dem Identity Provider (IdP) des Kunden
(`Person.groups`, `packages/knowledge-store/src/bundles.ts`, Zeile 141).
taflux erfährt nie, welche Personen alle in einer Gruppe sind; nur ohne
Anmeldung stehen die Mitglieder in `schema/roles.md`. Und wo es die
Mitglieder kennt, müssten bei jedem Eintritt und Austritt die Zeilen
ganzer Bundles in eine andere Partition wandern.

<a id="tfx-1579591"></a>
### Verschnitt durch Teilmengen

Ist `gruppe_2` eine Teilmenge von `gruppe_1`, lesen `[gruppe_1, gruppe_2]`
und `[gruppe_1]` dieselben Menschen, liegen aber in zwei Partitions (Hinweis
des Nutzers). Wer in `gruppe_1` ist, fragt dann zwei Partitions statt einer.
Falsch wird nichts; es kostet nach dem Micro-Benchmark etwa 0,3 bis 0,5 ms
fürs Planen und ein wenig fürs Ausführen je zusätzliche Partition. Teuer
wird es, wenn eine Person durch viele solche Kombinationen auf deutlich
mehr als 20 bis 50 Partitions kommt.

Dagegen:

- **Ein Zähler für den Betreiber:** wie viele verschiedene Leserkreise es
  gibt und wie viele Partitions eine Person höchstens fragt.
- **Eine Regel für Menschen:** Steht eine Gruppe schon über eine andere
  drin, wird sie nicht zusätzlich genannt. Wo taflux die Mitglieder kennt,
  kann ein Hinweis beim Speichern des Manifests helfen.
- **Benannte Leserkreise** (ein Leserkreis wird einmal benannt und Bundles
  zugewiesen) wären die Lösung in der Bedienung, wenn das nicht reicht. Sie
  sind nicht Teil dieses Entwurfs (Abschnitt 8).

<a id="tfx-7ff0742"></a>
## 4. Wie man es baut: zwei Varianten

**a) Weiter nach `bundle_id`, eine Partition nimmt alle Bundles eines
Leserkreises auf** (`FOR VALUES IN ('b1', 'b2', …)`). So hat der
Micro-Benchmark gemessen; die Abfragen des Codes bleiben unverändert.
Nachteil: Kommt ein Bundle dazu oder ändert sich sein Leserkreis, müssen
die Grenzen einer Partition neu gesetzt werden. Dazu wird die Partition
abgehängt (`DETACH PARTITION`) und neu angehängt, mit allen Zeilen.

**b) Eine neue Spalte `readers_key`** (die sortierte Liste `readers` als
Text) wird Schlüssel der Partition. Die Suche bestimmt die Leserkreise, die
eine Gruppe der Person oder `everyone` enthalten, und fragt deren
Partitions (`readers_key = ANY(…)`). Die Bedingung `bundle_id = ANY(…)`
bleibt zusätzlich in der Abfrage, als zweite Sicherung: Stimmt der
Schlüssel einer Zeile einmal nicht, zeigt die Suche die Zeile trotzdem nur,
wenn die Person ihr Bundle lesen darf (fail-closed, im Zweifel nichts
zeigen). Ändert sich der Leserkreis eines Bundles, schreibt der Indexdienst
den neuen Schlüssel in dessen Zeilen, und PostgreSQL verschiebt sie selbst
in die andere Partition.

**Empfehlung:** b). Gemessen ist nur a). Die Zeiten sollten gleich sein,
weil PostgreSQL in beiden Fällen dieselben Partitions fragt; das prüft die
Messung im Bau (Abschnitt 9).

<a id="tfx-85bcfba"></a>
## 5. Suche in einem Bundle

Neu muss die Suche in **einem** Bundle innerhalb einer Partition nach
`bundle_id` filtern. Über HNSW geht das nicht zuverlässig: Der Index
liefert die nächsten Nachbarn der ganzen Partition und filtert danach. Im
Micro-Benchmark bekam die Suche in einem Bundle mit 4 000 Abschnitten so
bei manchen Abfragen 0 Treffer, auch mit Iterative Scan (pgvector sucht
weiter, bis genug erlaubte Treffer beisammen sind).

**Verworfener Vorschlag:** Die Suche in einem Bundle ginge über den
exakten Weg ohne HNSW, mit einem B-Tree-Index auf `bundle_id` (gemessen
0,5 bis 1,7 ms für bis zu 4 000 Abschnitte, immer vollständig; den Weg
gibt es für die Filter des Editors, `exactVectorKeys` in
`packages/retrieval/src/postgres-index.ts`). **Entschieden** ist stattdessen
HNSW zusammen mit BM25, mit der Frage «Detaillierter suchen» als Ausweg
(Abschnitt 10, Frage 4).

<a id="tfx-8eff40c"></a>
## 6. Persönlicher Bereich

Idee des Nutzers: Jede Person kann einen Bereich haben, den nur sie in der
Suche, im Editor und über ihre Agenten sieht. Er ist ein Bundle mit einem
Leserkreis aus genau einer Person.

- **Gefiltert, nicht geschützt.** Der Bereich liegt wie alle Bundles in
  git. Wer das Repository klonen darf, erreicht ihn mit gewöhnlichen
  git-Werkzeugen ([`taflux-konzept_verbessert.md`](../taflux-konzept_verbessert.md),
  Abschnitt «Löschen heisst: aus der aktuellen Version entfernen»). Er ist darum kein Ort für
  schützenswerte Daten und kein Vertrauensraum.
- **Teilen heisst Verschieben** in ein Bundle mit grösserem Leserkreis. Der
  Weg dafür besteht: Verschieben ist erlaubt, wenn jeder Leser einer
  verweisenden Notiz dem neuen Ort folgen kann; aus einem Bereich für eine
  Person in einen grösseren Kreis ist das immer erfüllt.
- **Für die Skalierung** ist er eine Partition je Person; jede Person fragt
  nur ihre eigene.
- **Vertraulichkeit unverändert:** Ob ein Abschnitt an ein Cloud-Modell
  geht, hängt an seiner Vertraulichkeit und an den Vertrauensräumen, nicht
  am Leserkreis.

Heute gibt es den Bereich nur als Gruppe mit einer einzigen Person in
`schema/roles.md`. `readers` nennt Gruppen oder `everyone`, und
`personMayRead` vergleicht nur Gruppen
(`packages/knowledge-store/src/bundles.ts`, Zeile 174). Die Person selbst
kennt taflux: Seit ADR 0051 läuft es nur mit einer bekannten Person, und
ein Agent handelt immer in ihrem Auftrag. Offene Punkte: Fragen 5 bis 9.

<a id="tfx-8239069"></a>
## 7. Güte der Vector Search: `hnsw.ef_search`

Ein Befund aus dem Micro-Benchmark, der schon den heutigen Aufbau trifft:
Ein HNSW-Index liefert je Abfrage höchstens `hnsw.ef_search` Kandidaten.
Die Vorgabe von pgvector ist 40; taflux setzt den Wert nirgends. Die
Rangliste der Vector Search will 50 Treffer (`poolSize`,
`packages/retrieval/src/postgres-index.ts`, Zeile 354). Liegen die besten
Treffer einer Frage alle in einer Partition, kommen aus ihr höchstens 40:
gemessen Recall (Anteil der richtigen Treffer, die der Index findet) 0,80
über 50 Treffer. Mit `ef_search` 100 steigt er auf 0,99, die Zeit von 12 auf
13 ms (20 Partitions mit je 40 000 Abschnitten).

Wahrscheinlich betrifft das vor allem die Plätze 41 bis 50; eine Suche
liefert am Ende rund 10 Treffer. Den Recall über die 10 gelieferten Treffer
hat der Micro-Benchmark nicht gemessen.

Mit Partitions nach Leserkreis liegen die besten Treffer öfter in einer
Partition, die Grenze trifft also öfter. Sie ist aber keine Voraussetzung
für diesen Entwurf und wird als eigener Auftrag vorher behoben (Reihenfolge
in `roadmap-2026-12.md` im Projektordner).

<a id="tfx-03ad5c7"></a>
## 8. Nicht Teil dieses Entwurfs

- **`hnsw.ef_search`**: eigener Auftrag (Abschnitt 7).
- **Benannte Leserkreise** in der Oberfläche: nur, wenn der Zähler zeigt,
  dass Teilmengen viele Partitions erzeugen (Abschnitt 3).
- **Die anderen beiden Befunde aus ADR 0070** (die anderen Enden der Kanten
  in allen Partitions; Kante in ein anderes Bundle): hängen ebenfalls an
  der Zahl der Partitions und werden nach diesem Entscheid neu angesehen.

<a id="tfx-450e7a8"></a>
## 8.1 Ergänzend zu diesem Entwurf

- **Archivierte Bundles** aus der globalen Suche nehmen (Idee des Nutzers):
  macht die **Suche schlanker und die Treffer relevanter**. 
  Es verkleinert die Partition, ändert aber idR. nicht die Zahl der 
  (abgefragten) Partitions.

<a id="tfx-460e7d9"></a>
## 9. Prüfung im Bau

Der Micro-Benchmark hatte künstliche Vektoren und Texte. Bevor die
Aufteilung gilt:

- **Messung mit echten Vektoren:** Demo «Ingenieurbüro» mit dem echten
  Modell. Recall über 50 und über die 10 gelieferten Treffer, mit
  `ef_search` 40 und 100.
- **Die eine Abfrage mit Recall 0:** Im Micro-Benchmark fand eine einzelne
  Abfrage in Partitions mit 40 000 Abschnitten auch mit `ef_search` 200
  keinen richtigen Treffer. Vermutung: Die künstlichen Gruppen liegen weit
  auseinander, und der Graph des Index verbindet sie schlecht. Prüfen mit
  echten Vektoren; falls es dort auch vorkommt, den Index beim Bau dichter
  verknüpfen (`m`, `ef_construction`) oder für kleine Partitions den
  exakten Weg nehmen.
- **Variante b) gegen a)**: dieselben Zeiten belegen.
- **Zähler**: Zahl der Leserkreise und Höchstzahl der Partitions je Person
  im Bestand eines Kunden.

<a id="tfx-a72eecf"></a>
## 10. Fragen und Entscheide

Entschieden hat der Nutzer.

1. **Partitions nach Leserkreis statt nach Bundle?** Entschieden: ja.
2. **Schlüssel: die sortierte Liste `readers`, ohne Auflösung in
   Personen?** Entschieden: ja (Abschnitt 3).
3. **Bauweise a) oder b)?** Entschieden: b), eine neue Spalte
   `readers_key` (Abschnitt 4).
4. **Suche in einem Bundle.** Entschieden: kein exakter Weg. Auch in
   einem Bundle sucht die Vector Search (HNSW) zusammen mit der Full-Text
   Search (BM25). Gründe des Nutzers: Man sucht selten in genau einem
   Bundle; jedes Bundle behandelt einen anderen Teilaspekt; verwandte
   Abschnitte sind über Kanten verbunden; die Treffer zeigen dem Menschen
   die Wörter, mit denen er genauer suchen kann. Eine Lücke wird in Kauf
   genommen. Als Ausweg zeigt der Editor oben in der Trefferliste die
   Frage «Ist das, was du gesucht hast, in den Suchergebnissen nicht
   vorhanden?» mit dem Knopf «Detaillierter suchen». Der Knopf startet
   dieselbe Suche mit Iterative Scan (pgvector sucht weiter, bis genug
   Treffer aus dem Bundle beisammen sind). Die Frage erscheint nur, wenn
   (a) in einem einzigen Bundle gesucht wird und (b) die Vector Search
   Kandidaten aus anderen Bundles verworfen hat; sonst brächte der Knopf
   dieselbe Liste. Agenten bekommen weder Frage noch Knopf: Dafür bräuchte
   das Werkzeug ein neues Feld, und die Schemata der Werkzeuge sind eine
   sicherheitskritische Stelle. Verworfen: die exakte Suche für kleine
   Bundles (Abschnitt 5); eine Bedingung ohne Frage («weniger als 10 von
   50 Plätzen gefüllt»), weil nur der Mensch weiss, ob das Gesuchte fehlt.
5. **Wie eine Person in `readers` steht.** Entschieden: eine eigene
   Schreibweise `person:<Kennung>` mit der unveränderlichen Kennung aus
   dem IdP, nicht der E-Mail-Adresse (sie kann sich ändern, und eine neue
   Person mit derselben Adresse läse den Bereich). Die Prüfung, wer lesen
   darf, ist eine heikle Stelle; die Änderung an `personMayRead` wird vor
   dem Bau einzeln vorgelegt.
6. **Wann der persönliche Bereich entsteht.** Entschieden: erst auf Wunsch
   der Person («Mein Bereich» im Editor), nicht bei jeder Anmeldung; sonst
   entstehen viele leere Bundles.
7. **Wie er in der Oberfläche heisst.** Entschieden: «Mein Bereich», mit
   dem Hinweis, dass er nur für die Person sichtbar, aber nicht geschützt
   ist (wer das Repository klonen darf, kann ihn lesen); nicht «privat».
8. **Agenten im persönlichen Bereich.** Entschieden: Ein Agent im Auftrag
   der Person sieht ihren Bereich und nur ihren; das ergibt sich ohne
   eigene Regel.
9. **Wenn die Person geht.** Entschieden: Der Bereich bleibt in git; der
   Betreiber entscheidet. taflux zeigt ihm Bundles, deren einzige Leserin
   oder einziger Leser seit N Tagen nicht angemeldet war. N legt der
   Betreiber in den Einstellungen fest; Vorgabe 365 Tage. Ob jemand die
   Firma verlassen hat, kann taflux nicht wissen: Es erfährt von einer
   Person nur bei ihrer Anmeldung.
10. **Konzept.** Das Konzept sagt: «Das Bundle ist … zugleich Index-Raum»
    ([`taflux-konzept_verbessert.md`](../taflux-konzept_verbessert.md),
    Abschnitt «Bundles: Berechtigung, Zusammenhang und Vorrang»). Mit diesem
    Entwurf wäre der Leserkreis der Index-Raum. Entschieden: Die Änderung
    am Konzept wird mit dem ADR vorgelegt, nicht vorher.
