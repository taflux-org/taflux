# ADR 0077 — The index service reads an announced commit at once

## Status

Accepted, 2026-12-11, after the user's decision to find the cause of the
waiting after one's own write

## Context

After the editor writes (an edge, a section), it asks its lists again with
`fresh`: they wait until the index service has read the new commit, at most
5 s (`OWN_COMMIT_WAIT_MS`), so the person sees her own change. In the demo
«Ingenieurbüro» two `find_sections` and one `directory_overview` took 1.5 to
2.2 s each after setting an edge (timing log, ADR 0074).

The cause: A write announces its commit to the index service (`/changed`),
and the service waited **2 s** after the last announcement before it began
its pass (`debounceMs`), to collect several commits into one pass. The pass
itself is short for one changed note. So almost all of the waiting was this
pause.

## Decision

1. `/changed` starts a pass **at once** (`debounceMs` default 0).
2. Commits announced while a pass runs are read by **one more pass after
   it**, not one each: a burst of writes costs two passes, not as many as it
   has commits. The pass itself already reads every commit since its marker.
3. `debounceMs` stays as an option (tests, or an installation that wants to
   collect commits).

## Considered Options

- **Start at once, one more pass after it (chosen):** removes the pause; a
  burst of writes still collapses into few passes.
- **A shorter pause (e.g. 200 ms):** smaller, but still a pause on every
  write, for nothing when only one commit comes.
- **The editor stops waiting:** show the list at once and reload it quietly
  once the index has read the commit. Without the pause the wait is about
  the time of one pass; the person sees her change at once instead of a list
  without it that changes a moment later. Kept as the next step if the
  waiting stays noticeable after this change.

## Consequences

- After one's own write the editor waits about as long as one pass of the
  index service takes, no longer 2 s more.
- During a burst of writes (an import, the demo) passes run back to back;
  each reads all commits since the one before.

## References

- [ADR 0074](0074-edge-ends-and-section-lookups-read-only-their-partitions.md)
  (the timing log that showed it)
- `packages/mcp-server/src/indexer/service.ts`, `find-sections.ts`
  (`OWN_COMMIT_WAIT_MS`)
