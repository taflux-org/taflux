# ADR 0007 — Ein Indexdienst schreibt die Suchdatenbanken, die Endpunkte lesen nur

## Status

Accepted, 2026-11-16 (Grundsatz am 2026-11-14 vorentschieden). Die Zeilen im
Betriebsprotokoll sind superseded by [ADR 0112](0112-the-audit-log-records-no-searches-and-nothing-git-already-holds.md).

## Context

Nach ADR 0003 baute jeder Endpunkt (Editor, lokaler Agent, Cloud-Agent) seinen
Index beim Start selbst, rechnete alle Embeddings neu und schrieb nach jeder
eigenen Änderung in seine Datenbank. Daraus folgten drei Probleme:

- **Jeder Start kostete alle Embeddings**, bei einem Modell mit 4 Milliarden
  Parametern und einem grossen Bestand Stunden.
- **Der Cloud-Agent sah neue Texte erst nach einem Neustart**, weil er seinen
  Index nur beim Start baute.
- **Der Cloud-Agent hielt den ganzen geheimen Bestand im Arbeitsspeicher.**
  Um zu zählen, wie viele passende Abschnitte sein Vertrauensraum zurückhält,
  baute er einen vollständigen geschlossenen Index in seinem eigenen Prozess
  — ein Prozess mit Weg nach draussen hatte alles.

### Out of Scope

- Wer welche Notizdateien auf der Platte hat: Dieser Entscheid regelt nur
  die Suchdatenbanken, nicht, welche Werkzeuge der Endpunkte Dateien lesen.
- Zugriffsrechte je Person (Row-Level Security nach Leserkreis) regelt
  dieser Entscheid nicht.
- Der Betrieb ohne Postgres (Entwicklung, Tests): Dort gibt es keinen
  Indexdienst; jeder Prozess baut seinen SQLite-Index selbst (ADR 0003).

## Decision

1. **Ein Indexdienst (`taflux-indexer`) im geschlossensten Bereich** liest
   die Notizen und schreibt als einziger die Suchdatenbanken. Er füllt jede
   Datenbank mit genau dem, was ihr Vertrauensraum zulässt (`spaceAdmits`,
   unverändert verwendet).
2. **Er liest den committeten Stand über git** (`git show`, `git ls-tree`),
   nicht den Arbeitsordner. Ein Schreibvorgang, der noch läuft oder
   zurückgenommen wurde, erreicht nie eine Datenbank.
3. **Die Endpunkte lesen nur.** Ihre Datenbankrolle darf nur lesen
   (`taflux_closed`, `taflux_cloud`); der Indexdienst hat eine eigene Rolle
   (`taflux_indexer`), der beide Datenbanken gehören.
4. **Wann er liest:**
   - Nach jedem Commit meldet der schreibende Endpunkt «geändert», aus
     `SystemGit.commit` und ohne auf Antwort zu warten. Der Indexdienst
     sammelt 2 Sekunden lang (Debounce) und liest dann.
   - Zusätzlich prüft er alle 5 Minuten selbst (für `git pull`, Commits im
     Terminal, verlorene Meldungen), beim Start und auf «neu einlesen».
5. **Nur Geändertes (incremental).** Je Datenbank merkt er sich «eingelesen
   bis Commit X» (`taflux_meta.indexed_commit`) und liest nur, was
   `git diff --name-status` seither nennt, Löschungen und Umbenennungen
   eingeschlossen. Merker und Zeilen wechseln in **einer** Transaktion. Bei
   einer Änderung unter `schema/` oder an einem Bundle-Manifest liest er
   alles neu.
6. **Embedding Cache** in der geschlossensten Datenbank (Tabelle
   `embeddings`). Schlüssel: Hash des Texts, den das Modell bekommt, plus
   Modell, plus Version der Aufbereitung (nicht der Bestätigungs-Hash). Ein
   Text, den das Modell schon gesehen hat, wird nie wieder geschickt; die
   zweite Datenbank bekommt alle Vektoren aus dem Cache. «Vektoren neu
   berechnen» leert ihn für das aktuelle Modell.
