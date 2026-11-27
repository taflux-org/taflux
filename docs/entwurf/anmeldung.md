# Anmeldung und Personen — Bauplan

*Entwurf 2026-11-17; die Fragen in §8 sind am selben Tag nach den
Empfehlungen entschieden. Gehört zu Meilenstein 5, Schritt 3. Die
Grundsätze stehen in ADR 0011; dieser Plan sagt, **wie** sie gebaut
werden.*

## 0. Kurz

Heute kennt taflux zwei Akteure, `human` und `agent`, fest je Endpunkt.
Künftig fragt eine **Person** mit ihren **Gruppen**, und der Akteur sagt nur
noch, ob sie selbst handelt oder ihr Agent. Der Leserkreis (ADR 0009, ADR
0010) rechnet dann mit den Gruppen der Person statt mit dem Akteur.

Vorgeschlagen sind **sieben Blöcke**. Die ersten drei brauchen keinen echten
IdP und lassen sich vollständig testen; erst danach kommen better-auth,
die Tokens für Agenten und die Vorführung mit Rauthy.

| # | Block | braucht |
| --- | --- | --- |
| 1 | Personen-Modell: der Leserkreis rechnet mit den Gruppen einer Person | — |
| 2 | Die Person kommt in jede Anfrage und bleibt an die MCP-Sitzung gebunden | 1 |
| 3 | Dev-Login mit einer Personenliste | 2 |
| 4 | Versuch: reichen die Tokens von Keycloak und Entra ID für MCP-Apps? | — |
| 5 | Anmeldung im Editor mit better-auth (OIDC) | 2 |
| 6 | Tokens für Agenten: direkt vom IdP oder über das MCP-Plugin | 4, 5 |
| 7 | Vorführung mit Rauthy; Demo «Ingenieurbüro» als zweites Szenario | 3, 5 |

## Stand

| # | Block | Stand |
| --- | --- | --- |
| 1 | Personen-Modell | gebaut 2026-11-17 |
| 2 | Person in jeder Anfrage, an die MCP-Sitzung gebunden | gebaut 2026-11-17 |
| 3 | Dev-Login | gebaut 2026-11-17 (Anleitung: `INSTALL.md`, «Anmelden mit Dev-Login») |
| 4 | Versuch mit Tokens von Keycloak und Rauthy (Entra ID später) | Keycloak und Rauthy gelaufen 2026-11-17 (Ergebnisse unten). Werkzeug: `compose.auth.yaml`, `docker/auth/versuch/versuch.mjs`, Anleitung `docker/auth/README.md` |
| 5 | Anmeldung im Editor mit better-auth (OIDC) | gebaut 2026-11-17 (Anleitung: `INSTALL.md`, «Anmelden über einen Identity Provider») |
| 6 | Tokens für Agenten | Weg A gebaut 2026-11-17: taflux prüft die Tokens des IdP selbst. Weg B (better-auth als Anmeldeserver für Apps) später |
| 7 | Vorführung | offen |

Was beim Bau dazukam:

