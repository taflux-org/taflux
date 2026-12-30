# Identity Provider zum Ausprobieren

Nur für Entwicklung und Versuche. Gestartet wird im Hauptordner
mit `docker/compose/compose.auth.yaml`. Im Betrieb bringt der Kunde seinen eigenen Identity
Provider (IdP) mit.

> **Nicht in meiner Umgebung geprüft.** Dort läuft kein Docker. Ob
> Keycloak den Realm so einliest und ob Rauthy so startet, zeigt erst der
> erste Start auf dem Mac. Das Skript `versuch/versuch.mjs` ist gegen einen
> Schein-IdP geprüft, nicht gegen Keycloak oder Rauthy.

## Keycloak

    docker compose -f docker/compose/compose.auth.yaml --profile keycloak up

- Verwaltung: <http://localhost:8180/admin>, Benutzer `admin`, Passwort
  `admin` (oder `KEYCLOAK_ADMIN_PASSWORD`).
- Realm `taflux`, Aussteller `http://localhost:8180/realms/taflux`.
- Die zehn Personen aus `docker/dev/personen.yaml`, Benutzername = `id`
  (z. B. `andrea.keller`), **Passwort für alle: `taflux`**. Gruppen wie in
  der Liste.
- Zwei Clients:
  - `taflux-editor` (Geheimnis `taflux-editor-dev-secret`): für die
    Anmeldung im Editor (Block 5). Rückleitung
    `http://localhost:8848/auth/callback/idp` und
    `http://localhost:5173/auth/callback/idp` (Vite).
  - `taflux-versuch` (Geheimnis `taflux-versuch-dev-secret`): nur für das
    Skript unten. Darf Tokens mit Benutzername und Passwort holen, was
    eine echte App nie tun soll.
- Beide schreiben die Gruppen ohne Schrägstrich ins Token (Feld
  `groups`). `taflux-versuch` setzt zusätzlich den Empfänger
  `http://localhost:8849/mcp` (den lokalen Agenten-Endpunkt).
- Tokens gelten 10 Minuten (ADR 0011).
- Daten liegen nur im Container. `docker compose … down` löscht sie; der
  nächste Start liest den Realm neu ein. Eine Änderung an
  `keycloak/taflux-realm.json` gilt erst nach `down`.

### Den Editor gegen Keycloak anmelden (Block 5, echt)

Editor-Backend direkt auf dem Mac (wie in [Set up taflux for development](../../docs/technical/guides/development-setup.md)), zusätzlich:

    TAFLUX_AUTH=oidc \
    TAFLUX_OIDC_DISCOVERY_URL=http://localhost:8180/realms/taflux/.well-known/openid-configuration \
    TAFLUX_OIDC_CLIENT_ID=taflux-editor \
    TAFLUX_OIDC_CLIENT_SECRET=taflux-editor-dev-secret \
    TAFLUX_PUBLIC_URL=http://localhost:8848 \
    TAFLUX_AUTH_SECRET=$(openssl rand -hex 32) \
    TAFLUX_AUTH_DB_URL=postgres://postgres:test@127.0.0.1:55432/taflux_auth_dev \
    TAFLUX_STATE_DIR=$HOME/.taflux-state

`TAFLUX_AUTH_DB_URL` nennt die Datenbank der Anmeldung (Pflicht;
anlegen wie unter «Vorführung», Schritt 1).
`TAFLUX_AUTH_SECRET` bei jedem Start neu heisst: Nach einem Neustart
muss man sich neu anmelden. Für längeres Arbeiten einen festen Wert
nehmen.

## Rauthy

    docker compose -f docker/compose/compose.auth.yaml --profile rauthy up

- Läuft mit der eingebauten Demo-Einstellung von Rauthy (`LOCAL_TEST`),
  HTTPS mit selbst signiertem Zertifikat: <https://localhost:8443/auth/v1>.
- Verwaltung: <https://localhost:8443/auth/v1/admin> (nicht die
  Anmeldeseite, auf die der Editor schickt; dort steht «taflux-editor»).
- **Demo-Zugang zur Verwaltung: `admin@localhost`, Passwort
  `Test-1234!!!!!`.** Nur für diesen lokalen Testcontainer. Im Betrieb
  nie dieses Passwort; dort ein eigenes, starkes setzen.
