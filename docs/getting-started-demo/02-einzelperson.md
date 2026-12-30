# 02 — Eine Person allein: Betrieb ohne Identity Provider

Für wen: eine Beraterin, ein Einzelunternehmer. Eine Person, ein Mac,
kein Identity Provider (IdP). Der Modus **«Einzelperson»** (ADR 0016)
nimmt die Person aus der Konfiguration als angemeldet. So kann sie
bestätigen, was ein Agent geschrieben hat, und die Cloud bekommt nur
Bestätigtes. Die Agenten handeln in ihrem Auftrag (ADR 0051).

> **Nur für eine Demo oder einen Test.** Wer die Ports erreicht, arbeitet
> als diese Person; es meldet sich niemand an. Im Betrieb meldet ein
> Identity Provider die Personen an: [03-mini-firma-rauthy.md](03-mini-firma-rauthy.md)
> oder [04-kmu-keycloak.md](04-kmu-keycloak.md) (siehe auch
> [`SECURITY.md`](../../SECURITY.md)).

Was die Vorführung zeigt:

1. Eine **leere** Wissensbasis aufsetzen (keine Demo-Daten).
2. Vier Beispiel-Notizen importieren, einordnen, bestätigen.
3. Was ein lokaler Agent und was ein Cloud-Agent davon sieht.
4. Sichern: (a) in einen Ordner, (b) verschlüsselt nach S3.
5. Die Vorführ-Daten wieder löschen, bis zum sauberen Anfang.

Beispiel-Person: **Reto Brunner**, Kennung `reto`, Gruppe `inhaber`,
Firma «Beratung Brunner» (erfunden).

> **Stand:** Der Aufbau läuft mit Docker auf einem Mac. Noch nicht
> ausprobiert ist das Backup nach S3. Wo es hakt: bitte die Meldung
> notieren, dann wird die Anleitung berichtigt.

## Schritt 0

[00-vorbereitung.md](00-vorbereitung.md): Schritt 0, Programme, `pnpm
build`, die zwei Modelle auf dem Mac (Ports 8081 und 8082). Sie müssen
laufen, bevor die Container starten.

## 1. Umgebungsdatei anlegen

Alle Passwörter erzeugt `openssl`, nur aus Buchstaben und Ziffern. Die
Datei liegt im Projektordner und ist durch `.gitignore` geschützt
(`.env.*`).

**So sieht sie am Ende aus:** [`.env.example.einzelperson`](../../.env.example.einzelperson).
Die Passwörter in diesem Beispiel sind zufällig, aber öffentlich. Für eine
eigene Wissensbasis immer neue erzeugen, wie hier:

```bash
cd /Volumes/priv/taflux
mkdir -p daten/einzelperson/sicherung
cat > .env.einzelperson <<EOF
# Guide 02: one person alone. Created on $(date +%Y-%m-%d).
# Always with its project name and compose file
# (docs/getting-started-demo/02-einzelperson.md):
#   alias tc='docker compose -p taflux-einzel --env-file .env.einzelperson -f compose.yaml'
# Demo values only, nothing productive.
POSTGRES_SUPER_PASSWORD=$(openssl rand -hex 24)
TAFLUX_PG_CLOSED_PASSWORD=$(openssl rand -hex 24)
TAFLUX_PG_CLOUD_PASSWORD=$(openssl rand -hex 24)
TAFLUX_PG_INDEXER_PASSWORD=$(openssl rand -hex 24)
TAFLUX_INDEXER_TOKEN=$(openssl rand -hex 32)
BACKUP_CIPHER_PASS=$(openssl rand -hex 32)
RESTIC_PASSWORD=$(openssl rand -hex 32)
TAFLUX_MODEL_API_KEY=$(cat ~/models/qwen3/api-keys.txt)
TAFLUX_INBOX_TOKEN=$(openssl rand -hex 32)

TAFLUX_GIT_AUTHOR_NAME=Reto Brunner
TAFLUX_GIT_AUTHOR_EMAIL=reto@beratung-brunner.example

# Mode "single person" (ADR 0016)
TAFLUX_SINGLE_PERSON_ID=reto
TAFLUX_SINGLE_PERSON_NAME=Reto Brunner
TAFLUX_SINGLE_PERSON_GROUPS=inhaber
# The agents act on behalf of Reto. If they should see less:
# a system user of their own (section 5.1).
#TAFLUX_AGENT_PERSON_ID=claude-agent
#TAFLUX_AGENT_PERSON_NAME=Claude Agent
#TAFLUX_AGENT_PERSON_GROUPS=agenten

# Knowledge base and backup
TAFLUX_BUNDLE_DIR=./daten/einzelperson/bundle
TAFLUX_BACKUP_DIR=./daten/einzelperson/sicherung
BACKUP_TARGET=posix
BACKUP_PROFILE=sparse
EOF
grep -c '^[A-Z]' .env.einzelperson
```

