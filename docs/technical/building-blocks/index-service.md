---
type: Building Block
title: "Index service"
description: "Reads the commits of the main repository and is the only program that writes the search databases of its installation."
tags: [building-block, index, git]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T16:00:00Z" }
x-doc-code:
  - packages/mcp-server/src/bin/indexer.ts
  - packages/mcp-server/src/indexer/indexer.ts
  - packages/mcp-server/src/indexer/service.ts
  - packages/mcp-server/src/indexer/wiring.ts
  - packages/mcp-server/src/indexer/cloud-guard.ts
  - packages/mcp-server/src/indexer/rolling-check.ts
  - packages/mcp-server/src/indexer/deferred-counts.ts
  - packages/mcp-server/src/inbox/remover.ts
  - packages/retrieval/src/embedding-cache.ts
---

# Index service

The index service connects Git with the databases. It reads what was committed
to the main repository and writes it into the databases that the endpoints search
in. No other program writes the search index.

Its program is called `taflux-indexer`. There is one index service per main
repository.

## When it reads

- As soon as `taflux-editor` or `taflux-local` tells it about a new commit.
- Every 10 seconds on its own. It then also finds commits made outside taflux,
  for example with `git pull`.
- When it starts.
- When a person asks for it in the editor («Read again»).

It reads only committed files. A write that is still running, or that failed,
never gets into a database.

## What it does with a commit

1. It asks Git which files have changed since the last commit it read.
2. It splits the changed notes into sections.
3. For each section and each [trust space](../glossary/trust-space.md), it decides whether the space admits the
   section.
4. It gets a vector for each new text from the model server. A vector is a list of
   numbers that represents the meaning of a text. Vectors that were computed
   before come from a cache in `taflux_closed`.
5. It writes the rows into each database, together with the ID of the commit. Both
   are written in one transaction, so the search index always matches exactly one
   commit.

The [directory](search-databases.md), from which the editor takes its lists, needs no vectors. It is
written before step 4 ends, also if the embedding model does not answer. The editor then still finds
every new section, while the search index stays at the commit before.

Before a row goes into `taflux_cloud`, a second check, written separately,
applies the same rule again. An error in one of the two checks is then not enough
to let a confidential section through.

After that, it works out for `taflux_cloud` at which rules an exception or a contradiction is missing, and writes only the
number there. It does so anew for the whole knowledge base after every commit.

## Other tasks

| Task | When |
| --- | --- |
| Compare `taflux_cloud` with Git and delete rows that must not be there | every night, 03:30 by default |
| Compare each bundle in the databases with Git. It corrects the directory by itself; for the search index, it only [reports a difference](../guides/run-with-docker-compose.md#operational-notices) | one bundle after another, all of them within 7 days by default |
| Count how many matching sections `taflux-cloud` had to leave out, and write only the number into `taflux_cloud` | after a search at `taflux-cloud` |
| Ask `taflux-cloud` to remove notes from the inbox repository that have been taken over | after `taflux-editor` has taken them over |

## Where it runs

`compose.yaml` runs it as a service of its own. Without Compose, an inside
endpoint can run it in its own process (`TAFLUX_INDEXER=inprocess`). An endpoint
for a filtering trust space, such as `taflux-cloud`, refuses to start with this
setting.

The index service needs the folder of the main repository, write access to each
database and the model server.

## Decisions

- [ADR 0007](../../adr/0007-indexdienst-ein-schreiber-endpunkte-lesen.md): only the index service writes the search databases
- [ADR 0028](../../adr/0028-kleiner-lauf-und-neu-einlesen-des-indexdienstes.md): it reads only what changed
- [ADR 0030](../../adr/0030-ein-indexdienst-fuer-jeden-betrieb-sqlite-entfernt.md): the same index service in every installation
- [ADR 0064](../../adr/0064-rollierende-konsistenzpruefung-je-bundle.md): the check of one bundle after another
- [ADR 0077](../../adr/0077-index-service-reads-an-announced-commit-at-once.md): it reads an announced commit at once
- [ADR 0129](../../adr/0129-the-directory-does-not-wait-for-the-vectors.md): the directory does not wait for the vectors

## See also

- [Search databases](search-databases.md)
- [Storage, index and endpoints](storage-index-endpoints.md)
- [Database tables](../interfaces/database.md)
- [retrieval](retrieval.md)
- [Confidentiality](../crosscutting/confidentiality.md)
