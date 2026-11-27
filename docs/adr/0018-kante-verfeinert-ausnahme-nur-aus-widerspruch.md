# ADR 0018 — Kante «verfeinert» für Präzisierungen; «ausnahme_von» entsteht nur beim Auflösen eines Widerspruchs

## Status

Accepted, 2026-11-18.

## Context

Kanten verbinden zwei Abschnitte mit einer Bedeutung. Drei Kantentypen
haben eine Rolle, die der Code auswertet (Feld `role` im Vokabular,
[`entwurf/vorrang.md`](../entwurf/vorrang.md) §6): Widerspruch (`contradiction`), Ausnahme
(`exception`) und Ablösung (`supersedes`).

Die Ausnahme wiegt schwer:

- **Vorrang:** Der Abschnitt, der die Kante besitzt, gewinnt dort, wo er
  gilt. Der Agent liest «Ausnahme, hat Vorrang» und schliesst daraus, die
  allgemeine Regel gelte hier nicht.
- **Maschinelle Pflege:** Eine Ausnahme sperrt automatische Änderungen an
  der Regel, unabhängig von der Verbindlichkeit (Konzept, «struktureller
  Wirkungsradius»).

Ihre Beschreibung lautete aber «Diese Regel **schränkt jene ein** oder hebt
sie punktuell auf». Einschränken ist oft gar kein Widerspruch, sondern eine
Präzisierung. Beispiel aus der Demo: Die Regel sagt «Ab 2 m Absturzhöhe
Seitenschutz; ist das nicht möglich, Auffangsicherung». Projekt E sagt «Am
Shed-Dach immer Auffangsicherung, auch unter 2 m». Beides gilt; Projekt E
ist strenger, ohne der Regel zu widersprechen. Gesetzt war trotzdem eine
Ausnahme, und damit die Aussage, Projekt E gewinne gegen die Regel.

Für eine solche Präzisierung gab es keinen eigenen Typ. «gilt_nur_mit»
(ohne das Ziel unvollständig) passt teilweise, gilt aber auch für Dinge,
die keine Regeln sind (ein Formular und seine Anleitung).

### Out of Scope

- Welche Bundles eine Kante verbinden darf, regelt ADR 0017.
- Formale Bedingungen, wann eine Ausnahme gilt, regelt dieser Entscheid
  nicht; sie stehen weiter im Text ([`entwurf/vorrang.md`](../entwurf/vorrang.md) §10, Entscheid 4).
- Den Wirkungsradius der maschinellen Pflege (Meilenstein 6) baut dieser
  Entscheid nicht; er legt nur fest, wie «verfeinert» darin zählt.

## Decision

1. **Neue Rolle `refinement`, Kantentyp «verfeinert»:** «Diese Regel sagt
   dasselbe wie jene genauer; beide gelten.» Es gibt keinen Vorrang:
   Beide Abschnitte werden ausgeliefert. Wer die allgemeine Regel findet,
   erfährt, dass es eine genauere gibt (Suchtreffer: `refined_by`), und
   umgekehrt (`refines`).
2. **Eine Verfeinerung schliesst Widerspruch und Ausnahme aus.** Zwischen
   denselben zwei Abschnitten kann nicht zugleich «verfeinert» und
   «widerspricht» oder «ausnahme_von» stehen, in keiner Richtung. Zwei
   Abschnitte verfeinern sich nicht gegenseitig, auch nicht über eine
   Kette.
3. **«ausnahme_von» entsteht nur beim Auflösen eines Widerspruchs.** Das
   Werkzeug zum Setzen einer Kante (`set_relation`) weist den Typ mit der
   Rolle `exception` ab und nennt die zwei richtigen Wege: «verfeinert»,
   wenn beide gelten; «widerspricht» und danach auflösen
   (`resolve_contradiction`, Ergebnis «Ausnahme»), wenn sie sich
   widersprechen. Der Editor bietet den Typ beim Anlegen nicht an; dafür
   gibt es bei «widerspricht» das Kästchen «Gleich als Ausnahme auflösen»,
   das beide Schritte nacheinander ausführt (beide bleiben in der
   Historie). Die
   neue Beschreibung: «Diese Regel hebt jene für einen Fall auf; sie hat
   Vorrang, wo sie gilt.»
