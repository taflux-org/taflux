# ADR 0035 — Leistung bei grossem Bestand: die Prüf-Ansicht darf bei vielen wartenden Abschnitten bis 1 s brauchen; Listen holen zuerst die Seite, die Gesamtzahl bleibt genau

## Status

Accepted, 2026-11-22. Supersedes ADR 0029, Punkt 1, für die Prüf-Ansicht
mit mehr als 1 000 wartenden Abschnitten. Für alle anderen Schritte gilt
Punkt 1 von ADR 0029 weiter.

## Context

ADR 0029 verlangt für jeden Schritt im Editor unter 100 ms bei 2 000
Notizen. Gemessen am 2026-11-22 bei 20 000 Notizen (60 018 Abschnitte),
alle Abschnitte wartend:

| Schritt | Dauer |
| --- | --- |
| Startseite | 260–317 ms |
| Wortsuche «Frist» | 495–550 ms |
| Prüf-Ansicht | 453–470 ms |
| Notiz öffnen | 105–185 ms |

Gesucht wurde die Ursache mit den Plänen der Datenbank (`EXPLAIN ANALYZE`)
und mit einer Messung jedes Datei- und git-Aufrufs. Sie lag an vier
Stellen:

- **Die Listenabfrage baute jede Zeile, um 100 zu zeigen.** Die Zahl aller
  Treffer kam aus einer Window Function (`count(*) OVER ()`, zählt alle
  Zeilen, während die Abfrage läuft). Dafür baute PostgreSQL jede passende
  Zeile vollständig auf, mit Text, Art und Widerspruch, bevor es eine Seite
  behielt.
- **Die Wortsuche verglich jeden Text neu.** Jede Abfrage brachte den Text
  jedes Abschnitts erst in die vergleichbare Form (klein geschrieben,
  Akzente einheitlich gespeichert; `lower(normalize(…))`). Das Zählen
  einer Wortsuche mit einem häufigen Wort brauchte darum bei 20 000
  Notizen rund 200 ms.
- **Der Index der Wortsuche blieb nach dem Einlesen ungenutzt.** Neue
  Einträge eines GIN-Index stehen zuerst in dessen Pending List
  (Warteliste); erst ein `VACUUM` überträgt sie. Bis dahin las PostgreSQL
  auch für ein seltenes Wort jede Zeile (30–40 ms statt 0,2 ms bei 2 000
  Notizen).
- **Jeder Aufruf durchsuchte alle Ordner nach den Bundle-Manifesten**, in
  JavaScript (36–50 ms bei 20 000 Dateien), und startete git für den
  neuesten Commit (zweimal) und für `git status` der geöffneten Datei.

Die Prüf-Ansicht ordnet die Notizen nach ihrem dringendsten Grund. Dafür
braucht sie jeden wartenden Abschnitt; das wächst mit deren Zahl, auch
wenn die Seite selbst schnell kommt.

Rahmen vom Nutzer (2026-11-22): Mehr als 1 000 wartende Abschnitte zugleich
sollte es im Alltag nicht geben. In einem solchen Ausnahmefall ist für die
Prüf-Ansicht unter 1 s gut und unter 3 s annehmbar.

### Out of Scope

Wie schnell der Indexdienst einliest (ADR 0028, ADR 0033) regelt dieser
Entscheid nicht. Wie schnell `list_review_queue` für Agenten antwortet,
regelt er auch nicht.

## Decision

1. **Ziel der Prüf-Ansicht bei vielen wartenden Abschnitten:** Bei mehr als
   1 000 wartenden Abschnitten antwortet die Prüf-Ansicht unter 1 s; unter
   3 s ist annehmbar. Bis 1 000 wartende Abschnitte und für alle anderen
   Schritte gilt ADR 0029, Punkt 1.
2. **Erst die Seite, dann ihre Zeilen.** Eine Listenabfrage wählt zuerst die
   Zeilen der Seite, nur nach den Spalten der Reihenfolge, und ergänzt
   danach nur diese Zeilen (Text, Art, Widerspruch). Zwei Indizes geben die
   Reihenfolge der Anzeige her: die Notizen nach Pfad in der ICU-Sortierung,
   die Abschnitte nach Position. Ob ein Widerspruch eine Zeile betrifft,
   wird weiter aus allen Verknüpfungen bestimmt, nicht aus der Seite.
3. **Die Gesamtzahl bleibt genau.** Sie ist eine eigene Unterabfrage über
   dieselben Zeilen. Eine Kappung («mehr als 1 000») ist nicht nötig, solange
   das Zählen billig ist.
4. **Die vergleichbare Form der Texte wird gespeichert**, als Generated
   Column (eine Spalte, die PostgreSQL beim Schreiben einer Zeile selbst
   ausrechnet) `catalog.sections.words`. Die Wortsuche vergleicht mit ihr;
   der Trigram-Index liegt auf ihr.
