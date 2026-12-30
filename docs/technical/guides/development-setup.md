---
type: Guide
title: "Set up taflux for development"
description: "Build taflux and start the servers and the editor by hand, without Docker Compose for the services."
tags: [guide, development, setup]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T10:30:00Z" }
x-doc-code:
  - package.json
  - docker/compose/compose.dev.yaml
  - packages/mcp-server/src/server.ts
  - packages/mcp-server/src/bin/demo.ts
  - packages/mcp-server/src/auth/dev-login.ts
  - packages/editor/vite.config.ts
  - docker/dev/personen.yaml
  - packages/mcp-server/src/timing.ts
---

# Set up taflux for development

**Goal:** The servers run directly on your computer, and changes in the code can be tried out at
once. Only PostgreSQL runs in Docker.

To run taflux in production, use Docker Compose instead:
[Run taflux with Docker Compose](run-with-docker-compose.md).

> [!CAUTION]
> This setup has no encryption, and everybody can choose any person at the sign-in. Never make
> its ports reachable from other computers.

## What you need

| Program | Version | Check |
| --- | --- | --- |
| Node.js | 26.15 or newer, but below 27 | `node --version` |
| pnpm | as in `package.json` | `pnpm --version` |
| Git | a current version | `git --version` |
| Docker | Docker Desktop or OrbStack | `docker version` |

All commands start in the folder of the project. Two folders must never be the same:

- **the project:** the source code, with `package.json`,
- **the knowledge base:** the notes, in a Git repository of its own.

## 1. Build

```bash
pnpm install
pnpm build
```

## 2. Start PostgreSQL

```bash
docker compose -f docker/compose/compose.dev.yaml up -d --wait
```

Expected: `Container taflux-pg-test Healthy`. The first start builds the image, which takes 10 to
30 minutes.

This database listens only on `127.0.0.1:55432` and keeps nothing after it is removed. That does
not matter, because taflux builds the search index again from Git.

## 3. Create a knowledge base

The demo is the quickest way. It contains an invented engineering company with ten people:

```bash
mkdir -p daten/entwicklung
node packages/mcp-server/dist/bin/taflux.js demo init daten/entwicklung/bundle --force --size small
```

Expected: `Built the demo «ingenieurbuero»`, with the number of files and commits. `--force` deletes
an earlier demo in this folder.

| `--size` | Bundles | Notes | For |
| --- | --- | --- | --- |
| `small` | 17 | about 40 | development and tests |
| `medium` | 5 | about 100 | trying out a new installation |
| `large`, the default | 19 | about 1,900 | showing every scenario |

For an **empty** knowledge base, use this script. It needs a folder that does not exist yet, the
name of the company and the group of the administrators:

```bash
bash docs/getting-started-demo/neue-wissensbasis.sh daten/entwicklung/leer "My company" administration
```

## 4. Put the settings into a file

All servers need the same values. Each terminal reads them from this file:

```bash
cat > daten/entwicklung/umgebung.sh <<EOF
export TAFLUX_BUNDLE_ROOT=$PWD/daten/entwicklung/bundle
export TAFLUX_DEV_LOGIN=1
export TAFLUX_DEV_SECRET=$(openssl rand -hex 32)
export TAFLUX_DEV_PEOPLE=$PWD/docker/dev/personen.yaml
export TAFLUX_EMBEDDER=hashing
export TAFLUX_TRANSPORT=http
export TAFLUX_PG_URL=postgres://postgres:test@127.0.0.1:55432/taflux_test
export TAFLUX_INDEXER=inprocess
EOF
```

`TAFLUX_EMBEDDER=hashing` replaces the embedding model. The search by meaning then finds nothing
useful, but no model is needed. `TAFLUX_INDEXER=inprocess` runs the index service inside the
server.

## 5. Start the servers

**Terminal 1**, for the editor:

```bash
source daten/entwicklung/umgebung.sh
TAFLUX_ACTOR=human TAFLUX_HTTP_PORT=8848 \
TAFLUX_GIT_AUTHOR_NAME="Dev Editor" TAFLUX_GIT_AUTHOR_EMAIL=dev-editor@taflux.invalid \
  node packages/mcp-server/dist/server.js
```

**Terminal 2**, for agents (only if you need it):

```bash
source daten/entwicklung/umgebung.sh
TAFLUX_ACTOR=agent TAFLUX_HTTP_PORT=8849 \
TAFLUX_GIT_AUTHOR_NAME=dev-agent TAFLUX_GIT_AUTHOR_EMAIL=dev-agent@taflux.invalid \
  node packages/mcp-server/dist/server.js
```

