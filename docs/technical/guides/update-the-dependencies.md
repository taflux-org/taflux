---
type: Guide
title: "Update the dependencies"
description: "Where the versions of other projects are fixed, how to notice newer ones, and how to update them."
tags: [guide, maintenance, dependencies, security]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T14:30:00Z" }
x-doc-code:
  - scripts/images.sh
  - deploy/infomaniak/build-images.sh
  - deploy/infomaniak/app/postgres-ready.Dockerfile
  - Dockerfile
  - docker/postgres/Dockerfile
  - docker/backup/Dockerfile
  - compose.yaml
  - package.json
  - pnpm-workspace.yaml
  - .github/workflows/ci.yml
  - packages/mcp-server/test/images-pinned.test.ts
---

# Update the dependencies

**Goal:** taflux uses current versions of other projects, and you notice security updates in time.

taflux fixes the versions, so that a build next month gives the same result as today's. The price: **updates do not
arrive by themselves.** Look for them once a month, and before a release.

## What is fixed where

| What | Where the version is | How to notice a newer one |
| --- | --- | --- |
| Images of other projects: Node.js, PostgreSQL, rpxy, HAProxy, llama.cpp, static-web-server, Rauthy, Keycloak | `Dockerfile`, `docker/*/Dockerfile`, `compose.yaml`, `docker/compose/*.yaml`, each with a checksum | `bash scripts/images.sh` |
| npm packages | `package.json` of each package; exactly in `pnpm-lock.yaml` | `pnpm outdated -r` and `pnpm audit` |
| pnpm | `packageManager` in `package.json` | releases of pnpm |
| Extensions of PostgreSQL: `pgvector`, `pg_search` | `PGVECTOR_VERSION`, `PG_SEARCH_VERSION` and `PGRX_VERSION` in `docker/postgres/Dockerfile` | releases of the two projects |
| Actions on GitHub | `.github/workflows/ci.yml`, only the major version | releases of each action |

**Not fixed:** the packages of Debian and the Rust compiler in the images. Each build fetches their current version.
The [model servers](run-the-models-on-a-mac.md) run outside Docker and have a version of their own.

## Before every update

1. **Read the release notes,** above all «Breaking changes» and «Upgrading». A new first number, or a new second one in
   a version that begins with `0.`, often requires a change.
2. **Back up what cannot be built again.** The search index can. The [knowledge base](../deployment/backup-and-restore.md),
   and the accounts in Rauthy or Keycloak, cannot.
3. Update one thing at a time if possible. If something fails, the cause is then clear.

## Images

`scripts/images.sh` asks the registries and, for the latest release, GitHub. It changes nothing:

| Answer | Meaning |
| --- | --- |
| `ok` | nothing newer |
| `newer` with a new line | A later version, or the same one built again with updates. For Node.js and PostgreSQL, it stays within the major version, for HAProxy within 3.4. Read the release notes, then put this line in the place of the old one. |
| `?` | The registry or GitHub did not answer. Try again later. |

The checksum of another version you have chosen:

```bash
docker buildx imagetools inspect ghcr.io/junkurihara/rust-rpxy:0.14.1 --format '{{.Manifest.Digest}}'
```

1. Replace the version and the checksum everywhere they stand. The test `images-pinned.test.ts` fails if one place was
   forgotten or a checksum is missing.