4. **Bestehende Ausnahme-Kanten bleiben gültig.** Die Regel gilt beim
   Anlegen. Der Commit-Gate kann nicht wissen, wie eine Kante entstanden
   ist.
5. **Im Wirkungsradius der maschinellen Pflege** zählt «verfeinert» wie
   «gilt_nur_mit»: Ändert sich die allgemeine Regel, gehört jede
   Verfeinerung angesehen, über ganze Ketten (transitiv).

## Considered Options

**Nur die Beschreibung von «ausnahme_von» schärfen.** Verworfen: Ohne
eigenen Typ für die Präzisierung bliebe «ausnahme_von» der naheliegende
Griff, und eine Beschreibung hält niemanden davon ab.

**«ausnahme_von» weiter direkt setzen lassen, nur mit Warnung.**
Verworfen: Eine Ausnahme ist eine Entscheidung über geltendes Wissen. Der
Umweg über «widerspricht» zwingt dazu, den Widerspruch zu benennen, und
macht aus der Ausnahme eine Entscheidung eines Menschen
(`resolve_contradiction` ist nur für Menschen).

**«gilt_nur_mit» für Präzisierungen verwenden.** Verworfen: Der Typ sagt
nur «unvollständig ohne», nicht «dieselbe Frage, genauere Antwort», und
gilt auch für anderes als Regeln. Die Suche könnte ihn nicht als
Präzisierung anzeigen.

**Name «präzisiert».** Verworfen zugunsten von «verfeinert», das zu den
anderen Typen passt («ersetzt», «widerspricht»).

## Consequences

- **Was richtiger wird:** Eine Ausnahme sagt wieder, was sie meint: Zwei
  Regeln widersprechen sich, und ein Mensch hat entschieden, welche wo
  gilt. Eine strengere Projektregel überstimmt die allgemeine nicht mehr
  zum Schein.
- **Was mehr Arbeit macht:** Wer von Anfang an weiss, dass es eine
  Ausnahme ist, braucht zwei Schritte (Widerspruch setzen, auflösen). Im
  Editor erledigt das Kästchen «Gleich als Ausnahme auflösen» beide in
  einem Formular; über MCP bleiben es zwei Aufrufe.
- **Was offen bleibt:** Bestehende Ausnahme-Kanten, die eigentlich
  Verfeinerungen sind, werden nicht automatisch erkannt.
- **Neu entscheiden, wenn** mehr Arten von Präzisierung unterschieden
  werden müssen.

## References

- Code: `packages/knowledge-store/src/types.ts` (`RelationRole`),
  `packages/knowledge-store/src/vocabulary.ts`,
  `packages/knowledge-store/src/gate.ts` (`assertRelationVocabulary`),
  `packages/mcp-server/src/operations/relations.ts` (`set_relation`),
  `packages/mcp-server/src/operations/contradictions.ts`
  (`assertPairConsistent`, `resolve_contradiction`),
  `packages/mcp-server/src/operations/precedence.ts`,
  `packages/editor/src/panels/EdgeForms.tsx`,
  `packages/mcp-server/src/demo/fixture-ingenieurbuero.ts`
- Tests: `knowledge-store/test/precedence-pairs.test.ts`,
  `mcp-server/test/precedence.test.ts`,
  `mcp-server/test/demo-ingenieurbuero.test.ts` (Szenario 8),
  `editor/test/relations.test.tsx`
- [`entwurf/vorrang.md`](../entwurf/vorrang.md); Konzept, Abschnitte «Typisierte Kanten» und
  «Maschinelle Pflege»
- ADR 0017