Erwartet: `18` (Zeilen mit einem Wert). Die zwei Passphrasen der Sicherung jetzt in den
Passwort-Manager übertragen:

```bash
grep -E '^(BACKUP_CIPHER_PASS|RESTIC_PASSWORD)=' .env.einzelperson
```

**Mit externer Festplatte** statt `./daten/einzelperson/sicherung`: Zeile
`TAFLUX_BACKUP_DIR=/Volumes/Sicherung/taflux-einzel` (siehe
[00-vorbereitung.md](00-vorbereitung.md), «In einen Ordner»).

## 2. Leere Wissensbasis anlegen

```bash
cd /Volumes/priv/taflux
bash docs/getting-started-demo/neue-wissensbasis.sh \
  daten/einzelperson/bundle "Beratung Brunner" inhaber
```

Erwartet: «Angelegt: daten/einzelperson/bundle» und ein Commit
«taflux: leere Wissensbasis (inhaber)». Das Skript legt die vier
Schema-Dateien an: `admins: [inhaber]`, die Gruppe `inhaber`, die zwei
Vertrauensräume `local` und `cloud`, drei Typen (`policy`, `guideline`,
`concept`). Dazu den allgemeinen Eingang, das Bundle `inbox`: Dort warten
Notizen ohne Ziel. Mehr nicht: keine Notiz, kein weiteres Bundle.

## 2b. Oder: mit Demo-Material starten

Statt der leeren Wissensbasis die Demo «Ingenieurbüro», gebaut für eine
Person: rund 180 Notizen in 18 Bundles, mit Kanten, Widersprüchen,
Ausnahmen und Prüfzyklus. Alles, was in der Firmen-Demo zehn Personen
geschrieben und bestätigt haben, steht unter Reto Brunner (`reto`), jede
Gruppe ist `inhaber`, die Vier-Augen-Regel gibt es nicht. In den Texten
kommen die erfundenen Kolleginnen und Kollegen weiter vor. Das Bundle
`fachwissen` (über 1700 Wikipedia-Artikel) bleibt weg: Die Modelle
bräuchten eine Stunde, um es einzulesen.

```bash
cd /Volumes/priv/taflux
pnpm build
node packages/mcp-server/dist/bin/taflux.js demo init daten/einzelperson/bundle \
  --force --single-person-mode --exclude-bundles fachwissen
```

`--force` löscht `daten/einzelperson/bundle` zuerst. Der Bau dauert einige
Minuten. Erwartet: «Built the demo «ingenieurbuero» in …: 184 knowledge
files in 18 bundles, … commits.» und darunter die Zeilen für die
Umgebungsdatei. Sie stimmen mit Abschnitt 1 überein (`reto`, `Reto
Brunner`, `inhaber`); eine andere Person mit `--person`, `--person-name`
und `--group`, dann die ausgegebenen Zeilen in `.env.einzelperson`
übernehmen.

Danach weiter mit Abschnitt 3. In Abschnitt 4 sind die Bundles schon da:
4.1 entfällt, das Bundle für den Import (4.2) ist zum Beispiel
`grundlagen`. Die Suche in Abschnitt 5 findet dann Demo-Texte, zum
Beispiel mit `{"query":"Entrauchung Tiefgarage"}`.

## 3. Starten

Eine Abkürzung für dieses Terminal, damit die Befehle kurz bleiben:

```bash
cd /Volumes/priv/taflux
alias tc='docker compose -p taflux-einzel --env-file .env.einzelperson -f compose.yaml'
tc up --build -d
```

Der erste Bau dauert lange (10 bis 30 Minuten), weil er alle Tests
ausführt und `pg_search` kompiliert. Danach:

```bash
tc ps --format 'table {{.Service}}\t{{.Status}}\t{{.Ports}}'
curl -s http://127.0.0.1:8848/health; echo
curl -s http://127.0.0.1:8848/auth/me; echo
```

Erwartet:

- alle Dienste `Up`, nur die drei `gateway-…` mit Port
  (`127.0.0.1:8848`, `8849`, `8850`);
