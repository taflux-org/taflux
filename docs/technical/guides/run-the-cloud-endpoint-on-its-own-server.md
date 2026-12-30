---
type: Guide
title: "Run the cloud endpoint on its own server"
description: "How to set up the endpoint for cloud models on a second server that knows nothing of the inside, only for writing or also for reading."
tags: [guide, deployment, server, dmz, security]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-28T04:00:00Z" }
x-doc-code:
  - docker/compose/compose.cloud-host.yaml
  - docker/compose/compose.cloud-host-search.yaml
  - docker/compose/compose.inside-host.yaml
  - docker/compose/compose.inside-host-search.yaml
  - docker/haproxy/cloud-link.cfg
  - docker/haproxy/gateway-database.cfg
  - docker/postgres/start-with-tls.sh
---

# Run the cloud endpoint on its own server

**Goal:** Agents with a cloud model reach a server that holds no confidential knowledge. If somebody breaks into
it, there is no way from there to the inside.

[One server or several](../deployment/one-or-several-servers.md) explains the idea. taflux must already
[run with Docker Compose](run-with-docker-compose.md) on the inside server.

> [!CAUTION]
> Without [sign-in](sign-in-with-two-servers.md), every agent that reaches the entrance acts as the one person in
> `TAFLUX_AGENT_PERSON_*`. Let only known addresses through, and do not open the entrance to the internet.

## Decide: only write, or also read?

| | Only write | Also read |
| --- | --- | --- |
| The agents can | leave new notes in the inbox | also search |
| The server holds | new notes, until the inside has fetched them | also a copy of every section the [trust space](../glossary/trust-space.md) admits |
| It needs | little | a database, and about 5 GB of memory for the embedding model |
| `cloud_access` in `schema/trust-spaces.md` | `write_only` (default) | `read_write` |

Begin with writing. Reading can be added later.

## What you need

