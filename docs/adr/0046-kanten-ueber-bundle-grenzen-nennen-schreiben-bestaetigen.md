# ADR 0046 — Kanten über Bundle-Grenzen: unlesbare Stellen werden gezählt, fremde Dateien nicht geschrieben, eine Kante bestätigt nur, wer beide Enden sieht

## Status

Accepted, 2026-11-26. Punkt 3 teilweise abgelöst durch
[ADR 0048](0048-kante-oeffnet-keinen-abschnitt-vorschlag-urteil-an-texte-gebunden.md)
(2026-11-27). Punkt 4, erster Spiegelstrich («Begriffe ohne Rolle bleiben
erlaubt»), abgelöst durch
[ADR 0086](0086-between-two-local-bundles-only-related-and-terms-with-a-role-are-protected.md)
(2026-12-14). Ergänzt
[ADR 0036](0036-widersprueche-ueber-bundle-grenzen.md) (die beiden Punkte
unter «Out of Scope») und [ADR 0014](0014-rollen-je-bundle.md). Entwurf:
[`entwurf/kanten-ueber-bundle-grenzen.md`](../graveyard/entwurf/kanten-ueber-bundle-grenzen.md),
Teile A bis D.

## Context

Einige Werkzeuge lesen und schreiben Dateien, die sie nicht als Eingabe
nennen: Verschieben (`file_note`) und Ablösen (`supersede_note`) schreiben
Verweise in anderen Dateien um; Bestätigen (`confirm_section`) erledigt
Vorschläge in anderen Dateien. Die Prüfung an der Werkzeuggrenze (ADR 0010,
ADR 0021) sieht nur die Eingaben. Für diese anderen Dateien prüfte niemand
etwas. Im Code gefunden (2026-11-23 und 2026-11-26):

- **Ein Leck beim Nennen.** Wurde das Verschieben wegen Verweisen
  abgelehnt (`file_referenced`), nannte die Meldung bis zu drei Stellen als
  `pfad#abschnitts-id`, auch aus Bundles, die die Person nicht lesen darf.
  Ebenso die Felder `kept` und `reopened` im Ergebnis.
- **Schreiben ohne Recht.** Das Verschieben schrieb Links und Kanten in
  Dateien um, die die Person nicht lesen durfte, und beendete dort
  Bestätigungen (eine Bestätigung gilt nur für den genauen Text). Das
  Bestätigen eines Abschnitts schrieb in alle Dateien, deren Vorschläge auf
  ihn zeigten, und las dafür den Zustand von Abschnitten in unlesbaren
  Bundles.
- **«Bestätigt» ohne Prüfung.** Eine Kante wurde «bestätigt», sobald beide
  Abschnitte bestätigt waren. Die zwei Bestätigungen konnten von zwei
  Personen stammen, die je nur ein Ende gesehen hatten. Ein Mensch mit der
  Rolle `maintainer`, aber ohne `confirmer`, setzte eine Kante sofort als
  bestätigt.
- **Vorschläge, die niemand erledigen kann.** Ein Agent konnte eine Kante
  vorschlagen, die keine Person bestätigen darf; und eine Ausnahme oder
  Verfeinerung zwischen zwei Regeln, die je nur in ihrem Bundle gelten
  (`scope: local`), obwohl sie dort nichts bedeutet.

Mit Anmeldung kennt der Server nur die Gruppen der angemeldeten Person,
keine Liste aller Personen (ADR 0036, Context).

### Out of Scope

- Wie eine Ausnahme von einer Regel über Bundle-Grenzen zustande kommt,
  regelt [ADR 0047](0047-ausnahme-ueber-bundle-grenzen-antrag-und-genehmigung.md).
- Ob ein Projekt die Bestätigung einer Firmenregel mit «widerspricht»
  blockieren darf, regelt dieser Entscheid nicht.
- Ob der Zustand einer Kante gespeichert oder beim Lesen berechnet wird,
  regelt dieser Entscheid nicht.

## Decision

1. **Nennen.** Eine Meldung oder ein Ergebnis nennt nichts aus einem
   Bundle, das die fragende Person nicht lesen darf; solche Stellen werden
   gezählt (wie ADR 0017 und ADR 0036). Für das Verschieben gibt es drei
   Kennungen: `file_referenced` (alle lesbar), `file_referenced_partly_hidden`
   (lesbare genannt, übrige gezählt), `file_referenced_hidden` (nur
   gezählt). `supersede_note` gibt neu `kept_hidden` (Zahl) zurück.
2. **Schreiben.** Eine Handlung schreibt eine Datei, die sie nicht als
   Eingabe nennt, nur, wenn die Person dort die Rolle `maintainer` hat. Ohne
   Anmeldung gibt es keine Rollen (ADR 0014, Punkt 7); dann genügt es, die
   Datei lesen zu dürfen. Das Verschieben behandelt eine verweisende Datei,
   die die Person nicht ändern darf, wie eine, deren Leser nicht folgen
   können: Es lehnt ab und verweist auf das Ablösen. Das Ablösen lässt diese
   Verweise auf der alten Notiz.
