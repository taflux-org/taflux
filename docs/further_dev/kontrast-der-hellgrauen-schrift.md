# Kontrast der hellgrauen Schrift im Editor

Stand: nicht gebaut. Aufgefallen beim Schreiben von
[Design system](../technical/ux/design-system.md#accessibility).

| | |
| --- | --- |
| **Aufwand** | klein: ein Farbwert in einer Datei, danach alle Ansichten ansehen |
| **Bester Zeitpunkt** | sofort, unabhängig von allem anderen; vor einer Vorführung lohnt es sich doppelt |
| **Zu entscheiden** | ob der dunklere Ton gefällt |

## Was heute gilt

`--ink-mute` (`#8b8271` in `packages/editor/src/styles.css`) färbt
Nebenangaben. Die Richtlinie WCAG verlangt für kleine Schrift (Stufe AA)
einen Kontrast von mindestens 4,5 zu 1. Berechnet:

| Hintergrund | heute `#8b8271` | Vorschlag `#726a59` |
| --- | --- | --- |
| Papier `--paper` | 3,5 | 4,9 |
| Fläche `--raised` | 3,8 | 5,3 |
| Zeile unter dem Mauszeiger `--hover` | 3,3 | 4,6 |
| gewählte Zeile `--row-shown` | 3,4 | 4,8 |

**Wer es merkt:** Menschen mit schwächeren Augen, und alle an einem
Beamer oder in der Sonne. Sie übersehen Nebenangaben.

## Vorschlag

`--ink-mute: #726a59`. Der Ton bleibt gleich, nur dunkler. Der Abstand zur
nächsten Stufe `--ink-soft` (7,3 zu 1 auf Papier) bleibt sichtbar.

## Was zu tun wäre

1. Den Wert ändern. Er steht an einer Stelle und gilt an über hundert.
2. Prüfen, ob irgendwo `opacity` die Schrift zusätzlich aufhellt. Dort
   genügt der neue Wert allein nicht.
3. Start, Suche, Notiz, Explorer und Einstellungen ansehen.
4. Die «Known gap» in der Doku streichen.

**Damit es so bleibt:** ein kleiner Test, der den Kontrast aus den
Farbwerten berechnet. Er braucht keinen Browser.
