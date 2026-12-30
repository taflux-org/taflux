# taflux mit einem Skript einrichten

Stand: Idee, nicht entschieden, nicht gebaut.

## Heute

Wer taflux zum ersten Mal startet, folgt einer Anleitung Schritt für Schritt: Umgebungsdatei anlegen, elf Pflichtwerte
ausfüllen, eine Anmeldung wählen, eine Wissensbasis anlegen, starten, prüfen. Das betrifft
[Run taflux with Docker Compose](../technical/guides/run-with-docker-compose.md),
[Set up taflux for development](../technical/guides/development-setup.md) (beide Englisch) und die Anleitungen in
[`docs/getting-started-demo/`](../getting-started-demo/README.md). Jede Anleitung hat dafür eigene Befehle zum Kopieren.

## Idee

Ein kleines Shellskript fragt im Terminal nach dem Nötigen und richtet alles ein:

1. **Prüfen:** Sind Docker, Node.js und pnpm da? Sind die Ports 8848 bis 8850 frei? Antworten die Modelle?
2. **Fragen**, jeweils mit einem Vorschlag:
   - Wofür: Entwicklung, eine Person allein, oder Firma mit Rauthy?
   - Ordner der Wissensbasis und der Sicherungen
   - leere Wissensbasis oder Demo, und in welcher Grösse?
   - Name und E-Mail für die Änderungen im Editor
3. **Einrichten:** Passwörter mit `openssl` erzeugen, die Umgebungsdatei schreiben, die Wissensbasis anlegen.
4. **Zeigen:** den Startbefehl mit Projektnamen und Dateien. Starten erst nach einem Ja.

Vorhanden sind schon `neue-wissensbasis.sh` (leere Wissensbasis) und `taflux demo init` (Demo).

## Regeln für das Skript

- Es überschreibt nichts: weder eine Umgebungsdatei noch einen Ordner.
- Jeder Aufbau bekommt eigene Ordner und einen eigenen Projektnamen, damit er keine bestehende Datenbank trifft.
- Passwörter erscheinen nicht auf dem Bildschirm. Die zwei für die Sicherungen nennt es mit dem Hinweis, sie zusätzlich
  im Passwort-Manager abzulegen.

## Zu klären

- **Ports:** Sie sind in `compose.yaml` fest eingetragen, wählbar sind sie nur mit HTTPS. Soll das Skript danach fragen,
  müssen sie zuerst einstellbar werden.
- **Modelle:** Herunterladen und starten bleibt Handarbeit. Reicht für den ersten Eindruck die Suche ohne Modell? Sie gibt es
  heute nur beim Start von Hand.
- **Produktion:** Das Skript ist für Demo und Entwicklung. Für drei Server bleibt die Anleitung.

## Empfehlung

Klein beginnen: nur eine Person allein, mit Demo. Danach die Befehle in der Anleitung 02 durch das Skript ersetzen, damit es
nur einen Weg gibt.
