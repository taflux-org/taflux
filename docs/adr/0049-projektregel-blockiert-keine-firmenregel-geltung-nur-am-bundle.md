# ADR 0049 — Eine Regel, die nur in ihrem Bundle gilt, blockiert keine übergreifende Regel; die Geltung steht nur noch am Bundle

## Status

Accepted, 2026-11-27. Löst für einen Fall ab:
[`entwurf/vorrang.md`](../entwurf/vorrang.md) (Entscheid 1: ein offener
Widerspruch verweigert die Bestätigung beider Seiten) und
[ADR 0036](0036-widersprueche-ueber-bundle-grenzen.md), Punkt 1 («Die
Bestätigung bleibt verweigert»), sowie ADR 0036, Punkt 2, für die Geltung
an einem einzelnen Abschnitt.

## Context

**Ein Projekt kann eine Firmenregel blockieren.** Ein Bundle sagt seit ADR
0036, ob seine Regeln nur in ihm gelten (`scope: local`, etwa ein Projekt)
oder übergreifend (`scope: shared`, etwa der Brandschutz der Firma). Ein
offener Widerspruch verweigerte bis hier die Bestätigung **beider** Seiten.
Wer ein Projekt pflegt und eine Firmenregel lesen darf, konnte darum mit
der Kante «widerspricht» die Bestätigung der Firmenregel blockieren, bis
jemand auflöste, der beide Seiten lesen darf. Auch der Vorschlag eines
Agenten zählte. Seit ADR 0048 öffnet der Widerspruch die Regel nicht mehr
wieder; blockiert war die nächste Bestätigung.

Beispiel aus der grossen Demo: Das Projekt Rietli lässt im 2. UG 40 m
Fluchtweg zu und widerspricht damit der Regel «Länge der Fluchtwege» des
Brandschutzes (35 m). Die 40 m gelten nur in Rietli. In allen anderen
Projekten gelten die 35 m ohne Frage. Trotzdem liess sich die
Brandschutz-Regel nicht bestätigen, und ein Agent, der für ein anderes
Projekt suchte, las bei ihr «Widerspruch offen, nicht entschieden, wähle
keine».

**Die Geltung an einem einzelnen Abschnitt.** ADR 0036 erlaubte einem
Abschnitt, von der Geltung seines Bundles abzuweichen. Ein Anwendungsfall
war nicht genannt, keine Demo und keine bekannten Daten benutzten es, und
eine einmal gesetzte Abweichung liess sich nicht mehr entfernen. Mit
Punkt 1 entscheidet die Geltung zusätzlich, welche Seite eines
Widerspruchs blockiert ist. Eine zweite Stelle, an der sie stehen kann,
macht diese Frage schwerer zu beantworten.

### Out of Scope

- Wer einen Widerspruch auflösen darf, regelt dieser Entscheid nicht (ADR
  0014: beide Rollen in beiden Bundles).
- Zwei Regeln im selben Bundle und zwei übergreifende Regeln regelt dieser
  Entscheid nicht; für sie gilt Entscheid 1 von `vorrang.md` weiter.

## Decision

1. **Ein Widerspruch zwischen einer übergreifenden Regel (`shared`) und
   einer Regel eines anderen Bundles, die nur dort gilt (`local`),
   blockiert nur die Regel mit `local`.**
   - Die Regel mit `local` lässt sich nicht bestätigen, bis jemand
     auflöst, wie bisher.
   - Die übergreifende Regel lässt sich bestätigen. Sie trägt einen
     Hinweis statt einer Sperre:
     - Ein Suchtreffer sagt dem Agenten: «↳ «X» contradicts this but holds
       only in its own bundle: THIS one applies everywhere else; in that
       bundle it is open» (Art `contradicted_locally`, «es gilt dieser
       Text»). Bei der Regel mit `local` bleibt «Widerspruch offen,
       entscheide nicht».
     - Darf die fragende Person das andere Bundle nicht lesen, wird der
       Hinweis nur gezählt, wie jeder andere (ADR 0017).
     - Im Editor steht unter dem Treffer «Gilt hier; offen nur im Bundle
       von: X», und unter «Zusammenhang» «Blockiert hier nichts …». Die
       Regel bekommt keine Markierung «Widerspruch», weder in den Listen
       noch in der Prüfliste.
   - Die Liste der offenen Widersprüche für die Verwaltung nennt ihn
     weiter: Im Projekt ist er offen.
   - Auflösen lässt er sich von beiden Seiten aus, wie bisher.
   - Liegt eine Seite in keinem Bundle, blockiert der Widerspruch beide
     Seiten (fail-closed: im Zweifel ablehnen).
