# 03 — Mini-Firma: drei Personen, Anmeldung über Rauthy

Für wen: eine kleine Firma ohne eigene IT. Drei Personen, eine davon
verwaltet. Anmeldung über **Rauthy**, einen kleinen Identity Provider
(IdP, die Stelle, bei der man sich anmeldet und die sagt, in welchen
Gruppen jemand ist). Nur lokal: kein Cloud-Agent, keine Quarantäne.

| Person | Anmeldung (E-Mail) | Gruppen | darf |
| --- | --- | --- | --- |
| Petra Schmid | `petra.schmid@ingenieurbuero.test` | `admin`, `team` | Bundles anlegen, Rollen setzen; im Bundle `leitung` und `team` lesen und ändern |
| Andrea Keller | `andrea.keller@ingenieurbuero.test` | `team` | im Bundle `team` lesen und ändern |
| Martin Graf | `martin.graf@ingenieurbuero.test` | `team` | im Bundle `team` lesen und ändern |

Die drei Personen stammen aus der Demo «Ingenieurbüro». Rauthy wird mit
der Demo gefüllt; dann löscht man von Hand die sieben übrigen Personen und
die acht Demo-Gruppen und legt die zwei Gruppen der Mini-Firma an. Genau
so sieht es aus, wenn eine Firma ihre Personen und Gruppen selbst
pflegt.

> **Stand:** Rauthy mit Docker Compose und die Anmeldung daran laufen auf
> einem Mac. Noch nicht ausprobiert ist das Backup nach S3. Wo es hakt: die
> Meldung notieren (`tc logs taflux-editor`, `tc logs rauthy`).

## Schritt 0

[00-vorbereitung.md](00-vorbereitung.md): Schritt 0, Programme, `pnpm
build`, die zwei Modelle auf dem Mac. Browser: **Chrome** (nur Chrome
löst `rauthy.localhost` sicher auf).

## 1. Umgebungsdatei anlegen

```bash
cd /Volumes/priv/taflux
mkdir -p daten/mini/sicherung
ENC_ID=$(openssl rand -hex 4)
cat > .env.mini <<EOF
# Guide 03: small company with Rauthy. Created on $(date +%Y-%m-%d).
# Always with its project name and compose files
# (docs/getting-started-demo/03-mini-firma-rauthy.md):
#   alias tc='docker compose -p taflux-mini --env-file .env.mini -f compose.yaml -f compose.idp.yaml -f compose.rauthy.yaml'
# Demo values only, nothing productive.
POSTGRES_SUPER_PASSWORD=$(openssl rand -hex 24)
TAFLUX_PG_CLOSED_PASSWORD=$(openssl rand -hex 24)
TAFLUX_PG_CLOUD_PASSWORD=$(openssl rand -hex 24)
TAFLUX_PG_INDEXER_PASSWORD=$(openssl rand -hex 24)
TAFLUX_PG_AUTH_PASSWORD=$(openssl rand -hex 24)
TAFLUX_INDEXER_TOKEN=$(openssl rand -hex 32)
BACKUP_CIPHER_PASS=$(openssl rand -hex 32)
RESTIC_PASSWORD=$(openssl rand -hex 32)
TAFLUX_MODEL_API_KEY=$(cat ~/models/qwen3/api-keys.txt)

TAFLUX_INBOX_TOKEN=$(openssl rand -hex 32)

# Git author of the editor when the sign-in names no person
TAFLUX_GIT_AUTHOR_NAME=taflux Editor
TAFLUX_GIT_AUTHOR_EMAIL=editor@mini-firma.example

# Knowledge base and backup
TAFLUX_BUNDLE_DIR=./daten/mini/bundle
TAFLUX_BACKUP_DIR=./daten/mini/sicherung
BACKUP_TARGET=posix
BACKUP_PROFILE=sparse

# Sign-in via Rauthy
TAFLUX_OIDC_DISCOVERY_URL=http://rauthy.localhost:8080/auth/v1/.well-known/openid-configuration
TAFLUX_OIDC_CLIENT_ID=taflux-editor
TAFLUX_OIDC_CLIENT_SECRET=noch-offen
TAFLUX_AUTH_SECRET=$(openssl rand -hex 32)

# Rauthy itself
RAUTHY_ADMIN_EMAIL=admin@localhost
RAUTHY_ADMIN_PASSWORD=Ta-$(openssl rand -hex 12)
RAUTHY_SECRET_RAFT=$(openssl rand -hex 16)
RAUTHY_SECRET_API=$(openssl rand -hex 16)
RAUTHY_ENC_KEY=$ENC_ID/$(openssl rand -base64 32)
RAUTHY_ENC_KEY_ID=$ENC_ID
RAUTHY_API_KEY_SECRET=$(openssl rand -hex 32)
EOF
grep -c '^[A-Z]' .env.mini
```

