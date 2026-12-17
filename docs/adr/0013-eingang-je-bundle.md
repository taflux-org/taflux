# ADR 0013 — Eingang je Bundle: eine neue Notiz nennt ihr Ziel und wartet im Eingang dieses Bundles

## Status

Accepted, 2026-11-17.

## Context

Eine neue Notiz entsteht, bevor ein Mensch entschieden hat, wo sie
hingehört. Wo sie liegt, bestimmt aber, wer sie lesen darf: Der Ordner
legt das Bundle fest, und das Bundle den Leserkreis (Leserkreis an der
Werkzeuggrenze, ADR 0010). Bisher landete jede neue Notiz in **einem**
Eingang, dem Bundle `inbox`. Dort wartete sie, bis ein Mensch sie
einordnete (`file_note`).

Worauf es dabei ankommt:

- **Ein einziger Eingang hat ein Dilemma.** Ist sein Leserkreis weit, sehen
  alle die neuen Notizen aller Projekte, auch solche, die nur für ein
  Projekt gedacht sind. In der Demo «Ingenieurbüro» war der Eingang für
  `everyone` lesbar (Sicherheitsbefund vom 2026-11-17). Ist er eng, sieht
  die Verfasserin ihre eigene neue Notiz nicht mehr, und mit ihr ihr Agent.
- **Das Ziel ist meistens bekannt.** Wer eine Notiz schreibt, weiss in der
  Regel, für welches Projekt sie ist. Agenten gaben es schon als
  `target_bundle` an; es wurde nur als Vorschlag gespeichert.
- **Manches kommt ohne Ziel.** Ein Import aus einem fremden Bestand und
  eine Notiz in Quarantäne (Schreiben ohne Lesen, `write_only`, etwa aus
  einem Portal) kennen ihr Bundle nicht.
- **Einordnen bleibt ein Schritt eines Menschen.** Er ändert womöglich den
  Leserkreis; das soll kein Agent allein tun.
- **Agenten brauchen eine Auswahl.** Ein Agent kann ein Ziel nur nennen,
  wenn er erfährt, welche Bundles seine Person lesen darf.

### Out of Scope

- Wer eine Notiz einordnen darf, regelt dieser Entscheid nicht; er ändert
  nur, wo sie bis dahin wartet.
- Wer welches Bundle lesen darf, regelt dieser Entscheid nicht (Manifeste
  der Bundles, ADR 0010, ADR 0011).
- Was gilt, wenn es kein Bundle namens `inbox` gibt, regelt dieser
  Entscheid nicht neu; die bisherige Rückfallregel bleibt.
- Abschnitte, die zu einer bestehenden Notiz dazukommen, betrifft dieser
  Entscheid nicht: Sie bleiben in deren Datei.

## Decision

1. **Jedes Bundle hat einen eigenen Eingang:** den Ordner `inbox/` direkt
   im Bundle. Er gehört zum Bundle und hat dessen Leserkreis. Der Name
   `inbox` ist dafür in jedem Bundle reserviert.
2. **Eine neue Notiz nennt ihr Ziel** (`target_bundle`): ein Bundle oder
   einen Ordner darin, den die Person lesen darf. Sie wartet in
   `<Bundle>/inbox/`; das Ziel bleibt als vorgeschlagener Ort
   (`proposed_location`) an der Notiz. Einordnen verschiebt sie, meist
   innerhalb desselben Bundles.
3. **Ohne Ziel nur zwei Fälle:** Importe und Notizen in Quarantäne. Sie
   kommen in den **allgemeinen Eingang**, das Bundle `inbox`, mit **engem
   Leserkreis** (im Betrieb im Manifest dieses Bundles eingestellt; in der
   Demo «Ingenieurbüro» `administration` und `geschaeftsleitung`).
4. **Sonst wird abgelehnt:** ohne Ziel oder mit dem allgemeinen Eingang
   als Ziel `target_required`; ein Ziel, das kein Bundle ist und in keinem
   liegt, `target_unknown`; ein Ziel, dessen Ordner `inbox/` selbst ein
   anderes Bundle ist, `target_inbox_taken`; ein Ziel, das die Person nicht
   lesen darf, `bundle_not_readable` (Prüfung vor dem Werkzeug, ADR 0010).
