# Entwurf: Datenbank, Leserkreise und Skalierung über 5 Jahre

Stand 2026-11-14 (zuerst 2026-11-11). Diskutiert mit dem Nutzer am
2026-11-09 und 2026-11-11; **alle Entscheidungen in §10 sind bestätigt**,
mit zwei am 2026-11-14 entschiedenen Änderungen: Datenbank je
Vertrauensraum statt Schema (§7/§10.6) und **ein Indexdienst, Endpunkte
nur lesend (§7a)**. Gebaut ist seit 2026-11-14 der Zwischenschritt §10a;
der Rest nicht. **Vorbedingung vor allem anderen:** das gleichzeitige
Schreiben absichern (`docs/uebergabe/2026-11-09-schreiben-und-last.md` §3.1;
vom Nutzer am 2026-11-14 als Erstes beauftragt).
Zusammenhang: `docs/uebergabe/2026-11-09-schreiben-und-last.md` (Lasttest,
gleichzeitiges Schreiben).

## 1. Annahmen und Hochrechnung

100 Personen, je Arbeitstag im Mittel 10 Änderungen oder neue Dateien und 30
Bestätigungen, 250 Arbeitstage im Jahr, 5 Jahre.

| Grösse | Rechnung | nach 5 Jahren |
|---|---|---|
| Commits | 100 × 40 × 250 × 5 (jedes Schreiben und jede Bestätigung ist ein Commit) | ca. 5 Mio. (4 000 pro Tag) |
| Dateien | angenommen 2 der 10 Änderungen sind neue Dateien | ca. 250 000 |
| Abschnitte | ca. 6 je Datei | ca. 1,5 Mio. |
| Bestätigungen | 30 × 100 × 1 250 | ca. 3,75 Mio. Einträge |

## 2. Messungen (git 2.43, 2 Kerne, künstliche Daten)

Alle Messungen auf Wegwerf-Repos im taflux-Format bzw. mit Markdown-Dateien,
mit der Befehlsfolge des Servers (`git add -- p`, `git status --porcelain --
p`, `git commit -- p`, `src/git-adapter.ts`). Absolute Zahlen gelten für
diese Maschine; aussagekräftig sind die Verhältnisse.

**Lange Geschichte (20 000 Dateien, 200 000 Commits, 80 % auf 20 % der
Dateien, ¾ Bestätigungen, ¼ Textänderungen):**

| | vorher | nach 200 000 Commits |
|---|---|---|
| ein Schreibvorgang | 142 ms | 126 ms |
| `git show <alter Stand>:<datei>` (so holt taflux die ersetzte Fassung) | – | 1 ms |
| Grösse nach `git gc` | 20 MB | 133 MB → ca. 0,6 KB je Commit |
| `git gc --aggressive` | – | 4 min |

Hochgerechnet: 5 Mio. Commits ≈ 3–5 GB Repo. taflux liest die Geschichte nie
durch (`git-adapter.ts` kennt nur `add`, `status`, `commit`, `rev-parse`,
`show`); die Zahl der Commits verlangsamt das Schreiben nicht.

**`git log -- <datei>`** hängt von der Zahl **aller** Commits ab (git prüft
jeden Commit), nicht von den Änderungen der Datei. 200 001 Commits, 20 000
Dateien, Datei mit 53 Änderungen:

| Zustand | Dauer |
|---|---|
| ohne Commit-Graph | 1,9 s |
| mit Commit-Graph (schreibt `git gc` standardmässig) | 1,3 s |
| mit Commit-Graph und Pfad-Filtern (`git commit-graph write --changed-paths`) | 0,4 s |

Linear hochgerechnet auf 5 Mio. Commits **in einem Repo**: ca. 30–45 s ohne,
ca. 10 s mit Pfad-Filtern (nicht gemessen). Mit einem Repo pro Bundle
entsprechend weniger. Betrifft nur Menschen, die von Hand in die Geschichte
schauen; taflux ruft `git log` nicht auf.

**Zahl der Dateien im Arbeitsbaum:**

| Dateien | ein Schreibvorgang heute | mit `feature.manyFiles` | ohne Dateiliste (§4) |
|---|---|---|---|
| 1 000 | 83 ms | – | – |
| 20 000 | 142 ms | – | – |
| 100 000 | 380–408 ms | 305 ms | 41 ms |
| 250 000 (hochgerechnet) | ca. 0,9 s | ca. 0,7 s | – |

Grund: git liest und schreibt bei jedem Commit seine ganze Dateiliste
(`.git/index`).

## 3. Die Engpässe (in der Reihenfolge der Dringlichkeit)

1. **Gleichzeitiges Schreiben** ist nicht abgesichert (Datenverlust; Lasttest
   2026-11-09). Stand 2026-11-11 «wird vom Nutzer gerade behoben»; im Code
   war am 2026-11-14 keine Absicherung zu finden (keine Sperre, keine
   Warteschlange in `git-adapter.ts`/`tool-registry.ts`) — Stand vor dem
   Bau von §11 Schritt 2 klären, denn der Merker aus §5 setzt verlässliche
   Commits voraus.