**Terminal 3**, the editor itself:

```bash
cd packages/editor && pnpm dev
```

Check in another terminal:

```bash
curl -s http://127.0.0.1:8848/health; echo
curl -s http://127.0.0.1:8848/auth/me; echo
```

Expected: `{"status":"ok"}` and `{"mode":"dev"}`.

Now open `http://localhost:5173` and choose a person. In the demo, Petra Schmid is the administrator.

## After a change in the code

- **Editor:** the browser shows the change at once.
- **Server and packages:** run `pnpm build`, stop the server with `Ctrl-C` and start it again.

## Variations

### Connect an agent

An agent needs a token. It is valid for 12 hours:

```bash
source daten/entwicklung/umgebung.sh
node packages/mcp-server/dist/bin/taflux.js dev-token andrea.keller
```

The agent app calls `http://127.0.0.1:8849/mcp` and sends the token in the header
`Authorization: Bearer …`.

### Use real models

For a useful search by meaning, replace `TAFLUX_EMBEDDER=hashing` in the file with these lines.
Both models must be running; [Run the models on a Mac](run-the-models-on-a-mac.md) describes how to start
them:

```bash
export TAFLUX_EMBEDDER=llama
export TAFLUX_EMBED_URL=http://127.0.0.1:8081/v1/embeddings
export TAFLUX_EMBED_DIMENSION=2560
export TAFLUX_EMBED_TRUNCATABLE=true
export TAFLUX_VECTOR_COARSE_DIMENSION=256
export TAFLUX_EMBED_API_KEY=$(cat ~/models/qwen3/api-keys.txt)
export TAFLUX_RERANKER=local
export TAFLUX_RERANK_URL=http://127.0.0.1:8082/v1/rerank
export TAFLUX_RERANK_API_KEY=$(cat ~/models/qwen3/api-keys.txt)
```

Start all servers again. The index service then computes all vectors.

### Work as one single person

Without a list of people, replace the three lines `TAFLUX_DEV_…` with these. The group must be
listed in `schema/roles.md` of the knowledge base:

```bash
export TAFLUX_SINGLE_PERSON_ID=petra.schmid
export TAFLUX_SINGLE_PERSON_NAME="Petra Schmid"
export TAFLUX_SINGLE_PERSON_GROUPS=administration
```

If an agent should see less than this person, start its server with other values, for example the
ID `claude-agent` and the group `agenten`. The agent then finds only bundles that name this group
as readers.

### Start the server from an agent app

Without `TAFLUX_TRANSPORT=http`, the server communicates through standard input and output (stdio).
An agent app can then start it itself. This only works in the mode for one single person.

### A trust space with a filter

`taflux-cloud` cannot run this way: with `TAFLUX_INDEXER=inprocess`, a filtering [trust space](../glossary/trust-space.md) refuses
to start. Use Docker Compose for it.

## If something does not work

| Message or problem | Cause and solution |
| --- | --- |
| The port 8848 is in use | taflux is also running with Docker Compose. Stop it with `docker compose down`, or choose another port and start the editor with `TAFLUX_EDITOR_BACKEND=http://127.0.0.1:<port> pnpm dev`. |
| «Tool not found» in the editor | The editor is connected to a server for agents. It needs one with `TAFLUX_ACTOR=human`. |
| The server does not start because the folder is no Git repository | `TAFLUX_BUNDLE_ROOT` points to the wrong folder. |
| `index.lock: File exists` | Another commit was running at the same moment: try again. If the message stays, taflux or Git has crashed; see below. |

**Remove a lock that was left behind.** First make sure that no taflux and no Git is running in the
knowledge base:

```bash
cd daten/entwicklung/bundle
rm .git/index.lock
git reset -q
git status
```

Nothing that was committed is lost. What `git status` shows was not committed any more: commit it by
hand, or discard it with `git restore <file>`.

**Find out why a call is slow.** `TAFLUX_TIMING=set_relation` writes the duration of each step of this
tool into the log, `TAFLUX_TIMING=all` does so for all tools.

## See also

- [Run the tests](run-tests.md)
- [Connect an identity provider](connect-an-identity-provider.md)
- [Packages](../building-blocks/packages.md)
- [Settings of the services](../deployment/settings.md)
- [Run the models on a Mac](run-the-models-on-a-mac.md)
- [Change the code](change-the-code.md)
