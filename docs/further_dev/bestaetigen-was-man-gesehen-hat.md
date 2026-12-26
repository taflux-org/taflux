# Bestätigen: nur den Text, den man gesehen hat

Stand: gebaut. Wie es heute funktioniert, steht in
[`confirm-a-section.md`](../technical/ux/user-flows/confirm-a-section.md). Diese
Notiz hält fest, warum.

## Sammelbestätigung: bewusst nicht

Das [Konzept](../taflux-konzept_verbessert.md) schliesst sie aus: «Ein
Gütesiegel, das man im Dutzend vergibt, ist keines.» Bestätigt wird jeder
Abschnitt einzeln. Der Editor macht es schnell: «Bestätigen und weiter»
öffnet gleich den nächsten.

Das alte Betriebshandbuch beschrieb einen «Migrationsmodus», der einen ganzen
Bestand als bestätigt ansieht. Er widerspricht dem Konzept und wurde nie
gebaut. **Dabei bleibt es.**

**Wen das trifft:** nur Agenten mit einem Cloud-Modell. Der Editor und der
lokale Agent finden unbestätigte Abschnitte sofort. Wer importiert, bestätigt
darum zuerst, was das Cloud-Modell wirklich braucht.

## Die frühere Lücke

`confirm_section` bekam Datei, Abschnitt und die gesehene Stufe, aber
**nicht, welchen Text die Person gelesen hat**. Der Server bestätigte
den Text, der gerade gespeichert war.

**Beispiel:** Laura liest einen Abschnitt. Während sie liest, ändert ein Agent
eine Zahl darin. Laura klickt auf «Bestätigen». Jetzt steht sie für eine Zahl
ein, die sie nie gesehen hat, und der Abschnitt geht an das Cloud-Modell.

**Wer es merkt:** niemand. In git steht die richtige Reihenfolge, aber der
Abschnitt gilt als geprüft.

Bei der Stufe ist es schon gelöst: Weicht die gesehene von der gespeicherten
ab, wird sie nicht bestätigt.

## Entscheid

1. **Beim Öffnen** schickt der Server zu jedem Abschnitt eine Prüfsumme mit
   (`seen_hash`), nur an Menschen. Die Quarantäne-Liste enthält sie auch.
2. **Beim Bestätigen** schickt der Editor sie unverändert zurück. Sie ist
   Pflicht.
3. **Der Server** berechnet sie aus dem gespeicherten Stand neu. Weicht sie ab
   oder fehlt sie, wird nichts bestätigt (`assertConfirmedAsSeen` in
   `section-state.ts`). Der Editor zeigt die neue Fassung.

**Was zählt:** Titel und Text. Aus «Höchstlänge» kann «Mindestlänge» werden,
ohne dass sich der Text ändert. Die Adressen von Links und die Schreibweise des
Markdown zählen nicht, wie beim Speichern. Bei der Stufe bleibt es wie bisher:
Weicht die gesehene ab, wird nur sie nicht bestätigt.

## Verworfen

- **Titel und Text statt der Prüfsumme schicken:** Der Schutz ist derselbe. Mit
  der Prüfsumme steht aber nur im Server, was als Änderung gilt.
- **Die vorhandene Prüfsumme des Texts verwenden (`derived.hash`):** Sie
  enthält den Titel nicht, und eine geänderte Link-Adresse zählt mit.
- **Der Editor berechnet die Prüfsumme:** Die Funktion dafür gibt es im Browser
  nur über HTTPS und auf `localhost`.
- **Die Angabe freiwillig machen:** Eine vergessene Stelle im Editor würde
  weiterhin ungeprüft bestätigen, und niemand merkte es.

## Nicht betroffen

- «Speichern und bestätigen» prüfte den gelesenen Text schon (`base_body`).
- Eine Notiz verschieben und gleich bestätigen prüft die ganze Notiz
  (`base_fingerprint`).
- «Freigeben» in der Quarantäne bestätigt nichts und prüft darum nichts.
