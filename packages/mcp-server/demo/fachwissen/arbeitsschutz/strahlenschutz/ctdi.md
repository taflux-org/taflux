---
title: "CTDI"
source: https://de.wikipedia.org/wiki/CTDI
revision: "260042512"
history: https://de.wikipedia.org/w/index.php?title=CTDI&action=history
retrieved: 2026-12-06
license: CC BY-SA 4.0
links: ["Dosis-Längen-Produkt","Energiedosis","Gray"]
---
Der CTDI ist eine Messgröße in der Dosimetrie und Grundlage für die Berechnung der Strahlenbelastung während einer Röntgenaufnahme mit Hilfe eines Computertomographen. Die Abkürzung steht für "Computed Tomography Dose Index".
Im Gegensatz zu anderen Verfahren der diagnostischen Radiologie wird der Patient während einer computertomographischen Untersuchung von allen Seiten angestrahlt. Der Röntgenstrahl ist außerdem nicht breit aufgefächert, sondern zu einem in Richtung der Rotationsachse der Röntgenröhre sehr schmalen Schlitz hin kollimiert. Auch außerhalb der eigentlichen Schicht finden sich durch Streustrahlung nicht unerhebliche Dosisanteile.
Der CTDI entspricht der Energiedosis, die in einem angenommenen, rechteckigen Profil der vom Hersteller angegebenen Schichtdicke des CTs absorbiert worden wäre. Außerhalb der Schicht liegende Dosisanteile werden dabei zur Schichtdosis addiert.
Führt man eine Computertomographie durch, bei der mehrere Schichten aneinandergereiht werden, kommt es durch den Beitrag der Streustrahlung zu einer höheren Dosis als bei der Untersuchung mit Einzelschichten. Um diese Dosis, die sich aus einer Mehrschichtuntersuchung ergibt, zu berechnen, wurde der "Multiple Slice Average Dose" vorgeschlagen:

MSAD=1nT∫−∞∞D(z)dz
Mit:
T = Schichtdicke
n = Zahl der Schichten
D = gemessene Dosis
Die z-Achse steht senkrecht zur Bildebene und verläuft in Richtung der Patientenlängsachse.

Theoretisch müsste die Streustrahlung unendlich in positiver und negativer Richtung der z-Achse berücksichtigt werden. Da dies in der Praxis nicht möglich ist, wurde der CTDIFDA von der FDA 1981 eingeführt, der das Integral der Strahlendosis in den benachbarten 14 Schichten zur Messebene bildet:
CTDIFDA=1nT∫−7T7TD(z)dz

Der CTDI wird mit Hilfe von Wasserphantomen bestimmt, die die Verhältnisse innerhalb des menschlichen Körpers möglichst ideal simulieren. Wenn der CTDI ohne Verwendung eines Phantoms in Luft ermittelt wird, spricht man vom CTDILuft. Die Maßeinheit des CTDI ist das mGy (Milli-Gray). Durch Multiplikation des CTDI mit der Länge des Untersuchungsvolumens erhält man das Dosis-Längen-Produkt (DLP); es quantifiziert die gesamte Strahlenexposition des Patienten während einer CT-Untersuchung.

## CTDI beim Spiral-CT

Bei den meisten CT-Untersuchungen erfolgt simultan zur Rotation der Röhre auch eine Translationsbewegung des Patiententisches.
Das Verhältnis zwischen der zurückgelegten Strecke d360° für eine volle Röhren-Rotation zur Strahlkollimation C wird als Pitchfaktor bezeichnet und muss bei der Berechnung des CTDI berücksichtigt werden.
Es gilt:
P=d360∘C
Die Strahlkollimation C ist die Gesamtdicke aller gleichzeitig aufgenommenen Schichten.
Damit berechnet sich der sog. CTDIvol zu:
CTDIvol=CTDIwP
CTDI beim Spiral-CT

## Messung des CTDI

Für Qualitätssicherungen und Angabe der Patientendosis von CT-Aufnahmen wurde entsprechend der Messstandard CTDI100 definiert, welcher das gemessene Kerma in Luft in einem Intervall von z=±50 mm in einem entsprechenden CTDI-Phantom angibt:
CTDI100=1n⋅h∫−50mm+50mmdzD(z),
wobei n die Anzahl gleichzeitig aufgenommener Schichten der Dicke h ist.
Für die Messung des CTDI100 wird in der Regel ein PMMA-Phantom mit einer Länge von 150 mm Länge und eine Ionisationskammer mit einer Länge von 100 mm genutzt, wodurch sowohl die geschwächte Nutzstrahlung als auch Streustrahlung aus dem Phantom erfasst wird.
Um verschiedene Bereiche des Körpers und sowohl Erwachsene, als auch Kinder durch die Messungen wiedergeben zu können, werden Phantome in den Durchmessern 10 cm (Kinder Schädel), 16 cm (Kinder Torso, Erwachsene Schädel) und 32 cm (Erwachsene Torso) definiert.
Die Messung erfolgt dabei in 5 verschiedenen Positionen im Phantom, wobei über eine zentrale Messposition mit vier peripheren Messpositionen in 10 mm Tiefe der gewichtete CTDI:
CTDIw=13CTDI100z+23CTDI100p
ermittelt wird. Der CTDI100p ist hier bereits über die vier peripheren Messpositionen gemittelt.
Diese Definition ist jedoch bereits bei Strahlungsbreiten von über 40 mm durch fehlende Streustrahlungsanteile ungenau gegenüber dem CTDI∞, bzw. MSAD.
Hierzu wurde in dem IAEA Bericht Nr. 5 und IEC 60601-2-44 der CTDI100 für Strahlungsbreiten h≥40 mm um Messungen in freier Luft bei einer Referenzbreite hRef≤20 mm angepasst:
CTDI100=1hRef∫−50mm+50mmdzDRef(z)×CTDIfrei−Luft,hCTDIfrei−Luft,Ref,
mit CTDIfrei−Luft gemessen mit einer Ionisationskammer in freier Luft bei Referenzbreite und gewünschter Strahlungsbreite.
