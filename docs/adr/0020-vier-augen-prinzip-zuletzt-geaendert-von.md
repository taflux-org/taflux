# ADR 0020 — Vier-Augen-Prinzip: taflux hält im Header fest, wer einen Abschnitt zuletzt geändert hat, und prüft es mit einer Prüfsumme

## Status

Accepted, 2026-11-18.

## Context

ADR 0019 hat entschieden: Das Vier-Augen-Prinzip hängt nicht am Merge,
sondern an einem Schalter je Bundle (`four_eyes` im Manifest). Ist er an,
darf einen Abschnitt nicht bestätigen, wer ihn zuletzt inhaltlich geändert
hat. Bestätigen muss dann eine andere Person mit der Rolle confirmer
(ADR 0014).

Dafür muss taflux wissen, wer einen Abschnitt zuletzt geändert hat. Das
war bis hierher nicht bekannt:

- **git kennt es nicht zuverlässig.** Mit der Einstellung
  `git_author: role` steht im Commit keine Person, sondern eine Rolle. Und
  ein Commit gilt für die ganze Datei, nicht für einen Abschnitt.
- **Das Repository kann an taflux vorbei geändert werden**, von einer
  Person mit Zugang zum Server oder, später, über einen Pull Request von
  aussen (ADR 0019). Eine Angabe im Header kann dabei mitgeändert werden,
  oder der Text ändert sich und die Angabe nicht.
- **Die Einstellung `git_author: role` hält Personen aus dem Repository
  heraus**, ausser in Bestätigungen. Eine Angabe, die bei jedem Speichern
  den Namen schreibt, würde das aufheben.

### Out of Scope

- Wer bei einem Pull Request von aussen als Verfasser gilt, regelt dieser
  Entscheid nicht ([`further_dev/forgejo-und-pull-requests.md`](../further_dev/forgejo-und-pull-requests.md)).
- *(Bis zur Ergänzung unten:* Ob die Angabe beim OKF-Export das Haus
  verlässt, regelte dieser Entscheid nicht.)
- Wer mit Schreibzugriff auf git selbst einen Commit macht, kann die Angabe
  samt passender Prüfsumme fälschen. Das regelt dieser Entscheid nicht;
  dagegen schützt, dass nur der taflux-Server ins Repository schreibt
  (ADR 0014, Punkt 8; ADR 0019, Punkt 2).

## Decision

1. **Ein neues Feld je Abschnitt im Header: `last_change`**, mit drei
   Angaben:
   - `by`: die Person, `human:<kennung>`. Schreibt ein Agent, ist es die
     Person, in deren Auftrag er handelt.
   - `at`: der Zeitpunkt.
   - `hash`: eine Prüfsumme (sha256) über Titel, Text und Klassifizierung
     des Abschnitts nach dieser Änderung. Der Text geht in der Schreibweise
     ein, in der taflux Markdown schreibt; die Vereinheitlichung beim
     Speichern ändert die Prüfsumme darum nicht.
2. **Nur taflux schreibt das Feld**, bei jedem Schreibvorgang, der Titel,
   Text oder Klassifizierung eines Abschnitts ändert.
   - Ohne bekannte Person (keine Anmeldung, ein interner Ablauf) wird das
     Feld entfernt, statt einen alten Namen stehen zu lassen.
   - Ändert ein Schreibvorgang den Inhalt eines Abschnitts nicht, bleibt
     sein Feld, wie es ist. Sonst würde, wer an einem anderen Abschnitt
     derselben Datei arbeitet, zum Verfasser einer fremden Änderung.
   - Ausnahme: Wer genau diesen Abschnitt speichert (`write_section`),
     wird Verfasser, wenn das Feld fehlt oder nicht mehr passt, auch wenn
     der Text gleich bleibt. Das ist der Weg, den die Ablehnung unten
     nennt.
   - Kein Werkzeug kann das Feld setzen, und das Commit-Gate lässt einen
     neuen Eintrag nur auf die Person des Schreibvorgangs zu.
3. **Bei `git_author: role` steht ein Pseudonym statt des Namens**
   (`pseudo:` und 16 Zeichen einer Prüfsumme der Kennung). taflux kann
   damit weiter vergleichen, ob die bestätigende Person die Verfasserin
   ist. Ein Pseudonym ist nicht anonym: Wer die Kennungen kennt, kann sie
   der Prüfsumme zuordnen.