3. **Bestätigen.** «Bestätigt» an einer Kante heisst: Ein Mensch, der beide
   Enden lesen darf und beim Besitzer der Kante `confirmer` ist, hat sie
   bestätigt.
   - Wer einen Abschnitt bestätigt, bestätigt nur Kanten, deren beide Enden
     er lesen darf, und nur in Dateien, in denen er `confirmer` ist. Den
     Zustand eines unlesbaren Abschnitts liest der Server dafür nicht.
   - Setzt ein Mensch eine Kante, ist sie nur dann sofort bestätigt, wenn
     er beim Besitzer `confirmer` ist; sonst entsteht ein Vorschlag.
   - Ein Vorschlag wird bestätigt, indem eine solche Person die Kante neu
     setzt; im Editor mit dem Knopf «Verknüpfung bestätigen».
   - In der Prüfliste stehen offene Vorschläge in einer eigenen Gruppe
     «Verknüpfungen zu bestätigen», nur für Personen, die sie bestätigen
     dürfen.
   - Kanten, die nach der alten Regel bestätigt wurden, bleiben bestätigt.
4. **Welche Kanten entstehen dürfen** (je ein eigener Schritt vor dem
   Schreiben):
   - Zwischen zwei Abschnitten in verschiedenen Bundles, die beide nur in
     ihrem Bundle gelten, keine Kante mit der Rolle `exception`,
     `refinement` oder `supersedes` (`relation_between_local`), wie schon
     `contradiction` (ADR 0036). Begriffe ohne Rolle bleiben erlaubt.
   - Ein Agent schlägt eine Kante nur vor, wenn die angemeldete Person, für
     die er handelt, beim Besitzer `confirmer` ist
     (`relation_unconfirmable`). Ohne Anmeldung keine Prüfung.
   - Der Hinweis nach `create_section` (`staleness_proposal`) nennt nur
     Abschnitte, zu denen die Kante `supersedes` erlaubt wäre.
   - Ein Guard lehnt mit Kennung und Anleitung ab; er entfernt nie still.

## Considered Options

- **Vorgeschlagene Kanten löschen, wenn kein Mensch beide Enden lesen und
  bestätigen kann:** verworfen. Mit Anmeldung kennt der Server nur Gruppen;
  eine Person in zwei Gruppen kann beide Enden lesen, ohne dass eine
  einzelne Gruppe es kann. Gültige Vorschläge gingen verloren.
- **Beim Bestätigen weiter in fremde Dateien schreiben**, weil der neue
  Zustand aus zwei Bestätigungen folgt: verworfen. Er behauptete eine
  Prüfung der Verknüpfung, die niemand gemacht hat, und schrieb ohne Rolle.
- **Fremde Dateien beim Bestätigen überspringen, ohne neuen Weg zum
  Bestätigen:** verworfen. Ein Vorschlag bliebe für immer offen; darum
  Punkt 3 (Knopf, Gruppe in der Prüfliste).
- **Das Verschieben verweigern, wenn eine verweisende Datei nur
  unlesbar ist**, statt `maintainer` zu verlangen: verworfen. Wer lesen
  darf, darf nach ADR 0014 noch nicht schreiben.
- **Die Bestätigbarkeit über die Schnittmenge der Gruppen prüfen:**
  verworfen, aus dem Grund oben. Geprüft wird die Person, für die der Agent
  handelt; sie ist bei einem Vorschlag bekannt.
- **Den Guard nach Scope auf das Ziel statt auf beide Enden stützen:**
  verworfen. Es ist dieselbe Regel wie für den Widerspruch
  (`contradictionInForce`), damit beide nicht auseinanderlaufen.

## Consequences

- Das Verschieben wird öfter abgelehnt, und es bleiben öfter alte Notizen
  als abgelöste Notiz oder Platzhalter stehen.
- Kanten über Bundle-Grenzen bleiben öfter Vorschläge, bis eine Person
  sie bestätigt, die beide Enden sieht.
- Wer `maintainer` ist, aber nicht `confirmer`, kann über einen Agenten
  keine Kanten mehr vorschlagen und setzt selbst nur Vorschläge.
- Der OKF-Export gibt den Zustand der Kanten aus. Kanten, die vor diesem
  Entscheid bestätigt wurden, können «bestätigt» tragen, ohne dass ein
  Mensch beide Enden gesehen hat.

## References

- [`entwurf/kanten-ueber-bundle-grenzen.md`](../graveyard/entwurf/kanten-ueber-bundle-grenzen.md),
  Teile A bis D; ADR 0010, ADR 0014, ADR 0017, ADR 0036, ADR 0044.
- `packages/mcp-server/src/operations/acting-rights.ts` (`actingRights`,
  `splitByReadable`), `operations/inbox.ts` (`retargetIncoming`,
  `referencedError`), `operations/supersede-note.ts`,
  `operations/section-state.ts` (`settleIncomingProposals`),
  `operations/relations.ts` (`setRelationOp`),
  `operations/relation-guards.ts`, `operations/create-section.ts`
  (`proposeStaleness`), `editor/src/panels/RelationsPanel.tsx`,
  `editor/src/panels/MoveNote.tsx`.
- Tests: `mcp-server/test/bundle-edges-leak.test.ts`,
  `mcp-server/test/edge-confirmation.test.ts` (beide im Wirkungstest),
  `mcp-server/test/relation-guards.test.ts`,
  `editor/test/relations.test.tsx`.
