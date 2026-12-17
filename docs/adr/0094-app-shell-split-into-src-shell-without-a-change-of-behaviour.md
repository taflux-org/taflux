# ADR 0094 — The editor's shell is split into files under `src/shell/`, without a change of behaviour

## Status

Accepted and decided by the user, 2026-12-17. Design:
[`graveyard/entwurf/app-shell.md`](../graveyard/entwurf/app-shell.md).

## Context

`packages/editor/src/App.tsx` held the whole shell of the editor in one
function of about 2050 lines: the state of the page, the navigation between
start page, results, note and quarantine entry, the runs through the review
and quarantine lists (step with ← →, skip what was dealt with elsewhere,
load more at the end), the keyboard shortcuts, the focus on a change of
page, and the markup of every page and of eight windows. A change to one of
these meant reading all of them.

What matters:

- The tests render `App` as a whole and check only what a person sees and
  does. They describe the behaviour, not the inner structure, and must stay
  unchanged.
- Several effects run only on chosen changes, on purpose; their lists of
  dependencies carry reasons (`biome-ignore`). Effects of one component run
  in the order they are declared, also inside custom hooks.
- The panels under `panels/` know nothing of pages, history or runs; the
  shell finds a page's heading in the document for that reason.

### Out of Scope

- A reducer for the state of the page is not decided here.
- The behaviour of the editor is not changed by this decision.
- Comments in files other than those split from `App.tsx` are not changed
  by this decision.

## Decision

1. **A folder `packages/editor/src/shell/`** holds what knows about pages,
   history and runs: the start page, the app bar, the results page, the
   detail page, the windows, and the hooks for runs, lists, the match bar,
   shortcuts, focus, list scroll, toast and windows.
2. **`lib/` gets only what knows nothing of the shell:** the pure rules of
   a run (`lib/run.ts`) and small helpers of the user interface
   (`lib/ui/`).
3. **`App.tsx` keeps the state of the page and the ways between pages**
   (`jump`, `pick`, switching views, going home) and wires the parts
   together. The parts get what they need as props; no new React context.
4. **Nothing visible changes.** The eight flags for open windows stay
   separate, so two windows can still be open at the same time.
5. **Code that stood twice is written once:** the lines of the start page,
   opening a note from a window, going home, the keyboard listeners.
6. **Comments move with their code.** Their part that tells how it used to
   be is dropped; what the code does now and why stays. References to the
   documents «entwurf-seitenmodell.md» and «editor-ux-konzept-18», which are
   not in the repository, are dropped from the moved comments.
7. **The pure rules of a run and the label of the link back get unit
   tests** of their own, for their edge cases.

## Considered Options

- **A reducer for the state of the page in the same change.** It would
  name every change of page as one action and make it testable as a pure
  function, but it changes the navigation with the browser's history, the
  most delicate part of the editor. Split first, then decide on it in the
  smaller file.
- **Everything into `panels/` and `lib/`.** The panels would then know
  about pages, which they do not today.
- **One value for the open window instead of eight flags.** Fewer lines,
  but one window would close the other: a visible change.
- **A React context for the shell's actions.** It hides what a part needs;
  props show it where the part is used. It would have saved lines.
- **Merging the smallest new files** (types, toast, windows, the reminder
  line). It saves about 60 lines and makes each file less clear about what
  it holds.

## Consequences

- Each concern of the shell can be read in a file of its own; `App.tsx`
  shrinks to the state and the wiring.
- The total number of lines rises by about a third, though `App.tsx`
  shrinks to well under half: every new file brings imports and a head
  comment, and every part declares the props it takes. Writing what stood
  twice only once saves less than that. Accepted for the readability; the
  props show at each part what it needs.
- The order of hooks in `App.tsx` matters: the hook of a run is called
  where its effects stood before.
- Every `biome-ignore` moved into a new file is approved again by the user.
- To be decided again when the page state moves into a reducer.

## References

- `packages/editor/src/App.tsx`, `packages/editor/src/shell/`,
  `packages/editor/src/lib/run.ts`, `packages/editor/src/lib/ui/`
- Tests: `packages/editor/test/run.test.ts`,
  `packages/editor/test/back-link.test.ts`; unchanged:
  `app-shell.test.tsx`, `sessions.test.tsx`, `hits-and-keys.test.tsx` and
  the other tests that render `App`
- Design: [`graveyard/entwurf/app-shell.md`](../graveyard/entwurf/app-shell.md)
