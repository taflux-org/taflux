# ADR 0023 — Der Server des Editors startet den Prüfzyklus täglich, mit einer Obergrenze je Bundle; der Suchindex braucht keinen festen Takt

## Status

Accepted, 2026-11-19. Punkte 9 bis 12 superseded by ADR 0030 (SQLite
entfernt; der Indexdienst liest jeden Commit).

## Context

### Der Prüfzyklus

Das Konzept (Abschnitt «Veraltung: ereignisgesteuert, quellgesteuert,
rollierend») verlangt einen rollierenden Prüfzyklus (rolling review cycle).
Rollierend heisst: Lauf für Lauf kommen die ältesten überfälligen
Abschnitte zur Prüfung. Ein Abschnitt ist überfällig, wenn seine
letzte Bestätigung älter ist als sein Prüfintervall (`stale_after` liegt in
der Vergangenheit). Der Lauf öffnet ihn wieder zur Prüfung
(`reopened.reason: interval`). Dann gilt er als unbestätigt: Er verschwindet
aus jedem filternden Vertrauensraum, zum Beispiel aus dem Index für die Cloud,
bis eine Person ihn wieder bestätigt.

Wie viele Abschnitte ein Lauf öffnet, hängt davon ab, wie viele noch offen
sind. Ohne diese Regel würde ein täglicher Lauf, bei dem niemand prüft, Tag
für Tag weitere Abschnitte aus der Cloud nehmen, bis keiner mehr übrig ist.

### Der Suchindex mit SQLite

Wie oft soll `rebuild_index` laufen:

- **Mit PostgreSQL** (Vorgabe im Compose) ist das seit ADR 0007 gelöst: Der
  Indexdienst liest jeden Commit ein und aktualisiert die Datenbanken aller
  Vertrauensräume.
- **Mit SQLite** (Entwicklung, Tests) hat jedes laufende taflux-Programm
  seinen eigenen Index. Es baut ihn beim Start und schreibt danach nur die
  Änderungen hinein, die es selbst macht (inkrementell).
  Beispiel: Andrea ändert im Editor den Abschnitt «Spesen». Der Index
  des Editor-Servers kennt den neuen Text. Der Index des Servers für den
  lokalen Agenten kennt ihn nicht; der Agent findet bis zu einem Neustart
  den alten Text.

### Begriffe

- **Server des Editors:** das taflux-Programm, mit dem der Editor im
  Browser spricht. Im Compose ist das der Dienst `taflux-editor`; von Hand
  gestartet ist es der Prozess mit `TAFLUX_ACTOR=human` und
  `TAFLUX_TRANSPORT=http`. Daneben gibt es Server für Agenten
  (`TAFLUX_ACTOR=agent`), die nur Agenten bedienen.

### Out of Scope

- Welches Prüfintervall ein Abschnitt hat, regelt dieser Entscheid nicht
  (Vokabular, Datei, Abschnitt).
- Die Ansicht «Zur Prüfung» und ihren Stichtag regelt dieser Entscheid
  nicht.
- Andere Gründe, einen Abschnitt wieder zu öffnen (geänderte Quelle,
  Nachbar, Hinweis, Kante, Überschrift, Anfrage einer Person), regelt
  dieser Entscheid nicht.

## Decision

### Prüfzyklus

1. **Wer startet ihn, wann:** Der Server des Editors, einmal täglich zu
   einer einstellbaren Uhrzeit. Eingeschaltet mit `TAFLUX_REVIEW_CYCLE=on`,
   Uhrzeit `TAFLUX_REVIEW_CYCLE_AT` (Vorgabe 03:00, in der Zeitzone des
   Prozesses). Er wartet dafür auf dieselbe Schreibsperre (ADR 0006) wie
   jedes Speichern einer Person; die beiden kommen sich also nie in die
   Quere. Ein Lauf, der verpasst wurde, weil der Server aus war, wird nicht
   nachgeholt.
2. **Nie ein Server für Agenten:** Ein Server mit `TAFLUX_ACTOR=agent` und
   `TAFLUX_REVIEW_CYCLE=on` startet nicht, stattdessen Fehlermeldung.
