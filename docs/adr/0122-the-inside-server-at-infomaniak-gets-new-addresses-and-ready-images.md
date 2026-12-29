# ADR 0122 — The inside server at Infomaniak gets ready images over SSH; for a private demo, it gets a new address at every start

## Status

Accepted and decided by the user, 2026-12-29. Supplements
[ADR 0084](0084-hosts-set-up-with-compose-cloud-init-and-scripts.md) and
[ADR 0121](0121-the-server-of-the-identity-provider-is-replaced-its-accounts-are-on-a-volume.md).
The changing address (points 4 to 6) holds **only for a private demo, never for
production**.

## Context

The identity provider runs at Infomaniak. The inside server follows: knowledge
base, database, editor, and the endpoint for trusted agents. It is a demo that
runs for a few hours at a time, and the operator pays for it himself.

What shapes the choice:

- **A reserved IPv4 address costs about CHF 3.34 a month**, also while the
  server is off. Only 39 % of the users in Switzerland can use IPv6, so the
  editor needs IPv4 as long as others look at the demo.
- **Infomaniak does not let a project take only the IPv4 address off a port** (the
  virtual network card in OpenStack). Tried out: `port set` is refused. A server
  that is switched off does accept another port, and is reachable about 27
  seconds after its start.
- **A change in the DNS is visible quickly:** after 10 seconds at Infomaniak,
  Cloudflare and Google, after 57 seconds at the connection of the operator.
- **A token with `dns:write` holds for the whole account.** According to a third
  party, Infomaniak cannot limit it to one domain.
- **The computer of the operator has another processor** than the servers.
  Building there works: 8 minutes, with all tests.

### Out of Scope

- The cloud endpoint is not part of this decision. The inside server runs
  without it at first.
- The backup outside the server is not part of this decision.

## Decision

1. **The images are built on the operator's computer and copied over SSH**, with
   a checksum. Nothing is built on the server. The extensions of PostgreSQL come
   from a file kept beside the project folder.
2. **Who reaches what:** the editor everybody, with a sign-in; SSH and the
   endpoint for agents only the present address of the operator. SSH accepts only
   a key, and the operator's computer checks the key of the server against the
   one in its console log.
3. **Knowledge base, database and passwords are on a volume of their own.** The
   server creates its passwords itself. The two secrets from outside, the key of
   the models and the one of the client in Rauthy, are sent over SSH, because
   OpenStack keeps what a server gets at its creation.
4. **For a private demo, each start brings a new port with new addresses**, and a
   script enters them into the DNS. The name and port 443 stay the same.
5. **When stopping, the DNS changes first, and then the address is given back.**
   The name then leads to `192.0.2.1`, which belongs to nobody. Otherwise,
   another customer could get the address and, with it, a valid certificate for
   the name.
6. **The token with `dns:write` is never stored:** the scripts ask for it each
   time, and it never reaches a server.
7. **The server switches itself off** 175 minutes after each start. The operator
   can add whole hours, at most 24, as a note at OpenStack that the server reads
   without a password.

## Considered Options

- **A reserved address:** simpler, and the only right choice for production.
  Rejected for this demo because of the price.
- **DynDNS of Infomaniak instead of the token:** probably limited to one name.
  Rejected by the user for his private demo.
- **IPv6 only:** free, but most visitors in Switzerland would see nothing.
- **Images from a registry such as GitHub:** a build that others can check, and
  no SSH needed. Rejected for now: the images would be public, and it needs more
  preparation.
- **A group in Rauthy that prevents switching off:** the server would need a key
  that may read accounts.

## Consequences

- Whoever steals the token can redirect websites and e-mail of every domain in
  the account. It should expire soon, and be deleted after the demo.
- If the server switches itself off, its address stays reserved and costs
  something until the operator runs the script for stopping.
- Whoever still remembers the old address must wait for up to a minute after a
  start.
- The scripts for setting up this server and the one of the identity provider
  repeat some steps. When the cloud endpoint gets its script, the common part
  should move into one file.

## References

- `deploy/infomaniak/`, `packages/mcp-server/test/deploy-infomaniak.test.ts`
- Guide: [Install taflux for production](../technical/guides/install-for-production.md#at-infomaniak)
- Internet Society, Switzerland: https://pulse.internetsociety.org/en/reports/CH/
- On the scope of the token: https://tokentimer.ch/docs/self-hosted/certops/dns-providers
