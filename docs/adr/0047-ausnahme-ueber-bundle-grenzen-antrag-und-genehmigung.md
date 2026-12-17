# ADR 0047 — Ausnahme über Bundle-Grenzen: Antrag im Projekt, Genehmigung bei den Verantwortlichen der Regel, beide an den Hash der zwei Texte gebunden

## Status

Accepted, 2026-11-26. Ergänzt
[ADR 0018](0018-kante-verfeinert-ausnahme-nur-aus-widerspruch.md) (Punkt 3:
ein zweiter Weg zur Ausnahme) und
[ADR 0010](0010-leserkreis-an-der-werkzeuggrenze.md) (eine gewollte Stelle,
an der der Server Text ausserhalb des Leserkreises zeigt). Entwurf:
[`entwurf/kanten-ueber-bundle-grenzen.md`](../graveyard/entwurf/kanten-ueber-bundle-grenzen.md),
Teil E. Punkt 8 geändert durch
[ADR 0050](0050-ausnahme-durch-aufloesen-bei-vier-augen-nur-antrag.md): Hat
das Bundle der Regel `four_eyes`, schreibt das Auflösen nur den Antrag.

## Context

Eine Ausnahme (Kante mit der Rolle `exception`) entsteht nur beim Auflösen
eines Widerspruchs (ADR 0018). Dafür braucht eine Person `maintainer` und
`confirmer` in beiden Bundles und muss beide Abschnitte lesen dürfen.

Beispiel: Ein Projekt braucht eine Ausnahme von einer Firmenregel. Alle
lesen die Regel, aber nur Sicherheitsbeauftragte pflegen sie, und diese
sehen das Projekt nicht. Niemand erfüllt die Bedingungen. Schon der erste
Schritt schadet: Ein Widerspruch auf die Regel blockiert ihre Bestätigung
für alle (ADR 0036, Entscheid 1).

Drei Kopplungen verursachen das: Rechte gelten je Bundle, nicht je
Abschnitt; der Ort eines Textes bestimmt zugleich, wer ihn liest und wo er
gilt; die Ausnahme ist eine Kante beim Projekt, das Urteil gehört zur
Regel.

Wer die Ausnahme nicht lesen darf, erfährt nichts von ihr, auch nicht ihre
Existenz ([`entwurf/vorrang.md`](../entwurf/vorrang.md#tfx-b0d34e4)).

### Out of Scope

- Ausnahmen innerhalb eines Bundles regelt dieser Entscheid nicht; dort
  gilt ADR 0018 unverändert.
- Ob ein Projekt eine Firmenregel mit «widerspricht» blockieren darf,
  regelt dieser Entscheid nicht.
- Eine Ansicht der Unterschiede zwischen zwei Fassungen regelt dieser
  Entscheid nicht.

## Decision

1. **Zwei Schritte.** Im Projekt beantragt ein Mensch mit `maintainer` und
   `confirmer` beim Besitzer die Ausnahme, mit Begründung (Antrag). Ein
   `confirmer` im Bundle der Regel genehmigt oder lehnt ab (Genehmigung).
   Beides nur angemeldet und nur aus dem Editor; Agenten nie.
2. **Gilt für jede Ausnahme über Bundle-Grenzen**, unabhängig von der
   Verbindlichkeit der Regel: ein einziger Weg, und auch eine Ausnahme von
   einer Empfehlung sperrt die maschinelle Pflege der Regel.
3. **Bindung an die Texte.** Antrag und Genehmigung tragen
   `sectionFingerprint` (Titel, Text, Klassifizierung) der Ausnahme und der
   Regel. Ob die Ausnahme gilt, wird beim Lesen berechnet: nur wenn die
   Genehmigung neuer ist als jede Ablehnung und beide Hashes zum aktuellen
   Stand passen. Ändert sich einer der beiden Texte, erlischt die
   Genehmigung, und der Antrag erscheint von selbst wieder bei den
   Verantwortlichen.
4. **Was die Verantwortlichen sehen.** Den einen Abschnitt (Titel, Text,
   Klassifizierung), den Namen des Bundles, wer beantragt hat und die
   Begründung; nicht den Pfad und nichts anderes aus dem Projekt. Das ist
   die einzige Stelle, an der der Server einer Person Text aus einem Bundle
   zeigt, das sie nicht lesen darf. Jede Anzeige wird im Audit-Log als
   Auslieferung festgehalten. Jeder `confirmer` des Projekts darf dafür
   einen Abschnitt nach aussen geben; ein Abschnitt `secret` nicht.
5. **Wo gespeichert wird.** Antrag, Genehmigung und Ablehnung stehen beim
   Besitzer, an der Kante in der Datei des Projekts. Das ist die einzige
   Ausnahme von ADR 0046, Punkt 2: Die Genehmigung schreibt in eine Datei,
   in der die Person keine Rolle hat, und nur diesen einen Eintrag.
6. **Der Antrag blockiert nichts.** Bis zur Genehmigung gilt die Regel
   (fail-closed): Sie bleibt bestätigbar; die Ausnahme wird mit dem Hinweis
   «beantragt, es gilt die Regel» ausgeliefert. Wer die Regel liest, die
   Ausnahme aber nicht, erfährt in keinem Zustand etwas.
7. **Dieselbe Person** darf beantragen und genehmigen, ausser das Bundle
   der Regel hat `four_eyes`.
8. **Der Weg über `resolve_contradiction`** bleibt; über Bundle-Grenzen
   schreibt er Antrag und Genehmigung im selben Commit. Ausnahmen über
   Bundle-Grenzen, die vor diesem Entscheid entstanden, gelten weiter.

## Considered Options

- **Die Verantwortlichen der Regel werden Leser des Projekts:** verworfen.
  Sie sähen das ganze Projekt, nicht nur die Ausnahme.
- **Die Person im Projekt bekommt Rollen bei der Regel:** verworfen. Sie
  könnte die Firmenregel selbst ändern.
- **Der Ausnahmetext in einem Bundle, das beide lesen:** verworfen. Dort
  gilt er, nicht im Projekt (ADR 0036, der Ort bestimmt die Geltung).
- **Die Genehmigung in der Datei der Regel speichern:** verworfen. Alle
  Leser der Regel erführen, dass es die Ausnahme gibt; der Hash eines
  kurzen Textes liesse sich erraten.
- **Nur Ausnahmen von verbindlichen Regeln genehmigen lassen:** verworfen,
  siehe Punkt 2.
- **Der Antrag blockiert die Regel wie ein Widerspruch:** verworfen. Ein
  Projekt könnte so die Bestätigung einer Firmenregel aufhalten.

## Consequences

- Eine Ausnahme über Leserkreise hinweg wird möglich, ohne dass jemand
  mehr Rechte bekommt als den Blick auf einen Abschnitt.
- Jede Änderung an Ausnahme oder Regel braucht eine neue Genehmigung.
- Das Abschnittsverzeichnis braucht den Zustand des Antrags je Kante; beim
  ersten Lauf nach dem Update liest der Indexdienst einmal alles neu ein.

## References

- [`entwurf/kanten-ueber-bundle-grenzen.md`](../graveyard/entwurf/kanten-ueber-bundle-grenzen.md),
  Teil E und §10; ADR 0010, ADR 0018, ADR 0020, ADR 0036, ADR 0044,
  ADR 0046.