4. **Im Bundle mit `four_eyes: true` gilt beim Bestätigen:**
   - Nennt `last_change` die bestätigende Person, lehnt taflux ab
     (`four_eyes_self`).
   - **taflux lehnt jede Bestätigung ab** (`four_eyes_unknown`), wenn es
     den Verfasser nicht sicher kennt: Das Feld fehlt, seine Prüfsumme
     passt nicht mehr zum Inhalt, oder die Datei hat Änderungen, die nicht
     committet sind (`git status`). In all diesen Fällen wurde an taflux
     vorbei geändert. Bestätigen kann erst wieder eine andere Person,
     nachdem jemand den Abschnitt über taflux gespeichert hat.
   - Ein fehlendes Feld wird nicht als «älter als die Regel» geduldet.
     Entschieden 2026-11-18: Es gibt keine Produktivdaten, und die Demos
     werden neu erzeugt.
5. **Speichern und Bestätigen in einem Schritt** lehnt taflux in einem
   solchen Bundle immer ab (`four_eyes_same_step`). Der Editor bietet den
   Knopf «Speichern und bestätigen» dort nicht an.
6. **`last_change` verlässt das Haus nicht.** Der OKF-Export lässt das Feld
   weg, auch ohne Filter. Es dient nur der Prüfung in taflux und würde jedem
   Empfänger einen Namen oder ein Pseudonym geben. Ein Export ohne Filter
   ist darum für eine Notiz mit diesem Feld nicht mehr byte-gleich mit dem
   Repository, sondern bis auf dieses Feld.
7. **Der Schalter wird im Editor gesetzt**, in den Einstellungen unter
   «Rollen je Bundle», nur von einem admin. Ein Hinweis sagt, dass es
   mindestens zwei Personen braucht, die bestätigen dürfen. taflux kennt
   nur Gruppen, nicht ihre Grösse, und kann das darum nicht prüfen.

## Considered Options

- **Den Verfasser aus git lesen.** Verworfen: Mit `git_author: role` steht
  dort keine Person, und ein Commit sagt nicht, welcher Abschnitt geändert
  wurde.
- **Das Feld ohne Prüfsumme.** Verworfen: Ein Abschnitt, dessen Text an
  taflux vorbei geändert wurde, hätte weiter einen Verfasser, der den
  neuen Text nie geschrieben hat.
- **Ein fehlendes Feld dulden** (alte Abschnitte darf jede Person mit der
  Rolle confirmer bestätigen). Vom Nutzer verworfen: Es gibt keine alten
  Daten, die das rechtfertigen.
- **Bei `git_author: role` immer den Namen schreiben** oder das
  Vier-Augen-Prinzip dort sperren. Verworfen zugunsten des Pseudonyms.
- **Den Knopf «Bestätigen» für die Verfasserin ausgrauen.** Nicht gebaut:
  Dafür müsste der Editor das Feld je Abschnitt lesen. Die Ablehnung durch
  den Server sagt, warum.

## Consequences

- **Was besser wird:** «Bestätigt» heisst in einem solchen Bundle, dass eine
  zweite Person geprüft hat. Eine Änderung an taflux vorbei fällt auf,
  statt still bestätigt zu werden.
- **Was mehr Arbeit macht:** Nach einer Änderung von Hand muss jemand den
  Abschnitt über taflux speichern, bevor eine andere Person bestätigen kann.
  Jede inhaltliche Änderung schreibt eine Zeile mehr in den Header.
- **Was wir bewusst in Kauf nehmen:** Der Header nennt bei jeder Änderung
  eine Person (oder ein Pseudonym), auch in Bundles ohne Vier-Augen-Prinzip.
  Das Feld wird bei jedem Schreiben gesetzt, damit es beim Einschalten des
  Schalters schon stimmt.
- **Neu entscheiden, wenn** Pull Requests von aussen gebaut werden, oder
  wenn ein Kunde verlangt, dass der Export keine Personen nennt.

## References

- ADR 0014 (Rollen je Bundle), ADR 0019 (Schreiben im Team)
- [`further_dev/vier-augen-prinzip.md`](../further_dev/vier-augen-prinzip.md) (die Fragen vor diesem Entscheid)
- [`arbeitsweise.md`, «Sicherheitskritische Stellen»](../arbeitsweise.md#tfx-4f13e81) (Prüfung der Autorenschaft im Commit-Gate)
