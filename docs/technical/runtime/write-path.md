---
type: Runtime View
title: "The write path"
description: "What happens between a writing tool call and the moment the search finds the new text."
tags: [runtime, writing, git, index]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T12:30:00Z" }
x-doc-code:
  - packages/mcp-server/src/tools.ts
  - packages/mcp-server/src/write-lock.ts
  - packages/mcp-server/src/operations/write-path.ts
  - packages/mcp-server/src/operations/write-section.ts
  - packages/mcp-server/src/fs-adapter.ts
  - packages/mcp-server/src/indexer/service.ts
  - packages/knowledge-store/src/gate.ts
---

# The write path

Every write follows the same path, whether it comes from the editor or from an
agent. It ends in exactly one Git commit, or it changes nothing. One action is
an exception: taking over a proposal makes two commits, one for the section and
one that removes the proposal.

![Sequence: the endpoint takes the write lock, checks, reads, asks the rules, commits; then the index service reads the commit and writes the database](../diagrams/svg/write-path.svg)

## Steps

- **Step 1:** The editor or the agent calls a tool. The endpoint waits for the
  write lock, so that only one write runs per repository.
- **Step 2:** The endpoint checks whether the person may read the bundle and
  holds the required role.
- **Step 3:** The endpoint reads the note and the settings of its bundle. It reads
  the files in the repository, not the search index.
- **Steps 4 and 5:** The commit gate checks the new version of the note. It is a
  fixed set of rules in the package `knowledge-store`. For example, it refuses a
  confirmation that an agent tries to write.
- **Step 6:** The endpoint writes the note and the files derived from it, such
  as the `index.md` of the bundle, and commits them together.
- **Steps 7 and 8:** The endpoint tells the index service that there is a new
  commit and returns the result. It does not wait for the index service.
- **Steps 9 and 10:** The index service reads the changed notes and updates the
  search databases.

A search can therefore miss a text for a short time after it was saved. If the
message in step 7 is lost, the index service still finds the commit: it checks
the repository every 10 seconds.

The diagram does not apply to the cloud endpoint. It commits to its own inbox
repository and does not contact the index service.

## When a write is refused

| Situation | What happens |
| --- | --- |
| The call waits for the write lock for more than 30 seconds | The call ends with `write_busy`. |
| Someone else saved the section since the person opened it | The editor shows both versions, and the person decides. |
| The file was changed outside taflux (directly on the disk) and not committed | The call is refused, so that this change is not overwritten. |
| The commit gate finds a violation | The call is refused with a reason. |
| The Git commit fails | The endpoint restores the previous files. |

In all these cases, the knowledge base stays as it was.

## Git settings in the knowledge base

taflux creates its commits without the staging area of Git, because this is faster with many files. While
doing so, it holds the file `.git/index.lock`, like `git commit`. A commit by hand at exactly this
moment therefore fails and succeeds at the next attempt.

- **Hooks and signatures:** if the repository has a hook for commits, or `commit.gpgSign` is set, taflux
  uses the ordinary `git commit`. This is slower, and the log says so once.
- **Many files:** at the start, taflux switches on `feature.manyFiles`, unless the repository has a value
  of its own. On macOS, `TAFLUX_GIT_FSMONITOR=true` makes Git faster with very many files. This setting
  does not exist on Linux.
- **Tidying up:** by default, Git packs its files after some commits, while people are working. With
  `TAFLUX_GIT_MAINTENANCE_AT=02:30`, `taflux-editor` does this at night instead. In Docker Compose, the value
  in `.env` reaches every service that writes to the knowledge base. Without Docker Compose, set it for each
  of them.

[Set up taflux for development](../guides/development-setup.md) describes how to remove a lock that was
left behind.

## Decisions

- [ADR 0006](../../adr/0006-schreiben-nacheinander-sperre-je-repository.md): one write lock per repository
- [ADR 0019](../../adr/0019-schreiben-im-team-direkt-auf-main.md): taflux commits directly to `main`
- [ADR 0026](../../adr/0026-alles-oder-nichts-nicht-committete-aenderungen-bleiben-unberuehrt.md): a write is all or nothing
- [ADR 0039](../../adr/0039-schreiben-wartet-nicht-auf-den-indexdienst.md): a write does not wait for the index service
- [ADR 0077](../../adr/0077-index-service-reads-an-announced-commit-at-once.md): the index service reads an announced commit at once

## See also

- [Ways to write a note](ways-to-write-a-note.md)
- [mcp-server](../building-blocks/mcp-server.md)
- [knowledge-store](../building-blocks/knowledge-store.md)
- [Storage, index and endpoints](../building-blocks/storage-index-endpoints.md)
- [Write and file a note](../ux/user-flows/write-and-file-a-note.md)
