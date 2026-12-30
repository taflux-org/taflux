---
type: Guide
title: "Run taflux with Docker Compose"
description: "How to set up, check, update and look after an installation with Docker Compose."
tags: [guide, deployment, docker]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-27T08:00:00Z" }
x-doc-code:
  - compose.yaml
  - Dockerfile
  - .env.example
  - docker/check-separation.sh
  - docs/getting-started-demo/neue-wissensbasis.sh
  - packages/mcp-server/src/bin/expire-quarantine.ts
  - packages/mcp-server/src/operational-notices.ts
---

# Run taflux with Docker Compose

**Goal:** All services of taflux run on one computer, and you know that they are separated from each
other as intended.

To try out a complete example with invented data, use the
[demo setups](../../getting-started-demo/README.md) (in German) instead.

> [!CAUTION]
> The connections are not encrypted. This is only safe because all ports are bound to `127.0.0.1`. As
> soon as other computers need access, [set up HTTPS](set-up-https.md).

## What you need

- **Docker** with a current version of Docker Compose, for example Docker Desktop or OrbStack,
- **the two models** for the search. On a Mac, they run outside Docker:
  [Run the models on a Mac](run-the-models-on-a-mac.md). On Linux, this has not been tested:
  [Run the models on Linux](run-the-models-on-linux.md),
- **a sign-in:** an [identity provider](connect-an-identity-provider.md), or the values for one single
  person, only for a demo or a test.

All commands start in the folder of the project.

## 1. Create the settings

```bash
cp .env.example .env
chmod 600 .env
```

