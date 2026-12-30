# 00 — Vorbereitung für alle Anleitungen

Alle Befehle im Terminal des Mac, im Projektordner `/Volumes/priv/taflux`.
Liegt das Projekt woanders, in allen Anleitungen diesen Pfad ersetzen.

## Schritt 0: Nichts darf schon laufen

Jede Anleitung beginnt hier. Zwei Aufbauten gleichzeitig gehen nicht, weil
alle dieselben Ports brauchen.

**1. Welche Ports sind belegt?**

```bash
cd /Volumes/priv/taflux
for p in 5173 8080 8180 8443 8848 8849 8850 8851 55432; do
  lsof -nP -iTCP:$p -sTCP:LISTEN
done
```

Erwartet: keine Ausgabe. Steht eine Zeile da, nennt sie das Programm
(`COMMAND`) und seine Nummer (`PID`):

- Ist es `node` (ein taflux-Server, von Hand gestartet) oder `vite`
  (der Editor in der Entwicklung): im Terminal, in dem es läuft,
  `Ctrl-C`, oder `kill <PID>` mit der Nummer aus der Zeile.
- Ist es Docker (`com.docker`, `OrbStack`, `vpnkit`): Punkt 2.
- Ist es ein anderes Programm: dieses beenden, oder die Vorführung auf
  einem anderen Rechner machen. Die Ports sind in den Compose-Dateien
  fest eingetragen.

Die Ports 8081 und 8082 fehlen in der Liste mit Absicht: Dort laufen die
Modelle für die Suche (Abschnitt «Modelle für die Suche»), und die
Anleitungen 02 bis 04 brauchen sie.

**2. Laufen schon Container von taflux?**

```bash
for p in taflux taflux-auth taflux-einzel taflux-mini taflux-kmu; do
  ids=$(docker ps -q --filter "label=com.docker.compose.project=$p")
  [ -n "$ids" ] && docker stop $ids
done
docker rm -f taflux-pg-test 2>/dev/null
docker ps --format 'table {{.Names}}\t{{.Ports}}'
```

Erwartet: nur die Kopfzeile `NAMES PORTS`, oder Container, die nichts mit
taflux zu tun haben und keinen der Ports aus Punkt 1 belegen.

`docker stop` hält die Container nur an. Die Daten (Volumes, also die
Speicherbereiche von Docker) und die Ordner unter `daten/` bleiben. Der
Projektname `taflux` deckt den Betrieb nach [Run taflux with Docker Compose](../technical/guides/run-with-docker-compose.md)
ab (Compose nimmt den Namen des Projektordners; heisst er anders, diesen
Namen in die Liste setzen), `taflux-auth` die Test-IdPs aus
`docker/compose/compose.auth.yaml`.

Danach Punkt 1 noch einmal: jetzt ohne Ausgabe.

## Was auf dem Mac installiert sein muss

| Programm | Prüfen | Installieren |
| --- | --- | --- |
| Docker (Docker Desktop oder OrbStack) | `docker version` | <https://orbstack.dev> oder Docker Desktop |
| Node.js 26 | `node --version` (v26…) | `brew install node@26` |
| pnpm | `pnpm --version` (12.29.0) | `npm install -g pnpm@12.29.0` |
| git, openssl | `git --version`, `openssl version` | mit macOS da |
| Chrome | – | für 03 und 04 nötig (Namen auf `.localhost`) |
| restic (nur zum Prüfen von S3 vom Mac aus) | `restic version` | `brew install restic` |

Einmal bauen (Editor, Server, Werkzeuge):

```bash
cd /Volumes/priv/taflux
pnpm install
pnpm build
```

Erwartet: kein Fehler am Ende.

## Modelle für die Suche (Anleitungen 02 bis 04)

Die Suche braucht zwei Modelle, die direkt auf dem Mac laufen, nicht im
Container (Container erreichen die Grafikeinheit des Mac nicht). Das
Herunterladen und Umwandeln steht einmalig in
[Run the models on a Mac](../technical/guides/run-the-models-on-a-mac.md) (englisch).

**Der Schlüssel, einmalig.** `api-keys.txt` ist kein Schlüssel von Qwen
oder einem Anbieter. Die Modelle laufen ganz auf dem Mac. Der Schlüssel ist
ein Passwort, das du selbst erzeugst: Nur wer es kennt (die
taflux-Container), darf die zwei Modell-Server auf dem Mac benutzen. Ohne
ihn könnte jedes Programm auf dem Mac sie benutzen. Anlegen:

