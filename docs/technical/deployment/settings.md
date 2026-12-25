---
type: Deployment View
title: "Settings of the services (.env)"
description: "Which passwords and settings the services need, and what happens when one is lost or changed."
tags: [deployment, settings, passwords]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T03:30:00Z" }
x-doc-code:
  - .env.example
  - compose.yaml
  - compose.idp.yaml
  - compose.llm-external.yaml
  - docker/postgres/roles.sh
  - docker/postgres/init-spaces.sh
---

# Settings of the services (.env)

Passwords, keys and addresses are in the file `.env`, in the same folder as `compose.yaml`.
Docker Compose reads it at the start and gives each service only the values it needs.

The template is [`.env.example`](../../../.env.example). It names every setting with an
explanation and its default. This page only explains what the template does not say.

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

An early version of `.env.mini` with example values can still be found in the Git history.
**These values are public. Never use them for real data.**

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
| Language of the word search | `TAFLUX_FTS_*` | German |
| Agents with a person of their own | `TAFLUX_AGENT_PERSON_*` | the agents act for the single person; only without an identity provider |
| Memory of the databases | `TAFLUX_PG_SHARED_BUFFERS`, `TAFLUX_PG_CLOUD_SHARED_BUFFERS` | 1 GB and 256 MB |
| [Suggester](../building-blocks/suggester.md) with a model at a provider | `TAFLUX_LLM_EGRESS_TOML`, `TAFLUX_LLM_EXTERNAL_MODEL`, `TAFLUX_LLM_EXTERNAL_API_KEY` | not used |

For knowledge in another language, set `TAFLUX_FTS_*` before the first start. A later change
of the language builds the search index again.

`TAFLUX_FTS_EXTRA_STOPWORDS` names words that the word search ignores. A word that is in almost every
section makes the search slower and hardly helps to find anything. But taflux then finds this word only by
meaning, so add one only if it really slows down the search.

Higher values for the memory of the databases can make the search faster. Docker must give the container
more memory than this value. The defaults have not been measured.

The three values for a model at a provider only work together with `compose.llm-external.yaml`
and a [setting of the trust space](../interfaces/settings-files.md). Texts of every
classification then go to the provider, also `secret`.

## Values without Docker Compose

`compose.yaml` does not pass these values on, so writing them into `.env` has no effect. A server started
by hand reads them from its environment. For Docker Compose, add them to the services in a file of your own:

| Value | Effect | Default |
| --- | --- | --- |
| `TAFLUX_VECTOR_MAX_SCAN_TUPLES` | how many sections the search by meaning reads at most when it is limited to a folder or a filter | 20,000 |
| `TAFLUX_VECTOR_EXACT_LIMIT` | up to how many sections it then compares one by one if it has found too few | 20,000 |
| `TAFLUX_TIMING` | writes the duration of each step into the log, for the named tools or for `all` | off |
| `TAFLUX_GIT_FSMONITOR` | makes Git faster with very many files; only on macOS | off |
| `TAFLUX_GIT_MAINTENANCE_AT` | time at which Git tidies up at night, for example `02:30`; set it for [every service that writes](../runtime/write-path.md#git-settings-in-the-knowledge-base) | after commits |
| `TAFLUX_INDEXER_CHECK_CYCLE_DAYS` | in how many days the index service compares every bundle with Git once; `0` switches it off | 7 |

Higher values for the search make it more complete, but slower.

## Changing a value

Change `.env` and run `docker compose up -d` with the same files as at the first start. Docker
Compose starts the affected services again. Some values need more:

| Value | What to consider |
| --- | --- |
| `TAFLUX_PG_…_PASSWORD` | PostgreSQL stores the password at the first start. After a change, `taflux-roles.sh` must run in `postgres` and in `postgres-cloud`. It deletes the search index, which the index service then builds again. |
| `POSTGRES_SUPER_PASSWORD` | It only has an effect at the first start. After that, it must be changed in PostgreSQL. |
| `BACKUP_CIPHER_PASS`, `RESTIC_PASSWORD` | Do not simply change them: existing backups can only be read with the old value. |
| `TAFLUX_AUTH_SECRET` | Everyone has to sign in to the editor again. |
| `TAFLUX_MODEL_API_KEY` | The model server needs the same value. |

## Decisions

- [ADR 0051](../../adr/0051-immer-eine-bekannte-person.md): always a known person
- [ADR 0072](../../adr/0072-narrowed-search-index-first-exact-up-to-a-limit.md): the search in a folder or with a filter
- [ADR 0111](../../adr/0111-edge-suggestions-by-a-model-at-a-provider-only-for-the-whole-closed-trust-space.md): a language model at a provider

## See also

- [Settings in the knowledge base](../interfaces/settings-files.md)
- [Backup and restore](backup-and-restore.md)
- [One server or several](one-or-several-servers.md)
- [Sign-in](../runtime/sign-in.md)
- [Models](../crosscutting/models.md)
- [Connect an identity provider](../guides/connect-an-identity-provider.md)
- [Run taflux with Docker Compose](../guides/run-with-docker-compose.md)
- [Set up taflux for development](../guides/development-setup.md)
