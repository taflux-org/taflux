# 01 — Entwicklung: Server von Hand, Dev-Login, Demo «Ingenieurbüro»

Für wen: wer an taflux entwickelt. Ohne Identity Provider (IdP). Statt
dessen der **Dev-Login** (eine Person aus einer Liste wählen, ADR 0011).
Nie im Betrieb verwenden: Jede Person kann sich jede andere aussuchen.

Was läuft:

| Was | Wie | Port |
| --- | --- | --- |
| Editor-Backend (Akteur `human`) | `node`, von Hand | 8848 |
| lokaler Agent (Akteur `agent`) | `node`, von Hand | 8849 |
| Editor in der Entwicklung | `vite` (lädt bei jeder Änderung neu) | 5173 |
| PostgreSQL für Suchindex, Abschnittsverzeichnis und Tests | Docker, `compose.dev.yaml` | 55432 |

Die Suche nimmt den einfachen Ersatz-Embedder (`TAFLUX_EMBEDDER=hashing`):
keine Modelle nötig, die Treffer sind dafür grob. Suchindex und Abschnittsverzeichnis
liegen in PostgreSQL; der Indexdienst läuft im Prozess jedes Servers
(`TAFLUX_INDEXER=inprocess`, ADR 0030). Bis 2026-11-20 lag der Suchindex
hier in SQLite; das gibt es nicht mehr, und ohne PostgreSQL startet der
Server nicht.

**Nicht gleichzeitig mit dem Compose-Betrieb:** Dessen Eingang belegt
8848 bis 8850. Vorher im Ordner `taflux` `docker compose down` (die Daten
bleiben), oder hier andere Ports nehmen.

## Schritt 0

[00-vorbereitung.md](00-vorbereitung.md), Abschnitt «Schritt 0». Danach
einmal `pnpm install` und `pnpm build` (ebenda). Dann PostgreSQL starten,
einmal zu Beginn der Arbeit (das Abbild laden: [TEST.md](../../TEST.md) §3):

```bash
cd /Volumes/priv/taflux
docker compose -f compose.dev.yaml up -d --wait
```

Erwartet: «Container taflux-pg-test Healthy».

## 1. Die Demo-Wissensbasis bauen

```bash
cd /Volumes/priv/taflux
mkdir -p daten/entwicklung
node packages/mcp-server/dist/bin/taflux.js demo init daten/entwicklung/bundle --force --size klein
git -C daten/entwicklung/bundle log --oneline | head -3
```

Erwartet: «Built the demo «ingenieurbuero» in daten/entwicklung/bundle:
41 knowledge files in 17 bundles, 109 commits.» und die drei jüngsten
Commits. Die Demo ist das Ingenieurbüro Keller Graf Ingenieure AG mit zehn
Personen und acht Gruppen ([`entwurf/demo-ingenieurbuero.md`](../entwurf/demo-ingenieurbuero.md)). `admins` in
`schema/repo.md` ist die Gruppe `administration`, also Petra Schmid.

`--force` überschreibt einen früheren Stand. Mit diesem Befehl beginnt
man jederzeit neu.

## 2. Gemeinsame Einstellungen in eine Datei

Alle Endpunkte brauchen dasselbe Geheimnis für den Dev-Login. Darum eine
kleine Datei, die jedes Terminal einliest:

```bash
cd /Volumes/priv/taflux
cat > daten/entwicklung/umgebung.sh <<EOF
export TAFLUX_BUNDLE_ROOT=$PWD/daten/entwicklung/bundle
export TAFLUX_DEV_LOGIN=1
export TAFLUX_DEV_SECRET=$(openssl rand -hex 32)
export TAFLUX_DEV_PEOPLE=$PWD/docker/dev/personen.yaml
export TAFLUX_EMBEDDER=hashing
export TAFLUX_TRANSPORT=http
export TAFLUX_PG_URL=postgres://postgres:test@127.0.0.1:55432/taflux_test
export TAFLUX_INDEXER=inprocess
EOF
cat daten/entwicklung/umgebung.sh
```

`daten/` steht in `.gitignore`; das Geheimnis landet nicht im Repository.

## 3. Die Server starten

**Terminal 1, Editor-Backend:**

```bash
cd /Volumes/priv/taflux
source daten/entwicklung/umgebung.sh
TAFLUX_ACTOR=human TAFLUX_HTTP_PORT=8848 \
TAFLUX_GIT_AUTHOR_NAME="Dev Editor" TAFLUX_GIT_AUTHOR_EMAIL=dev-editor@taflux.invalid \
  node packages/mcp-server/dist/server.js
```

**Terminal 2, lokaler Agent:**

```bash
cd /Volumes/priv/taflux
source daten/entwicklung/umgebung.sh
TAFLUX_ACTOR=agent TAFLUX_HTTP_PORT=8849 \
TAFLUX_GIT_AUTHOR_NAME=dev-agent TAFLUX_GIT_AUTHOR_EMAIL=dev-agent@taflux.invalid \
  node packages/mcp-server/dist/server.js
```

**Terminal 3, Editor:**

```bash
cd /Volumes/priv/taflux/packages/editor
pnpm dev
```

Prüfen (in einem vierten Terminal):

```bash
curl -s http://127.0.0.1:8848/health; echo
curl -s http://127.0.0.1:8849/health; echo
curl -s http://127.0.0.1:8848/auth/me; echo
```