2. **Vollständige Durchläufe:** Viele Werkzeuge lesen und zerlegen bei jedem
   Aufruf den ganzen Bestand (`listFiles(".")` in 12 Abläufen unter
   `mcp-server/src/operations/`, auch das Umschreiben von Verweisen beim
   Verschieben). Lasttest: `list_notes` 0,5 s bei 300 Notizen → bei 250 000
   Notizen Minuten pro Aufruf. Lösung §5.
3. **Suchindex beim Start neu gebaut** (seit §10a wahlweise in Postgres,
   aber weiterhin voller Neuaufbau je Start): 1,5 Mio. Abschnitte neu
   einbetten dauert ohne GPU Stunden, bei jedem Neustart. Lösung §5–6.
4. **Wachsende Dateiköpfe:** `verified` darf heute nur wachsen (`gate.ts`
   ab Zeile 669); 3,75 Mio. Bestätigungen × ca. 100 Bytes ≈ 370 MB Köpfe im
   Arbeitsbaum, bei viel bestätigten Abschnitten Hunderte Zeilen. Lösung §7.
5. **Ein Repo, ein Schreiber für die ganze Firma.** Lösung §8 (Repo pro
   Bundle).
6. **git-Wartung:** ca. 25 000 neue Objekte pro Tag; automatisches `gc`
   springt mehrmals täglich mitten im Betrieb an. Lösung §8.

## 4. Commits ohne Dateiliste — vorerst nicht bauen

**Heute** (`GitAdapter.commit`, `src/git-adapter.ts` ab Zeile 40):
`git add -- <pfade>`, `git status --porcelain -- <pfade>`,
`git commit -- <pfade>`, alles über `.git/index`.

**Alternative:** Objekte direkt anlegen:
1. geänderte Datei speichern: `git hash-object -w <datei>`;
2. für jeden Ordner auf dem Pfad die Ordnerliste neu bilden (alte nehmen,
   einen Eintrag ersetzen bzw. bei Löschung entfernen; mehrere Pfade im
   selben Ordner gemeinsam): `git ls-tree` + `git mktree`, bis zur Wurzel;
3. Commit: `git commit-tree <wurzel> -p <alter HEAD> -m …` (Autor über
   `-c user.name/-c user.email` wie heute);
4. Branch setzen, nur wenn er noch auf dem alten Stand steht:
   `git update-ref refs/heads/<branch> <neu> <alt>` (scheitert sauber, wenn
   ein anderer Prozess dazwischen committet hat).

«Nichts zu committen» = neue Wurzel gleich alter Wurzel. Aufwand hängt von
der Pfadtiefe ab, nicht von der Zahl der Dateien (gemessen 41 ms statt
380 ms bei 100 000 Dateien, mit 11 Aufrufen aus der Shell).

**Nachvollziehbarkeit bleibt vollständig:** Es entstehen dieselben Commits
wie mit `git commit` — einer je Schreibvorgang, mit Vorgänger, Autor,
Meldung und ganzem Baum. Nichts wird zusammengefasst oder umgeschrieben.
Eine entfernte Datei fehlt nur im neuen Baum (wie bei `git rm`); `git log
--diff-filter=D`, `git show <commit>:<pfad>`, `git log -S <text>` gehen
unverändert. Nur `.git/index` (lokale Arbeitsliste, nicht Geschichte) wird
nicht nachgeführt; `git status` im Server-Repo zeigt dann committete Dateien
als geändert (`MM`). Nachts in der Wartung `git reset -q` (gemessen 0,2 s bei
100 000 Dateien). git-Hooks laufen auf diesem Weg nicht (taflux nutzt keine).

**Wann bauen:** erst wenn ein Bundle-Repo nachweislich zu gross wird (etwa
über 50 000 Dateien). Mit einem Repo pro Bundle ist das voraussichtlich
lange nicht nötig; Verständlichkeit und geringe Komplexität gehen vor.

**Womit:** bei den git-Grundbefehlen über die Kommandozeile bleiben (keine
neue Abhängigkeit, dasselbe git wie überall, `update-ref` mit erwartetem
altem Stand). Falls im Prozess nötig: `isomorphic-git` (reines JavaScript,
gepflegt, schreibt Inhalte, Ordnerlisten und Commits ohne Index); vorher
prüfen, ob es einen Branch nur bei erwartetem altem Stand setzt und wie
schnell es in GB-grossen Pack-Dateien liest. Nicht: `nodegit` (nicht mehr
gepflegt, keine Builds für aktuelle Node-Versionen); native libgit2-
Anbindungen wie `es-git` sind jung und wenig verbreitet.