- `{"status":"ok"}`;
- `{"mode":"single","person":{"id":"reto","name":"Reto Brunner","groups":["inhaber"]}}`.

Startet `taflux-editor` nicht (`tc logs taflux-editor`), steht dort,
welche Angabe fehlt. Die Meldung nennt die Variable.

## 4. Vorführen im Editor

Im Browser `http://localhost:8848`. Es gibt keine Anmeldeseite: Reto ist
angemeldet. «Einstellungen» → «Konto» zeigt «Reto Brunner · Gruppen:
inhaber» und den Hinweis «Einzelperson … ohne Abmelden».

**4.1 Das Bundle anlegen.** «Einstellungen» → «Bundles» → «Das erste
Bundle anlegen».

- «Ordnername»: `wissen`
- «Lesergruppen»: **leer lassen** (heisst `everyone`)
- Gruppen, die ändern dürfen: `inhaber`
- «Anlegen»

Die Agenten-Endpunkte (8849, 8850) handeln im Auftrag von Reto
(ADR 0051): Sie lesen, was Reto lesen darf, ändern nur, wo er die Rolle
hat, und bestätigen nie. Stünde hier `inhaber`, sähen sie das Bundle
ebenso. Wer die Ports 8849 und 8850 erreicht, liest also mit, was Reto
lesen darf. Sie sind nur an `127.0.0.1` gebunden. (Bis ADR 0051 meldeten
die Agenten-Endpunkte niemanden an und lasen nur Bundles mit
`everyone`.)

**4.2 Importieren.** «Einstellungen» → «Import und Index» →
«Importieren». Im Formular, für jede der vier Dateien aus
`docs/getting-started-demo/beispiel-markdown/`:

- «Markdown-Datei»: die Datei wählen. Das Feld «Dateiname» füllt sich
  selbst (`internal/imported/…`); so lassen.
- «Gedacht für»: `wissen`
- «Typ»: leer lassen (steht im Frontmatter: `guideline`)
- «Klassifizierung» nach der Tabelle, dann «Importieren»

| Datei | «Klassifizierung» |
| --- | --- |
| `arbeitsweise.md` | `internal` |
| `offerte.md` | `internal` |
| `kunden-onboarding.md` | `internal` |
| `datensicherung.md` | `confidential` |

Jede Datei landet im Eingang von `wissen` (`wissen/inbox/…`), unbestätigt.
Der Toast nennt die Zahl der Abschnitte und den Pfad.

**4.3 Einordnen.** Auf der Startseite steht «4 Notizen im Eingang» →
«Einordnen». Bei jeder Notiz unter «Wohin?» `wissen` wählen und
einordnen. Danach:
«Der Eingang ist leer — alles ist eingeordnet.»

**4.4 Bestätigen.** Startseite → «Prüfen». Jeden Abschnitt lesen und
«Bestätigen und weiter». Erst bestätigte Abschnitte sieht die Cloud.

## 5. Was die Agenten sehen

In einem zweiten Terminal:

```bash
cd /Volumes/priv/taflux
node docs/getting-started-demo/mcp-aufruf.mjs http://127.0.0.1:8849/mcp \
  search_knowledge '{"query":"Datensicherung extern"}'
node docs/getting-started-demo/mcp-aufruf.mjs http://127.0.0.1:8850/mcp \
  search_knowledge '{"query":"Datensicherung extern"}'
```

Erwartet:

- **8849, lokaler Agent:** Treffer aus `wissen/datensicherung.md`. Er sieht
  alles.
- **8850, Cloud-Agent:** keine Treffer aus `datensicherung.md`, weil sie
  `confidential` ist und die Cloud höchstens `internal` sieht. Treffer aus
  den anderen drei Notizen erscheinen nur, wenn sie bestätigt sind.

Der Indexdienst arbeitet etwa 2 Sekunden nach jeder Änderung. Kommt beim
ersten Versuch nichts, kurz warten und wiederholen.

### 5.1 Variante: ein System-User für die Agenten

Sollen die Agenten weniger sehen als Reto, bekommen sie eine eigene
Person, zum Beispiel `claude-agent` mit der Gruppe `agenten`. Es braucht
keinen eigenen Code, nur drei Zeilen in `.env.einzelperson` (oben
auskommentiert):

```bash
TAFLUX_AGENT_PERSON_ID=claude-agent
TAFLUX_AGENT_PERSON_NAME=Claude Agent
TAFLUX_AGENT_PERSON_GROUPS=agenten
```

Dazu:

