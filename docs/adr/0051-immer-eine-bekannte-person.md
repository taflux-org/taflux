# ADR 0051 — taflux läuft nur mit einer bekannten Person: angemeldet oder im Modus für eine einzelne Person; ein Agent handelt immer im Auftrag einer Person

## Status

Accepted, 2026-11-27. Löst ab:
[ADR 0016](0016-einzelperson-ohne-idp.md) in zwei Punkten (der Modus für
eine einzelne Person ist an einem Agenten-Endpunkt verboten; über stdio
wird er übergangen) und in der Folge «Die Agenten-Endpunkte laufen ohne
Anmeldung»;
[ADR 0014](0014-rollen-je-bundle.md), Punkt 7, im Teil «Ohne Anmeldung …
gibt es dort keine Rollen»;
[`entwurf/anmeldung.md`](../graveyard/entwurf/anmeldung.md#tfx-b0a0562), Entscheide
1 (Betriebsart ohne Anmeldung als Vorgabe) und 3 (stdio läuft immer ohne
Anmeldung).

## Context

taflux hält fest, wer was bestätigt hat. Bis zu diesem Entscheid lief ein
Endpunkt auch ohne bekannte Person, an drei Stellen:

1. Das Editor-Backend (Akteur `human`, HTTP) ohne `TAFLUX_AUTH`,
   `TAFLUX_DEV_LOGIN` und `TAFLUX_SINGLE_PERSON_*`. Der Server startete,
   und niemand war angemeldet.
2. stdio: Der Server verwarf jede Anmeldung, auch den Modus für eine
   einzelne Person, und lief ohne Person.
3. Die Agenten-Endpunkte ohne OpenID Connect (OIDC, die Anmeldung beim
   Identity Provider des Kunden): Sie fragten als «der Akteur selbst», mit
   den Gruppen, in denen `schema/roles.md` den Akteur `agent` nennt.

Was ohne Person galt:

- **Keine Rollen.** Wer einen solchen Endpunkt erreichte, durfte in jedem
  Bundle schreiben, ändern, löschen und umbauen (ADR 0014, Punkt 7). Die
  Zugriffsprüfung erlaubte ohne Person jeden Aufruf (`authorize`,
  `knowledge-store/src/policy.ts`).
- **Kein Bestätigen.** Bestätigen braucht eine Person (ADR 0014).
- **`everyone` umfasste auch Aufrufer ohne Anmeldung.**
- **Keine Urheberin.** Der Commit nannte nur den Endpunkt als Autor.

Die Begründung dafür war: Wer taflux auf dem eigenen Rechner startet, hat
die Dateien ohnehin vor sich. ADR 0016 verbot den Modus für eine einzelne
Person an einem Agenten-Endpunkt mit der Begründung, eine feste Person an
einem Endpunkt, den jedes Programm auf dem Rechner erreicht, gäbe diesem
Programm ihre Rollen weiter.

Worauf es ankommt:

- Für einen Betrieb ohne Person gibt es keinen Anwendungsfall. Der Wert
  von taflux liegt darin, dass jede Änderung und jede Bestätigung einer
  Person zugeordnet ist.
- Ohne Rollen war der Endpunkt ohne Person der freizügigste von allen.
  Die Begründung von ADR 0016 übersah, dass dieselben Programme ohne
  Person schon **mehr** durften, als die Person mit ihren Rollen darf.
- ADR 0011, Punkt 2: Ein Agent handelt immer im Auftrag einer angemeldeten
  Person und sieht höchstens, was sie sehen darf.
- Nicht jeder Schreiber ist eine Person: Der Endpunkt «nur schreiben»
  (Profil `write-only`, zum Beispiel ein Kundenportal) ist ein Programm.
  Was er ablegt, landet in Quarantäne und wartet auf einen Menschen.
- Der Server schreibt auch selbst, ohne Anfrage von aussen: der
  Prüfzyklus, das Ablaufen der Quarantäne, der Indexdienst, die Übernahme
  aus dem Eingang, die Befehle `taflux demo init` und der Export.

### Out of Scope

- Mehrere Personen ohne Identity Provider regelt dieser Entscheid nicht.
- Ob ein Agent mit OIDC weniger sehen soll als seine Person, regelt dieser
  Entscheid nicht.
- Das Vier-Augen-Prinzip für Kanten und für das Stilllegen einer Regel
  regelt dieser Entscheid nicht.

## Decision

1. **Jeder Endpunkt läuft mit einer bekannten Person**: angemeldet über
   OIDC, in der Entwicklung über Dev-Login, oder im Modus für eine
   einzelne Person (`TAFLUX_SINGLE_PERSON_*`). Fehlt alles, startet der
   Server nicht und nennt die Variablen, die zu setzen sind (fail-closed).
2. **Im Modus für eine einzelne Person handelt ein Agenten-Endpunkt im
   Auftrag der Person, die in seiner Konfiguration steht.** Er liest, was
   sie lesen darf, und ändert nur, wo sie die Rolle dazu hat (ADR 0014,
   Punkt 6). Er bestätigt nie. Der Commit nennt sie wie bei OIDC (ADR
   0011, Punkt 2).
   - **Vorgabe:** dieselbe Person wie im Editor. Der Agent sieht dann
     alles, was sie sieht.
   - **System-User:** Soll der Agent weniger sehen, bekommt sein Endpunkt
     eine eigene Person, zum Beispiel `claude-agent` mit der Gruppe
     `agenten`. Sie liest nur Bundles, deren Lesergruppen `agenten`
     nennen, und ändert nur, wo `agenten` Maintainer ist. Dafür gibt es
     keinen eigenen Code: Es ist derselbe Modus mit anderen Werten
     (`compose.yaml`: `TAFLUX_AGENT_PERSON_*`).
3. **Den Modus für eine einzelne Person empfehlen wir nur für eine Demo
   oder einen Test.** Im Betrieb meldet ein Identity Provider die Personen
   an (OIDC, ADR 0011).
4. **stdio nimmt den Modus für eine einzelne Person an.** Ohne ihn startet
   stdio nicht. Dev-Login oder OIDC über stdio: Der Server startet nicht,
   statt die Angabe wie bisher still zu verwerfen.
5. **Ausnahme: der Endpunkt «nur schreiben»** (Profil `write-only`).
   Er startet weiterhin ohne Person, mit der Pflicht-Client-ID
   (`TAFLUX_CLIENT_ID`). Begründung: Er liest nichts, und alles, was er
   ablegt, liegt in Quarantäne, bis eine Person es freigibt; diese
   Freigabe nennt eine Person.
6. **Die Läufe des Servers selbst bleiben ohne Person**: Prüfzyklus,
   Ablaufen der Quarantäne, Indexdienst, Übernahme aus dem Eingang,
   `taflux demo init`, Export. Sie sind keine Endpunkte, an die jemand von
   aussen kommt. Die Bibliothek behält darum ihre Behandlung von «keine
   Person» (zum Beispiel: ohne Person wird kein Datensatz «zuletzt
   geändert von» geschrieben).
7. **Die Zugriffsprüfung lehnt einen Aufruf ohne Person ab**, statt ihn zu
   erlauben (fail-closed), ausser am Endpunkt «nur schreiben». Die Prüfung
   ist ein eigener Schritt vor der Rollenprüfung (`personUnknown` in
   `policy.ts`). Nach Punkt 1 erreicht heute kein anderer Endpunkt diese
   Stelle; sie bleibt als Prüfung für einen künftigen Aufrufweg stehen,
   mit Test.
8. **Tests:** Jeder Server in den Tests bekommt eine Person; der Server
   verlangt sie. Tests, die das Verhalten eines Endpunkts ohne Person
   prüften, werden gestrichen, nicht umgekehrt geprüft. Das weicht bewusst
   von [`arbeitsweise.md`, «Umgang mit
   Tests»](../arbeitsweise.md#tfx-277dd97) ab (Entscheid des Nutzers,
   2026-11-27): Der Betrieb ohne Person ist abgeschafft, nicht eine Regel
   darin. Ein Test prüft, dass der Server ohne Person mit Fehlermeldung
   nicht startet. Ausgenommen sind die Tests zu Punkt 5, 6 und 7 sowie der
   Test zu ADR 0050, Punkt 4.
9. **Der Editor bleibt unverändert.** Er kann weiterhin ohne Person
   dastehen, wenn das Backend nicht erreichbar ist oder eine ältere
   Version antwortet; seine Anzeige für diesen Fall bleibt.

## Considered Options

- **Betrieb ohne Person beibehalten (bisher):** verworfen. Kein
  Anwendungsfall; ohne Person galten keine Rollen, und Änderungen hatten
  keine Urheberin.
- **Ein System-User als einzige Lösung für Agenten ohne OIDC:** nicht als
  Vorgabe gewählt. Bei einer Person allein gibt es nur einen Menschen,
  und der Agent arbeitet für ihn. Als Vorgabe müsste die Person ihm vor
  dem ersten Schreiben in jedem Bundle eine Rolle geben. Er bleibt als
  Einstellung möglich (Punkt 2).
- **Auch den Endpunkt «nur schreiben» an eine Person binden:** verworfen.
  Ein Programm wie ein Kundenportal müsste Tokens beim Identity Provider
  holen; die Quarantäne schützt schon, was es ablegt.
- **Die Tests ohne Person umgekehrt prüfen statt streichen:** verworfen
  (Punkt 8).

## Consequences

- Jede Änderung über einen Endpunkt, ausser über den Endpunkt «nur
  schreiben», nennt eine Person. `everyone` heisst nur noch: jede bekannte
  Person.
- Im Modus für eine einzelne Person liest ein Programm, das den
  Agenten-Port erreicht, alles, was die Person dieses Endpunkts lesen
  darf (bisher nur `everyone`). Es schreibt nur noch, wo sie die Rolle hat
  (bisher überall). Die Ports hängen darum nur an `127.0.0.1`; wer sie ins
  Netz öffnet, braucht einen Identity Provider.
- Wer taflux lokal über stdio startet, muss eine Person nennen: ein Schritt
  mehr beim Einrichten.
- Neu zu entscheiden, wenn ein Programm ausser dem Endpunkt «nur
  schreiben» ohne Person schreiben muss.

## References

- `packages/mcp-server/src/server.ts` (`assertKnownPerson`, `readSignIn`,
  `readSinglePerson`, `buildServer`, stdio in `main`)
- `packages/mcp-server/src/http.ts` (`createHttpApp`)
- `packages/knowledge-store/src/policy.ts` (`personUnknown`)
- `compose.yaml` (`x-agent-person`), `compose.idp.yaml`
- Tests: `packages/mcp-server/test/single-person.test.ts`,
  `packages/knowledge-store/test/policy-cases/call.json`,
  `packages/mcp-server/test/compose-idp.test.ts`
- ADR 0011, ADR 0014, ADR 0016, ADR 0050
- [`entwurf/anmeldung.md`](../graveyard/entwurf/anmeldung.md#tfx-b0a0562),
  [`graveyard/entwurf/agent-im-auftrag.md`](../graveyard/entwurf/agent-im-auftrag.md)
