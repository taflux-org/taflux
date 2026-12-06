---
title: "Wärmeübergangskoeffizient"
source: https://de.wikipedia.org/wiki/W%C3%A4rme%C3%BCbergangskoeffizient
revision: "268320212"
history: https://de.wikipedia.org/w/index.php?title=W%C3%A4rme%C3%BCbergangskoeffizient&action=history
retrieved: 2026-12-06
license: CC BY-SA 4.0
links: ["Wärmeübergangswiderstand","Bauphysik","Wärmedurchgang","Wärmedämmung"]
---
Der Wärmeübergangskoeffizient α (englisch h für heat transfer coefficient), auch Wärmeübergangszahl oder Wärmeübertragungskoeffizient genannt, ist ein Proportionalitätsfaktor, der die Intensität des Wärmeübergangs an einer Grenzfläche bestimmt. Der Wärmeübergangskoeffizient ist eine spezifische Kennzahl einer Konfiguration von Materialien bzw. von einem Material zu einer Umgebung in Form eines Fluids.
Einzelne Disziplinen, darunter die Bauphysik, nutzen europaweit seit Juli 1999 aufgrund international angepasster Normen statt α das englische Formelzeichen h. Diesem Umstand wird in den entsprechenden Abschnitten Rechnung getragen.

## Definition und Bedeutung

Der Wärmeübergangskoeffizient beschreibt die Fähigkeit eines Gases oder einer Flüssigkeit, Energie von der Oberfläche eines Stoffes abzuführen bzw. an die Oberfläche abzugeben. Er hängt unter anderem von der spezifischen Wärmekapazität, der Dichte und dem Wärmeleitkoeffizienten des wärmeabführenden sowie des wärmeliefernden Mediums ab. Die Berechnung des Koeffizienten für Wärmeleitung erfolgt meist über den Temperaturunterschied der beteiligten Medien.
Der Wärmeübergangskoeffizient ist im Gegensatz zur Wärmeleitfähigkeit keine reine Materialkonstante, sondern umgebungsabhängig wie von

der Strömungsgeschwindigkeit v bzw. der Art der Strömung (laminar oder turbulent),
den geometrischen Verhältnissen und
der Oberflächenbeschaffenheit.
Im Bauwesen wird häufig vereinfachend mit pauschalen Werten für den Wärmeübergangskoeffizienten gerechnet. Aufgrund der Abhängigkeit von der Strömungsgeschwindigkeit ist dies zwar ungenau, jedoch relativ unbedenklich, weil der Hauptwärmewiderstand bei Bauteilen mit Wärmedämmung nicht im Wärmeübergang liegt, sondern im Wärmedurchgang des Bauteils.

## Berechnung bei Wärmeübertragung

Es gilt:

ΔQ=α⋅A⋅(T1−T2)⋅Δt⇔Q˙=α⋅A⋅(T1−T2)⇔α=ΔQA⋅(T1−T2)⋅Δtα=Q˙A⋅(T1−T2)
mit

ΔQ: übertragene Wärmemenge
A: betrachtete Kontaktfläche / benetzte Oberfläche
T1, T2: Temperaturen der beteiligten Medien
Δt: betrachtetes Zeitintervall
Q˙: Wärmestrom
Die SI-Einheit von α ist somit Wm2⋅K.
Je nach Richtung der Wärmeübertragung wird ΔQ einen positiven oder negativen Wert annehmen.
Für Grenzschichten zwischen festen Materialien oder ruhenden Fluiden kann als absolute Größe – im Sinne einer Materialkonstante unabhängig von der Fläche – der Wärmewiderstand Rth angegeben werden:

Rth=1α⋅A=(T1−T2)⋅ΔtΔQ in KW (mit K – Kelvin, W – Watt).

## Thermodynamische Berechnungen: Lokaler Wärmeübergangskoeffizient

Lokale Werte α(x) des Wärmeübergangskoeffizienten sind für Computersimulationen und theoretische Betrachtungen wichtig. In einer dünnen Grenzschicht an der Wandoberfläche ist die Strömung laminar und der Wärmetransport erfolgt überwiegend durch Wärmeleitung. In diesem Fall ergibt sich der lokale Wärmeübergangskoeffizient zu

