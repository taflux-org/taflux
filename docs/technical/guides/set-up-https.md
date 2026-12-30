---
type: Guide
title: "Set up HTTPS"
description: "How to encrypt the connections to the gateways, open them for other computers, and switch between HTTP/2 and HTTP/3."
tags: [guide, deployment, https, security]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-27T17:00:00Z" }
x-doc-code:
  - docker/compose/compose.https.yaml
  - docker/compose/compose.rauthy-https.yaml
  - docker/https/test-certificate.sh
  - .env.example
---

# Set up HTTPS

**Goal:** Browsers and agents reach taflux only over encrypted connections. If you want, other computers can
reach it too.

It works with an [identity provider](connect-an-identity-provider.md) and for one single person. taflux must
already [run with Docker Compose](run-with-docker-compose.md).

> [!CAUTION]
> HTTPS encrypts. **It does not ask who somebody is.** In single-person mode, everybody who reaches a gateway
> acts as that one person and can read and change everything she can. Leave the gateways at `127.0.0.1` in this
> mode, and use an identity provider as soon as other computers need access.

## What you need

- **Docker Compose 2.24.4 or newer:** `docker compose version` shows it.
- **A name for the computer**, for example `taflux.example.com`. All gateways have the same name and different
  ports. To try it out on one computer, use `taflux.localhost`: browsers lead every name that ends in
  `.localhost` to the same computer.
- **A certificate for this name.** The next step describes three ways.

## 1. Get a certificate

taflux expects these files in one folder. The names are fixed:

| File | Content |
| --- | --- |
| `server/cert.pem` | the certificate, followed by the intermediate certificates |
| `server/key.pem` | its private key, in the format PKCS#8. The file then begins with `-----BEGIN PRIVATE KEY-----`. |
| `ca/ca.pem` | the certificate of the authority. Only needed with `compose.rauthy-https.yaml` |

### To try it out on one computer

This script creates a certificate that is valid for one year, and an authority of its own that signs it:

```bash
bash docker/https/test-certificate.sh daten/https taflux.localhost
```

Expected: `daten/https/server/cert.pem: OK`. The script does not keep the private key of the authority, so
nobody can create further certificates with it.

Your computer must trust the authority. On a Mac:

```bash
security add-trusted-cert -r trustRoot \
  -k ~/Library/Keychains/login.keychain-db daten/https/ca/ca.pem
```

macOS asks for your password. Afterwards, close the browser completely and open it again. To take the trust
back later:

```bash
security delete-certificate -c "taflux test authority (taflux.localhost)"
```

### From the authority of your company

Ask for a certificate for the name of the computer. The computers of the company usually trust this authority
already. Put its certificate into `ca/ca.pem`.

### From a public authority, for example Let's Encrypt

Use a program such as certbot and copy the files to the names above. If the computer cannot be reached from the
internet, the authority must check the name through DNS. The certificate is valid for a short time only, so
the program must copy the files again after each renewal.

If a key begins with another line than the one above, convert it:

```bash
openssl pkcs8 -topk8 -nocrypt -in old-key.pem -out key.pem
```

### Who may read the private key

Whoever has `server/key.pem` can pretend to be your taflux. Only the gateways and Rauthy get this folder. On a
Mac, nothing more is needed. On Linux, the two run as the users 900 and 10001, which must be able to read it:

```bash
setfacl -R -m u:900:rX,u:10001:rX daten/https/server
```

## 2. Set the values

In `.env`:

```bash
TAFLUX_HTTPS_HOST=taflux.localhost
TAFLUX_HTTPS_DIR=./daten/https
```

[`.env.example`](../../../.env.example) describes the other values, for example for the ports.

## 3. Start

**For one single person:**

```bash
docker compose -f compose.yaml -f docker/compose/compose.https.yaml up -d
```

