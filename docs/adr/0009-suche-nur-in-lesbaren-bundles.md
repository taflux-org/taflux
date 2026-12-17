# ADR 0009 — Die Suche bekommt die lesbaren Bundles als Pflichtangabe und filtert vor dem Ranking

## Status

Accepted, 2026-11-16. Ergänzt am 2026-11-17 (Punkt 5, nicht lesbare
Includes; Punkt 6, Row-Level Security nach Variante A bestätigt).
Punkt 5 superseded by ADR 0017 (2026-11-18): Includes gibt es nicht mehr;
die Suche nennt keine nicht lesbaren Includes, sondern zählt Kanten in
Bundles, die der Fragende nicht lesen darf.
Punkt 6 superseded by ADR 0022 (2026-11-19): Row-Level Security ist
zurückgestellt.
SQLite superseded by ADR 0030 (2026-11-20): Die Suche läuft nur noch in
PostgreSQL; `packages/retrieval/src/sqlite-index.ts` und die Contract Tests
für SQLite gibt es nicht mehr.

## Context

Jedes Bundle nennt in seinem Manifest (`.taflux.yaml`) einen Leserkreis
(`readers`): die Gruppen, die es lesen dürfen. Bisher prüfte taflux den
Leserkreis nur beim Commit, nämlich bei Includes und Verweisen zwischen
Bundles. Die Suche (`search_knowledge`) lieferte Abschnitte aus allen
Bundles. Die Funktion, die das verhindern sollte (`visibleSearchSpace`),
hatte keinen Aufrufer; ein Kommentar behauptete das Gegenteil.

Worauf es dabei ankommt:

- **Ein vergessener Filter ist ein Leck.** Die Suche hat zwei Umsetzungen
  (SQLite für Entwicklung und Tests, PostgreSQL im Betrieb, ADR 0003) und
  mehrere Aufrufer. Jede Stelle, die den Filter vergessen kann, wird ihn
  irgendwann vergessen.
- **Filtern nach dem Ranking liefert zu wenig.** Holt eine Suche zuerst die
  besten Treffer und streicht dann die gesperrten, belegen gesperrte
  Abschnitte die Plätze, und die Liste kommt zu kurz zurück. Schlimmer:
  Gesperrtes Wissen war im Kandidatenraum.
- **Eine Änderung am Leserkreis soll sofort gelten**, ohne den Index neu zu
  bauen.
- **Ein Include gibt keinen Lesezugriff** (`bundles.ts`): Es erweitert den
  Suchraum, nie die Berechtigung. Wird der Leserkreis eines eingeschlossenen
  Bundles später verengt, fällt es für manche aus der Suche.
- **Bedrohungsmodell «sensibel, nicht hochsensibel»**: Namen und Existenz
  gesperrter Information gelten nicht als Leck
  ([`entwurf/meilenstein-5.md`](../entwurf/meilenstein-5.md) §2).

### Out of Scope

- Woher die Gruppen einer Person kommen, regelt dieser Entscheid nicht
  (ADR 0011).
- Den Leserkreis bei Werkzeugen, die Dateien über ihren Pfad öffnen, regelt
  dieser Entscheid nicht (ADR 0010).
- Was ein Vertrauensraum zurückhält (Klassifikation, Offenlegung), regelt
  dieser Entscheid nicht; das bleibt je Vertrauensraum.

## Decision

1. **Die Liste der lesbaren Bundles ist eine Pflichtangabe jeder Suche.**
   `IndexPort.query` verlangt `bundles` vom Typ `ReadableBundles`, ohne
   Standardwert. Eine Suche ohne diese Angabe lässt sich nicht bauen
   (Typfehler), nicht nur nicht ausführen.
2. **Den Wert erzeugt nur eine Funktion**, `readableBundlesFor`, aus den
   Manifesten und dem Fragenden, bei jeder Anfrage neu. Der Typ ist so
   gebaut, dass weder eine Liste von Hand noch ein nachgebautes Objekt
   passt. Begründung: Eine gewöhnliche Liste würde auch «alle Bundles,
   vorläufig» annehmen.
3. **Gefiltert wird vor dem Ranking, in beiden Zweigen** der Hybrid Search
   (Full-Text Search und Vector Search). In PostgreSQL ist die Bundle-ID der
   Partitionsschlüssel (ADR 0008); eine Suche besucht nur die Partitions
   lesbarer Bundles. Ein zweiter Filter nach dem Ranking fängt einen Fehler
   in einem Zweig ab.
4. **Bundles werden über ihre stabile ID gefiltert, nicht über den Pfad.**
   Ein verschobenes Bundle behält seine Berechtigung.
