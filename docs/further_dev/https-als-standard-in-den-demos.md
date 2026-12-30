# HTTPS als Standard in den Demos

Stand: Idee, nicht entschieden, nicht gebaut.

## Heute

- `docker compose up` startet taflux ohne Verschlüsselung. Die Ports sind nur auf dem eigenen Rechner erreichbar
  (`127.0.0.1`).
- `compose.https.yaml` schaltet HTTPS für die drei Eingänge ein, `compose.rauthy-https.yaml` für Rauthy. Anleitung:
  [Set up HTTPS](../technical/guides/set-up-https.md) (Englisch).
- Die Anleitungen in `docs/getting-started-demo/` verwenden `http://`. In der Anleitung 03 (Rauthy) ist HTTPS ein
  freiwilliger Zusatz.
- Die Installation bei Infomaniak läuft immer mit HTTPS.

## Idee

Die Demos laufen von Anfang an mit HTTPS, und die Anleitungen nennen nur noch `https://`-Adressen.

**Dafür spricht:**

- Demo und echter Betrieb verhalten sich gleich. Fehler mit Zertifikaten und Adressen fallen schon in der Demo auf.
- Niemand öffnet aus Versehen einen Aufbau ohne Verschlüsselung für andere Rechner.

**Dagegen spricht:**

- Der erste Start wird länger: Zertifikat erzeugen, ihm auf dem Rechner vertrauen, Browser neu starten.
- Agenten-Apps vertrauen dem eigenen Zertifikat nicht von selbst (`NODE_EXTRA_CA_CERTS`).

## Was zu bauen wäre

1. Anleitungen 02 und 03 auf HTTPS umstellen, mit `docker/https/test-certificate.sh` als erstem Schritt.
2. Rauthy: Die Clients brauchen die `https://`-Adressen des Editors und der Endpunkte. In der Anleitung trägt man sie
   heute von Hand nach. Prüfen, ob `docker/auth/rauthy/fill-demo.mjs` mit `TAFLUX_EDITOR_URL` das schon übernehmen kann.
3. Keycloak und Kundenportal: Für beide gibt es noch keine Datei mit HTTPS. Ohne sie bleibt die Anleitung 04 bei HTTP.
4. Entscheiden, ob `compose.yaml` allein weiterhin ohne HTTPS startet. HTTPS auch dort widerspräche
   [ADR 0115](../adr/0115-https-for-the-gateways-in-a-compose-file-of-its-own.md) und bräuchte einen neuen ADR.

## Empfehlung

Erst wenn die Compose-Dateien an ihrem neuen Ort liegen, und zuerst nur für die Einzelperson: Dort ändert sich keine
Adresse bei einem Identity Provider.
