# taflux - Wissen für Mensch und KI. Geprüft. Gültig. Geschützt.

> Agenten schreiben. Menschen bestätigen. Jeder Agent sieht nur, wofür er freigegeben ist.

[English](README.md)

taflux ist eine Wissensbasis für KI-Agenten, die weiss, was noch gilt, was
ein Mensch geprüft hat und was die Cloud nie sehen darf. Das Wissen liegt
als Markdown in git. Agenten lesen und schreiben es über das Model Context
Protocol (MCP); Menschen prüfen und bestätigen es in einem Editor im
Browser, ohne git zu kennen.

- **Von einem Menschen bestätigt.** Ein Agent darf schreiben, aber nur eine
  benannte Person kann einen Abschnitt bestätigen. Jede Bestätigung hält
  fest, wer bestätigt hat und wann.
- **Vertraulich je Abschnitt.** Jeder Abschnitt hat eine Einstufung. Ein
  Cloud-Agent bekommt nur, was sein Trust Space (Vertrauensraum) zulässt;
  der Rest kommt nie in seinen Index.
- **Ein offenes Format.** Jede Datei ist ein gültiges Konzept im Open
  Knowledge Format (OKF) v0.3. Ein Export kommt nur aus dem
  uneingeschränkten Vertrauensraum, der jede Einstufung bis `secret`
  zulässt. Er lässt weg, was stillgelegt ist, und ändert sonst nichts, auf
  Wunsch ausser Links auf Abschnitte, die er weglässt.

---
taflux entstand durch KI-gestütztes Software Engineering (AISE) – für maximale Geschwindigkeit von der ersten Idee bis zum jetzigen Code sowie der aktuellen Dokumentation.

## In Aktion

**Überblick: Claude über MCP und der Roundtrip im Editor** (etwas mehr als 2 Minuten)\
Ein Agent (Claude) liest und schreibt über MCP in die Wissensbasis. Ein
Mensch prüft im Editor, nimmt Änderungen vor und bestätigt diese. Der Agent (Claude) 
berücksichtigt die neuen Informationen bei der nächsten Recherche-Aufgabe.

