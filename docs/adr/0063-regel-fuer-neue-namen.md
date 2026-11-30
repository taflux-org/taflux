# ADR 0063 — Neue Datei- und Ordnernamen folgen einer Regel; ein belegter Name im Eingang wird abgelehnt

## Status

Accepted, 2026-11-30, vom Nutzer so entschieden (Gespräch vom 2026-11-30:
den fünf Empfehlungen gefolgt, die Regel um `_` erweitert; Umlaute als
`ae`, `oe`, `ue`).

## Context

Bis 2026-11-30 bildete nur das Fenster «Neue Notiz» im Editor seine Namen
nach einer Regel (`fileNameFor`, nur `a-z`, `0-9`, `-`). Alle anderen Wege
nahmen jeden Namen an:

- Ein Agent legt mit `create_section` eine neue Notiz an. Der Server behält
  davon nur den Dateinamen; den Ordner bestimmt `target_bundle` (die Notiz
  wartet im Eingang `<bundle>/inbox/`). Leerzeichen, Grossbuchstaben und
  Namen, die nicht in der Unicode-Form NFC stehen, kamen durch.
- Ein Mensch tippt beim Einordnen und beim Verschieben (`file_note`,
  `supersede_note`) und beim Anlegen eines Bundles (`create_bundle`) einen
  Ordner frei ein. Ein Ordner, den es noch nicht gibt, entsteht dabei.
- Ein Mensch gibt beim Import (`import_note`) den Dateinamen frei ein. Der
  Vorschlag des Editors (`suggestPath`) liess Buchstaben mit Akzent ganz
  weg: aus «Übersicht» wurde `bersicht`.

Solche Namen kosten an zwei Stellen:

- **Commit.** Ein Pfad, der nicht in NFC steht, und eine neue Datei, deren
  Name sich nur in der Gross- und Kleinschreibung von einer bestehenden
  unterscheidet, committet taflux wieder mit dem langsameren `git commit`
  ([ADR 0062](0062-commit-ohne-den-index-von-git.md)). Steht ein Ordner
  nicht in NFC, gilt das für jede Datei darunter und jeden Schreibvorgang.
- **macOS.** Das Dateisystem unterscheidet Gross- und Kleinschreibung
  nicht: `Projekte/` und `projekte/` sind ein Ordner, git aber führt zwei
  Pfade.

Dazu ein Fehler, gefunden beim Lesen des Codes (`create-section.ts`):
Legten zwei Agenten für dasselbe Bundle je eine neue Notiz `summary.md` an,
prüfte der Server, ob es die verlangte Datei gibt (`internal/tmp/summary.md`),
nicht die Datei im Eingang (`<bundle>/inbox/summary.md`). Gab es diese, kam
der Abschnitt des zweiten Agenten still in die wartende Notiz des ersten.

### Out of Scope

- Bestehende Namen. Sie bleiben, wie sie sind, und bleiben beschreibbar;
  taflux benennt nichts um.
- Die Prüfung von `index.md`, `log.md`, `schema/` und `_views/` (eigene
  Regeln, unverändert).
- Ein Ordner, der sich nur in der Gross- und Kleinschreibung von einem
  bestehenden unterscheidet und der Regel folgt (`projekte` neben
  `Projekte`): Er folgt der Regel und wird nicht abgelehnt. Mit der Regel
  entsteht ein solcher Ordner `Projekte` nicht mehr neu.

## Decision

1. **Die Regel.** Ein neuer Datei- oder Ordnername besteht nur aus `a-z`,
   `0-9`, `-` und `_`, beginnt und endet mit einem Buchstaben oder einer
   Ziffer und ist höchstens 60 Zeichen lang. Ein Dateiname endet auf `.md`
   (klein). `_` am Anfang ist ausgeschlossen, weil `_views/` ein erzeugter
   Ordner ist; `-` am Anfang, weil git und andere Programme ein Wort mit
   `-` am Anfang als Option lesen. Die Regel steht einmal in
   `packages/knowledge-store/src/names.ts`. Der Editor hält eine Kopie
   (`packages/editor/src/lib/names.ts`), weil ein Import aus
   `knowledge-store` Module nur für Node in den Browser holen würde; ein
   Test vergleicht beide an denselben Eingaben.
2. **Ablehnen statt umwandeln.** Ein Name gegen die Regel wird abgelehnt.
   Die Meldung nennt einen passenden Namen (`suggestName`: `ä ö ü` als
   `ae oe ue`, andere Akzente weg, `ß` als `ss`, alles andere als `-`). Ein
   Umwandeln durch den Server könnte einen Namen ergeben, den es schon gibt.
   Kennungen: `file_name_invalid`, `folder_name_invalid` (je mit `name` und
   `suggestion`).
