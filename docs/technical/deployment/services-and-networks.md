---
type: Deployment View
title: "Services and networks"
description: "Which services Docker Compose starts, which networks separate them, and what this separation does not do."
tags: [deployment, docker, network, security]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T23:00:00Z" }
x-doc-code:
  - compose.yaml
  - docker/compose/compose.llm-external.yaml
  - docker/compose/compose.models-external.yaml
  - docker/compose/compose.https.yaml
  - docker/compose/compose.cloud-host.yaml
  - docker/compose/compose.cloud-host-search.yaml
  - docker/compose/compose.inside-host.yaml
  - docker/compose/compose.idp-host.yaml
  - docker/compose/compose.cloud-host-sign-in.yaml
  - docker/compose/compose.inside-host-sign-in.yaml
  - Dockerfile
  - docker/check-separation.sh
  - docker/rpxy/editor.toml
  - docker/rpxy/models.toml
  - docker/rpxy/llm.toml
---

# Services and networks

Part of the security of taflux does not come from a rule but from how the services are connected: **what a
service cannot reach, nobody has to forbid.**

![People and agents reach only the gateways; behind them, one internal network holds taflux-cloud and its database, the other one the remaining endpoints and taflux_closed; only the index service is in both](../diagrams/svg/services-and-networks.svg)

The picture leaves out the proxies for the models, the suggester and the backup.

## The networks

| Network | Way to the internet | Who is in it |
| --- | --- | --- |
| `taflux` (inside) | no | everything that may know all sections |
| `dmz` | no | `taflux-cloud` with its database |
| `edge` | yes | the gateways and the proxies for the models |
| `backup-egress` | yes | only `backup`, for copies to S3 |

Three services are in both internal networks:

- **the index service:** it writes into `taflux_cloud`. It listens only on its address on the inside, so
  `taflux-cloud` cannot call it.
- **`models`:** it passes on exactly two paths, to the embedding model and to the reranker.
- **the identity provider** from the demo files, if it is used: the endpoints check the sign-in there.

## The services

| Service | Task | Network |
| --- | --- | --- |
| `gateway-editor`, `gateway-local`, `gateway-cloud` | the only ones with a port, on `127.0.0.1` unless [you open them](../guides/set-up-https.md#open-a-gateway-for-other-computers) | `edge` and the network of their endpoint |
| `editor-ui` | delivers the files of the editor; does not know the knowledge base | `taflux` |
| `taflux-editor`, `taflux-local` | endpoints with access to the knowledge base | `taflux` |
| `taflux-cloud` | endpoint for cloud models, without the folder of the knowledge base | `dmz` |
| `taflux-indexer` | [index service](../building-blocks/index-service.md) | `taflux`, `dmz` |
| `taflux-suggester` | [suggests edges](../building-blocks/suggester.md) | `taflux` |
| `postgres`, `postgres-cloud` | databases `taflux_closed` and `taflux_cloud` | `taflux`; `dmz` |
| `models` | proxy to the embedding model and the reranker | `taflux`, `dmz`, `edge` |
| `llm-bridge` | proxy to the language model, not reachable for `taflux-cloud` | `taflux`, `edge` |
| `backup` | [backs up](backup-and-restore.md) the knowledge base and the database | `taflux`, `backup-egress` |
| `quarantine-expiry` | deletes expired texts from quarantine | none |

With `compose.llm-external.yaml`, there is also `llm-egress`. It passes on one path to one provider.
With `compose.models-external.yaml`, `models-egress` takes the place of `models`. It passes on two paths to one
provider, for the embedding model and the reranker. Its networks are `taflux`, `dmz` and one of its own, which leads out.

## With the cloud endpoint on its own server

[The Compose files for two servers](../guides/run-the-cloud-endpoint-on-its-own-server.md) take `taflux-cloud`,
`gateway-cloud` and `postgres-cloud` away from the inside server.

**On the inside**, one service is added. The index service is then only in `taflux`.

| Service | Task | Network |
| --- | --- | --- |
| `cloud-link` | the only way to the other server: passes encrypted bytes on to one fixed address | `taflux`, `cloud-egress` |

**On the other server**, there are two networks of its own: `dmz` without a way to the internet, and `edge` for the
entrances. The last three services are only there if the endpoint also reads.

| Service | Task | Network |
| --- | --- | --- |
| `taflux-cloud` | endpoint for cloud models | `dmz` |
| `gateway-agents` | entrance for the agents | `dmz`, `edge` |
| `gateway-inside` | entrance for the inside server only | `dmz`, `edge` |
| `postgres-cloud` | database `taflux_cloud` | `dmz` |
| `gateway-database` | entrance to the database, for the index service of the inside | `dmz`, `edge` |
| `embedding` | embedding model, on the processor | `dmz` |

**[With sign-in](../guides/sign-in-with-two-servers.md)**, one more service is added on both servers. The identity
provider has a third server.

| Service | Task | Network |
| --- | --- | --- |
| `idp-link` | the only way to the identity provider: passes encrypted bytes on to one fixed address | `idp-egress`, and `taflux` or `dmz` |

## Why it is built this way

- **No way out for the taflux services.** They need none, because taflux has no tool that opens web pages.
  This also stops a library that would secretly send data.
- **The agent app is not part of the setup.** It may need the internet for its model. It connects from
  outside through a gateway.
- **One gateway per endpoint.** An internal network has no ports to the outside. rpxy listens on one port
  per container.
- **The databases have no port.** For development, there is a separate one in `compose.dev.yaml`.
- **No `curl` in the image of the taflux services,** and they do not run as `root`. Whoever breaks in finds
  fewer tools.
- **An image exists only if the tests have passed.** The leak tests run as a step of the build. The image is
  made from the tested files, so this step cannot be skipped.

## What the separation does not do

- `taflux-editor`, `taflux-local`, the index service and the suggester have the complete files of the
  knowledge base. Whoever breaks into one of them can read everything.
- A break-in at `taflux-cloud` shows what cloud agents have written. With `read_write`, it also shows the
  sections its [trust space](../glossary/trust-space.md) admits.
- No service has a limit for memory or processor time. Suitable values depend on the size of the knowledge
  base.

[Run taflux with Docker Compose](../guides/run-with-docker-compose.md#4-check) shows how to check the
separation.

## Decisions

- [ADR 0002](../../adr/0002-eingang-rpxy.md): rpxy as the gateway
- [ADR 0031](../../adr/0031-cloud-endpunkt-ohne-geschlossenen-bestand.md): the cloud endpoint has no access to the closed knowledge base
- [ADR 0085](../../adr/0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md): a proxy of its own for the language model
- [ADR 0116](../../adr/0116-compose-files-for-the-cloud-endpoint-on-a-server-of-its-own.md): the Compose files for two servers
- [ADR 0117](../../adr/0117-identity-provider-on-a-server-of-its-own-reached-through-a-forwarder.md): the identity provider on a server of its own

## See also

- [One server or several](one-or-several-servers.md)
- [Run the cloud endpoint on its own server](../guides/run-the-cloud-endpoint-on-its-own-server.md)
- [Run taflux with Docker Compose](../guides/run-with-docker-compose.md)
- [Sign in with two servers](../guides/sign-in-with-two-servers.md)
- [Set up HTTPS](../guides/set-up-https.md)
- [Connect an identity provider](../guides/connect-an-identity-provider.md)
- [Confidentiality](../crosscutting/confidentiality.md)
- [HTTP](../interfaces/http.md): addresses and encryption
