# Text der Abschnitte nur einmal in der Datenbank

*Zurückgestellt (Besprechung zu
[`entwurf/cloud-endpunkt-und-verzeichnis.md`](../graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md)). Eigenständiges Vorhaben,
**nur anzugehen, wenn es nötig ist** (Vorbedingung unten).*

## Worum es geht

Nach dem Entwurf steht der Text eines Abschnitts in der Datenbank des
geschlossenen Vertrauensraums zweimal:

- in `docs.body`, für die Suche (seit ADR 0007);
- in `catalog.sections.body`, für Listen und die Wortsuche des Editors.

Getrennt sind die Tabellen, weil das Verzeichnis auch Abschnitte enthält,
die nie gesucht werden dürfen (Quarantäne). Die Suche liest nur `docs`, die
Listen nur das Verzeichnis; eine Verwechslung ist so ausgeschlossen.

## Die Möglichkeit

Das Verzeichnis hält den Text nur für Abschnitte, die nicht in `docs`
stehen (Quarantäne). Für alle anderen liest es den Text aus `docs`, über
`bundle_id`, Datei und Abschnitt-ID.

- **Gewinn:** etwa die Hälfte des Platzes für Text in der geschlossenen
  Datenbank. Bei 1,5 Mio. Abschnitten von rund 1 KB sind das etwa 1,5 GB.
- **Preis:**
  - Jede Abfrage der Listen verbindet zwei Tabellen.
  - Die Wortsuche des Editors braucht dann einen Index über beide Quellen.
  - Die klare Trennung «Suche liest `docs`, Listen lesen das Verzeichnis»
    fällt weg; Fehler beim Verbinden könnten Quarantäne-Text in die Suche
    tragen. Das wäre eine Änderung an einer sicherheitskritischen Stelle
    ([`arbeitsweise.md`, «Sicherheitskritische Stellen»](../arbeitsweise.md#tfx-4f13e81)).

## Vorbedingung

Erst angehen, wenn gemessen ist, dass der Platz ein Problem ist: wenn die
Datenbank des geschlossenen Vertrauensraums den verfügbaren Platz oder die
Dauer der Sicherung (pgBackRest) spürbar belastet. Bis dahin gilt die
einfache Form mit zwei Tabellen.

## Wenn es so weit ist

- Messen: Platz von `docs` und `catalog.sections`, Dauer der Sicherung.
- Entwurf mit Abfragen, Indexen, Tests gegen Quarantäne in der Suche.
- Entscheid als ADR.
