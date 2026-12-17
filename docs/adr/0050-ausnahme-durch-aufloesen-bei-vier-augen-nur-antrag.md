# ADR 0050 — Wer einen Widerspruch als Ausnahme zu einer Regel in einem Bundle mit Vier-Augen-Prinzip auflöst, schreibt nur den Antrag; genehmigen muss eine andere Person

## Status

Accepted, 2026-11-27. Ändert für Bundles mit `four_eyes` (Vier-Augen-Prinzip):
[ADR 0047](0047-ausnahme-ueber-bundle-grenzen-antrag-und-genehmigung.md),
Punkt 8 (das Auflösen schreibt Antrag und Genehmigung im selben Commit),
und
[ADR 0048](0048-kante-oeffnet-keinen-abschnitt-vorschlag-urteil-an-texte-gebunden.md),
Punkt 4, für Ausnahmen innerhalb eines Bundles.

## Context

**Zwei Wege führen zu einer Ausnahme.** Eine Ausnahme sagt: Dieser
Abschnitt gilt hier statt jener Regel. Seit ADR 0047 trägt sie einen
Antrag und eine Genehmigung. Beide nennen die Person und sind an die beiden
Texte gebunden, wie sie in diesem Moment lauten.

- **Antrag und Genehmigung:** Eine Person beantragt die Ausnahme
  (`request_exception`). Eine Person mit der Rolle `confirmer` (darf
  bestätigen) im Bundle der Regel genehmigt sie oder lehnt sie ab
  (`decide_exception`). Hat das Bundle der Regel `four_eyes: true`, darf
  die Person, die beantragt hat, nicht selbst genehmigen (ADR 0047,
  Punkt 7). Der Server lehnt das mit der Kennung `exception_four_eyes` ab.
- **Auflösen eines Widerspruchs** (`resolve_contradiction`, Ergebnis
  «Ausnahme»): Wer auflösen darf, hat in beiden Bundles beide Rollen
  (`maintainer` und `confirmer`, ADR 0014). Das Auflösen schrieb bis hier
  Antrag **und** Genehmigung mit dem Namen dieser Person, über
  Bundle-Grenzen (ADR 0047, Punkt 8) und seit ADR 0048, Punkt 4, auch
  innerhalb eines Bundles. Dabei fragte niemand nach `four_eyes`.

**Das Vier-Augen-Prinzip liess sich damit umgehen.** Wer beide Rollen in
beiden Bundles hat, kann zuerst einen Widerspruch setzen und ihn dann als
Ausnahme auflösen. Die Ausnahme gilt sofort, und die Regel gilt für diesen
Abschnitt nicht mehr. Auf dem anderen Weg hätte eine zweite Person
genehmigen müssen. In der Datei sieht die Ausnahme aus wie eine regulär
genehmigte. Bemerkt hat es ein Abgleich der ADRs untereinander, kein
Betrieb.

**Ohne bekannte Person gab es ein zweites Schlupfloch.** Ohne Anmeldung
und ohne den Modus für eine einzelne Person (ADR 0016) kennt der Server
keine Person. Über Bundle-Grenzen lehnt er das Auflösen als Ausnahme dann
ab (ADR 0047). Innerhalb eines Bundles schrieb er die Ausnahme ohne Antrag
und Genehmigung (ADR 0018). Eine solche Ausnahme gilt für immer, auch
wenn sich einer der Texte später ändert. In einem Bundle mit
`four_eyes` hat sie niemand ausser der auflösenden Person gesehen.

### Out of Scope

- Ob eine Person eine Kante bestätigen darf, die sie selbst gesetzt hat,
  regelt dieser Entscheid nicht. ADR 0048 hat das Vier-Augen-Prinzip für
  Kanten offen gelassen
  ([`further_dev/vier-augen-fuer-kanten.md`](../further_dev/vier-augen-fuer-kanten.md));
  heute darf sie es, auch mit `four_eyes` (ADR 0048, Consequences).
- Ob das Stilllegen oder Ablösen einer Regel in einem Bundle mit
  `four_eyes` eine zweite Person braucht, regelt dieser Entscheid nicht.
  `four_eyes` betrifft nach ADR 0019, Punkt 6, das Bestätigen von Inhalt.
- Ob ein Server ohne bekannte Person überhaupt schreiben darf, regelt
  dieser Entscheid nicht.

## Decision

1. **Löst eine Person einen Widerspruch als Ausnahme auf und hat das
   Bundle der Regel `four_eyes: true`, schreibt der Server nur den
   Antrag**, mit ihrem Namen und gebunden an die beiden Texte. «Bundle der
   Regel» ist das Bundle der Seite, die verliert; dasselbe Bundle prüft
   `decide_exception`.