- So kommt es zustande: `compose.auth.yaml` gibt es Rauthy beim
  allerersten Start vor (`BOOTSTRAP_ADMIN_PASSWORD_PLAIN`), dazu einen
  API-Schlüssel `taflux_demo` für das Skript unten. Beides wirkt **nur bei
  leerer Datenbank**. Ein Rauthy, das schon vor dieser Änderung lief,
  behält sein altes Passwort und hat keinen Schlüssel; dann einmal
  `docker compose -f docker/compose/compose.auth.yaml --profile rauthy down -v` und neu
  starten (löscht alles, was darin angelegt war).
- **Füllen mit der Demo «Ingenieurbüro»** (vierzehn Gruppen, zehn Personen aus
  `docker/dev/personen.yaml`, Clients `taflux-editor` und
  `taflux-versuch`), nach dem Start etwa 15 s warten:

      NODE_TLS_REJECT_UNAUTHORIZED=0 node docker/auth/rauthy/fill-demo.mjs

  Personen: `<id>@ingenieurbuero.test`, z. B.
  `reto.brunner@ingenieurbuero.test`, Passwort `Test-1234!!!!!` (bei
  Keycloak heisst es `taflux`). Am Ende stehen die Geheimnisse der beiden
  Clients; das von `taflux-editor` braucht das Editor-Backend. Mehrmals
  aufrufen schadet nicht. Mit `--dry-run` zeigt es nur, was es senden
  würde.
- **Steht Rauthy auf einem anderen Rechner,** verweigert das Skript das
  bekannte Passwort und den bekannten API-Schlüssel, denn beide stehen in
  diesem Repository. Nötig sind dann `RAUTHY_API_KEY`,
  `DEMO_USERS_PASSWORD` (mindestens 20 Zeichen) und `TAFLUX_EDITOR_URL`. Den Client
  `taflux-versuch` legt es dort nicht an.
- Die Clients sind so eingestellt, wie es diese Anleitung sonst von Hand
  verlangt: Lebensdauer des Access Tokens 600 s, Scopes
  `openid email profile groups` erlaubt und Standard, PKCE `S256` beim
  Editor. `taflux-versuch` setzt mit `default_aud` den Agenten-Endpunkt
  `http://localhost:8849/mcp` als Empfänger in jedes Access Token (ADR
  0012, Regelfall).
- **HTTP 429 bei der Selbstregistrierung (DCR):** Rauthy erlaubt je
  IP-Adresse nur eine Registrierung pro Stunde. `compose.auth.yaml` senkt
  das für Versuche auf 10 s (`DYN_CLIENT_RATE_LIMIT_REG`). Diese Einstellung
  wirkt bei jedem Start; es genügt
  `docker compose -f docker/compose/compose.auth.yaml --profile rauthy up -d`, ohne
  `down -v`. `DEVICE_GRANT_RATE_LIMIT` hilft hier nicht: es begrenzt nur
  den Geräte-Ablauf (Device Grant), den taflux nicht nutzt.

### Den Editor gegen Rauthy anmelden (Block 5 mit Rauthy)

In der Rauthy-Verwaltung unter «Clients» → «Neu Hinzufügen» einen Client
anlegen. Die Felder (Stand Rauthy 0.37.2, Namen wie in der deutschen
Oberfläche):

| Feld | Eintrag |
| --- | --- |
| Client ID | `taflux-editor` |
| Vertraulich (Confidential) | ja |
| Redirect URIs | `http://localhost:5173/auth/callback/idp` — **Pflichtfeld**; ohne Eintrag zeigt Rauthy «Ungültige URI» und speichert nicht. Nach dem Eintippen mit Enter bestätigen, falls das Feld den Eintrag nicht übernimmt. |
| Allowed Origins | leer lassen (nur für Apps, die direkt im Browser Tokens holen) |
| Post Logout Redirect URIs | `http://localhost:5173/` (und `http://localhost:8848/`): dorthin schickt Rauthy den Browser nach dem Abmelden zurück. Das Füllskript trägt beide ein. |
| Authentication Flows | `authorization_code` und `refresh_token` |
| PKCE | `S256` |
| Erlaubte Scopes und Standard Scopes | `openid`, `email`, `profile`, `groups` (beide Felder) |
| Lebensdauer des Access Tokens (Sekunden) | `600`. **Wichtig:** Rauthy lässt das Refresh Token erst in der letzten Minute des Access Tokens gelten. Ist die Lebensdauer länger als das Gruppenalter in taflux plus 60 s, scheitert das Erneuern und taflux meldet die Person ab. Für einen schnellen Versuch mit `TAFLUX_OIDC_GROUPS_MAX_AGE_SECONDS=90`: Lebensdauer `120`. |

