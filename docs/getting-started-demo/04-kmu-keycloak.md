# 04 — KMU mit eigener IT: Keycloak, Cloud-Agent, Quarantäne

Für wen: ein KMU mit IT-Budget und eigener Infrastruktur. Die Firma hat
schon einen Identity Provider (IdP, die Stelle, bei der man sich anmeldet).
Hier steht **Keycloak** dafür. taflux hängt sich daran, statt eigene
Konten zu führen.

Was die Vorführung zeigt:

- die Demo «Ingenieurbüro»: zehn Personen, acht Gruppen, 17 Bundles;
- jede Person sieht nur, was ihre Gruppen lesen dürfen (Editor und
  Agenten);
- zwei Agenten-Endpunkte: **lokal** (8849, sieht alles, was die Person
  darf) und **Cloud** (8850, nur Bestätigtes bis `internal`);
- ein **Kundenportal**, das Notizen nur abliefert (8851). Sie landen in
  **Quarantäne**: blind geschrieben, in keinem Index, bis ein Mensch sie
  freigibt;
- Sichern: (a) in einen Ordner, (b) verschlüsselt nach S3.

> **Noch nie gelaufen**: Keycloak im Compose
> (`compose.keycloak.yaml`), die Anmeldung von Editor und Agenten daran,
> der Endpunkt des Kundenportals im Compose. Ohne Docker geprüft: der
> Endpunkt «nur schreiben» mit `portal-notiz.mjs` (die Notiz landet in
> Quarantäne). Wo es hakt: die Meldung notieren (`tc logs <dienst>`).

## Schritt 0

[00-vorbereitung.md](00-vorbereitung.md): Schritt 0, Programme, `pnpm
build`, die zwei Modelle auf dem Mac. Browser: **Chrome** (für
`keycloak.localhost`).

## 1. Umgebungsdatei anlegen

```bash
cd /Volumes/priv/taflux
mkdir -p daten/kmu/sicherung
cat > .env.kmu <<EOF
# Anleitung 04 — KMU mit Keycloak. Erzeugt am $(date +%Y-%m-%d).
POSTGRES_SUPER_PASSWORD=$(openssl rand -hex 24)
TAFLUX_PG_CLOSED_PASSWORD=$(openssl rand -hex 24)
TAFLUX_PG_CLOUD_PASSWORD=$(openssl rand -hex 24)
TAFLUX_PG_INDEXER_PASSWORD=$(openssl rand -hex 24)
TAFLUX_PG_AUTH_PASSWORD=$(openssl rand -hex 24)
TAFLUX_INDEXER_TOKEN=$(openssl rand -hex 32)
TAFLUX_INBOX_TOKEN=$(openssl rand -hex 32)
BACKUP_CIPHER_PASS=$(openssl rand -hex 32)
RESTIC_PASSWORD=$(openssl rand -hex 32)
TAFLUX_MODEL_API_KEY=$(cat ~/models/qwen3/api-keys.txt)

TAFLUX_GIT_AUTHOR_NAME=taflux Editor
TAFLUX_GIT_AUTHOR_EMAIL=editor@ingenieurbuero.test

TAFLUX_BUNDLE_DIR=./daten/kmu/bundle
TAFLUX_BACKUP_DIR=./daten/kmu/sicherung
BACKUP_TARGET=posix

# Anmeldung über Keycloak (Realm aus docker/auth/keycloak/taflux-realm.json)
TAFLUX_OIDC_DISCOVERY_URL=http://keycloak.localhost:8180/realms/taflux/.well-known/openid-configuration
TAFLUX_OIDC_CLIENT_ID=taflux-editor
TAFLUX_OIDC_CLIENT_SECRET=taflux-editor-dev-secret
TAFLUX_AUTH_SECRET=$(openssl rand -hex 32)
KEYCLOAK_ADMIN_PASSWORD=$(openssl rand -hex 16)

# Kundenportal (compose.portal.yaml)
TAFLUX_PORTAL_CLIENT_ID=kundenportal
EOF
grep -c '^[A-Z]' .env.kmu
```

