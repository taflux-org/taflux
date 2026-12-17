# Kantenvorschläge: Lärm begrenzen, Gewichte, Schwellwerte

*Ideen, nicht geplant. Gesammelt im Gespräch zum Entwurf
[`graveyard/entwurf/kantenvorschlaege-ueberarbeitung.md`](../graveyard/entwurf/kantenvorschlaege-ueberarbeitung.md).
Gebaut wird davon erst etwas, wenn die angenommenen und abgelehnten
Vorschläge zeigen, dass es nötig ist.*

<a id="tfx-16ec8d3"></a>
## Worum es geht

Der Suggester (der Prozess `taflux-suggester`) gibt geänderte Abschnitte
und inhaltlich ähnliche Abschnitte einem Sprachmodell, das Kanten
vorschlägt. Menschen nehmen Vorschläge an oder lehnen sie ab. Zu viele
Vorschläge, die abgelehnt werden, kosten Zeit (Lärm). Heute begrenzen den
Lärm nur zwei Zahlen, unabhängig von der Art der Kante:
`max_per_run_per_bundle` und `max_open_per_section`, dazu die Listen
«Ganz ausgenommen» und «Nur innerhalb des eigenen Bundles».

<a id="tfx-12d27b5"></a>
## Arten innerhalb eines Bundles und über Bundle-Grenzen verschieden

Zwei Listen von Arten für alle Bundles: «Arten innerhalb eines Bundles»
und «Arten über Bundle-Grenzen». Beispiel: Eine Design-Richtlinie soll
Widersprüche innerhalb ihres Bundles vorgeschlagen bekommen, Widersprüche
zu anderen Bundles nicht. `scope: local` deckt das nicht ab: Es regelt,
wo eine Regel gilt, nicht, was vorgeschlagen wird.

Eine feinere Form wären Gewichte je Art, innerhalb und über Bundle-Grenzen.
Dagegen spricht: Das sind viele Zahlen, die ohne Messung niemand
begründet setzen kann.

<a id="tfx-79b3554"></a>
## Schwellwert aus der Sicherheit des Modells

Das Modell gibt je Vorschlag an, wie sicher es ist (1 bis 10); Vorschläge
unter einem Schwellwert, zum Beispiel 7, erscheinen nicht. Der Schwellwert
könnte sich anpassen, wenn Menschen viele Vorschläge (einer Art) ablehnen.

Vorsicht: Sprachmodelle schätzen ihre eigene Sicherheit schlecht ein;
kleinere lokale Modelle antworten fast immer mit 7 bis 9. Brauchbarer ist
die Zahl als Reihenfolge innerhalb einer Antwort als als feste Schwelle.

**Vorbedingung vor jeder Entscheidung über einen Schwellwert:** einige
Wochen lang je Vorschlag zwei Zahlen im Protokoll sammeln, die heute nicht
gespeichert werden: die Ähnlichkeit aus der Suche nach Bedeutung (der
Suggester kennt sie bei jedem Lauf) und die Sicherheit, die das Modell
angibt. Erst damit lässt sich prüfen, ob ein Schwellwert vor allem
Vorschläge entfernt hätte, die Menschen abgelehnt haben.

<a id="tfx-a17af4a"></a>
## Vorschläge, die niemand sehen kann

Ein Vorschlag erscheint nur bei Personen, die im Bundle des
Ausgangsabschnitts bestätigen dürfen und beide Abschnitte lesen dürfen.
Erfüllt niemand beides, sieht ihn niemand, und er zählt trotzdem gegen
`max_open_per_section`. Im Alltag selten; wenn es auffällt: solche
Vorschläge nicht zählen oder gar nicht ins Protokoll schreiben. Der
Suggester kennt die Rollen der Bundles, aber nicht die Mitglieder der
Gruppen beim Identity Provider (IdP); er könnte es nur annähernd prüfen.

<a id="tfx-d6d8760"></a>
## Eigener Bereich: die Person entscheidet selbst

Heute schaltet nur ein Admin die Kantenvorschläge für alle eigenen
Bereiche zusammen ein oder aus. Denkbar: Die Person darf sie für ihren
Bereich nur abschalten, nie einschalten, wenn der Admin sie ausgeschaltet
hat. Dafür bräuchte es einen Ort, an dem die Person das speichern darf;
das Manifest des Bereichs ändert sie heute nicht selbst (ADR 0078).
