# ADR 0080 — The list «recently created and maybe outdated»

## Status

Accepted and decided by the user, 2026-12-12

Superseded by [ADR 0085](0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md).

## Context

Since ADR 0079 the staleness search after a person's new section runs in
the background and keeps its proposal in `.taflux/staleness/`: a new
section whose text is close to an older one, which it may make outdated.
Nobody saw these proposals yet.

## Decision

1. **New tool `list_staleness_proposals`** (human-only, read-only): the
   open proposals of the last `staleness_list_days` days (schema/repo.md,
   default 30), newest first, with both sections' file and title, and the
   relation with the role supersedes.
2. **Who sees a proposal:** whoever may confirm the older section (she
   decides whether it is outdated) and whoever created the new one; each
   only when she may read both. Both ends are looked up in the directory
   among the asker's readable bundles; a proposal with an end she may not
   read, or one since deleted, is not shown to her.
3. **Deciding**, only for whoever may confirm the older section:
   - «Mark as superseded»: the editor sets the edge «new supersedes older»
     with `set_relation`, which checks the roles as always; then
   - `settle_staleness_proposal` takes the proposal off the list for
     everyone, with `outcome: superseded`;
   - «Not outdated»: only `settle_staleness_proposal` with
     `outcome: dismissed`.
   A decision is a line in the same log (`kind: settled`); it writes no
   knowledge. Without a decision a proposal leaves the list after the
   period.
4. **Admins set the period** with `set_staleness_list_days` (1–365), a
   commit to schema/repo.md; shown under Settings → «Review rhythm».
5. **In the editor:** a line on the start page below «Notes in the inbox»,
   only when there is something, with «View» opening the window; and the
   hint «maybe outdated» in the line of the older section, for whoever has
   it in her list. The hint opens a box under the line: which newer section
   resembles it, «Open new», and for whoever may confirm the older section
   «Mark as superseded» and «Not outdated», as in the window. The new
   section carries no hint: it has nothing to decide.

## Considered Options

- **Everyone who reads both sees it:** more eyes, but hints that are not
  their business. Rejected.
- **Until decided, no period:** proposals nobody looks at would pile up.
  Rejected for 30 days, adjustable.
- **The edge set by `settle_staleness_proposal` itself:** one call, but it
  would bypass the role rule of `set_relation`. Rejected; the editor makes
  two calls, and a refused edge leaves the proposal open.

## Consequences

- Three new human-only tools; agents see none of them.
- If someone sets the edge elsewhere, the proposal stays listed until
  decided or expired.

## References

- [ADR 0079](0079-staleness-search-after-the-answer-for-people.md)
- `packages/mcp-server/src/operations/staleness.ts`,
  `packages/mcp-server/src/tools/staleness.ts`,
  `packages/editor/src/panels/StalenessProposals.tsx`
