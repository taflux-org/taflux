# ADR 0016 — Einzelperson: eine Person allein arbeitet ohne Identity Provider, festgelegt in der Konfiguration des Servers

## Status

Accepted, 2026-11-18. Seit ADR 0030 (2026-11-20) läuft auch die
Einzelperson mit PostgreSQL, also mit Docker; der Modus selbst bleibt.

In Teilen abgelöst durch [ADR 0051](0051-immer-eine-bekannte-person.md)
(2026-11-27): An einem Agenten-Endpunkt und über stdio ist der Modus jetzt
erlaubt; der Agent handelt im Auftrag der Person, die in seiner
Konfiguration steht. Die Folge «Die Agenten-Endpunkte laufen ohne
Anmeldung» gilt nicht mehr. Den Modus empfehlen wir seither nur für eine
Demo oder einen Test; im Betrieb meldet ein Identity Provider an.

## Context

Seit ADR 0014 geht Bestätigen nur mit einer angemeldeten Person. Die
Bestätigung hält fest, welche Person einen Abschnitt geprüft hat, und
nur bestätigte Abschnitte mit bestätigter Klassifizierung kommen in einen
filternden Raum wie `cloud`.

Angemeldet wird über einen Identity Provider (IdP, zum Beispiel Keycloak
oder Rauthy; ADR 0011) oder in der Entwicklung über Dev-Login. Dev-Login
lässt jeden jede Person auswählen und ist darum nie für den Betrieb.

Eine Person, die taflux für sich allein betreibt, hat keinen IdP und will
keinen betreiben. Ohne Anmeldung kann sie schreiben und importieren, aber
nie bestätigen. Damit bleibt der Raum `cloud` leer, und taflux taugt für
sie nicht.

Worauf es dabei ankommt:

- **Der Name in einer Bestätigung muss stimmen.** Bis ADR 0014 stand ein
  Name als `operator` in `schema/repo.md`, und jede Person am Editor
  konnte ihn mit einem Werkzeug setzen (`set_operator`). Das war eine
  Behauptung ohne Prüfung und wurde darum entfernt.
- **Wer den Server startet, hat die Dateien ohnehin vor sich.** Bei einer
  Person allein ist das dieselbe Person, die am Editor arbeitet.
- **Kein Agent darf als Person handeln** (ADR 0011, ADR 0014).

### Out of Scope

- Mehrere Personen ohne IdP regelt dieser Entscheid nicht.
- Wie eine Person ihre Rollen bekommt, regelt ADR 0014; dieser Entscheid
  ändert daran nichts.

## Decision

Wir bauen einen Modus «Einzelperson» (Single-Person Mode):

- Wer den Server startet, nennt die Person in drei Umgebungsvariablen:
  `TAFLUX_SINGLE_PERSON_ID` (Kennung, wird zu `human:<id>` in jeder
  Bestätigung), `TAFLUX_SINGLE_PERSON_NAME` und
  `TAFLUX_SINGLE_PERSON_GROUPS` (ihre Gruppen, durch Komma getrennt).
- Das Editor-Backend nimmt diese Person bei jeder Anfrage als angemeldet.
  Es gibt keine Anmeldeseite und kein «Abmelden»; der Editor sagt in den
  Einstellungen, dass die Person in der Konfiguration steht.
- Für sie gelten die Rollen der Bundles wie für jede Person (ADR 0014).
  Sie bekommt keine Rechte dazu.
- Kein Werkzeug liest oder ändert die Person.
- Der Server startet nicht (fail-closed):
  - zusammen mit Dev-Login oder einem IdP;
  - an einem Agenten-Endpunkt;
  - wenn eine der drei Angaben fehlt oder die Kennung andere Zeichen
    enthält als Kleinbuchstaben, Ziffern, `.`, `_` und `-`.
- Über stdio wird der Modus übergangen, wie jede Anmeldung.

## Considered Options

- **Rauthy mit einem einzigen Benutzer:** verworfen für eine Person
  allein. Es ist ein zusätzlicher Dienst mit eigenen Schlüsseln und eigener
  Sicherung, nur damit eine Person sich selbst bestätigt, dass sie sie ist.
- **`operator` zurückbringen:** verworfen. Der Name wäre wieder zur
  Laufzeit über ein Werkzeug setzbar, von jeder Person am Editor.
- **Bestätigen ohne Anmeldung wieder erlauben, mit einem festen Namen
  wie `human:unnamed`:** verworfen. Die Bestätigung nennte niemanden, und
  der Export würde eine Prüfung behaupten, die niemandem zuzuordnen ist.

## Consequences

- Eine Person allein kann bestätigen; der Raum `cloud` bekommt Inhalt.
- Wer an den Editor-Port kommt, arbeitet als diese Person. Der Port hängt
  darum nur am Loopback des Rechners (`127.0.0.1`), wie im Compose
  vorgesehen. Wird er ins Netz geöffnet, ist der Modus falsch gewählt;
  dann gehört ein IdP davor.
- Die Agenten-Endpunkte laufen ohne Anmeldung. Sie lesen darum die
  Bundles mit dem Leserkreis `everyone` und die Bundles einer Gruppe, in der
  `schema/roles.md` den Akteur `agent` als Mitglied nennt.
- Neu zu entscheiden, sobald eine zweite Person dazukommt: dann ein IdP.

## References

- `packages/mcp-server/src/server.ts` (`readSinglePerson`)
- `packages/mcp-server/src/http.ts` (`registerSinglePersonRoutes`)
- `packages/editor/src/lib/sign-in.ts`, `panels/SettingsModal.tsx`
- Tests: `packages/mcp-server/test/single-person.test.ts`,
  `packages/editor/test/sign-in.test.tsx`
- ADR 0011, ADR 0014