```bash
mkdir -p ~/models/qwen3
( umask 077; openssl rand -hex 32 > ~/models/qwen3/api-keys.txt )
```

Fehlt der Ordner `~/models/qwen3`, sind auch die Modelle noch nicht da:
zuerst [Run the models on a Mac](../technical/guides/run-the-models-on-a-mac.md).

Am einfachsten starten die Modelle von selbst, auch nach jedem Neustart des
Mac: `bash scripts/models.sh install`. Das richtet alle drei Modelle ein,
auch das für die Kantenvorschläge.

Wer sie lieber von Hand startet, tut das bei jeder Vorführung, je in einem
eigenen Terminal:

```bash
llama-server -m ~/models/qwen3/Qwen3-Embedding-4B-Q8_0.gguf \
  --embedding --pooling last -c 8192 -ub 8192 -ngl 99 \
  --host 127.0.0.1 --port 8081 \
  --api-key-file ~/models/qwen3/api-keys.txt \
  --cors-origins http://models:8080 --no-cors-credentials
```

Der Reranker ist Qwen3-Reranker-4B; er liest nur in der
Suche der Agenten, nicht im Editor
([ADR 0045](../adr/0045-reranker-4b-nur-fuer-agenten.md)). Wer ihn noch
nicht hat, wandelt ihn um wie in
[Run the models on a Mac](../technical/guides/run-the-models-on-a-mac.md) beschrieben.

```bash
llama-server -m ~/models/qwen3/Qwen3-Reranker-4B-Q8_0.gguf \
  --reranking --pooling rank -c 8192 -ub 8192 -ngl 99 \
  --host 127.0.0.1 --port 8082 \
  --api-key-file ~/models/qwen3/api-keys.txt \
  --cors-origins http://models:8080 --no-cors-credentials
```

Prüfen (Antwort `2560`):

```bash
KEY=$(cat ~/models/qwen3/api-keys.txt)
curl -s http://127.0.0.1:8081/v1/embeddings -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' -d '{"input":["Test"]}' \
  | python3 -c 'import sys,json; print(len(json.load(sys.stdin)["data"][0]["embedding"]))'
```

Den Schlüssel braucht jede Umgebungsdatei als `TAFLUX_MODEL_API_KEY`; die
Anleitungen lesen ihn mit `$(cat ~/models/qwen3/api-keys.txt)` ein.

## Sichern: was, wohin, wie man es prüft

Der Dienst `backup` im Compose sichert zwei Dinge, beides verschlüsselt:

| Was | Werkzeug | Wann | Wohin |
| --- | --- | --- | --- |
| die Suchdatenbank (PostgreSQL) | pgBackRest | `BACKUP_PROFILE=default`: wöchentlich voll, täglich differenziell, stündlich inkrementell; `sparse` (für Vorführungen auf dem Laptop): alle 30 Tage voll, täglich inkrementell. Verpasstes holt der nächste Lauf nach ([Backup and restore](../technical/deployment/backup-and-restore.md)) | immer in den Sicherungsordner (`TAFLUX_BACKUP_DIR`), Unterordner `pgbackrest` |
| die Wissensbasis (git-Repository) | restic | stündlich | (a) `posix`: in den Sicherungsordner, Unterordner `restic`; (b) `s3`: in den S3-Bucket, zusammen mit einer Kopie der Datenbanksicherung |

Die Wissensbasis ist die Quelle der Wahrheit: Die Suchdatenbank lässt sich
jederzeit aus ihr neu bauen.

**(a) In einen Ordner, zum Beispiel eine externe Festplatte.** In der
Umgebungsdatei:

```
BACKUP_TARGET=posix
TAFLUX_BACKUP_DIR=/Volumes/Sicherung/taflux-einzel
```

Docker muss den Ordner einhängen dürfen: OrbStack gibt `/Volumes` frei;
bei Docker Desktop unter Settings → Resources → File sharing den Pfad
eintragen. Ist die Festplatte beim Start nicht angeschlossen, legt Docker
einen leeren Ordner an derselben Stelle an, und die Sicherung landet auf
der internen Platte. Darum vor dem Start prüfen: `ls /Volumes/Sicherung`.

**(b) In S3, zum Beispiel bei Infomaniak.** S3 ist ein Speicher im Internet
mit einer einheitlichen Schnittstelle. restic verschlüsselt auf dem Mac,
bevor etwas hinausgeht; Infomaniak sieht nur verschlüsselte Blöcke.