Speichern, dann das Geheimnis (Client Secret) kopieren.

Für den Client `taflux-versuch` (Skript oben) gilt dasselbe, aber
Verfahren `password` und `refresh_token`. Auch er braucht eine Redirect
URI, obwohl das Skript sie nie benutzt: `http://127.0.0.1:33418/callback`.

Editor-Backend (Terminal 1, im Ordner taflux; vorher `pnpm build` und
die Datenbanken wie unter «Vorführung», Schritt 1):

    NODE_TLS_REJECT_UNAUTHORIZED=0 \
    TAFLUX_TRANSPORT=http TAFLUX_HTTP_PORT=8858 TAFLUX_ACTOR=human \
    TAFLUX_BUNDLE_ROOT=~/taflux-knowledge \
    TAFLUX_GIT_AUTHOR_NAME="taflux editor" TAFLUX_GIT_AUTHOR_EMAIL="editor@taflux.invalid" \
    TAFLUX_PG_URL=postgres://postgres:test@127.0.0.1:55432/taflux_demo \
    TAFLUX_INDEXER=inprocess TAFLUX_EMBEDDER=hashing \
    TAFLUX_AUTH=oidc \
    TAFLUX_AUTH_DB_URL=postgres://postgres:test@127.0.0.1:55432/taflux_auth_dev \
    TAFLUX_OIDC_DISCOVERY_URL=https://localhost:8443/auth/v1/.well-known/openid-configuration \
    TAFLUX_OIDC_CLIENT_ID=taflux-editor TAFLUX_OIDC_CLIENT_SECRET='<Geheimnis>' \
    TAFLUX_OIDC_SCOPES="openid profile email groups" \
    TAFLUX_PUBLIC_URL=http://localhost:5173 \
    TAFLUX_AUTH_SECRET=$(openssl rand -hex 32) \
    TAFLUX_STATE_DIR=$HOME/.taflux-state-rauthy \
    TAFLUX_OIDC_GROUPS_MAX_AGE_SECONDS=60 \
      node packages/mcp-server/dist/server.js

Editor (Terminal 2): `cd packages/editor && TAFLUX_EDITOR_BACKEND=http://127.0.0.1:8858 pnpm dev`,
dann <http://localhost:5173> öffnen (Port 8858, weil der Compose-Betrieb
8848 belegt). `TAFLUX_OIDC_GROUPS_MAX_AGE_SECONDS=60`
heisst: Nach einer Minute fragt taflux Rauthy mit dem Refresh Token nach
frischen Gruppen; so zeigt sich in einer Minute, ob das Erneuern geht.
`NODE_TLS_REJECT_UNAUTHORIZED=0` nur hier, wegen des selbst signierten
Zertifikats von Rauthy.

## Vorführung «Ingenieurbüro» (Block 7)

Die Demo der Keller Graf Ingenieure AG: zehn Personen, rund 180 Notizen in
18 Bundles, darunter fünf Kundenprojekte und ein Spezialprojekt
([`entwurf/demo-ingenieurbuero.md`](../../docs/graveyard/entwurf/demo-ingenieurbuero.md),
[`entwurf/demo-ausbau.md`](../../docs/graveyard/entwurf/demo-ausbau.md)). Alle Befehle
im Ordner taflux, nach `pnpm build`.

