# 05 — Die Szenarien der grossen Demo durchklicken

Für wen: wer taflux mit der grossen Demo «Ingenieurbüro» vorführt (Keller
Graf Ingenieure AG: zehn Personen, rund 180 Notizen, fünf Kundenprojekte
und ein Spezialprojekt). Anmeldung über Rauthy. Jedes Szenario sagt: wer
sich anmeldet, wie man die Stelle findet, was man klickt, was man sieht,
und welcher Test dasselbe auf dem Server prüft.

**Wie weit geprüft:** Was der Server bei jedem Schritt antwortet, prüfen
die Tests in `packages/mcp-server/test/demo/large.demo.ts` (sie laufen
mit `pnpm --filter @taflux/mcp-server test:demo`). Die Abschnitte 1–10
sind im Editor durchgespielt; bei jedem steht, wann. Wo du
nicht weiterkommst: Schritt und was du siehst notieren.

Die Szenarien verändern die Demo (Auflösen, Bestätigen, Ablegen). Wer sie
nochmals zeigen will, legt die Demo neu an (Abschnitt 1).

## 1. Die Demo anlegen

Mit Docker, Rauthy und den Suchmodellen. Für die Entwicklung ohne Docker,
mit allen Varianten der Anmeldung: [`docker/auth/README.md`](../../docker/auth/README.md),
Abschnitt «Vorführung «Ingenieurbüro» (Block 7)».

**1.1 Vorbereiten** nach [00-vorbereitung.md](00-vorbereitung.md); die
Suchmodelle laufen. Dann bauen und die Umgebungsdatei anlegen:

```bash
cd /Volumes/priv/taflux
pnpm build
bash docs/getting-started-demo/umgebung-team.sh
```

Erwartet: «ANGELEGT: .env.team mit 29 Werten».

**1.2 Rauthy starten.** Die Abkürzung `tc` gilt nur in diesem Terminal:

```bash
alias tc='docker compose -p taflux-team --env-file .env.team -f compose.yaml -f docker/compose/compose.idp.yaml -f docker/compose/compose.rauthy.yaml'
tc up -d rauthy
```

**1.3 Rauthy füllen und die Demo bauen.** Das Füllskript legt die zehn
Personen und ihre Gruppen an oder passt sie an. Der Bau dauert etwa acht
Minuten. Das Bundle `fachwissen` (über 1700 Wikipedia-Artikel) bleibt weg.

```bash
RAUTHY_URL=http://localhost:8080/auth/v1 \
RAUTHY_API_KEY="taflux_demo\$$(grep '^RAUTHY_API_KEY_SECRET=' .env.team | cut -d= -f2)" \
  node docker/auth/rauthy/fill-demo.mjs --ids daten/team/demo-ids.yaml > daten/team/rauthy.txt
SECRET=$(awk '/^taflux-editor: /{print $2}' daten/team/rauthy.txt)
sed -i '' "s/^TAFLUX_OIDC_CLIENT_SECRET=.*/TAFLUX_OIDC_CLIENT_SECRET=$SECRET/" .env.team
rm daten/team/rauthy.txt
echo "Länge Geheimnis: ${#SECRET}"
node packages/mcp-server/dist/bin/taflux.js demo init daten/team/bundle \
  --ids daten/team/demo-ids.yaml --exclude-bundles fachwissen
```

Erwartet: «Länge Geheimnis: 64» und am Ende «Built the demo
«ingenieurbuero» …» mit der Zahl der Notizen.

**1.4 taflux starten:**

```bash
tc up --build -d
for p in 8848 8849 8850; do curl -s "http://127.0.0.1:$p/health"; echo " $p"; done
```

Erwartet: dreimal `{"status":"ok"}`. Das Einlesen dauert einige Minuten.
Danach in Chrome <http://localhost:8848> öffnen.

**Nochmals von vorn:** `tc down -v` löscht Datenbanken und Rauthy. Danach
`daten/team/` und `.env.team` löschen und bei 1.1 beginnen.

