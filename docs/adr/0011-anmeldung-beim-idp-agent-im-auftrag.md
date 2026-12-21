# ADR 0011 — Anmeldung beim IdP des Kunden; ein Agent handelt immer im Auftrag einer Person

## Status

Accepted, 2026-11-17. Punkt 3 präzisiert durch ADR 0012 (nach dem
Versuch: Keycloak nimmt Apps in der Grundeinstellung nicht selbst auf;
Apps trägt ein Administrator ein). Punkt 9 superseded by ADR 0017
(2026-11-18): Includes gibt es nicht mehr, also auch keine Prüfung nach
Gruppennamen.

## Context

taflux kennt bisher zwei Akteure, die der Server setzt: `human` (der
Editor) und `agent` (ein Endpunkt für Sprachmodelle). Wer genau fragt,
weiss taflux nicht. Mit dem Leserkreis je Bundle (ADR 0009, ADR 0010)
braucht es Personen und ihre Gruppen.

Worauf es dabei ankommt:

- **Kein eigener Benutzerbestand** (Konzept): Personen und Gruppen pflegt
  der Kunde in seinem Identity Provider (IdP), zum Beispiel Microsoft
  Entra ID oder Keycloak.
- **Zwei Arten von Clients.** Der Editor läuft im Browser. Agenten laufen in
  Apps wie Claude Desktop oder LibreChat und sprechen MCP (Model Context
  Protocol). Die App öffnet für die Anmeldung einmal ein Browserfenster,
  danach schickt sie bei jeder Anfrage ein Access Token mit.
- **Nicht jeder IdP nimmt Apps ohne Administrator auf.** Keycloak kann
  Clients selbst registrieren lassen (Dynamic Client Registration); Entra ID
  nach heutigem Wissen nicht.
- **Gruppen im Token veralten**, bis das Token abläuft.
- **Entra ID schickt Gruppen als Kennungen (GUIDs)** und bei sehr vielen
  Gruppen (über 200) gar keine.
- **Entwicklung und Tests** sollen ohne IdP laufen; eine Vorführung des
  echten Anmeldeablaufs soll ohne grossen Aufwand gehen.
