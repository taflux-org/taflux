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
| The identity provider | The endpoints reach it over the network. |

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

The code for the two-server setup exists. Ready-made Compose files for it do not
exist yet. ADR 0084 describes how the servers are to be set up. The settings are
in [`betrieb-container.md`](../../betrieb-container.md) (in German).

## Decisions

- [ADR 0083](../../adr/0083-cloud-endpoint-on-a-host-of-its-own-inside-fetches-over-https.md): the cloud endpoint on a server of its own
- [ADR 0084](../../adr/0084-hosts-set-up-with-compose-cloud-init-and-scripts.md): how the servers are set up

## See also

- [Storage, index and endpoints](../building-blocks/storage-index-endpoints.md)
- [Trust space](../glossary/trust-space.md)
- [HTTP](../interfaces/http.md): addresses and encryption
- [Protection zone](../glossary/protection-zone.md)
- [Constraints](../introduction/constraints.md)
- [Backup and restore](backup-and-restore.md)
- [Settings of the services (.env)](settings.md)