- **Sicherheitslücke beim Bau gefunden und geschlossen** ([`arbeitsweise.md`, «Nachfragen statt raten»](../arbeitsweise.md#tfx-937a6aa),
  Ausnahme): Mehrere Prüfungen beim Commit (Verweise zwischen Bundles,
  Notiz ablegen, Notiz ablösen, Includes) verglichen die *Mitglieder* der
  Gruppen (`RoleRegistry.covers`). Mit Anmeldung haben die Gruppen in
  `schema/roles.md` keine Mitglieder; die Prüfungen hätten dann alles
  durchgelassen. Jetzt gilt: Eine Gruppe ohne Mitglieder deckt nur
  dieselbe Gruppe (nach Namen) oder `everyone`. Ohne Anmeldung, mit
  Mitgliedern, rechnet die Prüfung wie bisher. Folge auch ohne Anmeldung:
  Eine nicht erklärte Gruppe (Tippfehler) wird jetzt abgewiesen statt
  durchgelassen. Damit ist ADR 0011, Punkt 9 (Includes nach Gruppennamen)
  für alle diese Prüfungen erfüllt, nicht nur für Includes. *Nachtrag
  2026-11-18:* Includes und die Verweisregel zwischen Bundles sind
  entfallen (ADR 0017); der Vergleich nach Gruppennamen gilt weiter beim
  Ablegen, beim Ablösen und für die Zeiger, die taflux selbst schreibt.
- **Die Gruppen müssen in `schema/roles.md` stehen**, auch mit Anmeldung,
  dann ohne Mitglieder (`projekt-a: []`). Das ist die heutige Regel («eine
  nicht erklärte Gruppe ist leer, ein Tippfehler sperrt aus»), nicht eine
  neue; sie gilt weiter, weil `create_bundle` nur erklärte Gruppen im
  Leserkreis annimmt.
- **Dev-Login braucht keine Tabelle.** Cookie und Token sind dasselbe
  signierte Token (HMAC mit `TAFLUX_DEV_SECRET`), es nennt nur die Person;
  ihre Gruppen kommen bei jeder Anfrage aus der Personenliste. Für den
  Dev-Login gilt das Token 12 Stunden; die 10 Minuten aus ADR 0011 gelten
  für Tokens eines echten IdP.
- **Ein Agent bekommt sein Token** mit `taflux dev-token <id>`; eine Seite
  dafür im Editor gibt es nicht.
- ~~Der Autor in git ist noch der des Endpunkts~~ und ~~das Protokoll
  trägt die Person nicht~~: beides gebaut, siehe «Nachvollziehbarkeit».

Was von Block 6 gebaut ist (gilt für beide Wege, Entscheid 2026-11-17):

- **Die Person ist Autorin in git** (wie genau, sagt die Einstellung
  `git_author`, siehe «Nachvollziehbarkeit»). Der Endpunkt
  (`TAFLUX_GIT_AUTHOR_*`) steht als Committer daneben. Zusatzzeilen: `Taflux-Actor: human` oder `agent`,
  bei einem Agenten dazu `Taflux-Client: <App>`. Der Name der App ist,
  was die App beim Verbinden von sich sagt (MCP `clientInfo.name`): gut
  zum Lesen, kein Beweis, er entscheidet nichts. Zeilenumbrüche darin
  werden entfernt, damit eine App keine eigene Zusatzzeile einschmuggelt.
  E-Mail-Adresse: vom IdP; ohne Adresse `<id>@users.taflux.invalid`.
  Ohne Anmeldung bleibt alles wie bisher.
- **Die 401-Antwort nennt den Anmeldeserver** (RFC 9728, wie es die
  MCP-Spezifikation verlangt). Mit `TAFLUX_AUTH_SERVERS` und
  `TAFLUX_PUBLIC_URL` antwortet ein Agenten-Endpunkt ohne Token mit
  `WWW-Authenticate: Bearer realm="taflux", resource_metadata="…"` und
  zeigt unter `/.well-known/oauth-protected-resource/mcp` ein kleines
  öffentliches Dokument: diese Adresse und der Anmeldeserver. Je nach
  Ergebnis von Block 4 steht dort der IdP des Kunden oder taflux selbst.
  Mit Weg A ist es ohne weitere Angabe der IdP.

### Ergebnis des Versuchs mit Keycloak (Block 4, 2026-11-17)

Keycloak 26.6.4, Realm aus `docker/auth/keycloak/taflux-realm.json`
(eingelesen wie geschrieben), Skript `docker/auth/versuch/versuch.mjs`:

| Frage | Ergebnis |
| --- | --- |
| Nimmt Keycloak eine MCP-App ohne Administrator auf? | **Nein**, in der Grundeinstellung: Die Selbst-Anmeldung (RFC 7591) wird mit 403 abgewiesen (Regel «Trusted Hosts»). Client-ID-Metadaten-Dokumente kennt Keycloak hier nicht (`client_id_metadata_document_supported: false`). |
| Kann taflux die Tokens selbst prüfen? | **Ja**: Signatur (RS256) mit den öffentlichen Schlüsseln, Aussteller, Ablauf (600 s). |
| Stehen die Gruppen im Token? | **Ja**, im Access und im ID Token, ohne Schrägstrich, auch nach dem Erneuern. |
| Beachtet Keycloak die Angabe `resource` (RFC 8707)? | **Nein** (Gegenversuch mit `RESOURCE=http://localhost:9999/anders`): Der Empfänger `aud` kommt allein aus dem fest eingestellten «Audience Mapper». |

Folgen:

- **Weg A gewählt** (Nutzer 2026-11-17): taflux prüft die Tokens selbst
  (`mcp-server/src/auth/agent-tokens.ts`). Weg B später, sobald eine App
  sich selbst anmelden muss.
- **Jede MCP-App trägt ein Administrator beim IdP ein**, mit ihrer
  Rückleitungs-Adresse.
- **Der Empfänger muss beim IdP fest eingestellt sein**, je
  Agenten-Endpunkt `<TAFLUX_PUBLIC_URL>/mcp` (in Keycloak: Audience Mapper
  am Client oder an einem Client Scope). Ohne ihn weist taflux jedes
  Token ab: Ein Token für einen anderen Dienst soll hier nicht gelten.

### Ergebnis des Versuchs mit Rauthy (Block 4, 2026-11-17)

Rauthy 0.37.2 mit der Demo-Einstellung `LOCAL_TEST`. Von Hand angelegt:
Gruppe `projekt-a`, Person `andrea@ingenieurbuero.test` darin, Client
`taflux-versuch` (vertraulich, Verfahren `password` und `refresh_token`,
erlaubte Scopes und Standard-Scopes `openid email profile groups`).

| Frage | Ergebnis |
| --- | --- |
| Nimmt Rauthy eine MCP-App ohne Administrator auf? | **Ja**, in der Demo-Einstellung: Die Selbst-Anmeldung wurde mit 201 angenommen. Danach höchstens eine Selbst-Anmeldung je Stunde und Adresse (429 bis 3600 s nach der ersten). Rauthy nennt auch Client-ID-Metadaten-Dokumente (`client_id_metadata_document_supported: true`). Ob die Selbst-Anmeldung ohne `LOCAL_TEST` offen ist, ist nicht geprüft. |
| Kann taflux die Tokens selbst prüfen? | **Signatur ja** (EdDSA), Aussteller ja. **Empfänger nein**: `aud` ist die Kennung des Clients (`taflux-versuch`), nicht taflux. |
| Stehen die Gruppen im Token? | **Ja**, im Access und im ID Token, aber nur, wenn der Scope `groups` gewährt ist. Beim `password`-Verfahren gewährt Rauthy nur die Standard-Scopes des Clients; mit `openid` allein fehlten Gruppen und Name. Rauthy fügt die eigene Gruppe `user` hinzu. |
| Beachtet Rauthy die Angabe `resource`? | **Nein**: `aud` blieb die Kennung des Clients. Eine Einstellung für einen eigenen Empfänger wurde nicht gefunden (Musterkonfiguration von Rauthy, soweit lesbar). **Korrigiert (abends):** Es gibt sie, am Client `default_aud`; siehe «Zweiter Versuch» unten. |

Weiter beobachtet:

- **Der Aussteller endet mit einem Schrägstrich** (`https://localhost:8443/auth/v1/`),
  die Discovery-Adresse davor nicht. taflux startete deshalb mit Rauthy
  nicht; behoben 2026-11-17 (`agent-tokens.ts`: ein Schrägstrich am Ende
  ist der einzige erlaubte Unterschied, das Token muss den Aussteller
  genau so tragen, wie Rauthy ihn nennt).
- **Tokens gelten 1800 s** (Vorgabe von Rauthy); entschieden sind 600 s,
  beim Client einzustellen.
- **Der Name steht nur im ID Token**, nicht im Access Token. Ein Agent
  erscheint dann mit seiner Kennung (`sub`), was bei `git_author:
  pseudonym` ohnehin gilt.
- **Erneuern mit dem Refresh Token: 401.** Ursache nicht geprüft.
  Vermutung: Rauthy setzt bei Refresh Tokens `nbf` («gilt erst ab»;
  Einstellung `disable_refresh_token_nbf`, Vorgabe `false`), und das
  Skript erneuert sofort. Für den Editor wichtig: Er erneuert alle
  10 Minuten, um frische Gruppen zu holen.
- **Editor gegen Rauthy (2026-11-17):** Anmelden klappt (Andrea mit
  Gruppen `user`, `projekt-a`). Erneuern nach 60 s
  (`TAFLUX_OIDC_GROUPS_MAX_AGE_SECONDS=60`) scheitert; Rauthy meldet
  «Token is not valid yet». Damit ist die Vermutung oben bestätigt: Das
  Refresh Token gilt erst ab einem späteren Zeitpunkt (`nbf`). taflux
  meldet die Person dann ab (gewollt, ohne frische Gruppen keine
  Anmeldung).
- **Ab wann das Refresh Token gilt** (`versuch.mjs`, 2026-11-17): Access
  Token 1800 s; Refresh Token `nbf` 1740 s, `exp` 174540 s nach
  Ausstellung. Es gilt also erst in der letzten Minute des Access Tokens
  (Lebensdauer − 60 s; abgeleitet aus dieser einen Messung) und dann
  rund 48 Stunden.
- **Folge, Regel für Rauthy:** Die Lebensdauer des Access Tokens beim
  Client `taflux-editor` darf höchstens 60 s länger sein als das
  Gruppenalter in taflux (Vorgabe 600 s). Mit 600 s (ADR 0011) erneuert
  taflux nach 10 Minuten, und Rauthy erlaubt es ab 540 s. Ohne Änderung
  an taflux. Apps (Agenten) erneuern selbst kurz vor Ablauf; für sie
  ändert das nichts.
- **Bestätigt (2026-11-17):** Lebensdauer beim Client `taflux-editor`
  120 s, Gruppenalter in taflux 90 s: Nach über 120 s zeigt `/auth/me`
  die Person mit ihren Gruppen wieder; taflux hat bei Rauthy erneuert.
  **Block 5 geht damit mit Keycloak (Anmelden) und Rauthy (Anmelden und
  Erneuern).** Erneuern mit Keycloak im Editor ist nur im Skript geprüft.

Folge: Streng geprüft geht Weg A mit Rauthy nicht, weil der Empfänger
nicht taflux ist. **Entschieden 2026-11-17 (ADR 0012):** Der Betreiber
kann Apps freigeben (`TAFLUX_OIDC_ACCEPTED_AUDIENCES`), mit der Regel
«ein eigener Client je App, nur für taflux». Gebaut am selben Tag.

**Zweiter Versuch mit Rauthy (2026-11-17, abends), Ergebnis:** Rauthy
**kann** taflux als Empfänger eintragen. Rauthy gefüllt mit
`docker/auth/rauthy/fill-demo.mjs`; am Client `taflux-versuch` ist
`default_aud` = `http://localhost:8849/mcp` gesetzt. Token für
`reto.brunner@ingenieurbuero.test` über `versuch.mjs`:

- Access Token: `aud` = `["taflux-versuch","http://localhost:8849/mcp"]`,
  Gruppen `projekt-c`, `projekt-d`, `projekt-e`, gültig 600 s, EdDSA.
  Signatur, Aussteller und Empfänger gültig.
- ID Token: `aud` nur `taflux-versuch` (richtig so; das ID Token ist für
  die App, nicht für taflux).
- Erneuern sofort danach: 401, wie erwartet (Refresh Token `nbf` 540 s
  nach Ausstellung, siehe oben).
- Selbst-Anmeldung einer App: 201 (Sperre in `compose.auth.yaml` auf
  10 s gesenkt, `DYN_CLIENT_RATE_LIMIT_REG`).

Folge: Der Regelfall von ADR 0012 (Empfänger = dieser Endpunkt) geht
auch mit Rauthy. **Entschieden 2026-11-17: die Ausnahme
`TAFLUX_OIDC_ACCEPTED_AUDIENCES` ist entfernt** (ADR 0012, Status).
Gesetzt verhindert sie den Start.

### Weg A: Was gebaut ist

Ein Agenten-Endpunkt mit `TAFLUX_AUTH=oidc`, `TAFLUX_OIDC_DISCOVERY_URL`
und `TAFLUX_PUBLIC_URL`:

- liest beim Start die Selbstauskunft des IdP; nennt der IdP einen
  anderen Aussteller als seine Adresse, startet taflux nicht;
- prüft jedes Token: Signatur (nur asymmetrische Verfahren), Aussteller,
  Empfänger = `<TAFLUX_PUBLIC_URL>/mcp`, Ablauf (30 s Spielraum für
  Uhren). Ein ID Token fällt durch, weil sein Empfänger die App ist;
- nimmt die Person aus `sub`, die Gruppen aus `groups`; eine Änderung beim
  IdP gilt mit dem nächsten Token (bei Keycloak nach höchstens
  10 Minuten);
- nennt in der 401-Antwort den IdP als Anmeldeserver.

Tests: `mcp-server/test/agent-tokens.test.ts` (Schein-IdP). Gegen das
echte Keycloak noch nicht von einer App aus versucht.

## Nachvollziehbarkeit: was über Personen festgehalten wird

Entschieden 2026-11-17 (Nutzer: Varianten b bis e; Empfehlung angenommen).
Einstellbar in `schema/repo.md` und im Editor (Einstellungen →
«Nachvollziehbarkeit»; Werkzeuge `get_accountability`,
`set_accountability`, nur für Menschen):

| Feld in `schema/repo.md` | Werte | Vorgabe |
| --- | --- | --- |
| `git_author` | `name` (Name, E-Mail), `pseudonym` (Kennung aus der Anmeldung), `role` (nur «taflux human» / «taflux agent») | `pseudonym` |
| `audit_person` | `never`, `changes` (jede Änderung mit Person; Suchen nie) | `never` |
| `audit_person_retention_months` | 1–120 | 12 |

Abweichung vom Vorschlag in der Diskussion: Die Felder heissen englisch
und stehen flach (`git_author` statt `nachvollziehbarkeit.git_autor`), wie
die übrigen Felder in `schema/repo.md` (`quarantine_expiry_days`).

Was gilt:

- **Ohne Anmeldung** ändert sich nichts: Endpunkt als Autor, Operator in
  `generated.by` und in Bestätigungen.
- **Mit Anmeldung, in git:** Autor nach `git_author`, Committer der
  Endpunkt, Zeilen `Taflux-Actor`/`Taflux-Client` immer.
- **In der Notiz (`generated.by`)**, bei Änderungen im Editor: die
  Kennung der Person (`human:<id>`), bei `role` `human:unnamed`. Vorher
  stand dort immer der Operator. Achtung: `generated.by` steht in der
  Datei und reist mit ihr (auch in einen OKF-Export); bei `pseudonym` und
  `name` ist das die Kennung der Person.
- **Eine Bestätigung nennt immer die Person** (`verified[].by`,
  `reopened.by` = `human:<id>`), auch bei `role` (Variante e). Der
  Operator in `schema/repo.md` wird mit Anmeldung dafür nicht mehr
  gebraucht.
- **Protokoll mit Person** (`audit_person: changes`): eigene Dateien
  `.taflux/audit/person/<Tag>.jsonl`, nicht in git. Eine Zeile je
  gelungener Änderung: Zeit, Kennung, human/agent, App, Werkzeug, Commit.
  Dateien älter als die Frist löscht taflux beim nächsten Schreiben
  (höchstens einmal am Tag).
- **Eine Änderung der Einstellung gilt ab jetzt.** Alte Commits und alte
  Protokollzeilen bleiben, wie sie sind.
- **(d) Liste der Änderungen in der Datei**: nicht gebaut (Begründung in
  der Diskussion: bleibt für immer in git, reist mit der Datei, macht
  Konflikte). Ersatz: «zuletzt geändert von» im Editor, aus git gelesen
  (todo).
- **Wer die Einstellung ändern darf:** heute jede angemeldete Person im
  Editor; nur Verantwortliche ab Schritt 4 (todo).

Was beim Bau von Block 5 dazukam (Abweichungen vom Plan unten):

- **Die Gruppen stehen nicht in der Personen-Tabelle.** Geplant war, sie
  dort abzulegen. better-auth lässt aber eine angemeldete Person ihre
  eigenen Felder in dieser Tabelle ändern (`/auth/update-user`). Ein Feld
  «Gruppen» dort könnte sie selbst füllen. Darum liest taflux die Gruppen
  aus dem ID-Token in der Tabelle der verknüpften Konten. Dort schreibt
  nur better-auth: bei der Anmeldung (Token mit den Schlüsseln des IdP
  geprüft) und beim Erneuern (Token direkt vom IdP).
- **Session 12 Stunden, Gruppen 10 Minuten.** Geplant war «Session
  10 Minuten». Gebaut: Die Sitzung im Browser hält einen Arbeitstag. Die
  Gruppen darin sind höchstens 10 Minuten alt: Sind sie älter, fragt
  taflux den IdP mit dem Refresh-Token nach neuen. Klappt das nicht (IdP
  weg, Person beim IdP gesperrt), gilt die Anfrage als nicht angemeldet.
  Die nächste Anfrage versucht es wieder.
- **Die Kennung der Person** ist `sub` aus dem ID-Token (beim IdP fest
  vergeben), nicht die E-Mail-Adresse.
- **Gruppen müssen im ID-Token stehen**, im Feld `groups` (anderes Feld:
  `TAFLUX_OIDC_GROUPS_CLAIM`). Keycloak schickt Gruppen mit
  Schrägstrich vorne (`/projekt-a`); taflux nimmt ihn weg.
- **Abmelden beim IdP** (nachgebaut 2026-11-17): Vorher endete nur die
  Sitzung in taflux; beim IdP blieb man angemeldet und kam beim nächsten
  Klick ohne Passwort wieder hinein. Jetzt schickt «Abmelden» den Browser
  über `POST /auth/end-session` zum `end_session_endpoint` des IdP (OIDC
  RP-Initiated Logout 1.0, mit `id_token_hint`). Und: Agenten-Endpunkte
  starten mit `TAFLUX_AUTH=oidc` nicht; sie brauchen Block 6.
- **Tests:** ein Schein-IdP im Test (`mcp-server/test/fake-idp.ts`), die
  Anmeldedaten in einer SQLite-Datei im Temp-Ordner (nicht im
  Arbeitsspeicher, wie geplant: better-auth braucht eine Datei oder
  Postgres).

## 1. Ausgangslage (im Code nachgesehen)

- **Der Akteur ist fest je Endpunkt-Prozess.** Er kommt aus der Umgebung
  (`TAFLUX_ACTOR`, `packages/mcp-server/src/server.ts`, Zeile 87). Der
  Editor-Backend-Prozess läuft als `human` (Port 8848), die Agenten-Endpunkte
  als `agent` (8849 lokal, 8850 Cloud). Der Browser kann den Akteur nie
  wählen.
- **Je MCP-Sitzung baut der Server eine eigene Instanz**
  (`packages/mcp-server/src/http.ts`, `createHttpApp`): Die erste Anfrage
  ohne Sitzungskennung legt sie an, weitere Anfragen tragen die Kennung im
  Header `mcp-session-id`.
- **Der Editor verbindet sich über MCP** mit `/mcp` auf seinem Backend
  (`packages/editor/src/main.tsx`, `connectEditorClient("/mcp")`), durch den
  Eingang rpxy (ADR 0002).
- **Lokale Agenten** können taflux auch über stdio starten (ohne HTTP).
- **Gruppen** stehen in `schema/roles.md`, ihre Mitglieder sind die Akteure
  `agent` und `human`. `everyone` enthält genau diese beiden
  (`RoleRegistry`, `packages/knowledge-store/src/bundles.ts`).
- **Der Leserkreis** rechnet heute mit einem Namen
  (`readableBundlesFor(map, principal)`), den er in `schema/roles.md`
  nachschlägt.

<a id="tfx-37b2266"></a>
## 2. Wer tut was, wann, wo (Zielbild)

**Eine Person öffnet den Editor.**

1. Der Browser lädt die Oberfläche und fragt das Editor-Backend, ob es eine
   Session gibt (Cookie).
2. Gibt es keine, zeigt der Editor die Anmeldung: mit echtem IdP eine
   Schaltfläche «Anmelden», die zum IdP des Kunden weiterleitet; im
   Dev-Login eine Liste der Personen.
3. Nach der Anmeldung legt das **Editor-Backend** eine Session an und setzt
   ein Cookie (`HttpOnly`, `Secure`, `SameSite=Lax`). Gespeichert wird die
   Session in der Datenbank für Anmeldedaten (§5).
4. Jede MCP-Anfrage des Browsers trägt das Cookie. Das Backend prüft es
   **bei jeder Anfrage**, nicht nur beim Aufbau der Sitzung.

**Eine Person verbindet einen Agenten** (ADR 0011,
[`entwurf/agent-im-auftrag.md`](agent-im-auftrag.md)).

1. Die App (z. B. Claude Desktop) meldet die Person einmal an und bekommt ein
   Access Token (10 Minuten) und ein Refresh Token.
2. Jede Anfrage an den Agenten-Endpunkt trägt das Access Token im Header
   `Authorization: Bearer …`. Der Endpunkt prüft Signatur, Aussteller,
   Empfänger und Ablauf bei jeder Anfrage.

**Was der Server daraus macht.**

- Aus Cookie oder Token entsteht eine **Person**: Kennung, Anzeigename,
  Gruppen.
- Die Person wird an die **MCP-Sitzung gebunden**, sobald diese entsteht.
  Kommt später auf derselben Sitzung ein Cookie oder Token einer anderen
  Person, wird die Anfrage abgewiesen.
- Jedes Werkzeug bekommt die Person im Kontext (`ToolContext`); der
  Leserkreis (`readableBundlesFor`, `reader-circle.ts`) rechnet mit ihren
  Gruppen.
- Der **Akteur** bleibt fest je Endpunkt: Das Editor-Backend nimmt nur
  Cookies an und handelt als `human`, die Agenten-Endpunkte nehmen nur
  Tokens an und handeln als `agent`.
- Ins **Protokoll** (Audit) kommt bei jedem Ereignis die Kennung der Person.

<a id="tfx-1865a61"></a>
## 3. Zwei Betriebsarten

| | ohne Anmeldung (heute) | mit Anmeldung |
| --- | --- | --- |
| Wer fragt | der Akteur (`human` / `agent`) | eine Person, als `human` oder `agent` |
| Gruppen | `schema/roles.md`, Mitglieder sind Akteure | aus dem Token oder dem Dev-Login; `schema/roles.md` übersetzt nur Gruppennamen |
| `everyone` | `human` und `agent` | jede angemeldete Person |
| Includes geprüft nach (bis 2026-11-18, ADR 0017) | Mitgliedern der Gruppen | Gruppennamen (ADR 0011) |
| eingeschaltet durch | nichts (Vorgabe) | `TAFLUX_AUTH=oidc` oder `TAFLUX_DEV_LOGIN=1` |

Ohne Anmeldung bleibt alles wie heute. Das ist der Einzelplatz und die
Grundlage der bestehenden Tests (§8, Frage 1).

<a id="tfx-f8fc615"></a>
## 4. Die Blöcke

### Block 1 — Personen-Modell

- Neuer Typ `Person` (`id`, `name`, `groups`) in `knowledge-store`.
- `readableBundlesFor` nimmt eine Person (Gruppen) statt eines Namens. Ohne
  Anmeldung wird aus dem Akteur eine Person gebildet, deren Gruppen aus
  `schema/roles.md` kommen. So rechnen beide Betriebsarten mit derselben
  Funktion.
- `everyone` gilt mit Anmeldung für jede angemeldete Person.
- Prüfung der Includes nach Gruppennamen in der Betriebsart mit Anmeldung
  (gebaut; seit 2026-11-18 mit den Includes entfallen, ADR 0017).
- **Tests:** Tabellentests für `readableBundlesFor` mit Personen; die
  bestehenden Tests ohne Anmeldung bleiben unverändert grün. Der Fall
  «unbekannter Name liest nichts» (`readable-bundles.test.ts`) wird bewusst
  umgeschrieben: Mit Anmeldung liest eine unbekannte Person alles, was für
  `everyone` ist.

### Block 2 — Die Person in jeder Anfrage

- Eine Schicht vor `/mcp` (Middleware in `http.ts`) liest Cookie oder Token,
  macht daraus eine Person oder weist mit 401 ab.
- Die Person wird an die MCP-Sitzung gebunden (§2) und kommt in den
  `ToolContext`.
- Ohne Anmeldung tut die Schicht nichts.
- `/classify` und `/health` bleiben ohne Anmeldung (`/classify` antwortet
  nur mit einer Stufe; ADR 0007).
- **Tests:** Anfrage ohne Anmeldung → 401; abgelaufenes Token → 401;
  fremde Person auf bestehender Sitzung → abgewiesen; dieselbe Person,
  erneuertes Token → geht. Leserkreis mit zwei Personen gleichzeitig auf
  demselben Endpunkt.

### Block 3 — Dev-Login

- Mit `TAFLUX_DEV_LOGIN=1`: Das Editor-Backend bietet eine Liste der
  Personen an; ein Klick legt eine Session an. Die Agenten-Endpunkte nehmen
  ein Dev-Token an, das das Editor-Backend für eine Person ausstellt.
- Der Start wird verweigert, wenn zugleich ein echter IdP eingerichtet ist
  (`TAFLUX_AUTH=oidc`), und es erscheint ein deutlicher Hinweis im Editor.
- Die Personen stehen in einer **Personenliste** (§6).
- Oberfläche: Anmeldeseite mit Liste, Name der angemeldeten Person und
  «Abmelden» in der Kopfzeile, in allen vier Sprachen.
- **An- und Abmelden löschen den Sitzungsspeicher des Editors**
  (`clearNavRecords`; Zusage aus 4d).
- **Tests:** Browser-Tests mit zwei Personen, die verschiedene Bundles
  sehen; Start mit Dev-Login und OIDC zugleich wird verweigert.

### Block 4 — Versuch: Tokens von Keycloak und Entra ID für MCP-Apps

Ein Wegwerf-Versuch, kein Produktcode. Fragen:

- Nimmt Keycloak eine MCP-App ohne Administrator auf (Dynamic Client
  Registration), und kann taflux dessen Tokens direkt prüfen?
- Wie weit kommt man mit Entra ID (Testmandant) ohne eigenen
  Anmeldeserver?
- Schreibt Rauthy Gruppen ins Token?

Ergebnis in diesem Entwurf, danach entscheidet es Block 6.

### Block 5 — Anmeldung im Editor mit better-auth

- better-auth im Editor-Backend, Plugin Generic OAuth mit der Adresse des
  IdP (`discoveryUrl`), PKCE eingeschaltet, Anmeldung mit Passwort
  abgeschaltet.
- Gruppen aus dem ID-Token; Übersetzung über `schema/roles.md`.
- Session 10 Minuten, Erneuerung beim IdP; danach frische Gruppen.
- Abmelden beendet auch die Session beim IdP, wenn er das anbietet.
- **Tests:** ein Schein-IdP im Prozess (stellt signierte Tokens aus); echte
  Anmeldung nur im Versuch und in der Vorführung.

### Block 6 — Tokens für Agenten

Je nach Ergebnis von Block 4: Tokens des IdP direkt prüfen (über dessen
öffentliche Schlüssel, JWKS), oder das MCP-Plugin von better-auth als
Anmeldeserver für die Apps. Vermerk im Commit: Person als Autorin,
`Taflux-Actor: agent`, `Taflux-Client: <App>` (ADR 0011).

### Block 7 — Vorführung

- Rauthy im Container (nur im Compose-Profil `demo`), gefüllt per Skript
  aus der Personenliste.
- Demo «Ingenieurbüro» als zweites Szenario von `taflux demo init`
  ([`entwurf/demo-ingenieurbuero.md`](demo-ingenieurbuero.md)).

<a id="tfx-a635a63"></a>
## 5. Wo die Anmeldedaten liegen

better-auth braucht Tabellen für Personen (Kopie aus dem IdP), Sessions und
verknüpfte Konten. Sie gehören **nicht** ins Repository mit dem Wissen
(git) und nicht in die Datenbanken der Trust Spaces (ADR 0003): Sie sind
kein abgeleitetes Wissen und lassen sich nicht aus git neu bauen.

*Vorschlag:* eine eigene Datenbank `taflux_auth` im selben PostgreSQL wie
die Suchdatenbanken (Compose), mit eigener Rolle; ohne Postgres eine
SQLite-Datei in einem Ordner für Zustand ausserhalb des Repositorys
(`TAFLUX_STATE_DIR`). better-auth kann beides (es baut auf Kysely auf). In
Tests im Arbeitsspeicher. Die Sicherung (pgBackRest) erfasst `taflux_auth`
mit (§8, Frage 4).

## 6. Die Personenliste für Dev-Login und Vorführung

Eine Datei mit Personen und ihren Gruppen, zum Beispiel:

```yaml
personen:
  - id: andrea.keller
    name: Andrea Keller
    gruppen: [geschaeftsleitung, projekt-a]
  - id: reto.brunner
    name: Reto Brunner
    gruppen: [projekt-c, projekt-d, projekt-e]
```

Sie dient zwei Zwecken: Der Dev-Login liest sie, und das Skript für Rauthy
legt daraus die Personen an. Sie ist **kein** Benutzerbestand im Betrieb:
Mit echtem IdP wird sie nicht gelesen.

*Vorschlag:* im Quellcode von taflux (`docker/dev/personen.yaml`), nicht im
Repository mit dem Wissen, damit nie eine Personenliste mit dem Wissen
exportiert oder verteilt wird (§8, Frage 5).

## 7. Nicht in diesem Plan

- Rollen und `maintainers` (wer schreiben, bestätigen, mergen darf):
  Meilenstein 5, Schritt 4.
- Dienstkonten (Agent ohne Person).
- Abfrage über Microsoft Graph bei sehr vielen Gruppen
  (`further_dev/microsoft-graph-gruppen.md`).
- Row-Level Security in der Datenbank (ADR 0009, Punkt 6); sie braucht
  nur die Liste der lesbaren Bundles und kann vor oder nach diesem Plan
  kommen.

<a id="tfx-b0a0562"></a>
## 8. Entscheide (2026-11-17, nach den Empfehlungen)

1. **Bleibt die Betriebsart ohne Anmeldung?** Für den Einzelplatz (taflux
   Core) und für die bestehenden Tests. *Empfehlung:* ja, als Vorgabe;
   mit Anmeldung nur, wenn eingeschaltet.
   *Abgelöst durch [ADR 0051](../adr/0051-immer-eine-bekannte-person.md)
   (2026-11-27): Ohne Anmeldung oder Modus für eine einzelne Person
   startet taflux nicht mehr.*
2. **Person bei jeder Anfrage prüfen und an die MCP-Sitzung binden** (§2),
   eine fremde Person auf derselben Sitzung abweisen. *Empfehlung:* ja.
3. **stdio** (ein Agent, der taflux lokal selbst startet) kann keine
   Anmeldung tragen. *Empfehlung:* stdio läuft immer ohne Anmeldung. Wer
   taflux lokal startet, hat ohnehin die Dateien vor sich; der Leserkreis
   schützt dort nichts. Mit Anmeldung sprechen Agenten über HTTP.
   *Abgelöst durch [ADR 0051](../adr/0051-immer-eine-bekannte-person.md)
   (2026-11-27): stdio nimmt den Modus für eine einzelne Person an und
   startet ohne ihn nicht; Dev-Login oder OIDC über stdio verweigern den
   Start.*
4. **Anmeldedaten in einer eigenen Datenbank `taflux_auth`** (Postgres im
   Compose, sonst SQLite-Datei ausserhalb des Repositorys), von der
   Sicherung erfasst. *Empfehlung:* ja.
5. **Personenliste** für Dev-Login und Rauthy in `docker/dev/personen.yaml`,
   nicht im Repository mit dem Wissen. *Empfehlung:* ja.
6. **Reihenfolge:** Blöcke 1 bis 3 zuerst (ohne echten IdP, vollständig
   testbar), dann der Versuch (Block 4), dann 5 bis 7. *Empfehlung:* ja.