3. **Wie viele öffnet ein Lauf:** so viele, dass in jedem Bundle höchstens
   `TAFLUX_REVIEW_CYCLE_CAP` Abschnitte offen sind (Vorgabe 10). Gezählt
   werden nur Abschnitte, die der Zyklus selbst geöffnet hat und die seither
   niemand bestätigt hat. Beispiel: Im Bundle `vorlagen` sind 25 Abschnitte
   überfällig. Der erste Lauf öffnet 10. Prüft niemand, öffnet der zweite
   Lauf keinen. Bestätigt jemand 4, öffnet der nächste Lauf 4.
4. **Warum je Bundle:** Jedes Bundle hat eigene Personen, die bestätigen
   dürfen (Rolle confirmer). Mit einer
   Obergrenze für das ganze Repository hielte ein Team, das nicht prüft, den
   Zyklus für alle anderen an.
5. **Warum nur, was der Zyklus geöffnet hat:** Neue und importierte
   Abschnitte sind auch unbestätigt. Zählten sie mit, hielte ein grosser
   Import den Zyklus monatelang an, obwohl die Teams fleissig prüfen.
6. **Spur im Audit-Log:** Jeder Lauf schreibt eine Zeile `review_cycle`,
   auch ein Lauf, der nichts öffnet. Sie nennt Bundles und Zahlen, keine
   Abschnitte und keinen Text.
7. **Von Hand:** Das Werkzeug `run_review_cycle` (nur admin, nur für
   Menschen) zeigt mit `dry_run` je Bundle, was ein Lauf jetzt öffnen würde,
   oder lässt ihn sofort laufen. Im Editor: Einstellungen, «Prüfrhythmus»,
   Bereich «Rollierender Prüfzyklus» mit «Vorschau» und «Jetzt laufen
   lassen». «Jetzt laufen lassen» geht erst nach einer Vorschau, die etwas
   öffnen würde.

### Suchindex

8. **Mit PostgreSQL bleibt es, wie es ist:** Der Indexdienst liest jeden
   Commit (ADR 0007). Ein fester Takt für `rebuild_index` ist nicht nötig.
9. **Mit SQLite fragt der Server vor einer Suche git nach neuen Commits:**
   - Vor jeder Benutzung des Index fragt der Server git nach dem neuesten
     Commit, höchstens alle 2 Sekunden.
   - Ist es der Commit, den der Index zuletzt gelesen hat, geschieht nichts.
   - Ist er neu, fragt der Server git, welche Dateien sich seither geändert
     haben, und liest diese Notizen in seinen Index ein.
   - Wurde eine Notiz gelöscht oder umbenannt, oder haben sich Schema,
     Manifeste oder Vertrauensräume geändert, baut er den Index ganz neu auf.
     Das ist selten und immer richtig.
   - Im Beispiel findet der Agent den neuen Text von Andrea spätestens
     2 Sekunden nach ihrem Speichern.
10. **Warum höchstens alle 2 Sekunden:** Jede Frage an git startet ein
    Programm, auch wenn sich nichts geändert hat. Im Lasttest
    (`test:load`, kleiner Bestand, 2026-11-19), Median (p50: die Hälfte
    der Suchen ist schneller) einer Suche:

    | | eine Suche | acht gleichzeitig |
    | --- | --- | --- |
    | ohne Frage an git (vorher) | 14 ms | 60 ms |
    | Frage vor jeder Suche | 23 ms | 121 ms |
    | höchstens alle 2 Sekunden | 17 ms | 76 ms |

    2 Sekunden sind dieselbe Wartezeit, die der Indexdienst nach einem
    Commit einhält, bevor er liest.
11. **Eigene Commits nicht doppelt einlesen:** Speichert ein Server selbst,
    schreibt er die Änderung sofort in seinen eigenen Index. Ohne weitere
    Regel sähe die nächste Frage an git den Commit als neu, und der Server
    läse dieselbe Notiz ein zweites Mal ein. Mit einem echten Embedding-Modell
    hiesse das: ihre Vektoren noch einmal berechnen, und zwar während der
    nächsten Suche. Darum meldet git jedem Server dessen eigene Commits
    (`onCommit`, mit dem Commit davor). Liegt ein eigener Commit direkt auf
    dem Commit, den der Index zuletzt gelesen hat, gilt er als gelesen. Hat
    dazwischen ein anderer Prozess committet, gilt das nicht; dann liest der
    Server beide ein, die eigene Notiz also ausnahmsweise doppelt.