Erwartet: `21` (Zeilen mit einem Wert). Das Client-Geheimnis
`taflux-editor-dev-secret` steht fest im Realm der Demo. In echtem Betrieb
kommt es von der IT der Firma.

## 2. Die Demo-Wissensbasis bauen

```bash
cd /Volumes/priv/taflux
node packages/mcp-server/dist/bin/taflux.js demo init daten/kmu/bundle --force --size small
```

Erwartet: «Built the demo «ingenieurbuero» in daten/kmu/bundle: 41
knowledge files in 17 bundles, 109 commits.» Der allgemeine Eingang
(`inbox/`) gehört der Gruppe `administration` (Petra Schmid): Dorthin legt
das Kundenportal ab, und sie gibt frei.

## 3. Starten

Die Abkürzung für dieses Terminal:

```bash
cd /Volumes/priv/taflux
alias tc='docker compose -p taflux-kmu --env-file .env.kmu -f compose.yaml -f docker/compose/compose.idp.yaml -f docker/compose/compose.keycloak.yaml -f docker/compose/compose.portal.yaml'
```

Zuerst Keycloak (der Editor fragt beim Start dort nach):

```bash
tc up -d keycloak
until curl -sf http://localhost:8180/realms/taflux/.well-known/openid-configuration >/dev/null; do sleep 3; done
curl -s http://localhost:8180/realms/taflux/.well-known/openid-configuration | head -c 80; echo
```

Erwartet: `{"issuer":"http://keycloak.localhost:8180/realms/taflux"…`. Der
erste Start liest das Realm ein und braucht etwa eine Minute.

Dann alles andere:

```bash
tc up --build -d
tc ps --format 'table {{.Service}}\t{{.Status}}\t{{.Ports}}'
for p in 8848 8849 8850 8851; do curl -s http://127.0.0.1:$p/health; echo " <- $p"; done
```

Erwartet: Ports nur bei `gateway-editor` (8848), `gateway-local` (8849),
`gateway-cloud` (8850), `gateway-portal` (8851) und `keycloak` (8180), alle
an `127.0.0.1`. Viermal `{"status":"ok"}`.

Erreichen die Container Keycloak unter seinem Namen?

```bash
tc exec taflux-editor node -e \
  "fetch('http://keycloak.localhost:8180/realms/taflux/.well-known/openid-configuration').then(r=>console.log(r.status))"
```

Erwartet: `200`.

## 4. Vorführen im Editor

Chrome, <http://localhost:8848> → «Anmelden». Alle Personen haben das
Passwort `taflux`; der Benutzername ist die Kennung (`petra.schmid`,
`andrea.keller` …). Die Liste mit Gruppen: `docker/dev/personen.yaml`.

1. **Petra Schmid** (`administration`, admin): «Einstellungen» → «Rollen je
   Bundle» zeigt alle 17 Bundles. Bei gesperrten Bundles ohne Zahl der
   Notizen und ohne Ordner. «Auslieferung» zeigt, wer was gesucht hat.
2. Abmelden, **Lukas Meier** (`projekt-b`, `projekt-c`): sieht nur seine
   Projekte und die Bundles für alle. «Auslieferung» ist grau.
3. **Gruppe wechseln in Keycloak** (wie es die IT täte): Chrome,
   <http://keycloak.localhost:8180/admin>, `admin` mit
   `KEYCLOAK_ADMIN_PASSWORD` aus `.env.kmu`. Realm `taflux` → Users →
   `lukas.meier` → Groups → «Join Group» → `projekt-a`. Lukas meldet sich
   ab und wieder an: Jetzt sieht er auch `projekte/projekt-a`.

## 5. Die Agenten: lokal und Cloud

Ein Agent meldet sich mit einem Token von Keycloak an. Für die Vorführung
holt `curl` es mit dem Passwort der Person über den Client
`taflux-versuch` (im echten Betrieb macht das die Agenten-App mit einer
Anmeldeseite):

