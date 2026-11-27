# ADR 0044 — Jede Relation hat einen Namen für die Gegenrichtung

## Status

Accepted, 2026-11-25, vom Nutzer so entschieden (Wortlaut der Namen
gemeinsam festgelegt).

## Context

Eine Kante (edge) gehört dem Abschnitt, der sie hält, und zeigt auf einen
anderen. Der Editor zeigt sie an beiden Enden: unter dem Titel des
Abschnitts (`EdgeLine` in `packages/editor/src/panels/NotePanel.tsx`) und
im Kasten der Kanten (`packages/editor/src/panels/RelationsPanel.tsx`).

Am Ziel las sich der Name der Kante falsch herum oder gar nicht:

- Bis 2026-11-09 stand am Ziel derselbe Name wie beim Halter. «Anreise
  ausnahme von (dieser Abschnitt)» las der Nutzer als «dieser Abschnitt
  ist eine Ausnahme zu Anreise», also genau verkehrt.
- Danach stand ein Pfeil davor: «← ausnahme von Stand». Der Pfeil sagt
  nicht, wer hier wovon die Ausnahme ist.
- Am 2026-11-25 kurz: «← hat Ausnahme Stand» und «ersetzt durch», je Rolle
  im Code festgelegt. Der Nutzer: «KEIN MENSCH versteht ‹hat Ausnahme
  Stand›». Zudem hatten Kanten ohne Rolle (`beruht_auf`, `gilt_nur_mit`)
  weiterhin keinen Namen für das Ziel.
- Ohne Anführungszeichen liefen Name und Titel ineinander
  («gilt mit Ausnahme von Stand»).

### Out of Scope

- Wie Kanten entstehen und wer sie setzen darf, regelt dieser Entscheid
  nicht.
- Die Namen anderer Sprachen als der des Vokabulars: Das Vokabular eines
  Bundles hat eine Sprache; die Oberfläche übersetzt die Namen nicht.

## Decision

- **Jede Relation im Vokabular hat das Feld `reverse`**: wie die Kante vom
  Ziel aus heisst. Es ist Pflicht.
  - Ein Vokabular, in dem bei einer Relation `reverse` fehlt, wird nicht
    geladen (`vocab_reverse_missing`). Es gibt keinen Ersatznamen.
  - Eine neue Relation ohne `reverse` wird abgewiesen
    (`vocab_reverse_required`), beim Hinzufügen (`add_vocabulary_term`) wie
    beim Vorschlag eines Agenten (`propose_vocabulary_term`). Der Editor
    hat dafür das Pflichtfeld «Gegenrichtung» (Einstellungen › Vokabular ›
    Relationen).
- **Beidseitige Relationen nennen sich selbst**: `reverse` ist der Begriff
  selbst. Betrifft A den Abschnitt B, betrifft B auch A; ein «betroffen
  von» braucht es nicht. Ebenso `widerspricht` und `anders geregelt in`.
- **Am Halter steht der Begriff, am Ziel `reverse`**, ohne Pfeil. Unter dem
  Titel steht der Titel des anderen Abschnitts in den Anführungszeichen der
  Sprache: «ausnahme von „Länge der Fluchtwege“», am anderen Ende «gilt mit
  Ausnahme von „Fluchtweglänge im 2. UG“».
- `list_vocabulary` liefert `reverse` je Relation, `list_relations` bei
  jeder eingehenden Kante, `note_context` den Namen (`name`) jeder Kante,
  wie er unter dem Titel steht.

Die Namen im Demo-Vokabular (`packages/mcp-server/src/demo/fixture-ingenieurbuero.ts`):

| Begriff | Gegenrichtung (`reverse`) |
|---|---|
| betrifft | betrifft |
| ersetzt | abgelöst durch |
| ausnahme_von | gilt mit Ausnahme von |
| verfeinert | verfeinert durch |
| gilt_nur_mit | Voraussetzung für |
| beruht_auf | Grundlage für |
| widerspricht | widerspricht |
| anders_geregelt_in | anders geregelt in |

Begründung: Der Name am Ziel hängt vom Begriff ab, nicht von seiner Rolle;
nur wer den Begriff festlegt, kennt ihn. Darum gehört er ins Vokabular,
neben den Begriff, und nicht in den Code.

## Considered Options

- **Pfeil vor dem Namen («← ausnahme von»)**, bis 2026-11-25. Verworfen:
  Der Pfeil sagt nicht, wer wovon die Ausnahme ist.
- **Namen je Rolle im Code («← hat Ausnahme», «ersetzt durch»)**,
  2026-11-25 kurz. Verworfen: unverständlich, und Kanten ohne Rolle bleiben
  ohne Namen.
- **`reverse` freiwillig, sonst Pfeil als Ersatz.** Verworfen («keine
  Notlösung»): Eine Kante, die am Ziel falsch gelesen wird, ist schlimmer als
  ein Vokabular, das man einmal ergänzt.
- **«ist Ausnahme zu» / «hat Ausnahme» für `ausnahme_von`.** Verworfen;
  am Ziel heisst sie «gilt mit Ausnahme von».

## Consequences

- Bestehende Vokabulare ohne `reverse` laden nicht mehr. Es gab keine
  Daten ausser der Demo; die Demo wird neu aufgesetzt
  (`docs/getting-started-demo/`).
- Nur wenn das Vokabular gar nicht gelesen werden kann, zeigt der Editor am
  Ziel noch «← Begriff»: Er muss dann etwas zeigen.
- Tests: `packages/knowledge-store/test/vocabulary.test.ts`,
  `packages/mcp-server/test/m3-relations.test.ts` («a new relation without
  its reverse name…», «list_vocabulary names each relation's reverse…»),
  `packages/editor/test/supersede-label.test.ts` («the name of an edge,
  read from each end»), `packages/editor/test/m4-panels.test.tsx` («a new
  relation needs its name from the other end»),
  `packages/editor/test/demo-quarantine.integration.test.tsx` («the reading
  view names both incoming edges…»).

## References

- `packages/knowledge-store/src/vocabulary.ts` (`parseVocabulary`,
  `addTermToVocabularyMarkdown`)
- `packages/editor/src/lib/edges.ts` (`edgeName`, `reverseNames`)
- [`entwurf/vorrang.md`](../entwurf/vorrang.md#tfx-5aeddbd) (Rollen)
- [ADR README](README.md)