12. **Zwei Vertrauensräume beim Kunden nur mit PostgreSQL und Indexdienst.**
    SQLite bleibt für Entwicklung, Tests und die Einzelperson (ADR 0016).

## Considered Options

- **Ein Cron-Dienst im Compose, der einen Befehl aufruft.** Verworfen: ein
  weiterer Prozess mit Schreibzugriff auf den Ordner, für dasselbe
  Ergebnis.
- **Der Indexdienst startet den Zyklus.** Verworfen: Er liest nur (ADR 0007)
  und verlöre genau diese Eigenschaft.
- **Nur von Hand.** Verworfen: Ein Zyklus, den man vergessen kann, findet
  stille Veraltung nicht.
- **Eine Obergrenze für das ganze Repository.** Verworfen (Punkt 4).
- **Alle unbestätigten Abschnitte zählen.** Verworfen (Punkt 5).
- **Ein fester Takt für `rebuild_index`, z. B. stündlich.** Verworfen: bis
  zum nächsten Lauf veraltet, und ein ganzer Neuaufbau kostet bei grossen
  Beständen Minuten.
- **Git vor jeder Suche fragen.** Verworfen nach dem Lasttest (Punkt 10).

## Consequences

- **Was besser wird:**
  - Überfällige Abschnitte kommen von selbst zur Prüfung.
  - Ein filternder Vertrauensraum (zum Beispiel die Cloud) verliert nur
    wenige Abschnitte, und nur vorübergehend: je Bundle höchstens so viele,
    wie die Obergrenze erlaubt (Vorgabe 10), bis jemand sie wieder
    bestätigt.
  - Keine Art von Suchindex braucht einen festen Takt.
- **Was es kostet:**
  - Mit SQLite kostet eine Suche höchstens alle 2 Sekunden einen Aufruf von
    git.
  - Eine Änderung eines anderen Prozesses ist etwa 2 Sekunden lang noch
    nicht auffindbar, mit SQLite und mit PostgreSQL. Bei PostgreSQL war das
    schon vorher so: Der Indexdienst wartet nach einem Commit 2 Sekunden,
    bevor er liest; einen Commit an taflux vorbei findet er erst bei seiner
    eigenen Nachschau, spätestens nach 5 Minuten (ADR 0007).
- **Was zu wissen ist:**
  - Die Uhrzeit gilt in der Zeitzone des Prozesses; ein Container ohne
    `TZ` rechnet in UTC (03:00 UTC ist 04:00 Schweizer Winterzeit).
  - Laufen zwei Server des Editors auf demselben Ordner, zum Beispiel zwei
    Container für mehr Last, starten beide den Zyklus. Wegen der
    Schreibsperre laufen die beiden nacheinander. Wegen der Obergrenze
    öffnet der zweite nur, was der erste übrig liess.
- **Neu zu entscheiden, wenn:**
  - eine Installation ohne Server des Editors läuft, nur mit Servern für
    Agenten. Dann startet niemand den Zyklus.
  - sich eine feste Obergrenze je Bundle für sehr ungleich grosse Bundles
    als unpassend erweist.

## References

- [`graveyard/entwurf/pruefzyklus-und-indextakt.md`](../graveyard/entwurf/pruefzyklus-und-indextakt.md) (Entwurf, Beispiele)
- `packages/knowledge-store/src/lifecycle.ts` (`selectDue`),
  `packages/mcp-server/src/review-cycle.ts`,
  `packages/mcp-server/src/operations/runs.ts` (`reviewCycleOp`),
  `packages/mcp-server/src/tools/context.ts` (Fragen an git bei SQLite,
  `ownCommit`), `packages/mcp-server/src/git-adapter.ts` (`onCommit`),
  `packages/editor/src/panels/SettingsModal.tsx` (`ReviewCycleSetting`)
- Tests: `knowledge-store/test/derive.test.ts`,
  `mcp-server/test/review-cycle.test.ts`, `mcp-server/test/roles.test.ts`,
  `mcp-server/test/sqlite-catch-up.test.ts`,
  `editor/test/review-cycle-setting.test.tsx`
- ADR 0006, 0007, 0014, 0016