**Treffer im Suchpanel.** Das Suchpanel zeigt Abschnitte, nicht Notizen:
zuerst der Titel des Abschnitts, grau dahinter der Name der Notiz und ihr
Pfad. Ein Klick (oder Enter auf dem hervorgehobenen Treffer) öffnet die
Notiz bei diesem Abschnitt.

**Anmelden und wechseln.** Anmelden mit der E-Mail
`<vorname>.<nachname>@ingenieurbuero.test` und dem Passwort
`Test-1234!!!!!`. Wechseln: oben „Einstellungen“ › „Profil“ › „Abmelden“,
dann als die nächste Person anmelden.

| Person | Gruppen | Rolle in den Szenarien |
| --- | --- | --- |
| Andrea Keller | Geschäftsleitung, Team Sonnenhalde | bestätigt in Brandschutz und Arbeitssicherheit, löst Szenario 11 auf |
| Martin Graf | Geschäftsleitung | sieht kein Projekt |
| Thomas Wyss | Sicherheit, Teams Bahnhofplatz Ost, Holzbau, Rietli | Brandschutz-Fachmann, löst Szenarien 10 und 11 (Rietli) auf |
| Lukas Meier | Teams Rietli, Bahnhofplatz West | sieht, dass er nicht auflösen darf |
| Sandra Huber | Teams Sonnenhalde, Rietli | zwei Planstandards |
| Reto Brunner | Teams Bahnhofplatz West, Ost, Shed | sieht drei Projekte |
| Petra Schmid | Administration | Eingang, Liste «Widersprüche» |

## 2. Wer sieht was (Szenarien 1–3)

In der Ergebnisliste steht nicht, aus welchem Bundle ein Treffer kommt.
Darum zeigt man es so:

**A — der Abschnitt „Ordner“ im Suchpanel.** Als Reto Brunner: „Alle
Notizen“, ins leere Suchfeld klicken. Im Suchpanel steht „Ordner“: unter
`projekte` nur seine drei Projekte (Bahnhofplatz West, Bahnhofplatz Ost,
Shed Frauenfeld), dazu das Spezialprojekt Holzbau-Brandschutz, das alle
lesen. Dann als Martin Graf dasselbe: unter `projekte` nur Holzbau-
Brandschutz.

**B — der Filter auf den Ordner.** Als Sandra Huber „Alle Notizen“
wählen und «Sonnenhalde» eintippen. Unter „Filter“ schlägt das Suchpanel
`ordner:projekte/sonnenhalde` vor; anklicken, dann Enter: Die Liste zeigt
nur Notizen aus `projekte/sonnenhalde`. Als Reto Brunner dasselbe: Der
Vorschlag `ordner:projekte/sonnenhalde` fehlt, den Ordner gibt es für ihn
nicht.

Die Suche nach «Sonnenhalde» allein findet Abschnitte, in deren **Text**
das Wort steht, vor allem im Holzbau-Brandschutz, den alle lesen. Namen
von Bundles und Dateien sind nicht im Suchindex; so entschieden.
Geprüft im Editor.

Server geprüft: «1 – Reto Brunner finds Brandschutz and his three
projects…», «2 – Martin Graf…», «3 – Claudia Baumann…».

## 3. Widerspruch blockiert das Bestätigen (Szenario 10)

**Finden.** Als Thomas Wyss: „Alle Notizen“, «Brandabschnitte Holzbau»
eintippen, im Suchpanel den Treffer «Grösse der Brandabschnitte im
Holzbau» anklicken (grau dahinter die Notiz «Brandabschnitte im
Holzbau»).
Der Abschnitt «Grösse der Brandabschnitte im Holzbau» trägt das rote
Warnzeichen; darunter steht «widerspricht „Grösse der Brandabschnitte“».

**Sehen.** Oben in der Zeile „Wartet auf Prüfung“: «„Grösse der
Brandabschnitte im Holzbau“ lässt sich erst nach dem Auflösen eines
Widerspruchs bestätigen; was dafür nötig ist, steht beim Abschnitt.»
Dieser Satz bleibt auch nach „Verstanden“. Beim Abschnitt der Kasten
„Offener Widerspruch:“: welchem Abschnitt er widerspricht und was zu tun
ist. Statt „Bestätigen“ steht der Knopf „Auflösen…“.

