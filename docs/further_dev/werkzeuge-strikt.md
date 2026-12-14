# Erweiterung: jedes Werkzeug weist unbekannte Schlüssel ab

*Notiz, nicht eingeplant. Entstanden beim Update von zod 3 auf zod 4, als
das JSON Schema der Werkzeuge verglichen wurde.*

<a id="tfx-0d3e0c2"></a>
## Was heute gilt

Jedes Werkzeug des Servers beschreibt seine Eingabe mit zod, in den Dateien
unter `packages/mcp-server/src/tools/`. Aus dieser Beschreibung erzeugt das
MCP SDK das JSON Schema, das jeder MCP-Client in der Liste der Werkzeuge
sieht.

Schickt ein Client einen Schlüssel, den das Werkzeug nicht kennt, lässt zod
ihn stillschweigend weg, und der Aufruf läuft ohne ihn. Der Client erfährt
nicht, dass der Schlüssel nicht ankam.

Nur drei Objekte sind streng (`.strict()`): `patch` in `set_section_state`
(am Endpunkt der Agenten und am Endpunkt der Menschen) und `defaults` in
`set_file_defaults`. Dort weist der Server einen unbekannten Schlüssel ab.
Der Grund steht im Kommentar in `packages/mcp-server/src/tools/sections.ts`:
Wer `verified` schickt, muss erfahren, dass es abgewiesen wurde, statt zu
glauben, es sei gespeichert.

Das JSON Schema sagt `"additionalProperties": false` (andere Schlüssel sind
nicht erlaubt) genau an diesen drei Stellen. Mit zod 3 stand es an allen
93 Objekten, obwohl der Server sich nur an drei davon hielt.

<a id="tfx-ead2102"></a>
## Was die Erweiterung wäre

Jedes Eingabeschema wird streng. Ein unbekannter Schlüssel ist dann bei
jedem Werkzeug ein Fehler, und das JSON Schema sagt überall
`"additionalProperties": false`, diesmal zu Recht.

<a id="tfx-f855eff"></a>
## Abwägungen

- **Dafür:** Ein Feldname mit Tippfehler wird heute still übergangen, und
  der Aufruf läuft mit der Voreinstellung des Feldes. Bei
  `run_review_cycle` schreibt der Server mit `dry_run` nichts; schickt ein
  Client `dryrun`, öffnet der Server die Abschnitte wirklich wieder. Ein
  strenges Schema würde den Aufruf abweisen, bevor etwas geschieht.
- **Dagegen:** Ein Client, der heute einen überzähligen Schlüssel
  mitschickt, bekommt danach einen Fehler, wo bisher alles lief. Welche
  Clients das tun, ist nicht bekannt; der eigene Editor wäre zuerst zu
  prüfen.

<a id="tfx-437b250"></a>
## Was beim Bau zu tun wäre

- Nachsehen, ob `registerTool` des MCP SDK statt der rohen Beschreibung
  ein strenges Objekt annimmt, oder ob die Strenge anders gesetzt werden
  muss.
- Ein Stolperdraht-Test, der beide Seiten prüft: Jedes Werkzeug weist einen
  unbekannten Schlüssel ab, und derselbe Aufruf ohne diesen Schlüssel läuft.
- Die Liste der Werkzeuge vor und nach dem Umbau als JSON festhalten und
  vergleichen: Ausser `"additionalProperties": false` darf sich nichts
  ändern.
