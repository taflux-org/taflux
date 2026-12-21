# ADR 0030 — Ein Indexdienst für jeden Betrieb: jede Installation hat PostgreSQL, SQLite ist entfernt

## Status

Accepted, 2026-11-20 (festgehalten 2026-11-22). Ersetzt ADR 0003 Punkte 4
und 5 und ADR 0023 Punkte 9 bis 12.

## Context

Bis 2026-11-20 gab es zwei Arten des Suchindex: PostgreSQL im
Container-Betrieb, geschrieben vom Indexdienst (ADR 0007), und SQLite überall
sonst, wo jeder Prozess seinen eigenen Index baute (ADR 0003 Punkt 4). Dazu
lag die Anmeldung wahlweise in einer SQLite-Datei.

Was daraus folgte:

- Zwei Umsetzungen des Index mussten gepflegt und gleich getestet werden.
- Mit SQLite kannte jeder Prozess nur seine eigenen Änderungen; ADR 0023
  Punkte 9 bis 11 regelten darum eine Frage an git vor jeder Suche.
- Ein filternder Vertrauensraum (Cloud) lässt sich nur mit einem einzigen
  Schreiber sicher betreiben (ADR 0007); mit SQLite gab es den nicht.
- Teil C (Verzeichnis, ADR 0024, 0025) braucht eine gemeinsame Datenbank.

### Out of Scope

Wie der Cloud-Endpunkt arbeitet, regelt ADR 0031. Wie der Indexdienst
liest und schreibt, regelt ADR 0028.

## Decision

1. SQLite fällt ganz weg, beim Suchindex und bei der Anmeldung. Jede
   Installation, auch die Entwicklung und die Tests, hat PostgreSQL mit
   pgvector, pg_search und pg_trgm (Abbild `docker/postgres`).
2. Nur der Indexdienst schreibt Suchindex und Verzeichnis (ADR 0007).
   Ohne Compose läuft er im Prozess des Servers
   (`TAFLUX_INDEXER=inprocess`), nur im geschlossensten Vertrauensraum und nur
   mit dessen Datenbank. Laufen Editor und lokaler Agent zugleich, lässt
   eine Sperre in PostgreSQL immer nur einen Lauf zu.
3. Ein Server startet nur mit einer der zwei Einstellungen (Indexdienst im
   Prozess oder im eigenen Container). Fehlt beides, oder steht noch
   `TAFLUX_INDEX=sqlite` in der Umgebung, bricht er mit einer Meldung ab.
4. Ohne PostgreSQL scheitern die Tests mit einer klaren Meldung, nichts
   wird still übersprungen. Für die Entwicklung startet `compose.dev.yaml`
   einen PostgreSQL nur an `127.0.0.1:55432`.
5. Die Prüfstufe des Dockerfiles läuft auf dem PostgreSQL-Abbild; ein
   Abbild entsteht weiterhin nur nach bestandenen Tests und Leckversuchen.
6. Eine Person allein ohne Docker gibt es nicht mehr. Der Modus
   «Einzelperson» ohne Identity Provider (ADR 0016) bleibt; er läuft mit
   PostgreSQL, also mit Docker.

## Considered Options

- **SQLite für Entwicklung, Tests und eine Person allein behalten.**
  Verworfen: zwei Umsetzungen, die auseinanderlaufen; kein Verzeichnis;
  Tests, die etwas anderes prüfen als den Betrieb.
- **SQLite als stilles Ausweichen, wenn PostgreSQL fehlt.** Verworfen:
  fail loud; ein Betrieb ohne Indexdienst wäre unbemerkt ein anderer.

## Consequences

- Eine Umsetzung des Index, ein Weg des Schreibens, dieselben Tests wie im
  Betrieb.
- Wer taflux ausprobiert, braucht Docker.
- Die Frage an git vor jeder Suche (ADR 0023 Punkte 9 bis 11) entfällt;
  der Indexdienst liest jeden Commit.
- Neu zu entscheiden, wenn taflux ohne Docker auf einem Rechner laufen
  soll.

## References

- [`entwurf/cloud-endpunkt-und-verzeichnis.md`](../graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md) §1.3, §1.4, Entscheide
  4, 17 bis 21.
- `packages/mcp-server/src/indexer/` (`in-process.ts`, `client.ts`),
  `compose.dev.yaml`, `TEST.md` §2, `INSTALL.md` «Wo der Suchindex liegt».
