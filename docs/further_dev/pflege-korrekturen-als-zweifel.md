# Pflege: häufige Korrekturen als Grund für «im Zweifel»

Stand: Idee, nicht gebaut, nicht entschieden. Aufgefallen beim Schreiben
des Glossars ([`maintenance.md`](../architecture/glossary/maintenance.md)).
Gehört zur maschinellen Pflege
([Konzept, «Maschinelle Pflege»](../taflux-konzept_verbessert.md#maschinelle-pflege-erneuern-und-fortschreiben),
Meilenstein 6), die noch nicht gebaut ist.

## Die Idee

Steht ein Abschnitt auf «Mensch im Zweifel» (`human_on_doubt`), darf taflux
ihn später im gesetzten Rahmen selbst ändern. Ob ein Zweifel besteht,
entscheidet eine feste Regel, nie das Modell. Das Konzept nennt dafür unter
anderem: Text wird gelöscht, eine Zahl ändert sich, ein ähnlicher Abschnitt
widerspricht.

Ein weiteres Kriterium könnte sein: **Mussten Menschen Änderungen von
Agenten hier oft korrigieren?** Dann geht die nächste Änderung zuerst an
einen Menschen.

**Beispiel:** Ein Agent hat die Liste der Software-Versionen fünfmal
nachgeführt. Dreimal hat Laura den Text danach berichtigt. Die sechste
Änderung wird nur vorgeschlagen, Laura entscheidet.

## Was es dazu schon gibt

- **Im Konzept:** die «Rücknahmequote maschineller Änderungen», aber nur
  als Kennzahl für die Trefferqualität. Neu wäre, dass sie bestimmt, was
  automatisch geändert werden darf.
- **In git:** Jeder Commit nennt mit `Taflux-Actor`, ob ein Mensch oder ein
  Agent geschrieben hat. Damit lässt sich im Nachhinein auszählen, wie oft
  ein Mensch auf einen Agenten folgte.
- **Am Abschnitt:** `previous` nennt nach einer Änderung durch einen
  Agenten den Commit mit dem ersetzten Text. Beim Speichern oder Bestätigen
  durch einen Menschen fällt die Angabe weg. Sie allein genügt also nicht
  zum Zählen.

## Was zu klären wäre

- **Was ist eine Korrektur?** Ein Mensch kann den Text auch ändern, weil
  sich die Welt geändert hat oder weil er etwas ergänzt. Mögliche Regel:
  Es zählt nur, was er an den Stellen ändert, die der Agent geschrieben hat,
  und nur bis zur ersten Bestätigung danach.
- **Wofür wird gezählt?** Je Abschnitt gibt es oft zu wenige Änderungen für
  eine Aussage. Möglich wären auch der Typ, das Bundle, die Quelle oder das
  Programm des Agenten.
- **Ab wann?** Eine Anzahl («2 der letzten 5») ist leichter zu erklären als
  ein Prozentwert.
- **Wie kommt man zurück?** Zum Beispiel, wenn ein Mensch mehrere
  Vorschläge hintereinander unverändert annimmt. Das Konzept verlangt aber,
  dass eine Maschine ihren Rahmen nur verkleinert, nie erweitert. Lockern
  müsste darum ein Mensch.
- **Wo steht die Zahl?** Laut Konzept gehören Messwerte in den Index, nicht
  in den Header der Notiz. Sie müsste sich aus git neu berechnen lassen
  (ADR 0025).
- **Datenschutz:** Gezählt werden Korrekturen an Texten, nicht Leistungen
  von Personen. Die Auswertung braucht keinen Namen.

## Vorsicht

- **Wenige Korrekturen heissen nicht «gut».** Vielleicht hat niemand
  hingesehen. Das Kriterium darf darum nur bremsen und nie eine Änderung
  erlauben, die eine andere Regel verbietet.
- Es ersetzt keine der Sperren im Konzept, es kommt dazu.