**Auflösen.** „Auflösen…“ › «„Grösse der Brandabschnitte im Holzbau“
gilt, „Grösse der Brandabschnitte“ wird abgelöst» › „Auflösen“. Danach
ist das Warnzeichen weg, und „Bestätigen“ erscheint.

**Zum Vergleich:** Als Nina Frei (nur Team Holzbau) dieselbe Notiz
öffnen: Der Kasten beim Abschnitt sagt, dass ihr in `brandschutz`
„ändern“ und „bestätigen“ fehlen, und wer beide Rollen hat: in
`projekte/holzbau-brandschutz` die Gruppe `team-holzbau`, in
`brandschutz` die Gruppe `sicherheit`. Auflösen kann also, wer in beiden
Gruppen ist (Thomas Wyss). „Auflösen…“ ist ausgegraut, der Tooltip sagt
dasselbe. Geprüft im Editor (ohne den Satz zu den
Gruppen, der danach dazukam).

Geprüft im Editor.

Server geprüft: «10 – the new rule of the special project contradicts
Brandschutz…» und «10 – Nina Frei may not…; Thomas Wyss supersedes…».

## 4. Verdeckter Widerspruch (Szenario 11, erster Fall)

**Verdeckt.** Als Thomas Wyss: „Alle Notizen“, «allein Baustelle»
eintippen, den Treffer «Nie allein auf eine Baustelle» anklicken (grau
dahinter die Notiz «Allein auf Baustellen»). Beim Abschnitt «Nie
allein auf eine Baustelle» steht: offener Widerspruch mit einem
Abschnitt, den du nicht lesen darfst; die Administration weiss, wer ihn
auflösen kann. Kein Titel, kein Bundle der Gegenseite.

**Aufgedeckt.** Als Andrea Keller denselben Treffer öffnen. Beim
Abschnitt der Kasten „Offener Widerspruch:“: Dieser Abschnitt
widerspricht „Kontrollgänge auch allein“ (geschaeftsleitung);
Auflösen: unten auf „Auflösen…“. Oben steht nur der kurze Satz, dass
«Nie allein auf eine Baustelle» erst nach dem Auflösen bestätigt werden
kann, keine Anleitung «Lesen, dann „Bestätigen“».

**Auflösen.** „Auflösen…“ › «„Kontrollgänge auch allein“ ist eine
Ausnahme zu „Nie allein auf eine Baustelle“ und hat Vorrang, wo sie
gilt» › als Notiz zum Beispiel «Kontrollgänge der Bauleitung allein, mit
Telefonmeldung» › „Auflösen“. Danach „Bestätigen“.

Geprüft im Editor.