- Die Gruppe `agenten` muss in `schema/roles.md` der Wissensbasis stehen
  (`agenten: []`).
- Bei jedem Bundle, das die Agenten lesen sollen, steht `agenten` unter
  den Lesergruppen; wo sie schreiben sollen, auch unter den Gruppen, die
  ändern dürfen (im Editor: «Einstellungen» → «Bundles und Rollen»).

Danach die Agenten neu starten: `tc up -d taflux-local taflux-cloud`. Ein
Bundle mit den Lesergruppen `inhaber` sehen sie dann nicht mehr; eines
mit `everyone` weiterhin. Ihre Commits nennen `claude-agent` als Autor.

## 6. Sichern

Beim Start legt der Dienst `backup` die Sicherungen an und sichert sofort
voll. Prüfen und den Wiederherstellungs-Test:
[00-vorbereitung.md](00-vorbereitung.md), Abschnitt «Prüfen, ob gesichert
wurde» und «Wiederherstellen ausprobieren» (mit `tc` von oben). Vorher die
zwei Variablen für den Vergleich setzen:

```bash
cd /Volumes/priv/taflux
TAFLUX_BUNDLE_DIR=daten/einzelperson/bundle
TAFLUX_BACKUP_DIR=daten/einzelperson/sicherung
```

**(a) In den Ordner.** Ist mit `BACKUP_TARGET=posix` schon eingestellt.
Inhalt ansehen:

```bash
ls daten/einzelperson/sicherung
```

Erwartet: `pgbackrest` und `restic` (und `.restic-cache`).

**(b) Nach S3.** Bucket und Zugangsdaten anlegen wie in
[00-vorbereitung.md](00-vorbereitung.md), «In S3». Dann in
`.env.einzelperson` die Zeile `BACKUP_TARGET=posix` ersetzen und das Ziel
samt Zugangsdaten anfügen:

```bash
cd /Volumes/priv/taflux
sed -i '' 's/^BACKUP_TARGET=posix$/BACKUP_TARGET=s3/' .env.einzelperson
echo 'RESTIC_REPOSITORY=s3:https://s3.pub1.infomaniak.cloud/taflux-backups/taflux-einzel' >> .env.einzelperson
cat ~/.config/taflux/infomaniak-s3.env >> .env.einzelperson
tc up -d backup
tc logs backup | tail -5
```

