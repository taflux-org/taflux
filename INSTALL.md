# taflux — Installation

Diese Anleitung richtet taflux **zum Entwickeln** ein: bauen, Server von Hand
starten, Editor ueber Vite. Fuer den **Produktionsbetrieb mit Docker Compose**
(Eingaenge ueber rpxy, Postgres, Sicherung) siehe
[docs/betrieb-container.md](docs/betrieb-container.md). Was der Betreiber
entscheiden muss, steht im [Betriebshandbuch](docs/betriebshandbuch.md);
Architekturentscheide stehen in [docs/adr/](docs/adr/), Begriffe im
[Glossar](docs/glossary.md).

> [!CAUTION]
> **ACHTUNG: taflux verschlüsselt seine Verbindungen nicht selbst.**
>
> Ausgeliefert spricht taflux HTTP ohne Verschlüsselung. Das ist nur sicher,
> solange alle Ports an `127.0.0.1` hängen, also nur vom selben Rechner aus
> erreichbar sind.
>
> **Sobald andere Rechner zugreifen, ist HTTPS Pflicht**, auch im
> Firmennetz. Sonst kann jemand im Netz geheime Texte und Tokens mitlesen
> und sich damit als andere Person anmelden.
>
> **Dafür ist verantwortlich, wer taflux betreibt.** taflux prüft es nicht
> überall: Steht zum Beispiel in `TAFLUX_INBOX_REMOVE_…` eine Adresse mit
> `http://` zu einem anderen Rechner, geht das Token ohne Warnung
> unverschlüsselt übers Netz.
>
> Was es für HTTPS braucht:
> [HTTP, «Encryption»](docs/architecture/interfaces/http.md#encryption).

## Zwei Verzeichnisse, die nie dasselbe sind

    ~/code/taflux/              ← DIESES Projekt. Quellcode. Hier wird gebaut.
                                  Enthält package.json, packages/, pnpm-workspace.yaml

    /pfad/zu/knowledge/         ← die WISSENSBASIS. Notizen, .taflux.yaml, inbox/
                                  Enthält KEINEN Quellcode

Dieses Archiv gehoert in das erste. Wird es in die Wissensbasis entpackt,
findet pnpm dort kein package.json und meldet:

    No projects found in "..."
    [ERR_PNPM_NO_IMPORTER_MANIFEST_FOUND]

## 1. Projekt auspacken und bauen

    mkdir -p ~/code/taflux && cd ~/code/taflux
    tar xzf ~/Downloads/taflux_complete.tgz
    pnpm install
    pnpm -r run build
    pnpm test

Alle Prüfungen, auch die mit PostgreSQL und die Browser-Tests:
[TEST.md](TEST.md).

## 2. Wissensbasis vorbereiten

Ein eigener Ordner, ausserhalb des Projekts. NICHT unter /tmp: macOS leert das
periodisch, und dort liegt sonst die Wissensbasis auf Abruf.

    mkdir -p ~/taflux-knowledge
    git init ~/taflux-knowledge
    git -C ~/taflux-knowledge commit --allow-empty -m "taflux: init"

taflux weigert sich zu starten, wenn dieser Ordner kein Git-Repository ist —
jeder Schreibvorgang endet in einem Commit, gegen ein gewoehnliches Verzeichnis
kann das nicht funktionieren.

Beim Start setzt taflux im Repository `feature.manyFiles=true`, wenn dort
kein eigener Wert steht (ADR 0060): git ist damit bei vielen Dateien
schneller. Auf macOS zusaetzlich `TAFLUX_GIT_FSMONITOR=true` setzen: dann
auch `core.fsmonitor=true`, ein Dienst von git, der sich merkt, welche
Dateien sich geaendert haben (gemessen bei 100 000 Dateien: git je
Schreibvorgang 120 statt 330 ms). Unter Linux gibt es ihn nicht.

taflux committet ohne den Index von git (ADR 0062): Es baut den Commit aus
den geaenderten Ordnern und traegt danach nur die geaenderten Dateien in den
Index ein. Das braucht bei vielen Dateien weniger Zeit als `git commit`.
Waehrend eines Commits haelt taflux die Sperrdatei `.git/index.lock`, wie
`git commit` es tut: Ein Commit von Hand genau in diesem Moment scheitert mit
«index.lock: File exists» und gelingt beim naechsten Versuch. Hat das
Repository einen Hook fuer Commits (`pre-commit`, `prepare-commit-msg`,
`commit-msg`, `post-commit`), `commit.gpgSign` oder einen eigenen Wert fuer
`commit.cleanup`, committet taflux wie bisher mit `git commit` und schreibt
den Grund einmal ins Betriebsprotokoll («commits through git's index»).
Eine solche Einstellung gilt ab dem naechsten Start; ein Hook ab dem
naechsten Commit.

Stuerzt taflux mitten in einem Commit ab (wie `git commit` in diesem Moment),
bleibt `.git/index.lock` liegen, und Schreibvorgaenge scheitern mit «index.lock:
File exists». Nichts Committetes geht verloren. Reparatur, wenn kein taflux
und kein git mehr laeuft:

    rm .git/index.lock
    git reset -q      # Index = letzter Commit; die Dateien bleiben, wie sie sind
    git status        # was hier steht, wurde nicht mehr committet

Eine solche Datei von Hand committen oder mit `git restore <datei>` verwerfen.

**Zum Ausprobieren statt einer leeren Basis: die Demo-Daten.** Im Projekt:

    pnpm demo           # baut und erzeugt ./demo neu (Git-Repo mit Historie)
    pnpm demo:clean     # loescht ./demo

Oder an einen anderen Ort: `node packages/mcp-server/dist/bin/taflux.js demo
init ~/taflux-demo --force`. Acht Notizen in vier Bundles, jede Vertrauens-
und Klassifizierungsstufe, Kanten innerhalb und ueber Dateien — und in der
Inbox eine blind geschriebene Notiz in Quarantäne (`bundles/inbox/hinweis.md`),
die man im Editor unter «Quarantäne» findet und freigeben oder bestaetigen
kann. `TAFLUX_BUNDLE_ROOT` zeigt dann auf diesen Ordner; der Operator der Demo
ist `human:demo`.

## 3. Starten

    cd ~/code/taflux
    docker compose -f compose.dev.yaml up -d --wait
    TAFLUX_BUNDLE_ROOT=~/taflux-knowledge \
    TAFLUX_GIT_AUTHOR_NAME="Dein Name" \
    TAFLUX_GIT_AUTHOR_EMAIL="du@example.com" \
    TAFLUX_PG_URL=postgres://postgres:test@127.0.0.1:55432/taflux_test \
    TAFLUX_INDEXER=inprocess \
    TAFLUX_SINGLE_PERSON_ID=reto TAFLUX_SINGLE_PERSON_NAME="Reto Brunner" \
    TAFLUX_SINGLE_PERSON_GROUPS=inhaber \
      node packages/mcp-server/dist/server.js

Die erste Zeile startet PostgreSQL für den Suchindex (siehe unten, «Wo der
Suchindex liegt»); einmal zu Beginn der Arbeit genügt.

taflux startet nur mit einer bekannten Person (ADR 0051). Hier ist es der
Modus «Einzelperson» (siehe unten): Der Agent handelt im Auftrag von Reto.
Ohne die drei Variablen `TAFLUX_SINGLE_PERSON_*` bricht der Start mit einer
Meldung ab, die nennt, was zu setzen ist.

So laeuft der Server ueber stdio, fuer einen MCP-Client, der ihn selbst
startet. Ueber HTTP mit `TAFLUX_TRANSPORT=http` und `TAFLUX_HTTP_PORT`; die
Portbelegung steht unter «Wer darf was».

Ohne lokales Ollama für die Suche zusätzlich `TAFLUX_EMBEDDER=hashing` setzen.
Mit den Qwen3-Modellen auf dem Mac (wie im Compose-Betrieb,
[`betrieb-container.md`](docs/betrieb-container.md) §2a «Modelle auf dem Mac»):

    TAFLUX_EMBEDDER=llama \
    TAFLUX_EMBED_URL=http://127.0.0.1:8081/v1/embeddings \
    TAFLUX_EMBED_DIMENSION=2560 TAFLUX_EMBED_TRUNCATABLE=true \
    TAFLUX_VECTOR_COARSE_DIMENSION=256 \
    TAFLUX_RERANKER=local TAFLUX_RERANK_URL=http://127.0.0.1:8082/v1/rerank \
    …                                   # dann der Startbefehl wie oben

### Wo der Suchindex liegt

Der Suchindex ist aus dem Wissensbaum abgeleitet und jederzeit neu baubar;
er ist nie die Quelle der Wahrheit. Er liegt immer in
PostgreSQL (mit den Erweiterungen pgvector, pg_search und pg_trgm, Abbild
`docker/postgres`), und nur der **Indexdienst** schreibt ihn
([`entwurf/cloud-endpunkt-und-verzeichnis.md`](docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md) §1.3). Bis dahin baute
jeder Prozess ohne weitere Angaben einen eigenen Index in SQLite; das gibt
es nicht mehr. Ein Server startet nur mit einer der zwei Einstellungen:

- **Indexdienst im eigenen Prozess** (ohne Compose, für den lokalen Agenten
  über stdio und zum Entwickeln): `TAFLUX_INDEXER=inprocess` und
  `TAFLUX_PG_URL` mit einem Benutzer, der die Datenbank schreiben darf.
  Der Server liest nach jedem eigenen Commit sofort ein und sieht alle
  10 Sekunden nach Commits anderer Prozesse. Nur im geschlossensten Trust
  Space: Ein Server eines filternden Trust Space (zum Beispiel `cloud`)
  startet damit nicht, weil er sonst eine Datenbank schreiben könnte, die
  die Cloud liest. Laufen Editor und lokaler Agent zugleich auf derselben
  Datenbank, lässt eine Sperre in PostgreSQL immer nur einen Durchgang zu.
- **Indexdienst im eigenen Container** (Compose, `compose.yaml`):
  `TAFLUX_INDEXER_URL`, `TAFLUX_INDEXER_TOKEN` und `TAFLUX_PG_URL` mit
  einem Benutzer, der nur lesen darf. Pflicht, sobald es einen filternden
  Trust Space gibt.

Fehlt beides, oder steht noch `TAFLUX_INDEX=sqlite` von früher in der
Umgebung, bricht der Server beim Start mit einer Meldung ab, statt still
etwas anderes zu tun. Ein Endpunkt, der nur schreibt (`TAFLUX_PROFILE=
write-only`), braucht hinter dem Indexdienst kein `TAFLUX_PG_URL`.

Für die Entwicklung startet `compose.dev.yaml` einen PostgreSQL nur an
`127.0.0.1:55432` (siehe [TEST.md](TEST.md), «PostgreSQL ist Pflicht»). Das
Postgres aus dem Compose-Betrieb ist von hier aus **nicht** erreichbar, mit
Absicht: Es hängt nur am internen Netz und hat keinen Port nach aussen.
Vorsicht mit `127.0.0.1:5432`: Läuft auf dem Rechner schon ein Postgres für
etwas anderes, landet die Verbindung dort.

**Suche mit Filter oder in Ordnern** ([ADR 0072](docs/adr/0072-narrowed-search-index-first-exact-up-to-a-limit.md)):
Ist eine Suche auf einen Teil der Abschnitte eingeschränkt (Filter im
Editor, `folders` bei `search_knowledge`), fragt die Suche nach Bedeutung
zuerst den Vektorindex. Zwei Einstellungen bestimmen, wie weit:

- `TAFLUX_VECTOR_MAX_SCAN_TUPLES` (Vorgabe 20 000): wie viele Abschnitte
  der Vektorindex höchstens liest, bis er genug Abschnitte aus der
  Einschränkung gefunden hat.
- `TAFLUX_VECTOR_EXACT_LIMIT` (Vorgabe 20 000): Findet der Index zu wenige,
  vergleicht der Server die Anfrage mit jedem Abschnitt der Einschränkung,
  solange es höchstens so viele sind. Sind es mehr, liefert er, was der
  Index gefunden hat, und der Editor fragt «Ist das Gesuchte nicht dabei?»
  mit dem Knopf «Gründlicher suchen».

Beide Werte sind Schätzungen. Höher heisst: vollständiger, aber langsamer.

### Wohin die Zeit eines Aufrufs geht

`TAFLUX_TIMING` nennt Werkzeuge, deren Aufrufe der Server mit ihren
Teilschritten ins Log schreibt, eine Zeile je Aufruf; mehrere durch Kommas
getrennt, oder `all` für alle. Ohne die Variable schreibt er nichts. Beispiel:

```
[taflux] timing set_relation 182 ms: lock 4 · authorize 2 · … · derived-files 43 · write-files 11 · commit 51
```

Jede Zahl ist die Zeit seit der vorigen Marke (ADR 0074).

Die Tests brauchen PostgreSQL und scheitern ohne: [TEST.md](TEST.md).
Sichern und Wiederherstellen im Compose-Betrieb:
[docs/betrieb-container.md §5](docs/betrieb-container.md#5-sichern-und-wiederherstellen).

## 4. Editor

Der Editor braucht ein Backend mit Akteur `human`. Die Governance-Werkzeuge
— zum Beispiel create_bundle, file_note, set_bundle_roles — sind auf dem
Agenten-Endpunkt nicht bloss abgelehnt, sondern gar nicht registriert. Zeigt
der Editor dorthin, meldet er "Tool not found", was nach kaputtem Build
aussieht statt nach falschem Port.

Eigener Server mit Akteur `human` auf Port 8848, gleiche Wissensbasis:

    TAFLUX_TRANSPORT=http TAFLUX_HTTP_PORT=8848 TAFLUX_ACTOR=human \
    TAFLUX_BUNDLE_ROOT=~/taflux-knowledge \
    TAFLUX_GIT_AUTHOR_NAME="..." TAFLUX_GIT_AUTHOR_EMAIL="..." \
    TAFLUX_PG_URL=postgres://postgres:test@127.0.0.1:55432/taflux_test \
    TAFLUX_INDEXER=inprocess \
    TAFLUX_SINGLE_PERSON_ID=reto TAFLUX_SINGLE_PERSON_NAME="Reto Brunner" \
    TAFLUX_SINGLE_PERSON_GROUPS=inhaber \
      node packages/mcp-server/dist/server.js

Laufen Editor-Backend und lokaler Agent zugleich, nehmen beide dieselbe
Datenbank (`TAFLUX_PG_URL`); eine Sperre in PostgreSQL lässt immer nur einen
Durchgang des Indexdienstes zu.

Dann den Editor starten; er spricht per Vorgabe mit 8848:

    cd packages/editor
    pnpm dev

Laeuft das Backend auf einem anderen Port, ihn mit
`TAFLUX_EDITOR_BACKEND=http://127.0.0.1:<port> pnpm dev` angeben.

Laeuft gleichzeitig der Compose-Betrieb, belegt dessen Eingang 8848–8850
schon; dann entweder ihn anhalten (`docker compose down`) oder hier andere
Ports nehmen.

## Wer darf was

    :8848  TAFLUX_ACTOR=human          -> human   76 Werkzeuge, fuer den Editor
    :8849  TAFLUX_ACTOR nicht gesetzt  -> agent   20 Werkzeuge, lokaler Agent
    :8850  TAFLUX_TRUST_SPACE=cloud    -> agent   Cloud-Agent, gefilterter Raum (§5)

Dieselbe Belegung wie im Compose-Betrieb, damit ein Client nicht
umkonfiguriert werden muss. Den Cloud-Endpunkt (:8850) gibt es nur mit dem Indexdienst im eigenen Container (Compose): Mit
`TAFLUX_INDEXER=inprocess` startet ein filternder Trust Space nicht. Der Endpunkt fuer MCP-Clients ist jeweils `/mcp`.

Der Akteur haengt am Endpunkt, nicht an einer Einstellung im Client. Ein
Klient kann sich seine Rolle nicht selbst aussuchen.

### Rollen je Bundle (mit Anmeldung, ADR 0014)

Mit Anmeldung (Dev-Login oder IdP) gilt je Bundle, was im Manifest
`.taflux.yaml` steht, und zwar am letzten Commit (ADR 0060): Ein Manifest
oder `schema/roles.md`, von Hand geaendert, gilt erst, wenn es committet
ist. Alle Rollen sind Gruppen aus dem IdP:

- `readers`: duerfen lesen.
- `maintainers`: duerfen aendern (schreiben, loeschen, umbauen, ablegen,
  importieren). Ohne `maintainers` aendert niemand etwas.
- `confirmers`: duerfen bestaetigen. Ohne eigene Liste bestaetigen die
  `maintainers`.
- `admins` in `schema/repo.md`: duerfen Bundles anlegen, Rollen setzen,
  das Vokabular verwalten, die Nachvollziehbarkeit einstellen, Index und
  abgeleitete Felder neu bauen und das Wissen zuruecksetzen. Ohne
  `admins` ist niemand admin. Ein admin liest und aendert nicht
  automatisch: Dafuer braucht er die Rollen im Bundle.

Beispiel `.taflux.yaml`:

    bundle_id: bnd_1c0004
    readers:
      - everyone
    maintainers:
      - sicherheit
    confirmers:
      - sicherheit
      - geschaeftsleitung

Was jemand nicht lesen darf, erscheint auch in keiner Uebersicht: Wer
kein admin ist, sieht in `list_bundles` (Einstellungen → «Bundles») nur
die Bundles, die er lesen darf. Ein admin sieht alle, aber bei gesperrten
ohne Zahl der Notizen und ohne Ordner. Das Protokoll der Auslieferungen
(«Delivery») sieht nur ein admin, weil es die Suchtexte aller Personen
enthaelt (ADR 0015).

Bestaetigen geht nur mit einer angemeldeten Person; ein Agent bestaetigt
nie, auch nicht im Auftrag einer Person. Ohne Anmeldung startet taflux
nicht (ADR 0051); einzige Ausnahme ist der Endpunkt «nur schreiben»
(Profil `write-only`), der nichts liest und nur in Quarantaene ablegt. Rollen
setzt ein admin im Editor unter Einstellungen → «Bundles und Rollen» oder
mit dem Werkzeug `set_bundle_roles`.

**Betriebsregel: Nur der taflux-Server hat Schreibzugriff auf das
git-Repository der Wissensbasis.** Die Rollen prueft taflux. Wer direkt
in git schreibt (push, Merge), geht an den Rollen vorbei. Darum bekommt
ausser dem Konto, unter dem taflux laeuft, niemand Schreibrechte auf das
Repository. Lesen (clone) darf, wer alle Bundles lesen darf. Der Schutz
von `main` in Forgejo und Pull Requests von aussen sind zurueckgestellt
(ADR 0019, [`further_dev/forgejo-und-pull-requests.md`](docs/further_dev/forgejo-und-pull-requests.md)); bis dahin
werden Aenderungen von aussen von Hand gemacht und danach neu indexiert.

## Eine Person allein: Modus «Einzelperson»

**Nur fuer eine Demo oder einen Test.** Im Betrieb, und sobald ein
anderer Rechner die Ports erreicht, meldet ein Identity Provider die
Personen an (siehe «Anmelden ueber einen Identity Provider (OIDC)»;
[`SECURITY.md`](SECURITY.md)).

Wer taflux nur fuer sich selbst ausprobiert, braucht keinen Identity
Provider (IdP). Der Modus «Einzelperson» (ADR 0016) nimmt die Person, die
in der Konfiguration eines Endpunkts steht, bei jeder Anfrage als
angemeldet. Nur so kann sie bestaetigen (ADR 0014). Drei
Umgebungsvariablen:

    TAFLUX_SINGLE_PERSON_ID=reto
    TAFLUX_SINGLE_PERSON_NAME="Reto Brunner"
    TAFLUX_SINGLE_PERSON_GROUPS=inhaber

Seit ADR 0051 gelten sie fuer jeden Endpunkt, auch fuer einen
Agenten-Endpunkt und fuer stdio. Dort handelt der Agent im Auftrag dieser
Person: Er liest, was sie lesen darf, aendert nur, wo sie die Rolle hat,
und bestaetigt nie.

- Die Kennung steht in jeder Bestaetigung als `human:reto`. Erlaubt sind
  Kleinbuchstaben, Ziffern, `.`, `_` und `-`.
- Die Gruppen muessen in `schema/roles.md` stehen, und die Rollen der
  Bundles muessen sie nennen (`maintainers`, `admins` in
  `schema/repo.md`). Sonderrechte gibt es keine.
- Der Server startet nicht, wenn eine Angabe fehlt oder wenn zugleich
  Dev-Login oder `TAFLUX_AUTH=oidc` gesetzt ist.
- Wer einen Port des Servers erreicht, arbeitet als diese Person, an
  einem Agenten-Port als ihr Agent. Die Ports darum nur an `127.0.0.1`
  binden.

### Ein System-User fuer den Agenten

Soll ein Agent weniger sehen als die Person, bekommt sein Endpunkt eine
eigene Person, zum Beispiel `claude-agent` mit der Gruppe `agenten`. Dafuer
braucht es keinen eigenen Code, nur andere Werte fuer denselben Modus:

    TAFLUX_TRANSPORT=http TAFLUX_HTTP_PORT=8849 TAFLUX_ACTOR=agent \
    TAFLUX_SINGLE_PERSON_ID=claude-agent \
    TAFLUX_SINGLE_PERSON_NAME="Claude Agent" \
    TAFLUX_SINGLE_PERSON_GROUPS=agenten \
    ...

Im Compose-Betrieb stehen dafuer `TAFLUX_AGENT_PERSON_ID`, `_NAME` und
`_GROUPS` in `.env`; ohne sie nehmen die Agenten-Endpunkte die Person des
Editors (`compose.yaml`, `x-agent-person`).

- Die Gruppe `agenten` muss in `schema/roles.md` stehen (`agenten: []`).
- Der Agent liest nur Bundles, deren Lesergruppen `agenten` (oder
  `everyone`) nennen, und aendert nur, wo `agenten` unter `maintainers`
  steht.
- Seine Commits nennen `claude-agent` als Autor und `Taflux-Actor: agent`.

## Anmelden mit Dev-Login (Entwicklung)

Fuer die Entwicklung gibt es einen Dev-Login: Im Editor waehlt man eine Person aus
einer Liste und arbeitet mit ihren Gruppen (ADR 0011,
[`entwurf/anmeldung.md`](docs/graveyard/entwurf/anmeldung.md)). Nie im Betrieb verwenden: Jede Person kann
sich jede andere aussuchen.

Drei Umgebungsvariablen, fuer **alle** Endpunkte gleich:

    TAFLUX_DEV_LOGIN=1
    TAFLUX_DEV_SECRET=<mindestens 32 Zeichen, z. B. openssl rand -hex 32>
    TAFLUX_DEV_PEOPLE=$PWD/docker/dev/personen.yaml

Editor-Backend mit Dev-Login:

    TAFLUX_TRANSPORT=http TAFLUX_HTTP_PORT=8848 TAFLUX_ACTOR=human \
    TAFLUX_DEV_LOGIN=1 TAFLUX_DEV_SECRET=... \
    TAFLUX_DEV_PEOPLE=$PWD/docker/dev/personen.yaml \
    TAFLUX_BUNDLE_ROOT=~/taflux-knowledge \
    TAFLUX_GIT_AUTHOR_NAME="..." TAFLUX_GIT_AUTHOR_EMAIL="..." \
      node packages/mcp-server/dist/server.js

Der Editor zeigt beim Start die Liste der Personen. Angemeldet steht die
Person unter «Konto» in den Einstellungen, dort auch «Abmelden».

Ein Agent meldet sich mit einem Token an, das `taflux dev-token` ausgibt
(gleiche drei Variablen gesetzt):

    node packages/mcp-server/dist/bin/taflux.js dev-token andrea.keller

Die App schickt es bei jeder Anfrage als `Authorization: Bearer <token>`.
Es gilt 12 Stunden.

Was dabei gilt:

- Die Gruppen kommen aus der Liste, bei jeder Anfrage neu gelesen. Eine
  Aenderung gilt sofort; wer aus der Liste entfernt wird, ist sofort
  abgemeldet.
- Die Gruppen muessen in `schema/roles.md` der Wissensbasis stehen, auch
  ohne Mitglieder (`projekt-a: []`); sonst nimmt `create_bundle` sie im
  Leserkreis nicht an.
- Das Editor-Backend nimmt nur das Cookie an, die Agenten-Endpunkte nur
  das Token. Ueber stdio gibt es keine Anmeldung; dort startet taflux mit
  `TAFLUX_DEV_LOGIN` nicht (bis ADR 0051 wurde es still uebergangen).
- `TAFLUX_DEV_LOGIN=1` zusammen mit `TAFLUX_AUTH=oidc` startet nicht.

## Anmelden ueber einen Identity Provider (OIDC)

Im Betrieb meldet man sich bei der Anmeldestelle der Organisation an, dem
Identity Provider (IdP), zum Beispiel Keycloak oder Rauthy (ADR 0011,
[`entwurf/anmeldung.md`](docs/graveyard/entwurf/anmeldung.md), Block 5). Bisher nur fuer das
Editor-Backend (`TAFLUX_ACTOR=human`); Agenten-Endpunkte starten damit
noch nicht.

Beim IdP einen Client anlegen:

- Art: vertraulich (mit Client-Secret), Ablauf «Authorization Code» mit
  PKCE.
- Rueckleitungs-Adresse: `<TAFLUX_PUBLIC_URL>/auth/callback/idp`,
  z. B. `http://localhost:8848/auth/callback/idp`.
- Die Gruppen der Person ins **ID-Token**, Feld `groups`. Bei Keycloak:
  Mapper «Group Membership», «Full group path» aus (sonst nimmt taflux
  den Schraegstrich vorne weg). Der Client muss Refresh-Tokens bekommen.

Umgebungsvariablen des Editor-Backends:

    TAFLUX_AUTH=oidc
    TAFLUX_OIDC_DISCOVERY_URL=https://idp.example/realms/x/.well-known/openid-configuration
    TAFLUX_OIDC_CLIENT_ID=taflux
    TAFLUX_OIDC_CLIENT_SECRET=...
    TAFLUX_PUBLIC_URL=http://localhost:8848
    TAFLUX_AUTH_SECRET=<mindestens 32 Zeichen, z. B. openssl rand -hex 32>
    # wo die Anmeldedaten liegen (eigene Datenbank, nicht die Suchdatenbank):
    TAFLUX_AUTH_DB_URL=postgres://taflux_auth:...@db/taflux_auth

Mit `TAFLUX_STATE_DIR` allein startet das Editor-Backend nicht mehr und sagt,
was fehlt. Im Compose legt `docker/postgres/roles.sh` die Datenbank
`taflux_auth` an, wenn `TAFLUX_PG_AUTH_PASSWORD` gesetzt ist.

Wahlweise: `TAFLUX_OIDC_SCOPES` (Vorgabe `openid profile email`),
`TAFLUX_OIDC_GROUPS_CLAIM` (Vorgabe `groups`), `TAFLUX_TRUSTED_ORIGINS`
(weitere Adressen, von denen der Editor kommt, z. B. der
Vite-Entwicklungsserver).
`TAFLUX_OIDC_GROUPS_MAX_AGE_SECONDS` (0–600, Vorgabe 600): wie alt die
Gruppen sein duerfen, bevor taflux beim IdP neu fragt. Nur kuerzer als
10 Minuten, zum Ausprobieren des Erneuerns.

Mit **Rauthy**: Die Lebensdauer des Access Tokens beim Client hoechstens
Gruppenalter + 60 s, also 600 s (Rauthy laesst das Refresh Token erst in
der letzten Minute gelten; sonst werden Personen nach 10 Minuten
abgemeldet). Details: `docker/auth/README.md`.

Was dabei gilt:

- Fehlt eine Pflichtangabe, startet taflux nicht (statt ohne Anmeldung zu
  laufen). `TAFLUX_AUTH=oidc` zusammen mit `TAFLUX_DEV_LOGIN=1` startet
  ebenfalls nicht.
- Die Anmeldedaten (Personen, Sitzungen, verschluesselte Tokens) liegen
  weder in der Wissensbasis (git) noch in einer Suchdatenbank. Die
  Tabellen legt taflux beim Start selbst an. Sichern wie die
  Suchdatenbanken.
- Die Sitzung haelt 12 Stunden. Die Gruppen sind hoechstens 10 Minuten
  alt; danach fragt taflux den IdP neu. Wer beim IdP gesperrt wird, ist
  nach spaetestens 10 Minuten abgemeldet.
- Die Gruppen muessen in `schema/roles.md` der Wissensbasis stehen (ohne
  Mitglieder), wie beim Dev-Login.
- «Abmelden» beendet die Sitzung in taflux **und beim IdP** (OIDC
  RP-Initiated Logout): Der Browser geht zur
  Abmeldeseite des IdP (`end_session_endpoint`) und von dort zurück zum
  Editor. Dafür beim Client des Editors die Rücksprungadresse
  eintragen, `<TAFLUX_PUBLIC_URL>/` (Keycloak: «Valid post logout
  redirect URIs»; Rauthy: «Post Logout Redirect URIs»). Ohne Eintrag
  zeigt der IdP einen Fehler, die Sitzung in taflux ist trotzdem beendet.
  Bietet der IdP keine Abmeldeseite, bleibt die Anmeldung dort offen;
  der nächste Klick auf «Anmelden» geht dann ohne Passwort durch.

## Wer in git und im Protokoll steht (mit Anmeldung)

Einstellbar im Editor (Einstellungen → «Nachvollziehbarkeit») oder in
`schema/repo.md`:

    git_author: pseudonym            # name | pseudonym | role
    audit_person: never              # never | changes
    audit_person_retention_months: 12

- `git_author`: Wer als Autor im Commit steht. `name`: Name und E-Mail;
  `pseudonym` (Vorgabe): die Kennung aus der Anmeldung (bei Keycloak eine
  lange Zufallsnummer); `role`: nur «taflux human» oder «taflux agent».
  Der Endpunkt (`TAFLUX_GIT_AUTHOR_*`) steht immer als Committer. Dazu
  am Ende der Commit-Nachricht `Taflux-Actor: human` oder `agent`, bei
  einem Agenten `Taflux-Client: <App>`.
- `audit_person: changes`: Jede Änderung kommt mit der Kennung der Person
  in `.taflux/audit/person/<Tag>.jsonl` (nicht in git). Ebenso jede
  Ablehnung durch die Entscheidungsstelle (ADR 0021), mit
  Werkzeug und Grund, ohne Pfad. Suchen nie. Nach
  `audit_person_retention_months` löscht taflux die Dateien.
- Jede Ablehnung durch die Entscheidungsstelle steht ausserdem, immer und
  ohne Person, in `.taflux/audit/<Tag>.jsonl` (Art `refusal`: Werkzeug,
  Grund, Pfad oder Abschnitts-ID, nie ein Text).
- Eine Bestätigung nennt immer die Person, die bestätigt hat.
- Eine Änderung gilt ab jetzt; alte Commits bleiben, wie sie sind.

Anzeigen:

    git log --format='%an <%ae> / %cn%n%(trailers)'

Am Endpunkt «nur schreiben», dem einzigen ohne Person (ADR 0051), bleibt
der Endpunkt Autor, ohne Zusatzzeilen.

## Agenten-Endpunkt mit Tokens des IdP (Block 6, Weg A)

Ein Agenten-Endpunkt prüft die Access Tokens, die eine MCP-App vom IdP
holt und mitschickt:

    TAFLUX_ACTOR=agent
    TAFLUX_AUTH=oidc
    TAFLUX_OIDC_DISCOVERY_URL=http://localhost:8180/realms/taflux/.well-known/openid-configuration
    TAFLUX_PUBLIC_URL=http://localhost:8849

Wahlweise `TAFLUX_OIDC_GROUPS_CLAIM` (Vorgabe `groups`)
und `TAFLUX_AUTH_SERVERS` (Vorgabe: der IdP selbst).

Begriffe (ADR 0012): Die **Person** gibt den Auftrag. Die **App** ist das
Programm, das sich in ihrem Namen mit taflux verbindet (Claude Desktop,
LibreChat, ein eigenes Agenten-Skript); beim IdP ist sie ein **Client**
mit eigener Kennung. Der **Dienst** ist taflux, er prüft das Token.

Was beim IdP eingestellt sein muss:

- **Die App ist als Client eingetragen**, mit ihrer
  Rückleitungs-Adresse. Keycloak nimmt Apps in der Grundeinstellung
  nicht selbst auf (ausprobiert).
- **Der Empfänger (`aud`) ist fest eingestellt**: genau
  `<TAFLUX_PUBLIC_URL>/mcp`, z. B. `http://localhost:8849/mcp`. Bei
  Keycloak ein «Audience Mapper» am Client, bei Rauthy das Feld
  `default_aud` am Client. Keycloak übernimmt die
  Angabe `resource` der App nicht; ohne diese
  Einstellung weist taflux jedes Token ab.
- **Die Gruppen stehen im Access Token**, Feld `groups`.
- **Tokens gelten kurz**, 10 Minuten (ADR 0011).

Ein IdP, der taflux nicht als Empfänger eintragen kann, geht mit diesem
Endpunkt nicht (ADR 0012). Die frühere Ausnahme
`TAFLUX_OIDC_ACCEPTED_AUDIENCES` gibt es nicht mehr; ist sie gesetzt,
startet der Endpunkt nicht.

Ohne Token antwortet der Endpunkt mit 401 und nennt den IdP
(`/.well-known/oauth-protected-resource/mcp`). Mit Dev-Login zusammen
startet er nicht.

Keycloak und Rauthy zum Ausprobieren: `docker/auth/README.md`.

## 5. Vertrauensraeume

Ein Vertrauensraum ist ein Index plus die Endpunkte, die ihn ansprechen. Er
erreicht ausschliesslich seinen eigenen Index. Was ein Raum nicht sehen darf,
existiert dort gar nicht — der Schutz ist eine Abwesenheit, keine Regel.

### Ohne Konfiguration

Nichts zu tun. Fehlt `schema/trust-spaces.md`, gibt es genau EINEN Raum, der
den ganzen Arbeitsbaum enthaelt, und es wird nie etwas ausgelassen. Wer keinen
besonderen Schutzbedarf hat, konfiguriert nichts.

### Mit Raeumen

`schema/trust-spaces.md` in der Wissensbasis, neben dem Vokabular — die Frage
"wie weit darf das Wissen dieses Hauses reisen" ist Governance und gehoert
versioniert ins Repositorium:

    ---
    type: schema
    trust_spaces:
      - name: local
        max_classification: secret
        description: Modell im Haus. Haelt den ganzen Baum.
      - name: cloud
        max_classification: internal
        disclosure: L0
    ---

    ## Vertrauensraeume

`max_classification` ist die hoechste Stufe, die der Index dieses Raums
aufnimmt. Ein Raum unterhalb von `secret` laesst zusaetzlich jeden Abschnitt
aus, dessen Klassifizierung noch **kein Mensch bestaetigt** hat (Feld
`classification_confirmed_at` in der Abschnittszeile des Headers) — die Stufe
mag niedrig sein, aber niemand hier hat geprueft, ob sie stimmt. Ebenso laesst
er jeden Abschnitt aus, dessen **aktuellen Text** kein Mensch bestaetigt hat:
Nach einer maschinellen Aenderung faellt ein Abschnitt von selbst heraus, bis
ihn wieder jemand ansieht.

### Endpunkt an Raum binden

Welchen Raum ein Endpunkt bedient, ist dagegen Betrieb und unterscheidet sich
je Prozess. Deshalb steht es neben `TAFLUX_ACTOR` in der Umgebung:

    TAFLUX_TRANSPORT=http TAFLUX_HTTP_PORT=8850 TAFLUX_TRUST_SPACE=cloud \
    TAFLUX_BUNDLE_ROOT=~/taflux-knowledge \
    TAFLUX_GIT_AUTHOR_NAME="..." TAFLUX_GIT_AUTHOR_EMAIL="..." \
    TAFLUX_SINGLE_PERSON_ID=... TAFLUX_SINGLE_PERSON_NAME=... \
    TAFLUX_SINGLE_PERSON_GROUPS=... \
      node packages/mcp-server/dist/server.js

(Die Person wie unter «Eine Person allein: Modus ‹Einzelperson›», oder mit
`TAFLUX_AUTH=oidc` die Tokens des IdP.)

Fehlt die Variable oder nennt sie einen unbekannten Raum, gilt der
**geschlossenste** Raum. Ein Tippfehler im Startskript kostet Reichweite, nie
Vertraulichkeit.

Das Editor-Backend bleibt per Definition im geschlossensten Raum: ein Mensch
darf alles sehen, was sein Bundle hergibt. Damit bleiben in der Praxis zwei bis
drei Instanzen.

`rebuild_index` baut **alle** konfigurierten Raeume, aber nur vom
geschlossensten Endpunkt aus — ein Endpunkt, dessen eigener Index schon
gefiltert ist, hat nichts, woraus er die anderen bauen koennte.

### Werkzeuge, die den Index umgehen

Die getrennten Indizes machen den geschuetzten Abschnitt unauffindbar. Sie
machen ihn nicht unlesbar: `read_note`, `read_section` und einige andere
adressieren ueber den **Pfad** und lesen den Arbeitsbaum, nicht den Index.

Diese Werkzeuge tragen in der Registry `worktree: true` und werden in einem
**gefilterten** Raum gar nicht erst angeboten. Durchsetzung durch Abwesenheit,
dasselbe Muster wie beim Index: kein Schalter, keine Regel, die buggen kann.
Ein Endpunkt in einem gefilterten Raum kommt gar nicht hoch, wenn Tabelle und
Raum sich widersprechen.

Uebrig bleibt der indexgestuetzte Pfad — `search_knowledge` —, und genau den
schuetzen die getrennten Indizes.

## 6. Endpunkt-Profile

Kein zweiter Server, sondern dieselbe Instanz unter einem Faehigkeitsprofil.
Eine Codebasis, eine Werkzeug-Registry (`src/tool-registry.ts`). Jedes Werkzeug
traegt dort, ob es **schreibt**, ob es **liest** und ob es den Arbeitsbaum
ueber den Pfad liest.

    TAFLUX_PROFILE=read-only    keine schreibenden Werkzeuge
    TAFLUX_PROFILE=write-only   keine lesenden Werkzeuge (Modus b2)
    TAFLUX_PROFILE=read-write   Vorgabe; das bisherige Verhalten

Ein Profil nimmt nur weg, nie hinzu. Ein Werkzeug, das in der Tabelle fehlt,
wird ueberhaupt nicht registriert — ein vergessenes neues Werkzeug ist damit
ein sichtbarer Fehlschlag, keine stille Erlaubnis.

Die Zusicherungen werden maschinell geprueft, beim Start **und** im Test:

    pnpm --filter @taflux/mcp-server test m4b-profiles

- Die Menge der schreibenden Werkzeuge unter dem lesenden Profil ist leer.
- Die Menge der lesenden Werkzeuge unter dem schreibenden Profil ist leer.
- Die Menge der arbeitsbaum-lesenden Werkzeuge in einem gefilterten Raum ist
  leer.

Sind Tabelle und Profil je uneins, faellt der Serverstart um — nicht ein
Review.

> **Was trotzdem stehen bleibt:** Sobald zwei Endpunkte erreichbar sind, ist die
> Sicherheitseigenschaft die des schwaecheren. Das Profil macht die Differenz
> klein, deklariert und maschinell geprueft — es beseitigt sie nicht. Der
> Betrieb eines lesenden Profils im Cloud-Raum ist eine bewusste Entscheidung.

## 7. classify

    curl -s localhost:8849/classify -d '{"text":"Kuendigungsfrist Sonderfall"}'
    {"classification":"secret","space":"local","fail_closed":false}

Gefragt wird der lokale Endpunkt (8849). Der Cloud-Endpunkt (8850) antwortet immer mit dem geschlossensten Raum und `fail_closed: true`:
Er kennt die geheimen Abschnitte nicht und ruft niemanden im geschlossenen
Bereich auf (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md, Entscheid 24).

Ein schneller, Git-freier Index-Lookup als HTTP-Endpunkt — damit derselbe
Dienst vom Agenten-Setup, von CascadeFlow und bei einem spaeteren
Plattformwechsel von einem anderen Gate identisch aufgerufen wird.

Er antwortet mit einer Stufe und einem Raumnamen, nie mit einer Kennung, einer
Trefferzahl oder einem Titel. Jeder Fehlerpfad — unlesbare Anfrage, unbekannte
Stufe, Index nicht baubar, Embedder nicht erreichbar — endet im geschlossensten
Raum.

Er ist **Ebene 1**: er fuehrt den Nutzer ins richtige Profil, bevor er zu
arbeiten beginnt, und faengt damit den versehentlichen Fall ab. Die Sicherheit
ruht allein auf Ebene 2, den getrennten Indizes. Wer `classify` als Sicherheit
verkauft, hat den Mechanismus nicht verstanden.

## 8. Wirkungstest

    pnpm --filter @taflux/mcp-server test m4b-leak

Eine Reihe von Leckversuchen, deren Erfolg ein Fehlschlag ist. Gehoert in jedes
Deployment und in einen naechtlichen Lauf, nicht nur in die Entwicklung.