**Hinweis Datenlecks:** Aus git verschwindet nie etwas. Ein committetes
Geheimnis steckt dauerhaft in Geschichte und jedem Klon; entfernen nur durch
bewusstes Umschreiben (`git filter-repo`). Das Audit-Log
(`.taflux/audit/*.jsonl`) liegt nicht in git; Aufbewahrung getrennt regeln.

<a id="tfx-cb7c4e2"></a>
## 5. Datenbank als Ableitung aus git

> *Stand 2026-11-22:* SQLite ist seit 2026-11-20 entfernt; es gibt nur
> PostgreSQL, und nur der Indexdienst schreibt. Was hier als Plan steht,
> ist gebaut und entschieden in ADR 0025 (Marker, Abgleich mit git,
> Formatnummer, Neu-Aufbau) und ADR 0028 (kleiner Lauf, ganzes
> Neu-Einlesen, viele Zeilen je Anweisung).

- **Postgres mit pgvector** (mehrere Server-Prozesse, Repo pro Bundle).
  SQLite nur, wenn genau ein Prozess je Datenbank schreibt.
- **Die Datenbank ist nie die Wahrheit.** Sie ist aus den git-Repos jederzeit
  neu aufbaubar (verwerfen und neu einlesen).
- **Nur Geändertes einlesen:** je Repo der Merker «eingelesen bis Commit X»
  (in der Datenbank). Beim Start und nach jedem Commit
  `git diff --name-status <X>..HEAD` — `--name-status`, nicht `--name-only`,
  weil eine gelöschte Datei ihre Abschnitte aus der Datenbank nehmen muss.
  Nur diese Dateien neu zerlegen; Aufwand richtet sich nach den Änderungen,
  nicht nach der Bestandsgrösse. Eingelesen wird der committete Stand.
  *Umsetzungsnotiz:* `git-adapter.ts` kennt heute nur
  `add`/`status`/`commit`/`rev-parse`/`show`; `diff` kommt als sechste,
  rein lesende Fähigkeit dazu.
- **Neu einlesen auf Knopfdruck** (Ergänzung des Nutzers): Knopf «Neu
  einlesen» am Bundle und am Ordner im Editor. Zerlegt alle Dateien im
  Bereich neu, unabhängig vom Merker; Vektoren nur dort neu, wo sich der
  Hash der Modelleingabe geändert hat (§6). Getrennt davon «Vektoren neu
  berechnen» (Modellwechsel, teuer, mit Rückfrage). Beides nur Menschen,
  beides ins Audit-Log; das Werkzeug `rebuild_index` dafür erweitern.
- **Zeitabhängiges nicht speichern** (etwa «Prüfung fällig»): bei der
  Abfrage aus den gespeicherten Angaben berechnen.
- Die 12 Abläufe mit vollständigen Durchläufen lesen danach aus der
  Datenbank bzw. einem daraus gespeisten Zwischenspeicher.

## 6. Vektoren zwischenspeichern

- **Schlüssel:** Hash genau des Textes, der ans Embedding-Modell geht (Titel
  und Text so aufbereitet, wie übergeben), plus Modellname plus Version der
  Aufbereitung. **Nicht** der Bestätigungs-Hash (`anchorHash`): der sagt
  «gleicher Inhalt für einen Menschen», nicht «gleiche Eingabe für das
  Modell».
- **Eigene Tabelle** `embeddings(input_hash, model, prep_version, vector)`,
  getrennt von den Abschnitten; Abschnitte verweisen auf `input_hash`.
  **Ort (Folge aus «Datenbank je Raum», §7):** nur in der geschlossensten
  Datenbank, beim Einleser — eine Cache-Tabelle je Raum-DB hielte dieselben
  Vektoren doppelt. Die Raum-DBs tragen Vektoren als Daten ihrer
  Abschnitte, nicht als Cache. Der Zwischenspeicher gehört dem Indexdienst (§7a, entschieden).
  Gleicher Text → ein Vektor (Verschieben, Kopie, Ablösung mit übernommenem
  Text). Die Tabelle überlebt das Verwerfen der übrigen Datenbank: Nach einer
  Schemaänderung kostet der Neuaufbau nur das Einlesen.
- Grösse: 1,5 Mio. × 768 Zahlen ≈ 4,6 GB, mit `halfvec` ≈ 2,3 GB.

## 7. Leserkreise und Vertrauensräume in der Datenbank

Zwei verschiedene Grenzen:
- **Leserkreis** (Person): `readers` im Bundle-Manifest, Gruppen aus
  `schema/roles.md`. Eine Person kann vielen Gruppen angehören (Beispiel
  19).
- **Vertrauensraum** (Modell, Abfluss): Obergrenze der Klassifizierung,
  nur Bestätigtes (`schema/trust-spaces.md`, `spaceAdmits` in
  `knowledge-store/src/trust-spaces.ts`). Wenige (2–3); jeder Endpunkt läuft
  in genau einem.

Eine Suche muss beides erfüllen.

**Suche für eine Person mit 19 Gruppen:**
1. Person → Gruppen → lesbare Bundles (bis 2026-11-18 samt `includes`,
   ADR 0017) → Liste von
   Bundle-IDs (Beispiel ca. 30; je Person zwischenspeicherbar).