Erwartet: `27` (Zeilen mit einem Wert). `TAFLUX_OIDC_CLIENT_SECRET=noch-offen` ist ein
Platzhalter; das echte Geheimnis gibt Rauthy in Schritt 3.

Passphrasen der Sicherung und das Passwort der Rauthy-Verwaltung in den
Passwort-Manager:

```bash
grep -E '^(BACKUP_CIPHER_PASS|RESTIC_PASSWORD|RAUTHY_ADMIN_PASSWORD|RAUTHY_ENC_KEY)=' .env.mini
```

`RAUTHY_ENC_KEY` gehört dazu: Ohne ihn kann Rauthy seine gespeicherten
Geheimnisse nach einer Wiederherstellung nicht mehr lesen.

## 2. Leere Wissensbasis anlegen

```bash
cd /Volumes/priv/taflux
bash docs/getting-started-demo/neue-wissensbasis.sh \
  daten/mini/bundle "Mini-Firma" admin team
```

Erwartet: «Angelegt: daten/mini/bundle». `admins: [admin]`, Gruppen
`admin` und `team`. Nur ein Bundle, der allgemeine Eingang `inbox`; die
anderen legt Petra im Editor an.

## 3. Rauthy starten und einrichten

Zuerst aufräumen
```
for p in taflux taflux-dev taflux-einzel taflux-mini; do
  ids=$(docker ps -aq --filter "label=com.docker.compose.project=$p")
  [ -n "$ids" ] && docker rm -f $ids
done

# entfernt alle selbst angelegten Netze, an denen kein Container mehr hängt
docker network prune -f

docker network ls      # übrig bleiben sollten nur bridge, host, none
```


Die Abkürzung für dieses Terminal:

```bash
cd /Volumes/priv/taflux
alias tc='docker compose -p taflux-mini --env-file .env.mini -f compose.yaml -f compose.idp.yaml -f compose.rauthy.yaml'
tc up -d rauthy
sleep 15
curl -s http://localhost:8080/auth/v1/.well-known/openid-configuration | head -c 120; echo
```

Erwartet: JSON, das mit `{"issuer":"http://rauthy.localhost:8080/auth/v1"`
beginnt. Steht dort ein anderer `issuer`, stimmt `PUB_URL` in
`compose.rauthy.yaml` nicht; die Anmeldung würde scheitern.

**3.1 Mit der Demo füllen** (zehn Personen, acht Gruppen, zwei Clients):

```bash
cd /Volumes/priv/taflux
RAUTHY_URL=http://localhost:8080/auth/v1 \
RAUTHY_API_KEY="taflux_demo\$$(grep '^RAUTHY_API_KEY_SECRET=' .env.mini | cut -d= -f2)" \
  node docker/auth/rauthy/fill-demo.mjs | tee daten/mini/rauthy-fuellen.txt
```

Erwartet am Ende: «Fertig. …» und zwei Zeilen `taflux-editor: …` und
`taflux-versuch: …`. Das Geheimnis von `taflux-editor` in die
Umgebungsdatei:

```bash
SECRET=$(grep '^taflux-editor: ' daten/mini/rauthy-fuellen.txt | cut -d' ' -f2)
sed -i '' "s/^TAFLUX_OIDC_CLIENT_SECRET=.*/TAFLUX_OIDC_CLIENT_SECRET=$SECRET/" .env.mini
grep '^TAFLUX_OIDC_CLIENT_SECRET=' .env.mini
rm daten/mini/rauthy-fuellen.txt
```