3. **Wo die Regel gilt.**
   - `create_section`: der Dateiname einer neuen Notiz. Eine bestehende
     Notiz nimmt Abschnitte an, wie immer sie heisst.
   - `import_note`: der Dateiname, immer, auch wenn der Pfad besteht (ein
     Import legt immer eine neue Datei an). Die Varianten `-2` bis `-10`
     werden so gekürzt, dass sie der Regel folgen.
   - `file_note`, `supersede_note` (`to`) und `create_bundle` (`path`): jeder
     Ordner im Pfad, der neu entsteht. Ein Teil, der der Regel folgt, geht
     ohne Blick auf die Platte durch. Ein Teil gegen die Regel geht nur
     durch, wenn es den Ordner gibt, genau so geschrieben, wie `readdir`
     ihn liefert (`listDirs`): Auf macOS führt `ALT ORDNER` in den Ordner
     `Alt Ordner`, git aber führte einen zweiten Pfad. Der Dateiname bleibt
     beim Einordnen und Verschieben, wie er ist.
   - Der Editor prüft vor dem Senden mit denselben Texten: Import,
     «Verschieben…», Einordnen aus dem Eingang, neuer Ordner im Baum.
     «Neue Notiz» bildet den Namen selbst nach der Regel. Ordner, die der Editor kennt (Bundles und gewöhnliche Ordner aus
     `list_bundles`), gehen dort durch, wie sie heissen; über andere
     entscheidet der Server.
4. **Ein belegter Name im Eingang wird abgelehnt.** Legt `create_section`
   eine neue Notiz an und wartet im Eingang schon eine unter diesem Namen,
   lehnt der Server ab (`inbox_name_taken`, mit `file` und einem freien
   Namen `suggestion`, `name-2.md` …). Wer der wartenden Notiz einen
   Abschnitt anfügen will, nennt sie mit ihrem Pfad im Eingang. Das
   Fenster «Neue Notiz» fragt nach keinem Dateinamen; es nimmt einmal den
   freien Namen, den der Server nennt.

## Considered Options

- **Nur `a-z`, `0-9`, `-` wie bisher im Editor.** Verworfen (Nutzer,
  2026-11-30): Agenten benutzen oft `_` (`chat_summary.md`); `_` macht beim
  Commit und auf macOS keine Schwierigkeiten.
- **Den Namen auf dem Server umwandeln.** Verworfen: Das Ergebnis kann ein
  bestehender Name sein (`Summary.md` → `summary.md`), und der Aufrufer
  erfährt den Namen erst aus der Antwort. Die Ablehnung kostet einen
  zweiten Aufruf.
- **Umlaute ohne Pünktchen** (`ü` → `u`, wie `fileNameFor` bis
  2026-11-30). Verworfen (Nutzer, 2026-11-30): Deutsch schreibt ohne
  Umlaute `ue`.
- **Die Regel auch für bestehende Namen.** Verworfen: Bestehende Notizen
  und Ordner würden unbeschreibbar oder müssten umbenannt werden.
- **Bei belegtem Namen im Eingang einen freien Namen selbst wählen.**
  Verworfen: Ein Agent, der seiner eigenen neuen Notiz einen zweiten
  Abschnitt anfügen will und dazu den ursprünglichen Pfad nennt, bekäme
  still eine zweite Notiz.

## Consequences

- Neue Namen lösen den Rückfall auf `git commit` aus ADR 0062 wegen NFC
  nicht mehr aus; auf macOS entstehen keine neuen Namen mehr, die sich nur
  in der Gross- und Kleinschreibung unterscheiden.
- Ein Mensch, der beim Einordnen «Projekte Alpha» tippt, bekommt den
  Hinweis mit `projekte-alpha`, statt dass der Ordner entsteht.
- Der Vorschlag des Imports macht aus «Übersicht» `uebersicht` (bis
  2026-11-30 `bersicht`), «Neue Notiz» aus «Grösse» `groesse` (bis
  2026-11-30 `grosse`).
- Ein Agent, der für eine weitere Notiz denselben Namen nennt, bekommt
  eine Ablehnung statt eines Abschnitts in fremdem Text.
- `FileSystemPort` hat das optionale `listDirs`; ohne es liest der Server
  die Ordner aus `listFiles` (langsamer, aber nur für einen Namen gegen die
  Regel).

## References

- `packages/knowledge-store/src/names.ts`, `packages/knowledge-store/src/reasons.ts`
- `packages/mcp-server/src/operations/names.ts`: `assertNewFileName`,
  `assertNewFolderNames`, `numberedName`, `freeNameBeside`
- `packages/mcp-server/src/operations/inbox.ts` (`resolvePlacement`,
  `fileNoteOp`), `create-section.ts`, `import-note.ts`, `supersede-note.ts`,
  `bundles.ts` (`createBundleOp`), `fs-adapter.ts` (`listDirs`)
- `packages/editor/src/lib/names.ts`; Panels `NewNote.tsx`,
  `BundleActions.tsx`, `MoveNote.tsx`, `InboxFiling.tsx`, `BundleTree.tsx`
- Tests: `packages/knowledge-store/test/names.test.ts`,
  `packages/mcp-server/test/new-names.test.ts`,
  `packages/editor/test/names.test.tsx`
- [ADR 0062](0062-commit-ohne-den-index-von-git.md) (Rückfall auf
  `git commit`), [ADR 0013](0013-eingang-je-bundle.md) (Eingang je Bundle)