2. FTS und pgvector nur über diese Bundles und nur über Abschnitte, die der
   Vertrauensraum des Endpunkts zulässt.
3. Trefferlisten über die Ränge zusammenführen (wie heute `rrf.ts`).

**Aufbau:** eine Abschnitts-Tabelle, **aufgeteilt nach Bundle** (Postgres
List-Partitionierung, eine Teiltabelle je Bundle), jede mit eigenem
HNSW-Vektorindex und eigenem GIN-Volltextindex. Eine Abfrage mit
`bundle_id = ANY($1)` berührt nur die erlaubten Teiltabellen; jede liefert
ihre nächsten Treffer, Postgres führt sie zusammen. Damit entfällt das
Nachfiltern hinter dem HNSW-Index (bei dem zu wenige Treffer übrig bleiben
können, wenn eine Person nur einen kleinen Teil sieht; Notbehelf wäre
`hnsw.iterative_scan` ab pgvector 0.8). Eine Abfrage, gleich ob 1 oder 19
Gruppen. Passt zum Repo pro Bundle: ein Repo, eine Teiltabelle, ein Merker.

**Schranken (entschieden; Raum-Trennung geändert 2026-11-14):**
- **Vertrauensräume physisch getrennt, eine DATENBANK je Raum mit eigenen
  Zugangsdaten** (entschieden 2026-11-14, so auch gebaut in §10a; bis dahin
  stand hier «ein Schema je Raum»). Die Datenbank `taflux_cloud` enthält
  nur, was `spaceAdmits` zulässt; die geschlossene alles. Ein Fehler in
  einer Abfrage kann nichts herausgeben, was nicht drin ist — und ein
  Endpunkt ohne Zugangsdaten der anderen DB erreicht sie gar nicht erst:
  die Grenze liegt auf der Verbindungsebene, nicht am `search_path`.
  Grund unverändert: wenige Räume, grösster Schaden. Preis: Migrationen
  laufen je Raum (2–3-mal) — bei wenigen Räumen billig.
- **Leserkreise: Filter über die Bundle-Aufteilung plus Row-Level Security
  als zweite Schranke.** RLS-Regel auf `bundle_id`, `FORCE ROW LEVEL
  SECURITY` (sonst umgeht der Tabellenbesitzer sie), Server verbindet sich
  mit einer Rolle ohne Besitzrechte und ohne `BYPASSRLS`, setzt die erlaubten
  Bundles **pro Transaktion** mit `SET LOCAL` (sonst gerät bei geteilten
  Verbindungen die Person in die falsche Anfrage). RLS schützt vor
  fehlerhaften Abfragen, nicht davor, dass das Programm die falsche Person
  setzt — die Zuordnung Person → Bundles ist darum selbst zu testen.

| | eigene Datenbanken | Row-Level Security |
|---|---|---|
| Schutz | physisch getrennt, Grenze auf Verbindungsebene | Postgres filtert jede Abfrage |
| Kosten | Daten doppelt; Migration N-mal; keine raumübergreifende Abfrage (hier nie nötig) | eine Kopie, eine Abfrage |
| Schwachstellen | falsche Zugangsdaten-Vergabe | Besitzer umgeht ohne `FORCE`; Kontext pro Transaktion setzen; schützt nicht vor falschem Kontext |
| hier für | Vertrauensräume | Leserkreise |

*Umsetzungsnotizen zu RLS und Schnittstelle:* `SET LOCAL` wirkt nur in
einer Transaktion — mit node-postgres heisst das: jede Leserkreis-Abfrage
läuft in `BEGIN … COMMIT` mit vorangestelltem `SET LOCAL`. Und der
`IndexPort` bekommt die erlaubten Bundle-IDs als Parameter; Person →
Gruppen → Bundles löst der Server auf, die Retrieval-Schicht bleibt
personen-unwissend (gleiches Muster wie das `admits`-Prädikat von
`countWithheld`). *Gebaut 2026-11-16* als Pflichtangabe
`QueryOptions.bundles` (`graveyard/entwurf-meilenstein-5-v1.md` §7); vorher stand in
`sqlite-index.ts` nur ein Platzhalter (`bundleFilter = "1=1"`). RLS ist
noch nicht gebaut.

**Leak-Tests gegen die Datenbank** (zusätzlich zu `pnpm test:leak`): mit der
Server-Rolle verbinden, Person setzen, ungefiltert `SELECT` → nur Erlaubtes;
ohne gesetzte Person → nichts; Schema `cloud` enthält nichts über der
Obergrenze und nichts Unbestätigtes.

## 7a. Ein Indexdienst statt vieler Selbstversorger — ENTSCHIEDEN 2026-11-14

