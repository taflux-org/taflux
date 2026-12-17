# ADR 0079 — The staleness search runs after the answer for people

## Status

Accepted, 2026-12-12, decided by the user after the timing log of
creating a note in the editor.

Points 1, 2, 4, 5 and 6 superseded by
[ADR 0085](0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md);
point 3 stays.

## Context

After a new section is committed, `create_section` searches the index for
an older section the new one may make outdated (§8, «staleness
proposal»), and names it in its answer. The search waits until the index
service has read the new commit, embedding included (ADR 0039). In the
small company (Rauthy, demo «Ingenieurbüro») the timing log
(`TAFLUX_TIMING`, ADR 0074) showed for one new note:

    create_section 3061 ms: … commit 37 · staleness 2966 · rest 3

The editor never showed the proposal: `staleness_proposal` occurs nowhere
in its code. A person waited about 3 s for an answer nobody read. Agents
read it, in the text of the answer.

## Decision

1. **For a person (actor `human`) the search runs after the answer**, in
   the background. `create_section` answers once the commit is done; the
   answer carries no `staleness_proposal`.
2. **Its proposal is kept** in `.taflux/staleness/<yyyy-mm>.jsonl`, one line
   per proposal: time, the new section (`file#id`), the older one, the
   reason and who created the new section. Beside the audit log and like it
   never in git.
3. **For an agent nothing changes:** it waits and gets the proposal in
   the answer. A blind write (quarantine) still gets none (fail-closed).
4. **A failed background search** is logged and dropped; the section was
   committed and confirmed long before.
5. **In the own area** (ADR 0078) only sections of the same area are
   proposed: «superseded by» a draft nobody else can read would point into
   nothing for every other reader. Once the note is shared into a team
   bundle, it proposes like any other section. `similar_to` names where the
   new section landed (an inbox, the area), no longer the name asked for.
6. The proposals are for a later list «recently created and maybe
   outdated» and a hint at the older section in the editor (roadmap). A
   proposal names a section's id and title: that list must filter by the
   reader's circle.

## Considered Options

- **Leave the search out for people:** the fastest, but the proposals
  would be lost for the planned list. Rejected by the user.
- **The proposal in the note's header,** like edge proposals: a second
  commit seconds after the first, and a person editing the note would be
  told it had changed under her. Rejected.
- **In the search database:** rebuilt from git, which does not hold the
  proposals; `rebuild_index` would lose them. Rejected.
- **Saving in the background with a status message** (SSE, WebSocket or
  polling): not needed once the answer comes after the commit; to be
  looked at again if the timing log still shows a noticeable wait.

## Consequences

- Creating a note in the editor no longer waits for the index; its lists
  still wait for it, at most 5 s (ADR 0077), while the note opens at once.
- A clone of the repository does not carry the proposals.
- Tests wait for the background searches before deleting a repository
  (`stalenessSettled`, mcp-server `test/index-harness.setup.ts`).

## References

- [ADR 0039](0039-schreiben-wartet-nicht-auf-den-indexdienst.md),
  [ADR 0074](0074-edge-ends-and-section-lookups-read-only-their-partitions.md)
  (timing log), [ADR 0077](0077-index-service-reads-an-announced-commit-at-once.md)
- `packages/mcp-server/src/staleness-log.ts`,
  `packages/mcp-server/src/operations/create-section.ts` (`proposeStaleness`),
  `packages/mcp-server/src/tools/sections.ts`
