# ADR 0048 — Eine Kante öffnet keinen Abschnitt wieder: `set_relation` schreibt einen Vorschlag, nur `settle_relation` urteilt, und eine Bestätigung gilt für genau die zwei Texte

## Status

Accepted, 2026-11-27. Löst [ADR 0046](0046-kanten-ueber-bundle-grenzen-nennen-schreiben-bestaetigen.md),
Punkt 3 teilweise ab (eine Person mit `confirmer` setzt eine Kante nicht
mehr sofort als bestätigt; ein Vorschlag wird nicht mehr durch erneutes
Setzen bestätigt; wer einen Abschnitt bestätigt, bestätigt dabei nur noch
Kanten ohne Rolle). Ergänzt [ADR 0018](0018-kante-verfeinert-ausnahme-nur-aus-widerspruch.md)
und [ADR 0047](0047-ausnahme-ueber-bundle-grenzen-antrag-und-genehmigung.md)
(Ausnahmen auch innerhalb eines Bundles an die Texte gebunden). Entwurf:
[`entwurf/kanten-ueber-bundle-grenzen.md`](../graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-421d5af), §16.
Punkt 4 geändert durch
[ADR 0050](0050-ausnahme-durch-aufloesen-bei-vier-augen-nur-antrag.md) für
Ausnahmen zu einer Regel in einem Bundle mit `four_eyes`: Das Auflösen
schreibt nur den Antrag.

## Context

Jede Änderung an einer Kante öffnete beide Abschnitte wieder für die
Prüfung (`reopened.reason: edge`): beim Setzen, beim Löschen und nach dem
Auflösen eines Widerspruchs. Der Grund stammte aus der Zeit, bevor eine
Kante einen eigenen Zustand hatte: Eine Bestätigung des Abschnitts galt für
Text, Achsen und Kanten zusammen. Seit ADR 0046 hat die Kante einen eigenen
Zustand (`proposed`, `confirmed`) und mit `settle_relation` einen eigenen
Weg zur Bestätigung.

Was das Wiedereröffnen kostete:

- Ein wieder geöffneter Abschnitt gilt als unbestätigt und verschwindet aus
  jedem Vertrauensraum mit Filter, auch aus dem Index für die Cloud (ADR 0023).
- Es traf beide Enden, auch das Ende in einem anderen Bundle. Ein Agent,
  der für eine Person handelt, die `brandschutz` nur lesen darf, schlug eine
  Kante auf eine bestätigte Firmenregel vor; der Server schrieb in die
  Datei der Regel und nahm sie aus dem bestätigten Zustand. Verwarf die
  Person den Vorschlag danach, blieben beide Abschnitte trotzdem
  unbestätigt (belegt mit einem Wegwerf-Test, 2026-11-27).
- Es erzeugte Prüfaufträge für Abschnitte, deren Text niemand geändert
  hatte. Das Konzept warnt genau davor: Ein überfüllter Prüfbestand wird
  ignoriert, und die Prüfung wird zum Abhaken. Es verlangt für Kanten eine
  eigene Prioritätsklasse und eine Vorlage nur dort, wo die Prüfung ein
  Ergebnis ändern würde ([Konzept](../taflux-konzept_verbessert.md),
  «Link-Pflege»).

Das Risiko, das der Nutzer nannte, ist echt, liegt aber anderswo: Ersetzt
ein öffentlicher Abschnitt einen geheimen, kann der öffentliche Text
Geheimes enthalten. Die Kante selbst ändert weder die Gültigkeit (die setzen
nur `supersede_note` und `resolve_contradiction`) noch die Einstufung eines
Abschnitts; sie ist aber der beste Hinweis auf dieses Risiko.

Nach ADR 0046 überschnitten sich zwei Werkzeuge: `set_relation` (Rolle
`maintainer`) bestätigte sofort, wenn die Person auch `confirmer` war, und
`settle_relation` (Rolle `confirmer`) bestätigte ebenfalls.

### Out of Scope

- Das Vier-Augen-Prinzip für Kanten regelt dieser Entscheid nicht
  ([`further_dev/vier-augen-fuer-kanten.md`](../further_dev/vier-augen-fuer-kanten.md)).
- Ob ein Projekt die Bestätigung einer Firmenregel mit «widerspricht»
  blockieren darf, regelt dieser Entscheid nicht.
- Ob der Zustand einer Kante im Suchindex steht, regelt dieser Entscheid nur
  für die Ausnahme (wie ADR 0047).

## Decision

