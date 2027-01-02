---
type: Guide
title: "Connect an identity provider"
description: "What to set up at the identity provider and in taflux, so that people and agents can sign in."
tags: [guide, sign-in, oidc, keycloak, rauthy]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-27T08:00:00Z" }
x-doc-code:
  - packages/mcp-server/src/server.ts
  - packages/mcp-server/src/auth/oidc.ts
  - packages/mcp-server/src/auth/agent-tokens.ts
  - packages/mcp-server/src/auth/protected-resource.ts
  - docker/compose/compose.idp.yaml
  - docker/auth/README.md
---

# Connect an identity provider

**Goal:** People sign in to the editor with their company account, and agents act on their behalf.
[Sign-in](../runtime/sign-in.md) explains how this works. This page contains the settings.

It applies to every identity provider that supports OpenID Connect (OIDC). It was tried out with
Keycloak and Rauthy. [`docker/auth/README.md`](../../../docker/auth/README.md) describes both step by
step for a demo (in German).

The identity provider needs two kinds of clients. A client is the entry of a program there.

## 1. The groups

Every group that is used in a bundle must be listed in `schema/roles.md` of the knowledge base, for
example `sicherheit: []`. The members are not listed there: they come from the identity provider.

## 2. The editor

### At the identity provider

Create a client with these settings:

| Setting | Value |
| --- | --- |
| Kind | confidential, with a secret |
| Flow | Authorization Code with PKCE |
| Redirect address | `<address of the editor>/auth/callback/idp` |
| Address after signing out | `<address of the editor>/` |
| Groups | in the **ID token**, field `groups` |
| Refresh token | switched on |

- **Keycloak:** create a mapper «Group Membership» and switch off «Full group path».
- **Rauthy:** the access token may be valid for at most 600 seconds. Otherwise, people are signed out
  after 10 minutes, because Rauthy accepts the refresh token only shortly before the access token ends.
- **Rauthy and agent apps:** some apps renew their token early, Open WebUI 5 minutes before the end. Rauthy takes
  that for a stolen token and signs the person out everywhere. `REFRESH_NBF_SKEW_DURATION=330s` in its settings
  allows it. The Compose files of taflux set it.

In the administration of Rauthy 0.38.5, the settings are on two tabs of the client:

| Tab | Setting | Value |
| --- | --- | --- |
| Login | Authentication Flows | `authorization_code` and `refresh_token` |
| Login | PKCE | only `S256` |
| Login | Redirect URIs | `<address of the editor>/auth/callback/idp` |
| Login | Post Logout Redirect URIs | `<address of the editor>/` |
| Login | Client Credentials | confidential; the secret is here too |
| Tokens | Scopes, allowed and default | `openid`, `profile`, `email`, `groups` |
| Tokens | Lifetime of the access token | 600 seconds |

### In taflux

With Docker Compose, add `compose.idp.yaml` and set these values in
[`.env`](../deployment/settings.md):

```bash
TAFLUX_OIDC_DISCOVERY_URL=https://idp.example.com/realms/company/.well-known/openid-configuration
TAFLUX_OIDC_CLIENT_ID=taflux-editor
TAFLUX_OIDC_CLIENT_SECRET=<secret of the client>
TAFLUX_EDITOR_PUBLIC_URL=<address of the editor>
TAFLUX_AUTH_SECRET=<openssl rand -hex 32>
TAFLUX_PG_AUTH_PASSWORD=<openssl rand -hex 24>
```

If you start the server by hand, set `TAFLUX_AUTH=oidc` as well. The address is then called
`TAFLUX_PUBLIC_URL`, and `TAFLUX_AUTH_DB_URL` names the database for the sessions.

**Check:** open the editor and sign in. In the settings, «Account» shows your name and your groups.

## 3. The agents

### At the identity provider

Create a client for each agent app:

| Setting | Value |
| --- | --- |
| Redirect address | the one the agent app names |
| Audience (`aud`) of the access token | exactly `<address of the endpoint>/mcp` |
| Groups | in the **access token**, field `groups` |
| Validity of the access token | 10 minutes |

- **Keycloak:** the audience needs an «Audience Mapper». Keycloak does not take over the audience that
  the app asks for.
