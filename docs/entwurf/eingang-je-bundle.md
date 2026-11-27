# Bauplan: Eingang je Bundle (Variante c)

Der Entscheid steht in ADR 0013
([`adr/0013-eingang-je-bundle.md`](../adr/0013-eingang-je-bundle.md)); hier die Einzelheiten.

Stand 2026-11-17. Entschieden vom Nutzer am selben Tag («Eingang (c)»,
«Ja bauen!»). Vorgeschichte: `docs/uebergabe/todo.md`, Eintrag zum Eingang; der
alte Eingang war ein einziges Bundle `inbox`, das alle neuen Notizen
aufnahm.

## Warum

Der Ordner bestimmt, wer eine Notiz lesen darf (der Leserkreis des
Bundles). Ein einziger Eingang für alle neuen Notizen hat ein Dilemma:

- Ist sein Leserkreis weit, sehen dort alle die Notizen aller Projekte,
  auch solche, die nur für ein Projekt gedacht sind.
- Ist er eng, sieht die Verfasserin ihre eigene neue Notiz nicht mehr.

Variante (c) löst das durch den Ort: **Eine neue Notiz wartet im Eingang
ihres Ziel-Bundles.** Dort lesen sie genau die, die sie nach dem
Einordnen ohnehin lesen dürfen.

## Was gilt

1. **Neue Notiz mit Ziel:** Sie landet in `<Bundle>/inbox/<Name>.md`,
   also in einem Ordner `inbox` innerhalb des Ziel-Bundles. Gleicher
   Leserkreis wie das Bundle. Das Ziel bleibt als «Vorgeschlagener Ort»
   (`proposed_location`) an der Notiz; das Einordnen verschiebt sie
   innerhalb des Bundles (z. B. nach `<Bundle>/<Name>.md`).
   Das Ziel darf auch ein Unterordner eines Bundles sein; der Eingang ist
   dann der des Bundles, das den Ordner enthält.
2. **Neue Notiz ohne Ziel:** Nur zwei Fälle sind erlaubt:
   - **Importe** (`import_note`) ohne Ziel;
   - **Notizen in Quarantäne** (Schreiben ohne Lesen, `write_only`).

   Sie kommen in den **allgemeinen Eingang**: das Bundle namens `inbox`,
   mit **engem Leserkreis**. In der Demo «Ingenieurbüro» sind das
   `administration` und `geschaeftsleitung`; im Betrieb stellt man es im
   Manifest dieses Bundles ein (`readers:`), wie bei jedem Bundle.

3. **Sonst ist ein Ziel Pflicht.** `create_section` für eine neue Notiz
   ohne Ziel wird abgelehnt (Grund `target_required`, mit Hinweis auf
   `list_bundles`). Ein Ziel, das kein Bundle ist und in keinem liegt:
   abgelehnt (`target_unknown`). Ein Ziel, das die fragende Person nicht
   lesen darf: abgelehnt wie bisher (`bundle_not_readable`, Prüfung vor
   dem Werkzeug).
4. **Agenten sehen, wohin sie dürfen:** `list_bundles` nennt je Bundle
   `readable` (darf die angemeldete Person es lesen) und `general_inbox`
   (ist es der allgemeine Eingang). So kann eine App eine Auswahl zeigen.
5. **Editor:** neue Schaltfläche **«Neue Notiz»**. Sie fragt immer nach
   dem Ziel; zur Wahl stehen nur Bundles, die die Person lesen darf, ohne
   den allgemeinen Eingang. Der Import bietet den allgemeinen Eingang
   weiter an.
6. **Einordnen** (Fenster «Einordnen», `file_note`): unverändert ein
   Schritt eines Menschen. Es zeigt jetzt die Eingänge aller Bundles, die
   die Person lesen darf, zusammen.

## Was sich nicht ändert

- Bestehende Notizen: Ein Abschnitt in einer bestehenden Datei bleibt in
  dieser Datei.
- Ein Repository **ohne Bundles** (nur in Entwicklung und Tests): kein
  Leserkreis, also keine Pflicht zum Ziel; neue Notizen wie bisher nach
  `inbox/`.
- Gibt es kein Bundle namens `inbox`, ist der allgemeine Eingang wie
  bisher ein Ordner `inbox` im ersten Bundle (mit dessen Leserkreis).
  Das ist die alte Rückfallregel; sie bleibt, bis jemand sie anders
  entscheidet (`docs/uebergabe/todo.md`).
- Der Name `inbox` für den Ordner ist damit in jedem Bundle reserviert.

## Wo im Code

- `mcp-server/src/operations/inbox.ts`: `resolvePlacement` (Ziel
  auflösen, Pflicht prüfen), `inboxPathFor`, neu `isInboxFile`.
- `create-section.ts`, `import-note.ts`: Pflicht bzw. Ausnahme.
- `review-queue.ts`: zählt alle Eingänge; `export-okf.ts`: lässt alle
  Eingänge aus.
- `operations/bundles.ts`, `tools/overview.ts`: `readable`,
  `general_inbox`.
- `knowledge-store/src/reasons.ts`: neue Gründe.
- Editor: `panels/NewNote.tsx` (neu), `BundlePicker.tsx`, Übersetzungen.
- Demos: Ingenieurbüro (Leserkreis des allgemeinen Eingangs);
  `docs/example-repo` neu erzeugen und Alt gegen Neu vergleichen.
