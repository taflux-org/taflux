# Vier-Augen-Prinzip für Kanten

Stand 2026-11-27: nicht gebaut, nicht entschieden. Aufgefallen beim
Entscheid zu ADR 0048 ([`adr/0048-kante-oeffnet-keinen-abschnitt-vorschlag-urteil-an-texte-gebunden.md`](../adr/0048-kante-oeffnet-keinen-abschnitt-vorschlag-urteil-an-texte-gebunden.md)).

## Das Problem

In einem Bundle mit `four_eyes: true` darf einen Abschnitt nicht
bestätigen, wer ihn zuletzt inhaltlich geändert hat (ADR 0020,
[`vier-augen-prinzip.md`](vier-augen-prinzip.md)). Für Kanten gibt es diese
Regel nicht:

- Bis ADR 0048 setzte eine Person mit `maintainer` und `confirmer` eine
  Kante und bestätigte sie damit im selben Schritt.
- Seit ADR 0048 schreibt `set_relation` immer einen Vorschlag, und nur
  `settle_relation` bestätigt. Dieselbe Person darf ihren eigenen Vorschlag
  aber weiter selbst bestätigen; der Editor tut das sogar mit einem Klick.

Für Ausnahmen über Bundle-Grenzen gilt die Regel schon (ADR 0047, Punkt 7):
Dort steht im Antrag, wer beantragt hat (`approval.requested.by`).

## Warum es nicht einfach mitgebaut wurde

`settle_relation` kann die Regel nur prüfen, wenn die Kante festhält, wer
sie vorgeschlagen hat. Heute steht an einer Kante keine Person. Die Angabe
«zuletzt geändert von» am Abschnitt (`last_change`) hilft nicht: Sie
beschreibt Titel, Text und Einstufung, nicht die Kanten.

## Was zu klären wäre

- **Ein Feld an der Kante** (`proposed_by: human:<id>` oder das Pseudonym
  bei `git_author: role`), geschrieben nur vom Server, in keinem
  Eingabeschema. Es nennt eine Person in der Datei; der OKF-Export müsste
  es weglassen wie `approval`.
- **Agenten:** Schlägt ein Agent im Auftrag von Anna vor, gilt Anna als
  Vorschlagende (wie bei Abschnitten).
- **Der Editor:** Der eine Klick «Verknüpfung hinzufügen und bestätigen»
  entfiele in solchen Bundles; der Knopf wäre ausgegraut, mit Grund.
- **Welche Kanten:** alle, oder nur Kanten mit Rolle (Klassen 1 und 2,
  ADR 0048, Punkt 3). Kanten ohne Rolle erweitern nur die Suche.
- **Rückwirkung:** Bestehende Bestätigungen bleiben, wie bei Abschnitten.
