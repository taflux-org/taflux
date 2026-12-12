# ADR 0081 — The review interval of a type is set by an admin in the editor

## Status

Accepted and decided by the user, 2026-12-12

## Context

A confirmed section is overdue when its last confirmation plus the review
interval of its type (`default_review_interval` in schema/vocabulary.md)
lies in the past; a file's or a section's own interval comes first. The
rolling review cycle reopens overdue sections daily, at most
`TAFLUX_REVIEW_CYCLE_CAP` open per bundle.

The interval of a type could only be given when the type was created
(`add_vocabulary_term`). Changing it — «concept 9M instead of 12M» —
meant editing the vocabulary file by hand.

## Decision

1. **New tool `set_review_intervals`** (admins, human-only): changes the
   interval of one or more types in one commit to schema/vocabulary.md.
   A number and D, W, M or Y (9M, 6W, 60D, 1Y), stored in upper case
   without space; empty removes it (never overdue by its type).
2. **With `dry_run`** nothing is written. Both answer how many sections
   become overdue at once: those overdue with the new intervals and not
   with the old ones, found as a dry run of the review cycle finds them.
3. **In the editor**, Settings → «Review rhythm»: for admins the column
   «Review interval» is editable; one «Save …» under the table first shows
   «This makes N sections overdue at once», then «Save» or «Discard».
   Everyone else reads the values.
4. The cycle's time and cap stay settings of the operation (`.env`).

## Considered Options

- **Saving per row:** one commit per type; several types are often
  changed together. Rejected.
- **Without the number:** a shorter interval can make thousands of
  sections overdue at once. Rejected.
- **Extending `describe_vocabulary_term`:** it changes what a term means
  in words; the interval is an operational setting. A tool of its own.

## Consequences

- A shorter interval takes effect at once; the cycle reopens the newly
  overdue sections over the following days, within its cap.
- The vocabulary file keeps its other content as written
  (`setTermFieldInVocabularyMarkdown`).

## References

- `packages/mcp-server/src/operations/review-intervals.ts`,
  `packages/mcp-server/src/operations/runs.ts` (`reviewCycleOp`),
  `packages/editor/src/panels/SettingsModal.tsx` (`ReviewCadence`)
