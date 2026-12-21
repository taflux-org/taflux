# ADR 0025 — Verzeichnis und Suchindex sind Zwischenspeicher aus git: Marker, Abgleich, Formatnummer; jederzeit aus git neu aufzubauen

## Status

Accepted, 2026-11-21. Punkt 2 (Vergleich aller Dateien nach jedem kleinen
Lauf) superseded by
[ADR 0064](0064-rollierende-konsistenzpruefung-je-bundle.md), 2026-11-30:
nach einem kleinen Lauf nur die geschriebenen Bundles.

## Context

Die Wahrheit sind die Notizen in git. Verzeichnis (directory) und Suchindex
in PostgreSQL schreibt nur der Indexdienst daraus (ADR 0003, 0007). Seit
ADR 0024 zeigt der Editor seine Listen aus dem Verzeichnis, seit Schritt 10
stehen dort auch berechnete Werte, etwa ob und warum ein Abschnitt auf die
Prüfliste gehört.

Wie ein Zwischenspeicher falsch werden kann:

1. Ein Commit ist da, der Indexdienst hat ihn noch nicht gelesen.
2. Eine Zeile weicht von ihrer Datei ab (abgebrochener Lauf, Hand an der
   Datenbank).
3. Der Code ändert, was er aus einer Datei berechnet. Die alten Zeilen
   passen nicht mehr, obwohl sich keine Datei geändert hat. Kein Vergleich
   mit git merkt das.
4. Ein Lauf schreibt, während ein Endpunkt liest.

### Out of Scope

Schreiben in git regelt ADR 0026. Die Konsistenzprüfung regelt ADR 0027.

## Decision

1. **Marker.** Verzeichnis und jeder Suchindex merken sich den Commit, den
   sie zuletzt gelesen haben. Zeilen und Marker schreibt der Indexdienst in
   einer Transaktion. Ist der Marker älter als der neueste Commit, liest
   der Server für die Listen die seither geänderten Dateien von der Platte
   (git diff Marker..HEAD) und lässt gelöschte weg. Er liest den Marker vor
   den Zeilen, sonst könnte ein Lauf fehlen, der dazwischen fertig wird.
2. **Abgleich mit git.** Beim Start und nach jedem kleinen Lauf vergleicht
   der Indexdienst jede Datei im Verzeichnis über ihre Prüfsumme in git
   (blob id) und liest abweichende neu ein (§8 Regel 3).
3. **Formatnummer** (`CATALOG_LAYOUT`). Das Verzeichnis trägt die Nummer
   des Formats, in dem seine Zeilen geschrieben wurden; der Code kennt die
   Nummer, die er erwartet. Weichen sie ab, verweigert der Server die
   Listen (ADR 0024, Punkt 5), und der Indexdienst liest alles neu ein. Wer
   ändert, was das Verzeichnis speichert oder wie es berechnet wird,
   erhöht die Nummer. Ein Test hält die gespeicherten Prüfgründe für jeden
   Fall fest und verlangt sonst die höhere Nummer
   (`review-facts-layout.test.ts`).
4. **Neu aufbauen.** «Index neu bauen» (`rebuild_index`) liest Suchindex
   und Verzeichnis ganz neu aus git. Damit ist jeder Fehler eines
   Zwischenspeichers behebbar, ohne eine Notiz zu ändern.
5. **Nur lesbare Bundles.** Jede Abfrage, die Abschnitte liest, nennt die
   lesbaren Bundles (`bundle_id = ANY(…)`) oder steht mit Grund auf der
   Liste des Stolperdraht-Tests (ADR 0022).

## Considered Options

- **Listen immer aus den Dateien.** Verworfen: zu langsam (ADR 0024).
- **Verzeichnis ohne Formatnummer, nur Abgleich über Prüfsummen.**
  Verworfen: merkt Fall 3 nicht; falsche Listen ohne Hinweis.
- **Bei neuer Formatnummer die Listen halb zeigen.** Verworfen: lieber
  «noch nicht bereit» als halb richtig.

## Consequences

- Ein Fehler im Zwischenspeicher zeigt höchstens den Stand eines älteren
  Commits, nie erfundenen Inhalt, und ist mit «Index neu bauen» behoben.
- Wer die Berechnung ändert und die Formatnummer nicht erhöht, wird vom
  Test angehalten; die Konsistenzprüfung (ADR 0027) findet es im Betrieb.
- Eine neue Formatnummer kostet ein ganzes Neu-Einlesen (ADR 0028).
- Neu zu entscheiden, wenn der Text der Notizen in der Datenbank zur
  Wahrheit werden soll ([`further_dev/text-nur-einmal-in-der-datenbank.md`](../further_dev/text-nur-einmal-in-der-datenbank.md)).

## References

- `packages/retrieval/src/catalog.ts` (`CATALOG_LAYOUT`, `apply`),
  `packages/mcp-server/src/directory.ts` (`since`, `reviewSource`, `lists`),
  `packages/mcp-server/src/indexer/indexer.ts` (`catalogPass`).
- [`entwurf/cloud-endpunkt-und-verzeichnis.md`](../graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md) §8, §9.
- Tests: `mcp-server/test/review-from-directory.test.ts`,
  `review-facts-layout.test.ts`, `directory.test.ts`.