5. **`list_bundles` nennt je Bundle `readable`** (die angemeldete Person
   darf es lesen) und `general_inbox` (der allgemeine Eingang). Daraus
   wählt ein Agent oder eine App das Ziel.
6. **Im Editor fragt «Neue Notiz» immer zuerst nach dem Ziel.** Zur Wahl
   stehen nur lesbare Bundles, nie der allgemeine Eingang.
7. **Ein Repository ohne Bundles** hat keinen Leserkreis zu schützen; dort
   braucht eine neue Notiz kein Ziel.

Begründung: Schon der Ordner, in dem die Notiz liegt, schützt sie (Security by Design: die Sicherheit entsteht aus dem Aufbau, nicht aus einer zusätzlichen Prüfung).
Es braucht keinen eigenen Filter für wartende Notizen, der beim nächsten
Werkzeug vergessen werden könnte; Suche, Lesen und Einordnen-Liste halten
den Leserkreis schon über das Bundle ein (ADR 0009, ADR 0010).

## Considered Options

- **Ein Eingang mit weitem Leserkreis** (der bisherige Stand): verworfen,
  weil jede neue Notiz bis zum Einordnen für alle lesbar ist.
- **Ein Eingang mit engem Leserkreis:** verworfen, weil die Verfasserin und
  ihr Agent die eigene neue Notiz nicht mehr sehen, nicht finden und nicht
  weiterschreiben können.
- **Ein Eingang, aber jede wartende Notiz mit dem Leserkreis ihres
  vorgeschlagenen Ziels:** verworfen, weil dann innerhalb eines Bundles
  zwei Regeln für das Lesen gälten. Jede Stelle, die Leserkreise prüft
  (Suche, Lesen, Index, Export), müsste die Ausnahme kennen; eine
  vergessene Stelle wäre ein Leck.
- **Ein Ziel immer verlangen, auch beim Import und in Quarantäne:**
  verworfen, weil diese Wege ihr Bundle nicht kennen können; sie würden
  sonst blockiert oder raten ein Ziel.

## Consequences

- **Leichter:** Eine neue Notiz ist von Anfang an genau für die lesbar,
  die sie nach dem Einordnen lesen. Die Verfasserin findet sie sofort.
  Der Leserkreis braucht keine Sonderregel für wartende Notizen.
- **Schwerer:** Statt eines Eingangs gibt es viele kleine. Wer einordnet,
  braucht eine Sicht über alle; die Einordnen-Liste zeigt darum die
  Eingänge aller Bundles zusammen, die die Person lesen darf. Export und
  andere Auswertungen müssen jeden Ordner `inbox/` als «noch nicht
  eingeordnet» erkennen.
- **Bewusst getragen:** Agenten und Apps, die eine neue Notiz ohne Ziel
  anlegen, werden abgelehnt und müssen ein Ziel nennen. Ein Ordner namens
  `inbox` kann in keinem Bundle mehr für anderes genutzt werden.
- **Neu zu entscheiden, wenn** eine Notiz für mehrere Bundles zugleich
  gedacht sein soll, wenn Leserkreise feiner als je Bundle werden (je
  Ordner oder je Notiz), oder wenn sich zeigt, dass Importe meistens doch
  ein bekanntes Ziel haben.

## References

- Ausführlicher Bauplan: [`graveyard/entwurf/eingang-je-bundle.md`](../graveyard/entwurf/eingang-je-bundle.md)
- Code: `packages/mcp-server/src/operations/inbox.ts` (`resolvePlacement`,
  `isInboxFile`, `inboxRoot`), `operations/create-section.ts`,
  `operations/import-note.ts`, `operations/review-queue.ts`,
  `operations/bundles.ts`, `bin/export-okf.ts`;
  `packages/editor/src/panels/NewNote.tsx`, `BundlePicker.tsx`,
  `InboxFiling.tsx`
- Tests: `packages/mcp-server/test/inbox-per-bundle.test.ts`,
  `packages/editor/test/new-note.test.tsx`,
  `packages/editor/test/inbox-filing.test.tsx`
- Befund und Entscheid: [`entwurf/demo-ingenieurbuero.md`](../graveyard/entwurf/demo-ingenieurbuero.md) (Abschnitt
  zum Eingang)
- ADR 0009, ADR 0010, ADR 0011
