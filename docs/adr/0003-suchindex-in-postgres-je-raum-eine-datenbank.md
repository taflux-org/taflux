# ADR 0003 — Suchindex in PostgreSQL, abgeleitet aus git, eine Datenbank je Vertrauensraum

## Status

Accepted. Grundsatz 2026-11-11; eine Datenbank je Vertrauensraum 2026-11-14;
PostgreSQL 18 statt 19 2026-11-15. Punkte 4 und 5 superseded by ADR 0030
(SQLite entfernt, 2026-11-20).

## Context

Die Wissensbasis liegt als Markdown-Dateien in git. git ist und bleibt die
Source of Truth (die verbindliche Quelle): Jede Änderung ist ein Commit, mit
Autor und Zeitpunkt nachvollziehbar.

Gesucht wurde bis 2026-11-14 nur über einen Index im Arbeitsspeicher jedes
Prozesses: SQLite mit der Erweiterung sqlite-vec. Jeder Dienst las beim
Start alle Dateien, berechnete alle Embeddings (Vektoren) und baute seinen
Index selbst. Ein Lasttest (2026-11-09) und eine Hochrechnung auf fünf
Jahre (100 Personen, rund 1,5 Mio. Abschnitte) zeigten: So wird jeder Start
und jede Abfrage über den ganzen Bestand mit der Zeit langsamer, und jeder
Prozess hält den ganzen Bestand im Speicher.

taflux trennt ausserdem **Vertrauensräume** (englisch im Code: trust spaces), z. B. `local`
(geschlossen, alles) und `cloud` (nur, was nicht zu geheim und von einem
Menschen bestätigt ist). Ein Endpunkt für ein Cloud-Modell darf nie sehen,
was sein Vertrauensraum nicht zulässt.

### Out of Scope

- Wer die Datenbanken schreibt und wer sie liest: ADR 0007.
- Wie die Suche rechnet (Full-Text Search, Vector Search, Reranking):
  ADR 0004 und 0005.
- Wie die Suchtabelle aufgeteilt ist: ADR 0008.
- Zugriffsrechte je Person (Row-Level Security nach Leserkreis) regelt
  dieser Entscheid nicht.

## Decision

1. **Der Suchindex liegt in PostgreSQL und ist abgeleitet aus git (derived
   data).** Er lässt sich jederzeit aus dem Repository neu bauen; dabei geht
   nichts verloren. Darum darf er bei einem Wechsel von Schema, Modell oder
   Vektor-Aufbau verworfen und neu gebaut werden.
2. **Eine Datenbank je Vertrauensraum, mit eigenen Zugangsdaten**
   (`taflux_closed`, `taflux_cloud`). Vorher war ein Schema je Vertrauensraum in
   einer gemeinsamen Datenbank vorgesehen. Mit eigener Datenbank kann der
   Cloud-Endpunkt die geschlossene Datenbank schon auf Verbindungsebene
   nicht erreichen, nicht nur dank Rechtevergabe.
3. **PostgreSQL 18.** Die Full-Text Search läuft über pg_search (ADR 0004),
   und pg_search gibt es für PostgreSQL 15 bis 18.
4. **Ohne Postgres bleibt SQLite.** Wer taflux von Hand startet
   (Entwicklung, Tests), bekommt weiter den Index im Arbeitsspeicher.
   Umschalter: `TAFLUX_INDEX=sqlite|postgres` mit `TAFLUX_PG_URL`. Eine halbe
   Angabe bricht ab, statt still auf SQLite zurückzufallen (fail loud).
5. **SQLite und Postgres müssen nicht gleich ranken.** Jede Umsetzung muss
   für sich richtig arbeiten. Beide erfüllen denselben Vertrag (`IndexPort`),
   geprüft durch dieselben Contract Tests
   (`retrieval/test/index-contract.test.ts`). Gegen Postgres laufen sie nur
   mit `TAFLUX_TEST_PG_URL`, sonst werden sie sichtbar übersprungen.

## Considered Options

**Weiter nur SQLite im Arbeitsspeicher.** Einfach, aber Startzeit und
Speicher jedes Prozesses wachsen mit dem Bestand, und Prozesse teilen keinen
gemeinsamen Stand.

**Ein Schema je Vertrauensraum in einer Datenbank.** Trennt nur über Rechte; ein
Fehler in der Rechtevergabe öffnet den geschlossenen Vertrauensraum. Bei zwei
Vertrauensräumen bringt die eigene Datenbank die härtere Grenze fast ohne
Mehraufwand.

**Postgres als Source of Truth statt git.** Die Nachvollziehbarkeit (wer hat
wann was geändert und bestätigt) hängt an git, ebenso der Export.

**Eine eigene Vektordatenbank, z. B. Qdrant.** Ein weiterer Dienst mit
eigener Sicherung und eigenen Rechten; die Full-Text Search bräuchte
trotzdem Postgres oder einen dritten Dienst.

**PostgreSQL 19.** Zum Zeitpunkt des Entscheids nur als Release Candidate
verfügbar, und pg_search unterstützt es nicht.

## Consequences

- Ein weiterer Dienst (`postgres`) mit eigener Sicherung (pgBackRest) im
  Compose-Verbund; er hat keinen Port nach aussen.
- Weil der Index abgeleitet ist, darf ein Schemawechsel ihn verwerfen. Die
  Tabelle `taflux_meta` hält Schemaversion, Vektorlänge und Vektor-Aufbau;
  passt etwas nicht, wird neu gebaut.
- Zwei Umsetzungen des Index (SQLite, Postgres) müssen gepflegt und getestet
  werden. Eine Reihenfolge, die in einer Umsetzung richtig ist, kann in der
  anderen anders ausfallen.
- Weitere Vertrauensräume bedeuten weitere Datenbanken mit eigenen
  Zugangsdaten. Bei vielen Vertrauensräumen wäre neu abzuwägen, ob Schemas
  genügen.

## References

- Code: `packages/retrieval/src/postgres-index.ts`, `sqlite-index.ts`;
  `packages/mcp-server/src/operations/search-index.ts`
  (`configuredIndexBackend`); `compose.yaml` (Dienst `postgres`);
  `docker/postgres/`
- Tests: `packages/retrieval/test/index-contract.test.ts`
- Entwurf: [`entwurf/datenbank-und-skalierung.md`](../entwurf/datenbank-und-skalierung.md) §1–§7, §10
