# ADR 0024 — Die Listen des Editors kommen seitenweise vom Server, aus dem Verzeichnis; beim Start lädt der Editor keine Notiz und keine ganze Liste

## Status

Accepted, 2026-11-21.

## Context

Bis Schritt 10 las der Editor beim Start jede Notiz (`list_notes`, dann
`read_note` für jede Datei) und rechnete im Browser: die Ergebnisliste, die
Prüfliste, die Zahlen der Startseite, den Ordnerbaum, die Kanten, die in
eine Notiz hineinzeigen. Dazu lud er beim Start und nach jedem Speichern die
ganze Prüfliste (`list_review_queue`). Gemessen 2026-11-21 (Server im
Testprozess, 2 Kerne):

- erste Anzeige bei 2 000 Notizen 141 s, bei 20 000 Notizen 76 min;
- die ganze Prüfliste bei 2 000 Notizen 5,1 s, weil sie jede Datei las.

Das Verzeichnis (directory) gibt es seit Schritt 6: eine Tabelle je Notiz,
Abschnitt, Kante und Begriff in PostgreSQL, die der Indexdienst aus git
schreibt (ADR 0007). Es weiss, was die Listen zeigen.

Rahmen: Der Leserkreis gilt auch hier (ADR 0009, 0010): jede Liste nur aus
den Bundles, die die Person lesen darf. Die Datei bleibt die Wahrheit (ADR
0025).

### Out of Scope

Was ein Agent liest (`search_knowledge`, `read_note`, `list_review_queue`)
regelt dieser Entscheid nicht. Wie schnell die Listen sein müssen, regelt
ADR 0029.

## Decision

1. Der Editor fragt seine Listen beim Server, eine Seite zu 100 Zeilen
   (`find_sections`, Knopf «Weitere laden (… übrig)»). Gefiltert, sortiert
   und geteilt wird auf dem Server, aus dem Verzeichnis.
2. Die Zahlen der Startseite gibt `directory_overview`: Notizen, Ordner,
   Arten, Text an taflux vorbei, zuletzt bestätigt, und für die Prüfung die
   wartenden Abschnitte, die zurückgehaltenen Importe und die Notizen im
   Eingang. Die Zahlen sind genau, ohne Obergrenze.
3. Eine Notiz öffnet `note_context`: die Notiz aus ihrer Datei, dazu was
   andere Notizen über sie speichern (Kanten in beide Richtungen, Links,
   Widersprüche) und ihre wartenden Abschnitte.
4. Beim Start und nach dem Speichern lädt der Editor keine Notiz und keine
   ganze Liste. Ein Prüfdurchgang fragt nach jedem Neuladen nur, welche
   seiner Einträge noch warten (`find_sections` mit `sections`). Das
   Fenster «Einordnen» lädt seine Liste selbst, wenn es geöffnet wird.
5. Ist das Verzeichnis nicht bereit (kein Lauf des Indexdienstes, falsche
   Formatnummer, Datenbank nicht erreichbar), verweigert der Server die
   Listen (`directory_unavailable`). Der Editor sagt «Die Liste ist noch
   nicht bereit …» und fragt alle 5 s wieder (Entscheid 32).
6. Hat das Verzeichnis den neuesten Commit noch nicht gelesen, liest der
   Server die seither geänderten Dateien von der Platte; die Liste sagt
   «zeigt die neuesten Änderungen vielleicht noch nicht» (`behind`). Nach
   dem eigenen Speichern wartet sie bis 5 s auf den eigenen Commit
   (`fresh`).
7. Nicht committete Änderungen stehen nicht in den Listen (Entscheid 34);
   die offene Notiz zeigt die Datei und sagt, dass sie nicht committet ist
   (ADR 0026).
8. Die Wortsuche faltet Text und Suchwort gleich (Unicode NFC,
   Kleinschreibung) und sortiert mit der ICU-Sortierung (Entscheid 33), auch
   für deutsche und französische Sonderzeichen, zusammengesetzt oder
   zerlegt geschrieben.

## Considered Options

- **Alles laden und im Browser rechnen (bisher).** Verworfen: wächst mit
  dem Bestand, bei 2 000 Notizen über zwei Minuten bis zur ersten Anzeige.
- **Zahlen begrenzen («mehr als 100»).** Erwogen, solange die Zahl teuer
  war. Verworfen: die genaue Zahl kostet eine Zählung in der Datenbank,
  wenige Millisekunden.
- **Die Prüfliste weiter aus den Dateien rechnen.** Verworfen: jede Datei
  lesen, 5,1 s bei 2 000 Notizen. Stattdessen stehen die Prüfgründe im
  Verzeichnis (ADR 0025).

## Consequences

- Die erste Anzeige hängt kaum noch von der Grösse ab (2 000 Notizen:
  61–95 ms für Liste und Zahlen).
- Der Editor ist ohne Verzeichnis nicht benutzbar; er sagt es und wartet.
- Rechenregeln, die bisher im Browser lagen (Kategorien, Reihenfolge,
  Kanten nach innen), gibt es jetzt zweimal: auf dem Server und als
  Vergleichsrechnung der Tests. Tests halten beide auf der Demo gleich.
- Neu zu entscheiden, wenn eine Seite über 100 ms braucht (ADR 0029) oder
  der Editor ohne Netz arbeiten soll.

## References

- [`entwurf/cloud-endpunkt-und-verzeichnis.md`](../graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md) §0.2 (Entscheide 31–37),
  §3.6–§3.8.
- `packages/mcp-server/src/operations/find-sections.ts`,
  `operations/note-context.ts`, `tools/lists.ts`, `tools/notes.ts`.
- `packages/editor/src/lib/use-found-rows.ts`, `use-overview.ts`,
  `use-open-note.ts`, `use-editor-data.ts`.
- Tests: `editor/test/find-sections.integration.test.ts`,
  `editor/test/load-more.test.tsx`, `mcp-server/test/load/editor-start.load.ts`.