```bash
cd /Volumes/priv/taflux
TOKEN=$(curl -s http://localhost:8180/realms/taflux/protocol/openid-connect/token \
  -d grant_type=password -d client_id=taflux-versuch \
  -d client_secret=taflux-versuch-dev-secret \
  -d username=andrea.keller -d password=taflux -d scope=openid \
  | python3 -c 'import sys,json; print(json.load(sys.stdin)["access_token"])')
echo "${TOKEN:0:20}…"
```

Das Token gilt fünf Minuten (Vorgabe von Keycloak). Andrea ist in
`geschaeftsleitung` und `projekt-a`.

```bash
TOKEN=$TOKEN node docs/getting-started-demo/mcp-aufruf.mjs \
  http://127.0.0.1:8849/mcp search_knowledge '{"query":"Brandschutz Tiefgarage"}'
TOKEN=$TOKEN node docs/getting-started-demo/mcp-aufruf.mjs \
  http://127.0.0.1:8850/mcp search_knowledge '{"query":"Brandschutz Tiefgarage"}'
node docs/getting-started-demo/mcp-aufruf.mjs \
  http://127.0.0.1:8850/mcp search_knowledge '{"query":"Brandschutz Tiefgarage"}'
```

Erwartet:

- **8849, lokal:** Treffer aus den Bundles, die Andrea lesen darf, auch
  unbestätigte und `confidential`.
- **8850, Cloud:** weniger Treffer, nur bestätigt und höchstens
  `internal`. Am Ende ein Hinweis, wie viele Abschnitte der Raum
  zurückhält.
- **ohne Token:** `HTTP 401`. Kein Agent liest ohne Anmeldung.

## 6. Das Kundenportal: Quarantäne

Das Portal liefert eine Notiz ab. Der Endpunkt 8851 kann nur neue
Abschnitte anlegen (Profil `write-only`), nichts lesen, nichts ändern:

```bash
cd /Volumes/priv/taflux
node docs/getting-started-demo/portal-notiz.mjs
```

Erwartet: eine Meldung, dass der Abschnitt in Quarantäne liegt, mit einem
Link in den Editor. Ein Hinweis auf ähnliche bestehende Abschnitte kommt
**nicht**: Der Endpunkt darf nichts lesen, auch keine Titel.

Was jetzt gilt:

- Kein Agent findet die Notiz: Sie steht in keinem Index.

  ```bash
  TOKEN=$TOKEN node docs/getting-started-demo/mcp-aufruf.mjs \
    http://127.0.0.1:8849/mcp search_knowledge '{"query":"Rauchversuch Tiefgarage Abnahme"}'
  ```

  Erwartet: kein Treffer aus `inbox/hinweis-kundenportal.md`.
- Im Editor als **Petra Schmid**: Startseite → «Freigeben». Die Notiz
  zeigt, von welchem Programm sie kommt (`kundenportal`). Zwei Wege:
  - «Freigeben»: in den normalen Prüfzyklus, unbestätigt.
  - «Freigeben und bestätigen»: Petra bürgt für den Text.
- Als **Andrea Keller** steht dort nur, dass andere entscheiden: Sie hat
  im allgemeinen Eingang keine Rolle.

Nach dem Freigeben findet der lokale Agent die Notiz (Befehl oben
wiederholen, das Token gilt fünf Minuten). Die Cloud erst nach dem
Bestätigen.

Nach 14 Tagen unentschieden verfällt eine Notiz in Quarantäne
(`quarantine_expiry_days` in `schema/repo.md`). Das erledigt das Programm
`expire-quarantine`; im Compose läuft es einmal täglich als eigener
Dienst (`compose.yaml`, «Verfall der Quarantaene»).

## 7. Sichern

Prüfen und Wiederherstellen ausprobieren: [00-vorbereitung.md](00-vorbereitung.md),
Abschnitte «Prüfen, ob gesichert wurde» und «Wiederherstellen
ausprobieren», mit `tc` von oben und:

```bash
cd /Volumes/priv/taflux
TAFLUX_BUNDLE_DIR=daten/kmu/bundle
TAFLUX_BACKUP_DIR=daten/kmu/sicherung
```

