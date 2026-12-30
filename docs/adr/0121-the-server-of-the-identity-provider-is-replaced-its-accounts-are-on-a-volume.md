# ADR 0121 — The server of the identity provider is replaced, not changed; its accounts and keys are on a volume of their own

## Status

Accepted and decided by the user, 2026-12-29. Supplements
[ADR 0084](0084-hosts-set-up-with-compose-cloud-init-and-scripts.md), which says
this only of the host in the DMZ, and
[ADR 0117](0117-identity-provider-on-a-server-of-its-own-reached-through-a-forwarder.md).

## Context

The identity provider (IdP), Rauthy, got its first server at Infomaniak. ADR
0084 decides how the DMZ host and the inside host are set up, but not this one.

What shapes the choice:

- **It stands open in the internet and holds all accounts.** Whoever controls it
  can act as anybody.
- **Its data must outlive it.** With new accounts, the confirmations in the
  knowledge base would name nobody.
- **OpenStack keeps what a server gets at its creation.** Everybody with access
  to the project can read it, and so can every process on the server.
- **Rauthy locks out an address after wrong passwords.** Docker without root
  hides the address of the visitor by default.

### Out of Scope

- The backup of the accounts is not part of this decision.
- An IdP that a company already has is not part of this decision.

## Decision

1. **No SSH.** An update is a new server. If something goes wrong, the console
   log says in which step.
2. **Accounts, keys and certificate are on a volume of their own.** A new server
   takes them over. Only an empty volume is formatted. If there are accounts but
   not their keys, setting up stops.
3. **The server creates the keys of Rauthy itself**, on its first start. It is
   given only a password for the first sign-in, which must then be changed.
4. **Port 443**, and no port in the address that stands in the tokens. Port 80
   is open for Let's Encrypt only.
5. **The IP address is reserved separately from the server**, so that a new
   server keeps it.
6. **Docker 29.5 or newer, without its userland proxy**, so that Rauthy sees the
   address of each visitor.
7. **The server may switch itself off** some time after every start. OpenStack
   then shows `SHUTOFF`.

## Considered Options

- **SSH from the operator's address only.** Easier to find errors. Rejected: one
  more way into the server with all accounts.
- **Create the keys on the operator's computer.** There would be a copy at once.
  Rejected: they would stay readable in OpenStack.
- **Port 8443, as before.** Rejected: some networks block it, and changing the
  address later is laborious.
- **Start the other servers when somebody signs in.** Rejected: the IdP would
  need credentials for OpenStack.

## Consequences

- Until there is a backup, the keys exist only on the volume. If it is lost, so
  are the accounts. The backup must exist before real use.
- Docker without its userland proxy needs the kernel module `br_netfilter`. Linux
  will remove it; another way is needed then.
- Whoever loses every passkey of the administrator cannot get in without a mail
  server.

## References

- `deploy/infomaniak/create-idp.sh`, `deploy/infomaniak/idp/setup.sh`,
  `compose.idp-host.yaml`,
  `packages/mcp-server/test/compose-two-servers.test.ts`
- Guide: [Install taflux for production](../technical/guides/install-for-production.md#at-infomaniak)
