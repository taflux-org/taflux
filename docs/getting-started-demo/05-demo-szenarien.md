# 05 — Die Szenarien der grossen Demo durchklicken

Für wen: wer taflux mit der grossen Demo «Ingenieurbüro» vorführt (Keller
Graf Ingenieure AG: zehn Personen, rund 180 Notizen, fünf Kundenprojekte
und ein Spezialprojekt). Anmeldung über Rauthy. Jedes Szenario sagt: wer
sich anmeldet, wie man die Stelle findet, was man klickt, was man sieht,
und welcher Test dasselbe auf dem Server prüft.

**Wie weit geprüft:** Was der Server bei jedem Schritt antwortet, prüfen
die Tests in `packages/mcp-server/test/demo/gross.demo.ts` (sie laufen
mit `pnpm --filter @taflux/mcp-server test:demo`). Die Abschnitte 1–10
sind im Editor durchgespielt (2026-11-25); bei jedem steht, wann. Wo du
nicht weiterkommst: Schritt und was du siehst notieren.

Die Szenarien verändern die Demo (Auflösen, Bestätigen, Ablegen). Wer sie
nochmals zeigen will, legt die Demo neu an (Abschnitt 1).

## 1. Die Demo neu anlegen

Ausführlich, mit allen Varianten der Anmeldung:
[`docker/auth/README.md`](../../docker/auth/README.md), Abschnitt
«Vorführung «Ingenieurbüro» (Block 7)». Hier der Weg mit Rauthy, alle
Befehle im Ordner taflux.

**1.1 Bauen und Datenbank.** Zuerst einen Demo-Server beenden, der noch
von einem früheren Mal läuft: Er hält die Datenbank `taflux_demo` offen,
und das Löschen unten scheitert dann mit «is being accessed by other
users». Zeigt der erste Befehl einen `node`-Prozess, im Terminal des
Servers Ctrl+C, oder `kill <PID>`. Terminal 1:

```bash
cd /Volumes/priv/taflux
lsof -nP -iTCP:8858 -sTCP:LISTEN
pnpm build
docker compose -f compose.dev.yaml up -d --wait
docker exec taflux-pg-test dropdb -U postgres --if-exists --force taflux_demo
docker exec taflux-pg-test createdb -U postgres taflux_demo
docker exec taflux-pg-test psql -U postgres -d taflux_demo \
  -c 'CREATE EXTENSION IF NOT EXISTS vector' \
  -c 'CREATE EXTENSION IF NOT EXISTS pg_search' \
  -c 'CREATE EXTENSION IF NOT EXISTS pg_trgm'
docker exec taflux-pg-test createdb -U postgres taflux_auth_dev
```

Die letzte Zeile meldet beim zweiten Mal «already exists»; das ist in
Ordnung.

**1.2 Rauthy starten** wie in `docker/auth/README.md`, Abschnitt «Rauthy».

**1.3 Rauthy füllen und die Demo bauen.** Das Füllskript legt die zehn
Personen und ihre Gruppen an oder passt sie an (Passwort aller Personen:
`Test-1234!!!!!`). Nach einer Änderung der Gruppen, wie am 2026-11-25
(Thomas Wyss neu auch im Team Rietli), muss es nochmals laufen. Der Bau
der Demo dauert einige Minuten und überschreibt `demo-gross/`.

```bash
mkdir -p $HOME/.taflux-state-rauthy
EDITOR_SECRET=$(NODE_TLS_REJECT_UNAUTHORIZED=0 node docker/auth/rauthy/fill-demo.mjs \
  --ids $HOME/.taflux-state-rauthy/demo-ids.yaml | awk '/^taflux-editor: /{print $2}')
echo "Laenge Geheimnis: ${#EDITOR_SECRET}"
node packages/mcp-server/dist/bin/taflux.js demo init demo-gross --force \
  --ids $HOME/.taflux-state-rauthy/demo-ids.yaml
```

Erwartet: «Laenge Geheimnis» über 0; am Ende des Baus die Zahl der
Commits.

**1.4 Server starten**, im selben Terminal (damit `EDITOR_SECRET` gesetzt
ist):

```bash
NODE_TLS_REJECT_UNAUTHORIZED=0 \
TAFLUX_TRANSPORT=http TAFLUX_HTTP_PORT=8858 TAFLUX_ACTOR=human \
TAFLUX_BUNDLE_ROOT=$PWD/demo-gross \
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
```

`TAFLUX_EMBEDDER=hashing` sucht nur nach Wörtern. Für Szenario 9 (Suche
nach Bedeutung) stattdessen die Zeilen mit den Modellen aus `INSTALL.md`,
Abschnitt «3. Starten».

**1.5 Editor starten**, Terminal 2. Der Editor muss auf Port **5173**
laufen: Rauthy leitet nach der Anmeldung fest dorthin zurück
(`TAFLUX_PUBLIC_URL` oben). Läuft dort noch ein Editor von früher, weicht
der neue auf 5174 oder 5175 aus, und die Anmeldung kommt nicht zurück.
Darum zuerst alte Editoren beenden (die letzte Zeile darf nichts mehr
zeigen, sonst `kill -9`):

