---
type: Building Block
title: "Storage, index and endpoints"
description: "The two parts of taflux: Git and the index service hold and process the knowledge; databases and endpoints make it available."
tags: [building-block, git, index, mcp]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T16:00:00Z" }
x-doc-code:
  - compose.yaml
  - packages/mcp-server/src/server.ts
  - packages/mcp-server/src/bin/indexer.ts
  - packages/mcp-server/src/indexer/wiring.ts
  - packages/mcp-server/src/inbox/takeover.ts
  - packages/mcp-server/src/inbox/cloud-endpoint.ts
---

# Storage, index and endpoints

taflux has two parts with different tasks:

- **Storage and indexing.** A Git repository holds the knowledge. The index
  service reads it and prepares it for the search.
- **Interface to the outside.** An endpoint is a server process that the editor
  or an agent connects to. It searches in a PostgreSQL database that the index
  service has filled.

## How knowledge gets to the outside

![Git and the index service on one side; two databases and three MCP endpoints on the other side; the editor and the agents each use one endpoint](../diagrams/svg/storage-index-endpoints.svg)

| Part | Task | What it holds |
| --- | --- | --- |
| Git, main repository | Stores every note as a Markdown file, with its history | The truth. If a database says something else, Git is right. |
| [Index service](index-service.md) | Reads new commits and writes the databases | Nothing of its own |
| [Databases](search-databases.md) | Make search and lists fast | A copy, which the index service can build again from Git |
| [Endpoints](mcp-server.md) | Check rights, search, read and write | Nothing of their own |

The index service decides which sections go into which database.
`taflux_closed` gets all sections. `taflux_cloud` gets only the sections its
[trust space](../glossary/trust-space.md) admits. An endpoint therefore cannot
search for a section that its database does not contain.

The picture shows the search. Two things are not in it:

- `taflux-editor` and `taflux-local` also read notes directly from the folder of
  the main repository, for example when a person opens a note. `taflux-cloud`
  has no access to this folder.
- `taflux-cloud` can search only if the person who runs taflux switches this on. By
  default, it only takes new notes and proposals.

## Where a write goes

A write does not go into a database. It goes into Git, and the index service
then updates the databases.

![taflux-editor and taflux-local commit to the main repository; taflux-cloud commits to an inbox repository, from which taflux-editor takes the notes over](../diagrams/svg/where-writes-go.svg)

`taflux-cloud` writes to a small Git repository of its own, the inbox
repository. Every 10 seconds, `taflux-editor` looks there for new notes and
writes each of them into the main repository, in quarantine. A person then
decides about them.

## One server or several

The two parts can run on different servers, because `taflux-cloud` needs neither
the main repository nor the index service. See
[One server or several](../deployment/one-or-several-servers.md).

## Decisions

- [ADR 0003](../../adr/0003-suchindex-in-postgres-je-raum-eine-datenbank.md): one database per trust space
- [ADR 0007](../../adr/0007-indexdienst-ein-schreiber-endpunkte-lesen.md): only the index service writes the search databases
- [ADR 0025](../../adr/0025-verzeichnis-und-suchindex-zwischenspeicher-wahrheit-in-git.md): the truth is in Git, the databases are copies
- [ADR 0031](../../adr/0031-cloud-endpunkt-ohne-geschlossenen-bestand.md): the cloud endpoint has no access to the closed knowledge

## See also

- [One search, step by step](../runtime/search.md)
- [The write path](../runtime/write-path.md)
- [The four packages](packages.md)
- [Solution strategy](../introduction/solution-strategy.md)
- [Index service](index-service.md)
- [mcp-server](mcp-server.md)
- [One server or several](../deployment/one-or-several-servers.md)
