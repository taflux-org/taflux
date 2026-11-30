# ADR 0021 — Eine Entscheidungsstelle: `authorize()` entscheidet über Berechtigungen, eine reine Funktion

## Status

Accepted, 2026-11-18.

## Context

Der Plan für Meilenstein 5 verlangt eine einzige Stelle, die über
Berechtigungen entscheidet, einen Policy Decision Point (PDP)
([`graveyard/entwurf-meilenstein-5-v1.md`](../graveyard/entwurf-meilenstein-5-v1.md), §4.3). Gebaut waren die Prüfungen, aber
verteilt:

- ob ein Endpunkt ein Werkzeug anbietet (`offersCapability`,
  `tool-registry.ts`);
- ob die Person die genannten Dateien lesen darf (`unreadableInput`,
  `reader-circle.ts`, ADR 0010);
- ob sie die nötige Rolle hat (`missingRole`, `roles.ts`, ADR 0014);
- das Vier-Augen-Prinzip beim Bestätigen (`four-eyes.ts`, ADR 0020).

Es fehlten damit eine einzige Antwort auf «darf X Y an Z?», ein Protokoll
der Ablehnungen und eine Tabelle, die ein Mensch ohne TypeScript prüfen
kann. Das Cloud-Gateway (Meilenstein 5, Schritt 7) soll seine Regeln aus
dieser Stelle nehmen.

Entwurf mit der Aufstellung, wo heute entschieden wird:
[`graveyard/entwurf/authorize.md`](../graveyard/entwurf/authorize.md).

### Out of Scope

- Ob ein Abschnitt in einen Vertrauensraum darf (`spaceAdmits`): Das
  entscheidet je Abschnitt nach dem Inhalt, nicht je Handlung.
- Die Regeln der Zustandsübergänge (`assertStateTransition`): Das sind
  Schreibregeln über den Inhalt.
- Das Filtern von Listen und Suchergebnissen nach Leserkreis
  (`readerView`, `readableBundlesFor`): Das wählt aus, was eine erlaubte
  Antwort enthält, statt eine Handlung zu erlauben. Es nimmt dieselbe Regel
  für die Gruppen (`personHasGroupIn`) wie `authorize()`.

## Decision

1. **Eine Funktion entscheidet: `authorize(input)`**, in
   `knowledge-store/src/policy.ts`. Sie ist rein: Sie liest keine Dateien,
   öffnet keine Datenbank und kein Netz. Sie entscheidet drei Arten von
   Fragen:
   - `offer`: Bietet dieser Endpunkt das Werkzeug an?
   - `call`: Darf diese Person dieses Werkzeug mit diesen Eingaben
     aufrufen? Die Reihenfolge ist: angeboten, Leserkreis, Rolle.
   - `confirm`: Darf diese Person diesen Abschnitt bestätigen
     (Vier-Augen-Prinzip)?
2. **Die Fakten sammelt der Server**, nicht `authorize()`:
   `mcp-server/src/policy-input.ts` liest die Manifeste und
   `schema/repo.md` und ordnet die Eingaben ihren Bundles zu.
   `four-eyes.ts` liest `last_change`, die Prüfsumme und `git status`.
   Alles geht als JSON in `authorize()`.
3. **Nein ist der Normalfall.** Ein Werkzeug ohne Rollenregel wird für eine
   angemeldete Person abgelehnt, eine unbekannte Art von Frage ebenso.
4. **Die Ablehnungen tragen dieselben Kennungen wie vorher**
   (`bundle_not_readable`, `role_missing_*`, `four_eyes_*`). Kein Text, den
   ein Mensch sieht, hat sich geändert.
5. **Jede Ablehnung kommt ins Audit-Log** (`.taflux/audit/<Tag>.jsonl`, Art
   `refusal`): Werkzeug, Grund, die Namen, die der Grund trägt (ein Pfad,
   eine Abschnitts-ID). Kein Text, kein Titel, keine Person. Mit
   `audit_person: changes` kommt dazu eine Zeile ins Personen-Protokoll,
   mit Werkzeug und Grund. Erlaubte Entscheidungen werden nicht
   protokolliert.
6. **Die Fälle stehen als Datendateien** in
   `knowledge-store/test/policy-cases/*.json`, je Fall Eingabe und
   erwartete Entscheidung.
7. **Kein OPA zur Laufzeit.** Ein- und Ausgabe haben die Form, die OPA
   erwartet (`subject`, `action`, `resource`; Ergebnis `allow`, `reason`).
   Dieselben Fälle könnten so später gegen eine Fassung in Rego laufen.

## Considered Options

- **Die verteilten Prüfungen lassen.** Verworfen: kein Protokoll, keine
  prüfbare Tabelle, und das Gateway bekäme eine weitere eigene Prüfung.
- **`authorize()` im Server statt in `knowledge-store`.** Verworfen: ohne
  Server nicht testbar, vom Gateway aus nicht aufrufbar.
- **Auch `spaceAdmits` in `authorize()`.** Verworfen: Es entscheidet über
  Inhalt, nicht über eine Handlung, und ist eine eigene
  sicherheitskritische Stelle ([`arbeitsweise.md`, «Sicherheitskritische Stellen»](../arbeitsweise.md#tfx-4f13e81)).
- **OPA oder Cedar als fertige Maschine.** Verworfen für jetzt
  ([`graveyard/entwurf-meilenstein-5-v1.md`](../graveyard/entwurf-meilenstein-5-v1.md), §4.3a): kleine, feste Regelmenge, ein
  Dienst, keine kundeneigenen Regeln.
- **Auch erlaubte Entscheidungen protokollieren.** Verworfen: Das wären bei
  jeder Suche Dutzende Zeilen. Das zentrale Audit (Schritt 7) entscheidet,
  was es braucht.

## Consequences

- **Was besser wird:** Wer wissen will, warum etwas abgelehnt wurde, liest
  eine Datei (`policy.ts`) und findet die Ablehnung im Audit-Log. Die Regeln
  stehen als Tabelle, die ein Sicherheitsverantwortlicher ohne TypeScript
  lesen kann.
- **Was mehr Arbeit macht:** Eine neue Regel braucht drei Schritte: die
  Fakten sammeln (`policy-input.ts`), entscheiden (`policy.ts`), einen Fall
  als Datendatei.
- **Was wir bewusst in Kauf nehmen:** Das Filtern von Listen bleibt
  ausserhalb (siehe Out of Scope); es teilt nur die Regel für die Gruppen.
- **Neu entscheiden, wenn** Kunden eigene Regeln verlangen (dann OPA), oder
  wenn das Gateway Regeln braucht, die nicht in diese Form passen.

## References

- [`graveyard/entwurf/authorize.md`](../graveyard/entwurf/authorize.md) (Entwurf, Entscheide, Vorgehen)
- [`graveyard/entwurf-meilenstein-5-v1.md`](../graveyard/entwurf-meilenstein-5-v1.md), §4.3 und §4.3a
- ADR 0010 (Leserkreis an der Werkzeuggrenze), ADR 0014 (Rollen je Bundle),
  ADR 0020 (Vier-Augen-Prinzip)
