# ADR 0106 — In L a match names the section it stands below

## Status

Accepted and decided by the user, 2026-12-24. Adds to
[ADR 0105](0105-views-below-the-field-one-search-panel-and-a-list-in-three-steps.md).

## Context

Since ADR 0105 the list indents sections only where it holds whole notes. In
every other list all titles stand flush, because a parent may be missing. A
title like «Messung in Tiefgaragen» then does not say what is measured, though
the section above it («Länge der Fluchtwege») does.

### Out of Scope

- The steps S and M, and the rows of the quarantine.
- The order of the matches.

## Decision

1. **In L a match names the section it stands below**, pale and small behind
   its title: «Messung in Tiefgaragen in Länge der Fluchtwege».
2. **Only where the list is not indented.** Elsewhere the indent says it.
3. **Only the next section up**, not the whole chain, and not where the head of
   the note shows the same name.
4. **Also when that section is itself in the list.** Left out there, one could
   not tell why a match names none.
5. **It is no link.** A click opens the match, as everywhere in the row.
6. **The title comes first.** The section above gets the room left over and is
   cut off; its full name shows with the pointer on it.
7. **The server sends it** with each row of `find_sections` (`parent`), read
   from the directory within the bundles the person may read.

## Considered Options

- **Before the title** («Länge › Messung»). The titles would start at different
  places and be hard to scan. Rejected.
- **On a line of its own.** Every match would be higher. Rejected.
- **Only with the pointer on the row.** One would have to visit every row, and
  a tablet has no pointer. Rejected.
- **In S and M too.** S and M are the short forms, and behind the title they
  already say what is wrong with a section. Rejected.
- **Worked out in the editor.** It holds only the page of rows it was sent, not
  the whole note. Rejected.

## Consequences

- Each page of the list costs one more query to the directory.
- With a long title on a small screen little or nothing of the section above is
  seen.

## References

- Code: `packages/retrieval/src/catalog.ts` (`parentTitles`),
  `packages/mcp-server/src/operations/find-sections.ts`,
  `packages/editor/src/panels/ResultList.tsx`.
- Tests: `packages/retrieval/test/catalog.test.ts`,
  `packages/editor/test/find-sections.integration.test.ts`,
  `packages/editor/test/mixed-list.test.tsx`.