αGS=λδT
mit

der Wärmeleitfähigkeit λ des Fluids bei der mittleren Temperatur Tm=TF+TS2
der Fluidtemperatur TF im turbulent durchmischten Bereich, d. h. außerhalb der laminaren Grenzschicht
der lokalen Oberflächentemperatur TS der Wand (S = solid, Festkörper bzw. surface, Oberfläche).
der Dicke δT der thermischen Grenzschicht. Bei Gasen hat δT etwa die gleiche Größe wie die Dicke δ der Strömungsgrenzschicht. Das Grenzschichtverhältnis ist eine reine Funktion der Prandtl-Zahl und damit für das Fluid charakteristisch. In guter Näherung (Abweichung kleiner als 3 %) gilt:
δTδ=1Pr3
Die lokale Wärmestromdichte q˙GS durch die Grenzschicht ergibt sich aus

⇒q˙GS=Q˙GSA=αGS⋅(TF−TS).

## Thermodynamische Berechnungen: Mittlerer Wärmeübergangskoeffizient

Für technische Berechnungen werden meist mittlere Wärmeübergangskoeffizienten verwendet, die für eine gegebene Geometrie (Baugruppe) mit dem Unterschied der Fluidtemperatur am Einlauf zur mittleren Wandtemperatur definiert werden.
Der mittlere Wärmeübergangskoeffizient ist der dimensionslosen Nußelt-Zahl Nu proportional, die bei gegebener Geometrie eine reine Funktion der Reynolds- und der Prandtl-Zahl ist:

αm=λL⋅Nu(Re,Pr)
mit

der Wärmeleitfähigkeit λ des Fluids
der charakteristischen Länge L (z. B. der Durchmesser einer Düse)
der dimensionslosen Reynolds-Zahl Re=v⋅L⋅ρη
der charakteristischen Strömungsgeschwindigkeit v des Fluids (z. B. die mittlere Austrittsgeschwindigkeit aus einer Düse)
der Dichte ρ bei der arithmetisch gemittelten Temperatur des Fluids (s. o.)
der dynamischen Viskosität η
der dimensionslosen Prandtl-Zahl Pr=η⋅cpλ
der isobaren spezifischen Wärmekapazität cp.
Die Darstellung des mittleren Wärmeübergangskoeffizienten durch die Nußelt-Zahl stellt ein Ähnlichkeitsgesetz dar, bei dem stets die jeweilige Definition der charakteristischen Länge und der charakteristischen Geschwindigkeit mit angegeben werden muss.

## Thermodynamische Berechnungen: Freie Konvektion

Ist die Strömung bedingt durch freie Konvektion, so hängen der Wärmeübergangskoeffizient und die Nußelt-Zahl von der Grashof-Zahl ab.
Näherungsweise lässt sich der Wärmeübergangskoeffizient in diesem Fall mit folgenden Zahlenwertgleichungen ermitteln:

Medium Luft:   α=12⋅v+2
Medium Wasser: α=2100⋅v+580,
jeweils mit der Strömungsgeschwindigkeit v des Mediums in Metern pro Sekunde.

## Thermodynamische Berechnungen: Wärmestrahlung

Die Berechnung des Wärmeübergangskoeffizienten durch Wärmestrahlung gestaltet sich sehr viel schwieriger als im Falle der Konvektion.
Für den Wärmeübergangskoeffizient durch Strahlung eines schwarzen Körpers gilt:

## Wärmeübergangskoeffizient und -widerstand im Bauwesen

Im Bauwesen wurde vor einiger Zeit die englische Symbolik eingeführt. Daher findet sich in bauphysikalischen Formeln und Berechnungen seither die von der sonst gebräuchlichen Schreibung abweichende Bezeichnung h.
h ist definiert als die Wärmemenge, die bei ruhender Luft und einem Temperaturunterschied von 1 Kelvin (zwischen Luft und Bauteiloberfläche) über eine Fläche von 1 m² innerhalb von 1 Sekunde übertragen wird. Sie addiert sich aus einem konvektiven hc und einem Strahlungsanteil hr; der Anteil aus Konduktion wird aufgrund der geringen Wärmeleitfähigkeit der Luft vernachlässigt.

