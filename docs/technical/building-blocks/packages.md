---
type: Building Block
title: "The four packages"
description: "How the source code is divided, and which package may use which."
tags: [building-block, packages]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T18:00:00Z" }
x-doc-code:
  - packages/knowledge-store/package.json
  - packages/retrieval/package.json
  - packages/mcp-server/package.json
  - packages/editor/package.json
  - packages/editor/src/lib/names.ts
  - pnpm-workspace.yaml
---

# The four packages

The source code consists of four packages in the folder `packages/`. All of them
are written in TypeScript.

![The editor calls mcp-server over MCP; mcp-server imports knowledge-store and retrieval; retrieval imports knowledge-store](../diagrams/svg/packages.svg)

| Package | Task | Runs |
| --- | --- | --- |
| [knowledge-store](knowledge-store.md) | The rules for notes and permissions, and the file format | inside the other server programs |
| [retrieval](retrieval.md) | Search: it writes and reads sections, vectors and edges in the search databases | inside the other server programs |
| [mcp-server](mcp-server.md) | Every program on the server: the endpoints, the [index service](index-service.md), the [suggester](suggester.md) and the command-line tools | on the server |
| [editor](editor.md) | The user interface for people | in the browser |

## Rules between the packages

- **`knowledge-store` depends on no other package.** It opens no files and no
  database. The rules can therefore be tested without a server.
- **Only `retrieval` reads sections from the search databases.** A test reads the
  source code of all packages. It fails if a statement reads sections without
  limiting them to the readable bundles. Exceptions are on a list in the test, each
  with its reason.
- **The editor contains no rules that protect anything.** It asks the server for
  every change. A few small rules, such as the one for file names, are copied into
  the editor, so that it can warn while a person is typing. Tests check that the
  copies match the original.

## Decisions

- [ADR 0022](../../adr/0022-row-level-security-zurueckgestellt.md): the test that checks the database statements
- [ADR 0090](../../adr/0090-tsdown-builds-the-packages-instead-of-tsup.md): how the packages are built

## See also

- [Storage, index and endpoints](storage-index-endpoints.md): how the programs work together
- [Set up taflux for development](../guides/development-setup.md)
- [Change the code](../guides/change-the-code.md)
