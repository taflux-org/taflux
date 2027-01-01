---
type: Building Block
title: "mcp-server"
description: "The program behind every endpoint: which endpoints there are, what a tool call passes, and which source each operation reads or writes."
tags: [building-block, mcp, endpoint]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T16:00:00Z" }
x-doc-code:
  - compose.yaml
  - packages/mcp-server/src/server.ts
  - packages/mcp-server/src/http.ts
  - packages/mcp-server/src/tools.ts
  - packages/mcp-server/src/tool-registry.ts
  - packages/mcp-server/src/roles.ts
  - packages/mcp-server/src/tools/notes.ts
  - packages/mcp-server/src/tools/lists.ts
  - packages/mcp-server/src/tools/sections.ts
  - packages/mcp-server/src/operations/create-section.ts
  - packages/mcp-server/src/operations/write-path.ts
  - packages/mcp-server/src/directory.ts
  - packages/mcp-server/src/inbox/cloud-endpoint.ts
  - packages/knowledge-store/src/policy.ts
  - packages/knowledge-store/src/gate.ts
---

# mcp-server

The editor and the agents never open the Git repository or a database
themselves. They call tools of an endpoint, for example `search_knowledge` or
`create_section`. The endpoint checks the call, carries it out and answers. The
calls use the Model Context Protocol (MCP, a standard interface between AI apps
and tools).

This page describes the endpoints. How they work together with Git, the index
service and the databases is described in
[Storage, index and endpoints](storage-index-endpoints.md).

## The three endpoints

All endpoints are the same program, `server.js`, started with different
settings. The file `compose.yaml` starts three of them:

| | `taflux-editor` | `taflux-local` | `taflux-cloud` |
| --- | --- | --- | --- |
| Used by | people, through the editor | agents with a trusted model | agents with a cloud model |
| Searches in | `taflux_closed` | `taflux_closed` | `taflux_cloud`, only if switched on |
| Reads note files | yes | yes | no |
| Commits to | main repository | main repository | inbox repository |
| Can confirm a text | yes | no | no |

An installation can have fewer endpoints. A person who uses only a local model
does not need `taflux-cloud`.

### Settings that make the difference

The endpoint reads these settings when it starts. A caller cannot change them.

| Setting | Values | Effect |
| --- | --- | --- |
| `TAFLUX_ACTOR` | `human`, `agent` (default) | Only an endpoint for people offers tools such as `confirm_section`. |
| `TAFLUX_TRUST_SPACE` | a name from `schema/trust-spaces.md` | States the [trust space](../glossary/trust-space.md) and with it the highest classification the endpoint may deliver. |
| `TAFLUX_PROFILE` | `read-write` (default), `read-only`, `write-only` | Removes tools. It never adds any. |
| `TAFLUX_PG_URL` | address of a database | The one database this endpoint searches in. |

For `taflux-cloud`, `compose.yaml` sets the profile `write-only`, unless
`TAFLUX_CLOUD_PROFILE` says something else. With `write-only`, the endpoint has
no database and offers no search. To switch the search on, the trust space also
needs `cloud_access: read_write` in `schema/trust-spaces.md`, and the endpoint needs
the address of `taflux_cloud` (`TAFLUX_CLOUD_PG_URL`).

## What happens to a tool call

At every endpoint, a call first passes the connection and the checks. What comes after that differs.

`taflux-editor` and `taflux-local` have the main repository and the database `taflux_closed`:

![taflux-editor and taflux-local: search and reading sections use the search index, lists read the directory, reading a whole note for people reads its file in the main repository, and a write commits to it](../diagrams/svg/mcp-server-components.svg)

`taflux-cloud` has **no access to the main repository** and no directory. It has a database with admitted sections only, and
an inbox repository of its own for new notes and proposals:

![taflux-cloud: search and reading sections use the database taflux_cloud, new notes and proposals go to the inbox repository; there is no way to the main repository](../diagrams/svg/cloud-endpoint-components.svg)

`taflux-editor` fetches what waits in that inbox.

### Checks before every tool

1. **Write lock.** A tool that writes waits until no other write is running in
   the same repository. Tools that only read do not wait.
2. **Offer.** The endpoint must offer the tool. The table in `tool-registry.ts`
   lists every tool with its properties. A tool that is missing there is not
   offered.