- **Docker Compose 2.24.4 or newer** on both servers.
- **A name for the server of the cloud endpoint**, for example `taflux-cloud.example.com`, and
  [a certificate for it](set-up-https.md#1-get-a-certificate).
- **A firewall in front of it**, with these rules. It opens no connection to the inside by itself.

  | Port | Who may connect |
  | --- | --- |
  | 8850 | the agents |
  | 8852 | only the inside server |
  | 8853, only for reading | only the inside server |

## 1. Copy the files to the server of the cloud endpoint

Everything goes into one folder, with `.env` beside it. Start every command for this server in this folder:

- `docker/compose/compose.cloud-host.yaml`, without its folders
- the certificate: `server/cert.pem` and `server/key.pem`. The user 900 must be able to read them.
- the taflux image. Build it on the inside server, and copy it with `docker save` and `docker load`:

  ```bash
  docker compose -f compose.yaml build taflux-cloud
  ```

Never copy `.env` of the inside or the knowledge base.

## 2. Set the values

**On the server of the cloud endpoint**, in a `.env` of its own. The head of `compose.cloud-host.yaml` describes
each value:

```bash
TAFLUX_IMAGE=taflux-taflux-cloud:latest
TAFLUX_HTTPS_HOST=taflux-cloud.example.com
TAFLUX_HTTPS_DIR=/srv/taflux/https
TAFLUX_HTTPS_BIND_CLOUD=192.0.2.10
TAFLUX_HTTPS_BIND_INSIDE=192.0.2.10
TAFLUX_INBOX_TOKEN=<token 1>
TAFLUX_INBOX_FETCH_TOKEN=<token 2>
TAFLUX_AGENT_PERSON_ID=<id>
TAFLUX_AGENT_PERSON_NAME=<name>
TAFLUX_AGENT_PERSON_GROUPS=<groups>
```

`openssl rand -hex 32` creates a token. The two must be different.

**On the inside server**, in its `.env`: the same two tokens, and

```bash
TAFLUX_CLOUD_HOST=taflux-cloud.example.com
TAFLUX_CLOUD_ADDRESS=192.0.2.10
TAFLUX_CLOUD_CA_DIR=/srv/taflux/cloud-ca
```

The folder in `TAFLUX_CLOUD_CA_DIR` contains only `ca.pem`, the certificate of the authority.

## 3. Start

First on the server of the cloud endpoint:

```bash
docker compose -f compose.cloud-host.yaml up -d
```

Then on the inside server:

```bash
docker compose -f compose.yaml -f docker/compose/compose.inside-host.yaml up -d
```

If you use further files, for example `compose.https.yaml`, put them in between. Use the same files in every
later command.

## 4. Check

From the computer of an agent:

```bash
curl --cacert ca.pem https://taflux-cloud.example.com:8850/health
curl --cacert ca.pem -o /dev/null -w '%{http_code}\n' https://taflux-cloud.example.com:8850/inbox/bundle
```

Expected: `{"status":"ok"}`, and then `404`: the agents do not reach the addresses for the inside.

Then let an agent create a note. After about 10 seconds, it stands on the inside in
[quarantine](../glossary/quarantine.md), and soon after it is gone from the other server.

## Also read

1. In `schema/trust-spaces.md`, set `cloud_access: read_write` for this trust space, and commit it. Choose the
   [disclosure level](../glossary/disclosure-level.md) there too.
2. Copy to the server of the cloud endpoint:
   - `docker/compose/compose.cloud-host-search.yaml`, next to `compose.cloud-host.yaml`
   - `docker/haproxy/gateway-database.cfg` and `docker/postgres/start-with-tls.sh`, in the same folders as here
   - the PostgreSQL image of the inside server
   - the model `Qwen3-Embedding-4B-Q8_0.gguf`, the same file as on the inside
   - `ca/ca.pem`, next to the folder `server/`
3. In `.env` there, additionally. Create every password anew; never use one of the inside:

   ```bash
   TAFLUX_PG_IMAGE=<name of the PostgreSQL image>
   TAFLUX_MODELS_DIR=/srv/taflux/models
   POSTGRES_SUPER_PASSWORD=<password>
   TAFLUX_PG_INDEXER_PASSWORD=<password>
   TAFLUX_PG_CLOUD_PASSWORD=<password>
   TAFLUX_MODEL_API_KEY=<password>
   ```

4. In `.env` of the inside: `TAFLUX_CLOUD_PG_INDEXER_PASSWORD`, the value of `TAFLUX_PG_INDEXER_PASSWORD` of the
   other server.
5. Start the database first. The endpoint does not start before the index service has filled it:

   ```bash
   docker compose -f compose.cloud-host.yaml -f compose.cloud-host-search.yaml \
     up -d postgres-cloud gateway-database
   ```

6. Start the inside with one more file, as the last one:

   ```bash
   docker compose -f compose.yaml -f docker/compose/compose.inside-host.yaml \
     -f docker/compose/compose.inside-host-search.yaml up -d
   ```

7. When the log of `taflux-indexer` says `cloud full`, start the rest on the other server: the command from step 5,
   without the two names at the end.

A changed disclosure level holds a few seconds after the commit, also in a running session of an agent.

## Renew the certificate

Replace the two files in `server/`. The two entrances for HTTPS notice it by themselves. Restart the database:
`docker compose … restart postgres-cloud`.

## If something does not work

| Problem | Likely cause |
| --- | --- |
| `set it in .env` | A value from step 2 is missing. |
| `Single-person mode needs …`, or the ID `NOT-SET` | `TAFLUX_AGENT_PERSON_*` is not complete. |
| `taflux-cloud` says that the database «holds no trust spaces» | The index service has not filled it yet. |
| `taflux-cloud` refuses to start because of `cloud_access` | The knowledge base does not say `read_write`, or the commit has not arrived yet. |
| `pg_hba.conf rejects connection` | A connection without TLS, or with another role than the two of taflux. |
| New notes stay on the other server | The two tokens do not agree, or the firewall blocks port 8852. |

## What has been tested

On 28 December 2026, between a Mac and a separate Linux machine in OrbStack on the same Mac:

- **Only writing:** a note reached the quarantine inside and disappeared from the other server. The machine had a
  firewall of its own.
- **Also reading:** the same question with `L2`, `L1` and `L0`, in a knowledge base with 185 notes. With the embedding
  model on the processor, one search took about one second. On a small server it will take longer.

- **With [sign-in](sign-in-with-two-servers.md):** Rauthy ran on a third machine. Two agents signed in as two people, and
  each one found only the project of its person and no confidential section. A token for the local endpoint was
  refused.
- **The whole way of a note:** an agent wrote it at the cloud endpoint, about ten seconds later it waited in quarantine
  inside, a person released and confirmed it, and then the agent found it. A note that was only released stayed
  hidden from it. For a project its person may not change, the agent could not write.

**Not tested yet:** a server at a provider.

## Decisions

- [ADR 0116](../../adr/0116-compose-files-for-the-cloud-endpoint-on-a-server-of-its-own.md): the Compose files for two servers
- [ADR 0083](../../adr/0083-cloud-endpoint-on-a-host-of-its-own-inside-fetches-over-https.md): the cloud endpoint on a server of its own
- [ADR 0084](../../adr/0084-hosts-set-up-with-compose-cloud-init-and-scripts.md): how the servers are set up

## See also

- [One server or several](../deployment/one-or-several-servers.md)
- [Run taflux with Docker Compose](run-with-docker-compose.md)
- [Sign in with two servers](sign-in-with-two-servers.md)
- [Set up HTTPS](set-up-https.md)
- [Services and networks](../deployment/services-and-networks.md)
- [Update the dependencies](update-the-dependencies.md)
- [Disclosure level](../glossary/disclosure-level.md)
