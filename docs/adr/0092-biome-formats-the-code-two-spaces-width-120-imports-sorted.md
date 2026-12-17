# ADR 0092 — Biome formats the code: Biome's defaults with 2 spaces and width 120, imports sorted

## Status

Accepted and decided by the user, 2026-12-16. Supersedes point 6 of
[ADR 0091](0091-biome-lints-instead-of-eslint-no-formatter-yet-typescript-7-only.md).

## Context

ADR 0091 left the formatter and the sorting of imports off: further changes
were still coming, and their diffs would have mixed with a diff over every
file. The code was indented with 2 spaces by hand and mostly kept within
about 80 columns, without a tool enforcing either.

- Biome's defaults are: tabs, width 80, double quotes, semicolons, a comma
  after the last element of a list that spans lines.
- Measured on the code base with Biome 2.6.11 (formatting only):

  | Settings | Files changed | Lines added / removed |
  | --- | --- | --- |
  | defaults (tabs, width 80) | 569 of 571 | 144 576 / 133 161 |
  | 2 spaces, width 80 | 375 | 16 378 / 4 960 |
  | 2 spaces, width 120, imports sorted | 529 | 10 457 / 21 642 |

- Template literals hold SQL, Markdown and YAML indented with spaces
  (`retrieval/src/catalog.ts`, for instance). A formatter never changes the
  text inside a template literal.
- A `biome-ignore` applies to the line right after it. Where the formatter
  breaks an expression over several lines, the suppressed part can move
  below the line the comment stands before.

### Out of Scope

- Formatting Markdown, JSON and CSS: `files.includes` limits Biome to
  JavaScript and TypeScript (ADR 0091, point 2).

## Decision

1. **The formatter is on, with Biome's defaults except two settings:**
   - `indentStyle: space` (2 spaces), so that code and the text in template
     literals are indented alike, and the formatting commit does not touch
     every line;
   - `lineWidth: 120`, decided by the user: width 80 breaks too many lines.
2. **Imports are sorted** (`assist` on, Biome's recommended actions).
3. The code base is formatted and its imports sorted **in one commit of its
   own**, listed in `.git-blame-ignore-revs`. Biome's fix of `useTemplate`
   belongs to it: where formatting joins a concatenation of strings onto one
   line, the rule asks for one template literal.
4. **A `biome-ignore` stands right before the line it is meant for**, also
   after formatting. Where a statement must stay on its own line for that
   (the body of a `for` without braces), it gets braces.
5. `pnpm lint` (`biome ci`) checks the formatting and the order of the
   imports: a file that is not formatted fails the check.
6. **Comments keep their own line breaks, at about 80 characters**, decided
   by the user. Biome does not wrap comments; whoever writes one wraps it.

## Considered Options

- **Biome's defaults without deviation (tabs, width 80).** Tabs let every
  reader choose the width of an indentation, which helps people who need
  larger indentation. Rejected: every indented line of the code base
  changes, code and template literals would mix tabs and spaces, and
  GitHub, terminals and code blocks in the documents show tabs at 4 or 8
  columns.
- **4 spaces.** Rejected: changes every indented line like tabs do, and at
  a given width breaks more lines.
- **Width 80 or 100.** Width 80 changed the fewest files (375). Rejected by
  the user: too narrow for this code.
- **Sorting the imports later, in a commit of its own.** Rejected by the
  user: both only change notation and go into one entry of
  `.git-blame-ignore-revs`.
- **Rewrapping comments to width 120.** Shown on
  `operations/delete-section.ts`; it saves a few lines per file. Rejected by
  the user: long lines of prose read worse than long lines of code, and no
  tool keeps comments at that width, so they would drift apart again.
- **`biome-ignore format` around the statements with a non-null
  assertion**, so that they keep their old line. Not needed at width 120:
  of 30 suppressions that formatting at width 80 separated from their line,
  one remained, and its comment moved down one line.

## Consequences

- One consistent notation; reviews no longer discuss layout.
- `git blame` skips the formatting commit once
  `git config blame.ignoreRevsFile .git-blame-ignore-revs` is set (GitHub
  reads the file by itself); `git log -p` and merges of older branches still
  see the whole diff.
- Every change has to be formatted before it is committed, in the IDE on
  save or with `pnpm exec biome check --write`.
- Sorting imports changes the order in which modules are evaluated. A
  module that depends on another having run first must import it, not rely
  on the order of the import block.
- Revisit when Biome changes its defaults in a way the formatting commit
  did not anticipate, or when Markdown, JSON or CSS are to be formatted.

## References

- `biome.jsonc` (`formatter`, `assist`), `.git-blame-ignore-revs`.
- ADR 0091 (Biome lints instead of ESLint).
- [`arbeitsweise.md`, «Code-Stil»](../arbeitsweise.md#tfx-b7aaff8).
- Biome formatter options: <https://biomejs.dev/reference/configuration/#formatter>.
