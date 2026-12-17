# ADR 0031 — Der Cloud-Endpunkt hält keinen geschlossenen Bestand: nur schreiben als Voreinstellung, lesen nur aus einer gefilterten Datenbank, Verbindungen nur von innen nach aussen

## Status

Accepted, 2026-11-19 und 2026-11-20 (festgehalten 2026-11-22).

## Context

Der Cloud-Agent arbeitet in einem filternden Vertrauensraum: Er darf nur
sehen, was dieser Raum zulässt (bestätigte Einstufung, zugelassene
Stufe). Bis Teil B hatte der Cloud-Container den ganzen Wissensbaum als
Ordner und filterte erst beim Antworten. Ein Fehler im Filter oder ein
Einbruch in den Container hätte den geschlossenen Bestand offengelegt.

Der Cloud-Agent soll trotzdem Wissen beitragen können, ohne bestehende
Abschnitte direkt zu ändern.

### Out of Scope

Welche Abschnitte ein Raum zulässt (`trust-spaces.md`, ADR 0009) und wie
gesucht wird (ADR 0004) regelt dieser Entscheid nicht.

## Decision

1. **Kein Ordner.** Der Cloud-Container bekommt keinen Ordner des
   Wissensbaums; er startet nicht, wenn er einen hat.
2. **Zugriff einstellbar** (in `trust-spaces.md` und am Container):
   - `write_only` (Voreinstellung): Der Endpunkt schreibt nur, in sein
     eigenes Eingangs-Repo; seine Datenbank `cloud` bleibt leer.
   - `read_write`: Er liest den gefilterten Bestand aus der Datenbank
     `cloud`. Dort steht nur der Text der zugelassenen Abschnitte.
3. **Zwei Absicherungen im Indexdienst** (bei `read_write`):
   - Absicherung 1: Jede Zeile und jede Kante wird vor dem Schreiben ein
     zweites Mal geprüft, unabhängig vom ersten Filter. Eine Kante zu
     einem nicht zugelassenen Abschnitt kommt nicht hinein.
   - Absicherung 2: Jede Nacht gleicht der Indexdienst die Datenbank
     `cloud` mit git ab und löscht, was nicht hineingehört.
4. **Bestehendes ändert der Cloud-Agent nur über einen Vorschlag**, den
   ein Mensch übernimmt.
5. **Eingangs-Repo.** Was die Cloud schreibt, landet in einem eigenen
   git-Repo. Der Server des Editors übernimmt jede neue Datei selbst ins
   Haupt-Repo, in Quarantäne. Befreien, Bestätigen, Verwerfen, Obergrenze,
   Verfall laufen wie beim Nur-Schreib-Endpunkt. Im geschlossenen Bereich
   führt niemand git im Eingangs-Repo aus; gelesen wird es nur mit
   `git fetch` in eine eigene Kopie.
6. **Nur von innen nach aussen.** Der Cloud-Container ruft nichts im
   geschlossenen Bereich auf. Die Datenbank `cloud` liegt auf einem eigenen
   PostgreSQL-Server. Was der Cloud-Endpunkt zählen lassen will, schreibt
   er in sein Protokoll; der Indexdienst liest es von innen, zählt und
   schreibt nur Zahlen zurück. Das Löschen einer befreiten Datei im
   Eingangs-Repo ruft der Indexdienst auf (mit Token). Docker-Netze
   `inside` und `dmz` trennen die Bereiche.
7. Das Verzeichnis (ADR 0024, 0025) liest nur das Haupt-Repo, nie das
   Eingangs-Repo.

## Considered Options

- **Ganzer Ordner im Cloud-Container, Filter beim Antworten (bisher).**
  Verworfen: ein Fehler im Filter legt den geschlossenen Bestand offen.
- **Lesen über einen Aufruf nach innen.** Verworfen: jeder Weg nach innen
  ist ein Angriffsweg.
- **`read_write` als Voreinstellung.** Verworfen: im Zweifel streng.

## Consequences

- Ein Einbruch in den Cloud-Container erreicht höchstens den gefilterten
  Bestand, bei `write_only` gar keinen.
- Was die Cloud schreibt, steht in der git-Geschichte des Haupt-Repos,
  auch wenn es verworfen wird.
- Zählungen und Status für die Cloud kommen verzögert (höchstens 2 s
  Wartezeit, danach später abrufbar mit `get_delivery_status`).
- Neu zu entscheiden, wenn die Cloud bestehende Abschnitte direkt ändern
  soll oder der filternde Raum ohne eigenen Datenbankserver laufen muss.

## References

- [`entwurf/cloud-endpunkt-und-verzeichnis.md`](../graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md) Teil B (§2), Entscheide
  1, 2, 13 bis 15, 22 bis 27.
- `packages/mcp-server/src/inbox/`, `src/indexer/cloud-guard.ts`,
  `src/indexer/indexer.ts` (`reconcile`), `docker/check-separation.sh`,
  `compose.yaml`.