Zwei getrennte Vorgänge, die man auseinanderhalten muss: **Gelesen** werden
die Wissensdateien (Markdown im Bundle, die Quelle der Wahrheit);
**geschrieben** wird der Suchindex (die Raum-Datenbanken, jederzeit
wegwerfbar und neu füllbar). Das Speichern einer Notiz selbst — Commit in
git — bleibt davon unberührt.

**Heute** macht jeder Dienst beides selbst: Beim Start liest er alle
Wissensdateien und füllt damit seine eigene Datenbank. Der Editor-Dienst
und der lokale Agent tun dabei dieselbe Arbeit doppelt (gleiche Dateien,
gleiche geschlossene Datenbank; im Zwischenschritt §10a nur durch ein
Advisory-Lock vor dem Durcheinander geschützt). Und der Cloud-Dienst liest
**alle** Dateien, auch die geheimen, um dann nur das Erlaubte in seine
Datenbank zu stellen. Das geht, solange alle dieselbe Platte sehen —
spätestens mit Repo pro Bundle und echten Leserechten (§8, M5) soll der
Cloud-Dienst die geheimen Dateien aber gar nicht mehr haben, und dann kann
er seinen Index nicht mehr selbst bauen.

**Entschieden (2026-11-14): ein Indexdienst.** Ein einziger Dienst, der im
geschlossensten Bereich läuft:

1. Nach jedem Commit (und bei seinem Start) liest er nur die geänderten
   Wissensdateien, zerlegt sie und rechnet die Vektoren (§5, §6).
2. Dann füllt er **jede** Raum-Datenbank mit dem, was ihr Raum sehen darf —
   dieselbe Regel, nach der heute jeder Raum-Index gebaut wird.
3. Editor, lokaler Agent und Cloud-Agent **suchen nur noch**: Sie fragen
   ihre eigene Datenbank ab und schreiben nie hinein. Ihre Zugangsdaten
   erlauben nur Lesen, und nur die eigene Datenbank.

Damit entfällt die doppelte Startarbeit, niemand schreibt dem anderen
dazwischen, der Cloud-Dienst braucht die geheimen Dateien nie, und die
Richtung stimmt (todo.md B.3): Geschrieben wird vom geschlossenen Bereich
nach aussen, nie umgekehrt. Der Embedding-Zwischenspeicher (§6) und die
Merker «eingelesen bis Commit X» (§5) gehören dann diesem einen Dienst.

**Preis:** ein weiterer Dienst im Compose; der Editor-Knopf «Neu einlesen»
stösst künftig den Indexdienst an, statt selbst zu schreiben; klemmt der
Indexdienst, ist die Suche vorübergehend veraltet (nicht falsch — gelesen
wird weiter). Die Alternative — je Datenbank ein benannter Schreiber statt
eines zentralen Dienstes — spart den Container, lässt aber das
Cloud-Problem oben ungelöst.

## 8. Repo pro Bundle und git-Wartung

- **Ein Repo pro Bundle** (entschieden): kleinere Arbeitsbäume (250 000
  Dateien auf 20 Bundles ≈ 12 500 je Repo, ein Commit dort ca. 120–140 ms),
  parallele Schreiber je Bundle, kürzere Geschichte je Repo. Verweise über
  Bundles laufen schon heute über die Bundle-ID.
- **Folge: Verschieben über Repos.** Heute ist Verschieben samt Umschreiben
  der Verweise ein Commit. Über Repos geht das nicht atomar. Entwurf:
  1. Absicht festhalten (Vorgangsdatei mit allen geplanten Schritten, im
     Datenbank- oder Zielrepo, mit eindeutiger Kennung);
  2. Ziel anlegen (Commit im Zielrepo);
  3. Verweise in den verweisenden Repos umschreiben (je Repo ein Commit, mit
     der Kennung in der Meldung);
  4. Quelle entfernen (Commit im Quellrepo);
  5. Vorgang abschliessen.
  Scheitert ein Schritt: beim nächsten Start bzw. auf Knopfdruck an der
  festgehaltenen Stelle **fortsetzen** (alle Schritte sind so gebaut, dass
  eine Wiederholung nichts doppelt tut). Zurückrollen nur für Schritt 2,
  wenn 3 nicht begonnen hat. Solange ein Vorgang offen ist, zeigt der Editor
  ihn an; die Quelle ist so lange nur lesbar. Detailentwurf vor dem Bau.
- **Wartung:** im Server-Repo `gc.auto 0`; nachts `git maintenance run
  --task=commit-graph --task=loose-objects --task=incremental-repack`
  (bzw. `git maintenance` mit Strategie `incremental`); Commit-Graph mit
  Pfad-Filtern (`--changed-paths`) für schnelle Suche in der Geschichte;
  falls §4 gebaut ist, `git reset -q` für die Dateiliste. Backups: seit
  2026-11-14 gebaut (§10a; pgBackRest + restic, verschlüsselt, Dateisystem
  oder S3); 3–5 GB je Gesamtbestand bleiben dafür unproblematisch.

## 9. Dateiköpfe begrenzen