(`sed -i ''` ist die Schreibweise von macOS.) Erwartet in den Protokollen:
«taflux-backup ready (profile: …, target: s3, repo: s3:https://…)». Der Dienst legt das
Repository in S3 an (`restic init`) und sichert sofort voll. Im S3-Bucket
gehen die Wissensbasis **und** die Datenbanksicherung, beides von restic
verschlüsselt. Die Datenbanksicherung bleibt zusätzlich im Ordner.

Vom Mac aus nachsehen, was in S3 liegt (restic auf dem Mac,
[00-vorbereitung.md](00-vorbereitung.md)):

```bash
cd /Volumes/priv/taflux
set -a; source <(grep -E '^(RESTIC_|AWS_)' .env.einzelperson); set +a
restic snapshots
```

Erwartet: Schnappschüsse mit den Pfaden `/bundle` und `/backups/pgbackrest`.

> **Noch nie gelaufen:** Infomaniak mit restic. Meldet restic einen Fehler
> zur Region, `AWS_DEFAULT_REGION=` mit dem Wert aus der Dokumentation von
> Infomaniak anfügen und `tc up -d backup` wiederholen.

## 7. Die Vorführ-Daten löschen: zurück zum sauberen Anfang

Ziel: dieselbe Lage wie nach Schritt 2. Keine Notiz, nur das Bundle `inbox`, keine
Geschichte, ein leerer Suchindex. Die Umgebungsdatei bleibt.

Warum `.git` mit muss: In der Geschichte des Repositorys stehen die
importierten Texte weiterhin. Wer nur die Dateien löscht, hat sie noch in
`git log`. Der Knopf «Zurücksetzen» im Editor («Import und Index») löscht
die Notizen mit einem Commit, die Geschichte bleibt. Für eine echte
Vorführung, die danach in Betrieb geht, darum von Hand:

```bash
cd /Volumes/priv/taflux
tc stop taflux-editor taflux-local taflux-cloud taflux-indexer backup
rm -rf daten/einzelperson/bundle
bash docs/getting-started-demo/neue-wissensbasis.sh \
  daten/einzelperson/bundle "Beratung Brunner" inhaber
tc start taflux-indexer taflux-editor taflux-local taflux-cloud backup
```

Was dabei geschieht:

- `rm -rf` löscht die Notizen, die Geschichte (`.git`) und das
  Betriebsprotokoll (`.taflux/audit`), denn alles liegt in diesem Ordner.
- Das Skript legt die leere Wissensbasis neu an, mit einer neuen
  Geschichte.
- Der Indexdienst merkt beim Start, dass er die Geschichte nicht kennt.
  Dann liest er alles neu und ersetzt den ganzen Index. Weil nichts mehr
  da ist, ist der Index danach leer.

Prüfen (der Indexdienst braucht ein paar Sekunden):

```bash
tc exec postgres psql -U postgres -d taflux_closed -tAc "SELECT count(*) FROM docs"
tc exec postgres psql -U postgres -d taflux_cloud -tAc "SELECT count(*) FROM docs"
node docs/getting-started-demo/mcp-aufruf.mjs http://127.0.0.1:8849/mcp list_bundles
```

Erwartet: zweimal `0`, und nur das Bundle `inbox`. Im Editor (Seite neu
laden) steht unter «Einstellungen» → «Bundles» ebenso nur `inbox`.

**Die Sicherungen behalten die Vorführ-Daten.** Sie sollen ja jeden Stand
zurückholen können. Wer sie auch loswerden will, bevor es in Betrieb
geht:

```bash
cd /Volumes/priv/taflux
tc down
rm -rf daten/einzelperson/sicherung
mkdir -p daten/einzelperson/sicherung
docker volume rm taflux-einzel_pgdata
tc up -d
```

Damit beginnen auch die Datenbank und die Sicherungen im Ordner neu.
In S3 den Ordner `taflux-einzel` im Bucket im Infomaniak-Manager löschen,
**bevor** `tc up -d` läuft. Sonst findet restic dort das alte Repository
(das Passwort passt ja noch) und sichert weiter hinein; die alten
Schnappschüsse mit den Vorführ-Daten blieben darin.

## 8. Anhalten

```bash
tc down
```

Die Daten bleiben in `daten/einzelperson/` und im Volume
`taflux-einzel_pgdata`. Weiter geht es mit `tc up -d` (die Abkürzung `tc`
in jedem neuen Terminal neu setzen, Abschnitt 3).

## Was im echten Betrieb anders ist

> [!CAUTION]
> **ACHTUNG: Ohne HTTPS nie im Netz freigeben.** Dieser Aufbau ist
> unverschlüsselt. Greifen andere Rechner zu, ist HTTPS Pflicht, und dafür
> ist verantwortlich, wer taflux betreibt. Was es braucht:
> [Set up HTTPS](../technical/guides/set-up-https.md) (Englisch).

- **Ein eigener Rechner oder ein kleiner Server**, der läuft, auch wenn
  der Laptop zu ist. Die Ports bleiben an `127.0.0.1`; von aussen nur über
  einen sicheren Tunnel (zum Beispiel Tailscale) oder mit HTTPS:
  [Set up HTTPS](../technical/guides/set-up-https.md) (Englisch).
  **Achtung:** HTTPS verschlüsselt nur, es fragt nicht, wer jemand ist. In
  diesem Aufbau ohne Anmeldung handelt jeder, der den Editor erreicht, als
  Reto.
- **Die Wissensbasis nicht im Projektordner**, sondern zum Beispiel unter
  `/Users/reto/taflux/wissen` (`TAFLUX_BUNDLE_DIR`). Der Projektordner ist
  Code; er wird aktualisiert und manchmal neu geholt.
- **Sicherung auf beides**: die externe Festplatte (a) für die schnelle
  Rückkehr, S3 (b) gegen Feuer und Diebstahl. Der Dienst kann je Lauf nur
  ein Ziel für restic. Wer beides will, sichert nach S3 und kopiert den
  Sicherungsordner zusätzlich auf die Festplatte (er enthält die
  Datenbanksicherung).
- **Die Passphrasen** liegen im Passwort-Manager und auf Papier, nicht nur
  in `.env.einzelperson`.
- **Der Cloud-Agent** gehört nur in Betrieb, wenn ein Modell in der Cloud
  wirklich genutzt wird. Sonst: `tc up -d --scale taflux-cloud=0
  --scale gateway-cloud=0`.
- **Wiederherstellen einmal üben**, bevor es gebraucht wird:
  [Restore a backup](../technical/guides/restore-a-backup.md) (englisch).
