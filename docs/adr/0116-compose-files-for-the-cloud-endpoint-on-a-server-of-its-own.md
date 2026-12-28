# ADR 0116 — Compose files for the cloud endpoint on a server of its own, with two ways to use it

## Status

Accepted and decided by the user, 2026-12-28.

## Context

[ADR 0083](0083-cloud-endpoint-on-a-host-of-its-own-inside-fetches-over-https.md)
puts the cloud endpoint on a server of its own, and
[ADR 0084](0084-hosts-set-up-with-compose-cloud-init-and-scripts.md) says that
Docker Compose sets it up. Until now, there were no files for it.

What shapes the choice:

- **The services of the inside have no way to another network.** The network
  `taflux` must stay closed. But the editor backend and the index service have
  to reach the other server.
- **taflux refuses `http://` to another computer.** A forwarder that ends the
  encryption would force us to soften this check.
- **An endpoint that also reads needs a database and an embedding model.** Its
  server then holds a copy of every section the trust space admits.
- **A small server has no graphics card.**

### Out of Scope

- cloud-init, Docker without root and the scripts for Infomaniak (ADR 0084).
- Sign-in of the agents. Without it, every agent acts as one fixed person.

## Decision

1. **One file per server, and one more on each for reading.**

   | Server | Only writes | Also reads, additionally |
   | --- | --- | --- |
   | cloud endpoint | `compose.cloud-host.yaml` | `compose.cloud-host-search.yaml` |
   | inside | `compose.yaml`, `compose.inside-host.yaml` | `compose.inside-host-search.yaml` |

2. **The server of the cloud endpoint knows nothing of the inside**: no address,
   no password, no folder. The inside opens every connection.
3. **Three entrances, each with a port of its own**: for agents, for the inside,
   and for the database. *Why:* a firewall can then tell them apart.
4. **On the inside, HAProxy (`cloud-link`) is the only way out.** It passes the
   encrypted bytes on to one fixed address. The services check the certificate
   themselves. *Why:* the check in taflux stays as strict as it is, and no service
   gets a way to the internet.
5. **The database accepts two roles only, with TLS 1.3 only.** The superuser cannot
   connect over the network. Both sides check the certificate
   (`sslmode=verify-full`). Its passwords are never those of the inside.
6. **The embedding model runs on the processor, without a reranker.** It turns
   only the question into a vector; the index service has already computed the
   others. *Why:* the question then stays on this server.
7. **Every service is hardened** as ADR 0084 demands. rpxy and PostgreSQL start
   as root and change to a user of their own; they get only the rights for that.
8. **The endpoint reads the disclosure level from its database, anew for every
   answer.** If it cannot read the level, it says nothing (`L0`).

## Considered Options

- **rpxy as the way to the other server.** Rejected: it ends the encryption, so
  the services would have to speak `http://` to it.
- **The index service gets a network with a way out.** Simpler. Rejected: it reads
  everything, and could then reach any address.
- **One entrance for agents and for the inside.** Rejected: agents would reach the
  addresses of the inbox, protected only by a token.
- **The embedding model of the inside, over the network.** Rejected: the server in
  the DMZ would have to open a connection to the inside.
- **An embedding service of a provider.** Rejected: every question would leave the
  server.

## Consequences

- While trying it out, two errors in taflux were found and corrected. An endpoint
  without the knowledge base that also reads did not start. And it always used the
  disclosure level `L2`, whatever the trust space said.
- Two servers need two `.env` files that agree in three values: the two tokens for
  the inbox, and the password of the index service for the other database.
- After a renewal of the certificate, the database must be restarted.
- `scripts/images.sh` also watches HAProxy and llama.cpp.

## References

- `docker/haproxy/`, `docker/postgres/start-with-tls.sh`,
  `packages/mcp-server/test/compose-two-servers.test.ts`,
  `packages/mcp-server/test/cloud-folderless.test.ts`
- Guide: [Run the cloud endpoint on its own server](../technical/guides/run-the-cloud-endpoint-on-its-own-server.md)
