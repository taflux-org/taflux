# ADR 0032 — Row-Level Security bleibt zurückgestellt, auch nachdem Editor und Cloud aus der Datenbank lesen

## Status

Accepted, 2026-11-22. Neuentscheid zu ADR 0022 (dessen Anlass ist
eingetreten); der Entscheid von ADR 0022 gilt weiter.

## Context

ADR 0022 stellte Row-Level Security (RLS) zurück, also dass PostgreSQL
selbst Zeilen aus Bundles verweigert, die die fragende Person nicht lesen
darf. Stattdessen prüft ein Stolperdraht-Test, dass jede Abfrage, die
Abschnitte liest, die lesbaren Bundles nennt. Als Anlass zum Neuentscheid
stand dort: ein Endpunkt liest Notizen aus der Datenbank statt aus
Dateien.

Das ist eingetreten:

- Die Listen des Editors kommen aus dem Verzeichnis (ADR 0024).
- Der Cloud-Endpunkt liest bei `read_write` aus der Datenbank `cloud`
  (ADR 0031).

Was seither gilt:

- Die Datenbank `cloud` hält nur zugelassene Zeilen; zwei Absicherungen
  im Indexdienst sorgen dafür (ADR 0031). Ein vergessener Bundle-Filter
  dort zeigt höchstens, was der Raum ohnehin zulässt.
- Im geschlossenen Raum trennt der Filter Bundles, die eine Person lesen
  darf, von solchen, die sie nicht lesen darf. Das Bedrohungsmodell des
  Konzepts ist dort «sensibel, nicht hochsensibel».
- Der Stolperdraht-Test liest seit 2026-11-21 auch Tabellennamen, die aus
  Vorlagen zusammengesetzt werden, und die Tabellen des Verzeichnisses.

### Out of Scope

Welche Bundles eine Person lesen darf (ADR 0014) regelt dieser Entscheid
nicht.

## Decision

1. RLS bleibt zurückgestellt, für den Suchindex und für das Verzeichnis.
2. Der Stolperdraht-Test bleibt die Sicherung: jede Abfrage, die
   Abschnitte liest, nennt die lesbaren Bundles (`bundle_id = ANY(…)`)
   oder steht mit Grund auf seiner Liste; Gründe nennen, wer stattdessen
   filtert.
3. Die Leserollen bleiben eng (ADR 0022): nur `SELECT` auf die
   Haupttabellen, keine Partitionen, kein Vektor-Zwischenspeicher, keine
   Verbindung zu anderen Datenbanken, auch nicht zur leeren Datenbank
   `postgres` (seit 2026-11-22).

## Considered Options

- **RLS jetzt bauen**, für `docs` und die Tabellen des Verzeichnisses, mit
  den lesbaren Bundles je Anfrage als Einstellung der Verbindung.
  Verworfen für jetzt: mittelgrosser, sicherheitskritischer Umbau jeder
  Abfrage und jeder Verbindung; der Gewinn liegt nur im geschlossenen Raum,
  wo das Bedrohungsmodell ihn nicht verlangt.

## Consequences

- Ein Fehler, der am Test vorbeikommt, kann einer Person im geschlossenen
  Raum Zeilen aus einem Bundle zeigen, das sie nicht lesen darf. Bewusst
  getragen, wie in ADR 0022.
- Neu zu entscheiden, wenn ein Kunde RLS verlangt, wenn der geschlossene
  Raum hochsensible Inhalte aufnehmen soll, oder wenn ein Endpunkt
  ausserhalb des geschlossenen Bereichs Bundles unterscheiden muss.

## References

- ADR 0022; `packages/retrieval/test/bundle-filter-tripwire.test.ts`;
  `docker/postgres/roles.sh`.
