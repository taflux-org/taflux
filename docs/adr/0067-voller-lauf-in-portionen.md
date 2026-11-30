# ADR 0067 — Ein voller Lauf schreibt in Portionen: zuerst das Verzeichnis, dann jede Portion in die offene Transaktion jedes Raums

## Status

Accepted, 2026-11-30, vom Nutzer so entschieden (Stelle 3 der Skalierung,
Gespräch vom 2026-11-30, alle sechs Empfehlungen). Löst ab: aus
[ADR 0057](0057-raeume-und-verzeichnis-gleichzeitig-schreiben.md) Punkt 1
und Punkt 3 für den vollen Lauf. Ziel, vor der Messung festgelegt: Bei
100 000 Notizen braucht ein voller Lauf höchstens 1,5 GB Speicher (RSS, die
Worker eingerechnet), der Speicher wächst nicht mit der Zahl der Notizen,
und der Lauf dauert höchstens so lang wie vorher mit Workern (388 s).

## Context

Ein voller Lauf liest jede Notiz neu: nach «Index neu bauen», nach einer
geänderten Datei der Vertrauensräume oder unter `schema/` (ausser
Vokabular, Rollen und Einstellungen des Repositorys) und in eine neue,
leere Datenbank. Er hielt bis zum Schluss alles zugleich im Speicher: den
Text jeder Notiz, was die Worker für jede Notiz ausgerechnet hatten
(ADR 0056), je Raum die Zeilen aller Notizen und die Vektoren aller
Abschnitte. Über 25 000 Notizen schrieben die Räume nacheinander
(ADR 0057), doch Texte und Ergebnisse der Worker blieben bis zum Ende.

Gemessen am 2026-11-30 (Wegwerf-Werkzeug unter vitest, 100 077 Notizen in
100 Bundles, 400 000 Abschnitte je Raum, zwei Räume, Vektoren aus dem
Cache):

| | ohne Worker | mit Workern (wie im Betrieb) |
|---|---|---|
| Dauer | 664 s | 388 s |
| Speicher, Spitze | 5,1 GB RSS, 4,8 GB Heap | 5,6 GB RSS, 5,7 GB Heap |

Mit Workern gingen etwa zwei Drittel der Zeit ins Schreiben der
Datenbanken: Zeilen in `docs` 128 s (beide Räume), Kanten 88 s, ein
überflüssiges `DELETE FROM docs WHERE file = ANY(…)` 34 s (die Tabelle war
direkt davor geleert worden), Verzeichnis 30 s, Kanten-Cache 26 s, Worker
27 s. Nach den Workern lag der Heap bei 2,8 GB, mit den Zeilen und
Vektoren eines Raums bei 4,9 GB.

Das `Dockerfile` setzt keine Speichergrenze für Node; Node 22 nimmt dann
von sich aus eine, meist um 4 GB (nicht geprüft). Ein voller Lauf scheiterte
im Betrieb also vermutlich schon bei 100 000 Notizen am Speicher, und bei
einer geänderten Datei der Vertrauensräume wieder bei jedem Versuch.
Hochgerechnet auf 1 000 000 Notizen (linear, nicht gemessen) wären es um
50 GB.

### Out of Scope

- Die Dauer des vollen Laufs über das überflüssige `DELETE` hinaus (siehe
  Punkt 6).
- Ein kleiner Lauf, der viele Notizen liest (eine geänderte
  `.taflux.yaml`, «Neu einlesen»): für ihn gilt weiter die Grenze von
  25 000 Notizen aus ADR 0057.
- Die Konsistenzprüfung über alle Notizen (`checkConsistency`): Sie rechnet
  weiter alles auf einmal. Kein Takt und kein Werkzeug ruft sie mehr auf
  (ADR 0064); die Tests vergleichen mit ihr, ob ein Lauf richtig schreibt.

## Decision

