# Erweiterung: Suche nur in einem Projekt (Herkunft des Suchraums)

*Notiz 2026-11-18, nicht eingeplant. Hält fest, was aus dem gestrichenen
Punkt `SearchSpace` (`graveyard/entwurf-meilenstein-5-v1.md`, §7.1) werden könnte.
Bezug: ADR 0009, Konzept «Suchraum je Anfrage» (`taflux-konzept_verbessert.md`,
Zeile 2545).*

## Was heute gilt

Eine Suche bekommt die Liste aller Bundles, die der Fragende lesen darf
(`ReadableBundles`, ADR 0009). Eine Suche, die in einem bestimmten Projekt
beginnt und nur dessen Bundle und die eingeschlossenen Bundles durchsucht,
gibt es nicht.

## Was damit gemeint wäre

Ein Suchraum mit Herkunft: Das Bundle, von dem aus gefragt wird (die Herkunft),
samt den Bundles, die es einschliesst, geschnitten mit den Bundles, die der
Fragende lesen darf.

Das Konzept beschreibt den Suchraum so. Die gebaute Fassung nimmt die Herkunft
nicht auf. Das ist eine Abweichung vom Konzept und noch offen (siehe unten).

## Vorteile

- Eine Suche in einem Projekt liefert keine Treffer aus anderen Projekten.
- Ein Einschluss wirkt dort, wo er gilt: Nur was die Herkunft einschliesst,
  kommt in die Suche.

## Nachteile

- Ein zweiter Begriff neben der Liste der lesbaren Bundles, und zwei Stellen,
  die Herkunft und Liste zusammenführen.
- Mehr Tests: Herkunft fehlt, Herkunft nicht lesbar, Einschluss wird enger.
- Heute gibt es keinen Anlass dafür.

## Wie es später nachgerüstet würde

Die Herkunft würde als Schnittmenge vor `readableBundlesFor` gebildet. Der
Index bekäme weiterhin nur die Liste `ReadableBundles`. Nach dem heutigen Stand
müsste der Index dafür nicht geändert werden. Das ist ungeprüft.

## Anlass zum Bauen

- Ein Kunde verlangt, nur in einem Projekt zu suchen, oder
- der Editor soll ein Projekt als Startpunkt der Suche haben.

## Offen

- Konzept und gebaute Fassung passen nicht zusammen. Entweder das Konzept
  angleichen oder ADR 0009 ändern. Das wird vorgelegt, nicht selbst entschieden.