2. Run the [five checks](run-tests.md).
3. Build, and only then start. If the build fails, the running installation stays as it is. Use the same files as at
   the [first start](run-with-docker-compose.md#3-start):

```bash
docker compose build
docker compose up -d
```

Some images need more:

| Image | What to consider |
| --- | --- |
| PostgreSQL, within version 18 | `pg_search` is compiled again, which takes 10 to 30 minutes. For a server with another processor, see [below](#the-kept-postgresql-image). |
| PostgreSQL, a new major version | It cannot open the old data folder, and `pg_search` must support it. The search index is built again. This is a decision of its own. |
| Node.js, a new major version | Also change `engines` in `package.json`, `.nvmrc` and `ci.yml`. |
| Rauthy | Some versions change the format of the database, and there is no way back without a backup. From 0.37 to 0.38 this is the case. |
| HAProxy, a new line | 3.4 gets updates for years. A newer line is a decision of its own; then also change the line in `scripts/images.sh`. |
| llama.cpp | It appears several times a day, but not every version has an image. An update is only needed for a security problem or a new model. This image runs only on the [server of the cloud endpoint](run-the-cloud-endpoint-on-its-own-server.md); the [other model servers](#model-servers) are updated separately. |
| Keycloak | The file with the realm is only read at the first start. Test it with an empty volume. |

### Save the accounts in Rauthy

Rauthy must not run while its volume is copied. `taflux-mini` stands for the name of your project (`docker volume ls`
shows it):

```bash
docker stop $(docker ps -q --filter label=com.docker.compose.project=taflux-mini \
  --filter label=com.docker.compose.service=rauthy)
docker run --rm -v taflux-mini_rauthy-data:/data:ro -v "$HOME:/backup" node:26-trixie-slim \
  tar -czf /backup/rauthy-data.tgz -C /data .
```

The file contains the accounts. Keep it in a safe place, and delete it when it is no longer needed.

## npm packages

```bash
pnpm outdated -r
pnpm audit
```

- **Within the allowed range:** `pnpm update -r` changes `pnpm-lock.yaml`.
- **A new major version:** change the number in `package.json` and run `pnpm install`. Do this for one package at a time.
- **A new package with an install script** stops `pnpm install`. Decide in `pnpm-workspace.yaml`, under `allowBuilds`,
  whether the script may run.
- **`overrides` in `pnpm-workspace.yaml`:** the comment says when an entry is no longer needed. Check this at every update.

Then run the [five checks](run-tests.md). After a new version of Playwright, the browser must be
[installed again](run-tests.md).

## Extensions of PostgreSQL

`PGRX_VERSION` must be the version that `pg_search/Cargo.toml` of the new `pg_search` names. Otherwise, the build fails.

- The [search depends on how `pg_search` works](../quality/risks.md#dependencies) with divided tables. Run all tests
  against the new image: `docker compose -f docker/compose/compose.dev.yaml build`, then the five checks.
- An existing database keeps the old version of an extension, because taflux does not update it. This has not been
  practiced. The safe way is to let the index service build the databases again from Git.
- `pg_search` is under the AGPL: the image contains its source code. If you pass the image on, your own mirror needs the
  new version too.

### The kept PostgreSQL image

`deploy/infomaniak/build-images.sh` builds the images for a server with an Intel or AMD processor. On a Mac with an Apple
processor, compiling `pg_search` for it takes long. So the script keeps the finished PostgreSQL image as a file in
`../taflux-docker`, next to the project folder, and takes both extensions out of it at the next build.

The file name contains the three versions, for example `taflux-pg-amd64-18.7-0.8.7-0.26.6.tar.gz`: PostgreSQL,
`pgvector`, `pg_search`. At every start, the script reads the versions wanted from `docker/postgres/Dockerfile`:

| Version | Line in `docker/postgres/Dockerfile` |
| --- | --- |
| PostgreSQL | `ARG PG_IMAGE=postgres:18.7-trixie@sha256:…` |
| `pgvector` | `ARG PGVECTOR_VERSION=v0.8.7` |
| `pg_search` | `ARG PG_SEARCH_VERSION=0.26.6` |

- **A file with these versions exists:** the script uses it, after checking the versions inside the image too.
- **No file fits,** for example after an update: it builds the extensions once and keeps a new file. It creates the folder
  if it is missing. You need to do nothing.
- **It cannot write into the folder:** it stops before the long build and says so. `TAFLUX_IMAGE_STORE` names another
  folder.

The script never changes or deletes an existing file. Delete those of old versions yourself.

A change of anything else, such as the packages of Debian or `PGRX_VERSION`, does not change the name. To build the
extensions again, move the file away.

## Model servers

```bash
brew upgrade llama.cpp
bash scripts/models.sh stop
bash scripts/models.sh start
```

A new version of the program needs no other change. A new **embedding model** does: all vectors are computed again
([Changing a model](../crosscutting/models.md#changing-a-model)).

## See also

- [Run taflux with Docker Compose](run-with-docker-compose.md)
- [Run the cloud endpoint on its own server](run-the-cloud-endpoint-on-its-own-server.md)
- [Run the tests](run-tests.md)
- [Change the code](change-the-code.md)
- [Risks and open points](../quality/risks.md)
