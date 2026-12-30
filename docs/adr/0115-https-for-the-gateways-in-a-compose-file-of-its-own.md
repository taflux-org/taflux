# ADR 0115 — HTTPS for the gateways in a Compose file of its own, with the certificate from files

## Status

Accepted and decided by the user, 2026-12-27.

## Context

The gateways speak HTTP without encryption, at `127.0.0.1` only
([ADR 0002](0002-eingang-rpxy.md)). As soon as another computer needs access,
texts and tokens would be readable on the way. rpxy can do HTTPS, but
everybody had to work out the settings alone, and a mistake would not be
noticed.

What shapes the choice:

- **rpxy cannot read `.env`.** Name and port stand in its settings file.
- **rpxy serves only names it knows.** A connection to an IP address is refused.
- **An identity provider has one address for browser and services.** It stands
  in every token. It needs HTTPS too, because people type their password there.
- **Single-person mode has no sign-in.** Whoever reaches a gateway acts as this
  person.

### Out of Scope

- The connections between two servers (ADR 0083, ADR 0084).
- HTTPS for Keycloak and for the customer portal (`compose.portal.yaml`).
- An identity provider that a company already has. Its way depends on the
  company; [the guide](../technical/guides/connect-an-identity-provider.md#an-identity-provider-outside-docker)
  says what must be adapted.

## Decision

1. **A file of its own, `compose.https.yaml`**, that replaces the ports of the
   gateways. With it, no gateway speaks HTTP without encryption. Without it,
   everything stays as before.
2. **The certificate comes from files.** Which authority issued it does not
   matter to taflux.
   *Why:* this fits the authority of a company, a public one and a test.
3. **One name, one port per endpoint.** The three gateways stay separate.
   *Why:* one certificate is enough, and no gateway stands in the networks
   `taflux` and `dmz` at the same time.
4. **Every gateway stays at `127.0.0.1` until it is opened**, each with a value
   of its own in `.env`. HTTPS alone opens nothing.
5. **HTTPS also works in single-person mode.** The guide and the files warn
   that everybody who reaches a gateway acts as this person.
6. **HTTP/2 is the default; `TAFLUX_HTTPS_HTTP_VERSION=3` adds HTTP/3.**
   *Why:* Chrome uses HTTP/3 only with a certificate of a public authority. On
   one computer it would have no effect.
7. **The settings of rpxy stand in `compose.https.yaml`** (`configs`), not in
   `docker/rpxy/`. A test compares the paths with the files there.
   *Why:* Compose fills in name, port and HTTP version from `.env`. Nobody has
   to copy and change a file.
8. **Rauthy encrypts itself**, with `compose.rauthy-https.yaml` and the same
   certificate. The endpoints get only the certificate of the authority, never
   the folder with the private key.

## Considered Options

- **rpxy fetches the certificate itself (ACME).** Rejected: the port would have
  to be open to the internet, and rpxy calls this function new.
- **One name per endpoint, all at port 443.** Nicer addresses. Rejected: a single
  rpxy would stand in `taflux` and in `dmz`, which are separate today.
- **HTTPS only together with an identity provider.** Rejected: one person alone
  must be able to use it too.
- **HTTP/3 always on.** Rejected: rpxy calls it experimental, and it needs an
  open UDP port.
- **HTTP on a second port that forwards to HTTPS.** Rejected: a token sent there
  by mistake would already have been readable.
- **A copy of the rpxy files for the user to fill in**, as for
  `llm-external.example.toml`. Rejected: name and port would stand in several
  files, and they must agree.

## Consequences

- The connection uses TLS 1.3 with the key exchange `X25519MLKEM768`, which
  ADR 0002 names as a reason for rpxy.
- Docker Compose 2.24.4 or newer is needed.
- `[experimental.h2]` in the settings of rpxy means nothing; rpxy 0.14.1 ignores
  it. If a later version refuses unknown settings, the gateways do not start,
  and nobody can overlook it.
- The clients at the identity provider need new addresses.
- Compose does not replace a running gateway when only `configs` changes. Name
  and HTTP version are therefore also environment variables of the gateways.
- Access from other computers and the setup on Linux have not been tested yet.

## References

- `compose.https.yaml`, `compose.rauthy-https.yaml`,
  `docker/https/test-certificate.sh`,
  `packages/mcp-server/test/compose-https.test.ts`
- Guide: [Set up HTTPS](../technical/guides/set-up-https.md)
- rpxy: <https://github.com/junkurihara/rust-rpxy>