3. **[Reader groups](../glossary/reader-groups.md).** The person must be in the reader groups of every bundle
   the call names. A bundle is a folder of notes with its own rights.
4. **Role.** The person must hold the role the tool needs in that bundle, for
   example maintainer to write.

If a check fails, the tool does not run. The refusal is written to the audit log
with the tool and the reason, but without any text of a note.

### Operations

An operation is the function that does the work of a tool. The operations are in
the folder `operations/`. They read and write in different places. The table shows `taflux-editor` and `taflux-local`:

| Operation | Example | Reads | Writes |
| --- | --- | --- | --- |
| **Search** for an answer | `search_knowledge` | the search index in PostgreSQL | nothing |
| **List** sections in the editor | `find_sections` | the directory in PostgreSQL, a table of all notes and sections; for a search by meaning also the search index | nothing |
| **Read** sections, for agents | `read_sections` | the search index in PostgreSQL | nothing |
| **See** how a note is built, for agents | `read_note` | the directory in PostgreSQL | nothing |
| **Read** one note, for people | `read_note` | the file in the main repository | nothing |
| **Write** a section | `create_section`, `write_section` | the file, its bundle and the vocabulary | files, then one Git commit |

`taflux-cloud` offers only a small part of this: it creates notes and proposals
in the inbox repository and, if switched on, searches and reads the sections it finds.

### Search returns hits

A hit is a section that matches the query. It contains the file, the section ID,
the title and the state of the section, for example whether a person confirmed it. The first
hits come with their whole text, and so do the sections connected to them; the others show an
excerpt. If something is missing, the agent reads it with `read_sections`. It can cite each
section by file and section ID.

Hits come from the database, not from the file. See
[One search, step by step](../runtime/search.md).

### A write takes a different path

This holds for `taflux-editor` and `taflux-local`. A write does not start from hits. The endpoint reads the current file from the
repository, so that it never changes an outdated copy. The new version must pass
the commit gate, a fixed set of rules in the package
[knowledge-store](knowledge-store.md). Then the
endpoint commits it.

The endpoint never writes to the search index. It tells the index service that
there is a new commit and answers the caller at once. See
[The write path](../runtime/write-path.md).

A write also uses the search index in two places, but only for additional
information:

- It finds out in which file a linked section is.
- After an agent has created a section, the endpoint searches for similar
  sections. If there is one, the answer names it as a possible duplicate.

## Other programs in this package

The package `packages/mcp-server` also contains programs that are not endpoints:

| Program | Task |
| --- | --- |
| `taflux-indexer` | The [index service](index-service.md) |
| `taflux-suggester` | The [suggester](suggester.md): suggests edges between sections with a language model |
| `taflux-expire-quarantine` | Deletes sections that stayed in quarantine too long (default: 14 days) |
| `taflux` | Command-line tools: export a bundle, create a demo |

## Decisions

- [ADR 0010](../../adr/0010-leserkreis-an-der-werkzeuggrenze.md): reader groups are checked before a tool runs
- [ADR 0014](../../adr/0014-rollen-je-bundle.md): roles per bundle
- [ADR 0021](../../adr/0021-eine-entscheidungsstelle-authorize.md): one function decides about permissions
- [ADR 0024](../../adr/0024-editor-listen-vom-server-aus-dem-verzeichnis.md): the lists of the editor come from the directory
- [ADR 0031](../../adr/0031-cloud-endpunkt-ohne-geschlossenen-bestand.md): the cloud endpoint has no access to the closed knowledge

## See also

- [Storage, index and endpoints](storage-index-endpoints.md)
- [Ways to write a note](../runtime/ways-to-write-a-note.md)
- [MCP tools](../interfaces/mcp-tools.md): which endpoint offers which tools
- [HTTP](../interfaces/http.md): addresses, sign-in and encryption
- [Editor](editor.md)
- [System context](../introduction/system-context.md)
- [Sign-in](../runtime/sign-in.md)
- [Permissions](../crosscutting/permissions.md)
- [Endpoint](../glossary/endpoint.md)
- [Change the code](../guides/change-the-code.md)
- [Suggester](suggester.md)
- [One search, step by step](../runtime/search.md)
- [The write path](../runtime/write-path.md)