Regel (entschieden): im Dateikopf je Abschnitt bleiben
- von den Einträgen der Menschen (`human:`): der **jüngste jeder Person**,
  die **jüngsten 5** und der **älteste**;
- von den maschinellen Einträgen (`process:`): nur der **jüngste**.

Begründung: Bestätigt ist ein Abschnitt, wenn ein Mensch genau den aktuellen
Text nach dem letzten Wiedereröffnen bestätigt hat (`derive.ts`); der jüngste
Eintrag jeder Person deckt das ab. Die vollständige Liste steht in der
git-Geschichte.

- **Obergrenze:** Personen + 6 je Abschnitt. Zuerst ohne zeitliche Grenze;
  messen. Falls zu viel: «jüngster pro Person» auf Personen der letzten zwei
  Jahre beschränken.
- **Seltener Verlust:** Wird ein Text auf eine ältere Fassung
  zurückgesetzt, kann deren frühere Bestätigung schon entfernt sein → neu
  prüfen. Gewollt.
- **Prüfung vor dem Commit:** statt «`verified` darf nur wachsen» (`gate.ts`
  ab Zeile 669) neu «das Ergebnis ist genau die verdichtete Liste aus
  bisher plus neuen Einträgen». Die Regel ist eindeutig, die Prüfung kann sie
  exakt nachrechnen (wie E7). Entfernt wird nur nach dieser Regel; entfernte
  Einträge bleiben in der git-Geschichte nachlesbar.
- **Notizkopf:** Das OKF-Feld `verified` der Notiz (`oldestPerActor`,
  `derive.ts` Zeile 350) zeigt je Person den ältesten Eintrag zum aktuellen
  Text; nach dem Verdichten kann dieses Datum nach vorne rutschen.
- **Bestehende Dateien:** beim nächsten Schreiben des Abschnitts verdichten,
  oder einmalig in einem Wartungs-Commit je Repo.
- Formatänderung: [`entwurf/okf-nativ.md`](okf-nativ.md) nachführen.

## 10. Entscheidungen (bestätigt 2026-11-11)

1. Git bleibt Speicher; Zahl der Commits ist kein Problem.
2. Repo pro Bundle; Verschieben über Repos nach §8 (Detailentwurf vor Bau).
3. Commits ohne Dateiliste erst bei sehr grossen Bundle-Repos; dann über die
   git-Kommandozeile, `isomorphic-git` nur nach Prüfung.
4. Postgres + pgvector als Ableitung aus git; nur Geändertes einlesen; Knopf
   «Neu einlesen» je Bundle/Ordner; «Vektoren neu berechnen» getrennt.
5. Vektor-Zwischenspeicher über den Hash der Modelleingabe + Modell +
   Aufbereitungsversion, nicht über den Bestätigungs-Hash.
6. Abschnitts-Tabelle nach Bundle aufgeteilt; Vertrauensräume als eigene
   **Datenbanken** (geändert 2026-11-14, vorher «Schemas» — siehe §7);
   Leserkreise per Filter plus RLS (`FORCE`, `SET LOCAL`, Rolle ohne
   Besitzrechte); Leak-Tests gegen die Datenbank.
7. Dateiköpfe nach §9 begrenzen; maschinelle Einträge nur der jüngste.
8. git-Wartung nach §8.
9. **Ein Indexdienst** im geschlossensten Bereich schreibt alle
   Raum-Datenbanken; die Endpunkte haben reine Leserollen auf ihre eigene
   (§7a; entschieden 2026-11-14).

## 10a. Zwischenschritt gebaut (2026-11-14)

Auf Wunsch des Nutzers ist ein **umschaltbarer Postgres-Unterbau** gebaut,
als Schritt **vor** §5–§7, nicht als deren Umsetzung:

- `PostgresVecIndex` (`retrieval/src/postgres-index.ts`) erfüllt denselben
  `IndexPort`-Vertrag wie die SQLite-Datei, eins zu eins: eine
  `docs`-Tabelle mit `tsvector` (gewichtet wie BM25 5:5:1, aber `ts_rank`
  statt BM25 — die Rangfusion nutzt nur Ränge, darum bleibt die Bedeutung
  des Schnitts erhalten) und `vector`-Spalte (pgvector, HNSW, Kosinus).
  Kein inkrementelles Einlesen, kein Embedding-Zwischenspeicher, keine
  Bundle-Partitionierung, kein RLS: beim Start wird wie bisher alles neu
  gebaut. §5–§7 bauen darauf auf und bleiben offen.
- Umschaltung per `TAFLUX_INDEX=sqlite|postgres` + `TAFLUX_PG_URL`
  (`configuredIndexBackend`, fail-loud bei halber Konfiguration). Vorgabe
  im Compose: Postgres; überall sonst: SQLite.
