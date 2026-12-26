# Importierte Abschnitte erscheinen nie unter «Zur Prüfung»

Stand: Der Text ist richtiggestellt, die eigene Liste (Variante A) nicht
gebaut. Aufgefallen beim Schreiben von
[`import-existing-documents.md`](../technical/guides/import-existing-documents.md).

| | |
| --- | --- |
| **Aufwand** | Variante A: klein bis mittel. Variante B: mittel, braucht einen Entscheid |
| **Bester Zeitpunkt** | Variante A vor dem ersten grösseren Import |
| **Zu entscheiden** | welche Variante; für B auch, ob [ADR 0112](../adr/0112-the-audit-log-records-no-searches-and-nothing-git-already-holds.md) geändert wird |

## Was heute gilt

Importierte Abschnitte tragen die Markierung `origin: import`. Die Ansicht
«Zur Prüfung» lässt sie weg und zeigt nur ihre Anzahl. Das ist gewollt: Ein
Import von 5'000 Abschnitten würde die wenigen Notizen verdecken, die gerade
jemand geschrieben hat.

Laut [Konzept](../taflux-konzept_verbessert.md) soll ein solcher Abschnitt
erscheinen, sobald jemand eine Antwort auf ihn stützt: «Gebrauch entscheidet,
was Prüfung verdient.» **Dieser zweite Teil fehlt.** Der Server könnte es:
`list_review_queue` nimmt im Feld `surfaced` die Abschnitte entgegen, die
eine Suche gefunden hat. Der Editor schickt dieses Feld aber nie mit, und
niemand sonst merkt sich die Treffer.

Bestätigt eine Person den Abschnitt an der Notiz selbst, fällt die Markierung
weg. Ab dann verhält er sich wie jeder andere.

Unter «Zur Prüfung» steht (`list.withheld`): «40 importierte Abschnitte sind
hier nicht aufgeführt. Bestätigen kannst du sie an der Notiz.»

**Wer es merkt:** Laura importiert 40 Dokumente. Um sie zu bestätigen, muss sie
jede Notiz einzeln öffnen; eine Liste davon gibt es nicht. Was sie auslässt,
bleibt unbestätigt, und Agenten mit einem Cloud-Modell finden es nicht.

## Wie es sein sollte

1. Der Text im Editor verspricht nur, was geschieht.
2. Wer importierte Abschnitte prüfen will, findet sie an einem Ort.
3. Was gebraucht wird, kommt zuerst dran, ohne dass taflux aufzeichnet, wer
   wonach gesucht hat.

## Varianten

**A: Eigener Stapel «Importiert».** «Zur Prüfung» bekommt neben der Anzahl
einen Knopf «Importierte zeigen». Er öffnet dieselbe Liste, nur mit den
importierten Abschnitten, eingrenzbar nach Ordner und Art. Die Person
entscheidet, womit sie beginnt.

- Dafür: Der Server kennt Markierung und Anzahl schon. Keine Suche wird
  aufgezeichnet. Der gewöhnliche Stapel bleibt kurz.
- Dagegen: Die Reihenfolge richtet sich nicht nach dem Gebrauch.

**B: Treffer am Abschnitt merken.** Findet eine Suche einen importierten
Abschnitt, merkt sich taflux nur «wurde gebraucht», ohne Anfrage, Person und
Zeit. Der Abschnitt erscheint danach unter «Zur Prüfung».

- Dafür: Das ist die Idee des Konzepts, und sie gilt auch für Agenten.
- Dagegen: ADR 0112, Punkt 3, hält fest, dass auch die gefundenen Abschnitte
  nicht aufgezeichnet werden. Der ADR müsste geändert werden. Gefunden heisst
  zudem nicht gebraucht: Eine Suche liefert viele Treffer, die niemand
  verwendet.
- Die Markierung gehörte in die Datenbank, nicht in Git, sonst entstünde bei
  jeder Suche ein Commit. Nach einem Neubau der Datenbank wäre sie weg.

**C: Der Editor schickt die Treffer der eigenen Suche mit.** Wenig Aufwand,
das Feld `surfaced` gibt es schon. Der Editor vergisst die Treffer aber beim
Schliessen, und was Agenten finden, fehlt ganz.

**Empfehlung: A.** B erst, wenn sich
zeigt, dass Teams mit dem Stapel nicht zurechtkommen.

## Was zu tun wäre

1. Den Text `list.withheld` um den Weg zur neuen Liste ergänzen, in vier
   Sprachen. Danach `pnpm i18n:gen`.
2. Für A: `list_review_queue` und die Ansicht «Zur Prüfung» um die Auswahl
   «nur importierte» erweitern, sowohl beim Lesen aus der Datenbank als auch
   aus den Dateien.
3. Test auf beiden Seiten: Der gewöhnliche Stapel enthält keine importierten
   Abschnitte, der neue enthält nur sie. Nach dem Bestätigen verschwindet der
   Abschnitt aus dem neuen Stapel.
4. Den Grund `rq.import` («das Retrieval hat diesen importierten Abschnitt
   vorgelegt») anpassen: Mit A stimmt er nicht mehr.
5. In `import-existing-documents.md` den Abschnitt «Why imported sections are
   not under ‹To review›» nachführen, ebenso das Konzept (auf Auftrag).
