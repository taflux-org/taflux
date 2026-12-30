---
type: Interface
title: "HTTP"
description: "The addresses an endpoint and the index service answer, who may call them, and how sign-in works at this level."
tags: [interface, http, sign-in]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T00:30:00Z" }
x-doc-code:
  - packages/mcp-server/src/http.ts
  - packages/mcp-server/src/auth/protected-resource.ts
  - packages/mcp-server/src/auth/agent-tokens.ts
  - packages/mcp-server/src/auth/oidc.ts
  - packages/mcp-server/src/inbox/transfer.ts
  - packages/mcp-server/src/indexer/service.ts
  - docker/rpxy/editor.toml
  - docker/rpxy/local.toml
  - docker/rpxy/cloud.toml
  - compose.yaml
  - docker/compose/compose.https.yaml
---

# HTTP

The endpoints and the index service are HTTP servers. Only the endpoints can be reached from
outside, through a gateway. In Docker Compose, the gateways use these addresses:

| Address | Endpoint |
| --- | --- |
| `http://localhost:8848` | `taflux-editor`, and the files of the editor |
| `http://localhost:8849` | `taflux-local` |
| `http://localhost:8850` | `taflux-cloud` |

These addresses work only on the same computer.

## Encryption

As delivered, the gateways speak HTTP without encryption. This is safe only because the
requests never leave the computer:

- The ports are bound to `127.0.0.1`. Other computers cannot reach them.
- Behind the gateways, the requests run through internal Docker networks on the same
  computer.
- Listening there takes administrator rights. Whoever has them can read the files of the
  knowledge base anyway.

As soon as other computers need access, HTTPS is **required**. Otherwise, anyone in between
can read texts and tokens, and use a token to sign in as someone else.

`compose.https.yaml` switches all three gateways to HTTPS. They then no longer answer without
encryption, and they stay at `127.0.0.1` until you open them. [Set up HTTPS](../guides/set-up-https.md)
describes the certificate, the start and the choice between HTTP/2 and HTTP/3. The identity provider
needs HTTPS too.

A company that already has a reverse proxy with HTTPS can place it in front of the gateways.
If it runs on another computer, the connection from there to the gateway needs HTTPS too.

For the models, taflux checks less. A model declared as local must be in your own network, but taflux also
accepts an `http://` address of another computer there, for example in `TAFLUX_EMBED_URL`. **The texts then
cross the network without encryption, and nothing warns about it.** Nor does taflux insist on `https://` for a
model at a provider.

Between two servers, `taflux-editor` and the index service call the cloud endpoint only at
`https://` addresses. With `http://` to another computer, they refuse to start
([the exception for service names](../deployment/one-or-several-servers.md#settings-for-two-servers)).

## Addresses of an endpoint

| Address | Purpose | Who may call it |
| --- | --- | --- |
| `POST /mcp` | tool calls (MCP, Streamable HTTP) | signed-in people and agents |
| `GET /mcp`, `DELETE /mcp` | open the channel for messages, end the session | as above, with a session ID |
| `GET /health` | answers `{"status":"ok"}` | everyone |
| `POST /classify` | says which [trust space](../glossary/trust-space.md) a request needs | everyone who reaches the endpoint |
| `GET /auth/me` | says who is signed in | everyone; if nobody is signed in, the answer is 401 |
| other addresses under `/auth/` | sign-in and sign-out in the editor | the browser |
| `GET /.well-known/oauth-protected-resource` | tells an agent app where to sign in | everyone |

Not every endpoint offers every address. `/classify` is answered with 503 at
`taflux-cloud`, because this endpoint does not know the closed knowledge.

### Sessions

The first call to `/mcp` starts a session. The endpoint returns its ID in the header
`mcp-session-id`, and the app sends it with every further call. A session belongs to one
person. If someone else uses it, the answer is 403.

The groups of the person are checked again at every call. A change at the identity provider
therefore takes effect as soon as the app has a new token.

### Sign-in

- **People** sign in at the identity provider. The endpoint then sets a cookie.
- **Agents** send a token of the identity provider in the header `Authorization: Bearer …`.
  Without a valid token, the answer is 401. It names the address where the app learns how to
  sign in.

### `/classify`

A program in front of an agent can ask which model suits a request before it sends the
request to a model:

```json
{ "text": "What does our contract with the supplier say about price increases?" }
```

The answer contains only a level and the name of a trust space. If something is wrong with
the request or the index, the answer is always the most closed trust space. This is a help
and not a protection: it is the content of the database that protects.

## Between the services

These addresses are for taflux itself. Each one needs a secret token.

| Address | Who calls whom | Purpose |
| --- | --- | --- |
| `GET /inbox/bundle` | `taflux-editor` calls `taflux-cloud` | fetch new notes |
| `POST /inbox/remove` | index service calls `taflux-cloud` | remove notes that have been taken over |
| `GET /counts/requests` | index service calls `taflux-cloud` | fetch the requests to count left-out sections |

The index service answers on port 8850 inside the internal network. The endpoints tell it
about a new commit (`/changed`), ask it to read a bundle again (`/reindex`) or to check it
(`/check-bundle`). `taflux-cloud` never calls it.

## Decisions

- [ADR 0002](../../adr/0002-eingang-rpxy.md): rpxy as the gateway
- [ADR 0011](../../adr/0011-anmeldung-beim-idp-agent-im-auftrag.md): sign-in
- [ADR 0012](../../adr/0012-agenten-tokens-des-idp-direkt-pruefen.md): tokens of agents
- [ADR 0083](../../adr/0083-cloud-endpoint-on-a-host-of-its-own-inside-fetches-over-https.md): the connections to the cloud endpoint
- [ADR 0115](../../adr/0115-https-for-the-gateways-in-a-compose-file-of-its-own.md): HTTPS for the gateways

## See also

- [MCP tools](mcp-tools.md)
- [One server or several](../deployment/one-or-several-servers.md)
- [mcp-server](../building-blocks/mcp-server.md)
- [Sign-in](../runtime/sign-in.md)
- [Services and networks](../deployment/services-and-networks.md)
- [Set up HTTPS](../guides/set-up-https.md)
