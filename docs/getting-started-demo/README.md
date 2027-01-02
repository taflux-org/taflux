# taflux vorführen: vier Aufbauten

Vier Anleitungen, von klein nach gross. Jede läuft auf einem Mac mit
Docker und zeigt einen Einsatz von taflux, inklusive Sicherung in einen
Ordner (zum Beispiel eine externe Festplatte) und in S3 (verschlüsselt,
zum Beispiel bei Infomaniak).

> [!CAUTION]
> **ACHTUNG: So wie beschrieben sind diese Aufbauten unverschlüsselt und nur für einen einzigen
> Rechner gedacht.**
>
> Alle Adressen sprechen HTTP ohne Verschlüsselung. Die Ports hängen darum
> nur an `127.0.0.1`. **Diese Ports nie im Netz freigeben**, auch nicht «nur
> kurz» im Firmennetz: Wer mitliest, sieht geheime Texte, Passwörter und
> Tokens.
>
> Sobald andere Rechner zugreifen, ist HTTPS Pflicht. Dafür ist
> verantwortlich, wer taflux betreibt. Was es braucht:
> [Set up HTTPS](../technical/guides/set-up-https.md) (Englisch).

| Datei | Für wen | Anmeldung | Wissen | Cloud-Agent | Quarantäne |
| --- | --- | --- | --- | --- | --- |
| [01-entwicklung.md](01-entwicklung.md) | Entwicklerin, Entwickler | Dev-Login (Person aus einer Liste) | Demo «Ingenieurbüro» | – | – |
| [02-einzelperson.md](02-einzelperson.md) | eine Person allein | Modus «Einzelperson» (ADR 0016), ohne IdP | leer, dann Beispiel-Markdown importiert und wieder gelöscht; oder die Demo «Ingenieurbüro» für eine Person (2b) | ja | – |
| [03-mini-firma-rauthy.md](03-mini-firma-rauthy.md) | Firma mit drei Personen | Rauthy (Identity Provider, IdP) | leer, zwei Bundles | nein | nein |
| [04-kmu-keycloak.md](04-kmu-keycloak.md) | KMU mit eigener IT | Keycloak (steht für den IdP, den die Firma schon hat) | Demo «Ingenieurbüro», zehn Personen | ja | ja (Kundenportal) |
| [05-demo-szenarien.md](05-demo-szenarien.md) | wer die grosse Demo vorführt | Rauthy | grosse Demo «Ingenieurbüro», Szenarien Schritt für Schritt | ja | – |

**Zwischen Aufbauten wechseln:** [wechsel-mini-einzelperson.md](wechsel-mini-einzelperson.md)
(Mini-Firma mit Rauthy und Einzelperson, hin und zurück).

**Zuerst immer [00-vorbereitung.md](00-vorbereitung.md):** Schritt 0
(keine Ports belegt, keine Container laufen), was auf dem Mac installiert
sein muss, die Modelle für die Suche und das Einrichten von S3.

**Getrennte Daten je Aufbau.** Jede Anleitung hat ihre eigene
Umgebungsdatei (`.env.einzelperson`, `.env.mini`, `.env.kmu`, `.env.team`), ihren
eigenen Compose-Projektnamen (`-p`) und ihren eigenen Ordner unter
`daten/`. So stören sich die Aufbauten nicht, und man kann zwischen ihnen
wechseln. Gleichzeitig laufen können sie nicht: Alle brauchen die Ports
8848 bis 8850.

**Stand.** Mit Docker auf einem Mac laufen die Einzelperson (02), die
Mini-Firma mit Rauthy (03) und die grosse Demo mit Rauthy (05). Noch nie mit Docker gestartet sind Keycloak
und das Kundenportal (04, `compose.keycloak.yaml`, `compose.portal.yaml`).
Der Ablauf von 04 ist mit Servern von Hand durchgelaufen, Anleitung 01 bis
auf S3. Das Backup nach S3 ist in keinem Aufbau ausprobiert. Was ein Test
ohne Docker an den Compose-Dateien prüfen kann, prüft
`packages/mcp-server/test/compose-idp.test.ts`. Abschnitte, die besonders
unsicher sind, tragen den Hinweis **Noch nie gelaufen**.

**Hilfsmittel in diesem Ordner:**

| Datei | wozu |
| --- | --- |
| `neue-wissensbasis.sh` | legt eine leere Wissensbasis an (git, vier Schema-Dateien, allgemeiner Eingang) — 02, 03 |
| `beispiel-markdown/` | vier erfundene Notizen eines Beratungsbüros zum Importieren — 02, 03 |
| `umgebung-team.sh` | legt die Umgebungsdatei der grossen Demo an — 05 |
| `mcp-aufruf.mjs` | ruft ein Werkzeug eines Endpunkts auf, wie ein Agent — 02, 04 |
| `portal-notiz.mjs` | liefert eine Notiz ab wie ein Kundenportal (Quarantäne) — 04 |

**HTTP und HTTPS.** Alle Adressen in den Anleitungen sind
`http://localhost…` oder `http://….localhost…`. Das genügt auf einem
einzigen Rechner; für andere Rechner:
[Set up HTTPS](../technical/guides/set-up-https.md) (Englisch). Chrome
behandelt beide Adressen als sicher. Andere Browser
(Safari, Firefox) lösen Namen wie `rauthy.localhost` zum Teil nicht auf:
Für die Anleitungen 03 und 04 **Chrome** nehmen.
