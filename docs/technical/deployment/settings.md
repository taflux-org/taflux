---
type: Deployment View
title: "Settings of the services (.env)"
description: "Which passwords and settings the services need, and what happens when one is lost or changed."
tags: [deployment, settings, passwords]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-27T08:00:00Z" }
x-doc-code:
  - .env.example
  - .env.example.einzelperson
  - .env.example.prod-demo
  - compose.yaml
  - docker/compose/compose.idp.yaml
  - docker/compose/compose.https.yaml
  - docker/compose/compose.llm-external.yaml
  - docker/compose/compose.models-external.yaml
  - packages/mcp-server/src/server.ts
  - packages/mcp-server/src/delivery-log.ts
  - packages/mcp-server/src/auth/protected-resource.ts
  - packages/mcp-server/src/operations/search-index.ts
  - packages/mcp-server/src/bin/indexer.ts
  - packages/mcp-server/src/bin/suggester.ts
  - packages/mcp-server/src/indexer/note-pool.ts
  - packages/mcp-server/src/inbox/takeover.ts
  - docker/postgres/roles.sh
  - docker/postgres/init-spaces.sh
---

# Settings of the services (.env)

Passwords, keys and addresses are in the file `.env`, in the same folder as `compose.yaml`.
Docker Compose reads it at the start and gives each service only the values it needs. The other Compose files
are in `docker/compose/`; they use the same `.env`.