- Die Prüfung der Zustandswechsel (`assertStateTransition`) kennt genau
  zwei Akteur-Spalten, `human` und `agent`, und gehört zu den
  sicherheitskritischen Stellen ([`arbeitsweise.md`, «Sicherheitskritische Stellen»](../arbeitsweise.md#tfx-4f13e81)).

### Out of Scope

- Rollen (Repo-Owner, Contributor, Kuration) und wer schreiben oder
  bestätigen darf, regelt dieser Entscheid nicht.
- Dienstkonten (ein Agent ohne Person dahinter) regelt dieser Entscheid
  nicht.
- SAML regelt dieser Entscheid nicht.
- Die Abfrage von Gruppen über Microsoft Graph bei sehr vielen Gruppen
  regelt dieser Entscheid nicht ([`further_dev/microsoft-graph-gruppen.md`](../further_dev/microsoft-graph-gruppen.md)).

## Decision

1. **Der Editor ist ein gewöhnlicher OIDC-Client (Relying Party) des IdP
   des Kunden.** Der IdP meldet die Person an und stellt die Tokens aus;
   taflux prüft sie und legt eine Session an. Für den Editor stellt taflux
   keine eigenen Tokens aus. Die Anmeldung baut auf better-auth auf, mit
   abgeschalteter Anmeldung über Passwort.
2. **Ein Agent handelt immer im Auftrag einer angemeldeten Person.** Er
   sieht höchstens, was sie sehen darf. Was er ablegt, trägt in git die
   Person als Autorin und im Commit-Text die Vermerke
   `Taflux-Actor: agent` und `Taflux-Client: <App>`. Bestätigen kann er
   nichts; einen Eintrag `human:<id>` erzeugt nur der Bestätigungsweg.
3. **Für Agenten werden zuerst die Tokens des IdP direkt verwendet**, wo der
   IdP Apps selbst aufnehmen kann. Wo nicht (nach heutigem Wissen Entra
   ID), stellt taflux über das MCP-Plugin von better-auth eigene Tokens für
   die App aus und leitet die Anmeldung zum IdP weiter.
4. **Person und Akteur bleiben getrennt.** Die Person sagt, wer fragt; der
   Akteur sagt, ob sie selbst handelt (`human`) oder ihr Agent (`agent`).
   Der Akteur folgt aus der Art der Anmeldung (Session des Editors oder
   Token einer App), nie aus einer Angabe der App. Die Akteur-Spalten der
   Zustandswechsel bleiben zwei.
5. **Gruppen kommen aus dem Token.** Heissen sie im IdP gleich wie in den
   Manifesten, braucht es keine Zuordnung; sonst übersetzt
   `schema/roles.md` (z. B. Entra-GUID → taflux-Gruppe).
6. **Ein Access Token gilt 10 Minuten** und wird danach erneuert; dabei
   kommen die Gruppen frisch vom IdP.
7. **Der Leserkreis steht nur im Manifest jedes Bundles** (`readers`). Die
   Einstellungen im Editor lesen und schreiben ihn dort, jede Änderung ist
   ein Commit. Es gibt keine zweite Zuordnung Gruppe → Bundle.
8. **`everyone` heisst «jede angemeldete Person dieses taflux»**, ohne
   Pflege im IdP.
9. **Includes werden nach Gruppennamen geprüft**, sobald die Gruppen aus dem
   IdP kommen: Jede Lesegruppe des einschliessenden Bundles muss im
   Leserkreis des eingeschlossenen stehen (oder dort `everyone`). Die
   Mitglieder einer Gruppe kennt taflux dann nicht mehr.
10. **Entwicklung und Tests: ein Dev-Login in taflux** (Person aus einer
    Liste wählen), nur mit `TAFLUX_DEV_LOGIN=1`; er verweigert den Start,
    wenn zugleich ein echter IdP eingerichtet ist. **Vorführung des echten
    Anmeldeablaufs: Rauthy im Container**, mit einem Skript gefüllt.

## Considered Options

**taflux als «Broker» für alle Clients**, also eigene Tokens auch für den
Editor. Verworfen: Für den Browser bringt es nichts, was eine Session nicht
schon leistet, und es wäre ein eigener Anmeldeserver mehr zu sichern.

**Ein eigener kleiner IdP in taflux für Demo und Entwicklung.** Verworfen:
Anmeldecode, den wir pflegen und absichern müssten, nur für die Demo.

**Keycloak für Demo und Entwicklung.** Verworfen auf Wunsch des Nutzers:
zu viel Aufwand für diesen Zweck.

**Pocket ID für die Demo.** Klein und einfach, kennt aber nur Passkeys. Für
eine Vorführung, in der man zwischen zehn Personen wechselt, unpraktisch.

**Regelmässiger Import aller Personen und Gruppen aus dem IdP** (SCIM oder
Microsoft Graph). Erst nötig, wenn taflux Gruppen kennen muss, ohne dass
jemand angemeldet ist. Hiesse eine zweite Kopie, die veraltet.

**Der Agent als Autor in git, die Person nur im Commit-Text.** Verworfen:
Wer den Auftrag gab, verantwortet die Ablage.

**Eine Zuordnung Gruppe → Bundle in den Einstellungen statt im Manifest.**
Verworfen: zwei Orte für dieselbe Regel; der Leserkreis zöge nicht mehr mit
dem Bundle um, und die Prüfung der Includes beim Commit fiele weg.

## Consequences

- Personen gibt es in taflux nur als Kopie dessen, was der IdP liefert
  (Tabellen von better-auth, ohne Passwörter).
- Wer im IdP aus einer Gruppe entfernt wird, behält den Zugriff höchstens
  bis zur nächsten Erneuerung des Tokens (10 Minuten).
- Ob die Tokens eines IdP für MCP-Apps direkt reichen, ist je IdP zu prüfen;
  das Ergebnis entscheidet, ob taflux für Agenten einen eigenen
  Anmeldeserver betreibt.
- Text, den ein Agent schon gelesen hat, bleibt im Gesprächsverlauf seiner
  App, auch wenn die Person danach den Zugriff verliert. Das kann taflux
  nicht zurückholen.
- Bei Entra ID mit Personen in sehr vielen Gruppen fehlt die Gruppenliste
  im Token; ohne die Erweiterung über Microsoft Graph sieht eine solche
  Person nur, was für `everyone` ist. Neu zu entscheiden, wenn ein Kunde
  das braucht.
- Neu zu entscheiden, wenn ein Kunde SAML verlangt oder wenn Dienstkonten
  über MCP gebraucht werden.

## References

- Entwürfe: [`graveyard/entwurf-meilenstein-5-v1.md`](../graveyard/entwurf-meilenstein-5-v1.md) §4.5, §5 (Schritt 3), §8
  (Fragen 10 bis 16); [`graveyard/entwurf/agent-im-auftrag.md`](../graveyard/entwurf/agent-im-auftrag.md);
  [`entwurf/demo-ingenieurbuero.md`](../graveyard/entwurf/demo-ingenieurbuero.md);
  [`further_dev/microsoft-graph-gruppen.md`](../further_dev/microsoft-graph-gruppen.md)
- Code (heutige Akteure): `packages/knowledge-store/src/bundles.ts`
  (`RoleRegistry`, `KNOWN_PRINCIPALS`), `packages/mcp-server/src/tools/context.ts`
- better-auth, MCP-Plugin: <https://better-auth.com/docs/plugins/mcp>
- LibreChat, MCP mit OAuth: <https://librechat.ai/docs/features/mcp>
- Microsoft, Gruppen im Token und Overage:
  <https://learn.microsoft.com/en-us/security/zero-trust/develop/configure-tokens-group-claims-app-roles>
- ADR 0009, ADR 0010
