# ADR 0065 — Betriebsmeldungen für Admins mit einem Bericht, den der Admin selbst weitergibt

## Status

Accepted, 2026-11-30, vom Nutzer so entschieden (Schritt 4 der Skalierung,
Gespräch vom 2026-11-30: den sieben Empfehlungen gefolgt, ohne den Knopf
für einen Issue-Tracker).

## Context

Rückfälle auf `git commit` (ADR 0062) und Funde der rollierenden
Konsistenzprüfung (ADR 0064) standen nur im Protokoll der Container. Ein
Admin erfuhr nicht davon, und die Entwickler erfuhren nur davon, wenn er
die Protokolle las und weitergab. Einzelheiten im Entwurf
[`graveyard/entwurf/betriebsmeldungen.md`](../graveyard/entwurf/betriebsmeldungen.md).

### Out of Scope

- Senden von taflux aus, in welcher Form auch immer.
- Meldungen aus dem Eingangs-Repository eines filternden Raums.

## Decision

1. **Kennungen** in `knowledge-store/src/reasons.ts` (`OPERATIONAL_NOTICES`), je mit
   Schwere (`error`: Fehler in taflux; `hint`: langsamer als nötig;
   `knowledge`: Fehler im Wissensbestand) und Werten; Text `ops.<Kennung>`
   in vier Sprachen. Ein neues Ereignis ist eine neue Kennung.
2. **Erste Meldungen:** `ops_tree_refused` und `ops_check_differs` als
   Fehler; jeder andere Rückfall auf `git commit` als Hinweis mit den
   gemessenen Kosten; `ops_doubled_id` zum Wissensbestand. Abgelehnte neue
   Namen sind keine Meldung.
3. **Speichern:** jeder Prozess in `.taflux/meldungen/<Datum>.jsonl`,
   höchstens eine Zeile je Meldung und Stunde mit der Zahl seither; nicht in
   git (`.git/info/exclude`, ausser `.gitignore` nennt `.taflux/`); 90 Tage.
   Nie ein Fehler des Schreibvorgangs, wenn eine Meldung nicht geschrieben
   werden kann.
4. **Lesen und Erledigt:** `list_operational_notices` und `mark_operational_notice_done`,
   nur für die Rolle admin. «Erledigt» hält den Zeitpunkt fest, keine
   Person; eine Meldung danach öffnet sie wieder.
5. **Pfade** nur, wo der Admin das Bundle lesen darf; im Bericht nur auf
   Wunsch (`with_paths`).
6. **Bericht:** Text auf Englisch für die Entwickler. Der Admin kopiert
   oder lädt ihn herunter und meldet sich selbst. taflux sendet nichts.
7. **Editor:** Punkt «Betriebsmeldungen» in den Einstellungen, eine Zahl
   der offenen Meldungen dort und am Zahnrad, nur für Admins.

## Considered Options

- **Automatisch an die Entwickler senden.** Verworfen: Daten aus dem
  Betrieb eines Kunden verlassen das Haus nur durch einen Menschen.
- **Knopf «Im Issue-Tracker melden»** mit einer Adresse aus
  `TAFLUX_REPORT_ISSUE_URL`. Verworfen (Nutzer, 2026-11-30): Der Admin soll
  sich direkt melden, per E-Mail, Telefon oder auf anderem Weg; der Bericht
  dient als Vorlage.
- **Jede Meldung als eigene Zeile.** Verworfen: Ein Hook liesse die Datei
  mit jedem Commit wachsen.
- **Meldungen in der Datenbank.** Verworfen: Der Server liest die Datenbank
  nur; der Ordner `.taflux/` ist für Server und Indexdienst beschreibbar,
  wie beim Audit-Log.
- **Pfade immer zeigen.** Verworfen: Ein Admin sieht jedes Bundle, nicht
  dessen Inhalt (ADR 0014); ein Dateiname kann Inhalt verraten.

## Consequences

- Ein Admin sieht, warum Schreibvorgänge langsamer sind und ob ein
  Zwischenspeicher von git abwich, ohne die Protokolle zu lesen.
- Die Entwickler bekommen einen Bericht mit Versionen und Zahlen, ohne
  Pfade, es sei denn, der Admin gibt sie mit.
- Neue Ereignisse brauchen nur eine Kennung und ihre Texte.

## References

- `packages/mcp-server/src/operational-notices.ts`, `tools/operational-notices.ts`,
  `git-adapter.ts` (`noteOperationalWithIndex`), `indexer/indexer.ts`
  (`checkBundleLocked`), `version.ts`
- `packages/editor/src/panels/OperationalNoticesPanel.tsx`, `lib/operational-notices.ts`,
  `panels/SettingsModal.tsx`, `App.tsx`
- Tests: `packages/mcp-server/test/operational-notices.test.ts`,
  `rolling-check.test.ts`, `packages/editor/test/operational-notices.test.tsx`