**1. Datenbank vorbereiten.** Der Server braucht eine Datenbank für den
Suchindex und eine für die Anmeldung ([Einstellungen ohne Docker Compose](../../docs/technical/deployment/settings.md#values-without-docker-compose)). Der Test-PostgreSQL aus `compose.dev.yaml`
genügt. Die Erweiterungen von Hand anlegen: In einer leeren Datenbank
legt der Server sie heute nicht zuverlässig an. Nach jedem neuen Bau der Demo die Datenbank des
Suchindexes neu anlegen (die ersten zwei Zeilen):

    docker compose -f docker/compose/compose.dev.yaml up -d --wait
    docker exec taflux-pg-test dropdb -U postgres --if-exists taflux_demo
    docker exec taflux-pg-test createdb -U postgres taflux_demo
    docker exec taflux-pg-test psql -U postgres -d taflux_demo \
      -c 'CREATE EXTENSION IF NOT EXISTS vector' \
      -c 'CREATE EXTENSION IF NOT EXISTS pg_search' \
      -c 'CREATE EXTENSION IF NOT EXISTS pg_trgm'
    docker exec taflux-pg-test createdb -U postgres taflux_auth_dev

Die letzte Zeile meldet beim zweiten Mal «already exists»; das ist in
Ordnung.

**2. Demo bauen** (`demo-large/`, ein vorhandener Ordner wird
überschrieben; dauert einige Minuten):

    node packages/mcp-server/dist/bin/taflux.js demo init demo-large --force

Mit `--size small` entsteht die kleine Demo der Tests (rund 40 kurze
Notizen, Projekte A–E).

**3. Server und Editor.** Der Server läuft auf Port **8858**, weil der
Compose-Betrieb 8848 belegt. Der Editor (Terminal 2) spricht dann mit
diesem Server:

    cd packages/editor && TAFLUX_EDITOR_BACKEND=http://127.0.0.1:8858 pnpm dev

Danach <http://localhost:5173> öffnen. Die drei Arten der Anmeldung:

**Mit Dev-Login** (Person aus einer Liste wählen), Terminal 1:

    TAFLUX_TRANSPORT=http TAFLUX_HTTP_PORT=8858 TAFLUX_ACTOR=human \
    TAFLUX_DEV_LOGIN=1 TAFLUX_DEV_SECRET=$(openssl rand -hex 32) \
    TAFLUX_DEV_PEOPLE=$PWD/docker/dev/personen.yaml \
    TAFLUX_BUNDLE_ROOT=$PWD/demo-large \
    TAFLUX_GIT_AUTHOR_NAME="taflux editor" TAFLUX_GIT_AUTHOR_EMAIL="editor@taflux.invalid" \
    TAFLUX_PG_URL=postgres://postgres:test@127.0.0.1:55432/taflux_demo \
    TAFLUX_INDEXER=inprocess TAFLUX_EMBEDDER=hashing \
      node packages/mcp-server/dist/server.js

**Mit Keycloak** (Passwort `taflux`): Keycloak starten wie oben. Im Realm
hat jede Person ihre Kennung aus `docker/dev/personen.yaml`
(`thomas.wyss`), darum passt die Demo ohne weiteres. Terminal 1:

    TAFLUX_TRANSPORT=http TAFLUX_HTTP_PORT=8858 TAFLUX_ACTOR=human \
    TAFLUX_BUNDLE_ROOT=$PWD/demo-large \
    TAFLUX_GIT_AUTHOR_NAME="taflux editor" TAFLUX_GIT_AUTHOR_EMAIL="editor@taflux.invalid" \
    TAFLUX_PG_URL=postgres://postgres:test@127.0.0.1:55432/taflux_demo \
    TAFLUX_INDEXER=inprocess TAFLUX_EMBEDDER=hashing \
    TAFLUX_AUTH=oidc \
    TAFLUX_AUTH_DB_URL=postgres://postgres:test@127.0.0.1:55432/taflux_auth_dev \
    TAFLUX_OIDC_DISCOVERY_URL=http://localhost:8180/realms/taflux/.well-known/openid-configuration \
    TAFLUX_OIDC_CLIENT_ID=taflux-editor TAFLUX_OIDC_CLIENT_SECRET=taflux-editor-dev-secret \
    TAFLUX_PUBLIC_URL=http://localhost:5173 \
    TAFLUX_AUTH_SECRET=$(openssl rand -hex 32) \
      node packages/mcp-server/dist/server.js

(Das Realm muss dafür neu eingelesen sein:
`docker compose -f docker/compose/compose.auth.yaml --profile keycloak down -v`, dann
`up -d`.)

**Mit Rauthy** (Passwort `Test-1234!!!!!`): Rauthy starten (Abschnitt
«Rauthy» oben). Rauthy gibt jeder Person beim Anlegen eine eigene,
zufällige Kennung, und taflux kennt eine angemeldete Person an dieser
Kennung. Darum schreibt das Füllskript die Kennungen in eine Datei, und
die Demo wird mit ihnen gebaut; sonst wären die Autorin einer Notiz und
die angemeldete Person für taflux zwei verschiedene Menschen, und etwa
die Vier-Augen-Regel ginge ins Leere
([`entwurf/demo-ausbau.md`](../../docs/graveyard/entwurf/demo-ausbau.md#tfx-ae346ec)).
Schritt 2 oben entfällt; stattdessen, Terminal 1:

    mkdir -p $HOME/.taflux-state-rauthy
    EDITOR_SECRET=$(NODE_TLS_REJECT_UNAUTHORIZED=0 node docker/auth/rauthy/fill-demo.mjs \
      --ids $HOME/.taflux-state-rauthy/demo-ids.yaml | awk '/^taflux-editor: /{print $2}')
    echo "Laenge Geheimnis: ${#EDITOR_SECRET}"
    node packages/mcp-server/dist/bin/taflux.js demo init demo-large --force \
      --ids $HOME/.taflux-state-rauthy/demo-ids.yaml
    NODE_TLS_REJECT_UNAUTHORIZED=0 \
    TAFLUX_TRANSPORT=http TAFLUX_HTTP_PORT=8858 TAFLUX_ACTOR=human \
    TAFLUX_BUNDLE_ROOT=$PWD/demo-large \
    TAFLUX_GIT_AUTHOR_NAME="taflux editor" TAFLUX_GIT_AUTHOR_EMAIL="editor@taflux.invalid" \
    TAFLUX_PG_URL=postgres://postgres:test@127.0.0.1:55432/taflux_demo \
    TAFLUX_INDEXER=inprocess TAFLUX_EMBEDDER=hashing \
    TAFLUX_AUTH=oidc \
    TAFLUX_AUTH_DB_URL=postgres://postgres:test@127.0.0.1:55432/taflux_auth_dev \
    TAFLUX_OIDC_DISCOVERY_URL=https://localhost:8443/auth/v1/.well-known/openid-configuration \
    TAFLUX_OIDC_CLIENT_ID=taflux-editor TAFLUX_OIDC_CLIENT_SECRET="$EDITOR_SECRET" \
    TAFLUX_OIDC_SCOPES="openid profile email groups" \
    TAFLUX_PUBLIC_URL=http://localhost:5173 \
    TAFLUX_AUTH_SECRET=$(openssl rand -hex 32) \
      node packages/mcp-server/dist/server.js

«Laenge Geheimnis» muss über 0 sein. Wer Rauthy samt Daten löscht
(`down -v`), ruft danach alles nochmals auf: Die Personen bekommen neue
Kennungen. Anmelden zum Beispiel als
`reto.brunner@ingenieurbuero.test`.

**Suche nach Bedeutung:** `TAFLUX_EMBEDDER=hashing` startet ohne Modell,
sucht aber nur nach Wörtern. Mit den Modellen auf dem Mac stattdessen die
Zeilen aus [Use real models](../../docs/technical/guides/development-setup.md#use-real-models) (`TAFLUX_EMBEDDER=llama` …).

**Was man zeigt, Schritt für Schritt:**
[`docs/getting-started-demo/05-demo-szenarien.md`](../../docs/getting-started-demo/05-demo-szenarien.md):
wer sich anmeldet, wie man die Stelle findet, was man klickt und sieht.
Was jedes Szenario zeigen soll: die Szenarien in
[`entwurf/demo-ingenieurbuero.md`](../../docs/graveyard/entwurf/demo-ingenieurbuero.md#tfx-0c5b3d8)
und
[`entwurf/demo-ausbau.md`](../../docs/graveyard/entwurf/demo-ausbau.md#tfx-32cb2c1).

**Fehlerseite `invalid_code` nach dem Anmelden:** Rauthy hat den Code
nicht gegen ein Token getauscht. Im Log von Rauthy steht dann
`Invalid 'client_secret'`: Das Editor-Backend läuft mit einem anderen
Geheimnis, als Rauthy für `taflux-editor` kennt (etwa dem von Keycloak,
oder dem einer früheren Rauthy-Datenbank vor `down -v`). Backend beenden
und mit dem Befehl oben neu starten.

## Versuch Block 4

Das Skript fragt den IdP so, wie es eine MCP-App täte, und prüft die
Tokens so, wie es taflux täte. Es beantwortet die drei Fragen aus
[`entwurf/anmeldung.md`](../../docs/graveyard/entwurf/anmeldung.md), Block 4:

1. Nimmt der IdP eine MCP-App ohne Administrator auf?
2. Kann taflux die Tokens direkt prüfen (Signatur, Aussteller, Empfänger)?
3. Stehen die Gruppen im Token?

Gegen Keycloak:

    ISSUER=http://localhost:8180/realms/taflux \
    CLIENT_ID=taflux-versuch CLIENT_SECRET=taflux-versuch-dev-secret \
    PERSON=andrea.keller PASSWORT=taflux \
      node docker/auth/versuch/versuch.mjs > ~/versuch-keycloak.md

Gegen Rauthy (selbst signiertes Zertifikat, darum die Zeile
`NODE_TLS_REJECT_UNAUTHORIZED=0`, **nur hier**):

    SECRET=$(NODE_TLS_REJECT_UNAUTHORIZED=0 node docker/auth/rauthy/fill-demo.mjs \
      | awk '/^taflux-versuch: /{print $2}')
    NODE_TLS_REJECT_UNAUTHORIZED=0 SCOPE='openid profile email groups' \
    ISSUER='https://localhost:8443/auth/v1' \
    CLIENT_ID='taflux-versuch' CLIENT_SECRET="$SECRET" \
    PERSON='reto.brunner@ingenieurbuero.test' PASSWORT='Test-1234!!!!!' \
      node docker/auth/versuch/versuch.mjs > ~/versuch-rauthy.md

Die erste Zeile füllt Rauthy (schadet nicht, wenn schon gefüllt) und holt
das Geheimnis von `taflux-versuch`. **Das Passwort in einfache
Anführungszeichen `'…'`.** In doppelten `"…"` oder ohne Anführungszeichen
ersetzt die zsh auf dem Mac `!!` durch den vorigen Befehl; Rauthy meldet
dann `401 Invalid user credentials`, obwohl das Passwort stimmt.

Ergebnis mit Keycloak: [`entwurf/anmeldung.md`](../../docs/graveyard/entwurf/anmeldung.md),
«Ergebnis des Versuchs mit Keycloak».

### Einen Agenten-Endpunkt gegen Keycloak prüfen (Block 6, Weg A)

Agenten-Endpunkt direkt auf dem Mac mit (siehe [Set up taflux for development](../../docs/technical/guides/development-setup.md#5-start-the-servers)):

    TAFLUX_ACTOR=agent TAFLUX_AUTH=oidc \
    TAFLUX_OIDC_DISCOVERY_URL=http://localhost:8180/realms/taflux/.well-known/openid-configuration \
    TAFLUX_PUBLIC_URL=http://localhost:8849 \
    TAFLUX_TRANSPORT=http TAFLUX_HTTP_PORT=8849

Ein Token für Andrea holen (der Client `taflux-versuch` setzt den
Empfänger `http://localhost:8849/mcp`):

    curl -s -d grant_type=password -d client_id=taflux-versuch \
      -d client_secret=taflux-versuch-dev-secret \
      -d username=andrea.keller -d password=taflux \
      http://localhost:8180/realms/taflux/protocol/openid-connect/token \
      | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).access_token))'

Dieses Token als `Authorization: Bearer …` an `http://localhost:8849/mcp`
schicken, z. B. im MCP Inspector.

Gegen Rauthy als Discovery
`https://localhost:8443/auth/v1/.well-known/openid-configuration`
(selbst signiertes Zertifikat: den Endpunkt mit
`NODE_TLS_REJECT_UNAUTHORIZED=0` starten, wie das Skript; nur in diesem
Versuch, nie im Betrieb). Nach `fill-demo.mjs` trägt Rauthy den
Endpunkt `http://localhost:8849/mcp` selbst als Empfänger ein
(`default_aud` am Client `taflux-versuch`; ADR 0012, Regelfall).
Ohne `default_aud` weist taflux die Tokens ab.

Der Bericht enthält keine Tokens und keine Passwörter. Beim Versuch
legt das Skript bei Keycloak einen Client an, falls Keycloak das ohne
Administrator zulässt (Frage 1). Er verschwindet mit `down`.
