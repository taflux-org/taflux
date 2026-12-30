---
type: Guide
title: "Sign in with two servers"
description: "How agents and people sign in when the cloud endpoint and the identity provider each have a server of their own."
tags: [guide, sign-in, oidc, server, dmz, rauthy]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-28T10:30:00Z" }
x-doc-code:
  - docker/compose/compose.idp-host.yaml
  - docker/compose/compose.cloud-host-sign-in.yaml
  - docker/compose/compose.inside-host-sign-in.yaml
  - docker/haproxy/idp-link.cfg
  - packages/mcp-server/src/auth/agent-tokens.ts
---

# Sign in with two servers

**Goal:** Every agent at the cloud endpoint acts for the person who signed in, and finds only what this person may
read. People sign in to the editor at the same place.

The [cloud endpoint already runs on its own server](run-the-cloud-endpoint-on-its-own-server.md). The identity
provider gets a third one. [Sign-in](../runtime/sign-in.md) explains how it works.

> [!NOTE]
> This has been [tried](run-the-cloud-endpoint-on-its-own-server.md#what-has-been-tested) with Rauthy on three separate
> machines on one Mac, not yet at a provider.

## Who connects to the identity provider

It never opens a connection to taflux. Its firewall lets these in, at port 8443:

| Who | Why |
| --- | --- |
| people with a browser, and the agent apps | to sign in |
| the server of the cloud endpoint | for the public keys that prove a token is genuine |
| the inside server | the same, and for the sign-in to the editor |

The firewalls of the two taflux servers must allow this one connection to the outside. On each of them, only the
service `idp-link` can use it.

**All of them must use the same address,** because it stands in every token.

## 1. Set up the identity provider

If your company has one, go on with [step 2](#2-enter-the-addresses-at-the-identity-provider).

For Rauthy, copy `docker/compose/compose.idp-host.yaml` to the third server, and a [certificate](set-up-https.md#1-get-a-certificate)
for its name: `server/cert.pem` and `server/key.pem`. The user 10001 must be able to read them. In a `.env` there:

```bash
TAFLUX_HTTPS_HOST=taflux-idp.example.com
TAFLUX_HTTPS_DIR=/srv/taflux-idp/https
TAFLUX_HTTPS_BIND_IDP=192.0.2.20
RAUTHY_ADMIN_EMAIL=<e-mail address>
RAUTHY_ADMIN_PASSWORD=<password>
RAUTHY_SECRET_RAFT=<openssl rand -hex 16>
RAUTHY_SECRET_API=<openssl rand -hex 16, another one>
RAUTHY_ENC_KEY=<see .env.example>
RAUTHY_ENC_KEY_ID=<the part before the />
```

```bash
docker compose -f compose.idp-host.yaml up -d
```

**At port 443,** enter two more values. Browsers leave this port out of an address, so the tokens must not name it either:

```bash
TAFLUX_HTTPS_PORT_IDP=443
TAFLUX_HTTPS_PUBLIC_IDP=taflux-idp.example.com
```

On the two other servers, this then belongs to it: `TAFLUX_IDP_PORT=443` and
`TAFLUX_IDP_ISSUER=taflux-idp.example.com/auth/v1`.

At Infomaniak, [a script does all of this](install-for-production.md#at-infomaniak).

**If you already use Rauthy with taflux, take its data along:** stop it, copy the content of its volume `rauthy-data`
into the new one before the first start, and use the same `RAUTHY_ENC_KEY` and `RAUTHY_ENC_KEY_ID`. taflux knows every
person by the ID from Rauthy. With new accounts, the confirmations in the knowledge base would name nobody any more.
Passwords stay valid; passkeys do not, because they belong to the old address.

The administration asks for a passkey. `RAUTHY_ADMIN_FORCE_MFA=false` switches this off, only for trying it out.

## 2. Enter the addresses at the identity provider

[Connect an identity provider](connect-an-identity-provider.md) describes the clients. With two servers, these
addresses belong there:

| Client | Field | Address |
| --- | --- | --- |
| editor | redirect address | `https://<inside server>:8848/auth/callback/idp` |
| editor | address after signing out | `https://<inside server>:8848/` |
| agents at the cloud endpoint | audience (`aud`) | `https://taflux-cloud.example.com:8850/mcp` |
| agents at the local endpoint | audience (`aud`) | `https://<inside server>:8849/mcp` |

> [!CAUTION]
> Give an agent app with a cloud model a client that contains only the audience of the cloud endpoint. With both,
> its token would also be valid at the local endpoint, which hands out everything the person may read.

## 3. The server of the cloud endpoint

Copy `docker/compose/compose.cloud-host-sign-in.yaml` there, next to `compose.cloud-host.yaml`, and
`docker/haproxy/idp-link.cfg` in the same folders as here. In `.env`:

```bash
TAFLUX_IDP_HOST=taflux-idp.example.com
TAFLUX_IDP_ADDRESS=192.0.2.20
```

Remove `TAFLUX_AGENT_PERSON_*`. For another identity provider than Rauthy at port 8443, also set the port and the
address in its tokens, without `https://`:

```bash
TAFLUX_IDP_PORT=443
TAFLUX_IDP_ISSUER=idp.example.com/realms/company
```

`ca/ca.pem` must contain the authority that signed the certificate of the identity provider. If it is another one than
for this server, write both into the file, one after the other.

Start with the new file as the last one:

```bash
docker compose -f compose.cloud-host.yaml -f compose.cloud-host-search.yaml \
  -f compose.cloud-host-sign-in.yaml up -d
```

**Without this file, the endpoint does not start** when `TAFLUX_AGENT_PERSON_*` is missing. Nobody gets in without a name
by mistake.

## 4. The inside server

In `.env`, enter the same `TAFLUX_IDP_*` values, and the values for the editor from
[Connect an identity provider](connect-an-identity-provider.md#in-taflux). `TAFLUX_OIDC_DISCOVERY_URL` must not be empty,
but it has no effect here. `ca.pem` in `TAFLUX_CLOUD_CA_DIR` must contain the authorities of both other servers.

```bash
docker compose -f compose.yaml -f docker/compose/compose.idp.yaml -f docker/compose/compose.https.yaml \
  -f docker/compose/compose.inside-host.yaml -f docker/compose/compose.inside-host-search.yaml \
  -f docker/compose/compose.inside-host-sign-in.yaml up -d
```

Do not add `compose.rauthy.yaml` or `compose.keycloak.yaml`: they would start a second identity provider.

## 5. Check

```bash
curl --cacert ca.pem -si -X POST https://taflux-cloud.example.com:8850/mcp | head -5
```

Expected: `401` and a line `WWW-Authenticate`. Then sign in with an agent app as two people with different groups, and
ask both the same question: each one finds only what this person may read.

## If something does not work

| Problem | Likely cause |
| --- | --- |
| `taflux-cloud` starts again and again with `fetch failed` | The identity provider does not answer, a firewall is in between, or its authority is missing in `ca.pem`. |
| `refusing to start` and two different addresses | `TAFLUX_IDP_HOST`, `TAFLUX_IDP_PORT` or `TAFLUX_IDP_ISSUER` does not agree with the address in the tokens. |
| `Single-person mode needs …` | `compose.cloud-host-sign-in.yaml` is missing in the command. |
| `401` although the sign-in worked | The audience is not exactly the address of the endpoint with `/mcp`. |
| On a Mac, Chrome does not find a name of the local network (`DNS_PROBE_FINISHED_NXDOMAIN`), but `curl` does | macOS does not let Chrome into the local network (System Settings → Privacy & Security → Local Network). If switching it on does not help, use Safari. Names in the public DNS should not be affected. |

## Decisions

- [ADR 0117](../../adr/0117-identity-provider-on-a-server-of-its-own-reached-through-a-forwarder.md): the identity provider on a server of its own
- [ADR 0012](../../adr/0012-agenten-tokens-des-idp-direkt-pruefen.md): which tokens an endpoint accepts

## See also

- [Run the cloud endpoint on its own server](run-the-cloud-endpoint-on-its-own-server.md)
- [Connect an identity provider](connect-an-identity-provider.md)
- [Set up HTTPS](set-up-https.md)
- [One server or several](../deployment/one-or-several-servers.md)
- [Services and networks](../deployment/services-and-networks.md)
- [Sign-in](../runtime/sign-in.md)