```bash
kill $(lsof -t -iTCP:5173 -iTCP:5174 -iTCP:5175 -sTCP:LISTEN) 2>/dev/null
lsof -nP -iTCP:5173 -iTCP:5174 -iTCP:5175 -sTCP:LISTEN
cd /Volumes/priv/taflux/packages/editor
TAFLUX_EDITOR_BACKEND=http://127.0.0.1:8858 pnpm dev
```

Erwartet: «Local: http://localhost:5173/». Dann <http://localhost:5173>
öffnen.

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
von Bundles und Dateien sind nicht im Suchindex; so entschieden
(Nutzer, 2026-11-25). Geprüft im Editor am 2026-11-25.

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
dasselbe. Geprüft im Editor am 2026-11-25 (ohne den Satz zu den
Gruppen, der danach dazukam).

Geprüft im Editor am 2026-11-25.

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

Geprüft im Editor am 2026-11-25.

Server geprüft: «11 – the decision of the management blocks the rule of
Arbeitssicherheit, hidden from Thomas Wyss» und «11 – Thomas Wyss may
not…; Andrea Keller resolves as an exception…». Andrea Keller darf das,
weil die Geschäftsleitung seit 2026-11-25 auch in Arbeitssicherheit
ändern darf ([`entwurf/demo-ausbau.md`](../entwurf/demo-ausbau.md#tfx-b86f4b1)).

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

Geprüft im Editor am 2026-11-25.

Server geprüft: «11 – Rietli (local) against Brandschutz (shared) still
blocks» und «11 – Lukas Meier may not…; Thomas Wyss resolves Rietli as an
exception; Lukas Meier can confirm».

## 6. Zwei Projekte, zwei Regeln (Szenario 12)

Als Sandra Huber: die Notiz «Planstandard Sonnenhalde» öffnen. Beim
Abschnitt «Massstab und Planformat» steht «anders geregelt in» mit dem
Planstandard Rietli: kein Widerspruch, beide gelten, jede in ihrem
Projekt. Wer einen Widerspruch zwischen den zwei Projekten setzen will,
wird abgewiesen.

Geprüft im Editor am 2026-11-25.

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

Geprüft im Editor am 2026-11-25; das Etikett und «abgelöst durch» kamen
danach dazu (vorher stand «← ersetzt», was sich falsch herum las). Jede
Kante heisst an ihrem Ziel so, wie das Vokabular es unter `reverse`
festlegt ([ADR 0044](../adr/0044-jede-relation-hat-eine-gegenrichtung.md)).

Server geprüft: «13 – the 2015 summary is replaced by the 2024 one».

## 8. Prüfzyklus (Szenario 14)

Als Andrea Keller: „Zur Prüfung“. Die Liste zeigt überfällige und noch
nie bestätigte Abschnitte.

Geprüft im Editor am 2026-11-25.

Server geprüft: «14 – the review cycle opened overdue sections».

## 9. Vier Augen (Szenario 15)

Als Thomas Wyss: die Notiz «Sprinkleranlagen», Abschnitt «Wartung»,
„Bestätigen“: abgelehnt, weil er den Abschnitt zuletzt geändert hat. Dann
als Andrea Keller derselbe Abschnitt: „Bestätigen“ gelingt.

Geprüft im Editor am 2026-11-25.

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

Geprüft im Editor am 2026-11-25.

Server geprüft: «16 – one note waits in the inbox of Administration, one
in the general inbox».

## 11. Suche nach Bedeutung (Szenario 9)

Nur mit den Modellen (Abschnitt 1.4). Als Sandra Huber „Urlaub“ suchen:
die Ferienplanung von Sonnenhalde steht oben, obwohl das Wort nirgends
vorkommt.

Kein Test mit den Modellen in der normalen Testreihe; geplant sind
Prüf-Suchen (`docs/uebergabe/todo.md`, Abschnitt Y).

## 12. Noch nicht beschrieben

Szenarien 5 (Agent), 7 (Petra Schmid und die Offerten), 17 (Vertraulich
bleibt im Haus) und 18 (was hat der Agent bekommen): siehe
[`entwurf/demo-ausbau.md`](../entwurf/demo-ausbau.md#tfx-32cb2c1) und die
Tests «5 – …» und «7 – …» in `gross.demo.ts`.

**Die Liste «Widersprüche»** (für die Administration): Als Petra Schmid,
„Einstellungen“ › „Bundles“, dort der Knopf „?“ neben „Zurücksetzen“
(`packages/editor/src/panels/BundleActions.tsx`); darunter steht
„Widersprüche“. Vor dem Auflösen der Szenarien 10 und
11 stehen dort drei Paare, nach dem Auflösen keines. Server geprüft:
«afterwards no contradiction is open, and the admin's list is empty».