2. **Bis eine andere Person genehmigt, gilt die Regel**, wie bei jedem
   Antrag (ADR 0047, Punkt 6). Genehmigt wird über `decide_exception`. Die
   Person, die aufgelöst hat, wird dort mit `exception_four_eyes`
   abgewiesen.
3. **Der Widerspruch ist mit dem Auflösen erledigt**, auch wenn die
   Ausnahme danach abgelehnt wird. Dann gilt die Regel, und das Projekt
   liest die Begründung der Ablehnung bei seinem Abschnitt.
4. **Ohne bekannte Person lehnt der Server das Auflösen als Ausnahme ab**,
   wenn das Bundle der Regel `four_eyes: true` hat (fail-closed, also im
   Zweifel ablehnen). Kennung `exception_needs_person`, wie über
   Bundle-Grenzen. Es wird nichts geschrieben.
5. **Bundles ohne `four_eyes` bleiben, wie sie sind:** Das Auflösen
   schreibt Antrag und Genehmigung zusammen; ohne Person innerhalb eines
   Bundles die Ausnahme ohne beides.

## Considered Options

- **Das Auflösen als Ausnahme in Bundles mit `four_eyes` ganz ablehnen**
  und auf den Weg über einen Antrag verweisen: verworfen. `request_exception`
  nimmt keine Ausnahme innerhalb eines Bundles an; dort ist das Auflösen
  der einzige Weg. Ein Antrag aus dem Auflösen lässt sich mit dem
  bestehenden `decide_exception` entscheiden, und die bestehende Liste
  «Ausnahmen zu genehmigen» im Editor zeigt ihn.
- **Schreiben ohne bekannte Person ganz verbieten:** verworfen für diesen
  Entscheid. Ohne Anmeldung arbeiten bewusst: wer taflux über stdio
  startet ([`entwurf/anmeldung.md`](../graveyard/entwurf/anmeldung.md#tfx-b0a0562)),
  die Endpunkte für Agenten (ADR 0016) und ein Editor ohne Identity
  Provider (IdP). Ein Verbot träfe sie alle; die Lücke hier schliesst
  Punkt 4.
- **In Bundles mit `four_eyes` nur angemeldete Personen schreiben
  lassen:** verworfen. Agenten schreiben dort ohne Person (als Vorschlag),
  und das Vier-Augen-Prinzip betrifft Entscheidungen, nicht das Schreiben.
  Punkt 4 erfasst die eine Entscheidung, bei der eine fehlende Person eine
  Ausnahme ohne zweite Person in Kraft setzte.
- **Das Auflösen schreibt beide Einträge, und erst `decide_exception`
  prüft:** verworfen. Die Genehmigung stünde schon in der Datei, und die
  Ausnahme gälte sofort.

## Consequences

- Eine Ausnahme zu einer Regel in einem Bundle mit `four_eyes` braucht
  immer zwei Personen, auf beiden Wegen.
- Wer auflöst, sieht bei der Kante des Abschnitts, der zur Ausnahme wird,
  den Zustand «Beantragt – die Regel gilt, bis die Ausnahme genehmigt
  ist» (die Anzeige aus ADR 0047).
- Wer im Bundle der Regel bestätigen darf, findet den Antrag in der Liste
  «Ausnahmen zu genehmigen», auch einen innerhalb desselben Bundles.
- Ohne bekannte Person lässt sich in einem Bundle mit `four_eyes` ein
  Widerspruch nur noch als «beide gelten», «Ablösung» oder «Kante war
  falsch» auflösen.

## References

- [ADR 0018](0018-kante-verfeinert-ausnahme-nur-aus-widerspruch.md),
  [ADR 0019](0019-schreiben-im-team-direkt-auf-main.md), Punkt 6,
  [ADR 0047](0047-ausnahme-ueber-bundle-grenzen-antrag-und-genehmigung.md),
  Punkte 6–8,
  [ADR 0048](0048-kante-oeffnet-keinen-abschnitt-vorschlag-urteil-an-texte-gebunden.md),
  Punkt 4; ADR 0014, ADR 0016.
- `mcp-server/src/operations/exceptions.ts` (`approvalByResolving`,
  `decideExceptionOp`, `exceptionPerson`),
  `mcp-server/src/operations/contradictions.ts` (`resolveContradictionOp`).
- Tests: `mcp-server/test/exceptions.test.ts`, «with four eyes in the
  rule's bundle, resolving writes only the request, and someone else
  approves» und «without a person, resolving as an exception to a rule in
  a bundle with four eyes is refused; without four eyes it is written as
  before».
