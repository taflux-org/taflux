# ADR 0129 — The directory does not wait for the vectors

## Status

Accepted and decided by the user, 2026-12-31. Replaces in
[ADR 0057](0057-raeume-und-verzeichnis-gleichzeitig-schreiben.md) the moment at
which the directory is written.

## Context

The index service writes two copies of the knowledge in Git:

- the **search index**, in which agents search. Each row needs a vector, a list
  of numbers from the embedding model;
- the **directory**, from which the editor takes its lists, the edges around an
  open note, and the file that belongs to the ID of a section. It has no
  vectors.

One pass brought both to a commit, and worked out the vectors first. If the
embedding model did not answer, the pass ended before it wrote the directory.
Tried on 2026-12-31:

- A section written during an outage could not be opened by its ID. The editor
  said that it does not exist.
- With an empty database, no note could be opened at all, although saving worked.

An address in the browser contains only the ID, so this also concerns a page
that is loaded again.

### Out of Scope

- The search of agents and the search by meaning need the embedding model.
  Without it, they stay as they are.
- The editor still needs the database (ADR 0024).

## Decision

1. **The directory is written as soon as every trust space has worked out its
   rows**, beside the vectors. If the vectors fail, the directory is written all
   the same, and the pass then fails as before.
   *Why not at the very start:* to find edges that point to a moved section, a
   small pass asks the directory for its state at the commit before (ADR 0059).
2. **Directory and search index can stand at different commits.** Each names its
   own. A pass uses the directory for the edges only if it stands at the commit of
   the search index; otherwise it reads the edges of every note, as before.
3. **An endpoint waits for the first pass once, also if it fails**, and then goes by
   the commit the directory names.
4. **If the directory cannot be used, the editor says so** instead of «this
   section does not exist», and asks again every 5 seconds.

## Considered Options

- **The editor shows only the file if the database is missing.** Rejected: a rule
  would appear without its exception. And without a database there are no lists
  that lead to a note.
- **A pass of its own for the directory.** Then even a pass that takes long would
  never hold it up. Rejected for now: two passes would have to share what they
  read, for a case that only delays.
- **Write sections without a vector into the search index**, so that the search by
  words finds them. Not looked at here; it would change what agents get.

## Consequences

- Reading, writing and confirming in the editor do not need the embedding model.
- A large import appears in the lists before its vectors are ready.
- During an outage the editor shows newer sections than an agent finds.
- While a pass waits for a slow embedding model, the directory reads the next
  commit only afterwards.
- The first pass after an outage reads the edges of every note, mostly from the
  cache (ADR 0053).

## References

- Code: `packages/mcp-server/src/indexer/indexer.ts` (`passTaken`,
  `catalogBesides`), `packages/mcp-server/src/server.ts` (`lazyDirectory`),
  `packages/editor/src/lib/use-open-note.ts`
- Tests: `packages/mcp-server/test/directory-without-vectors.test.ts`,
  `packages/editor/test/note-not-ready.test.tsx`
- [ADR 0025](0025-verzeichnis-und-suchindex-zwischenspeicher-wahrheit-in-git.md),
  [ADR 0059](0059-kleiner-lauf-nur-ueber-die-betroffenen-notizen.md)
