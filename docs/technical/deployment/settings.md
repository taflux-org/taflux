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
`.env`, with its default and what is allowed. This page explains what each one does. Why a service gets a
value, or why it must not get it, stands in [`compose.yaml`](../../../compose.yaml), next to the line. Read it before
you change something there. taflux knows a few more values; they are [below](#values-without-docker-compose).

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
| `TAFLUX_INBOX_TOKEN` | the index service asks `taflux-cloud` to delete notes that have been taken over |
| `TAFLUX_MODEL_API_KEY` | access to the model server |
| `BACKUP_CIPHER_PASS`, `RESTIC_PASSWORD` | encryption of the backups |
| `TAFLUX_GIT_AUTHOR_NAME`, `TAFLUX_GIT_AUTHOR_EMAIL` | author of commits if the sign-in names no person |

`openssl rand -hex 32` creates a suitable password.

## Sign-in

taflux needs exactly one of the two kinds of [sign-in](../runtime/sign-in.md). Without one, or with both, it does
not start.

**One single person**, only for a demo or a test: whoever reaches a port works as this person.

| Value | Purpose |
| --- | --- |
| `TAFLUX_SINGLE_PERSON_ID` | stands in every confirmation; begins with a letter or a digit, at most 64 characters |
| `TAFLUX_SINGLE_PERSON_NAME` | the name the editor shows |
| `TAFLUX_SINGLE_PERSON_GROUPS` | her groups. They must be in `schema/roles.md` of the knowledge base, one of them as the group of the administrators; otherwise, nobody can create a bundle |
| `TAFLUX_AGENT_PERSON_ID`, `TAFLUX_AGENT_PERSON_NAME`, `TAFLUX_AGENT_PERSON_GROUPS` | a person of their own for the agents, for example `claude-agent`, if they should see less. It reads only bundles that name its group. Without these values, the agents act for the single person |

**An identity provider**, with `compose.idp.yaml`. The [guide](../guides/connect-an-identity-provider.md) describes
each step:

| Value | Purpose |
| --- | --- |
| `TAFLUX_OIDC_DISCOVERY_URL` | the address where the identity provider describes itself; ends in `/.well-known/openid-configuration` |
| `TAFLUX_OIDC_CLIENT_ID`, `TAFLUX_OIDC_CLIENT_SECRET` | the client of the editor at the identity provider |
| `TAFLUX_OIDC_SCOPES` | what the editor asks for. Rauthy hands out the groups only with `groups` |
| `TAFLUX_OIDC_GROUPS_CLAIM` | the field of the token that contains the groups |
| `TAFLUX_AUTH_SECRET` | protects the sessions in the editor |
| `TAFLUX_PG_AUTH_PASSWORD` | the editor stores the sessions in a database of its own, `taflux_auth` |
| `TAFLUX_EDITOR_PUBLIC_URL`, `TAFLUX_LOCAL_PUBLIC_URL`, `TAFLUX_CLOUD_PUBLIC_URL` | the addresses under which browsers and agents reach the endpoints. The identity provider must know them |
| `TAFLUX_CLOUD_EDITOR_URL` | the address of the editor in the links that agents at the cloud endpoint get; normally the same as `TAFLUX_EDITOR_PUBLIC_URL`. The provider of the cloud model sees it. Empty: no links there |

Only for the identity providers that taflux can start itself:

| Value | Purpose |
| --- | --- |
| `RAUTHY_ADMIN_EMAIL`, `RAUTHY_ADMIN_PASSWORD` | the administrator of Rauthy |
| `RAUTHY_SECRET_RAFT`, `RAUTHY_SECRET_API` | protect the internal connections of Rauthy |
| `RAUTHY_ENC_KEY`, `RAUTHY_ENC_KEY_ID` | encrypt the secrets in the database of Rauthy |
| `RAUTHY_API_KEY_SECRET` | the key with which a script fills Rauthy with the demo; not on a server of its own |
| `RAUTHY_ADMIN_FORCE_MFA` | on a server of its own: the administration needs a passkey |
| `KEYCLOAK_ADMIN_PASSWORD` | the administrator of Keycloak |

## Optional values

[`.env.example`](../../../.env.example) shows the default of each value and what is allowed. taflux refuses most
wrong values: the service does not start and names the value.

### Folders and backup

| Value | Effect |
| --- | --- |
| `TAFLUX_BUNDLE_DIR` | the folder of the knowledge base, a Git repository |
| `TAFLUX_BACKUP_DIR` | the folder for the backups. Docker must be allowed to use it |
| `BACKUP_TARGET`, `BACKUP_PROFILE` | where and how often; see [Backup and restore](backup-and-restore.md) |
| `RESTIC_REPOSITORY`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_DEFAULT_REGION` | the S3 storage. Create the bucket and the keys there first |
| `BACKUP_RETENTION_FULL` | how many full backups of the database are kept; with `sparse`, after how many days a new one is made |
| `RESTIC_KEEP_HOURLY`, `RESTIC_KEEP_DAILY`, `RESTIC_KEEP_WEEKLY` | how many backups of the knowledge base are kept |

### Cloud endpoint

| Value | Effect |
| --- | --- |
| `TAFLUX_CLOUD_PROFILE` | `write-only`: agents with a cloud model only file notes. `read-write`: they also search. This also needs a [setting of the trust space](../ux/usage-contexts/one-person-several-models.md) |
| `TAFLUX_CLOUD_PG_URL` | the address of its database, only for `read-write` |

### Search and models

| Value | Effect |
| --- | --- |
| `TAFLUX_FTS_STOPWORDS` | the word search ignores the frequent words of these languages |
| `TAFLUX_FTS_STEMMER` | the word search finds other forms of a word («Fluchtwege», «Fluchtweg») in this language. Wrong for texts in another language |
| `TAFLUX_FTS_EXTRA_STOPWORDS` | further words that a query ignores |
| `TAFLUX_RERANKER` | `none` switches the reranker off, also for agents |
| `TAFLUX_RERANK_WHEN` | when the reranker reads the best hits again: `always`; `different-hits`: if the word search has a hit that the search by meaning lacks, or if only one of the two finds anything; `different-order`: also for the same hits in another order |
| `TAFLUX_RERANK_FTS_TOP`, `TAFLUX_RERANK_VEC_TOP` | how many of the best hits it reads, of the word search and of the search by meaning |
| `TAFLUX_EDITOR_SEARCH_RERANK` | the reranker also in the search of the editor. With the model of the default, this takes one to two seconds longer |
| `TAFLUX_MEANING_FETCH` | search of the editor: how many sections it gets from each of the two searches |
| `TAFLUX_MEANING_SHOWN` | how many of them it shows for certain, from each |
| `TAFLUX_MEANING_MIN_COSINE` | how similar a hit must be that only the search by meaning found. Higher: fewer, more fitting hits |
| `TAFLUX_VECTOR_MAX_SCAN_TUPLES`, `TAFLUX_VECTOR_EXACT_LIMIT` | search by meaning in a folder or with a filter; see below |
| `TAFLUX_LLM_MODEL` | the name of the language model for the [suggester](../building-blocks/suggester.md). llama-server ignores it, Ollama needs its own name |

For knowledge in another language, set `TAFLUX_FTS_*` before the first start. A later change
of the language builds the search index again. For texts in several languages, name all of them as stopwords and
switch the stemmer off:

```bash
TAFLUX_FTS_STOPWORDS=German,Italian,French
TAFLUX_FTS_STEMMER=none
```

A word that is in almost every section makes the search slower and hardly helps to find anything. But as an extra
stopword, taflux finds it only by meaning, so add one only if it really slows down the search.

`TAFLUX_VECTOR_MAX_SCAN_TUPLES` says how many sections the search by meaning reads at most when it is
limited to a folder or a filter. If it has found too few, and the folder or filter contains at most
`TAFLUX_VECTOR_EXACT_LIMIT` sections, it compares all of them one by one. Higher values make the search more
complete, but slower.

**Models at a provider.** Texts of every classification then go to the provider, also `secret`. Both files also need a
[setting of the trust space](../interfaces/settings-files.md):

| File | Value | Purpose |
| --- | --- | --- |
| `compose.models-external.yaml`, [how to set it up](../crosscutting/models.md#set-up-a-provider) | `TAFLUX_MODELS_EXTERNAL_HOST`, `TAFLUX_MODELS_EXTERNAL_API_KEY` | the provider, without `https://`, and its key |
| | `TAFLUX_EMBED_EXTERNAL_PATH`, `TAFLUX_EMBED_EXTERNAL_MODEL`, `TAFLUX_EMBED_EXTERNAL_DIMENSION` | the embedding model: its path at the provider, its name, the length of its vectors |
| | `TAFLUX_RERANK_EXTERNAL_PATH`, `TAFLUX_RERANK_EXTERNAL_MODEL` | the reranker; without a model, there is none |
| `compose.llm-external.yaml`, [how to set it up](../guides/suggest-edges-with-a-language-model.md) | `TAFLUX_LLM_EGRESS_TOML` | a file with the address of the provider |
| | `TAFLUX_LLM_EXTERNAL_MODEL`, `TAFLUX_LLM_EXTERNAL_API_KEY` | the language model and the key of the provider |

### What an agent gets at once

taflux does not know which model asks. The defaults suit a small local model and short sections, as the
[measurement of several models](../quality/local-models.md) shows; long sections have not been measured.
These values count for `taflux-local` and `taflux-cloud`. To give them different ones, set them for one of the
services in a Compose file of your own.

| Value | Effect | Default |
| --- | --- | --- |
| `TAFLUX_SEARCH_HITS` | how many hits a search returns if the agent does not say, 1 to 50 | 10 |
| `TAFLUX_SEARCH_EXCERPT` | how many characters the excerpt of a hit has, 50 to 2,000 | 300 |
| `TAFLUX_SEARCH_DETAIL` | which whole texts a search brings along: `edges` (the first hits and what is connected to them), `text` (only the first hits) or `excerpt` (at most the first hit) | `edges` |
| `TAFLUX_SEARCH_CHARS` | with `edges` and `text`: how many characters these texts have together at most, 500 to 100,000 | 10,000 |
| `TAFLUX_SEARCH_WHOLE` | with `excerpt`: how long a text may be so that the first hit brings it along as a whole; `0`: never | 1,500 |
| `TAFLUX_READ_SECTIONS` | how many sections one call of `read_sections` may name, 1 to 100 | 20 |
| `TAFLUX_READ_CHARS` | how many characters its answer has at most if the agent does not say | 12,000 |
| `TAFLUX_READ_CHARS_MAX` | how many it may ask for | 40,000 |
| `TAFLUX_READ_EDGES` | how many edges it lists for each section; exceptions and contradictions always come along | 10 |
| `TAFLUX_ANSWER_DATA` | what stands in the [data of an answer](../interfaces/mcp-tools.md#what-comes-back) beside its text: `minimal` (titles, addresses and what is missing) or `full` (all the texts again, for a program that reads only the data) | `minimal` |

### Operation

| Value | Effect |
| --- | --- |
| `TAFLUX_REVIEW_CYCLE`, `TAFLUX_REVIEW_CYCLE_AT`, `TAFLUX_REVIEW_CYCLE_CAP` | the [review cycle](../runtime/review-cycle.md): on or off, when, and how many sections may be open in each bundle |
| `TAFLUX_QUARANTINE_EXPIRY_AT` | when expired texts are deleted from [quarantine](../runtime/quarantine.md) |
| `TAFLUX_INDEXER_RECONCILE_AT` | when the index service compares the database of the cloud with Git |
| `TAFLUX_INDEXER_CHECK_CYCLE_DAYS` | in how many days it [compares every bundle](../building-blocks/index-service.md#other-tasks) with Git once |
| `TAFLUX_GIT_MAINTENANCE_AT` | when [Git tidies up](../runtime/write-path.md#git-settings-in-the-knowledge-base), instead of after commits while people work |
| `TAFLUX_TIMING` | the duration of each step of a tool call in the log, to find out why it is slow |
| `TAFLUX_PG_SHARED_BUFFERS`, `TAFLUX_PG_CLOUD_SHARED_BUFFERS` | memory of the two databases |
| `TAFLUX_INSIDE_SUBNET`, `TAFLUX_INDEXER_INSIDE_IP` | the [network](services-and-networks.md) on the inside and the address of the index service in it. Another setup on the same computer needs other ones |
| `TAFLUX_DELIVERY_LOG_KEYS`, `TAFLUX_DELIVERY_LOG_DAYS` | the [encrypted log of what agents received](../guides/record-what-agents-receive.md): who can open it, and for how many days it is kept |
| `TAFLUX_LOCAL_AUTHOR_NAME`, `TAFLUX_LOCAL_AUTHOR_EMAIL` | author of the commits of `taflux-local` |
| `TAFLUX_CLOUD_AUTHOR_NAME`, `TAFLUX_CLOUD_AUTHOR_EMAIL` | author of the commits of `taflux-cloud` |
| `TAFLUX_EXPIRY_AUTHOR_NAME`, `TAFLUX_EXPIRY_AUTHOR_EMAIL` | author of the commits that delete expired texts |
| `TAFLUX_PORTAL_CLIENT_ID` | the name under which the customer portal files texts in quarantine; `quarantine_quota_per_client` in `schema/repo.md` counts by it |
| `TAFLUX_PORTAL_AUTHOR_NAME`, `TAFLUX_PORTAL_AUTHOR_EMAIL` | author of the commits of the customer portal |
| `PG_SEARCH_SOURCE_MIRROR` | only for whoever passes on the PostgreSQL image: where the source code of `pg_search` is. Its license, the AGPL-3.0, demands this |

> [!CAUTION]
> The nightly comparison removes sections from the database of the cloud that must not be there. Do not switch
> it off with `off`.

Higher values for the memory of the databases can make the search faster. Docker must give the container
more memory than this value. The defaults have not been measured.

### HTTPS

With `compose.https.yaml`; [Set up HTTPS](../guides/set-up-https.md) describes each step.

| Value | Effect |
| --- | --- |
| `TAFLUX_HTTPS_HOST` | the name under which the entrances are reached; it must be in the certificate |
| `TAFLUX_HTTPS_DIR` | the folder with the certificate |
| `TAFLUX_HTTPS_HTTP_VERSION` | `3` adds HTTP/3. HTTP/2 always stays available |
| `TAFLUX_HTTPS_BIND_EDITOR`, `TAFLUX_HTTPS_BIND_LOCAL`, `TAFLUX_HTTPS_BIND_CLOUD`, `TAFLUX_HTTPS_BIND_IDP` | who reaches each entrance: only this computer, or others too |
| `TAFLUX_HTTPS_PORT_EDITOR`, `TAFLUX_HTTPS_PORT_LOCAL`, `TAFLUX_HTTPS_PORT_CLOUD`, `TAFLUX_HTTPS_PORT_IDP` | the port of each entrance |

### Several servers

| Server | Value | Purpose |
| --- | --- | --- |
| inside, for the [cloud endpoint](../guides/run-the-cloud-endpoint-on-its-own-server.md) | `TAFLUX_CLOUD_HOST`, `TAFLUX_CLOUD_ADDRESS`, `TAFLUX_CLOUD_CA_DIR` | the other server: its name in the certificate, its IP address, the authority that signed it |
| | `TAFLUX_CLOUD_PORT_INSIDE`, `TAFLUX_CLOUD_PORT_DATABASE` | its ports for the inside |
| | `TAFLUX_CLOUD_PG_INDEXER_PASSWORD` | `TAFLUX_PG_INDEXER_PASSWORD` of the other server, only if it also reads |
| both | `TAFLUX_INBOX_FETCH_TOKEN` | the inside fetches new notes with it |
| both, for the [identity provider](../guides/sign-in-with-two-servers.md) | `TAFLUX_IDP_HOST`, `TAFLUX_IDP_ADDRESS`, `TAFLUX_IDP_PORT` | its name in the tokens, its IP address, its port |
| | `TAFLUX_IDP_ISSUER` | the address in the tokens, only if it is not Rauthy |
| cloud endpoint | `TAFLUX_IMAGE`, `TAFLUX_PG_IMAGE` | the images, copied from the inside |
| | `TAFLUX_MODELS_DIR` | the folder with the embedding model |
| | `TAFLUX_HTTPS_BIND_INSIDE`, `TAFLUX_HTTPS_PORT_INSIDE`, `TAFLUX_HTTPS_PORT_DATABASE` | the entrances for the inside |
| identity provider | `TAFLUX_HTTPS_PUBLIC_IDP` | its address in the tokens, if it uses port 443 |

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
