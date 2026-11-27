# ADR 0002 — Eingang über rpxy statt Caddy

## Status

Accepted, 2026-11-15.

## Context

Im Compose-Betrieb hängen die taflux-Dienste und Postgres an einem internen
Netz (`internal: true`). Ein internes Netz hat keine Verbindung zum Rechner,
in keine Richtung: kein Internet für die Dienste, und Docker gibt für einen
Container, der nur dort hängt, auch keine Ports frei. Beobachtet am
2026-11-15: Trotz `ports:`-Zeile zeigte `docker compose ps` bei Postgres nur
`5432/tcp`, nichts am Rechner.

Von aussen braucht es deshalb einen **Eingang**: 
einen Reverse Proxy, der mit beiden Netzen verbunden ist – dem internen Netz 
und einem Netz mit Zugriff auf den Rechner (`edge`). Er nimmt die Anfragen 
von aussen entgegen und leitet sie an die entsprechenden Dienste weiter.

Die Anfragen kommen von drei Seiten:

- **Dem Browser**, der den Editor lädt und mit dessen Backend kommuniziert;
- **MCP-Clients** (Programme, die einem Sprachmodell die taflux-Werkzeuge 
  über das Model Context Protocol zur Verfügung stellen): einer für ein 
  lokales Modell, einer für ein Cloud-Modell;
- **Dem Agenten-Host**, der vor Beginn einer Sitzung über `POST /classify` 
  eine Einstufung anfordert.

Die Ports sind fest: 8848 Editor, 8849 lokaler Agent, 8850 Cloud-Agent —
dieselben wie beim Start von Hand, damit kein Client umkonfiguriert werden
muss. Als Übergang war am selben Tag Caddy eingebaut, aber nie gestartet
worden.

### Out of Scope

- Erreichbarkeit eines Eingangs im Netz, mit Transport Layer Security (TLS),
  Zertifikaten und HTTP/3: Dieser Entscheid regelt nur Eingänge am Loopback
  (`127.0.0.1`).
- Der Weg aus dem internen Netz zu den Modellen auf dem Mac (Dienst
  `models`); siehe ADR 0005.

## Decision

**Der Eingang ist rpxy** (`ghcr.io/junkurihara/rust-rpxy`, fest auf Version
0.14.0), ein Reverse Proxy in Rust.

Zwei Eigenschaften von rpxy bestimmen den Aufbau:

1. **rpxy hört je Container auf einen HTTP-Port.** Darum gibt es drei
   Eingänge, einen je Port: `gateway-editor` (8848), `gateway-local` (8849),
   `gateway-cloud` (8850), jeder mit einer eigenen, kurzen Konfiguration in
   `docker/rpxy/`.
2. **rpxy liefert keine Dateien aus**, es reicht nur weiter. Die
   Editor-Oberfläche (HTML, JavaScript, CSS) liegt darum in einem eigenen
   Dienst `editor-ui` mit static-web-server (fest auf 2.44.1), ebenfalls in
   Rust. Er hängt nur am internen Netz und hat keinen Zugriff auf die
   Wissensbasis. `gateway-editor` schickt `/mcp` und `/health` an das
   Editor-Backend und alles andere an `editor-ui`.

Am taflux-Server ändert sich nichts.

**Begründung.** rpxy übernimmt ausschliesslich die Aufgabe, eingehende
Verbindungen entgegenzunehmen und an die zuständigen Dienste 
weiterzuleiten. Es bringt keine unnötigen Zusatzfunktionen mit und 
hält damit die Angriffsfläche klein. Für einen sicherheitskritischen 
Netzübergang sind ausserdem drei Eigenschaften relevant:

- **Speichersicherheit durch Rust.** rpxy ist in Rust geschrieben. 
  Die Sprache verhindert bereits zur Übersetzungszeit viele typische 
  Speicherfehler, etwa Buffer Overflows und Use-after-free. Solche Fehler 
  gehören zu einer häufigen Ursache von Sicherheitslücken in nativen 
  Netzwerkdiensten. Rust benötigt dafür keinen Garbage Collector. 
  Eine Einschränkung bleibt: Die Kryptografiebibliothek `aws-lc-rs`, 
  die rpxy verwendet, enthält auch Komponenten in C und Assembler.

