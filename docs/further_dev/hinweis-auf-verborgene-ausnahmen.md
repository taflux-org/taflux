# Dem Cloud-Agenten sagen, dass es zu einer Regel eine verborgene Ausnahme gibt

Stand: gebaut, Weg A. Entschieden ist es in
[ADR 0114](../adr/0114-the-cloud-agent-learns-that-a-rule-has-an-exception-it-cannot-see.md).
Im Konzept steht es bei der
[Offenlegungsmatrix](../taflux-konzept_verbessert.md#die-offenlegungsmatrix).
Diese Notiz hält den Plan fest, wie er vor dem Bau war.

| | |
| --- | --- |
| **Aufwand** | mittel: eine Spalte in der Datenbank, der Indexdienst füllt sie, die Antwort zeigt sie; dazu Leck-Tests |
| **Bester Zeitpunkt** | bevor der Cloud-Endpunkt suchen darf (`cloud_access: read_write`) |
| **Zu entscheiden** | Weg A oder B, und der Wortlaut |

## Das Problem an einem Beispiel

| Abschnitt | Einstufung |
| --- | --- |
| **Regel:** «Projektdokumente werden zehn Jahre aufbewahrt.» | `internal` |
| **Ausnahme davon:** «Akten der Kanzlei Z: Löschung nach Mandatsende.» | `secret` |

Laura fragt Claude: «Wie lange bewahren wir Projektdokumente auf?» Claude
findet die Regel und antwortet: «Zehn Jahre.» Dass es eine Ausnahme gibt,
erfährt weder Claude noch Laura.

**Warum nicht?** In der Datenbank des Cloud-Endpunkts fehlt die Ausnahme, und
auch die Verbindung zu ihr wird beim Einlesen entfernt. Das schützt den
Inhalt. Damit weiss der Endpunkt aber nicht einmal, dass etwas fehlt.

**Manchmal hilft der allgemeine Hinweis:** Passt die Ausnahme selbst zur Frage,
zählt taflux sie bei «möglicherweise fehlt etwas» mit. Hier passt «Kanzlei
Z» schlecht zur Frage, der Hinweis bleibt also vielleicht aus.

## Was Laura sehen sollte

> «Zehn Jahre. **Zu dieser Regel gibt es eine Ausnahme oder einen
> Widerspruch, den dieses Modell nicht sehen darf.** Frag im lokalen Profil
> nach.»

Worum es geht, steht nicht da. Bei `disclosure: L0` fehlt der Hinweis ganz.

## Weg A: beim Einlesen vermerken (Empfehlung)

Der Indexdienst sieht beide Abschnitte und die Verbindung. Er schreibt zur
**Regel** in die Datenbank des Cloud-Endpunkts eine Zahl: «1 verborgene
Ausnahme». Der Endpunkt liest sie zusammen mit dem Treffer.

- **Vorteil:** Die Suche wird nicht langsamer, und der Endpunkt muss nichts
  nachfragen.
- **Bei `L0` schreibt der Indexdienst nichts**, bei `L1` nur «ja». So steht in
  der Datenbank nie mehr, als der Agent erfahren darf.
- **Schwierig:** Die Verbindung gehört zur Ausnahme. Ändert sich nur die
  Ausnahme, muss der Indexdienst auch die Zeile der **Regel** neu schreiben.
  Dasselbe gilt, wenn jemand die Stufe oder `disclosure` ändert.

## Weg B: bei jeder Suche nachfragen

Der Endpunkt schickt dem Indexdienst die Treffer, dieser vergleicht und
antwortet mit einer Zahl. So ähnlich gab es das schon, das Ergebnis ging
aber nur ins Protokoll (entfernt mit
[ADR 0112](../adr/0112-the-audit-log-records-no-searches-and-nothing-git-already-holds.md)).

- **Vorteil:** Der Code liegt in Git, und in der Datenbank steht nichts Neues.
- **Nachteil:** Jede Suche wartet länger, bis zu 2 Sekunden. Steht der
  Indexdienst still, fehlt der Hinweis.

## Was zu tun wäre

1. Weg entscheiden, ADR schreiben.
2. Bauen. Zählen dürfen nur Ausnahmen und Widersprüche, die gelten, keine
   unbestätigten Vorschläge.
3. Leck-Test: Bei `L0` sind die Antworten mit und ohne verborgene Ausnahme
   gleich. Bei `L2` stehen weder Titel noch Bundle noch Kennung darin.
4. [Offenlegungsstufe](../technical/glossary/disclosure-level.md) und
   Konzept nachführen.
