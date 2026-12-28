# ADR 0119 — The explorer docks beside the list in L too

## Status

Accepted and decided by the user, 2026-12-28. Changes point 5 of
[ADR 0107](0107-explorer-docks-beside-the-list-and-shows-folders-before-notes.md).

## Context

The explorer shows the bundles, folders and notes as a tree. On a wide window it
can stay beside the list of matches, so that one can work through the list
folder by folder (ADR 0107). The list shows more or less in three steps: S, M
and L ([ADR 0105](0105-views-below-the-field-one-search-panel-and-a-list-in-three-steps.md)).

ADR 0107 allowed this only in S and M, because in L the text would need the
width. But the list has the same width in every step, 860 px, and the explorer
takes 420 px. From a window of 1600 px on, both fit side by side in L as well.
Whoever changed to L lost the explorer and had to go back to M to get it again.

### Out of Scope

- From which width of the window the explorer can stay is not changed.
- Beside an open note it still cannot stay.

## Decision

**The explorer can stay beside the list in S, M and L.** Changing the step does
not close it.

## Considered Options

- **Only in S and M**, as before. Rejected: L has the same room, and the
  explorer went away without a reason one could see.
- **In L only from a wider window on.** Rejected: the list is not wider in L.

## Consequences

- The page shows more at once in L: the tree and the beginning of each text.

## References

- Code: `packages/editor/src/App.tsx`
- Tests: `packages/editor/e2e/explorer.e2e.ts`