[Video ansehen: `claude-roundtrip.mp4`](https://github.com/user-attachments/assets/45f2c5a0-4505-421a-9d50-259f8e53216e)


**Beispiel: einen Widerspruch auflösen** (gut 1½ Minuten)\
Zwei Abschnitte sagen Verschiedenes. Die Kante «Widerspruch» blockiert die
Bestätigung, bis jemand entscheidet, was gilt.



[Video ansehen: `widerspruch.mp4`](https://github.com/user-attachments/assets/98d7cf3c-2a75-44d7-980c-dc98a73209bd)

## Im Vergleich

|                                    | Obsidian | Notion | Confluence | Docmost | taflux |
| --- | --- | --- | --- | --- | --- |
| **Für**                            | die Notizen einer Person | den Arbeitsbereich eines Teams | das Wiki einer Firma | das Wiki eines Teams, selbst gehostet | das Wissen einer Firma, für Menschen und Agenten |
| **Wo es liegt**                    | Markdown-Dateien auf deinem Rechner | in der Cloud von Notion | meist in der Cloud von Atlassian | eine Datenbank auf deinem eigenen Server | Markdown in git, auf deinem eigenen Server |
| **KI Agenten**                     | über Plugins der Community | offizieller MCP-Server | Atlassian Rovo, offizieller MCP-Server | KI-Chat und -Suche, MCP-Server | MCP eingebaut; Agenten schreiben, Menschen bestätigen |
| **Was eine Notiz über sich weiss** | – | Versionen der Seite | Versionen und Status der Seite | Versionen der Seite, Seitenprüfung | je Abschnitt: gilt es noch?, von wem und wann bestätigt, wie vertraulich |
| **Verknüpfungen**                  | Links und ein Graph | Relationen zwischen Datenbanken | Links, Seitenbaum, Jira-Vorgänge | Links, Seitenbaum | Kanten mit Bedeutung und Folgen: Widersprüche blockieren, bis jemand sie auflöst |
| **Prüfung**                        | – | Rechte je Seite | Rechte je Bereich und Seite | Rollen und Gruppen je Bereich | Rollen je Bundle, Vier-Augen-Prinzip |
| **Stärken**                        | schnell, Plugins, offline | ausgereift, für alle einfach | ausgereift, viele Apps, nah an Jira | Open Source, gemeinsam in Echtzeit bearbeiten, Diagramme eingebaut | Vertrauen und Vertraulichkeit je Abschnitt |
| **Schwächen**                      | keine Prüfung, keine Rollen | die Daten liegen in fremder Cloud | schwerfällig; kostet je Person | junges Projekt; manches nur in der Enterprise-Edition | pre-alpha status; einfacher Editor; nur selbst gehostet |

**Stand:** pre-alpha; noch nirgends im Betrieb.

## Ausprobieren

Beide Wege laufen auf einem Mac mit Docker. Zuerst
[`00-vorbereitung.md`](docs/getting-started-demo/00-vorbereitung.md) (was zu installieren
ist, die Modelle für die Suche).

### Eine Person: Modus für eine einzelne Person

Eine Person, kein Identity Provider: taflux nimmt die Person aus seiner
Konfiguration als angemeldet. Nur für eine Vorführung oder einen Test
([`SECURITY.md`](SECURITY.md)). Anleitung:
[`02-einzelperson.md`](docs/getting-started-demo/02-einzelperson.md).

### Ein Team: die grosse Demo mit Anmeldung

Die grosse Demo «Ingenieurbüro»: zehn Personen, rund 180 Notizen, fünf
Kundenprojekte. Die Personen melden sich bei einem Identity Provider
(Rauthy) mit OpenID Connect (OIDC) an. Anleitung:
[`05-demo-szenarien.md`](docs/getting-started-demo/05-demo-szenarien.md).

Entwicklung von Hand: [`INSTALL.md`](INSTALL.md). Alle Tests:
[`TEST.md`](TEST.md).

## Dokumentation

| Dokument | Beantwortet |
| --- | --- |
| [`docs/technical/`](docs/technical/index.md) | Wie es **funktioniert**: Architektur, Abläufe, Schnittstellen, Berechtigungen, Anleitungen und Glossar (Englisch) |
| [`INSTALL.md`](INSTALL.md) | **Installieren**: welcher Weg passt, und der kürzeste Weg zu einem laufenden Editor (Englisch) |
| [`TEST.md`](TEST.md) | **Testen**: die fünf Prüfungen und die Test-Datenbank, kurz (englisch) |
| [`docs/getting-started-demo/`](docs/getting-started-demo/README.md) | **Vorführen**: vier Aufbauten mit Docker, von einer Entwicklerin bis zum KMU mit Keycloak, je mit Sicherung in einen Ordner und nach S3 |
| [`docs/run-in-containers.md`](docs/run-in-containers.md) | **Betrieb** mit Docker Compose: führt zu den Anleitungen für Einrichtung, Modelle, Sichern und Wiederherstellen (englisch) |
| [`docs/operations-handbook.md`](docs/operations-handbook.md) | Was der **Betreiber** entscheiden muss und was der Code nicht zusichert (englisch) |
| [`docs/adr/`](docs/adr/) | Architekturentscheide, z. B. [ADR 0002](docs/adr/0002-eingang-rpxy.md): rpxy als Eingang |
| [`docs/taflux-konzept_verbessert.md`](docs/taflux-konzept_verbessert.md) | Warum es so gebaut ist |
| [`docs/glossary.md`](docs/glossary.md) | Begriffe: wo jeder erklärt ist (englisch); deutsch ↔ englisch: [`docs/glossar-de-en.md`](docs/glossar-de-en.md) |
| [`SECURITY.md`](SECURITY.md) | Wie man eine Schwachstelle meldet, und die **bekannten Grenzen** (Englisch) |
| [`docs/entwurf/`](docs/entwurf/) | Entwürfe und Bauvorlagen, eine Datei je Vorhaben |

## Lizenz

Apache License 2.0 ([`LICENSE`](LICENSE),
[ADR 0052](docs/adr/0052-apache-2-0-fuer-das-ganze-repository.md)).

