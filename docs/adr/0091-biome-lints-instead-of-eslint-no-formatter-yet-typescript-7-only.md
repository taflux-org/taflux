# ADR 0091 — Biome lints instead of ESLint; no formatter yet; TypeScript 7 is the only TypeScript

## Status

Accepted and decided by the user, 2026-12-15. Point 6 (formatter and
sorting of imports off) superseded by
[ADR 0092](0092-biome-formats-the-code-two-spaces-width-120-imports-sorted.md).

## Context

`pnpm lint` ran ESLint with `typescript-eslint` (its recommended rules,
without type information, `no-explicit-any` off, `no-unused-vars` ignoring
names that start with `_`). Prettier was installed but never run: no
configuration, no script, not in the checks.

- `typescript-eslint` accepts only `typescript` below 6.1; with TypeScript 7
  ESLint crashes inside it. That is why `typescript` was an alias of
  TypeScript 6, beside TypeScript 7 as `@typescript/native`, which already
  type-checked the code. ESLint 9 itself is no longer supported.
- Biome is one tool for linting and formatting JavaScript, TypeScript, JSON,
  CSS and more, without depending on TypeScript or on other packages.
  Its rules are named and grouped differently from ESLint's.
- The code base was never formatted by a tool. Formatting it changes almost
  every file in one commit.
- Most Markdown in the folder is knowledge and test data (fixtures, demo).
  Rewriting it changes what tests and the knowledge base read.
- Since tsdown writes the type files (ADR 0090), nothing else needs
  TypeScript 6.

### Out of Scope

- Type-aware lint rules.
- A formatter for Markdown.

## Decision

1. **Biome** lints, configured in `biome.jsonc`; `pnpm lint` runs `biome ci`.
   ESLint, `typescript-eslint` and Prettier are removed.
2. Biome checks the JavaScript and TypeScript files that git tracks, except
   `fixtures/` and `parked/`. **No Markdown.**
3. **Biome's recommended rules.** A rule is off only for a reason that holds
   for this code base, or until the code has been changed to follow it; a
   rule the code does not follow is not off for good because the code was
   written otherwise. Each deviation stands in `biome.jsonc` with its
   reason. A single place that breaks a rule on purpose carries a
   `biome-ignore` with its reason. `noUnusedVariables` is an error.
4. **In tests**, `noNonNullAssertion`, `noUnsafeOptionalChaining` and
   `noComponentHookFactories` are off: there a missing value should throw
   and turn the test red, and a component built for one test is the usual
   way to try a hook.
5. **A non-null assertion (`x!`) in the product code stands only with a
   `biome-ignore` that gives the reason it holds at that place** (the index
   is within bounds by the loop, the map was filled above, …). Where the
   code can be written without it and without a new check, it is rewritten
   instead (a variable for a value read twice, `for … of` instead of an
   index, `get` instead of `has` and `get`). No check is added that no
   caller can reach: by the working rules every such check needs a test
   of its own. `noUncheckedIndexedAccess` stays on.
6. **The formatter and the sorting of imports stay off.** The code base is
   formatted, if at all, later, in a commit of its own that
   `.git-blame-ignore-revs` lists, so `git blame` skips it.
7. **`typescript` is TypeScript 7** (`^7.0.2`); the alias of TypeScript 6 and
   `@typescript/native` are removed.

## Considered Options

- **ESLint 10 with `typescript-eslint`.** Rejected: it keeps TypeScript 6 as
  long as `typescript-eslint` does not support TypeScript 7.
- **Oxlint.** The smaller step: ESLint's rule names, type-aware rules through
  TypeScript 7. Rejected in favour of one tool for lint and, later, format,
  CSS and JSON.
- **TSLint.** Deprecated since 2019.
- **Formatting the code base now.** Rejected: further changes were still
  coming, and their diffs would mix with a diff over every file.
- **`noNonNullAssertion` off in the product code**, because with
  `noUncheckedIndexedAccess` every index read is `T | undefined` and the
  `!` marks the assumption. Rejected: the assumption is then marked but
  never explained, and a new `!` needs no thought.
- **`noUncheckedIndexedAccess` off, so that most `!` fall away.** Rejected:
  the assumption would stay at every one of those places, only invisible,
  and new code would compile without being asked whether a value is there.
  `Map.get`, `find` and optional properties would still need `!`.
- **Replacing `!` by `?.` or `?? default`.** Rejected: a mistake that stops
  today would carry on with undefined or a made-up value.
- **Keeping rules off because the code was written otherwise.** Rejected:
  for most of them there was no reason beyond habit (bracket and dot access
  stood side by side for the same data, for instance).

## Consequences

- One tool and one configuration file instead of three packages; with them
  the transitive packages of ESLint leave the installation.
- Biome's rules differ from ESLint's: it reports places ESLint did not and
  misses some it did. Accepted.
- Biome plugins (GritQL, JavaScript) are not ESLint plugins; an ESLint
  plugin cannot be used.
- jsdom, the environment of the editor's unit tests, stays at 25. With
  jsdom 31 four tests failed that look elements up by their accessible name
  (what a screen reader reads out). `dom-accessibility-api` 0.5.16, which
  Testing Library uses for that name, puts a space between two parts only
  if the element is not `display: inline`, and trims the text of each part
  (`accessible-name-and-description.js`, lines 252–262; 0.7.1 does the
  same). jsdom 31 reports a `span` as `inline`, so «Word search» and the
  `span` « · 2 of 3» become «Word search· 2 of 3»; jsdom 25 did not, and the
  name came out as a browser forms it. The tests expect the browser's name;
  the Playwright tests in Chromium pass. Neither replacing
  `getComputedStyle` in the test setup nor looking the elements up by text
  instead is acceptable: the first imitates jsdom 25, the second no longer
  checks what a screen reader reads. Revisit when Testing Library forms the
  name without that trimming.
- tsdown writes the type files with TypeScript 7.0 and warns that its next
  minor version needs TypeScript 7.1 for that; tsdown and TypeScript move
  together.
- Revisit when a rule is needed that only an ESLint plugin offers, or when
  the code base is to be formatted.

## References

- `biome.jsonc`, `package.json` (`lint`, `devDependencies`), `TEST.md`.
- ADR 0090 (tsdown writes the type files).
- Biome: <https://biomejs.dev>; the `typescript-eslint` peer range on npm.
