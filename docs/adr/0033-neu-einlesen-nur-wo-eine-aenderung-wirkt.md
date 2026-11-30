# ADR 0033 — Eine Änderung an Vokabular, Rollen oder Einstellungen liest nur neu ein, was davon abhängt; Neu-Einlesen wird nicht aufgeschoben

## Status

Accepted, 2026-11-22. Supersedes ADR 0028, Punkt 2 (soweit er jede
Änderung unter `schema/` betrifft). Punkt 1, Zeile `schema/vocabulary.md`,
superseded by ADR 0034 (am selben Tag: eine Änderung am Vokabular schreibt
nur noch die Metadaten-Kopie). Punkt 1, Zeile Bundle-Manifest, superseded by
[ADR 0055](0055-voller-lauf-je-bundle-bei-einer-manifest-aenderung.md)
(2026-11-29: eine Änderung an einem Manifest liest nur dieses Bundle neu).

## Context

Nach ADR 0028 las der Indexdienst alles neu ein, sobald sich eine Datei
unter `schema/`, ein Bundle-Manifest oder die Datei der Vertrauensräume
änderte: bei 2 000 Notizen etwa 10 s, in denen neue Änderungen nicht in
Listen und Suche erscheinen. Wer längere Zeit das Vokabular pflegt, löst
das bei jedem Speichern aus.

Nachgesehen im Code (2026-11-22):

- Die Zeilen des Suchindex hängen nicht vom Vokabular ab: der Indexdienst
  baut sie ohne Vokabular (`entriesForNote`, `edgesForNote`). Rollen und
  Einstellungen (`schema/roles.md`, `schema/repo.md`) gehen weder in den
  Suchindex noch ins Verzeichnis ein; wer was lesen darf, wird bei jeder
  Anfrage bestimmt (ADR 0009, 0010).
- Das Verzeichnis hängt vom Vokabular ab: das Prüfintervall einer Art
  (`default_review_interval`) bestimmt `review_interval` und was daraus
  folgt.
- Die Kopie der Metadaten für einen Endpunkt ohne Ordner (`meta_files`)
  enthält den Text von Vokabular, Rollen, Einstellungen, Vertrauensräumen und
  Manifesten.

### Out of Scope

Wie ein Lauf liest und schreibt (ADR 0028, übrige Punkte) und wann der
Indexdienst läuft, regelt dieser Entscheid nicht.

## Decision

1. Was eine geänderte Datei auslöst:
   - Bundle-Manifest, Datei der Vertrauensräume, jede andere Datei unter
     `schema/`: alles neu, wie bisher;
   - `schema/vocabulary.md`: das Verzeichnis ganz neu und die Kopie der
     Metadaten; der Suchindex macht einen kleinen Lauf;
   - `schema/roles.md`, `schema/repo.md`: nur die Kopie der Metadaten.
2. Ein Neu-Einlesen wird nie aufgeschoben: kein Pausieren, keine Frage
   «jetzt oder heute Nacht», kein Neu-Einlesen nur auf Anfrage oder nach
   Plan.
3. Ob eine Abhängigkeit übersehen wurde, zeigt die Konsistenzprüfung (ADR
   0027): Sie rechnet Suchindex und Verzeichnis aus git und vergleicht.

## Considered Options

- **Neu-Einlesen steuern** (pausieren, beim Speichern fragen «jetzt oder
  heute Nacht», nur von Hand oder periodisch, den Text dafür aus der
  Datenbank). Verworfen vom Nutzer: solange aufgeschoben ist, zeigen Suche
  und Listen einen veralteten Stand; bei den Vertrauensräumen bliebe, was ein
  Raum nicht mehr zulassen darf, bis zum Neu-Einlesen in seiner Datenbank.
- **Jede Änderung unter `schema/` liest alles neu (bisher).** Verworfen:
  schreibt den ganzen Suchindex neu, ohne dass sich eine Zeile ändert.

## Consequences

- Gemessen 2026-11-22 (Demo plus erzeugte Notizen): eine Änderung am
  Vokabular braucht bei 200 Notizen 0,7 s, bei 2 000 Notizen 4,7 s statt
  eines ganzen Laufs (9–10 s); der Suchindex bleibt dabei unberührt, die
  Suche also sofort aktuell. Rollen und Einstellungen: ein kleiner Lauf.
- Eine Änderung an Manifesten oder Vertrauensräumen kostet weiter einen ganzen
  Lauf; das ändert in der Regel nur ein admin, selten.
- Neu zu entscheiden, wenn der Suchindex das Vokabular verwendet (dann
  gehört `vocabulary.md` wieder zu «alles neu»), oder wenn ein ganzer Lauf
  im Alltag stört.

## References

- `packages/mcp-server/src/operations/search-index.ts` (`structureEffect`),
  `src/indexer/indexer.ts` (`passFor`, `catalogPass`).
- Test: `mcp-server/test/consistency-check.test.ts` («a change to the
  vocabulary or the roles …», mit Gegenproben); Messung
  `mcp-server/test/load/editor-start.load.ts`.
