# Kontrast der hellgrauen Schrift im Editor

Stand: gebaut. Beschrieben in
[Design system](../technical/ux/design-system.md#accessibility).

## Was vorher galt

`--ink-mute` (`#8b8271` in `packages/editor/src/styles.css`) färbt
Nebenangaben. Die Richtlinie WCAG verlangt für kleine Schrift (Stufe AA)
einen Kontrast von mindestens 4,5 zu 1. Berechnet:

| Hintergrund | vorher `#8b8271` | jetzt `#726a59` |
| --- | --- | --- |
| Papier `--paper` | 3,5 | 4,9 |
| Fläche `--raised` | 3,8 | 5,3 |
| Zeile unter dem Mauszeiger `--hover` | 3,3 | 4,6 |
| gewählte Zeile `--row-shown` | 3,4 | 4,8 |

**Wer es merkt:** Menschen mit schwächeren Augen, und alle an einem
Beamer oder in der Sonne. Sie übersehen Nebenangaben.

## Entscheid

`--ink-mute: #726a59`. Der Ton bleibt gleich, nur dunkler. Der Abstand zur
nächsten Stufe `--ink-soft` (7,3 zu 1 auf Papier) bleibt sichtbar.

Ein Test (`packages/editor/test/contrast.test.ts`) berechnet den Kontrast aus
den Farbwerten. So kommt ein zu helles Grau nicht unbemerkt zurück.

## Was bleibt

Auf der gewählten Zeile, wo man einen Ordner wählt (`#ece8db`), erreicht der
neue Ton 4,4. Betroffen ist nur die Anzahl neben dem Ordner. Man könnte dort
`--ink-soft` verwenden.
