# ADR 0117 — The identity provider has a server of its own; each taflux server reaches it through a forwarder with one fixed address

## Status

Accepted and decided by the user, 2026-12-28.

## Context

[ADR 0116](0116-compose-files-for-the-cloud-endpoint-on-a-server-of-its-own.md)
gave the cloud endpoint a server of its own, without sign-in: every agent
acted as one fixed person. With sign-in, the endpoint checks the token of each
agent itself ([ADR 0012](0012-agenten-tokens-des-idp-direkt-pruefen.md)). For
that it needs the public keys of the identity provider (IdP, the service where
people sign in).

What shapes the choice:

- **The endpoint has no way out of its network.** It must reach the IdP, and
  if possible nothing else.
- **The address of the IdP stands in every token.** Browsers, agent apps and
  both taflux servers must use the same one.
- **On the inside, the services have no way out either**, but the editor
  backend and the local endpoint need the IdP too.
- **taflux knows a person by the ID the IdP gave her.** It stands in every
  confirmation in the knowledge base.
- **Whoever controls the IdP can act as anybody.**

### Out of Scope

- Which IdP a company uses is not part of this decision. The files contain
  Rauthy; any other one with OpenID Connect works too.
- The firewall of each server is not part of the Compose files.

## Decision

1. **The IdP stands outside the internal network, on a server of its own**
   (`compose.idp-host.yaml`). *Why:* whoever breaks into the cloud endpoint
   does not get the accounts.
2. **On each taflux server, HAProxy (`idp-link`) is the only way to it.** It
   passes the encrypted bytes on to one fixed address, as `cloud-link` does.
   taflux checks the certificate itself.
3. **Both servers use the same IdP.** *Why:* two would give the same person two
   IDs, and two lists of accounts to look after.
4. **Each server gets a file of its own for sign-in**
   (`compose.cloud-host-sign-in.yaml`, `compose.inside-host-sign-in.yaml`).
   The few settings that are the same on both are written twice; a test compares
   them.
5. **With neither a person nor sign-in, the cloud endpoint does not start.** The
   values of the fixed person are no longer required by Docker Compose, because
   sign-in must leave them empty. taflux refuses instead: without a value, the ID
   in `compose.cloud-host.yaml` is one that taflux does not accept.

## Considered Options

- **The IdP on the server of the cloud endpoint.** One server less. Rejected:
  a break-in there would also reach the accounts.
- **The inside delivers the public keys to the cloud endpoint.** The endpoint
  would need no way out at all. Rejected: agents and browsers must reach the
  IdP anyway, and an IdP outside the internal network is closer to practice.
- **A network with a way out for the endpoint.** Rejected: only the firewall of
  the server would then limit what the endpoint reaches.
- **`compose.idp.yaml` also on the server of the cloud endpoint.** Rejected: it
  asks for the secret of the editor's client, the key of its sessions and a
  password of the inner database. None of them belongs there.
- **The shared settings in one file that both servers use (`extends`).**
  Rejected: a change for the inside would then also change the other server.
- **All three values of the person simply optional.** Rejected: an endpoint
  that only writes also starts without a person. A forgotten file would then
  let everybody write without a name.

## Consequences

- There is one more server with a certificate, a firewall and a backup.
- If the IdP does not answer, a taflux service that starts anew tries again until
  it does.
- Another IP address of the IdP must be entered on both servers.
- Whoever moves the IdP must take its data along. New accounts would get new
  IDs, and the confirmations in the knowledge base would name nobody any more.

## References

- `docker/haproxy/idp-link.cfg`,
  `packages/mcp-server/src/auth/agent-tokens.ts`,
  `packages/mcp-server/test/compose-two-servers.test.ts`
- Guide: [Sign in with two servers](../technical/guides/sign-in-with-two-servers.md)
