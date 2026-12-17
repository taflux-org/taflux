# ADR 0012 — Agenten: taflux prüft die Tokens des IdP selbst; welche Empfänger gelten

## Status

Accepted, 2026-11-17. Präzisiert ADR 0011, Punkt 3, nach dem Versuch mit
Keycloak und Rauthy (Block 4 in [`entwurf/anmeldung.md`](../graveyard/entwurf/anmeldung.md)).

**Geändert (2026-11-17, abends): Punkte 3 und 4 entfallen, nur noch
der Regelfall.** Rauthy kann taflux doch als Empfänger eintragen: am
Client das Feld `default_aud` («Audiences that are always added to this
client's tokens») auf den Agenten-Endpunkt setzen, z. B.
`http://localhost:8849/mcp`. Im Versuch stand danach im Access Token
`aud` = `["taflux-versuch","http://localhost:8849/mcp"]`, und taflux
nahm es im Regelfall (Punkt 2) an. Die Annahme unten, Rauthy trage nur
die App als Empfänger ein, war **falsch**. Damit braucht es die Ausnahme
nicht; sie war schwächer als der Regelfall. **Entschieden: entfernt.**
`TAFLUX_OIDC_ACCEPTED_AUDIENCES` gibt es nicht mehr; ist die Variable
gesetzt, startet taflux nicht (damit niemand glaubt, die Apps darauf
seien zugelassen). Ein IdP, der taflux nicht als Empfänger eintragen
kann, geht nur über Weg B. Beleg: [`entwurf/anmeldung.md`](../graveyard/entwurf/anmeldung.md), «Zweiter
Versuch mit Rauthy». Die Punkte 3 und 4 und die Abschnitte darunter
bleiben als Geschichte stehen.

## Context

### Wer beteiligt ist: Person, App, Dienst

Bei jeder Anfrage eines Agenten an taflux spielen drei Beteiligte mit:

| Wer | Beispiel | Was er tut | Beim IdP eingetragen als |
| --- | --- | --- | --- |
| **Person** | Andrea | gibt den Auftrag; ihre Gruppen bestimmen, was sie lesen darf | Benutzerin, mit Gruppen |
| **App** | Claude Desktop, LibreChat, Cursor, ein eigenes Agenten-Skript | das Programm, das sich im Namen der Person mit taflux verbindet; darin arbeitet das KI-Modell | **Client**, mit eigener Kennung (`client_id`) |
| **Dienst** | taflux (ein Agenten-Endpunkt, z. B. `http://localhost:8849/mcp`) | prüft das Token und antwortet | gar nicht, oder nur als Empfänger im Token |

Der Ablauf: Die App schickt die Person zum Anmelden zum IdP (Identity
Provider, z. B. Keycloak oder Rauthy). Der IdP gibt der App ein **Access
Token** für die Person. Die App schickt dieses Token bei jeder Anfrage an
taflux mit (`Authorization: Bearer …`). taflux prüft das Token und weiss
dann, wer fragt und in welchen Gruppen sie ist.

Ein «Agent» ist in diesem Bild die App samt dem KI-Modell darin. Für den
IdP und für taflux zählt nur die App, also der Client.

### Was ein Token sagt

Ein Access Token ist ein signierter Text (JWT). taflux liest daraus:

- **Aussteller** (`iss`): welcher IdP es ausgestellt hat;
- **Empfänger** (`aud`, «audience»): für wen es gedacht ist;
- **Person** (`sub`) und ihre **Gruppen** (`groups`);
- **Ablauf** (`exp`).

Der Empfänger ist der wichtigste Schutz: Er verhindert, dass ein Token,
das für einen anderen Dienst ausgestellt wurde, bei taflux gilt — auch
wenn beide demselben IdP vertrauen.

### Was der Versuch gezeigt hat (2026-11-17)

| | Keycloak 26.6 | Rauthy 0.37 (`LOCAL_TEST`) |
| --- | --- | --- |
| App meldet sich selbst beim IdP an (ohne Administrator) | nein (Grundeinstellung) | ja, eine je Stunde und Adresse |
| Signatur für taflux prüfbar | ja (RS256) | ja (EdDSA) |
| Gruppen im Token | ja | ja, mit Scope `groups` |
| Empfänger im Token | was der Administrator einstellt (Audience Mapper), z. B. taflux | immer die App (`client_id`) |
| Angabe `resource` der App (RFC 8707) beachtet | nein | nein |

Worauf es dabei ankommt:

- Bei **Keycloak** kann der Empfänger taflux sein. Das ist der sichere
  Fall.
- Bei **Rauthy** ist der Empfänger immer die App. Eine Einstellung für
  einen anderen Empfänger haben wir nicht gefunden. Streng geprüft lehnt
  taflux jedes Rauthy-Token ab.
- Nimmt taflux die App als Empfänger an, kann taflux nicht mehr
  unterscheiden, ob das Token für taflux gedacht war oder für etwas
  anderes, das dieselbe App tut.
- Weg B (taflux stellt den Apps eigene Tokens aus, better-auth als
  Anmeldeserver) löst das sauber, ist aber deutlich mehr Arbeit und ein
  eigener Anmeldeserver mehr zu sichern.

### Out of Scope

- Weg B (eigene Tokens von taflux für Apps). Bleibt möglich, wenn Apps
  sich selbst anmelden sollen.
- Microsoft Entra ID (noch nicht versucht).
- Wie lange ein Token gilt und wie die App es erneuert: Sache des IdP und
  der App (ADR 0011: 10 Minuten).

## Decision

1. **Ein Agenten-Endpunkt prüft die Access Tokens des IdP selbst** (Weg
   A), mit `TAFLUX_AUTH=oidc`: Signatur mit den öffentlichen Schlüsseln
   des IdP (nur asymmetrische Verfahren), Aussteller, Empfänger, Ablauf.
   Er fragt dafür nicht bei jeder Anfrage den IdP.
2. **Empfänger, Regelfall: genau dieser Endpunkt**,
   `<TAFLUX_PUBLIC_URL>/mcp`. Der Administrator stellt das beim IdP fest
   ein (Keycloak: Audience Mapper am Client der App; Rauthy:
   `default_aud` am Client). Weitere Empfänger im Token stören nicht.
3. *(Entfallen 2026-11-17, siehe Status.)* **Empfänger, Ausnahme: eine App, die der Betreiber ausdrücklich
   freigibt**, mit `TAFLUX_OIDC_ACCEPTED_AUDIENCES=<client_id> …`. Für
   IdPs, die taflux nicht als Empfänger eintragen können (Rauthy). Ohne
   diese Angabe gilt nur der Regelfall.
4. *(Entfallen 2026-11-17, siehe Status.)* **Regel für die Ausnahme: ein eigener Client je App, nur für taflux.**
   Für jedes Programm, das mit taflux arbeiten soll, legt der Administrator
   beim IdP einen eigenen Client an (z. B. `taflux-claude-desktop`,
   `taflux-librechat`). Das Programm benutzt diesen Client nur für die
   Verbindung zu taflux. Nur diese Kennungen kommen auf die Liste. Alle
   Personen teilen sich den Client; die Tokens unterscheiden sich durch
   die Person (`sub`).
5. **Apps trägt ein Administrator beim IdP ein.** Apps, die sich selbst
   anmelden, bekommen eine zufällige Kennung (bei Rauthy `dyn$…`) und
   stehen nicht auf der Liste; ihre Tokens lehnt taflux ab. Wer das will,
   braucht Weg B.
6. **Der Aussteller darf sich um einen Schrägstrich am Ende von der
   Discovery-Adresse unterscheiden** (Rauthy: `…/auth/v1/`); das Token
   muss ihn genau so tragen, wie der IdP ihn nennt. Jeder andere
   Unterschied: taflux startet nicht.

## Considered Options

**Nur der strenge Regelfall (keine Ausnahme).** Am sichersten, aber
Rauthy ginge für Agenten gar nicht.

**Jedes Token des IdP annehmen, egal für wen** (kein Empfänger-Abgleich).
Verworfen: Jeder Dienst, der demselben IdP vertraut und ein Token
bekommt, könnte damit bei taflux als die Person lesen und schreiben.

**Die App als Empfänger ohne Liste** (jede `client_id` des IdP).
Verworfen: dieselbe Lücke, nur etwas kleiner.

**Für Rauthy-Kunden gleich Weg B.** Sauber, aber viel Arbeit für einen
Fall, den die Liste mit klarer Regel abdeckt. Bleibt der Weg, wenn Apps
sich selbst anmelden sollen.

## Consequences

- Mit Keycloak ändert sich nichts: streng, Empfänger = taflux.
- Mit Rauthy gehen Agenten, wenn der Betreiber die Apps einträgt und
  freigibt. Er muss die Regel aus Punkt 4 einhalten; taflux kann sie
  nicht prüfen. Hält er sie nicht ein (z. B. LibreChat benutzt
  denselben Client auch für die eigene Anmeldung), kann jeder, der ein
  Token dieser App in die Hand bekommt, damit bei taflux als die Person
  arbeiten.
- Beispiel, warum die Regel zählt: LibreChat meldet seine Benutzer selbst
  über Rauthy an, mit einem Client `librechat`. Stünde `librechat` auf
  der Liste, gälte jedes LibreChat-Anmeldetoken auch bei taflux. Mit
  einem eigenen Client `taflux-librechat`, den LibreChat nur in seiner
  Verbindung zu taflux einsetzt, gehen dessen Tokens nur an taflux.
- Jede App braucht beim IdP einen Eintrag durch einen Administrator.
- Neu zu entscheiden, wenn Apps sich selbst anmelden sollen (Weg B) oder
  wenn Rauthy einen eigenen Empfänger erlaubt (dann zurück zum
  Regelfall).

## References

- Versuch und Ergebnisse: [`entwurf/anmeldung.md`](../graveyard/entwurf/anmeldung.md) («Ergebnis des
  Versuchs mit Keycloak», «… mit Rauthy», «Weg A»);
  `docker/auth/README.md`; `docker/auth/versuch/versuch.mjs`
- Code: `packages/mcp-server/src/auth/agent-tokens.ts`,
  `packages/mcp-server/src/server.ts` (`readSignIn`); Tests:
  `packages/mcp-server/test/agent-tokens.test.ts`
- Betrieb: `INSTALL.md`, «Agenten-Endpunkt mit Tokens des IdP»
- RFC 8707 (Resource Indicators): <https://www.rfc-editor.org/rfc/rfc8707>
- RFC 9728 (Protected Resource Metadata): <https://www.rfc-editor.org/rfc/rfc9728>
- ADR 0011