1. **Zuerst das Verzeichnis.** Braucht ein Raum einen vollen Lauf, bringt
   der Indexdienst zuerst das Abschnittsverzeichnis auf den Commit und
   committet es; ist es selbst voll zu lesen, ebenfalls in Portionen in
   einer Transaktion. Erst dann beginnen die Räume.
2. **Jede Portion einmal für alle Räume.** Der Lauf liest eine Portion von
   Notizen aus git, die Worker rechnen sie für alle Räume aus, jeder Raum
   bildet seine Zeilen, und alle Räume schreiben die Portion zur selben
   Zeit in ihre offene Transaktion (`PostgresVecIndex.beginFullWrite`,
   `add`). Danach gibt der Lauf die Portion frei (Texte, Ergebnisse der
   Worker, Zeilen). Am Schluss schreibt jeder Raum Metadaten-Kopie und
   Zählung der Begriffe und committet (`finish`). Bis dahin sieht, wer
   sucht, den alten Stand, wie vorher.
3. **Die Ziele der Kanten aus dem Verzeichnis**, wie im kleinen Lauf
   (ADR 0059): je Portion nur die Ziele, die ihre Kanten nennen. Vorher las
   ein voller Lauf dafür zuerst jede Notiz (`sectionLocator`). Jede Notiz
   wird so zweimal aus git gelesen und ausgerechnet, einmal für das
   Verzeichnis und einmal für die Räume.
4. **Portionen von 2 000 Notizen** (`FULL_PASS_PORTION`), als feste Zahl im
   Code, ohne Einstellung in `.env`. Tests setzen sie kleiner
   (`portionNotes`).
5. **Scheitert das Verzeichnis, beginnt der volle Lauf nicht.** Der Lauf
   bricht ab; die Räume bleiben auf dem alten Stand, der nächste Lauf
   versucht es wieder. Lehnt die Datenbank des Verzeichnisses einen
   Schreibvorgang ab (`DirectoryWriteError`), schreibt er die
   Betriebsmeldung `ops_full_pass_stopped` (ADR 0065). Kann schon git
   nicht gelesen werden, gibt es nur die Zeile im Betriebsprotokoll: Dann
   ist nicht das Verzeichnis gescheitert, und der Ordner des Repositorys
   ist vielleicht gerade am Verschwinden (gefunden 2026-11-30: Ein Test
   löschte sein Repository, während ein Lauf darin arbeitete, und die
   Meldung wurde mitten ins Löschen geschrieben). Es gibt keinen zweiten Weg, der alles im Speicher
   hält. Scheitert ein Raum beim Schreiben, rollt er zurück und hält die
   anderen nicht auf (wie ADR 0057, Punkt 2); scheitert das Lesen oder
   Rechnen, rollen alle Räume zurück.
6. **Das überflüssige `DELETE` fällt weg**: Nach dem Leeren der Tabellen
   löscht ein voller Lauf nichts mehr je Datei, auch nicht im
   Verzeichnis. Die Indexe der Suche (Vektorindex HNSW, Wortsuche) bleiben
   bei einem vollen Lauf in eine gefüllte Datenbank stehen und werden Zeile
   für Zeile nachgeführt, wie vorher (ADR 0058). Bewusst: Sie zu entfernen
   sperrt die Tabelle, und jede Suche wartet bis zum Commit; in eine zweite
   Tabelle zu schreiben und am Schluss zu tauschen, ist nahe am
   Blue-Green-Muster, das der Nutzer ausgeschlossen hat. Für einen seltenen
   Vorgang lohnt sich keins von beiden.

## Considered Options

- **Alle Kennungen zuerst sammeln** (ein Lesedurchgang nur für die
  Kennungen, dann die Portionen): verworfen. Die Liste wächst mit der Zahl
  der Abschnitte, bei 1 000 000 Notizen geschätzt einige hundert MB.
- **Die Kanten aller Notizen bis zum Schluss halten** und am Ende
  auflösen: verworfen, wächst ebenso.