5. **Nicht lesbare Includes werden genannt, nicht verschwiegen.** Schliesst
   ein lesbares Bundle eines ein, das der Fragende nicht lesen darf, nennt
   die Suche dieses mit Name und Pfad (`unreadable_includes`), ohne Inhalt.
6. **Die Datenbank bekommt dieselbe Liste** als zweite Sicherung
   (Row-Level Security, RLS): je Transaktion mit `SET LOCAL`, ohne Liste
   kein Ergebnis (Variante A in `graveyard/entwurf-meilenstein-5-v1.md` §4.4).
7. **Abschnitte ausserhalb jedes Bundles** findet die Suche nur in einem
   Baum ohne jedes Bundle. Sobald es ein Bundle gibt, nicht mehr: Sie haben
   keinen Leserkreis, und ihr Platz ist ein Bundle.
8. **Die Zahl «zurückgehalten»** zählt weiter nur, was der Vertrauensraum
   zurückhält. Was eine Person nicht lesen darf, liegt nicht in ihrem
   Suchraum und wird nicht gezählt.

## Considered Options

**Getrennte Indexe je Leserkreis.** So trennt taflux die Vertrauensräume. Für
Leserkreise wären es so viele Indexe wie Kombinationen von Gruppen; jede
Änderung am Leserkreis hiesse Neuaufbau.

**Filtern nach dem Ranking (Post-Filtering).** Am einfachsten zu bauen.
Verworfen: zu kurze Listen und gesperrte Abschnitte im Kandidatenraum
(siehe Context).

**Die Liste als gewöhnliches Array (`string[]`).** Verworfen, weil sie jeden
Wert annimmt, auch eine von Hand gebaute Liste aller Bundles.

**Der Datenbank die Gruppen der Person geben statt der Liste** (Variante B)
oder die Kennung der Person (Variante C). Beides hiesse, die Leserkreise
oder die Gruppenmitgliedschaften ein zweites Mal in der Datenbank zu halten
und abzugleichen. Abwägung in `graveyard/entwurf-meilenstein-5-v1.md` §4.4.

**Nicht lesbare Includes still weglassen.** Verworfen auf Wunsch des
Nutzers: Wer in einem Projekt sucht, soll wissen, dass ein Teil des
Suchraums für ihn fehlt.

## Consequences

- Eine Änderung am Leserkreis gilt ab der nächsten Suche, ohne Neuaufbau.
- Jede Suche liest die Manifeste neu. Das kostet bei grossen Beständen Zeit.
  Ein Zwischenspeicher wäre nur zulässig,
  wenn er bei jeder Änderung an einem Manifest verworfen wird.
- Rechnet `readableBundlesFor` falsch, gehorchen Index und Datenbank. Gegen
  einen vergessenen Filter schützen Typ und RLS, gegen einen Rechenfehler
  nur die Tabellentests dieser einen Funktion. Neu zu entscheiden, falls ein
  solcher Rechenfehler je ein Leck verursacht (dann Variante B).
- SQLite und PostgreSQL filtern beide vor dem Ranking; dieselben Contract
  Tests prüfen beides.
- Wer einen Namen eines nicht lesbaren eingeschlossenen Bundles sieht,
  erfährt, dass es existiert. Das ist im Bedrohungsmodell erlaubt; bei
  einem strengeren Bedrohungsmodell neu zu entscheiden.

## References

- Code: `packages/knowledge-store/src/readable-bundles.ts`,
  `packages/knowledge-store/src/bundles.ts` (`readableBundlesFor`),
  `packages/knowledge-store/src/index-port.ts` (`QueryOptions.bundles`),
  `packages/retrieval/src/sqlite-index.ts`,
  `packages/retrieval/src/postgres-index.ts`,
  `packages/mcp-server/src/tools/notes.ts` (`search_knowledge`)
- Tests: `packages/knowledge-store/test/readable-bundles.test.ts`,
  `packages/retrieval/test/index-contract.test.ts` («only readable bundles
  are searched»), `packages/mcp-server/test/reader-circle-search.test.ts`
- Entwürfe: [`graveyard/entwurf-meilenstein-5-v1.md`](../graveyard/entwurf-meilenstein-5-v1.md) §4.4, §7;
  [`entwurf/datenbank-und-skalierung.md`](../entwurf/datenbank-und-skalierung.md) §7;
  [`entwurf/demo-ingenieurbuero.md`](../graveyard/entwurf/demo-ingenieurbuero.md) (Szenario 4)
- ADR 0003, ADR 0008