- **Post-Quantum-Kryptografie.** Da der Reverse Proxy die TLS-Verbindungen 
  terminiert, ist das verwendete Schlüsselaustauschverfahren besonders
  relevant. rpxy bietet standardmässig `X25519MLKEM768` an. Dabei werden 
  das klassische Verfahren X25519 und das Post-Quantum-Verfahren 
  ML-KEM-768 (NIST-Standard FIPS 203) kombiniert. Die Kombination soll 
  auch dann Schutz bieten, wenn eines der beiden Verfahren künftig 
  kompromittiert wird. Das ist insbesondere für Daten wichtig, die 
  langfristig vertraulich bleiben müssen – etwa Inhalte der Schutzstufe 
  `secret`. Sie sollen auch dann nicht lesbar werden, wenn ein Angreifer 
  verschlüsselte Verbindungen heute mitschneidet und erst später 
  entschlüsseln kann (*Harvest now, decrypt later*).

- **QUIC und HTTP/3.** rpxy unterstützt auch QUIC und HTTP/3, allerdings 
  derzeit als experimentelle Funktionen. Sie können den Verbindungsaufbau
  beschleunigen, vermeiden, dass der Verlust eines einzelnen Pakets alle 
  Anfragen auf einer Verbindung ausbremst, und ermöglichen es, Verbindungen 
  bei einem Wechsel des Netzwerks aufrechtzuerhalten.

## Considered Options

**Caddy behalten.** Ein Dienst statt vier, liefert die Oberfläche selbst
aus, kann mehrere Ports. Caddy bietet X25519MLKEM768 seit Version 2.10
ebenfalls standardmässig, dazu HTTP/3, und ist in Go geschrieben, das
ebenfalls speichersicher ist. Verworfen wegen des grösseren Umfangs
(zugleich Webserver, Zertifikatsverwaltung, Admin-API, die abgeschaltet
werden muss); die Fähigkeiten sind gleichwertig.

**Ein einziger rpxy, Unterscheidung über Hostnamen** (`editor.localhost`,
`local.localhost`, …). Ein Container statt drei, aber jeder Client müsste
seine Adresse ändern, und die Ports wären nicht mehr dieselben wie beim
Start von Hand.

**Ein einziger rpxy, Unterscheidung über Pfade** (`/local/mcp`, …). Dieselben
Nachteile, dazu Umschreiben von Pfaden (path rewriting).

**Der taflux-Server liefert die Oberfläche selbst aus.** Spart `editor-ui`,
braucht aber eine Codeänderung samt Tests, und der Prozess, der die
Wissensbasis liest, bekäme eine zweite Aufgabe.

## Consequences

- Vier kleine Dienste statt einem: drei Eingänge, eine Oberfläche.
- Nur die Eingänge hängen am Netz `edge` und haben Ports, nur am Loopback.
  rpxy nimmt ohne konfigurierte Zertifikatsbeschaffung keine Verbindung
  nach aussen auf.
- Post-Quantum Key Exchange und HTTP/3 setzen TLS voraus. Solange die
  Eingänge unverschlüsseltes HTTP am Loopback sprechen, wirken sie nicht;
  für einen Eingang im Netz genügen `listen_port_tls` und ein Zertifikat in
  der Konfiguration, für HTTP/3 zusätzlich der UDP-Port.
- Die Versionen sind fest (`0.14.0`, `2.44.1`). Ein Update ist eine bewusste
  Änderung in `compose.yaml` bzw. im `Dockerfile`.

## References

- Code und Konfiguration: `compose.yaml` (Dienste `gateway-editor`,
  `gateway-local`, `gateway-cloud`, `editor-ui`), `docker/rpxy/`, Stufe
  `editor-ui` im `Dockerfile`
- Betrieb: [`betrieb-container.md`](../betrieb-container.md)
- rpxy: <https://github.com/junkurihara/rust-rpxy> (Funktionen,
  Konfiguration, Docker-Abbild: `docker/README.md`)
- static-web-server: <https://static-web-server.net>
- Caddy 2.10 mit X25519MLKEM768:
  <https://github.com/caddyserver/caddy/releases/tag/v2.10.0>
