# Bundle-Manifeste merken statt bei jedem Aufruf suchen

Stand 2026-11-22: zurückgestellt, nicht gebaut. Bauen, wenn ein Bestand
über etwa 50 000 Dateien absehbar ist. Der Vorschlag stammt vom Nutzer und
ist mit ihm besprochen; die Prüfungen a bis c unten sind die Ergänzung
dazu.

## Was heute geschieht

Bei jedem Aufruf eines Werkzeugs sucht der Server alle Bundle-Manifeste
(Dateien `.taflux.yaml`) im Ordner des Wissens. Er braucht sie, um zu
wissen, zu welchem Bundle eine Datei gehört und wer sie lesen darf.

- Seit 2026-11-22 mit dem Programm `find`, ohne Grenze der Tiefe
  (`listNamed` in `packages/mcp-server/src/fs-adapter.ts`, ADR 0035,
  Punkt 6). Vorher suchte der Server in JavaScript.
- Innerhalb eines lesenden Aufrufs nur einmal (`per-call.ts`). Zwischen
  zwei Aufrufen merkt sich der Server nichts.
- Was in den Manifesten steht (die Leserkreise), liest der Server danach
  bei jedem Aufruf frisch von der Platte. Daran ändert dieser Vorschlag
  nichts.

## Warum das bei grossen Beständen zu langsam wird

Das Dateisystem hat keinen Index nach Dateinamen. Um in einem Ordner eine
bestimmte Datei oder die Unterordner zu finden, muss `find` alle Einträge
dieses Ordners lesen. Die Kosten hängen also an der Zahl aller Dateien,
nicht an der Zahl der Ordner.

Gemessen 2026-11-22 im Container (Linux, 2 Kerne):

| Bestand | `find` je Aufruf |
| --- | --- |
| 20 000 Dateien in 500 Ordnern | 10 ms |
| 200 000 Dateien in 1 017 Ordnern | 62–64 ms |
| 200 000 Dateien in 16 921 Ordnern | 130–220 ms |

Die Startseite des Editors besteht aus zwei Aufrufen. Bei 200 000 Dateien
kosten allein die Manifeste dort rund 125 ms, mehr als das Ziel von 100 ms
für den ganzen Schritt (ADR 0029). Nicht gemessen: Im Compose-Betrieb auf
dem Mac liest der Server den Ordner durch Docker hindurch; das ist dort oft
langsamer.

## Vorschlag

Jeder Server-Prozess merkt sich in seinem Speicher, **wo** Manifeste liegen
(die Liste der Pfade). Beim Start sucht er sie einmal wie heute. Neu sucht
er:

1. **nach `create_bundle`**: Ein Bundle entsteht in taflux nur über dieses
   Werkzeug (`tool-registry.ts`). Ein Werkzeug zum Löschen oder Verschieben
   eines Bundles gibt es nicht.
2. **als erster Schritt von «Index neu bauen»** (Einstellungen, Import und
   Index): für Manifeste, die von Hand angelegt wurden.

Dazu drei billige Prüfungen, die verhindern, dass eine veraltete Liste einen
falschen Leserkreis ergibt:

- **a) Bei jedem Aufruf prüfen, ob jedes gemerkte Manifest noch da ist.**
  Bei 16 bis einigen hundert Manifesten wenige ms. Fehlt eines, sucht der
  Server neu.
- **b) Wenn der neueste Commit ein anderer ist als beim letzten Aufruf:**
  git fragen, welche Dateien sich zwischen den beiden Commits geändert
  haben (`git diff-tree`, 26 ms bei 200 000 Dateien, nur bei einem neuen
  Commit). Ist ein Manifest darunter, sucht der Server neu. Der Server
  fragt schon heute bei jedem Aufruf nach dem neuesten Commit (3 ms). Der
  Indexdienst erkennt Manifeste in einem Commit auf dieselbe Art
  (`indexer/meta-files.ts`).
- **c) Vor dem Lesen oder Schreiben einer einzelnen Datei** in jedem Ordner
  über ihr prüfen, ob dort ein Manifest liegt (bei 3–5 Ordnern Tiefe unter
  1 ms). Findet der Server eines, das nicht in der Liste steht, sucht er
  neu.

Geschätzte Kosten je Aufruf damit: rund 5 ms statt 62 ms bei 200 000
Dateien.

### Warum die Prüfungen a bis c nötig sind

Ohne sie gälte ein Manifest, das ausserhalb von taflux dazukommt oder
verschwindet, erst nach «Index neu bauen». Bis dahin zählten die Dateien
unter einem neuen Manifest zum Bundle darüber, also zu dessen Leserkreis.
Ist das neue Bundle strenger, sähen Personen Dateien, die sie nicht sehen
dürfen.

- **Prüfung a** fängt ein verschwundenes Manifest.
- **Prüfung b** fängt ein Bundle, das ein anderer Server-Prozess angelegt
  hat (im Compose-Betrieb laufen der Server des Editors und der
  Agenten-Endpunkt getrennt), und Änderungen über git (`revert`,
  `checkout`).
- **Prüfung c** fängt ein Manifest, das von Hand angelegt und noch nicht
  committet ist, sobald eine Datei darunter geöffnet wird.

Es bleibt eine Lücke: Ein von Hand angelegtes, noch nicht committetes
Manifest wirkt erst, wenn eine Datei darunter geöffnet, wenn es committet
oder wenn «Index neu bauen» gedrückt wird. Listen und Suche zeigt das nicht,
weil sie aus dem Index kommen, der nur Committetes kennt.

Weitere Klone, aus denen per `git pull` etwas hereinkommt, gibt es nicht und
soll es nicht geben (Nutzer, 2026-11-22). Prüfung b ist trotzdem nötig, wegen
der getrennten Server-Prozesse.

## Verworfen

- **Die Pfade der Manifeste in der Datenbank** (vom Indexdienst
  geschrieben): Ein neues Manifest gälte erst nach Commit und Einlesen. Der
  Server liest die Datenbank nur und könnte nach `create_bundle` nichts
  nachtragen.
- **`find` mit Grenze der Tiefe**: Ein Bundle darf beliebig tief liegen
  (ADR 0035).
- **Ein File System Watcher** (das Betriebssystem meldet Änderungen): Docker
  auf dem Mac gibt diese Meldungen nicht zuverlässig an Container weiter
  (Nutzer, 2026-11-22).

## Was beim Bauen zu entscheiden ist

- Ein neuer ADR: Er ersetzt den Satz «verworfen: ein Zwischenspeicher an der
  Prüfung der Leserkreise» aus ADR 0029 und ADR 0035 (Considered Options)
  für diesen Fall.
- Tests von aussen für jede der drei Prüfungen, je mit beiden Seiten: Die
  Liste wird erneuert, **und** eine Datei unter dem neuen Manifest bekommt
  sofort dessen Leserkreis.
