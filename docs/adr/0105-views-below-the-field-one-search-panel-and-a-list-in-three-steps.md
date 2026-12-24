# ADR 0105 — The views stand below the search field, the search panel has one mode, and the list shows more or less in three steps

## Status

Accepted and decided by the user, 2026-12-24. Replaces points 1 and 2 of
[ADR 0104](0104-the-view-stands-in-the-search-field-and-the-list-is-as-wide-as-the-field.md).

## Context

The views («All notes», «To review» …) looked different at two places: on the
start page four buttons with a frame above the search field, on the results
page a menu inside the field.

The search panel had two modes, «pickers» and «expressions», with a button to
change between them. What the button did could not be seen from its symbol, and
filters typed worked in both modes anyway.

In the list a single match took about 108 px, most of it space and lines made
for notes with several matches. The button that names the readers stood at
another place in every row, behind a name and a path of any length.

### Out of Scope

- The start page has no list of matches, so it has no choice of steps. What
  waits there stays visible at all times.
- The rows of the quarantine.

## Decision

1. **The views are words in a row below the search field**, the same on the
   start page and above the list. The current one is bold and leads nowhere.
   On a narrow screen the row scrolls sideways. Above the list the row, with
   the choice of point 3, stands on the grey ground of the bar: grey is what
   one operates, light is what was found, with one edge between them.
2. **One search panel.** The focus in the field opens it short: recent
   searches and what is in the view. The symbol for the folder and the filter
   button add folder tree and axes; the symbol puts the focus on the tree, the
   button on the first filter. Typing goes back to the short panel.
3. **The list shows more or less in three steps**, chosen right above it and
   kept in the browser:

   | | S | M (default) | L |
   | --- | --- | --- | --- |
   | Name of the note, titles, warnings, reason for a review | yes | yes | yes |
   | Path and readers | with the pointer or the focus on the line of the note | yes | yes |
   | Beginning of the text, lines between the rows | no | no | yes |

4. **S and M have the same rows**, set close. In S path and readers keep their
   place, so nothing moves when they appear.
5. **Warnings are in every step:** contradiction, quarantine, superseded,
   exception, not confirmed. In S and M they stand right behind the title, as
   do the lines that name another section («More precise: …»), which below the
   title could be taken for the next section's. A contradiction is said once
   there, with the other side named, not as reason, marker and line.
6. **The readers stand at the right edge in every step**, for every note, also
   when everyone may read: the button opens the roles of the bundle.
7. **On a device without a pointer S leaves path and readers out.** Nothing can
   be pointed at there, and a button one does not see must not be hit.
8. **What was found scrolls along**, in every step, the names of the notes too.
   The headings of the two searches stay in view while their rows pass; each
   has the way to the other one. The line above them, with the place and «Show
   all», stays with them: at rest both stand where they stop, so nothing moves
   up first and then stays. Without the headings that line scrolls along, and
   on a small screen always.
9. **The mark of a note stands in the margin of the rows**, pale and in line
   with the left edge of the search field: it says where a note begins. In L a
   line leads from the path to the readers; the short line before the mark is
   gone. In L the distance between two notes is three times that inside one.
10. **A section is one area** with the lines that belong to it: pointed at, all
    of it is marked, and a click beside a link opens it.
11. **Sections are indented only where the list holds whole notes:** in «All
    notes» and «My area», with no filter or only folders. A word, any other
    filter, «Current notes» and «To review» can leave a parent out, and its
    subsection then seemed to belong to the section above it. There all titles
    stand flush and look the same.

## Considered Options

- **The views above the field.** The bar of the results page would need two
  rows, with the brand beside them. Rejected.
- **Other controls in the search field in each step.** They would move with
  every change, and how much a list shows has nothing to do with how one
  searches. Rejected.
- **Readers only where not everyone may read.** The button would come and go
  from row to row, and with it the way to the roles. Rejected.
- **Only two steps.** S and M differ in path and readers only. The user wants
  the calmer one as well.
- **Thin lines between the sections in S and M**, to show what a line belongs
  to. With titles of one line every second line would be a rule. Rejected.
- **Path and readers in S with the pointer anywhere on the note.** Over a
  section one reads that section, and something lighting up above it distracts.
  Rejected.
- **The name of the note fixed in L.** Under it every row was cut in half while
  scrolling, for the sake of the few notes with many matches. Rejected.
- **The line with the place always fixed**, or on the bar's ground. Without the
  two headings all it offers is to search more widely, which nobody wants who
  is scrolling through many matches, and the field still names the folder.
  Rejected.
- **That line always scrolling along.** The heading then moved up first and
  stopped after it. Rejected.
- **An edge that shows once rows have passed under it.** Below the bar's own
  line it was one line more, and the views still stood on the ground of the
  results. Rejected.
- **A line under the name of a note.** It looks like the lines between sections
  and makes the name one more row. Rejected.
- **No mark before the name.** In S only the type would then tell a note from a
  section. Rejected.
- **Indent a subsection wherever its own parent is listed.** One note would
  then mix indented and flush subsections, and matches of a word come by
  relevance, so the parent may stand below. Rejected.
- **A slider.** It suggests values between the steps. Rejected.
- **Two columns, note and titles, in M.** Closer still, but it cuts off the
  long names and paths ADR 0104 made room for. Rejected.
- **The path below the title for a single match.** It would stand above the
  title in one note and below it in the next. Rejected.

## Consequences

- In M nothing in a row says why a match of the search by meaning is there; L
  shows the beginning of the text.
- A note with many matches does not say, further down, which note it is.
- In a narrowed list a title does not say that it is a subsection. The open
  note does.
- Whatever a row shows in future needs a decision for three steps.
- On the start page a view is chosen for the search to come; above the list it
  changes the list at once. That was so before.
- A history entry written by an older editor still carries the mode of the
  panel; it is ignored.

## References

- Code: `packages/editor/src/shell/ViewLinks.tsx`,
  `packages/editor/src/shell/DetailSwitch.tsx`,
  `packages/editor/src/shell/ResultsPage.tsx`,
  `packages/editor/src/panels/ResultList.tsx`,
  `packages/editor/src/panels/SearchField.tsx`,
  `packages/editor/src/lib/ui/use-head-height.ts`,
  `packages/editor/src/lib/preferences.ts`.
- Tests: `packages/editor/test/app-shell.test.tsx`,
  `test/access-and-shortcuts.test.tsx`, `test/review-queue.test.tsx`,
  `e2e/reading-default.e2e.ts`.
- ADR 0103, ADR 0104.