**With Rauthy from the demo files:** see [the next section](#with-rauthy) first.

**With another identity provider:** put `compose.idp.yaml` in between, and enter the new addresses
[at the identity provider](connect-an-identity-provider.md):

```bash
docker compose -f compose.yaml -f docker/compose/compose.idp.yaml -f docker/compose/compose.https.yaml up -d
```

`compose.https.yaml` must come after `compose.idp.yaml`. It sets the addresses of the endpoints by itself.

> [!IMPORTANT]
> Use the same files in every later command. Without `compose.https.yaml`, the gateways start without
> encryption again, at `127.0.0.1` only.

## 4. Check

```bash
curl --cacert daten/https/ca/ca.pem https://taflux.localhost:8848/health
curl -m 5 http://127.0.0.1:8848/health
```

Expected: `{"status":"ok"}` from the first command, and an error from the second one. Without encryption, the
gateway does not answer any more.

Then open `https://taflux.localhost:8848` in the browser. It must not show a warning.

## With Rauthy

Rauthy needs HTTPS too, because people type their password there. `compose.rauthy-https.yaml` gives it the same
certificate, at port 8443. Rauthy then has a new address, so its clients need new addresses too.

1. Start only Rauthy:

   ```bash
   docker compose -f compose.yaml -f docker/compose/compose.idp.yaml -f docker/compose/compose.rauthy.yaml \
     -f docker/compose/compose.https.yaml -f docker/compose/compose.rauthy-https.yaml up -d rauthy
   ```

2. Open `https://taflux.localhost:8443/auth/v1/admin/clients` and sign in as the administrator. If you land on the
   page of your account instead, open this address again.
3. Choose the client `taflux-editor` and scroll down to «Origins and Redirect URIs». **Add** these addresses: press
   Enter after each one, then save. Keep the old ones: then you can go back. «Allowed Origins» stays empty.

   | Field | Address |
   | --- | --- |
   | Redirect URIs | `https://taflux.localhost:8848/auth/callback/idp` |
   | Post Logout Redirect URIs | `https://taflux.localhost:8848/` |

4. At each client for agents, scroll down to «Resource Indicators» and add `https://taflux.localhost:8849/mcp` to the
   second field, the default audience (`default_aud`). Keep the old address here too.
5. Start the rest, with the same files and without `rauthy` at the end.

`TAFLUX_OIDC_DISCOVERY_URL` in `.env` can stay as it is: `compose.rauthy-https.yaml` replaces it.

Passkeys that people registered at the old address do not work at the new one. Passwords do.

## Choose HTTP/2 or HTTP/3

| Value in `.env` | Effect |
| --- | --- |
| `TAFLUX_HTTPS_HTTP_VERSION=2` | HTTP/2; the default, and the right choice on one computer |
| `TAFLUX_HTTPS_HTTP_VERSION=3` | HTTP/2 and additionally HTTP/3; the browser chooses |

After a change, run the command from step 3 again.

HTTP/3 helps on connections that lose packets or change the network, for example Wi-Fi and mobile networks. It
has three conditions:

- **A certificate from a public authority.** Chrome does not use HTTP/3 with any other. It then stays with
  HTTP/2, without a message.
- **An open UDP port.** HTTP/3 uses the same port number as HTTPS, but UDP instead of TCP. The firewall must let
  both through.
- **Patience:** the first request always uses HTTP/2. Only its answer tells the browser about HTTP/3. In
  Chrome, the column «Protocol» in the network view of the developer tools shows `h2` or `h3`.

rpxy calls its support for HTTP/3 experimental. If something behaves strangely, go back to `2` first.

## Open a gateway for other computers

All gateways listen at `127.0.0.1` until you change this. Open only what other computers need:

| Value | Opens |
| --- | --- |
| `TAFLUX_HTTPS_BIND_EDITOR` | the editor |
| `TAFLUX_HTTPS_BIND_LOCAL` | the endpoint for local agents |
| `TAFLUX_HTTPS_BIND_CLOUD` | the endpoint for cloud agents |
| `TAFLUX_HTTPS_BIND_IDP` | Rauthy; whoever signs in must reach it |

The value is the address of this computer in the network, for example `192.168.1.20`. `0.0.0.0` means all its
networks.

Before you do this:

- **Use an identity provider.** See the warning at the top.
- **Consider `/classify`.** This address of the local endpoint
  [answers without sign-in](../interfaces/http.md#addresses-of-an-endpoint).
- **Check the firewall.** On Linux, Docker opens its ports past some firewalls, for example `ufw`.
- **The customer portal stays at `127.0.0.1`.** `compose.portal.yaml` has no HTTPS yet.

The name must lead to this computer, on every computer that uses it. Usually, an entry in the DNS of the company
does this.

## Programs that do not trust the authority

A browser uses the authorities of the computer. Many agent apps do not. A program that runs with Node.js needs
this value in its environment:

```bash
NODE_EXTRA_CA_CERTS=/path/to/ca.pem
```

Such a program may also not know a name that ends in `.localhost` (error `ENOTFOUND`). An entry
`127.0.0.1 taflux.localhost` in `/etc/hosts` helps.

Never switch off the check of certificates instead. The program would then also talk to a wrong server.

## Renew the certificate

Replace the two files in `server/`. The gateways notice it within about a minute. Restart Rauthy to be sure:
`docker compose … restart rauthy`.

If the authority changes too, replace `ca/ca.pem` and start the three endpoints again.

## If something does not work

| Problem | Likely cause |
| --- | --- |
| `set it in .env` | `TAFLUX_HTTPS_HOST` or `TAFLUX_HTTPS_DIR` is missing. |
| `bind source path does not exist` | The folder in `TAFLUX_HTTPS_DIR` has no `server/`, or no `ca/` with Rauthy. |
| The browser warns about the certificate | The computer does not trust the authority, or the browser was not restarted. |
| The connection is refused although the certificate is right | The name in the address is not the one in `TAFLUX_HTTPS_HOST`. rpxy refuses every other name, and an IP address too. |
| The identity provider refuses the sign-in | The redirect address there is still the old one. |
| `taflux-editor` does not start and names a certificate | `ca/ca.pem` does not belong to the authority that signed the certificate of the identity provider. |
| An agent is refused with 401 | The audience at its client is still the `http://` address. |

## What has been tested

With Docker on a Mac, on 28 December 2026: the setup for one single person, and signing in and out in the editor with
Rauthy, and an agent that signs in at Rauthy and reads. HTTP/3, long answers, the refusal of wrong names and the renewal of a certificate were tested with rpxy
0.14.1 and Chrome, but outside Docker.

**Not tested yet:** access from other computers, and Linux.

## Decisions

- [ADR 0115](../../adr/0115-https-for-the-gateways-in-a-compose-file-of-its-own.md): HTTPS for the gateways
- [ADR 0002](../../adr/0002-eingang-rpxy.md): rpxy as the gateway

## See also

- [Sign in with two servers](sign-in-with-two-servers.md)
- [Run taflux with Docker Compose](run-with-docker-compose.md)
- [Connect an identity provider](connect-an-identity-provider.md)
- [HTTP](../interfaces/http.md): addresses and encryption
- [Settings of the services (.env)](../deployment/settings.md)
- [Services and networks](../deployment/services-and-networks.md)
- [Run the cloud endpoint on its own server](run-the-cloud-endpoint-on-its-own-server.md)
