# Agent im Auftrag einer Person — Entwurf

*Entwurf 2026-11-17, zur Besprechung. Gehört zu Meilenstein 5, Schritt 3
(`graveyard/entwurf-meilenstein-5-v1.md` §4.5, Punkt 4, und §8, Frage 13).
Entschieden ist der Grundsatz (Nutzer, 2026-11-17): **Ein Agent handelt im
Namen einer angemeldeten Person, über das MCP-Plugin von better-auth.
Dienstkonten (ein Agent ohne Person) erst, wenn es sie braucht.** Alles
andere hier ist Vorschlag; die offenen Fragen stehen in §7.*

## 1. Worum es geht

Ein Agent ist ein Sprachmodell in einer App, zum Beispiel in Claude Desktop
oder LibreChat. Er spricht mit taflux über MCP (Model Context Protocol, das
Protokoll, über das ein Agent Werkzeuge wie «Wissen suchen» oder «Notiz
anlegen» aufruft).

Heute weiss taflux nur, **dass** ein Agent fragt (Akteur `agent`), nicht
**für wen**. Jeder Agent sieht darum alles, was der Akteur `agent` lesen
darf, und alles, was er schreibt, trägt in git denselben Autor
(`taflux-local-agent` bzw. `taflux-cloud-agent`, `compose.yaml`).

Künftig gilt: **Jeder Agent arbeitet im Auftrag genau einer Person.** Er
sieht höchstens, was diese Person sehen darf, und was er ablegt, ist dieser
Person zugeordnet. Bestätigen kann er nichts; das bleibt dem Menschen.

## 2. Begriffe

- **Person:** ein Mensch mit Konto beim Identity Provider (IdP, der
  Anmeldedienst des Kunden, z. B. Microsoft Entra ID oder Keycloak), zum
  Beispiel Anna Muster.