- **Abweichung von §10.6, entschieden vom Nutzer 2026-11-14:** je
  Vertrauensraum eine eigene **Datenbank mit eigenen Zugangsdaten**
  (`taflux_closed`, `taflux_cloud`) statt eines Schemas. Das ist die
  härtere Trennung (der Cloud-Endpunkt kann den geschlossenen Index auf
  Verbindungsebene nicht erreichen) und bei zwei Räumen billig; die
  Schema-Entscheidung in §10.6 betraf den Vollausbau und ist bei dessen
  Bau neu zu prüfen. Hilfsindexe fremder Räume (Auslassungszähler) bleiben
  SQLite im Speicher des Prozesses — sonst bräuchte der Cloud-Container
  doch wieder Zugangsdaten des geschlossenen Raums.
- ~~PostgreSQL 19 (RC2; GA angekündigt 19.11.2026, dann Tag `19`)~~
  **PostgreSQL 18** (entschieden 2026-11-15, siehe §10b), pgvector 0.8.7
  aus den Quellen, pgBackRest aus dem PGDG-Repo.
- Sicherung (entschieden 2026-11-14): pgBackRest wöchentlich voll, täglich
  differenziell, stündlich inkrementell, AES-256-CBC, Repo auf
  `./backups`; das Bundle (Quelle der Wahrheit) bei jedem Lauf als
  restic-Schnappschuss; Ziel Dateisystem oder S3 — bei S3 spiegelt restic
  auch das pgBackRest-Repo offsite, damit nur der Backup-Container ein
  Egress-Netz braucht.

## 10b. Suche umgebaut (2026-11-15)

Entschieden vom Nutzer am 2026-11-15 und gebaut (Übergabe
`docs/uebergabe/2026-11-15-betrieb-und-suche.md`, Teil B):

- **PostgreSQL 18 statt 19.** Grund: Der Volltext läuft über pg_search
  (BM25, ParadeDB), und pg_search gibt es für PostgreSQL 15 bis 18. Die
  Datenbank von 19 wurde beim Wechsel gelöscht und neu aufgebaut,
  einschliesslich der Sicherungen; der Index ist aus dem Bundle neu
  baubar. pg_search steht unter AGPL-3.0: Es wird aus den Quellen gebaut,
  Lizenz und Quellarchiv liegen im Abbild, ein Label zeigt auf den eigenen
  Spiegel.
- **SQLite und Postgres müssen nicht gleich ranken.** Beide müssen für sich
  richtig arbeiten; bei einem Wechsel wird der Index neu gebaut.
- **Einbettung: Qwen3-Embedding-4B** (2560 Zahlen) statt nomic, über
  `llama-server` direkt auf dem Mac (Container haben dort keinen Zugriff
  auf die Grafikeinheit). Suchanfragen bekommen eine Anweisung vorweg,
  Abschnitte nicht.
- **Zwei Durchgänge für den Vektor-Zweig:** Im Suchindex stehen nur die
  ersten 256 Zahlen (das Modell ist dafür trainiert, MRL). Wer: der suchende
  Dienst. Was: holt viermal so viele Kandidaten wie gebraucht über die
  kurzen Vektoren, ordnet sie dann nach dem vollen Vektor und behält die
  besten. Wann: bei jeder Suche, auch bei `classify` und der Zählung
  zurückgehaltener Abschnitte. So beruht «berührt» auf dem vollen Vektor.
- **Reranker: Qwen3-Reranker-4B** liest die besten 30 Treffer zusammen mit
  der Anfrage nochmals und ordnet sie neu. Er ändert nur die Reihenfolge der
  ausgelieferten Treffer. Ob ein Abschnitt als «berührt» gilt (`classify`,
  Zählung) und ob ein Treffer als schwach markiert wird, entscheidet
  weiterhin die Zusammenführung der zwei Listen (RRF).
- **Ein externer Reranker bleibt möglich,** aber nur, wo der Raum in
  `schema/trust-spaces.md` ausdrücklich `reranker: external` sagt; fehlt die
  Angabe oder ist sie unlesbar, gilt «lokal». Gebaut ist nur dieser Weg, kein
  Anbieter und kein Container nach draussen.
- **Modell-Brücke:** ein rpxy-Container `models` an den Netzen `taflux` und
  `edge`, der nur `/v1/embeddings` und `/v1/rerank` an die zwei llama-server
  auf dem Mac weiterreicht. Ollama ist aus dem Compose entfernt.
- ~~**Nicht jetzt:** Indexdienst (§7a) und Vektor-Zwischenspeicher (§6).
  Jeder Dienst rechnet beim Start weiterhin alle Vektoren selbst.~~ Am
  2026-11-16 gebaut, siehe §10c (das «nicht jetzt» galt für den Umbau der
  Suche an jenem Tag). Qdrant als dritte Umsetzung später, nicht jetzt.

## 10c. Indexdienst gebaut (2026-11-16)

