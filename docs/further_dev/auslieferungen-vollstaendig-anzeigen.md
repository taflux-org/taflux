# Ansicht «Auslieferungen»: Suchen am Cloud-Endpunkt fehlen

Stand: nicht gebaut. Am Code gelesen und mit einem Wegwerf-Test belegt, nicht
im laufenden Betrieb mit Docker.

| | |
| --- | --- |
| **Aufwand** | mittel: Indexdienst, Lesen des Protokolls, eine Spalte im Editor, Texte in 4 Sprachen, Tests |
| **Bester Zeitpunkt** | bevor jemand den Cloud-Endpunkt suchen lässt (`cloud_access: read_write`), am besten zusammen mit der [Aufbewahrungsfrist](audit-log-aufbewahrungsfrist.md) |
| **Zu entscheiden** | ob der Text der Anfrage innen gespeichert werden darf (Empfehlung: ja) |

## Wofür die Ansicht da ist

Ein Agent am Cloud-Endpunkt bekommt nur zugelassene Abschnitte. Ob etwas
fehlte, sagt er dem Menschen oft nicht. Der Admin soll es darum im Editor
sehen: Einstellungen → «Auslieferung».

## Was heute geschieht

Zwei Dienste schreiben je ein eigenes Protokoll:

| Dienst | schreibt | in |
| --- | --- | --- |
| Cloud-Endpunkt | jede Suche, mit dem Text der Anfrage | sein Volume `cloud-state` |
| Indexdienst | **nur wenn etwas fehlte**: Zahl und Kennungen, ohne Anfrage | den Ordner der Wissensbasis |

Der Editor liest nur das zweite. Drei Suchen am Cloud-Endpunkt:

| Suche | Was geschah | Was der Admin sieht |
| --- | --- | --- |
| A | 2 Abschnitte fehlten | eine Zeile mit «2», Frage «(unbekannt)» |
| B | gezählt, nichts fehlte | **nichts** |
| C | nicht gezählt, weil der Indexdienst stillstand | **nichts** |

**Die Folge:** B und C sehen gleich aus. Bei B ist alles in Ordnung, bei C
weiss niemand, ob etwas fehlte. Und bei A weiss der Admin nicht, worum es
ging.

Früher schrieben alle Endpunkte in denselben Ordner. Seit der Cloud-Endpunkt
keinen Zugriff mehr auf die Wissensbasis hat, passt die Ansicht nicht mehr
dazu. Der Kommentar in `tools/deliveries.ts` beschreibt noch den alten Stand.

## Der verwandte Fehler in `get_delivery_status`

Dieses Werkzeug sucht eine einzelne Auslieferung. Findet es sie nur im
Protokoll, antwortet es immer `checked: true` (fest im Code), auch wenn nie
gezählt wurde. Der Test zeigt für Suche C: `checked: true, withheld: 0`, also
«geprüft, nichts fehlte».

Der Editor ruft das Werkzeug nicht auf. Der Fehler trifft darum nur eigene
Programme, die es benutzen. Bei Agenten gibt es das Werkzeug nicht.

## Vorschlag

Der Indexdienst liest die Anfragen des Cloud-Endpunkts ohnehin, um zu zählen,
samt Text. Er schreibt neu **für jede gezählte Suche** eine Zeile ins innere
Protokoll: Kennung, Raum, Anfrage, Zahl, auch wenn sie 0 ist.

| Suche | Was der Admin danach sieht |
| --- | --- |
| A | Frage A, 2 |
| B | Frage B, 0 |
| C | Frage C, «nicht geprüft» |

C erscheint, sobald der Indexdienst wieder läuft: Er liest die liegen
gebliebenen Anfragen nach. Zählt er sie dann, wird daraus ein gewöhnlicher
Fall. «Nicht geprüft» bleibt für Suchen, deren Zählung fehlschlägt.

Nichts davon geht nach draussen. Die Regel «der Cloud-Endpunkt ruft innen
niemanden auf» bleibt.

## Was zu tun wäre

1. `AuditEntry` in `audit.ts`: die Zeile `omission` auch bei 0 schreiben,
   mit Anfrage und `checked`.
2. `readDeliveries`: `checked` als drei Zustände führen: gezählt, nicht
   geprüft, unbekannt (alte Zeilen).
3. `get_delivery_status`: diesen Zustand melden statt fest `true`.
4. Editor: «nicht geprüft» anzeigen, nie als «—».
5. Test mit getrennten Ordnern wie im Betrieb, für A, B und C.
