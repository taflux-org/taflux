# Erweiterung: die Grösse der Eingaben an Werkzeuge begrenzen

*Notiz, nicht eingeplant. Entstanden beim Update des MCP SDK von 1.30.0 auf
1.32.2 (CVE-2026-111768).*

<a id="tfx-c7cb81e"></a>
## Was heute gilt

Der Server prüft jede Eingabe an ein Werkzeug mit zod, bevor das Werkzeug
läuft. Wie viele Elemente eine Eingabe enthält (Einträge in Listen,
Schlüssel in Objekten), begrenzt dabei nichts. Begrenzt ist nur die Grösse
der ganzen Anfrage: `packages/mcp-server/src/http.ts` liest den Body von
`/mcp` mit höchstens 8 MiB (`express.json({ limit: "8mb" })`) und gibt ihn
dem SDK schon gelesen weiter. Die Grenze von 4 MiB, die das SDK seit 1.30.1
selbst setzt, gilt darum für taflux nicht.

Innerhalb von 8 MiB passen Millionen kleiner Elemente. Sie zu prüfen, kann
den Speicher des Servers füllen, bis der Prozess abbricht. Das ist die
Lücke CVE-2026-111768. Wer sie auslösen kann: jeder, der den Endpunkt
erreicht und vom Server als Person erkannt wird. Das ist je nach Betrieb
eine angemeldete Person oder, im Betrieb mit einer einzigen Person
(`singlePerson` in `http.ts`), jeder, der den Endpunkt erreicht.

Das SDK bietet seit 1.32.0 eine Grenze an, schaltet sie aber nicht von
selbst ein: die Option `maxToolInputElements` von `McpServer`. Sie zählt
die Einträge in Listen und die Schlüssel in Objekten der Argumente eines
Aufrufs, zusammen über alle Ebenen. Liegt die Zahl darüber, weist das SDK
den Aufruf mit einem Fehler zurück, bevor zod prüft. Ohne Angabe gilt
keine Grenze.

<a id="tfx-b848d1b"></a>
## Was die Erweiterung wäre

`packages/mcp-server/src/server.ts` übergibt beim Bau von `McpServer` eine
Zahl als `maxToolInputElements`. Ein Aufruf mit mehr Elementen bekommt einen
Fehler statt einer Antwort.

<a id="tfx-a44917d"></a>
## Abwägungen

- **Dafür:** Die Lücke ist geschlossen, für alle Werkzeuge an einer Stelle.
- **Dagegen:** Es ist eine neue Regel für alle Werkzeuge. Ein Aufruf, der
  heute läuft, kann danach scheitern, wenn die Zahl zu klein ist. Welche
  Zahl kein legitimer Aufruf überschreitet, ist nicht gemessen. Die
  grössten Eingaben dürften Listen von Abschnitten oder Notizen sein und
  die Filter der Suche.
- **Andere Grenze:** Die Grenze von 8 MiB für den Body zu senken, verkleinert
  die Lücke, schliesst sie aber nicht, und trifft auch grosse Texte.

<a id="tfx-56c1921"></a>
## Was beim Bau zu tun wäre

- Die grösste Zahl von Elementen messen, die ein legitimer Aufruf heute
  braucht, je Werkzeug: in den Tests (alle Aufrufe mitschreiben) und mit
  der grossen Demo (`test:demo`).
- Die Grenze mit Abstand darüber setzen und als Konstante mit Begründung
  ablegen.
- Ein Stolperdraht-Test, der beide Seiten prüft: Ein Aufruf knapp unter
  der Grenze läuft, einer knapp darüber wird abgewiesen, und der Server
  läuft danach weiter.