Erwartet: zweimal `{"status":"ok"}`, dann `{"mode":"dev"}` (Dev-Login,
noch niemand angemeldet). Im Terminal 1 steht nach einigen Sekunden der
erste Lauf des Indexdienstes, etwa «local full (41 note(s), 0 removed)».
Beide Server nehmen dieselbe Datenbank; eine Sperre in PostgreSQL lässt
immer nur einen Lauf zu. Geprüft 2026-11-22 (Linux, Editor-Backend).

Nach einer Änderung am Server: `pnpm build` (oder
`pnpm --filter @taflux/mcp-server build`) und den Server mit `Ctrl-C` und
dem Befehl oben neu starten. Änderungen am Editor zeigt `vite` sofort.

## 4. Vorführen

Im Browser `http://localhost:5173`.

1. Die Liste der Personen erscheint. **Petra Schmid** wählen (admin).
   Unter «Einstellungen» → «Rollen je Bundle» stehen alle Bundles mit ihren
   Rollen. «Auslieferung» ist nur für sie sichtbar.
2. «Einstellungen» → «Konto» → «Abmelden», dann **Lukas Meier** wählen
   (Gruppen `projekt-b`, `projekt-c`). Er sieht nur die Bundles, die er
   lesen darf. In fremden Bundles sind «Neuer Abschnitt» und «Bearbeiten»
   ausgeblendet; die Notiz zeigt, wer ändern darf.
3. Ein Agent mit dem Token einer Person (gleiche Datei einlesen):

   ```bash
   cd /Volumes/priv/taflux
   source daten/entwicklung/umgebung.sh
   TOKEN=$(node packages/mcp-server/dist/bin/taflux.js dev-token andrea.keller)
   curl -sN -X POST http://127.0.0.1:8849/mcp \
     -H "Authorization: Bearer $TOKEN" \
     -H 'Content-Type: application/json' \
     -H 'Accept: application/json, text/event-stream' \
     -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"0"}}}'
   ```

   Erwartet: `event: message` und `serverInfo`. Ohne `Authorization`
   antwortet der Endpunkt mit 401.

Die Abschnitte 1 bis 4.3 und 6 (a) sind am 2026-11-18 auf Linux
durchgelaufen (ohne Browser). Abschnitt 6 (b) mit S3: **Noch nie
gelaufen.**

## 5. Die Tests

Alle fünf Prüfungen: [TEST.md](../../TEST.md). Sie brauchen denselben
PostgreSQL an Port 55432 wie die Server von Abschnitt 3; jeder Test legt
seine eigene Datenbank an und stört die Server nicht.

## 6. Sichern

Ohne Compose gibt es keinen Dienst `backup`. Die Wissensbasis ist ein
git-Repository, also sichert man sie mit git (Suchindex und Abschnittsverzeichnis in
PostgreSQL sind abgeleitet und müssen nicht gesichert werden; der
Indexdienst baut sie aus git neu).

**(a) In einen Ordner, zum Beispiel eine externe Festplatte.**
`git bundle` packt das ganze Repository mit aller Geschichte in eine
Datei:

```bash
cd /Volumes/priv/taflux
ZIEL=/Volumes/Sicherung/taflux-entwicklung
mkdir -p "$ZIEL"
git -C daten/entwicklung/bundle bundle create \
  "$ZIEL/wissen-$(date +%Y-%m-%d-%H%M).bundle" --all
git -C daten/entwicklung/bundle bundle verify "$ZIEL"/wissen-*.bundle
```

Erwartet: eine Zeile «… is okay». Ohne externe Festplatte statt `/Volumes/…` zum
Beispiel `$HOME/taflux-sicherung` nehmen. Die Datei ist **nicht
verschlüsselt**; für die Demo-Daten genügt das.

**(b) In S3, verschlüsselt.** Mit restic direkt vom Mac (Bucket und
Zugangsdaten: [00-vorbereitung.md](00-vorbereitung.md), Abschnitt «In S3»):

```bash
cd /Volumes/priv/taflux
echo "RESTIC_PASSWORD=$(openssl rand -hex 24)" > daten/entwicklung/restic.env
echo "RESTIC_REPOSITORY=s3:https://s3.pub1.infomaniak.cloud/taflux-backups/taflux-entwicklung" >> daten/entwicklung/restic.env
cat ~/.config/taflux/infomaniak-s3.env >> daten/entwicklung/restic.env
set -a; source daten/entwicklung/restic.env; set +a
restic init
restic backup daten/entwicklung/bundle
restic snapshots
```

Das Passwort steht in `daten/entwicklung/restic.env`
(`grep RESTIC_PASSWORD daten/entwicklung/restic.env`); für echte Daten in
den Passwort-Manager. Beim nächsten Mal nur die Zeile mit `source`, dann
`restic backup daten/entwicklung/bundle`.

**Wiederherstellen ausprobieren:**

```bash
cd /Volumes/priv/taflux
rm -rf daten/entwicklung/wiederhergestellt
git clone "$(ls -t /Volumes/Sicherung/taflux-entwicklung/*.bundle | head -1)" \
  daten/entwicklung/wiederhergestellt
diff -r -x .git daten/entwicklung/bundle daten/entwicklung/wiederhergestellt && echo gleich
```

Aus S3: `restic restore latest --target daten/entwicklung/aus-s3`; das
Ergebnis liegt dann unter dem vollen Pfad des Originals in diesem Ordner.

## 7. Aufräumen

`Ctrl-C` in den Terminals 1 bis 3. Die Daten bleiben in
`daten/entwicklung/`. Ganz weg:

```bash
cd /Volumes/priv/taflux
rm -rf daten/entwicklung
```