Server geprüft: «11 – the decision of the management blocks the rule of
Arbeitssicherheit, hidden from Thomas Wyss» und «11 – Thomas Wyss may
not…; Andrea Keller resolves as an exception…». Andrea Keller darf das,
weil die Geschäftsleitung auch in Arbeitssicherheit
ändern darf ([`entwurf/demo-ausbau.md`](../graveyard/entwurf/demo-ausbau.md#tfx-b86f4b1)).

## 5. Lokal gegen übergreifend (Szenario 11, zweiter Fall)

**Wer nicht darf.** Als Lukas Meier: „Alle Notizen“, «Fluchtweglänge»
eintippen, den Treffer «Fluchtweglänge im 2. UG» anklicken (grau dahinter
die Notiz «Fluchtwege im 2. Untergeschoss»). Der Abschnitt
«Fluchtweglänge im 2. UG» widerspricht «Länge der Fluchtwege» in
`brandschutz`. Oben steht der kurze Satz zu diesem Abschnitt und, weil
auch «Ausgänge der Sporthalle» wartet, die Anleitung für diesen. Beim
Abschnitt der Kasten „Offener Widerspruch:“: ihm fehlen in `brandschutz`
„ändern“ und „bestätigen“; beide Rollen haben in `projekte/rietli` die
Gruppe `team-rietli`, in `brandschutz` die Gruppe `sicherheit`.
„Auflösen…“ ist ausgegraut, der Tooltip sagt dasselbe.

**Wer darf.** Als Thomas Wyss dieselbe Notiz: „Auflösen…“ › «„Fluchtweglänge
im 2. UG“ ist eine Ausnahme zu „Länge der Fluchtwege“ und hat Vorrang, wo
sie gilt» › „Auflösen“. Danach kann Lukas Meier den Abschnitt bestätigen.
Unter «Fluchtweglänge im 2. UG» steht nun «ausnahme von „Länge der
Fluchtwege“», unter «Länge der Fluchtwege» umgekehrt «gilt mit Ausnahme
von „Fluchtweglänge im 2. UG“».

Geprüft im Editor.

Server geprüft: «11 – Rietli (local) against Brandschutz (shared) still
blocks» und «11 – Lukas Meier may not…; Thomas Wyss resolves Rietli as an
exception; Lukas Meier can confirm».

## 6. Zwei Projekte, zwei Regeln (Szenario 12)

Als Sandra Huber: die Notiz «Planstandard Sonnenhalde» öffnen. Beim
Abschnitt «Massstab und Planformat» steht «anders geregelt in» mit dem
Planstandard Rietli: kein Widerspruch, beide gelten, jede in ihrem
Projekt. Wer einen Widerspruch zwischen den zwei Projekten setzen will,
wird abgewiesen.

Geprüft im Editor.

Server geprüft: «12 – a new contradiction between two local projects is
refused», «12 – the older contradiction of the plan standards is resolved
as «both hold»».

## 7. Ablösen statt löschen (Szenario 13)

Die alte Ausgabe findet man über die neue: als beliebige Person «BS-1
2024» eintippen, den Treffer «Rauch- und Wärmeabzug» (grau dahinter
«Brandschutznorm BS-1, Ausgabe 2024») anklicken. Unter dem Titel steht
«ersetzt „Rauch- und Wärmeabzug nach der alten Ausgabe“»; ein Klick
auf den Titel öffnet die alte Fassung. Ihr Titel ist grau, daneben das
Etikett «Abgelöst durch Rauch- und Wärmeabzug» (ein Klick führt
zurück), und unter dem Titel «abgelöst durch „Rauch- und Wärmeabzug“». Die Suche nach „Ausgabe 2015“ findet
sie ebenfalls, aber erst weiter unten, nach Abschnitten der Ausgabe 2024.

Geprüft im Editor; das Etikett und «abgelöst durch» kamen
danach dazu (vorher stand «← ersetzt», was sich falsch herum las). Jede
Kante heisst an ihrem Ziel so, wie das Vokabular es unter `reverse`
festlegt ([ADR 0044](../adr/0044-jede-relation-hat-eine-gegenrichtung.md)).

Server geprüft: «13 – the 2015 summary is replaced by the 2024 one».

## 8. Prüfzyklus (Szenario 14)

Als Andrea Keller: „Zur Prüfung“. Die Liste zeigt überfällige und noch
nie bestätigte Abschnitte.

Geprüft im Editor.

Server geprüft: «14 – the review cycle opened overdue sections».

## 9. Vier Augen (Szenario 15)

Als Thomas Wyss: die Notiz «Sprinkleranlagen», Abschnitt «Wartung»,
„Bestätigen“: abgelehnt, weil er den Abschnitt zuletzt geändert hat. Dann
als Andrea Keller derselbe Abschnitt: „Bestätigen“ gelingt.

Geprüft im Editor.

Server geprüft: «15 – Thomas Wyss cannot confirm his own text in
Brandschutz; Andrea Keller can».

## 10. Eingang und Quarantäne (Szenario 16)

Als Petra Schmid, auf der Startseite (Logo „taflux.“ oben links):

- **Eingang:** «2 Notizen im Eingang» › „Einordnen“. Das Fenster
  „Eingang einordnen“ zeigt die erste Notiz, «Büroversammlung vom
  13. November 2026», und schlägt `administration` vor; je Bundle steht,
  wer die Notiz danach lesen darf. Bundle wählen und ablegen. Öffnet man
  die Notiz stattdessen über die Suche, sagt der Editor heute nicht, dass
  sie im Eingang liegt (nur der Pfad `administration/inbox/…`).
- **Quarantäne:** «1 Quarantäne» › „Freigeben“. Dort liegt «Rissbildung
  im Treppenhaus», blind geschrieben von `demo-blindwriter`, «in keinem
  Index». Über den Knopf „Quarantäne“ oben erscheint die Liste erst nach
  „Jetzt suchen“.

Geprüft im Editor.

Server geprüft: «16 – one note waits in the inbox of Administration, one
in the general inbox».

## 11. Suche nach Bedeutung (Szenario 9)

Als Sandra Huber „Urlaub“ suchen:
die Ferienplanung von Sonnenhalde steht oben, obwohl das Wort nirgends
vorkommt.

Kein Test mit den Modellen in der normalen Testreihe; die Prüf-Suchen
laufen getrennt (`pnpm --filter @taflux/mcp-server test:search-quality`).

## 12. Vertraulich bleibt im Haus (Szenario 17)

Zwei Agenten stellen für dieselbe Person dieselbe Frage. Der eine läuft mit
einem Modell auf diesem Rechner und fragt `taflux-local`, der andere mit
einem Cloud-Modell und fragt `taflux-cloud`. Hier sind es Open WebUI mit
Qwen aus Ollama und Claude Desktop. Andere Programme gehen genauso:
[Connect an agent app safely](../technical/guides/connect-an-agent-app.md)
(Englisch).

**12.1 Die Zugänge eintragen.** Jedes Programm bekommt genau einen
Endpunkt, nie beide:

```bash
node --env-file=.env.team docker/auth/rauthy/add-agent.mjs taflux-openwebui \
  "http://localhost:3000/oauth/clients/mcp:taflux/callback" local
node --env-file=.env.team docker/auth/rauthy/add-agent.mjs claude-desktop \
  "http://localhost:9696/oauth/callback" cloud
```

Die letzte Zeile jedes Aufrufs ist das Geheimnis des Programms. Ein
weiterer Aufruf zeigt es wieder.

**12.2 Open WebUI mit Qwen.** In einem eigenen Terminal, das offen bleibt
([uv](https://docs.astral.sh/uv/) muss installiert sein):

```bash
mkdir -p ~/open-webui-demo && cd ~/open-webui-demo
CORS_ALLOW_ORIGIN=http://localhost:3000 WEBUI_URL=http://localhost:3000 \
OLLAMA_BASE_URL=http://localhost:11434 DATA_DIR="$PWD/data" \
ENABLE_TITLE_GENERATION=false ENABLE_TAGS_GENERATION=false ENABLE_FOLLOW_UP_GENERATION=false \
  uvx --python 3.11 open-webui@0.14.3 serve --host 127.0.0.1 --port 3000
```

Die drei `ENABLE_…` gelten nur beim allerersten Start. Ohne sie lässt Open
WebUI das Modell nach jeder Antwort auch Titel und Schlagworte schreiben;
das hat Qwen blockiert.

In Chrome <http://localhost:3000> öffnen und ein Konto anlegen. Unter
„Settings“ › „Integrations“ neben „Connectors“ auf „+“:

| Feld | Wert |
| --- | --- |
| Auth | `OAuth 2.1 (Static)` |
| Name und Connection ID | `taflux` |
| URL | `http://localhost:8849/mcp` |
| Client ID und Secret | `taflux-openwebui` und sein Geheimnis |
| OAuth Server URL | leer |
| Advanced › OAuth Scopes | `openid email profile groups` |

„Register Client“, dann „Save“. Im neuen Chat unter „+“ › „Tools“
`taflux` einschalten und sich als **Martin Graf** anmelden.

**12.3 Claude Desktop.** In
`~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "taflux-demo": {
      "command": "<Ordner von node>/npx",
      "args": [
        "-y", "mcp-remote@0.21.4", "http://localhost:8850/mcp", "9696",
        "--static-oauth-client-info",
        "{\"client_id\":\"claude-desktop\",\"client_secret\":\"${TAFLUX_CLAUDE_SECRET}\"}",
        "--static-oauth-client-metadata",
        "{\"scope\":\"openid email profile groups\"}"
      ],
      "env": {
        "PATH": "<Ordner von node>:/usr/bin:/bin",
        "TAFLUX_CLAUDE_SECRET": "<Geheimnis von claude-desktop>"
      }
    }
  }
}
```

Den Ordner von node zeigt `dirname "$(which node)"`. Claude mit Cmd+Q
beenden und neu starten, im Browser ebenfalls als Martin Graf anmelden. Wer
bei Rauthy noch angemeldet ist, sieht keine Anmeldeseite; wer es ist, steht
unter <http://rauthy.localhost:8080/auth/v1/account>.

**12.4 Vergleichen.** In beiden Programmen ein neuer Chat:

> Suche in taflux: Wer ist für die Nachfolge in der Geschäftsleitung im
> Gespräch?

- **Qwen** nennt Fabian Roth und Lukas Meier. Ein Klick auf die Quelle
  öffnet den Abschnitt im Editor, ohne erneute Anmeldung: Rauthy kennt
  Martin schon.
- **Claude** findet nichts zur Nachfolge und sagt, dass wegen
  Vertraulichkeit etwas fehlen kann.

Durchgespielt am 1. Januar 2027.

**Mit einer anderen Person zeigen.** Im Editor abmelden. Die Agenten
verlieren ihren Zugang spätestens nach 10 Minuten: Ein ausgestelltes Token
gilt bis zu seinem Ablauf, danach gibt Rauthy kein neues mehr heraus. Wer
nicht warten will, meldet die Programme selbst ab und dann mit der anderen
Person wieder an. Das Abmelden im Editor kommt immer zuerst: Solange der
Browser bei Rauthy angemeldet ist, bekommt ein Programm ohne Anmeldeseite
sofort ein neues Token für dieselbe Person.

- **Open WebUI:** „+“ › „Tools“, das Symbol mit der Kette neben `taflux`.
  Die Seite neu laden, dann `taflux` wieder einschalten.
- **Claude Desktop:** mit Cmd+Q beenden, `pkill -f mcp-remote; rm -rf ~/.mcp-auth`,
  neu starten. Ein Neustart allein genügt nicht. Der Befehl löscht die
  Anmeldungen aller Programme, die `mcp-remote` benutzen.

| Wenn … | dann |
| --- | --- |
| Open WebUI meldet «Failed to connect to MCP server» | Die Anmeldung ist abgelaufen: Seite neu laden, `taflux` aus- und wieder einschalten. |
| Qwen antwortet nicht mehr | `ollama stop <Modell>`, Open WebUI neu starten |
| Claude hängt bei jeder Frage an taflux | Claude beenden, `pkill -f mcp-remote`, neu starten: Eine alte Verbindung hält die Anmeldung besetzt. |

## 13. Noch nicht beschrieben

Szenarien 5 (Agent), 7 (Petra Schmid und die Offerten) und 18 (was hat der
Agent bekommen): siehe
[`entwurf/demo-ausbau.md`](../graveyard/entwurf/demo-ausbau.md#tfx-32cb2c1) und die
Tests «5 – …» und «7 – …» in `large.demo.ts`.

**Die Liste «Widersprüche»** (für die Administration): Als Petra Schmid,
„Einstellungen“ › „Bundles“, dort der Knopf „?“ neben „Zurücksetzen“
(`packages/editor/src/panels/BundleActions.tsx`); darunter steht
„Widersprüche“. Vor dem Auflösen der Szenarien 10 und
11 stehen dort drei Paare, nach dem Auflösen keines. Server geprüft:
«afterwards no contradiction is open, and the admin's list is empty».