7. **Zählungen, die den geschlossenen Index brauchen, beantwortet der
   Indexdienst:** zurückgehaltene Abschnitte, verborgene Ausnahmen und
   Widersprüche, `classify`. Der Endpunkt schickt nur die Anfrage; zurück
   kommen **nur eine Zahl bzw. eine Stufe**. Die Abschnitts-IDs schreibt der
   Indexdienst selbst ins Betriebsprotokoll (audit log), im geschlossenen
   Bereich.
8. **Fehler zeigen sich als «nicht geprüft», nie als «nichts gefunden»:**
   Kann eine Zählung nicht laufen, meldet sie `checked: false`. Für die
   verborgenen Ausnahmen und Widersprüche, die nur ins Betriebsprotokoll
   gehen, schreibt der Endpunkt dann eine Zeile mit `checked: false`, ohne
   Abschnitts-IDs. `classify` antwortet im Fehlerfall mit der
   geschlossensten Stufe.
9. **Schnittstelle nur im internen Netz**, mit gemeinsamem Schlüssel
   (`TAFLUX_INDEXER_TOKEN`): `/changed`, `/reindex`, `/reembed`,
   `/withheld`, `/precedence`, `/classify`, `/status`.

## Considered Options

**Jeder Endpunkt schreibt seine Datenbank selbst** (Stand bis 2026-11-16).
Siehe Context.

**Ein git-Hook (`post-commit`) als Auslöser.** Liegt nur in einer
Arbeitskopie, wird nicht mitversioniert und geht beim Klonen verloren.
`SystemGit.commit` erfasst jeden Commit, den taflux macht, an einer Stelle.

**Nur regelmässig prüfen, z. B. alle 2 Sekunden (Polling).** Ständige Last
ohne Anlass; die Meldung nach dem Commit ist schneller und billiger.

**Für die Zählung eine Schattentabelle in der Cloud-Datenbank** (nur IDs und
Vektoren der nicht zugelassenen Abschnitte). Vektoren lassen Rückschlüsse auf
den Text zu, und BM25 bräuchte den Text selbst.

**Ein Fehler zählt als 0.** So war es bis 2026-11-16 bei den verborgenen
Ausnahmen und Widersprüchen; im Betriebsprotokoll sah ein Ausfall dann aus
wie «nichts verborgen».

## Consequences

- Ein gerade gespeicherter Text erscheint in der Suche erst, wenn der
  Indexdienst ihn eingelesen hat: meist nach wenigen Sekunden, bei neuem
  Text so lange, wie das Modell für den Vektor braucht. Dafür sehen alle
  Endpunkte neue Texte ohne Neustart.
- Verweise, deren anderes Ende in einer Datenbank fehlt, werden beim Lesen
  ausgeblendet statt als «ins Leere» angezeigt; sonst sähe ein Vertrauensraum
  die ID eines Abschnitts, den er nicht zulässt. Gespeichert bleiben sie,
  damit sie wieder erscheinen, sobald das andere Ende da ist.
- Fällt der Indexdienst aus, suchen die Endpunkte im zuletzt eingelesenen
  Stand weiter; die Zählungen melden «nicht geprüft».
- Der Indexdienst hält alle Notizen und Schreibrechte auf alle
  Suchdatenbanken; er gehört darum in den geschlossensten Bereich und hat
  keinen Port nach aussen.
- Ein Schlüssel für alle Endpunkte: Ein Endpunkt, der nur suchen soll,
  könnte damit auch «neu einlesen» auslösen.
- Eine Installation von vor 2026-11-16 braucht einmal neue Rollen in der
  Datenbank; der Index wird dabei neu gebaut.

## References

- Code: `packages/mcp-server/src/indexer/` (`indexer.ts`, `service.ts`,
  `client.ts`, `git-tree-fs.ts`), `bin/indexer.ts`, `git-adapter.ts`
  (`onCommit`, `diffNameStatus`), `tools/context.ts`;
  `packages/retrieval/src/embedding-cache.ts`; `compose.yaml` (Dienst
  `taflux-indexer`)
- Rollen in der Datenbank und Nachrüsten einer bestehenden Installation:
  Kopfkommentar von `docker/postgres/roles.sh`
- Tests: `packages/mcp-server/test/indexer.test.ts` (mit
  `TAFLUX_TEST_PG_URL`), `test/hidden-precedence-unchecked.test.ts`
- Entwurf: [`entwurf/datenbank-und-skalierung.md`](../entwurf/datenbank-und-skalierung.md) §5, §6, §7a, §10c