1. Im Infomaniak-Manager: Public Cloud, ein Projekt, darin unter
   «Object Storage» einen Bucket anlegen, zum Beispiel `taflux-backups`.
2. Zugangsdaten für S3 erzeugen und in eine Datei legen, die alle
   Anleitungen lesen. Infomaniak nennt sie «EC2 credentials»; sie kommen
   aus der OpenStack-Schnittstelle des Projekts. Die Zugangsdatei des
   Projekts (`openrc`, Name beginnt mit `PCP-`) im Infomaniak-Manager
   herunterladen, dann:

   ```bash
   python3 -m pip install --user python-openstackclient
   source ~/Downloads/PCP-*-openrc.sh
   mkdir -p ~/.config/taflux && chmod 700 ~/.config/taflux
   openstack ec2 credentials create -f json | python3 -c '
   import sys, json
   c = json.load(sys.stdin)
   print("AWS_ACCESS_KEY_ID=" + c["access"])
   print("AWS_SECRET_ACCESS_KEY=" + c["secret"])' > ~/.config/taflux/infomaniak-s3.env
   chmod 600 ~/.config/taflux/infomaniak-s3.env
   grep -c '^AWS_' ~/.config/taflux/infomaniak-s3.env
   ```

   Erwartet: `2`. `source` fragt nach dem Passwort des OpenStack-Kontos.
3. In der Umgebungsdatei eines Aufbaus (die Anleitungen machen das mit
   einem Befehl):

   ```
   BACKUP_TARGET=s3
   RESTIC_REPOSITORY=s3:https://s3.pub1.infomaniak.cloud/taflux-backups/taflux-einzel
   AWS_ACCESS_KEY_ID=…        (aus ~/.config/taflux/infomaniak-s3.env)
   AWS_SECRET_ACCESS_KEY=…
   ```

   Der letzte Teil des Pfads (`taflux-einzel`) trennt die Aufbauten im
   selben Bucket. Liegt das Projekt in der Region `pub2`, steht
   `s3.pub2.infomaniak.cloud`. Meldet restic einen Fehler zur Region, den
   Wert aus der Infomaniak-Dokumentation als `AWS_DEFAULT_REGION=`
   eintragen.

Auch mit S3 bleibt die Datenbanksicherung zusätzlich im Sicherungsordner.

**Prüfen, ob gesichert wurde** (bei laufendem Aufbau; `tc` ist die
Abkürzung, die jede Anleitung anlegt):

```bash
tc exec backup su postgres -s /bin/bash -c 'pgbackrest --stanza=taflux info'
tc exec backup su postgres -s /bin/bash -c \
  'set -a; source /etc/taflux-backup-env; set +a; restic snapshots'
```

Erwartet: bei pgBackRest mindestens eine Zeile `full backup`, bei restic
mindestens ein Schnappschuss mit dem Pfad `/bundle`.

**Sofort sichern, statt auf den nächsten Lauf zu warten:**

```bash
tc exec backup /usr/local/bin/taflux-backup.sh incr
```

**Wiederherstellen ausprobieren** (ohne den laufenden Aufbau zu
verändern): den letzten Stand der Wissensbasis in einen Unterordner der
Sicherung holen und mit dem Original vergleichen.

```bash
tc exec backup su postgres -s /bin/bash -c \
  'set -a; source /etc/taflux-backup-env; set +a;
   rm -rf /backups/wiederherstellung;
   restic restore latest --target /backups/wiederherstellung'
diff -r -x .git -x .taflux "$TAFLUX_BUNDLE_DIR" "$TAFLUX_BACKUP_DIR/wiederherstellung/bundle" \
  && echo "gleich"
```

Erwartet: `gleich`. `.git` und `.taflux` (das Betriebsprotokoll, wächst
mit jeder Suche) bleiben beim Vergleich aussen vor. Steht eine Datei als
verschieden da, wurde sie seit dem letzten Lauf geändert; dann zuerst sofort sichern (Befehl oben) und
wiederholen.

Den Ernstfall (Wissensbasis ersetzen, Datenbank zurückspielen) beschreibt
[Restore a backup](../technical/guides/restore-a-backup.md) (englisch).
Die Wiederherstellung ist erst einmal geübt, mit dem Aufbau der Mini-Firma.

**Die Passphrasen** `BACKUP_CIPHER_PASS` und `RESTIC_PASSWORD` getrennt von
den Sicherungen aufbewahren (zum Beispiel im Passwort-Manager). Ohne sie
sind die Sicherungen nicht mehr lesbar.