5. **Nach einem grossen Lauf leert der Indexdienst die Pending List** der
   Indizes der Wortsuche (`gin_clean_pending_list`), dort, wo er die
   Tabellen analysiert (`ANALYZE`).
6. **Die Bundle-Manifeste sucht das Programm `find`**, ohne Grenze der Tiefe,
   bei jedem Aufruf. Fehlt `find` oder meldet es einen Fehler, sucht der
   Server wie bisher selbst.
7. **Der neueste Commit wird einmal je lesendem Aufruf erfragt**, wie schon
   die Bundle-Karte (ADR 0029, Punkt 3).
8. **Ob die geöffnete Datei die committete ist, sagt zuerst das
   Abschnittsverzeichnis.** Steht es auf dem neuesten Commit und gleicht
   die Prüfsumme der Datei auf der Platte (gebildet wie git sie bildet)
   dem gespeicherten Blob, gilt sie als committet. In jedem anderen Fall
   fragt der Server git wie bisher. Das betrifft nur den Hinweis beim
   Öffnen; der Schutz beim Schreiben fragt weiter git.

## Considered Options

- **Die Gesamtzahl kappen («genau bis 1 000, darüber mehr als 1 000»).**
  Vom Nutzer früher als annehmbar bezeichnet. Nicht gewählt, weil mit
  Punkt 2 und 4 auch die genaue Zahl billig ist.
- **`find` mit Grenze der Tiefe** (etwa zwei Ebenen). Schneller (3 ms statt
  10 ms bei 20 000 Dateien), aber ein Bundle darf beliebig tief liegen. Ein
  übersehenes Manifest liesse dessen Dateien zum Bundle darüber zählen,
  also zu einem anderen Leserkreis.
- **Die Änderungszeiten der Ordner merken, im Speicher oder in der
  Datenbank**, und nur geänderte Ordner neu lesen. Am schnellsten (3 ms),
  aber ein Zwischenspeicher an der Prüfung der Leserkreise, was ADR 0029
  verwirft. In der Datenbank zusätzlich: Der Server liest die Datenbank
  nur und dürfte dort nichts schreiben.
- **Die Manifeste aus dem Abschnittsverzeichnis lesen.** Dann gälte eine
  Änderung an einem Leserkreis erst nach Commit und Einlesen; wer aus einem
  Leserkreis entfernt ist, sähe den Inhalt bis dahin weiter.
- **Die Reihenfolge der Prüf-Ansicht im Abschnittsverzeichnis speichern.**
  Nicht gewählt: Sie hängt vom Zeitpunkt der Abfrage ab (seit wann ein
  Abschnitt als veraltet gilt), und mit dem Rahmen aus Punkt 1 ist die
  Rechnung bei der Abfrage schnell genug.

## Consequences

- Gemessen 2026-11-22 im Container bei 20 000 Notizen, alle Abschnitte
  wartend: Startseite 163–224 ms, Wortsuche «Frist» 74–82 ms,
  Prüf-Ansicht 307–330 ms, Notiz öffnen 66–77 ms. Bei 2 000 Notizen:
  Startseite 56–80 ms, Wortsuche 31–35 ms, Prüf-Ansicht 56–62 ms, Notiz
  öffnen 32–41 ms.
- Die Texte der Abschnitte liegen zweimal in `catalog.sections` (bei
  60 000 Abschnitten unter 100 MB). Kommt die Spalte zu einer gefüllten
  Tabelle dazu, schreibt PostgreSQL die Tabelle einmal neu (bei 60 000
  Abschnitten einige Sekunden, die Tabelle ist so lange gesperrt). Bis der
  Indexdienst die Spalte angelegt hat, behandelt der Server das
  Abschnittsverzeichnis als nicht verfügbar, wie bei einem älteren Format.
- Der Hinweis «nicht committet» weicht in einem Fall von `git status` ab:
  Eine mit `git add` vorgemerkte und danach in der Datei rückgängig
  gemachte Änderung gilt als committet, weil die Datei gleich der
  committeten ist.
- Neu zu entscheiden, wenn die Prüf-Ansicht über 1 s braucht oder die
  genaue Gesamtzahl eine Liste über 100 ms bringt.

## References

- ADR 0029 (Leistungsziel), ADR 0010 (Rechte bei jedem Aufruf).
- `packages/retrieval/src/catalog.ts` (`findSections`, `CATALOG_WORDS_SQL`,
  `hasStoredWords`, `gin_clean_pending_list` in `apply`),
  `packages/mcp-server/src/fs-adapter.ts` (`listNamed`),
  `packages/mcp-server/src/per-call.ts`,
  `packages/mcp-server/src/operations/note-context.ts`
  (`committedPerDirectory`).
- Messung: `mcp-server/test/load/editor-start.load.ts`
  (`TAFLUX_MEASURE_SKIP_BEFORE=1 TAFLUX_MEASURE_NOTES=20000`).