- **Rauthy:** the audience belongs in the fields `default_aud` and `allowed_resources` of the client. Without
  the second one, Rauthy refuses apps that name the endpoint when they sign in (`resource`). In the settings of Rauthy itself,
  `TOKEN_REVOKE_ON_LOGOUT=true` makes sure that [signing out](../runtime/sign-in.md#when-a-change-takes-effect) also
  reaches the agent apps.

### In taflux

With Docker Compose, `compose.idp.yaml` sets everything. If the endpoints have other addresses than
`localhost`, also set `TAFLUX_LOCAL_PUBLIC_URL` and `TAFLUX_CLOUD_PUBLIC_URL`. By hand, an endpoint
for agents needs these values:

```bash
TAFLUX_ACTOR=agent
TAFLUX_AUTH=oidc
TAFLUX_OIDC_DISCOVERY_URL=https://idp.example.com/realms/company/.well-known/openid-configuration
TAFLUX_PUBLIC_URL=<address of the endpoint>
```

**Check:** without a token, the endpoint must refuse the call and name the identity provider:

```bash
curl -si -X POST <address of the endpoint>/mcp | head -5
```

Expected: `401` and a line `WWW-Authenticate`. [Try out sign-in and the encrypted log](../quality/try-out-an-agent.md)
contains a small program that signs in and reads, for the demo with Rauthy.

## An identity provider outside Docker

The demo files start Rauthy or Keycloak in the same Docker networks as taflux. If a company already has an
identity provider, `compose.idp.yaml` alone is not enough: **`taflux-editor`, `taflux-local` and `taflux-cloud`
have [no way out of their networks](../deployment/services-and-networks.md#why-it-is-built-this-way)**, but they
must reach the identity provider. taflux contains ready files for one case:
[the cloud endpoint on its own server](sign-in-with-two-servers.md). For all others, the way depends on the company.

The three services call the identity provider, never the other way round. They need:

- **its address, exactly as it stands in the tokens** (`iss`), at the port of HTTPS. The browser uses the same
  address.
- **a way there**, and if possible to nothing else.
- **trust in its certificate.** For the authority of the company, mount its certificate into the three services
  and set `NODE_EXTRA_CA_CERTS`, as `compose.rauthy-https.yaml` does.

| Where taflux runs | What to adapt |
| --- | --- |
| Docker Compose | Give the three services an additional network that has a way out, in a Compose file of your own. They can then reach **everything** the computer can reach, so limit it to the identity provider in the firewall of the computer or the network. |
| Kubernetes | A rule for outgoing connections (`NetworkPolicy`) that allows only the identity provider. taflux contains no files for Kubernetes. |

The two ways in the table have not been tested. After the change, check the separation again: `taflux-cloud` must still
[reach nothing on the inside](run-with-docker-compose.md#4-check).

With an identity provider, use [HTTPS for the gateways](set-up-https.md) as soon as other computers have access.

## If something does not work

| Problem | Likely cause |
| --- | --- |
| The editor server does not start | A value is missing. The message names it. |
| `taflux-editor` starts again and again and cannot reach the address of the identity provider | The identity provider runs [outside Docker](#an-identity-provider-outside-docker), or its certificate is not trusted. |
| Someone is signed in but finds nothing | Her groups are missing in the ID token, or no bundle names them as readers. |
| Everyone is signed out after 10 minutes | The client gets no refresh token. |
| An agent is refused with 401 although the sign-in worked | The audience in the token is not exactly the address of the endpoint with `/mcp`. |
| An error appears after signing out | The address after signing out is missing at the identity provider. The session in taflux has ended anyway. |
| Signing in again works without a password | The identity provider offers no page for signing out, so the session there continues. |

`TAFLUX_AUTH=oidc` and the dev login exclude each other: with both, no server starts.

## Decisions

- [ADR 0011](../../adr/0011-anmeldung-beim-idp-agent-im-auftrag.md): sign-in at the identity provider
- [ADR 0012](../../adr/0012-agenten-tokens-des-idp-direkt-pruefen.md): which tokens an endpoint accepts

## See also

- [Try out sign-in and the encrypted log](../quality/try-out-an-agent.md)
- [Connect an agent app safely](connect-an-agent-app.md)
- [Sign-in](../runtime/sign-in.md)
- [Permissions](../crosscutting/permissions.md)
- [Settings of the services](../deployment/settings.md)
- [Set up taflux for development](development-setup.md)
- [Run taflux with Docker Compose](run-with-docker-compose.md)
- [Manage bundles](../ux/user-flows/manage-bundles.md): how a group gets a role
- [Sign in with two servers](sign-in-with-two-servers.md)
- [Set up HTTPS](set-up-https.md)
- [Services and networks](../deployment/services-and-networks.md)