Jeder Aufruf von `fill-demo.mjs` erzeugt ein **neues** Geheimnis. Wer es
nochmals aufruft, wiederholt auch diese drei Zeilen.

**3.2 Von Hand auf die Mini-Firma umbauen.** In Chrome
<http://rauthy.localhost:8080/auth/v1/admin>, anmelden mit
`admin@localhost` und dem Passwort aus `.env.mini`
(`RAUTHY_ADMIN_PASSWORD`).

1. **Gruppen** (Groups): zwei neue anlegen, `admin` und `team`. Klein
   geschrieben, genau so: taflux vergleicht die Namen mit
   `schema/roles.md`.
2. **Personen** (Users): Diese sieben löschen (je die Person öffnen,
   «Löschen» / Delete):
   - `claudia.baumann@ingenieurbuero.test`
   - `fabian.roth@ingenieurbuero.test`
   - `lukas.meier@ingenieurbuero.test`
   - `nina.frei@ingenieurbuero.test`
   - `reto.brunner@ingenieurbuero.test`
   - `sandra.huber@ingenieurbuero.test`
   - `thomas.wyss@ingenieurbuero.test`
3. **Gruppen zuordnen** (bei der Person, Feld Groups):
   - `petra.schmid@…`: `admin` und `team`
   - `andrea.keller@…`: `team`
   - `martin.graf@…`: `team`
4. **Die vierzehn Demo-Gruppen löschen**: `administration`,
   `geschaeftsleitung`, `sicherheit`, `projekt-a` bis `projekt-e` (kleine
   Demo) und die sechs `team-…` (grosse Demo). Damit verschwinden sie auch
   bei den drei Personen.

Prüfen: Unter Users stehen genau drei Personen (dazu `admin@localhost`,
die Verwaltung). Bei jeder stehen nur noch `admin` und/oder `team`.

Das Passwort der drei Personen ist das der Demo: `Test-1234!!!!!`.

## 4. taflux starten

Ohne Cloud-Agent: Der Dienst `taflux-cloud` und sein Eingang laufen gar
nicht erst.

```bash
cd /Volumes/priv/taflux
tc up --build -d --scale taflux-cloud=0 --scale gateway-cloud=0
tc ps --format 'table {{.Service}}\t{{.Status}}\t{{.Ports}}'
curl -s http://127.0.0.1:8848/health; echo
curl -s http://127.0.0.1:8848/auth/me; echo
```

Erwartet:

- Ports nur bei `gateway-editor` (8848), `gateway-local` (8849) und
  `rauthy` (8080), alle an `127.0.0.1`;
- `{"status":"ok"}`;
- bei `/auth/me`: `{"mode":"oidc"}` (noch niemand angemeldet).

Meldet `taflux-editor` beim Start, die Discovery-Adresse sei nicht
erreichbar, erreicht der Container Rauthy nicht unter
`rauthy.localhost`. Prüfen:

```bash
tc exec taflux-editor node -e \
  "fetch('http://rauthy.localhost:8080/auth/v1/.well-known/openid-configuration').then(r=>console.log(r.status))"
```

Erwartet: `200`.

