---
type: Deployment View
title: "One server or several"
description: "Which parts of taflux can run on different servers, and which must stay together."
tags: [deployment, server, dmz]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T16:00:00Z" }
x-doc-code:
  - compose.yaml
  - packages/mcp-server/src/http.ts
  - packages/mcp-server/src/write-lock.ts
  - packages/mcp-server/src/inbox/transfer.ts
  - packages/mcp-server/src/inbox/takeover.ts
  - packages/mcp-server/src/indexer/deferred-counts.ts
---

# One server or several

`compose.yaml` runs all parts of taflux on one server. taflux does not have to run
this way: the endpoint for cloud models can have a server of its own. This server
then holds no confidential knowledge.

![The endpoint server holds taflux-cloud, its database and the inbox repository; the inside server holds Git, the index service, taflux_closed and the other two endpoints](../diagrams/svg/two-servers.svg)

## What must stay together

`taflux-editor`, `taflux-local` and the index service need the folder of the main
repository. They work on the same files and share one write lock, which is a file
in this folder. taflux has no function that keeps copies of the repository on
several servers in step.

## What can run elsewhere

| Part | Condition |
| --- | --- |
| `taflux-cloud` with its inbox repository | Needs no access to the main repository. |
| The PostgreSQL servers | The index service and the endpoints reach them over the network. |
| The model servers | The index service and every endpoint that searches must use the same embedding model. |
| The identity provider | The endpoints reach it over the network, all at the same address. With two servers, [it gets a third one](../guides/sign-in-with-two-servers.md). |

## Connections between the two servers

The endpoint server can stand in a DMZ (demilitarized zone: a network between the
internet and the internal network). The inside server opens every connection. The
firewall therefore needs no rule for connections from the DMZ to the inside.

| Who on the inside | What | How |
| --- | --- | --- |
| Index service | writes rows into `taflux_cloud` | PostgreSQL |
| `taflux-editor` | fetches new notes from the inbox repository, every 10 seconds by default | HTTPS |
| Index service | fetches the requests to count left-out sections | HTTPS |
| Index service | asks `taflux-cloud` to remove notes that have been taken over | HTTPS |

If `taflux-cloud` only takes notes and offers no search, its server needs no model
server.

## Current state

The Compose files for two servers exist, and [a guide](../guides/run-the-cloud-endpoint-on-its-own-server.md)
describes them. Both ways, only writing and also reading, have been tried on two servers. ADR 0084 describes how
the servers are to be set up in operation; the files for that do not exist yet.

### Settings for two servers

On one server, the services exchange new notes and requests through shared folders. With two servers, an
`https://` address takes the place of the folder. `compose.cloud-host.yaml` and `compose.inside-host.yaml` set these values:

| Setting | Service | Value |
| --- | --- | --- |
| `TAFLUX_INBOX_SOURCES` | `taflux-editor` | `cloud=https://<endpoint server>/inbox/bundle` |
| `TAFLUX_INBOX_FETCH_TOKEN_CLOUD` | `taflux-editor` | token 1 |
| `TAFLUX_INBOX_FETCH_TOKEN` | `taflux-cloud` | token 1 |
| `TAFLUX_COUNT_REQUESTS_CLOUD` | index service | `https://<endpoint server>/counts/requests` |
| `TAFLUX_INBOX_REMOVE_CLOUD` | index service | `https://<endpoint server>/inbox/remove` |
| `TAFLUX_INBOX_TOKEN_CLOUD` | index service | token 2 |
| `TAFLUX_INBOX_TOKEN` | `taflux-cloud` | token 2 |

- **The two tokens must be different.** Whoever has token 1 can read the inbox repository, but not delete
  anything in it. `openssl rand -hex 32` creates one.
- `TAFLUX_INBOX_POLL_SECONDS` changes how often `taflux-editor` looks for new notes.
- For all three addresses, taflux refuses `http://` to another computer and does not start.
- `TAFLUX_INBOX_REMOVE_CLOUD` may also be `http://` with a name without a dot, for example
  `http://taflux-cloud:8848/inbox/remove`. This is the name of a service in the same Docker network, as
  `compose.yaml` uses it. **Do not use a short name for another computer:** taflux cannot tell the two apart.

## Decisions

- [ADR 0083](../../adr/0083-cloud-endpoint-on-a-host-of-its-own-inside-fetches-over-https.md): the cloud endpoint on a server of its own
- [ADR 0084](../../adr/0084-hosts-set-up-with-compose-cloud-init-and-scripts.md): how the servers are set up
- [ADR 0116](../../adr/0116-compose-files-for-the-cloud-endpoint-on-a-server-of-its-own.md): the Compose files for two servers
- [ADR 0117](../../adr/0117-identity-provider-on-a-server-of-its-own-reached-through-a-forwarder.md): the identity provider on a server of its own

## See also

- [Run the cloud endpoint on its own server](../guides/run-the-cloud-endpoint-on-its-own-server.md)
- [Sign in with two servers](../guides/sign-in-with-two-servers.md)
- [Storage, index and endpoints](../building-blocks/storage-index-endpoints.md)
- [Trust space](../glossary/trust-space.md)
- [HTTP](../interfaces/http.md): addresses and encryption
- [Protection zone](../glossary/protection-zone.md)
- [Constraints](../introduction/constraints.md)
- [Backup and restore](backup-and-restore.md)
- [Settings of the services (.env)](settings.md)
- [Services and networks](services-and-networks.md)