1. **Keine Änderung an einer Kante öffnet einen Abschnitt wieder**, für
   keine Rolle und in keinem `scope`: weder `set_relation` noch
   `delete_relation`, `settle_relation`, `resolve_contradiction`,
   `request_exception` oder `decide_exception`. Einzige Ausnahme bleibt der
   ausdrückliche Wunsch einer Person beim Ändern der Notiz einer Kante
   (`set_relation_note` mit `reopen`), wie «Erneut prüfen lassen».

2. **Schreiben und Urteil sind getrennt**, wie bei Abschnitten
   (`write_section` und `confirm_section`):
   - `set_relation` (Rolle `maintainer`, Mensch oder Agent) schreibt immer
     einen Vorschlag. Gibt es die Kante schon, schreibt es nichts und
     verweist auf `settle_relation`.
   - `delete_relation` (Rolle `maintainer`) entfernt einen Vorschlag
     sofort. Eine bestätigte Kante macht es zum Löschwunsch, für jeden
     Aufrufer.
   - `settle_relation` (Rolle `confirmer`, nur ein Mensch) ist das einzige
     Urteil über eine Kante: einen Vorschlag oder eine erloschene Kante
     bestätigen oder verwerfen, einen Löschwunsch behalten oder ausführen.
     Daneben urteilt nur noch das Auflösen eines Widerspruchs
     (`resolve_contradiction`) und, für Ausnahmen, `decide_exception`.
   - Im Editor bleibt es ein Klick: Darf die Person beim Besitzer
     bestätigen, ruft er nach dem Setzen oder Entfernen gleich
     `settle_relation` auf.

3. **Drei Klassen von Kanten**, nach der Rolle im Vokabular:
   - Klasse 0, ohne Rolle (etwa «betrifft», «siehe auch»): Ein Vorschlag
     erweitert nur die Suche. Er steht nicht in «Verknüpfungen zu
     bestätigen» und darf dauerhaft Vorschlag bleiben; bestätigen lässt er
     sich unter «Zusammenhang». Wer einen Abschnitt bestätigt, bestätigt
     dabei Vorschläge dieser Klasse, deren beide Enden er sieht (ADR 0046,
     C1).
   - Klasse 1, `refinement` und `supersedes`; Klasse 2, `contradiction`,
     `parallel` und `exception`: nur ausdrücklich bestätigt, nie nebenbei.
   - Löschwünsche stehen für alle Klassen in «Verknüpfungen zu bestätigen».

4. **Eine Bestätigung gilt für genau die zwei Texte.**
   - Bei `refinement`, `supersedes`, `contradiction` und `parallel` trägt
     die bestätigte Kante einen Block `confirmation`: wer, wann, und
     `sectionFingerprint` (Titel, Text, Einstufung) beider Enden. Ihn
     schreiben nur `settle_relation` und `resolve_contradiction`, nur für
     einen Menschen und nur in dessen Namen.
   - Ob die Bestätigung gilt, wird beim Lesen berechnet. Ändert sich einer
     der beiden Texte, ist sie erloschen. Die Kante wirkt dann weiter wie
     zuvor (ein Widerspruch blockiert weiter, fail-closed) und steht wieder
     in «Verknüpfungen zu bestätigen».
   - Eine Ausnahme trägt statt dessen den Block `approval` aus ADR 0047,
     auch innerhalb eines Bundles: `resolve_contradiction` schreibt Antrag
     und Genehmigung im Namen der Person, die entscheidet. Erlischt die
     Genehmigung, gilt wieder die Regel, bis jemand im Bundle der Regel neu
     genehmigt; `decide_exception` und die Listen der Ausnahmen lassen dafür
     auch dasselbe Bundle zu. Kennt der Server keine Person, entsteht die
     Ausnahme innerhalb eines Bundles wie bisher ohne Block.
   - Kanten ohne Block bleiben, was sie sind: bestätigte gelten als
     bestätigt, Ausnahmen gelten.

5. **Eine Ablehnung bleibt stehen.** Verwirft eine Person einen Vorschlag
   oder eine erloschene Kante, hält der Abschnitt des Besitzers das fest
   (`rejected_edges`: Rolle, Ziel, wer, wann, beide Hashes), nicht die Kante
   selbst. Schlägt ein Agent dasselbe Paar wieder vor, lehnt der Server ab
   (`relation_rejected`), solange beide Texte gleich sind. Eine Person mit
   `maintainer` darf die Kante trotzdem setzen; der Eintrag fällt dann weg.
   Einen Eintrag schreibt nur `settle_relation`, für einen Menschen.