> *Stand 2026-11-22:* «Ohne Postgres … SQLite» gilt nicht mehr (SQLite
> entfernt 2026-11-20). Der Indexdienst sieht alle 10 Sekunden nach
> Commits (nicht mehr alle 5 Minuten), schreibt auch das Abschnittsverzeichnis
> (Teil C) und hat einen Konsistenz-Check (ADR 0027). Lesen mit einem
> `git cat-file --batch` statt `git show` je Datei (ADR 0028).

Entschieden vom Nutzer am 2026-11-16 (Übergabe
`docs/uebergabe/2026-11-14-datenbank.md`), gebaut am selben Tag:

- **Wer liest, wer schreibt.** Ein Dienst `taflux-indexer` im
  geschlossensten Bereich liest die Notizen, und zwar den committeten
  Stand über git (`git show`, `git ls-tree`), nicht den Arbeitsbaum. Er
  allein schreibt die Suchdatenbanken. Editor, lokaler Agent und
  Cloud-Agent öffnen ihre Datenbank nur lesend (Datenbankrolle ohne
  Schreibrecht). Ohne Postgres bleibt alles wie vorher: Jeder Prozess baut
  seinen SQLite-Index selbst.
- **Wann er liest.** Jeder Endpunkt meldet ihm nach einem Commit «geändert»
  (aus `SystemGit.commit`, ohne auf Antwort zu warten). Der Indexdienst
  sammelt 2 Sekunden und liest dann alles seit seinem Merker «eingelesen
  bis Commit X» (`git diff --name-status`). Zusätzlich prüft er alle
  5 Minuten selbst (für `git pull`, Commits im Terminal, verlorene
  Meldungen). Merker und Inhalt wechseln je Datenbank in einer
  Transaktion.
- **Was er neu liest.** Nur die geänderten Notizen; Vektoren nur für Text,
  den das Modell noch nicht gesehen hat (Zwischenspeicher `embeddings` in
  der geschlossensten Datenbank, Schlüssel: Hash der Modelleingabe, Modell,
  Version der Aufbereitung). Ganz neu liest er bei einer Änderung unter
  `schema/` oder an einem Bundle-Manifest (`.taflux.yaml`), weil sich dann
  die Zuordnung jeder Notiz ändern kann.
- **Partitionierung nach Bundle.** Die Tabelle `docs` ist nach `bundle_id`
  partitioniert (partitioning); der BM25-Index (pg_search) und der
  Vektorindex (HNSW) sind auf der Haupttabelle angelegt und gelten für jede
  Partition, auch für später angelegte. Geprüft am 2026-11-16 mit
  pg_search 0.26.6 (freie Fassung): Ein Index auf der Haupttabelle geht,
  ein Index je Partition nicht (pg_search verlangt ihn auf der Tabelle, die
  man abfragt). Eine Abfrage mit `bundle_id = ANY(…)` besucht nur die
  Partitionen dieser Bundles (partition pruning).
- **Leserkreise je Person:** nicht gebaut, kommt mit Meilenstein 5
  (entschieden 2026-11-16). Heute weiss kein Endpunkt, welche Person fragt;
  eine Sperre ohne diese Angabe wäre eine Zusage ohne Wirkung. Die Spalte
  `bundle_id` und die Partitionen sind die Grundlage dafür.
- **Zählungen, für die man den geschlossenen Index braucht** (zurückgehaltene
  Abschnitte, verborgene Ausnahmen, `classify`): beantwortet der
  Indexdienst, nur mit Zahlen und Stufen. Die IDs schreibt er selbst ins
  Betriebsprotokoll. Vorher baute der Cloud-Endpunkt dafür einen
  vollständigen geschlossenen Index im eigenen Speicher.
- **Noch nicht erreicht:** Der Cloud-Endpunkt hat die Notizdateien weiter
  auf der Platte; Werkzeuge wie `read_note` und `list_notes` lesen sie dort
  (§5, «die 12 Abläufe»). Erst wenn diese aus der Datenbank lesen, braucht
  er den Ordner nicht mehr.

## 11. Reihenfolge des Baus (Vorschlag)

1. Schreiben absichern — **zuerst, vor allem anderen** (beauftragt
   2026-11-14; Bauplan und Tests in
   `docs/uebergabe/2026-11-09-schreiben-und-last.md` §3.1).
2. Datenbank-Schema (Abschnitte nach Bundle aufgeteilt, `embeddings`,
   Merker je Repo, eine Datenbank je Vertrauensraum, RLS) samt Leak-Tests.
3. Einlesen nach Änderung + Knopf «Neu einlesen»; Suche (FTS + pgvector +
   Rang-Zusammenführung) auf die Datenbank; die 12 Durchläufe umstellen.
4. Dateiköpfe begrenzen (Prüfung vor dem Commit, Format-Entwurf, Migration).
5. Repo pro Bundle samt Verschieben über Repos — **der Detailentwurf fürs
   Verschieben über Repo-Grenzen (§8) ist noch nicht geschrieben**; er wird
   vor diesem Schritt vorgelegt, nicht nebenbei gebaut.
6. git-Wartung als Teil des Betriebs; §4 nur bei Bedarf.