- **Node mehr Speicher geben** (`--max-old-space-size`): verworfen. Es
  verschiebt die Grenze nur, bei 1 000 000 Notizen um 50 GB.
- **Bei einem gescheiterten Verzeichnis alles im Speicher rechnen wie
  vorher**: verworfen (Punkt 5); ein zweiter Weg, der selten läuft, ist
  ungeprüft, wenn er gebraucht wird.

## Consequences

- Was mit der Zahl der Notizen wächst, ist nur noch die Liste der Pfade
  mit ihren Blob-IDs und die Schlüssel des Kanten-Caches (je Notiz
  einige hundert Byte), nicht mehr Texte, Ergebnisse, Zeilen und Vektoren.
- Jede Notiz wird zweimal aus git gelesen und ausgerechnet: bei 100 000
  Notizen geschätzt etwa 36 s mehr (git 9 s, Worker 27 s); das
  wegfallende `DELETE` spart etwa 34 s.
- Die Transaktion jedes Raums bleibt den ganzen Lauf offen (bei 100 000
  Notizen einige Minuten, bei 1 000 000 geschätzt eine Stunde oder mehr).
  Lesen ist davon nicht betroffen; das Aufräumen alter Zeilen in
  PostgreSQL (VACUUM) wartet so lange.
- Der Kanten-Cache wird je Portion geschrieben, vor dem Commit der Räume.
  Ein Eintrag folgt allein aus seinem Schlüssel (Blob, Pfad, Kontext);
  er stimmt also, auch wenn die Transaktion zurückrollt.
- Hängt ein voller Lauf vom Verzeichnis ab, scheitert er mit ihm. Bisher
  schrieben die Räume weiter, wenn das Verzeichnis scheiterte; für den
  kleinen Lauf bleibt das so.
- Gemessen nach dem Bau am 2026-11-30 (dasselbe Wegwerf-Werkzeug, mit
  Workern, 100 077 Notizen, zwei Räume):

  | | vorher | nachher |
  |---|---|---|
  | Dauer | 388 s | 269 s |
  | Speicher, Spitze RSS | 5,6 GB | 1,7 GB |
  | Speicher, Spitze Heap | 5,7 GB | 0,8 GB |

  Die Spitze liegt 0,2 GB über dem Ziel von 1,5 GB; der Nutzer nimmt sie
  an. Der grössere Teil ist ausserhalb des Heaps (RSS 1,7 GB, Heap 0,8 GB),
  vor allem die Worker, die fest etwa 600 MB kosten (ADR 0057). Ob der
  Speicher wirklich nicht mehr mit der Zahl der Notizen wächst, zeigt
  erst ein zweiter Bestand anderer Grösse (nicht gemessen). Die Zeit geht
  jetzt vor allem in `INSERT INTO docs` (128 s, beide Räume), `INSERT INTO
  edges` (90 s), das Verzeichnis (69 s) und die Worker (58 s; zweimal
  gerechnet, wie erwartet etwa doppelt so lang wie vorher).

## References

- Entwurf: [`graveyard/entwurf/voller-lauf-in-portionen.md`](../graveyard/entwurf/voller-lauf-in-portionen.md)
- `packages/mcp-server/src/indexer/indexer.ts`: `passTaken`,
  `fullPassInPortions`, `catalogPass`, `termCounter`, `FULL_PASS_PORTION`;
  `git-tree-fs.ts` (`forget`)
- `packages/retrieval/src/postgres-index.ts` (`beginFullWrite`,
  `FullWrite`), `catalog.ts` (`beginFullWrite`, `CatalogFullWrite`)
- Tests: `packages/mcp-server/test/full-pass-portions.test.ts`,
  `parallel-writes.test.ts`; `packages/retrieval/test/full-write.test.ts`
- Sammlung von Vorlagen (u. a. Nygard, MADR mit «Considered Options»):
  <https://adr.github.io/adr-templates/>