2. **Die Geltung steht nur noch am Bundle**, im Manifest
   (`set_bundle_roles`). `set_section_state` nimmt `scope` nicht mehr an
   und lehnt einen Aufruf damit ab. Steht in einer Datei noch eine Geltung
   an einem Abschnitt, lädt die Datei weiter, und der Wert wirkt nicht.
   Der Editor bietet die Auswahl «Geltung» an einem Abschnitt nicht mehr
   an.

## Considered Options

Zu Punkt 1:

- **So lassen** (beide Seiten blockiert): verworfen. Der Konflikt besteht
  nur im Projekt; ausserhalb gilt die Firmenregel uneingeschränkt.
- **Die Regel ist erst blockiert, wenn jemand im Bundle der Regel den
  Widerspruch bestätigt:** verworfen. Es bräuchte ein Urteil der
  Verantwortlichen der Regel über eine Kante, die beim Projekt gespeichert
  ist (das Muster von ADR 0047, für Widersprüche). Viel Aufwand für wenig
  Gewinn: Wer im Projekt von der Firmenregel abweichen will, hat dafür seit
  ADR 0047 den Weg «Ausnahme beantragen».
- **Bei der Firmenregel gar kein Hinweis:** verworfen. Wer die Regel pflegt
  oder liest, soll erfahren, dass ein Projekt ihr widerspricht.
- **Bei der Firmenregel weiter «Widerspruch offen»:** verworfen. Ein Agent
  ausserhalb des Projekts würde eine Regel nicht anwenden, die für ihn
  gilt.

Zu Punkt 2:

- **Am Abschnitt nur enger als das Bundle** (in einem übergreifenden Bundle
  darf ein Abschnitt «gilt nur hier» sein, umgekehrt nicht): verworfen.
  Es fehlt ein Anwendungsfall. Eine Regel, die nur für ein Team gilt,
  gehört in ein eigenes Bundle.
- **So lassen:** verworfen, aus denselben Gründen.

## Consequences

- Die Antwort auf «wo gilt diese Regel?» steht immer im Manifest ihres
  Bundles.
- Das Abschnittsverzeichnis trägt je Abschnitt die Geltung seines Bundles
  (Format 9). Beim ersten Lauf nach dem Update liest der Indexdienst es
  einmal ganz neu ein.
- Ein MCP-Client, der `set_section_state` mit `scope` aufruft, bekommt
  einen Fehler.
- Die Art `contradicted_locally` ist neu in den Suchtreffern
  (`search_knowledge`, `find_sections`) und in `precedence_hidden`;
  `list_relations` sagt es an der Kante mit `blocks: false`.

## References

- [ADR 0036](0036-widersprueche-ueber-bundle-grenzen.md),
  [ADR 0017](0017-keine-includes-kanten-ueber-bundle-grenzen.md),
  [ADR 0047](0047-ausnahme-ueber-bundle-grenzen-antrag-und-genehmigung.md),
  [ADR 0048](0048-kante-oeffnet-keinen-abschnitt-vorschlag-urteil-an-texte-gebunden.md),
  [`entwurf/vorrang.md`](../entwurf/vorrang.md).
- `packages/knowledge-store/src/scope.ts` (`ruleScopeOf`,
  `contradictionBlocks`), `packages/mcp-server/src/operations/contradictions.ts`
  (`openContradictions`), `operations/precedence.ts`
  (`contradictionKindOf`), `operations/find-sections.ts`,
  `operations/relations.ts` (`blocks`), `packages/retrieval/src/catalog.ts`
  (Format 9, Prüfliste, `hiddenPrecedence`), `packages/editor/src/lib/corpus.ts`.
- Tests: `knowledge-store/test/scope.test.ts`,
  `mcp-server/test/scope-parallel.test.ts`, `mcp-server/test/demo/gross.demo.ts`
  (Szenario 11), `editor/test/precedence-lines.test.tsx`,
  `editor/test/relations.test.tsx`, `editor/test/axes-panel.test.tsx`.