h=hr+hc  
Ein vereinfachtes Rechenverfahren zur Ermittlung von hr und hc findet sich in EN ISO 6946, Anhang A. hr wird dort nach dem Stefan-Boltzmann-Gesetz aus dem Wärmeübergangskoeffizienten aufgrund der Strahlung des schwarzen Körpers und dem Emissionsgrad des jeweiligen Oberflächenmaterials berechnet; hc ist abhängig von der räumlichen Orientierung des Wärmestroms sowie bei außenliegenden Oberflächen von der Windgeschwindigkeit. Verbindliche Werte sowohl für hc als auch für die Korrekturwerte unterschiedlicher Windgeschwindigkeiten werden – ohne Angabe der Herleitung – in Anhang A der Norm als Konstanten angegeben. Auch ein stark vereinfachendes Korrekturverfahren für nicht ebene Oberflächen wird in der Norm festgelegt.
Der Kehrwert 1/h (früher: 1/α) ist hier (abweichend von der in der Physik gebräuchlichen dimensionslosen Verwendung als Materialkonstante) lt. Norm der Wärmeübergangswiderstand Rs in (m²·K)/W.

Je höher der Wärmeübergangskoeffizient, desto schlechter ist die Wärmedämmeigenschaft der Stoffgrenze.
Je höher der Wärmeübergangswiderstand, desto besser ist die Wärmedämmeigenschaft.

## Wärmeübergangskoeffizient und -widerstand im Bauwesen: Wärmeübergangskoeffizient bei thermisch aktiven Raumumfassungen

Bei der thermischen Bauteilaktivierung – sei es als stationär wirkende Heiz-/Kühlflächen oder als instationär arbeitende Massivspeicherkörper jeweils in die Raumumfassungen (Decken, Fußböden und/oder Wänden) integriert – ist der Gesamtwärmeübergangskoeffizient (Konvektion plus Strahlung) aufgrund der relativ kleinen Temperaturdifferenzen zwischen Oberfläche und Raum für die Wärmestromdichte sehr bedeutungsvoll. Die Komplexität der Mischkonvektion (freie und erzwungene Konvektion), die Überlagerung mit dem Wärmetransport durch Strahlung und das Vorhandensein von örtlich unterschiedlichen Luft- und Strahlungstemperaturen im Raum bezogen auf die thermisch aktiven Bauteiloberflächen führen zu Schwierigkeiten bei der Ermittlung der Gesamtwärmeübergangskoeffizienten und zu unterschiedlichen Ergebnisinterpretationen. Vorteilhaft gestaltet sich in der Praxis das Arbeiten mit den sogenannten Basiskennlinien, wie beispielsweise bei der normierten Leistungsberechnung für die Fußbodenheizung eingeführt und auch für die praktische Kühldeckenauslegung verwendet, da nur die Raumtemperatur als Bezugsgröße auftritt. Die Basiskennlinie gibt die Wärmestromdichte der Heiz-/Kühlfläche in Abhängigkeit von der Flächenlage im Raum an. In der Zeitschrift Gesundheitsingenieur wurde ein allgemeingültiger Zusammenhang zwischen Gesamtwärmeübergangskoeffizienten und Basiskennlinien hergestellt.

## Normen

EN ISO 6946, als DIN :2018-03 Bauteile – Wärmedurchlasswiderstand und Wärmedurchgangskoeffizient – Berechnungsverfahren
EN ISO 7345, als DIN :2018-07 Wärmeverhalten von Gebäuden und Baustoffen – Physikalische Größen und Definitionen
EN ISO 9346, als DIN :2008-02 Wärme- und feuchtetechnisches Verhalten von Gebäuden und Baustoffen – Physikalische Größen für den Stofftransport – Begriffe
