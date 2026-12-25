# Bestätigen: nur den Text, den man gesehen hat

Stand: nicht gebaut. Aufgefallen bei der Frage, ob sich viele Abschnitte auf
einmal bestätigen lassen sollen.

| | |
| --- | --- |
| **Aufwand** | klein bis mittel: ein Feld am Werkzeug, eine Prüfung, der Editor schickt es mit; Tests |
| **Bester Zeitpunkt** | vor dem ersten Betrieb mit mehreren Personen oder mit schreibenden Agenten |
| **Zu entscheiden** | nichts Grundsätzliches |

## Sammelbestätigung: bewusst nicht

Das [Konzept](../taflux-konzept_verbessert.md) schliesst sie aus: «Ein
Gütesiegel, das man im Dutzend vergibt, ist keines.» Bestätigt wird jeder
Abschnitt einzeln. Der Editor macht es schnell: «Bestätigen und weiter»
öffnet gleich den nächsten.

Das alte Betriebshandbuch beschrieb einen «Migrationsmodus», der einen ganzen
Bestand als bestätigt ansieht. Er widerspricht dem Konzept und wurde nie
gebaut. **Empfehlung: dabei bleiben.**

**Wen das trifft:** nur Agenten mit einem Cloud-Modell. Der Editor und der
lokale Agent finden unbestätigte Abschnitte sofort. Wer importiert, bestätigt
darum zuerst, was das Cloud-Modell wirklich braucht.

## Die Lücke

`confirm_section` bekommt Datei, Abschnitt und die gesehene Stufe, aber
**nicht, welchen Text die Person gelesen hat**. Der Server bestätigt den
Text, der gerade gespeichert ist.

**Beispiel:** Laura liest einen Abschnitt. Während sie liest, ändert ein Agent
eine Zahl darin. Laura klickt auf «Bestätigen». Jetzt steht sie für eine Zahl
ein, die sie nie gesehen hat, und der Abschnitt geht an das Cloud-Modell.

**Wer es merkt:** niemand. In git steht die richtige Reihenfolge, aber der
Abschnitt gilt als geprüft.

Bei der Stufe ist es schon gelöst: Weicht die gesehene von der gespeicherten
ab, wird sie nicht bestätigt.

## Vorschlag

Der Editor schickt die Prüfsumme des angezeigten Texts mit (`seen_hash`).
Stimmt sie nicht mit dem gespeicherten Text überein, lehnt der Server mit
`section_changed` ab, und der Editor zeigt die neue Fassung. Beim Speichern
gibt es diese Prüfung schon.

## Was zu tun wäre

1. Vorher prüfen: Lädt der Editor den Abschnitt vor dem Bestätigen neu? Dann
   ist das Zeitfenster klein, aber nicht weg.
2. `confirm_section` um `seen_hash` erweitern, im Editor mitschicken.
3. Test auf beiden Seiten: gleicher Text wird bestätigt, ein inzwischen
   geänderter nicht.
4. Dasselbe für «Freigeben und bestätigen» in der Quarantäne ansehen.