6. **Gefälle der Einstufung.** Ist bei `supersedes` oder `refinement` der
   Besitzer (der neuere oder genauere Text) tiefer eingestuft als das Ziel,
   legt der Server am Besitzer einen Vorschlag zur Einstufung an, auf die
   Stufe des Ziels und mit Begründung. Der Abschnitt verlässt damit sofort
   jeden Vertrauensraum mit Filter; sein Text bleibt bestätigt, und ein Mensch
   entscheidet nur über die Stufe. Geschrieben wird nur die eigene Datei.
   Das gilt für jeden, der die Kante setzt.

7. **Gegen das Abhaken.** Ein Agent gibt bei `contradiction`,
   `refinement` und `supersedes` eine Begründung (`note`) an
   (`relation_note_required`). Je Abschnitt sind höchstens 5 Vorschläge
   offen; ein weiterer Vorschlag eines Agenten wird abgelehnt
   (`relation_proposals_capped`).

8. **OKF-Export.** `confirmation` und `rejected_edges` gehen nicht hinaus
   (sie nennen Personen; wie `approval`, ADR 0047). Eine Kante mit
   erloschener Bestätigung geht als `proposed` hinaus.

## Considered Options

- **Ein einziges Werkzeug für Setzen und Urteil:** verworfen. Die Rollen
  prüft der Server je Werkzeug an der Grenze (ADR 0021); ein Werkzeug
  bräuchte je nach Eingabe `maintainer` oder `confirmer`, und die Prüfung
  wanderte in die Operation, wo sie nicht einzeln testbar ist. Agenten
  sähen ein Feld für das Urteil eines Menschen im Eingabeschema.
- **`set_relation` bestätigt weiter sofort, wenn die Person `confirmer`
  ist:** verworfen. Zwei Wege schrieben dann eine Bestätigung im Namen
  einer Person, und Schreiben und Urteil fielen in einen Schritt.
- **Nur bei `scope: local` nicht mehr wieder öffnen:** verworfen. `scope`
  sagt, wo eine Regel gilt, nicht wie riskant eine Kante ist.
- **Nur ein Ende wieder öffnen:** verworfen. Der Text keines Endes ändert
  sich; geprüft werden muss die Kante.
- **Ein vierter Zustand der Kante «abgelehnt»:** verworfen. Viele Stellen
  lesen eine Kante als gültig, sobald sie nicht `removed` ist; eine
  abgelehnte Kante würde dort mitgelesen und etwa die Suche erweitern.
- **Den Block `confirmation` auch für Ausnahmen:** verworfen. Ausnahmen
  haben mit `approval` schon die Bindung an die Texte, im Suchindex und im
  Vorrang; ein zweiter Block hätte zwei Wahrheiten ergeben.
- **`confirmation` im Suchindex:** verworfen. Ausser bei der Ausnahme
  ändert eine erloschene Bestätigung nichts an dem, was ein Endpunkt
  ausliefert.
- **Gefälle in beide Richtungen prüfen:** verworfen. Ersetzt ein geheimer
  Text einen öffentlichen, fliesst nichts nach unten.

## Consequences

- Kanten nehmen keine Abschnitte mehr aus dem Cloud-Index, und die
  Prüfliste wächst nicht mehr mit jeder vorgeschlagenen Kante.
- Kanten ohne Rolle bleiben oft Vorschläge. Sie erweitern die Suche und
  sind als Vorschläge gekennzeichnet.
- Wer im Editor eine Kante setzt und bestätigen darf, erzeugt zwei Commits
  statt einem.
- Ändert sich ein Text, erlöschen die Bestätigungen seiner Kanten mit Rolle,
  und Ausnahmen innerhalb eines Bundles gelten nicht mehr, bis jemand neu
  genehmigt. Das ist mehr Arbeit, aber nur dort, wo sich etwas geändert hat.
- Agenten müssen für Kanten mit Rolle eine Begründung liefern.
- Wer in einem Bundle mit `four_eyes` eine Kante setzt, kann sie weiter
  selbst bestätigen.

## References

- [`entwurf/kanten-ueber-bundle-grenzen.md`](../graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-421d5af), §16;
  ADR 0014, ADR 0018, ADR 0021, ADR 0023, ADR 0036, ADR 0046, ADR 0047.
- `knowledge-store/src/confirmation.ts`, `knowledge-store/src/approval.ts`,
  `knowledge-store/src/relations.ts`, `mcp-server/src/operations/relations.ts`,
  `mcp-server/src/operations/contradictions.ts`,
  `mcp-server/src/operations/exceptions.ts`,
  `mcp-server/src/operations/edge-proposals.ts`,
  `editor/src/panels/EdgeForms.tsx`, `editor/src/panels/RelationsPanel.tsx`.
- Tests: `mcp-server/test/edge-review.test.ts`,
  `mcp-server/test/edge-proposals.test.ts`,
  `knowledge-store/test/confirmation.test.ts`.
