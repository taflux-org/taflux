# ADR 0132 — An agent changes a section only with the checksum of the text it read

## Status

Accepted and decided by the user, 2026-12-31.

## Context

Two agents, or an agent and a person, read the same section, and both change it.
Without a check, the second change replaces the first without anyone noticing.
ADR 0019 solved this for the editor: it sends the text it started from
(`base_body`), and taflux refuses if another text is stored by now. For agents
this was voluntary, because a duty would have broken existing programs.

What shapes the choice:

- **A model has to write `base_body` out word by word.** That is slow, and any slip
  leads to a refusal although nobody has changed anything.
- **An agent reads from the search index, and that can lag behind the note**
  (ADR 0130).
- `read_sections` gives a checksum with every whole text, and none with a text
  that is cut off or an excerpt (ADR 0130, ADR 0131).

### Out of Scope

- State and edges are not covered: `set_section_state` has a check of its own, and
  a new edge replaces no text.
- `set_source` keeps the fingerprint of the note.
- Nothing changes for the editor.

## Decision

1. **An agent must send the checksum with `write_section`, `promote_heading`, `set_heading`
   and `delete_section`**, also for the preview of `set_heading`. The input is
   required, and `base_body` is not offered to it.
   *Why delete too:* whoever deletes should have read what goes away.
2. **taflux compares with the note in Git, under the write lock, not with the index.**
   *Why:* otherwise an agent whose index lags could overwrite what someone has
   just saved. This way it is refused.
3. **If the checksum does not fit, nothing is written.** The answer says what to do:
   read again, and wait a few seconds if the old text comes back. Upper case and
   blanks around it do not count.
4. **Title and text count**, not the addresses of links and not how the Markdown is
   written. If «at most» becomes «at least» in the title, the checksum changes.
5. **Every change returns the new checksum**, also for sections it has created. The agent
   can go on working without waiting for the index.
6. **`propose_change` at an endpoint that reads works the same way**, but compares with
   the database of the endpoint; it has nothing else. A stale proposal is refused
   while the agent can still read again. Whoever takes the proposal over triggers
   the comparison with the note itself.
7. **What the endpoint does not have is «not found» there, without a reason**, as with
   `read_sections`. Before, a proposal for a section that does not exist was accepted.
8. **An endpoint that only writes keeps `base_body` for `propose_change`.** Its programs
   have nothing to get a checksum from. Proposals already waiting stay valid.

## Considered Options

- **Leave it voluntary.** Rejected: whoever forgets it is the one who overwrites.
- **Compare with the index.** Rejected; see point 2.
- **Require `base_body`.** Rejected: the model would write every text twice.
- **Accept a change without a checksum if nobody changed the section lately.**
  Rejected: taflux does not know when the agent read it.
- **The checksum of the whole note.** Rejected: a change to one section would block the
  changes to all others.

## Consequences

- An agent can no longer overwrite a change it has not seen.
- An agent can no longer change a section it has read only as an excerpt or in part.
- Right after someone else has saved, an agent may be refused twice until the index
  service has read the commit.
- If the embedding model is down, an agent cannot change a text that was changed since;
  the editor can.
- Programs that change sections as an agent must send the checksum. This changes
  ADR 0019, point 5, for agents.

## References

- Code: `packages/mcp-server/src/operations/as-read.ts`,
  `packages/mcp-server/src/tools/as-read-input.ts`,
  `packages/mcp-server/src/inbox/proposals.ts` (`unchangedSince`),
  `packages/knowledge-store/src/derive.ts` (`sectionChecksum`)
- Tests: `packages/mcp-server/test/section-checksum.test.ts`,
  `packages/mcp-server/test/cloud-folderless.test.ts`
- [Plan](../further_dev/suche-und-lesen-fuer-agenten.md) (in German)
- [ADR 0019](0019-schreiben-im-team-direkt-auf-main.md),
  [ADR 0130](0130-agents-read-several-sections-with-their-edges-in-one-call-from-the-search-index.md),
  [ADR 0131](0131-a-search-returns-excerpts-and-at-most-one-whole-text.md)
