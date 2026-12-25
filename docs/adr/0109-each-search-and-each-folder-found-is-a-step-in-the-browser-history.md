# ADR 0109 — Each search and each folder found is a step in the browser history

## Status

Accepted and decided by the user, 2026-12-24.

## Context

Back led from the results straight to the start page. Who searched several
times one after the other could not return to an earlier search: on the results
page a new search replaced the entry of the one before. It even did so while
typing. Bundles and folders found in the explorer left no trace at all.

### Out of Scope

- The recent searches offered in the search panel.
- What a step on a note page is (sections, matches, a run).

## Decision

1. **Each search sent on the results page is a step.** So is a filter taken
   away, the × above the list, and a hit chosen in the search panel with
   another text: Back leads from its note to the list of that text. Typing is
   no step, and the same search again is none.
2. **An entry keeps the search it shows and, apart from it, the text being
   typed.** Back brings the search back; a reload of the tab also the text not
   yet sent.
3. **A bundle or folder found by name in the explorer, or chosen among its
   favourites, is a step.** Back marks the one before. Before the first one it
   closes the explorer; docked, it leaves it as it is. Back from a search
   started in the explorer opens it again at that folder.
4. **The folder is kept with the entry, not in the address:** as with the
   search text, its name may be confidential.

## Considered Options

- **Each folder opened or marked in the explorer is a step.** Back would go
  through every movement in the tree. Rejected.
- **A history of its own in the explorer, with buttons.** A second way back
  beside the browser's. Rejected.
- **The browser's Back leaves the explorer alone.** Then a folder found cannot
  be returned to, which was the wish. Rejected.

## Consequences

- From the results to the start page it takes as many steps back as there were
  searches. The brand leads there at once.
- Whoever finds a folder and closes the explorer with × has one step more than
  there are pages: Back then shows the same page once more, or the explorer at
  the folder found before.

## References

- Code: `packages/editor/src/lib/route.ts` (`historyMode`),
  `packages/editor/src/lib/use-route.ts`, `packages/editor/src/App.tsx`.
- Tests: `packages/editor/test/route.test.ts`,
  `packages/editor/e2e/navigation.e2e.ts`,
  `packages/editor/e2e/explorer.e2e.ts`.
