# ADR 0104 — The view stands in the search field, and the list of results is as wide as the field

## Status

Accepted and decided by the user, 2026-12-23. Design: the user's own sketch.
Points 1 and 2 replaced by
[ADR 0105](0105-views-below-the-field-one-search-panel-and-a-list-in-three-steps.md).

## Context

On the results page the button of the view («All notes») stood in front of the
search field, in a frame of its own, though view and search text define the
result together.

The list below started under that button. The room to its left, under the
brand, stayed empty, while a long file name and a long folder path in the head
of a note did not fit and were cut off. The file name in the head began further
to the right than the titles below it, behind a line and an icon; so the page
had several left edges close to each other.

### Out of Scope

- The start page, where the views stand as buttons above the field.
- The page of a note.

## Decision

1. **The view stands inside the search field**, at its start, set apart by a
   line. It stays a button with a menu of its own, apart from the symbol for
   the folder (ADR 0103): two questions, two controls, one frame. The
   placeholder does not name the view a second time.
2. **When the menu of views opens, the search panel closes.** Both lie under
   the field and would cover each other.
3. **One line for all text of the list:** the number of matches, the headings
   of the two searches, the name of each note and the titles below it start at
   the same place. The line and the icon before a note's name stand to the left
   of it.
4. **The list is as wide as the search field**, which it answers: its lines
   start and end with the frame of the field, its text starts under the name of
   the view. As soon as the window leaves the field less than its full width
   (860 px with its margins), the text starts under the brand instead, for the
   room a long path needs.
5. **On a narrow screen** (up to 760 px) the text starts at the edge of the
   page, and line and icon stand inside the column.

## Considered Options

- **View and folder in one button.** Rejected in ADR 0103; this decision puts
  them beside each other and does not merge them.
- **The text under the brand at every width.** More room for a path, but in a
  wide window the list seems to belong to the brand, and the search field
  looks shifted to the right. Rejected for wide windows.
- **The path of a note on a line of its own.** It always fits, but every note
  would take one more line. Kept for narrow screens only.

## Consequences

- The name of the view has different lengths, so the text in the field moves
  when the view changes. It does not move while one types.
- While a window is resized, the list moves once, where the field loses its
  full width.
- A path can still be cut off; the parts in the middle give
  way first, as before.

## References

- Code: `packages/editor/src/lib/ui/use-list-column.ts`,
  `packages/editor/src/shell/AppBar.tsx` (`ViewMenu`),
  `packages/editor/src/panels/SearchField.tsx`,
  `packages/editor/src/styles.css`.
- Tests: `packages/editor/e2e/reading-default.e2e.ts`.
- ADR 0103.
