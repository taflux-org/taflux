# Wechseln zwischen Mini-Firma (Rauthy) und Einzelperson

Für wen: wer beide Aufbauten auf demselben Mac hat, die Mini-Firma mit
Rauthy ([03-mini-firma-rauthy.md](03-mini-firma-rauthy.md)) und die
Einzelperson ohne Identity Provider
([02-einzelperson.md](02-einzelperson.md)), und zwischen ihnen hin und her
will. Durchgespielt am 2026-12-08.

## In Worten

**Es läuft immer nur einer.** Beide Aufbauten belegen dieselben Ports
(8848 bis 8850 am Loopback) und dasselbe interne Netz
(`172.30.10.0/24`). Startet der zweite, während der erste läuft, scheitert
er mit «port is already allocated» oder «Pool overlaps». Wechseln heisst
darum: den einen anhalten, den anderen starten.

**Beim Wechsel geht nichts verloren.** Jeder Aufbau hat seinen eigenen
Projektnamen (`taflux-mini`, `taflux-einzel`), damit eigene Container und
Volumes (Datenbank, Rauthy), seine eigene Umgebungsdatei (`.env.mini`,
`.env.einzelperson`) und eigene Ordner für Wissensbasis und Sicherung
(`daten/mini/`, `daten/einzelperson/`). `docker compose down` entfernt
nur Container und Netze; die Daten bleiben. Nie `down -v`: das löscht
die Volumes, also die Datenbank.

**Jeder Aufruf nennt den Aufbau.** Ohne `-p`, `--env-file` und `-f`
nimmt Compose den Ordnernamen als Projekt (`taflux-public`) und baut einen
dritten, leeren Aufbau, der dann mit dem Netz des laufenden kollidiert.
Darum der Alias `tc`, je Aufbau ein anderer. Er gilt nur im Terminal, in
dem er gesetzt wurde: In einem neuen Terminal zuerst den Alias setzen.

**Was bleibt gemeinsam:** die zwei Modell-Server auf dem Mac (Ports 8081
und 8082) und der Projektordner mit dem Code. Ändert sich der Code,
braucht der Aufbau beim nächsten Start `--build`.

**Sicherungen** laufen je Aufbau in seinen eigenen Sicherungsordner,
nur solange er läuft. Was im angehaltenen Aufbau fällig wäre, holt sein
Backup-Dienst beim nächsten Start nach (`BACKUP_PROFILE`,
[Backup and restore](../technical/deployment/backup-and-restore.md)).

## Die Befehle

Alle im Projektordner:

```bash
cd /Volumes/priv/taflux-public
```

Die beiden Aliase (je nach Richtung einen davon setzen):

```bash
alias tc='docker compose -p taflux-mini --env-file .env.mini -f compose.yaml -f docker/compose/compose.idp.yaml -f docker/compose/compose.rauthy.yaml'
alias tc='docker compose -p taflux-einzel --env-file .env.einzelperson -f compose.yaml'
```

### Von der Mini-Firma zur Einzelperson

| Befehl | Erwartet |
| --- | --- |
| `alias tc='docker compose -p taflux-mini --env-file .env.mini -f compose.yaml -f docker/compose/compose.idp.yaml -f docker/compose/compose.rauthy.yaml'` | – |
| `tc down` | alle `taflux-mini-…` Container und Netze `Removed` |
| `docker ps --format '{{.Names}}' \| grep taflux` | keine Ausgabe |
| `alias tc='docker compose -p taflux-einzel --env-file .env.einzelperson -f compose.yaml'` | – |
| `tc up -d` (nach einer Code-Änderung `tc up --build -d`) | alle Container `Started`, `postgres` `Healthy`; mit `--build` 3 bis 30 Minuten |
| `tc ps --format 'table {{.Service}}\t{{.Status}}'` | 13 Dienste `Up`, die mit Healthcheck `(healthy)` |
| `curl -s http://127.0.0.1:8848/auth/me; echo` | `{"mode":"single","person":{"id":"reto","name":"Reto Brunner","groups":["inhaber"]}}` |

Danach `http://localhost:8848`: keine Anmeldeseite, Reto ist angemeldet.

### Von der Einzelperson zur Mini-Firma

| Befehl | Erwartet |
| --- | --- |
| `alias tc='docker compose -p taflux-einzel --env-file .env.einzelperson -f compose.yaml'` | – |
| `tc down` | alle `taflux-einzel-…` Container und Netze `Removed` |
| `docker ps --format '{{.Names}}' \| grep taflux` | keine Ausgabe |
| `alias tc='docker compose -p taflux-mini --env-file .env.mini -f compose.yaml -f docker/compose/compose.idp.yaml -f docker/compose/compose.rauthy.yaml'` | – |
| `tc up -d` (nach einer Code-Änderung `tc up --build -d`) | alle Container `Started`, `postgres` `Healthy` |
| `tc ps --format 'table {{.Service}}\t{{.Status}}'` | 14 Dienste `Up`, darunter `rauthy` |

Danach `http://localhost:8848` in Chrome: Anmeldung über Rauthy, wie
vorher.

### Wenn es hakt

| Meldung | Ursache | Abhilfe |
| --- | --- | --- |
| `zsh: command not found: tc` | neues Terminal | Alias setzen |
| `Pool overlaps with other one on this address space` | der andere Aufbau läuft noch, oder der Aufruf ohne `-p` | den anderen mit seinem Alias anhalten; immer über `tc` aufrufen |
| `port is already allocated` | der andere Aufbau läuft noch | wie oben |
| Images oder Netze `taflux-public…` | ein Aufruf ohne `-p` | `docker image rm taflux-public-postgres taflux-public-backup` (die Namen in der Meldung) |
| Suche ohne Treffer, Indexdienst rechnet | Modell-Server auf dem Mac nicht gestartet | [00-vorbereitung.md](00-vorbereitung.md), Modelle |