**Mit HTTPS ausprobieren (freiwillig):** Anleitung
[Set up HTTPS](../technical/guides/set-up-https.md#with-rauthy) (Englisch). Dafür kommen
`-f compose.https.yaml -f compose.rauthy-https.yaml` ans Ende von `tc`, und Rauthy braucht die neuen
Adressen. Ohne die zwei Dateien läuft alles wieder wie hier beschrieben.

## 5. Vorführen

Chrome, <http://localhost:8848>. Für jede Person ein eigenes Fenster im
Inkognito-Modus (oder nacheinander abmelden: «Einstellungen» → «Konto» →
«Abmelden»).

**5.1 Petra legt die Bundles an.** «Anmelden» → bei Rauthy
`petra.schmid@ingenieurbuero.test`, `Test-1234!!!!!`. Zurück im Editor:
«Einstellungen» → «Bundles» → «+ Neues Bundle»:

| «Ordnername» | Leserkreis ändert sich | «Lesergruppen» | Gruppen, die ändern dürfen |
| --- | --- | --- | --- |
| `team` | Ja | `team` | `team` |

Dann «+ Neues Bundle oder Ordner (oberste Ebene)» für das zweite:

| «Ordnername» | Leserkreis ändert sich | «Lesergruppen» | Gruppen, die ändern dürfen |
| --- | --- | --- | --- |
| `leitung` | Ja | `admin` | `admin` |

Ein paar Notizen: «Einstellungen» → «Import und Index» → «Importieren»,
die Dateien aus `docs/getting-started-demo/beispiel-markdown/`:
`arbeitsweise.md` und `kunden-onboarding.md` für `team`, `offerte.md` für
`leitung`. Startseite → «Einordnen», dann «Prüfen» und bestätigen.

**5.2 Andrea sieht nur das Team.** Abmelden, als
`andrea.keller@ingenieurbuero.test` anmelden.

- «Einstellungen» → «Bundles und Rollen»: nur `team`, ohne Menü «…»;
  ändern darf nur ein admin. Das Bundle `leitung` steht nirgends, auch
  nicht als Name.
- «Auslieferung»: nur der Hinweis, dass ein admin sie sieht.
- In `team`: «Neuer Abschnitt» und «Bearbeiten» sind da.
- Suche nach «Offerte»: kein Treffer aus `leitung`.

**5.3 Rollen ändern.** Petra: «Einstellungen» → «Bundles und Rollen», bei
`team` unter «confirmers» nur `admin` eintragen, speichern. Andrea (Seite
neu laden): Sie kann im Bundle `team` noch ändern, aber nicht mehr
bestätigen; die Notiz sagt, wer bestätigt.

**5.4 Eine Person verlässt die Firma.** In Rauthy bei `martin.graf@…` die
Gruppe `team` entfernen. Nach spätestens zehn Minuten (so lange gelten
die Gruppen in taflux, ADR 0011) sieht Martin das Bundle `team` nicht
mehr; nach dem Abmelden und neu Anmelden sofort. Ganz aussperren: die
Person in Rauthy löschen; ihre Sitzung endet spätestens nach denselben
zehn Minuten.

## 6. Sichern

Drei Dinge: die Wissensbasis und die Suchdatenbank (der Dienst `backup`,
wie in [00-vorbereitung.md](00-vorbereitung.md)), dazu **Rauthy** mit
allen Personen, Gruppen und Clients. Rauthy sichert der Dienst `backup`
nicht.

Prüfen und Wiederherstellen ausprobieren: [00-vorbereitung.md](00-vorbereitung.md),
Abschnitte «Prüfen, ob gesichert wurde» und «Wiederherstellen
ausprobieren», mit `tc` von oben und diesen zwei Variablen:

```bash
cd /Volumes/priv/taflux
TAFLUX_BUNDLE_DIR=daten/mini/bundle
TAFLUX_BACKUP_DIR=daten/mini/sicherung
```

**Rauthy sichern.** Rauthy kurz anhalten (Anmelden geht dann eine Minute
nicht), den Inhalt seines Volumes als Archiv in den Sicherungsordner,
wieder starten:

```bash
cd /Volumes/priv/taflux
tc stop rauthy
docker run --rm -v taflux-mini_rauthy-data:/data:ro \
  -v "$PWD/daten/mini/sicherung":/ziel alpine \
  tar czf "/ziel/rauthy-$(date +%Y-%m-%d-%H%M).tgz" -C /data .
tc start rauthy
ls -l daten/mini/sicherung/rauthy-*.tgz
```

Das Archiv ist **nicht** verschlüsselt. Die Passwörter darin sind nur als
Hash gespeichert, die Client-Geheimnisse mit `RAUTHY_ENC_KEY`
verschlüsselt. Den Schlüssel darum nie neben das Archiv legen.

**(a) In den Ordner.** Mit `BACKUP_TARGET=posix` schon eingestellt; das
Rauthy-Archiv liegt daneben. Mit externer Festplatte:
`TAFLUX_BACKUP_DIR=/Volumes/Sicherung/taflux-mini` in `.env.mini`, dann
`tc up -d --scale taflux-cloud=0 --scale gateway-cloud=0`.

**(b) Nach S3.** Bucket und Zugangsdaten wie in
[00-vorbereitung.md](00-vorbereitung.md), «In S3». In `.env.mini`:

```bash
cd /Volumes/priv/taflux
sed -i '' 's/^BACKUP_TARGET=posix$/BACKUP_TARGET=s3/' .env.mini
echo 'RESTIC_REPOSITORY=s3:https://s3.pub1.infomaniak.cloud/taflux-backups/taflux-mini' >> .env.mini
cat ~/.config/taflux/infomaniak-s3.env >> .env.mini
tc up -d backup
tc logs backup | tail -5
```

Erwartet: «taflux-backup ready (profile: …, target: s3, …)». Das Rauthy-Archiv geht so
nicht mit (der Dienst schickt nur die Wissensbasis und die
Datenbanksicherung). Es geht mit restic vom Mac aus in dasselbe
Repository, verschlüsselt:

```bash
cd /Volumes/priv/taflux
set -a; source <(grep -E '^(RESTIC_|AWS_)' .env.mini); set +a
restic backup --tag rauthy daten/mini/sicherung/rauthy-*.tgz
restic snapshots
```

Erwartet: Schnappschüsse mit `/bundle` und `/backups/pgbackrest` (vom
Dienst) und einer mit dem Tag `rauthy`.

**Rauthy wiederherstellen** (nicht geübt): Rauthy anhalten, das Volume
leeren, das Archiv hineinpacken, starten.

```bash
cd /Volumes/priv/taflux
tc stop rauthy
docker run --rm -v taflux-mini_rauthy-data:/data \
  -v "$PWD/daten/mini/sicherung":/quelle:ro alpine \
  sh -c 'rm -rf /data/* && tar xzf "$(ls -t /quelle/rauthy-*.tgz | head -1)" -C /data'
tc start rauthy
```

## 7. Anhalten

```bash
cd /Volumes/priv/taflux
tc down
```

Alles bleibt: `daten/mini/`, die Volumes `taflux-mini_pgdata` und
`taflux-mini_rauthy-data`. Weiter mit
`tc up -d --scale taflux-cloud=0 --scale gateway-cloud=0`.

Ganz weg (Rauthy mit allen Personen eingeschlossen):

```bash
cd /Volumes/priv/taflux
tc down -v
rm -rf daten/mini .env.mini
```

## Was im echten Betrieb anders ist

> [!CAUTION]
> **ACHTUNG: Ohne HTTPS nie im Netz freigeben.** Dieser Aufbau ist
> unverschlüsselt. Greifen andere Rechner zu, ist HTTPS Pflicht, und dafür
> ist verantwortlich, wer taflux betreibt. Was es braucht:
> [HTTP, «Encryption»](../technical/interfaces/http.md#encryption).

- **Eigene Personen statt Demo-Personen.** Rauthy leer starten (ohne
  `fill-demo.mjs`), den Client `taflux-editor` von Hand anlegen
  (`docker/auth/README.md`, «Den Editor gegen Rauthy anmelden»; als
  Redirect URI `http://localhost:8848/auth/callback/idp`), die Personen
  mit ihren echten E-Mail-Adressen einladen. Jede Person setzt ihr
  Passwort selbst.
- **Zweiter Faktor für die Verwaltung.** `compose.rauthy.yaml` schaltet
  ihn aus (`ADMIN_FORCE_MFA: "false"`), damit die Vorführung ohne Passkey
  geht. Im Betrieb diese Zeile entfernen.
- **HTTPS einschalten,** sobald andere Rechner zugreifen:
  [Set up HTTPS](../technical/guides/set-up-https.md#with-rauthy)
  (Englisch). Ohne HTTPS nur auf dem Rechner selbst (`127.0.0.1`), nicht im
  Firmennetz. Auf einem Mac ausprobiert, von einem anderen Rechner aus noch
  nicht.
- **Ein Rechner, der immer läuft**, kein Laptop. Rauthy, taflux und die
  Sicherung auf demselben Gerät; S3 als Kopie ausser Haus.
- **Rauthy regelmässig sichern**, zum Beispiel jede Nacht mit dem Befehl
  aus Abschnitt 6 in einem Cron-Eintrag des Rechners.
