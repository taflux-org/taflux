# Bundles beschreiben sich selbst: `title`, `description`, `license`

Stand: nicht gebaut, nicht entschieden. Aufgefallen beim Umstieg auf
OKF v0.3 ([`entwurf/okf-v0.3.md`](../entwurf/okf-v0.3.md#tfx-6a5c835)).
Empfehlung: als eigener, kleiner Auftrag bauen, nach dem Umstieg.

## Was OKF v0.3 anbietet

Die `index.md` an der Wurzel eines Bundles darf seit v0.3 diese Schlüssel
tragen ([`okf/okf-v0.3.md`](../okf/okf-v0.3.md), §8.1):

- `title`: ein Name für Menschen;
- `description`: **ein** Satz, wofür das Bundle da ist und wann man es
  benutzt. Die Spezifikation nennt den Zweck ausdrücklich: Ein Agent mit
  Zugriff auf viele Bundles liest diesen Satz, um das richtige zu wählen;
- `license`: die Lizenz des Inhalts, als SPDX-Ausdruck (zum Beispiel
  `CC-BY-4.0`) oder als Pfad zu einer Lizenzdatei im Bundle.

Wer `index.md` neu erzeugt, MUSS diese Angaben behalten.

## Was taflux heute tut

- taflux erzeugt `index.md` jedes Bundles selbst und schreibt dort nur
  `okf_version` (`packages/knowledge-store/src/bundle-index.ts`). Von Hand
  ergänzte Schlüssel würden beim nächsten Erzeugen verschwinden; das Gate
  lässt sie seit ADR 0096 zu, aber niemand schreibt sie.
- Das Manifest `.taflux.yaml` kennt weder Titel noch Beschreibung
  (`BundleManifest` in `packages/knowledge-store/src/bundles.ts`).
- Das Werkzeug `list_bundles` nennt einem Agenten Pfad, Kennung,
  Leserkreis, Rollen und die Zahl der Notizen
  (`packages/mcp-server/src/tools/overview.ts`). Wofür ein Bundle da ist,
  muss der Agent aus dem Pfad erraten (`brandschutz`, `normen`,
  `projekte/rietli`).

## Vorschlag

1. **Im Manifest** drei freiwillige Schlüssel: `title`, `description`,
   `license`. Ein Admin setzt sie (wie die übrigen Angaben im Manifest).
   Die Wahrheit bleibt im Manifest, weil dort alles über ein Bundle steht
   und `index.md` erzeugt wird.
2. **In `index.md`** schreibt der Generator sie aus dem Manifest in das
   Frontmatter, nach `okf_version`. So liest auch ein fremdes Programm,
   was das Bundle ist.
3. **In `list_bundles`** bekommt jedes Bundle `title` und `description`,
   wo gesetzt. Das ist der eigentliche Nutzen: Ein Agent wählt das Bundle
   nach seinem Zweck, nicht nach seinem Pfad.
4. **Im Editor** zeigt der Ordnerbaum (ADR 0093) den Titel, wo gesetzt,
   und die Beschreibung als Hinweis.

## Was zu klären wäre

- **Vertraulichkeit:** Die Beschreibung steht für jeden, der das Bundle
  sieht, auch in einem Export. Darf sie für Leser sichtbar sein, die das
  Bundle nicht lesen dürfen (ADR 0015: gesperrte Bundles sind
  unsichtbar)? Empfehlung: nein, `list_bundles` zeigt sie nur bei
  `readable: true`.
- **Wer setzt sie?** Empfehlung: wie das übrige Manifest nur ein Admin;
  ein Werkzeug für Agenten gibt es nicht.
- **Sprache:** Eine Beschreibung je Bundle, in der Sprache des Betriebs;
  keine Übersetzungen.

## Aufwand

Klein (S bis M): Manifest lesen, Generator, `list_bundles`, ein Feld im
Editor, Tests. Die Ausgabe von `list_bundles` ändert sich; die Eingabe
nicht.
