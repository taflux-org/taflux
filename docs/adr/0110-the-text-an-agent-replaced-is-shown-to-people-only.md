# ADR 0110 — The text an agent replaced is shown to people only; no agent reads text from the Git history

## Status

Accepted and decided by the user, 2026-12-25.

## Context

When an agent rewrites a section, the header of the note keeps the commit
that holds the replaced text (`previous`). A person can then compare both
texts in the editor. The pointer goes away as soon as a person saves or
confirms the section.

The tool `read_note` read the replaced text from Git and returned it as
`previous_body`, to people and to agents. The concept says something else
([«Zwei Invarianten, auf denen diese Löschsemantik beruht»](../taflux-konzept_verbessert.md)):
an agent never reaches the Git history. If an agent took a confidential
passage out of a section, another agent could still read it with
`read_note`.

### Out of Scope

- Who last changed a file and when (`last_change` in `read_note`) is not
  part of this decision. It names a person and a time, never a text.
- What people see in the editor is not changed by this decision.

## Decision

1. `read_note` returns `previous_body` only to a person (actor `human`).
   For every other actor, the server does not read the replaced text.
2. `note_context` still returns it. It is offered to people only.
3. The pointer `previous` stays in the section's state for everyone. It is
   the name of a commit; no tool returns a text for it.

## Considered Options

- **Keep it for agents and name the exception in the concept.** Rejected:
  an agent has no use for the replaced text, and deleted text would stay
  readable for models.
- **Remove the comparison altogether.** Rejected: a person needs both texts
  to judge what an agent changed.

## Consequences

- Text that was taken out of a section is out of reach for every agent at
  once, not only after a person has saved or confirmed.
- To be decided again if a tool is to compare two versions for an agent.

## References

- `packages/mcp-server/src/tools/notes.ts` (`read_note`),
  `packages/mcp-server/src/operations/notes.ts` (`withPreviousBodies`).
- Test: `packages/mcp-server/test/m3-relations.test.ts`.