- **Akteur:** **wie** gehandelt wird — `human` (die Person selbst im
  Editor) oder `agent` (ein Agent in ihrem Auftrag). Diese Unterscheidung
  gibt es heute schon; sie bleibt ([`arbeitsweise.md`, «Sicherheitskritische Stellen»](../arbeitsweise.md#tfx-4f13e81): die Prüfung der
  Zustandswechsel kennt genau diese zwei Akteur-Spalten).
- **Auftraggeberin:** die Person, in deren Namen der Agent handelt.
- **Access Token:** ein kurzlebiger, signierter Ausweis (JWT), den die App
  bei jeder Anfrage mitschickt. Gültig 10 Minuten (entschieden 2026-11-16).
- **Refresh Token:** ein länger gültiger Schlüssel, mit dem die App ein
  neues Access Token holt, ohne die Person zu fragen.

## 3. Ablauf: einmal verbinden, danach arbeiten

**Einmal, beim Verbinden** (Anna richtet taflux in ihrer App ein):

1. Anna trägt in der App die Adresse von taflux ein
   (`https://taflux.example/mcp`).
2. Die App fragt taflux ohne Token an. taflux antwortet mit 401
   (nicht angemeldet) und nennt den Anmeldeserver.
3. Die App öffnet ein Browserfenster. Anna meldet sich an (beim IdP ihrer
   Firma) und bestätigt: «Diese App darf in meinem Namen mit taflux
   arbeiten.»
4. Die App bekommt ein Access Token und ein Refresh Token und speichert
   beide **nur für Anna**.

**Bei jeder Anfrage danach:**

1. Die App schickt das Access Token mit.
2. taflux prüft Signatur, Aussteller, Empfänger und Ablaufzeit. Ein
   ungültiges Token wird abgewiesen; es gibt keinen Rückfall auf
   «anonym».
3. taflux liest aus dem Token: Person = Anna, ihre Gruppen, Akteur =
   `agent` (weil das Token über die MCP-Anmeldung einer App ausgestellt
   wurde, nicht über die Anmeldung im Editor).
4. taflux berechnet daraus die lesbaren Bundles
   (`readableBundlesFor`), wie heute schon für die Suche.
5. Nach 10 Minuten holt die App mit dem Refresh Token still ein neues
   Access Token. Dabei kommen Annas Gruppen frisch vom IdP: Wurde sie aus
   einer Gruppe entfernt, gilt das ab dann.

**Abmelden oder Sperren:** Anna (oder ein Administrator) kann die
Verbindung der App widerrufen. Danach scheitert die nächste Erneuerung,
spätestens nach 10 Minuten ist Schluss.

## 4. Szenario: Ein Agent recherchiert und legt eine Dokumentation ab

*Ingenieurbüro, Anna Muster, Projektleiterin Brandschutz. Sie ist in den
Gruppen `team-brandschutz` und `alle`.*

**Auftrag.** Anna schreibt in Claude Desktop: «Recherchiere unsere Regeln
zur Entrauchung von Tiefgaragen und erstelle eine Übersicht für das Projekt
Seefeld.»

**Lesen.** Der Agent ruft `search_knowledge` auf, mehrmals.

- taflux sucht nur in Bundles, die Anna lesen darf: zum Beispiel
  `brandschutz` (Leserkreis `team-brandschutz`) und `grundlagen`
  (Leserkreis `alle`).
- Das Bundle `personal` (Leserkreis `geschaeftsleitung`) bleibt
  unsichtbar. Der Agent erfährt nicht einmal Titel daraus.
- Hinweise auf Ausnahmen und Widersprüche nennen nur Gegenseiten, die
  Anna lesen darf (gebaut 2026-11-16).

**Ablegen.** Der Agent ruft `create_section` auf und legt die Übersicht als
neue Notiz im Bundle `projekte/seefeld` ab.

- **Darf er dort schreiben?** Nur wenn Anna dort schreiben darf
  (Rolle Contributor oder höher für dieses Bundle, Schritt 4 von
  Meilenstein 5). Der Agent bekommt nie mehr Rechte als Anna.
- **Wer steht als Autor in git?** Vorschlag: **Anna** als Autorin des
  Commits, dazu zwei Zusatzzeilen (Git-Trailer) im Commit-Text:
  `Taflux-Actor: agent` und `Taflux-Client: Claude Desktop`. So zeigt
  `git log`, wer den Auftrag gab, und zugleich, dass ein Agent den Text
  schrieb.
- **Wie steht es in der Notiz selbst?** Die neue Notiz ist
  `trust: unconfirmed` (nicht bestätigt), wie heute jeder Text eines
  Agenten. Sie bekommt **keinen** Eintrag `human:anna` — ein solcher
  Eintrag behauptet, ein Mensch habe den Inhalt geprüft, und entsteht nur
  auf dem Bestätigungsweg (Commit-Gate, `assertAuthorship`; [`arbeitsweise.md`, «Sicherheitskritische Stellen»](../arbeitsweise.md#tfx-4f13e81)).
- **Was der Agent nicht kann:** bestätigen, verbindlich machen,
  entsiegeln, löschen. Das geht nur im Editor, als `human`.

**Prüfen.** Anna öffnet die Notiz im Editor, liest sie, korrigiert zwei
Sätze und bestätigt. Erst jetzt entsteht der Eintrag `human:anna`, mit
Anna als Akteur `human`.

**Was das Protokoll festhält** (Audit): Zeitpunkt, Person = Anna, Akteur =
`agent`, App = Claude Desktop, Werkzeug = `create_section`, Datei. Keine
Inhalte.

## 5. Was sich gegenüber heute ändert

| | heute | künftig |
| --- | --- | --- |
| Wer fragt | `agent` (ein Akteur für alle) | Anna, als `agent` |
| Was der Agent sieht | alles, was der Gruppe des Akteurs `agent` erlaubt ist | was Anna lesen darf |
| Autor in git | `taflux-local-agent` | Anna, mit Trailern `Taflux-Actor: agent` und `Taflux-Client` |
| Bestätigen | nur `human` | unverändert nur `human` |
| Gruppen | aus `schema/roles.md` | aus dem Token, abgebildet über die taflux-Policy (`schema/roles.md`, §4.5 im Entwurf Meilenstein 5) |

## 6. Dienstkonten — erst bei Bedarf

Manche Arbeit hat keine Person dahinter, zum Beispiel ein nächtlicher Lauf,
der abgelaufene Abschnitte sucht. Heute laufen solche Abläufe als
`process:<name>` (z. B. `process:quarantine-expiry-<datum>`) direkt auf dem
Server, ohne MCP.

Erst wenn ein solcher Ablauf **über MCP** und **von ausserhalb** kommen
soll, braucht es ein Dienstkonto: ein Konto mit eigenen Gruppen und eigenem
Leserkreis, angemeldet ohne Browser (OAuth Client Credentials). Ein
Dienstkonto ist nie `human` und kann nie bestätigen.

Zwischenlösung für einen Agenten, der ohne Bildschirm läuft, aber einer
Person gehört: der Device Flow. Die Person meldet ihn einmal an, indem sie
auf einem anderen Gerät einen angezeigten Code eingibt. better-auth bietet
das an (Plugin `oauthDeviceAuthorization`).

<a id="tfx-1399cc1"></a>
## 7. Offene Fragen

1. **Autor in git.** *Entschieden 2026-11-17:* die Auftraggeberin als
   Autorin des Commits, mit den Trailern `Taflux-Actor: agent` und
   `Taflux-Client: <App>`. Wer den Auftrag gab, verantwortet die Ablage;
   der Trailer sagt ehrlich, dass ein Agent schrieb. (Verworfen: der
   Agent als Autor und die Person nur im Trailer.) *Gebaut 2026-11-17*
   (`mcp-server/src/auth/git-author.ts`), dazu der Endpunkt als
   Committer.
2. **Muss die Notiz selbst die Auftraggeberin nennen?** Heute steht in der
   Notiz nur, welcher Akteur etwas tat. Ein neues Feld (z. B.
   `requested_by: human:anna`) ginge mit jedem Export hinaus — und der
   OKF-Export gehört zu den sicherheitskritischen Stellen
   ([`arbeitsweise.md`, «Sicherheitskritische Stellen»](../arbeitsweise.md#tfx-4f13e81)). *Empfehlung:* zuerst nur git und Protokoll; ein Feld
   in der Notiz erst, wenn jemand es beim Export braucht.
3. **Was passiert mit einem laufenden Auftrag, wenn Anna während der
   Arbeit eine Gruppe verliert?** *Empfehlung:* Jede Anfrage prüft neu;
   was ab dann nicht mehr lesbar ist, findet der Agent nicht mehr. Bereits
   gelesener Text bleibt im Gesprächsverlauf der App — das kann taflux
   nicht zurückholen, und das gehört so in die Betriebsdokumentation.
4. **Woran erkennt taflux «Akteur = agent»?** Vorschlag: an der Art der
   Anmeldung (Token aus dem MCP-Plugin → `agent`; Session aus dem Editor →
   `human`), nie an einem Feld, das die App selbst setzt.
5. **Darf eine Person mehrere Apps verbinden?** *Empfehlung:* ja; jede
   Verbindung einzeln sichtbar und einzeln widerrufbar (Einstellungen →
   «Verbundene Apps»).