Fill in the [required values](../deployment/settings.md#required-values) and one kind of sign-in.
`openssl rand -hex 32` creates a password or a key.

**Use only letters and digits in the passwords of the databases.** `compose.yaml` puts them into
addresses, where characters such as `@` or `/` have a meaning of their own.

## 2. Create the knowledge base

taflux needs a Git repository. This script creates an empty one with the necessary settings. Replace the
name of the company and the group of the administrators:

```bash
bash docs/getting-started-demo/neue-wissensbasis.sh bundle "My company" administration
```

For one single person, this group must also be in `TAFLUX_SINGLE_PERSON_GROUPS`. Otherwise, nobody can
create a bundle.

An existing knowledge base can be copied instead: `git clone <address> bundle`. For another folder than
`./bundle`, set `TAFLUX_BUNDLE_DIR` in `.env`.

On a Linux server, the services must be able to write to this folder. They run as the user with the ID
10001, not as `root`.

## 3. Start

The models must already be running. Then:

```bash
docker compose up --build -d
```

The first time, this takes 10 to 30 minutes longer, because the database extension `pg_search` is
compiled. All tests also run during the build. If one fails, no image is created.

`compose.yaml` is the main file. The others are in `docker/compose/`. They add something to it, for example HTTPS.

For sign-in at an identity provider, add its files to **every** command, for example
`docker compose -f compose.yaml -f docker/compose/compose.idp.yaml up --build -d`.

## 4. Check

**Only the gateways can be reached from outside:**

```bash
docker compose ps
```

Expected: an arrow (`->`) in the column `PORTS` only for `gateway-editor` (8848), `gateway-local` (8849)
and `gateway-cloud` (8850), and for an identity provider from the demo files. The address in front of it is
always `127.0.0.1`.

**The endpoints answer:**

```bash
for p in 8848 8849 8850; do curl -s http://127.0.0.1:$p/health; echo; done
```

Expected: `{"status":"ok"}` three times.

**The services have no way to the internet:**

```bash
docker compose exec taflux-editor node -e \
  "fetch('https://example.com').then(()=>console.log('ERROR: internet reached')).catch(()=>console.log('ok: no internet'))"
```

Expected: `ok: no internet`.

**The cloud endpoint reaches nothing on the inside:**

```bash
bash docker/check-separation.sh
```

Expected: six lines that begin with `ok`. The texts are in German. With several Compose files, pass them
on: `bash docker/check-separation.sh -f compose.yaml -f docker/compose/compose.idp.yaml`.

**The index service has read the notes:**

```bash
docker compose exec postgres \
  psql -U taflux_closed -d taflux_closed -c "SELECT count(*) FROM docs"
```

Expected: the number of sections. In an empty knowledge base, it is 0.

Now open `http://localhost:8848` in the browser.

## Daily operation

| Task | Command |
| --- | --- |
| follow the log | `docker compose logs -f taflux-editor taflux-indexer` |
| stop; all data stays | `docker compose down` |
| start again | `docker compose up -d` |
| after an update of taflux | `docker compose up --build -d` |

> [!CAUTION]
> `docker compose down -v` also deletes the volumes. The index service builds the search index again,
> but the audit log of `taflux-cloud` and notes that have not been taken over from its inbox repository
> are lost, and so is the [encrypted log](record-what-agents-receive.md), except for its backup. With Rauthy or Keycloak, the accounts are lost too.

### What taflux does by itself

| Time (UTC) | Task |
| --- | --- |
| every hour, at 17 minutes past | [backup](../deployment/backup-and-restore.md) |
| 03:00 | [review cycle](../runtime/review-cycle.md) |
| 03:30 | the index service compares `taflux_cloud` with Git |
| 04:43 | delete expired texts from [quarantine](../runtime/quarantine.md) |

To see which texts would expire, without deleting anything:

```bash
docker compose run --rm quarantine-expiry \
  node packages/mcp-server/dist/bin/expire-quarantine.js --root /bundle
```

### Operational notices

taflux writes down what it notices, for example a section ID that exists twice, or a note that
differs from Git in the search index. Administrators see these notices in the editor under
«Settings» → «Operational notices», for 90 days. taflux sends them to nobody.

If a bundle differs, choose «Check…» at the bundle and then «Read again».

### Updates of other projects

taflux uses images of other projects, for example of Node.js and PostgreSQL. Their versions are fixed, so **security
updates do not arrive by themselves**. Once a month, look for newer ones with `bash scripts/images.sh`.
[Update the dependencies](update-the-dependencies.md) describes how to install them.

## If something does not work

| Message or problem | Cause and solution |
| --- | --- |
| `set it in .env` | A required value is missing. The message names it. |
| `Embedding service failed (502)` | The embedding model is not running. After it has been started, the index service continues by itself within about 10 seconds. |
| `401` or `403` from a model | [Problems with the models](run-the-models-on-a-mac.md#if-something-does-not-work) |
| `reranker failed, search kept its order` | The reranker is not running. The search continues without it. |
| «The list is not ready yet» in the editor | The index service is still reading the notes for the first time. |
| Saving is refused with `uncommitted_change` | Someone changed the file outside taflux. Commit or discard this change with Git. |
| `Pool overlaps` | Another setup uses the same network. Change `TAFLUX_INSIDE_SUBNET` and `TAFLUX_INDEXER_INSIDE_IP`. |
| `could not map anonymous shared memory` | PostgreSQL gets too little memory. Lower `TAFLUX_PG_SHARED_BUFFERS`, or give Docker more memory. |
| `database system was not properly shut down` | Harmless: PostgreSQL repairs itself after a crash. |

## See also

- [Services and networks](../deployment/services-and-networks.md)
- [Settings of the services (.env)](../deployment/settings.md)
- [Run the models on a Mac](run-the-models-on-a-mac.md)
- [Run the models on Linux](run-the-models-on-linux.md)
- [Restore a backup](restore-a-backup.md)
- [Update the dependencies](update-the-dependencies.md)
- [Connect an identity provider](connect-an-identity-provider.md)
- [Set up HTTPS](set-up-https.md)
- [Run the cloud endpoint on its own server](run-the-cloud-endpoint-on-its-own-server.md)
