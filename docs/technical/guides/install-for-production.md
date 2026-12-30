---
type: Guide
title: "Install taflux for production"
description: "The order of the steps for an installation on three servers, with demo data to check it or empty for real use, and how to get from one to the other."
tags: [guide, installation, server, demo, rauthy]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-28T19:00:00Z" }
x-doc-code:
  - docker/compose/compose.idp-host.yaml
  - docker/compose/compose.cloud-host.yaml
  - docker/compose/compose.inside-host.yaml
  - docker/auth/rauthy/fill-demo.mjs
  - deploy/infomaniak/create-idp.sh
  - deploy/infomaniak/idp/setup.sh
  - deploy/infomaniak/create-app.sh
  - deploy/infomaniak/deploy-app.sh
  - deploy/infomaniak/start-app.sh
  - deploy/infomaniak/stop-app.sh
  - deploy/infomaniak/extend-app.sh
  - deploy/infomaniak/app/server.sh
  - docs/getting-started-demo/neue-wissensbasis.sh
  - packages/mcp-server/src/bin/demo.ts
---

# Install taflux for production

**Goal:** People and agents sign in, and taflux runs on three servers: first with demo data, to check everything,
then empty, for real use.

This page gives the order. The details of each step are in the guide it links to.

> [!NOTE]
> On 28 December 2026, both ways and the change from the demo to an empty installation were gone through on one Mac with
> [three separate machines](run-the-cloud-endpoint-on-its-own-server.md#what-has-been-tested), up to the sign-in and the
> first note. At a provider, only the identity provider
> [has been tried](#at-infomaniak).

## Two ways

| | `rauthy-prod-demo` | `rauthy-prod-clean` |
| --- | --- | --- |
| Knowledge base | the medium demo: about 100 notes of an invented engineering company | empty, only the bundle `inbox` |
| Accounts in Rauthy | nine invented persons | your own |
| For | checking the installation, and showing taflux | real use |

Begin with the demo. If something does not work, it is not your own knowledge that is affected, and there is something to
search in at once. Afterwards, [throw the demo away](#7-from-the-demo-to-real-use) and begin again without it.

Only steps 2 and 3 differ. Everything else is the same.

## The three servers

| Server | Runs | Who reaches it |
| --- | --- | --- |
| identity provider | Rauthy | people with a browser, agent apps, and both other servers |
| cloud endpoint | `taflux-cloud` and its database | agents with a cloud model, and the inside server |
| inside | the knowledge base in Git, the editor, the local endpoint, the index service, the backup | people and agents in the internal network |

The cloud endpoint opens no connection to the inside. [One server or several](../deployment/one-or-several-servers.md)
explains why.

## 1. Prepare the servers

1. Docker Compose 2.24.4 or newer on all three.
2. A name in the DNS and a [certificate](set-up-https.md#1-get-a-certificate) for each.
3. A firewall in front of each. The rules are in
   [Sign in with two servers](sign-in-with-two-servers.md#who-connects-to-the-identity-provider) and
   [Run the cloud endpoint on its own server](run-the-cloud-endpoint-on-its-own-server.md#what-you-need).
4. The [models](run-the-models-on-linux.md) for the inside server. On Linux, they have not been tested yet.

## 2. Set up the identity provider

Start Rauthy as in [Sign in with two servers](sign-in-with-two-servers.md#1-set-up-the-identity-provider), with an empty
volume. If your company has an identity provider already, use that one for real use.

### With the demo

> [!CAUTION]
> The usual password of the demo persons stands in the public repository of taflux. The script below therefore refuses it
> as soon as Rauthy is on another computer. Do not go around this: one of the persons is the admin of the demo.

1. In the administration of Rauthy, create an API key that expires tomorrow, with all rights on Clients, Groups, Users,
   Secrets and Scopes.
2. In the folder of taflux on your own computer:

   ```bash
   read -rs RAUTHY_API_KEY && export RAUTHY_API_KEY            # <name of the key>$<its secret>
   read -rs DEMO_USERS_PASSWORD && export DEMO_USERS_PASSWORD  # your own, 20 or more characters
   RAUTHY_URL=https://idp.example.com:8443/auth/v1 \
   TAFLUX_EDITOR_URL=https://app.example.com:8848 \
     node docker/auth/rauthy/fill-demo.mjs --size medium --ids demo-ids.yaml
   ```

   `read -rs` shows nothing while you paste, and the values do not get into the history of the terminal. The password
   must meet the rules of Rauthy: a small letter, a capital letter and a digit, at most 128 characters.

3. Keep `demo-ids.yaml` for step 3, and the secret of `taflux-editor` for step 4.
4. **Delete the API key.** It may change every account.

### Without the demo

1. Create your groups, at least one for the administrators, for example `administration`.
2. Create the accounts, and put each one into its groups. Without a mail server, Rauthy cannot send people the link to
   choose a password. Then set it yourself: open the account, tab «Password», «Initialize manually», enter a password and
   save. It needs 14 to 128 characters, with a small letter, a capital letter and a digit. Hand it over personally.
3. Create the client for the editor as in
   [Connect an identity provider](connect-an-identity-provider.md#2-the-editor).

In both cases, each agent app needs [a client of its own](connect-an-identity-provider.md#3-the-agents).

## 3. Create the knowledge base

This is done on the inside server, in the folder of taflux, before the first start. The demo needs Node.js 26 and pnpm; you
can also build it on another computer and copy the folder `bundle`.

**With the demo.** `demo-ids.yaml` connects the notes with the accounts from step 2. Without it, taflux takes the author
of a note and the person who signs in for two different people:

```bash
pnpm install && pnpm build
node packages/mcp-server/dist/bin/taflux.js demo init bundle --size medium --ids demo-ids.yaml
```

**Without the demo**, with the group of the administrators from step 2:

```bash
bash docs/getting-started-demo/neue-wissensbasis.sh bundle "My company" administration
```

In an empty knowledge base, the cloud endpoint may only write. If its agents shall also search, set
`cloud_access: read_write` [in the knowledge base](run-the-cloud-endpoint-on-its-own-server.md#also-read), and commit the
change in the Git repository of the knowledge base.

## 4. Start the cloud endpoint and the inside

1. [Run the cloud endpoint on its own server](run-the-cloud-endpoint-on-its-own-server.md), with «Also read» if its agents
   shall search
2. [Sign in with two servers](sign-in-with-two-servers.md#3-the-server-of-the-cloud-endpoint), steps 3 and 4

Create every password and every token anew for each server. Only the two tokens of the inbox and the password of the index
service are the same on both; the guides name them.

## 5. Check

Go through these with two people from different groups. Use a new private window of the browser for each: otherwise,
Rauthy signs in whoever is still signed in there, for example you as its administrator. In the demo, these are Lukas
Meier (project Rietli) and Nina Frei (project Sonnenhalde):

| Do this | Expected |
| --- | --- |
| Sign in to the editor | «Account» in the settings shows the name and the groups. |
| Ask both agents the same question at the cloud endpoint | Each one finds only the project of its person, and nothing confidential. |
| Let the agent of Lukas write a note for Rietli | After about ten seconds, it waits in quarantine in the editor. |
| Release it, without confirming | The agent does not find it. |
| Confirm it | The agent finds it. |
| Let the agent of Lukas write a note for Sonnenhalde | taflux refuses. |

In an empty knowledge base, there is nothing to search yet. Check this instead: an administrator creates a bundle that
the group of a second person may read, and writes a note in it. The second person sees both, but not the bundle `inbox`,
and cannot create a bundle.

## 6. Back up, and restore once

[Backup and restore](../deployment/backup-and-restore.md) says what the service `backup` saves. Two things it does not save:

- **the data of Rauthy.** Stop Rauthy, and copy the content of its volume `rauthy-data` to a safe place, together with
  `RAUTHY_ENC_KEY` and `RAUTHY_ENC_KEY_ID`. Without the accounts, the confirmations in the knowledge base name nobody.
- **the `.env` files** of all three servers. Keep the values in a password manager.

[Restore a backup](restore-a-backup.md) once before real use. A backup nobody has restored is only a hope.

## 7. From the demo to real use

**Throw all of the demo away instead of deleting single notes or bundles.** Deleted texts stay in the Git history and in the
backups, and the demo persons could still sign in.

> [!CAUTION]
> These steps delete the knowledge base, its databases, the accounts and the backups for good. Make sure that nothing of
> your own is in them.

1. **Cloud endpoint and inside:** on both servers, run the command from step 4 with `down -v` instead of `up -d`. It stops
   the services and deletes their databases.
2. **Identity provider:** if it contains only the demo, `docker compose -f compose.idp-host.yaml down -v`. If it already has
   accounts of your own, delete only the demo persons (`…@ingenieurbuero.test`) and the groups nobody needs.
3. **Inside:** delete the folder of the knowledge base (`bundle`) and the folder of the backups (`TAFLUX_BACKUP_DIR`).
   Then create the folder of the backups again, empty.
4. **S3**, if you use it: delete the backups in the bucket, or use another bucket, **before** the next start. Otherwise, the
   next backup goes on in the old one, and the demo stays in it.
5. Delete `demo-ids.yaml`.
6. Begin again at step 2, without the demo. The certificates, the firewalls and the `.env` files can stay; only the secret of
   the client `taflux-editor` is a new one.

## At Infomaniak

There are scripts for the identity provider and for the inside server. **For the cloud endpoint, there is no script yet.**
Backups on the S3 storage of Infomaniak are planned.

> [!NOTE]
> On 29 December 2026, the identity provider was set up in this way, filled with the demo, and started again after it had
> switched itself off. Not tried yet: replacing the server and renewing the certificate.

### The identity provider

You need a name in the DNS, a project in the Public Cloud, and on your own computer the program `openstack`
(on a Mac: `brew install openstackclient`).

1. In the Infomaniak Manager, download the file `OpenStackRC` of the project. Then sign in. This holds only for the
   current window of the terminal:

   ```bash
   source <the downloaded file>
   read -rs OS_PASSWORD && export OS_PASSWORD   # the password of the OpenStack user, PCU-…
   openstack server list
   ```

   In the shell of a Mac, the first line says `no coprocess`. This does no harm: the second line sets the password.

2. Reserve an IP address, only once. It costs something as long as it exists, also while the server is off:

   ```bash
   openstack port create --network ext-net1 taflux-idp -f yaml -c fixed_ips
   ```

3. In the DNS, create a record of type A that leads from the name to the IPv4 address. Leave out IPv6.

4. In the folder of taflux:

   ```bash
   bash deploy/infomaniak/create-idp.sh idp.example.com
   ```

   It asks for the e-mail address of the administrator and for a password for the first sign-in. After some minutes, it
   says `OK`. If it says `ERROR`, it names the step and saves the log of the server.

5. Sign in at `https://idp.example.com/auth/v1/account`. **Change the password at once:** OpenStack keeps the first one.
   Then register two passkeys. Without a mail server, whoever loses the only one cannot get in any more.

The server accepts connections at port 443, and at port 80 for Let's Encrypt. It has no SSH.

**It switches itself off** 175 minutes after every start, because every hour begun is billed. Start it again with
`openstack server start taflux-idp`. If it shall keep running, put `TAFLUX_SHUTDOWN_AFTER_MIN=0` in front of the command
in step 4.

**To update it, replace it.** Accounts, keys, certificate and address stay. Press Enter when the script asks for the e-mail
address:

```bash
openstack server delete --wait taflux-idp
bash deploy/infomaniak/create-idp.sh idp.example.com
```

> [!CAUTION]
> Never delete the volume `taflux-idp`. It contains the only copy of the accounts and their keys, until you have a
> [backup](#6-back-up-and-restore-once).

On a server you set up yourself, enter `TAFLUX_IDP_PORT=443` and `TAFLUX_IDP_ISSUER=idp.example.com/auth/v1`
([Sign in with two servers](sign-in-with-two-servers.md)). The scripts below do it by themselves.

### The inside server, for a private demo

> [!CAUTION]
> **Only for a private demo. Never use this in production.**
>
> - The scripts need an API token with `dns:write`. **It can change the DNS of every domain in your account at
>   Infomaniak.** Whoever steals it can redirect your websites and your e-mail, and obtain valid certificates for them.
> - The server gets another IP address at every start. This saves the price of a reserved address, but the server is not
>   reachable for everybody at once.
>
> In production, reserve a fixed IPv4 address, enter it into the DNS by hand, and do not create such a token.

> [!NOTE]
> On 29 December 2026, the inside server was created in this way, stopped, and started with a new address. The sign-in and
> the search by meaning worked before and after. Starting took 3 minutes, stopping 2.5. Not tried yet: letting it run
> longer, switching itself off, replacing the server, bringing a new version there, and the endpoint for agents.

The server runs the medium demo with the [models of Infomaniak](../crosscutting/models.md#set-up-a-provider), without a
cloud endpoint. Everybody reaches the editor and must sign in. Only your computer reaches SSH and the endpoint for agents.

**You need:**

- the identity provider from above, filled [with the demo](#with-the-demo). `TAFLUX_EDITOR_URL` is the address without a
  port, for example `https://app.example.com`;
- the file with the IDs of the persons (`demo-ids.yaml`), and the secret of the client `taflux-editor`;
- the number of your product «AI Services», and its key;
- an API token from the Infomaniak Manager with `dns:read` and `dns:write`, nothing else, that expires soon. Keep it in a
  password manager. The scripts ask for it and do not store it;
- Docker and Node.js 26 on your computer.

1. Build the images. This runs all tests:

   ```bash
   bash deploy/infomaniak/build-images.sh
   ```

2. Sign in to OpenStack as [above](#the-identity-provider), and create the server:

   ```bash
   bash deploy/infomaniak/create-app.sh app.example.com idp.example.com --ids demo-ids.yaml
   ```

   At the end, it says `OK` and the address of the editor. The first time, it also creates a key for SSH in
   `~/.ssh/taflux-app`.

**Every day:**

| What | Command |
| --- | --- |
| Start it, and the identity provider with it | `bash deploy/infomaniak/start-app.sh` |
| Let it run two hours longer. Works while it is running, and several times | `bash deploy/infomaniak/extend-app.sh 2` |
| Stop both, and give the address back | `bash deploy/infomaniak/stop-app.sh` |
| Bring the last commit there, after building the images | `bash deploy/infomaniak/deploy-app.sh` |

**It switches itself off** 175 minutes after every start. If you stop it yourself to save the next hour, begin 10 minutes
before the hour is over. After it has switched itself off, its address stays reserved and costs something until you run
`stop-app.sh`, or until the next start: `start-app.sh` gives the old address back and takes a new one.

`start-app.sh` starts both servers at the same time. It waits up to 180 seconds until the server is in the network, and
then up to 90 seconds for the editor. If it gives up, the error names the file with the log of the server.

While both servers are off, the volumes and the address of the identity provider still cost something.

If you change your internet connection, run `start-app.sh` again: it opens the firewall for your new address.

> [!CAUTION]
> Never delete the volume `taflux-app`. It contains the knowledge base, and the passwords of the database and of the
> backups. There is no copy anywhere else yet.

**To look at it from the inside,** for example at the log of the editor:

```bash
ssh -i ~/.ssh/taflux-app -o UserKnownHostsFile=~/.ssh/taflux-app-known_hosts -o HostKeyAlias=taflux-app \
  debian@app.example.com sudo taflux-app compose logs --tail 50 taflux-editor
```

When the demo is over, delete the API token in the Infomaniak Manager.

## Decisions

- [ADR 0116](../../adr/0116-compose-files-for-the-cloud-endpoint-on-a-server-of-its-own.md): the cloud endpoint on a server of its own
- [ADR 0117](../../adr/0117-identity-provider-on-a-server-of-its-own-reached-through-a-forwarder.md): the identity provider on a server of its own
- [ADR 0121](../../adr/0121-the-server-of-the-identity-provider-is-replaced-its-accounts-are-on-a-volume.md): the server of the identity provider is replaced, not changed
- [ADR 0122](../../adr/0122-the-inside-server-at-infomaniak-gets-new-addresses-and-ready-images.md): the inside server at Infomaniak
- [ADR 0118](../../adr/0118-a-note-from-a-cloud-endpoint-waits-in-the-inbox-of-its-target-bundle.md): a new knowledge base has the bundle `inbox`

## See also

- [Risks and open points](../quality/risks.md): read this before real use
- [Settings of the services (.env)](../deployment/settings.md)
- [Set up HTTPS](set-up-https.md)