Keycloak sichert taflux nicht: Er gehört der IT der Firma und wird dort
gesichert. In der Vorführung kommt sein Realm ohnehin aus
`docker/auth/keycloak/taflux-realm.json`.

**(a) In den Ordner.** Mit `BACKUP_TARGET=posix` schon eingestellt.
Externe Festplatte: `TAFLUX_BACKUP_DIR=/Volumes/Sicherung/taflux-kmu` in
`.env.kmu`, dann `tc up -d`.

**(b) Nach S3.** Bucket und Zugangsdaten wie in
[00-vorbereitung.md](00-vorbereitung.md), «In S3».

```bash
cd /Volumes/priv/taflux
sed -i '' 's/^BACKUP_TARGET=posix$/BACKUP_TARGET=s3/' .env.kmu
echo 'RESTIC_REPOSITORY=s3:https://s3.pub1.infomaniak.cloud/taflux-backups/taflux-kmu' >> .env.kmu
cat ~/.config/taflux/infomaniak-s3.env >> .env.kmu
tc up -d backup
tc logs backup | tail -5
```

Erwartet: «taflux-backup ready (profile: …, target: s3, …)». Vom Mac aus nachsehen:

```bash
set -a; source <(grep -E '^(RESTIC_|AWS_)' .env.kmu); set +a
restic snapshots
```

## 8. Anhalten

```bash
cd /Volumes/priv/taflux
tc down
```

Ganz weg (auch Keycloak mit den Änderungen aus 4.3):

```bash
cd /Volumes/priv/taflux
tc down -v
rm -rf daten/kmu .env.kmu
```

## Was im echten Betrieb anders ist

> [!CAUTION]
> **ACHTUNG: Ohne HTTPS nie im Netz freigeben.** Dieser Aufbau ist
> unverschlüsselt. Greifen andere Rechner zu, ist HTTPS Pflicht, und dafür
> ist verantwortlich, wer taflux betreibt. Was es braucht:
> [Set up HTTPS](../technical/guides/set-up-https.md) (Englisch).

- **Der IdP der Firma statt des Demo-Keycloak.** Die IT legt zwei Clients
  an: einen vertraulichen für den Editor (Redirect URI
  `<Adresse des Editors>/auth/callback/idp`, Gruppen ins ID-Token,
  Refresh-Token) und einen für die Agenten-Apps, der die Adressen der
  Endpunkte als Empfänger (Audience) ins Token schreibt
  ([Connect an identity provider](../technical/guides/connect-an-identity-provider.md); ADR 0012). Dann
  entfällt `compose.keycloak.yaml`; in `.env` stehen Discovery-Adresse und
  Geheimnis der Firma.
- **Kein Passwort-Grant.** `taflux-versuch` mit Passwort ist nur für die
  Vorführung. Agenten-Apps melden sich über die Anmeldeseite an.
- **HTTPS vor allen Ports.** Für den Editor und die Agenten:
  [Set up HTTPS](../technical/guides/set-up-https.md) (Englisch); auch der
  IdP der Firma braucht eine `https://`-Adresse. **Für das Kundenportal gibt
  es noch keine Datei mit HTTPS:** Seinen Port 8851 nur an `127.0.0.1`
  lassen.
- **Das Kundenportal meldet sich an.** In der Vorführung nimmt 8851 jede
  Anfrage vom Rechner selbst an. Im Betrieb braucht auch dieser Endpunkt
  eine Anmeldung (ein Token für das Programm `kundenportal`) und eine
  Obergrenze je Programm (`quarantine_quota_per_client` in
  `schema/repo.md`).
- **Ein Server statt eines Mac**, mit eigener GPU oder einem
  Modell-Dienst im eigenen Netz für die Suche.
- **Sicherung nach S3 und auf ein zweites System** (zum Beispiel das NAS
  der Firma), Wiederherstellen einmal im Jahr üben
  ([Restore a backup](../technical/guides/restore-a-backup.md), englisch).