The template is [`.env.example`](../../../.env.example). It names every value that Docker Compose reads from
`.env`, with an explanation and its default. This page explains what the template does not say. taflux knows a
few more values; they are [below](#values-without-docker-compose).

| Where | What belongs there |
| --- | --- |
| `.env` | how the services run: passwords, addresses, models, backup |
| [files in the knowledge base](../interfaces/settings-files.md) | what applies to the knowledge: roles, [trust spaces](../glossary/trust-space.md), vocabulary |

## Protecting the file

`.env` contains passwords in plain text. It does not belong in Git, and the project already
excludes it. Only the person who runs taflux should be able to read it.

The backup does not contain `.env`. Keep these values in a password manager:

- `BACKUP_CIPHER_PASS` and `RESTIC_PASSWORD`: without them, the backups cannot be read.
- `RAUTHY_ENC_KEY`, if Rauthy is used: without it, a restored Rauthy cannot read its secrets.

All other passwords and keys can be created again.

### Files of the demos

Each demo setup has a file of its own, for example `.env.mini`. The guide creates it with new
values in its first step. It then contains real passwords and, with a backup to S3, also the
keys for the storage. Like `.env`, it does not belong in Git.

Two examples are in Git, so that you can see a complete file:

| File | For |
| --- | --- |
| [`.env.example.einzelperson`](../../../.env.example.einzelperson) | the demo for [one person alone](../../getting-started-demo/02-einzelperson.md) (in German) |
| [`.env.example.prod-demo`](../../../.env.example.prod-demo) | the inside server of an [installation on three servers](../guides/install-for-production.md), with demo data |

Their passwords are random. A value in `<…>` comes from somewhere else, for example from your own
model servers, and says from where. Use a copy, for example
`cp -n .env.example.prod-demo .env.prod-demo`, never the example itself.

An early version of `.env.mini` with example values can still be found in the Git history.
**All these values are public. Never use them for real data.**

## Required values

If one of them is missing, Docker Compose stops with a message that names it.

| Value | Purpose |
| --- | --- |
| `POSTGRES_SUPER_PASSWORD` | administrator of the databases; no taflux service uses it |
| `TAFLUX_PG_CLOSED_PASSWORD`, `TAFLUX_PG_CLOUD_PASSWORD` | the endpoints read their database |
| `TAFLUX_PG_INDEXER_PASSWORD` | the index service writes the databases |
| `TAFLUX_INDEXER_TOKEN` | the endpoints call the index service |
| `TAFLUX_INBOX_TOKEN` | the index service calls `taflux-cloud` |
| `TAFLUX_MODEL_API_KEY` | access to the model server |
| `BACKUP_CIPHER_PASS`, `RESTIC_PASSWORD` | encryption of the backups |
| `TAFLUX_GIT_AUTHOR_NAME`, `TAFLUX_GIT_AUTHOR_EMAIL` | author of commits if the sign-in names no person |

`openssl rand -hex 32` creates a suitable password. In addition, taflux needs a
[sign-in](../runtime/sign-in.md): either the values for one single person or those for an
identity provider.

## Optional values

| Topic | Values | Default |
| --- | --- | --- |
| Folders | `TAFLUX_BUNDLE_DIR`, `TAFLUX_BACKUP_DIR` | `./bundle`, `./backups` |
| [Cloud endpoint](../ux/usage-contexts/one-person-several-models.md) | `TAFLUX_CLOUD_PROFILE`, `TAFLUX_CLOUD_PG_URL` | writes only, does not search |
| [Backup](backup-and-restore.md) | `BACKUP_TARGET`, `BACKUP_PROFILE`, `RESTIC_REPOSITORY`, `AWS_*` | to a folder |
| [Review cycle](../runtime/review-cycle.md) | `TAFLUX_REVIEW_CYCLE*` | daily at 03:00 |
| [HTTPS](../guides/set-up-https.md) | `TAFLUX_HTTPS_*` | off; only with `compose.https.yaml` |
| [Cloud endpoint on its own server](../guides/run-the-cloud-endpoint-on-its-own-server.md) | `TAFLUX_CLOUD_HOST`, `TAFLUX_CLOUD_ADDRESS`, `TAFLUX_CLOUD_CA_DIR` | off; only with `compose.inside-host.yaml` |
| [Identity provider on its own server](../guides/sign-in-with-two-servers.md) | `TAFLUX_IDP_*` | off; only with `compose.inside-host-sign-in.yaml` |
| Language of the word search | `TAFLUX_FTS_*` | German |
| Agents with a person of their own | `TAFLUX_AGENT_PERSON_*` | the agents act for the single person; only without an identity provider |
| [Git tidies up at night](../runtime/write-path.md#git-settings-in-the-knowledge-base) | `TAFLUX_GIT_MAINTENANCE_AT` | after commits |
| [Comparison of every bundle with Git](../building-blocks/index-service.md#other-tasks) | `TAFLUX_INDEXER_CHECK_CYCLE_DAYS` | every 7 days; `0` switches it off |
| Nightly comparison of the database of the cloud with Git | `TAFLUX_INDEXER_RECONCILE_AT` | `03:30` |
| Search by meaning in a folder or with a filter | `TAFLUX_VECTOR_MAX_SCAN_TUPLES`, `TAFLUX_VECTOR_EXACT_LIMIT` | 20,000 each |
| [Encrypted log of what agents received](../guides/record-what-agents-receive.md) | `TAFLUX_DELIVERY_LOG_KEYS`, `TAFLUX_DELIVERY_LOG_DAYS` | off; 90 days |
| Duration of each step of a tool call in the log | `TAFLUX_TIMING` | off |
| Memory of the databases | `TAFLUX_PG_SHARED_BUFFERS`, `TAFLUX_PG_CLOUD_SHARED_BUFFERS` | 1 GB and 256 MB |
| [Embedding model and reranker at a provider](../crosscutting/models.md#set-up-a-provider) | `TAFLUX_MODELS_EXTERNAL_*`, `TAFLUX_EMBED_EXTERNAL_*`, `TAFLUX_RERANK_EXTERNAL_*` | off; only with `compose.models-external.yaml` |
| [Suggester](../building-blocks/suggester.md) with a model at a provider | `TAFLUX_LLM_EGRESS_TOML`, `TAFLUX_LLM_EXTERNAL_MODEL`, `TAFLUX_LLM_EXTERNAL_API_KEY` | not used |

For knowledge in another language, set `TAFLUX_FTS_*` before the first start. A later change
of the language builds the search index again.

`TAFLUX_FTS_EXTRA_STOPWORDS` names words that the word search ignores. A word that is in almost every
section makes the search slower and hardly helps to find anything. But taflux then finds this word only by
meaning, so add one only if it really slows down the search.

`TAFLUX_VECTOR_MAX_SCAN_TUPLES` says how many sections the search by meaning reads at most when it is
limited to a folder or a filter. If it has found too few, and the folder or filter contains at most
`TAFLUX_VECTOR_EXACT_LIMIT` sections, it compares all of them one by one. Higher values make the search more
complete, but slower.

`TAFLUX_TIMING` helps to find out why a call is slow. It contains names of tools, separated by commas, or `all`.

> [!CAUTION]
> The nightly comparison removes sections from the database of the cloud that must not be there. Do not switch
> it off with `off`. The time must be written as `HH:MM`, for example `03:30`. With any other value, the index
> service does not start.

Higher values for the memory of the databases can make the search faster. Docker must give the container
more memory than this value. The defaults have not been measured.

The three values for the suggester with a model at a provider only work together with `compose.llm-external.yaml`
and a [setting of the trust space](../interfaces/settings-files.md). Texts of every
classification then go to the provider, also `secret`.

## Values without Docker Compose

`compose.yaml` does not pass these values on, so writing them into `.env` has no effect. A server started
by hand reads them from its environment. For Docker Compose, add them to the services in a file of your own.
Nobody needs them for normal operation.

**Search and index**

| Value | Effect | Default |
| --- | --- | --- |
| `TAFLUX_VECTOR_OVERSAMPLE` | how many times more sections the search by meaning collects with the short vectors before it compares them with the full ones | 4 |
| `TAFLUX_RERANK_MAX_CHARS` | how many characters of a text the reranker reads at most | 4,000 |
| `TAFLUX_EMBED_QUERY_INSTRUCTION` | the sentence in front of every query that tells the embedding model its task; empty: none | a sentence for the search in a knowledge base |
| `TAFLUX_INDEX_WORKERS` | how many notes the index service prepares at the same time when 500 or more have changed; `0`: one after the other | processor cores minus one, at most 8 |

A higher `TAFLUX_VECTOR_OVERSAMPLE` makes the search more accurate, but slower.

**How often**

| Value | Effect | Default |
| --- | --- | --- |
| `TAFLUX_INBOX_POLL_SECONDS` | how often `taflux-editor` looks for new notes from the cloud endpoint, 1 to 3600 | 10 |
| `TAFLUX_SUGGESTER_POLL_SECONDS` | how often the suggester asks Git for new commits, 5 to 3600 | 30 |

**Encrypted log**

| Value | Effect | Default |
| --- | --- | --- |
| `TAFLUX_DELIVERY_LOG_DIR` | the folder for the [encrypted log](../guides/record-what-agents-receive.md); it must exist and lie outside the knowledge base | none; `compose.yaml` sets a volume of its own |

**Sign-in with an identity provider**

| Value | Effect | Default |
| --- | --- | --- |
| `TAFLUX_OIDC_GROUPS_MAX_AGE_SECONDS` | after how many seconds the editor asks again for the groups of a person, 0 to 600; only useful for testing | 600 |
| `TAFLUX_TRUSTED_ORIGINS` | further addresses, separated by spaces or commas, from which a browser may sign in to the editor | only the address of the editor |
| `TAFLUX_AUTH_SERVERS` | the addresses an agent endpoint names as the place to sign in | the identity provider |

**Git**

| Value | Effect | Default |
| --- | --- | --- |
| `TAFLUX_GIT_FSMONITOR` | makes Git faster with very many files; only on macOS | off |

`compose.yaml` sets the addresses, names and sizes of the models itself (`TAFLUX_EMBED_*`, `TAFLUX_RERANK_*`,
`TAFLUX_LLM_URL`). Another model needs a change there; what each one must be able to do is in
[Models](../crosscutting/models.md).

`compose.yaml` also sets the addresses between the index service, `taflux-editor` and the cloud endpoint
(for example `TAFLUX_INBOX_REMOVE_CLOUD`). They only change with
[two servers](one-or-several-servers.md#settings-for-two-servers).

## Changing a value

Change `.env` and run `docker compose up -d` with the same files as at the first start. Docker
Compose starts the affected services again. Some values need more:

| Value | What to consider |
| --- | --- |
| `TAFLUX_PG_…_PASSWORD` | PostgreSQL stores the password at the first start. After a change, `taflux-roles.sh` must run in `postgres` and in `postgres-cloud`. It deletes the search index, which the index service then builds again. |
| `POSTGRES_SUPER_PASSWORD` | It only has an effect at the first start. After that, it must be changed in PostgreSQL. |
| `BACKUP_CIPHER_PASS`, `RESTIC_PASSWORD` | Do not simply change them: existing backups can only be read with the old value. |
| `TAFLUX_DELIVERY_LOG_KEYS` | Lines that already exist still need the old private key. Keep it until their period is over. |
| `TAFLUX_AUTH_SECRET` | Everyone has to sign in to the editor again. |
| `TAFLUX_MODEL_API_KEY` | The model server needs the same value. |

## Decisions

- [ADR 0051](../../adr/0051-immer-eine-bekannte-person.md): always a known person
- [ADR 0072](../../adr/0072-narrowed-search-index-first-exact-up-to-a-limit.md): the search in a folder or with a filter
- [ADR 0111](../../adr/0111-edge-suggestions-by-a-model-at-a-provider-only-for-the-whole-closed-trust-space.md): a language model at a provider

## See also

- [Settings in the knowledge base](../interfaces/settings-files.md)
- [Backup and restore](backup-and-restore.md)
- [Record what agents receive](../guides/record-what-agents-receive.md)
- [One server or several](one-or-several-servers.md)
- [Sign-in](../runtime/sign-in.md)
- [Models](../crosscutting/models.md)
- [Connect an identity provider](../guides/connect-an-identity-provider.md)
- [Run taflux with Docker Compose](../guides/run-with-docker-compose.md)
- [Set up HTTPS](../guides/set-up-https.md)
- [Set up taflux for development](../guides/development-setup.md)
- [Change the code](../guides/change-the-code.md)
